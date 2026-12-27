// Cocoa — turn an uploaded document into plain text, on the Sprite, with no
// npm dependencies. Supports Word (.docx), Excel (.xlsx), PowerPoint (.pptx),
// PDF (.pdf) and plain text formats (.txt, .md, .csv, .json). The original bytes are kept untouched
// for download; only the extracted text is stored for Cocoa to read.
import zlib from 'node:zlib';
import path from 'node:path';

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // one uploaded file
export const MAX_EXTRACT_CHARS = 60_000; // stored text per document
const MAX_INFLATE_BYTES = 32 * 1024 * 1024; // zip-bomb guard per entry
const MAX_TOTAL_INFLATE = 48 * 1024 * 1024;
const MAX_XLSX_ROWS = 600;
const MAX_XLSX_COLS = 40;

export const UPLOAD_KINDS = {
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', label: 'Excel' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PowerPoint' },
  pdf: { mime: 'application/pdf', label: 'PDF' },
  txt: { mime: 'text/plain; charset=utf-8', label: 'text' },
  md: { mime: 'text/markdown; charset=utf-8', label: 'Markdown' },
  csv: { mime: 'text/csv; charset=utf-8', label: 'CSV' },
  json: { mime: 'application/json; charset=utf-8', label: 'JSON' },
};

export const UPLOAD_EXTENSIONS = ['.docx', '.xlsx', '.pptx', '.pdf', '.txt', '.md', '.csv', '.json'];

function fail(code, message) {
  return Object.assign(new Error(message || code), { code });
}

function extOf(name) {
  return path.extname(String(name || '')).toLowerCase();
}

/** Sniff + validate an upload. Returns { kind, mime, name }. Throws {code}. */
export function classifyUpload(filename, buf) {
  // Keep only the flat base name: no path segments, no control characters, no
  // runs of dots — a name is a label for the download link, never a path.
  const base = String(filename || '').split(/[\\/]/).pop() || '';
  const original = base
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  if (!original) throw fail('upload_name', 'file name is required');
  if (!Buffer.isBuffer(buf) || !buf.length) throw fail('upload_empty', 'the file is empty');
  if (buf.length > MAX_UPLOAD_BYTES) throw fail('upload_too_large', 'file is larger than the upload limit');

  const ext = extOf(original);
  const hasPdfMagic = buf.subarray(0, 5).toString('latin1') === '%PDF-';
  const hasZipMagic = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 3 || buf[2] === 5 || buf[2] === 7);
  const looksBinary = buf.subarray(0, 4096).includes(0);

  let kind = null;
  if (ext === '.docx' || ext === '.xlsx' || ext === '.pptx' || ext === '.pdf' || ext === '.txt' || ext === '.md' || ext === '.csv' || ext === '.json') {
    kind = ext.slice(1);
  } else if (ext === '.doc' || ext === '.xls' || ext === '.ppt') {
    throw fail('upload_bad_type', 'legacy .doc/.xls/.ppt files are not supported — save as .docx/.xlsx/.pptx first');
  } else if (!ext) {
    if (hasPdfMagic) kind = 'pdf';
    else if (!hasZipMagic && !looksBinary) kind = 'txt';
  }
  if (!kind) throw fail('upload_bad_type', 'unsupported file type');

  if (kind === 'pdf') {
    if (!hasPdfMagic) throw fail('upload_bad_type', 'file does not look like a PDF');
  } else if (kind === 'docx' || kind === 'xlsx' || kind === 'pptx') {
    if (!hasZipMagic) throw fail('upload_bad_type', 'file does not look like a modern Office document');
  } else {
    // Plain text formats must not be binary or a disguised PDF/zip.
    if (looksBinary || hasPdfMagic || hasZipMagic) throw fail('upload_bad_type', 'file is not plain text');
  }
  return { kind, mime: UPLOAD_KINDS[kind].mime, name: original };
}

/* --------------------------------- xml ---------------------------------- */

function xmlUnescape(s) {
  return String(s).replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(lt|gt|amp|quot|apos));/g, (m, hex, dec, named) => {
    if (hex) return safeFromCode(parseInt(hex, 16));
    if (dec) return safeFromCode(parseInt(dec, 10));
    return named === 'lt' ? '<' : named === 'gt' ? '>' : named === 'amp' ? '&' : named === 'quot' ? '"' : "'";
  });
}

function safeFromCode(code) {
  try {
    return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
  } catch {
    return '';
  }
}

function textOfXmlRuns(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'g');
  let m;
  while ((m = re.exec(xml))) out.push(xmlUnescape(m[1]));
  return out.join('');
}

/* --------------------------------- zip ---------------------------------- */

function readZip(buf) {
  if (buf.length < 22) throw fail('upload_invalid', 'not a valid zip container');
  let eocd = -1;
  const floor = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= floor; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw fail('upload_invalid', 'zip directory not found');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) throw fail('upload_invalid', 'ZIP64 is not supported');
  if (cdOff + cdSize > buf.length) throw fail('upload_invalid', 'zip directory is out of range');

  const entries = new Map();
  let p = cdOff;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw fail('upload_invalid', 'corrupt zip directory');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen > buf.length) throw fail('upload_invalid', 'corrupt zip entry');
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, { method, compSize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }

  let inflated = 0;
  function read(name) {
    const e = entries.get(name);
    if (!e) return null;
    if (e.localOff + 30 > buf.length || buf.readUInt32LE(e.localOff) !== 0x04034b50) throw fail('upload_invalid', 'corrupt zip entry');
    const nLen = buf.readUInt16LE(e.localOff + 26);
    const eLen = buf.readUInt16LE(e.localOff + 28);
    const start = e.localOff + 30 + nLen + eLen;
    const end = start + e.compSize;
    if (end > buf.length) throw fail('upload_invalid', 'zip entry is out of range');
    let out;
    if (e.method === 0) out = Buffer.from(buf.subarray(start, end));
    else if (e.method === 8) {
      try {
        out = zlib.inflateRawSync(buf.subarray(start, end), { maxOutputLength: MAX_INFLATE_BYTES });
      } catch {
        throw fail('upload_invalid', 'zip entry could not be decompressed');
      }
    } else throw fail('upload_invalid', 'unsupported zip compression');
    inflated += out.length;
    if (inflated > MAX_TOTAL_INFLATE) throw fail('upload_invalid', 'zip content is too large');
    return out;
  }
  return { names: [...entries.keys()], read };
}

/* -------------------------------- docx ---------------------------------- */

function docxParaInfo(p) {
  const style = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(p);
  const styleId = style ? style[1] : '';
  let heading = '';
  const h = /^Heading(\d)(?:AC|Char)?$/i.exec(styleId) || /^heading\s*(\d)$/i.exec(styleId);
  if (h) heading = '#'.repeat(Math.min(3, Math.max(1, Number(h[1])))) + ' ';
  const bullet = /<w:numPr\b/.test(p);
  // Collect run text, honouring tabs and line breaks.
  let out = '';
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g;
  let m;
  while ((m = re.exec(p))) {
    if (m[1] !== undefined) out += xmlUnescape(m[1]);
    else if (m[2] === 'tab') out += '\t';
    else out += '\n';
  }
  return { text: out, heading, bullet };
}

export function extractDocx(buf) {
  const zip = readZip(buf);
  const xmlBuf = zip.read('word/document.xml');
  if (!xmlBuf) throw fail('upload_bad_type', 'this zip is not a Word document');
  const xml = xmlBuf.toString('utf8');
  const body = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(xml);
  const src = body ? body[1] : xml;
  const lines = [];
  const blockRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  let m;
  while ((m = blockRe.exec(src))) {
    const block = m[0];
    if (block.startsWith('<w:tbl')) {
      const rows = [];
      const rowRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
      let r;
      while ((r = rowRe.exec(block))) {
        const cells = [];
        const cellRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
        let c;
        while ((c = cellRe.exec(r[1]))) {
          const parts = [];
          const paraRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
          let pp;
          while ((pp = paraRe.exec(c[1]))) parts.push(docxParaInfo(pp[1] !== undefined ? `<w:p>${pp[1]}</w:p>` : '').text.trim());
          cells.push(parts.filter(Boolean).join(' '));
        }
        if (cells.some((x) => x !== '')) rows.push(cells.join(' | '));
      }
      if (rows.length) lines.push(...rows, '');
      continue;
    }
    if (block.endsWith('/>')) continue;
    const info = docxParaInfo(block);
    const text = info.text.replace(/[ \t]+$/g, '');
    if (!text.trim()) continue;
    lines.push((info.heading ? info.heading : info.bullet ? '- ' : '') + text.trim());
    if (lines.length > 2500) break;
  }
  const text = cleanText(lines.join('\n'));
  if (!text) throw fail('upload_no_text', 'no text found in the Word document');
  return text;
}

/* ------------------------------- pptx ----------------------------------- */

/** Extract the text of every slide of a PowerPoint file, in slide order. */
export function extractPptx(buf) {
  const zip = readZip(buf);
  const slides = [];
  for (const name of zip.names) {
    const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
    if (m) slides.push({ n: Number(m[1]), name });
  }
  if (!slides.length) throw fail('upload_bad_type', 'this zip is not a PowerPoint presentation');
  slides.sort((a, b) => a.n - b.n);
  const out = [];
  for (const slide of slides) {
    const xml = zip.read(slide.name);
    if (!xml) continue;
    const src = xml.toString('utf8');
    const paras = [];
    // Walk shapes so decorative footers (Cocoa's own "Footer …" boxes) are skipped.
    const shapeRe = /<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/g;
    let sh;
    while ((sh = shapeRe.exec(src))) {
      const shape = sh[1];
      const cNv = /<p:cNvPr\b[^>]*\bname="([^"]*)"/.exec(shape);
      if (cNv && /^Footer\b/i.test(xmlUnescape(cNv[1]))) continue;
      const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
      let p;
      while ((p = pRe.exec(shape))) {
        const inner = p[1];
        const runs = [];
        const tRe = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
        let t;
        while ((t = tRe.exec(inner))) runs.push(xmlUnescape(t[1]));
        const text = runs.join('').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        const bullet = /<a:bu(?:Char|AutoNum|Blip)\b/.test(inner);
        paras.push({ text, bullet });
      }
    }
    if (!paras.length) continue;
    let title = '';
    const lines = [];
    for (const para of paras) {
      if (!title && !para.bullet) title = para.text;
      else if (para.bullet) lines.push('- ' + para.text);
      else lines.push(para.text);
    }
    out.push([`## ${title || `Slide ${slide.n}`}`, ...lines].join('\n'));
    if (out.length > 400) break;
  }
  const text = cleanText(out.join('\n\n'));
  if (!text) throw fail('upload_no_text', 'no text found in the PowerPoint presentation');
  return text;
}

/* -------------------------------- xlsx ---------------------------------- */

function parseSharedStrings(xml) {
  const out = [];
  if (!xml) return out;
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = re.exec(xml))) {
    const inner = m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    out.push(textOfXmlRuns(inner, 't'));
  }
  return out;
}

function colIndexFromRef(ref) {
  const m = /^([A-Z]+)/i.exec(String(ref || ''));
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function xlsxCellValue(cellXml, shared) {
  const head = cellXml.slice(0, cellXml.indexOf('>') + 1);
  const t = /\bt="([^"]+)"/.exec(head);
  const type = t ? t[1] : '';
  if (type === 'inlineStr') {
    const is = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(cellXml);
    return is ? textOfXmlRuns(is[1], 't') : '';
  }
  const v = /<v>([\s\S]*?)<\/v>/.exec(cellXml);
  if (!v) return '';
  const raw = xmlUnescape(v[1]);
  if (type === 's') return shared[Number(raw)] ?? '';
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  if (type === 'e') return '#ERR';
  return raw;
}

export function extractXlsx(buf) {
  const zip = readZip(buf);
  if (!zip.names.includes('xl/workbook.xml') && !zip.names.some((n) => n.startsWith('xl/worksheets/'))) {
    throw fail('upload_bad_type', 'this zip is not an Excel workbook');
  }
  const shared = parseSharedStrings(zip.read('xl/sharedStrings.xml') ? zip.read('xl/sharedStrings.xml').toString('utf8') : '');
  const rels = new Map();
  const relXml = zip.read('xl/_rels/workbook.xml.rels');
  if (relXml) {
    const re = /<Relationship\b[^>]*?\/?>/g;
    let m;
    while ((m = re.exec(relXml.toString('utf8')))) {
      const tag = m[0];
      const id = /\bId="([^"]*)"/.exec(tag);
      const target = /\bTarget="([^"]*)"/.exec(tag);
      if (id && target) rels.set(id[1], target[1]);
    }
  }
  let sheets = [];
  const wb = zip.read('xl/workbook.xml');
  if (wb) {
    const xml = wb.toString('utf8');
    const re = /<sheet\b[^>]*?\/?>/g;
    let m;
    while ((m = re.exec(xml))) {
      const tag = m[0];
      const name = /\bname="([^"]*)"/.exec(tag);
      const rid = /\br:id="([^"]*)"/.exec(tag);
      let target = rid ? rels.get(rid[1]) : null;
      if (target) {
        target = target.replace(/^\/+/, '');
        if (!target.startsWith('xl/')) target = 'xl/' + target.replace(/^\.\//, '');
      }
      if (target && zip.names.includes(target)) sheets.push({ name: name ? xmlUnescape(name[1]) : 'Sheet', path: target });
    }
  }
  if (!sheets.length) {
    sheets = zip.names
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
      .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]))
      .map((n, i) => ({ name: `Sheet${i + 1}`, path: n }));
  }
  if (!sheets.length) throw fail('upload_no_text', 'no worksheets found');

  const out = [];
  for (const sheet of sheets.slice(0, 8)) {
    const xb = zip.read(sheet.path);
    if (!xb) continue;
    const xml = xb.toString('utf8');
    const rows = [];
    let truncatedRows = false;
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rowRe.exec(xml))) {
      if (rows.length >= MAX_XLSX_ROWS) {
        truncatedRows = true;
        break;
      }
      const cells = [];
      let truncatedCols = false;
      const cellRe = /<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g;
      let cm;
      while ((cm = cellRe.exec(rm[1]))) {
        const ref = /\br="([^"]+)"/.exec(cm[0]);
        const idx = ref ? colIndexFromRef(ref[1]) : cells.length;
        if (idx < 0 || idx >= MAX_XLSX_COLS) {
          truncatedCols = true;
          continue;
        }
        while (cells.length < idx) cells.push('');
        cells[idx] = String(xlsxCellValue(cm[0], shared)).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
      }
      while (cells.length && cells[cells.length - 1] === '') cells.pop();
      if (!cells.length) continue;
      rows.push(cells.join(' | ') + (truncatedCols ? ' | …' : ''));
    }
    if (!rows.length) continue;
    out.push(`## Sheet: ${sheet.name}`, ...rows);
    if (truncatedRows) out.push(`[… more rows in "${sheet.name}" were not included]`);
    out.push('');
  }
  const text = cleanText(out.join('\n'));
  if (!text) throw fail('upload_no_text', 'no text found in the Excel workbook');
  return text;
}

/* --------------------------------- pdf ---------------------------------- */

const CP1252 = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰',
  0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•',
  0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};

function pdfBytesToString(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 126) || code >= 160) out += s[i];
    else if (CP1252[code]) out += CP1252[code];
  }
  return out;
}

function decodeHexString(hex) {
  if (hex.length % 2) hex += '0';
  const bytes = Buffer.from(hex, 'hex');
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return pdfBytesToString(out);
  }
  return pdfBytesToString(bytes.toString('latin1'));
}

function pdfLiteral(src, start) {
  // start points at '(' — returns { value, next }
  let i = start + 1;
  let depth = 1;
  let s = '';
  const n = src.length;
  while (i < n && depth > 0) {
    const c = src[i++];
    if (c === '\\') {
      const e = src[i++];
      if (e === 'n') s += '\n';
      else if (e === 'r') s += '\r';
      else if (e === 't') s += '\t';
      else if (e === 'b') s += '\b';
      else if (e === 'f') s += '\f';
      else if (e === '\r') { if (src[i] === '\n') i++; }
      else if (e === '\n') { /* line continuation */ }
      else if (e >= '0' && e <= '7') {
        let oct = e;
        for (let k = 0; k < 2 && i < n && src[i] >= '0' && src[i] <= '7'; k++) oct += src[i++];
        s += String.fromCharCode(parseInt(oct, 8));
      } else if (e !== undefined) s += e;
    } else if (c === '(') { depth++; s += c; }
    else if (c === ')') { depth--; if (depth > 0) s += c; }
    else s += c;
  }
  return { value: pdfBytesToString(s), next: i };
}

/** Parse a PDF content stream for text-showing operators. */
export function extractPdfContent(src) {
  const lines = [];
  let line = '';
  const flush = () => {
    const t = line.replace(/[ \t]+/g, ' ').trim();
    if (t) lines.push(t);
    line = '';
  };
  const append = (s) => {
    if (!s) return;
    line += s;
  };
  const operands = [];
  let i = 0;
  const n = src.length;
  const readArray = () => {
    // i points just after '[' — returns items and leaves i after ']'
    const items = [];
    while (i < n) {
      const c = src[i];
      if (c === ']') { i++; break; }
      if (c === '(') { const r = pdfLiteral(src, i); items.push(r.value); i = r.next; }
      else if (c === '<') {
        const j = src.indexOf('>', i + 1);
        if (j < 0) { i = n; break; }
        items.push(decodeHexString(src.slice(i + 1, j).replace(/[^0-9a-fA-F]/g, '')));
        i = j + 1;
      } else if (c === '/' ) { i++; while (i < n && !/[\s\[\]<>()\/]/.test(src[i])) i++; }
      else if (/[0-9+\-.]/.test(c)) {
        let j = i + 1;
        while (j < n && /[0-9+\-.eE]/.test(src[j])) j++;
        const num = Number(src.slice(i, j));
        if (Number.isFinite(num)) items.push(num);
        i = j;
      } else i++;
    }
    return items;
  };
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0') { i++; continue; }
    if (c === '%') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '(') { const r = pdfLiteral(src, i); operands.push(r.value); i = r.next; continue; }
    if (c === '<' && src[i + 1] !== '<') {
      const j = src.indexOf('>', i + 1);
      if (j < 0) break;
      operands.push(decodeHexString(src.slice(i + 1, j).replace(/[^0-9a-fA-F]/g, '')));
      i = j + 1;
      continue;
    }
    if (c === '<' && src[i + 1] === '<') { i += 2; continue; }
    if (c === '>' && src[i + 1] === '>') { i += 2; continue; }
    if (c === '[') { i++; operands.push(readArray()); continue; }
    if (c === ']') { i++; continue; }
    if (c === '/') { i++; while (i < n && !/[\s\[\]<>()\/]/.test(src[i])) i++; operands.push(null); continue; }
    if (/[0-9+\-.]/.test(c)) {
      let j = i + 1;
      while (j < n && /[0-9+\-.eE]/.test(src[j])) j++;
      const num = Number(src.slice(i, j));
      operands.push(Number.isFinite(num) ? num : 0);
      i = j;
      continue;
    }
    if (/[A-Za-z*'"]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9*'"]/.test(src[j])) j++;
      const op = src.slice(i, j);
      i = j;
      if (op === 'Tj' || op === "'" || op === '"') {
        if (op !== 'Tj') flush();
        const s = operands.length ? operands[operands.length - 1] : '';
        if (typeof s === 'string') append(s);
      } else if (op === 'TJ') {
        const arr = operands.length ? operands[operands.length - 1] : null;
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (typeof item === 'string') append(item);
            else if (typeof item === 'number' && item <= -180 && line && !line.endsWith(' ')) append(' ');
          }
        }
      } else if (op === 'Td' || op === 'TD') {
        const ty = operands.length >= 2 ? operands[operands.length - 1] : 0;
        if (typeof ty === 'number' && Math.abs(ty) > 0.01) flush();
      } else if (op === 'T*' || op === 'ET' || op === 'BT') {
        flush();
      }
      operands.length = 0;
      continue;
    }
    i++;
  }
  flush();
  return lines.join('\n');
}

export function extractPdf(buf) {
  const latin = buf.toString('latin1');
  if (/\/Encrypt\s/.test(latin.slice(-4000))) throw fail('upload_no_text', 'the PDF is encrypted');
  const streams = [];
  let pos = 0;
  while (streams.length < 400) {
    const s = latin.indexOf('stream', pos);
    if (s < 0) break;
    const after = latin[s + 6];
    if (after !== '\r' && after !== '\n') { pos = s + 6; continue; }
    let d = s + 6;
    if (latin[d] === '\r') d++;
    if (latin[d] === '\n') d++;
    let e = latin.indexOf('endstream', d);
    if (e < 0) break;
    let dataEnd = e;
    if (latin[dataEnd - 1] === '\n') dataEnd--;
    if (latin[dataEnd - 1] === '\r') dataEnd--;
    const raw = buf.subarray(d, dataEnd);
    // Dictionary: the last `obj ... << ... >>` before `stream`.
    const back = latin.slice(Math.max(0, s - 2000), s);
    const objAt = back.lastIndexOf('obj');
    const dict = objAt >= 0 ? back.slice(objAt) : back.slice(-600);
    const isImage = /\/Subtype\s*\/Image/.test(dict);
    const isFont = /\/Length1\b/.test(dict) || /\/Subtype\s*\/(Type1C|CIDFontType0C|OpenType)\b/.test(dict);
    const filterM = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/.exec(dict);
    const filter = filterM ? filterM[1] : '';
    const flate = /\/FlateDecode\b/.test(filter) || (!filterM && false);
    const allowed = !filterM || /^\[?\s*\/FlateDecode\s*\]?$/.test(filter);
    if (!isImage && !isFont && allowed) {
      let content = null;
      if (flate) {
        try {
          content = zlib.inflateSync(raw, { maxOutputLength: 8 * 1024 * 1024 });
        } catch {
          try {
            content = zlib.inflateRawSync(raw, { maxOutputLength: 8 * 1024 * 1024 });
          } catch {
            content = null;
          }
        }
      } else if (!filterM) {
        content = Buffer.from(raw);
      }
      if (content) streams.push(content.toString('latin1'));
    }
    pos = e + 9;
  }
  if (!streams.length) throw fail('upload_no_text', 'no readable content streams in the PDF');
  let text = '';
  for (const c of streams) {
    if (text.length > MAX_EXTRACT_CHARS * 2) break;
    if (/\/Subtype\s*\/Image/.test(c.slice(0, 200))) continue;
    const chunk = extractPdfContent(c);
    if (chunk.trim()) text += (text ? '\n' : '') + chunk;
  }
  text = cleanText(text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''));
  if (text.replace(/\s+/g, '').length < 12) throw fail('upload_no_text', 'no extractable text in the PDF (scanned or encoded)');
  return text;
}

/* ------------------------------ text formats ----------------------------- */

export function extractPlainText(kind, buf) {
  let s = buf.toString('utf8');
  if (s.includes('\u0000')) throw fail('upload_bad_type', 'file is not plain text');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  if (kind === 'json') {
    try {
      const parsed = JSON.parse(s);
      // Pretty-print so the model reads structure easily.
      s = JSON.stringify(parsed, null, 2);
    } catch {
      /* keep raw text */
    }
  }
  s = cleanText(s);
  if (!s) throw fail('upload_no_text', 'the file has no text');
  return s;
}

function cleanText(s) {
  let t = String(s || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (t.length > MAX_EXTRACT_CHARS) {
    t = t.slice(0, MAX_EXTRACT_CHARS).replace(/\s+\S*$/, '') + '\n[… text truncated at ' + MAX_EXTRACT_CHARS + ' characters]';
  }
  return t;
}

/**
 * Extract plain text from a document buffer.
 * Returns { text, truncated, chars } and throws {code} on unsupported/corrupt input.
 */
export function extractDocument(kind, buf) {
  let text;
  try {
    if (kind === 'docx') text = extractDocx(buf);
    else if (kind === 'xlsx') text = extractXlsx(buf);
    else if (kind === 'pptx') text = extractPptx(buf);
    else if (kind === 'pdf') text = extractPdf(buf);
    else if (UPLOAD_KINDS[kind]) text = extractPlainText(kind, buf);
    else throw fail('upload_bad_type', 'unsupported file type');
  } catch (e) {
    if (e && e.code) throw e;
    throw fail('upload_invalid', 'could not read the file');
  }
  if (!text || !text.trim()) throw fail('upload_no_text', 'no text found in the file');
  const truncated = text.includes('[… text truncated at ') || text.includes('[… more rows');
  return { text, truncated, chars: text.length };
}
