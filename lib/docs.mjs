// Cocoa — real document files, built with zero npm dependencies.
//
//   Word  .docx  → OOXML package (ZIP): [Content_Types].xml, _rels, word/document.xml,
//                  word/styles.xml, word/numbering.xml, docProps/core.xml + app.xml
//   Excel .xlsx  → OOXML package (ZIP): workbook.xml, worksheets/sheet1.xml,
//                  styles.xml, docProps — cells always written as inline strings
//                  or numbers (never as formulas, so text can't execute in Excel)
//   PDF   .pdf   → hand-written PDF 1.4: A4 pages, Helvetica, real text wrapping
//                  and page breaks, Flate-compressed content streams, xref table
//   PowerPoint .pptx → OOXML presentation package (ZIP): presentation.xml,
//                  one slide part per slide, a blank slideMaster/slideLayout,
//                  theme1 and text boxes drawn directly (no placeholders)
//
// Everything here is pure and session-agnostic: lib/store.mjs owns persistence.
import zlib from 'node:zlib';

export const DOC_FORMATS = {
  docx: {
    ext: '.docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'Word',
  },
  xlsx: {
    ext: '.xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    label: 'Excel',
  },
  pdf: { ext: '.pdf', mime: 'application/pdf', label: 'PDF' },
  pptx: {
    ext: '.pptx',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    label: 'PowerPoint',
  },
};

export const LIMITS = {
  maxTextChars: 20_000,
  maxTitleChars: 160,
  maxXlsxRows: 1000,
  maxXlsxCols: 40,
  maxCellChars: 500,
  maxPdfPages: 80,
  maxSlides: 24,
  maxSlideTitleChars: 120,
  maxBulletsPerSlide: 10,
  maxBulletChars: 260,
  maxPptxChars: 18_000,
};

function err(code, message) {
  return Object.assign(new Error(message || code), { code });
}

/* ------------------------------- strings ------------------------------- */

function xmlEscape(value) {
  return String(value ?? '')
    // XML 1.0 forbids most C0 control characters (tab/LF/CR are allowed).
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Fold typographic punctuation/markdown to plain text for OOXML runs. */
function cleanInline(value) {
  return String(value ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,;:!?])/g, '$1$2')
    .replace(/^>\s?/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Parse light Markdown-ish text into headings, bullets and paragraphs. */
export function parseBlocks(content) {
  const lines = String(content ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const blocks = [];
  let para = [];
  const flush = () => {
    if (!para.length) return;
    const text = cleanInline(para.join(' '));
    if (text) blocks.push({ type: 'paragraph', text });
    para = [];
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^\s*(#{1,4})\s+(.*\S)\s*$/.exec(line);
    if (heading) {
      flush();
      const text = cleanInline(heading[2]);
      if (text) blocks.push({ type: 'heading', level: Math.min(3, heading[1].length), text });
      continue;
    }
    const bullet = /^\s{0,3}(?:[-*•]|\u2022)\s+(.*\S)\s*$/.exec(line);
    if (bullet) {
      flush();
      const text = cleanInline(bullet[1]);
      if (text) blocks.push({ type: 'bullet', text });
      continue;
    }
    const text = cleanInline(line);
    if (text) para.push(text);
  }
  flush();
  return blocks;
}

function cleanTitle(title) {
  return cleanInline(title).slice(0, LIMITS.maxTitleChars);
}

function asciiSlug(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._ -]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/\.+/g, '.')
    .replace(/^[.\-]+|[.\-]+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 70)
    .replace(/[.\-]+$/g, '');
}

/**
 * Build a safe download filename. The requested name may come from the model:
 * it is reduced to one basename, ASCII-only, and always gets the true extension
 * for the format being written — never a path.
 */
export function sanitizeFilename(requested, format, title = '', now = new Date()) {
  const fmt = DOC_FORMATS[format];
  if (!fmt) throw err('bad_format', 'unknown document format');
  const raw = String(requested ?? '').replace(/\\/g, '/');
  const base = raw.split('/').pop() || '';
  const withoutExt = base.replace(/\.(docx|xlsx|pptx|pdf|doc|xls|ppt|txt|md)$/i, '');
  const fromRequest = asciiSlug(withoutExt);
  const fromTitle = asciiSlug(title);
  let stem = fromRequest || fromTitle;
  if (!stem) {
    const d = new Date(now);
    const stamp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
    stem = `cocoa-document-${stamp}`;
  }
  return stem.slice(0, 70).replace(/[.\-]+$/g, '') + fmt.ext;
}

function isoNoMs(date) {
  return new Date(date).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function contentText(raw) {
  const text = String(raw ?? '').replace(/\r\n?/g, '\n');
  if (!text.trim()) throw err('content_required', 'document content is empty');
  if (text.length > LIMITS.maxTextChars) throw err('content_too_long', `document content exceeds ${LIMITS.maxTextChars} characters`);
  return text;
}

/* --------------------------------- ZIP ---------------------------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const d = new Date(date);
  const year = Math.min(2107, Math.max(1980, d.getUTCFullYear()));
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const day = ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  return { time: time & 0xffff, date: day & 0xffff };
}

/**
 * Minimal ZIP writer (deflate or store per entry, UTF-8 names, no data
 * descriptors). Enough for OOXML packages that Word, Excel, LibreOffice,
 * Quick Look and unzip all accept.
 */
export function zip(entries, now = new Date()) {
  const { time, date } = dosDateTime(now);
  const local = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const crc = crc32(raw);
    let method = 8;
    let data = zlib.deflateRawSync(raw, { level: 9 });
    if (data.length >= raw.length) {
      method = 0;
      data = raw;
    }
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 names
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(time, 10);
    localHeader.writeUInt16LE(date, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localHeader.writeUInt16LE(0, 28);
    local.push(localHeader, name, data);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4); // version made by
    dir.writeUInt16LE(20, 6); // version needed
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(method, 10);
    dir.writeUInt16LE(time, 12);
    dir.writeUInt16LE(date, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt16LE(0, 30); // extra length
    dir.writeUInt16LE(0, 32); // comment length
    dir.writeUInt16LE(0, 34); // disk start
    dir.writeUInt16LE(0, 36); // internal attrs
    dir.writeUInt32LE(0, 38); // external attrs
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);

    offset += localHeader.length + name.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...local, centralBuf, end]);
}

/* -------------------------------- DOCX ---------------------------------- */

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function docxParagraph(block) {
  if (block.type === 'heading') {
    const style = `Heading${block.level}`;
    return `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${xmlEscape(block.text)}</w:t></w:r></w:p>`;
  }
  if (block.type === 'bullet') {
    return `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">${xmlEscape(block.text)}</w:t></w:r></w:p>`;
  }
  return `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(block.text)}</w:t></w:r></w:p>`;
}

function docxStyles() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="3A1D16"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="260"/><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="52"/><w:szCs w:val="52"/><w:color w:val="7C141C"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/><w:color w:val="7C141C"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/><w:color w:val="1F5C46"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/><w:color w:val="7A5410"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/><w:ind w:left="720" w:hanging="360"/></w:pPr></w:style>
</w:styles>`;
}

function docxNumbering() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="${W_NS}">
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/></w:rPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;
}

function docProps(title, now) {
  const iso = isoNoMs(now);
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${xmlEscape(title)}</dc:title><dc:creator>Cocoa</dc:creator><cp:lastModifiedBy>Cocoa</cp:lastModifiedBy>
<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>
</cp:coreProperties>`;
  const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
<Application>Cocoa — Hack-mas 2026</Application><Company>Fly.io Sprite</Company><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop>
</Properties>`;
  return { core, app };
}

/** Build a real Word document (.docx). `content` is light Markdown-ish text. */
export function createDocx({ title, content, filename, now = new Date() } = {}) {
  const cleanName = cleanTitle(title) || 'Cocoa document';
  const raw = contentText(content);
  const docTitle = cleanTitle(cleanName);
  const blocks = parseBlocks(raw);
  if (!blocks.length) throw err('content_required', 'document content is empty');

  const body = `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">${xmlEscape(docTitle)}</w:t></w:r></w:p>
${blocks.map(docxParagraph).join('\n')}
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>
${body}
</w:body></w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="${R_NS}/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="${R_NS}/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="${R_NS}/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="${R_NS}/numbering" Target="numbering.xml"/>
</Relationships>`;

  const props = docProps(docTitle, now);
  const bytes = zip(
    [
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'word/document.xml', data: documentXml },
      { name: 'word/_rels/document.xml.rels', data: docRels },
      { name: 'word/styles.xml', data: docxStyles() },
      { name: 'word/numbering.xml', data: docxNumbering() },
      { name: 'docProps/core.xml', data: props.core },
      { name: 'docProps/app.xml', data: props.app },
    ],
    now
  );
  return {
    format: 'docx',
    title: docTitle,
    filename: sanitizeFilename(filename, 'docx', docTitle, now),
    mime: DOC_FORMATS.docx.mime,
    bytes,
    blocks: blocks.length,
  };
}

/* -------------------------------- XLSX ---------------------------------- */

function colName(index) {
  // 0 → A, 25 → Z, 26 → AA
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sheetNameFor(value) {
  const cleaned = String(value ?? '')
    .replace(/[\[\]:*?/\\]/g, ' ')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31)
    .replace(/^'+|'+$/g, '');
  return cleaned || 'Sheet1';
}

function cellValue(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return { kind: 'number', value: raw };
  }
  if (typeof raw === 'boolean') return { kind: 'bool', value: raw };
  if (typeof raw === 'string') {
    const text = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, LIMITS.maxCellChars);
    if (!text) return null;
    return { kind: 'string', value: text };
  }
  const text = String(raw).slice(0, LIMITS.maxCellChars);
  return text ? { kind: 'string', value: text } : null;
}

function cellXml(ref, cell, style = 0) {
  const s = style ? ` s="${style}"` : '';
  if (cell.kind === 'number') return `<c r="${ref}"${s}><v>${cell.value}</v></c>`;
  if (cell.kind === 'bool') return `<c r="${ref}"${s} t="b"><v>${cell.value ? 1 : 0}</v></c>`;
  // inlineStr keeps user text as a literal string: "=HYPERLINK(...)" never runs.
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(cell.value)}</t></is></c>`;
}

function xlsxStyles() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FF7C141C"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF8E7C9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

/** Build a real Excel workbook (.xlsx) with one sheet. */
export function createXlsx({ title, columns, rows, sheet_name, filename, now = new Date() } = {}) {
  const cleanName = cleanTitle(title) || 'Cocoa spreadsheet';
  if (!Array.isArray(rows) || !rows.length) throw err('rows_required', 'spreadsheet needs at least one row');
  if (rows.length > LIMITS.maxXlsxRows) throw err('rows_too_many', `spreadsheet exceeds ${LIMITS.maxXlsxRows} rows`);
  const cols = Array.isArray(columns) ? columns.map((c) => String(c ?? '')) : [];
  if (cols.length > LIMITS.maxXlsxCols) throw err('cols_too_many', `spreadsheet exceeds ${LIMITS.maxXlsxCols} columns`);
  const normalized = [];
  for (const row of rows) {
    if (!Array.isArray(row)) throw err('row_invalid', 'each spreadsheet row must be an array of cells');
    if (row.length > LIMITS.maxXlsxCols) throw err('cols_too_many', `spreadsheet exceeds ${LIMITS.maxXlsxCols} columns`);
    normalized.push(row.map(cellValue));
  }
  if (cols.length > 0) normalized.unshift(cols.map((c) => cellValue(c)));
  if (!normalized.length) throw err('rows_required', 'spreadsheet needs at least one row');
  const width = Math.max(1, ...normalized.map((r) => r.length));
  const allRows = normalized.map((r) => {
    const copy = r.slice();
    while (copy.length < width) copy.push(null);
    return copy;
  });

  // Rough column widths from the longest visible cell (clamped).
  const widths = [];
  for (let c = 0; c < width; c++) {
    let max = 8;
    for (const row of allRows) {
      const cell = row[c];
      if (cell) max = Math.max(max, String(cell.value).length + 2);
    }
    widths.push(Math.min(48, max));
  }

  const rowXml = [];
  allRows.forEach((row, r) => {
    const cells = [];
    for (let c = 0; c < width; c++) {
      const cell = row[c];
      if (!cell) continue;
      cells.push(cellXml(`${colName(c)}${r + 1}`, cell, r === 0 && cols.length > 0 ? 1 : 0));
    }
    rowXml.push(`<row r="${r + 1}"${r === 0 && cols.length > 0 ? ' ht="20" customHeight="1"' : ''}>${cells.join('')}</row>`);
  });

  const last = `${colName(width - 1)}${allRows.length}`;
  const freeze = cols.length > 0 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : '';
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${last}"/>
<sheetViews><sheetView tabSelected="1" workbookViewId="0">${freeze}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rowXml.join('')}</sheetData>
<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
</worksheet>`;

  const sheetName = sheetNameFor(sheet_name || cleanName);
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R_NS}">
<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>
<sheets><sheet name="${xmlEscape(sheetName)}" sheetId="1" r:id="rId1"/></sheets>
<calcPr calcId="191029"/>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="${R_NS}/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="${R_NS}/styles" Target="styles.xml"/>
</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="${R_NS}/officeDocument" Target="xl/workbook.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="${R_NS}/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

  const props = docProps(cleanName, now);
  const bytes = zip(
    [
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'xl/workbook.xml', data: workbook },
      { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
      { name: 'xl/worksheets/sheet1.xml', data: sheet },
      { name: 'xl/styles.xml', data: xlsxStyles() },
      { name: 'docProps/core.xml', data: props.core },
      { name: 'docProps/app.xml', data: props.app },
    ],
    now
  );
  return {
    format: 'xlsx',
    title: cleanName,
    filename: sanitizeFilename(filename, 'xlsx', cleanName, now),
    mime: DOC_FORMATS.xlsx.mime,
    bytes,
    sheetName,
    rows: allRows.length,
    columns: width,
  };
}

/* ------------------------------ PowerPoint ------------------------------ */

// 16:9 widescreen (13.333 in × 7.5 in) in English Metric Units.
const PPTX_W = 12192000;
const PPTX_H = 6858000;
const P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';

// Cocoa's palette: cream paper, burgundy ink, holly green and a gold thread.
const PPTX_COLORS = {
  bg: 'FFF8EC',
  title: '7C141C',
  body: '3A1D16',
  accent: '1F5C46',
  gold: 'B8862B',
  muted: '8A6F4D',
};

const inch = (n) => Math.round(n * 914400);

function pptxRun(text, { size = 1800, bold = false, color = PPTX_COLORS.body } = {}) {
  return `<a:r><a:rPr lang="en-US" sz="${size}"${bold ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Calibri"/><a:cs typeface="Calibri"/></a:rPr><a:t>${xmlEscape(text)}</a:t></a:r>`;
}

function pptxParagraph(text, opts = {}) {
  const { align = 'l', bullet = false, size = 1800, bold = false, color = PPTX_COLORS.body, spaceBefore = 0 } = opts;
  let pPr = `<a:pPr algn="${align}"`;
  let inner = '';
  if (bullet) {
    pPr += ' marL="342900" indent="-285750"';
    inner += `<a:buClr><a:srgbClr val="${PPTX_COLORS.title}"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>`;
  }
  pPr += '>';
  if (spaceBefore > 0) pPr += `<a:spcBef><a:spcPts val="${spaceBefore}"/></a:spcBef>`;
  pPr += inner + '</a:pPr>';
  return `<a:p>${pPr}${pptxRun(text, { size, bold, color })}</a:p>`;
}

function pptxTextBox({ id, name, x, y, w, h, anchor = 't', paragraphs, inset = 45720 }) {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xmlEscape(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="${inset}" tIns="${inset}" rIns="${inset}" bIns="${inset}" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs.join('')}</p:txBody></p:sp>`
  );
}

function pptxRect({ id, name, x, y, w, h, color }) {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xmlEscape(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`
  );
}

function pptxSlideXml(slide, deckTitle, number, total) {
  const isTitle = !slide.bullets.length;
  const shapes = [];
  let id = 2;
  const nextId = () => id++;

  if (isTitle) {
    // Cover / section slide: striped spine on the left, big burgundy title.
    shapes.push(pptxRect({ id: nextId(), name: 'Spine burgundy', x: 0, y: 0, w: inch(0.30), h: PPTX_H, color: PPTX_COLORS.title }));
    shapes.push(pptxRect({ id: nextId(), name: 'Spine gold', x: inch(0.30), y: 0, w: inch(0.07), h: PPTX_H, color: PPTX_COLORS.gold }));
    shapes.push(pptxRect({ id: nextId(), name: 'Spine green', x: inch(0.37), y: 0, w: inch(0.05), h: PPTX_H, color: PPTX_COLORS.accent }));
    shapes.push(
      pptxTextBox({
        id: nextId(),
        name: 'Title',
        x: inch(0.95),
        y: inch(1.75),
        w: PPTX_W - inch(1.6),
        h: inch(2.15),
        anchor: 'b',
        paragraphs: [pptxParagraph(slide.title, { size: 4400, bold: true, color: PPTX_COLORS.title })],
      })
    );
    if (slide.subtitle) {
      shapes.push(
        pptxTextBox({
          id: nextId(),
          name: 'Subtitle',
          x: inch(0.95),
          y: inch(4.0),
          w: PPTX_W - inch(1.6),
          h: inch(0.95),
          paragraphs: [pptxParagraph(slide.subtitle, { size: 2200, color: PPTX_COLORS.accent })],
        })
      );
    }
    shapes.push(pptxRect({ id: nextId(), name: 'Gold thread', x: inch(0.95), y: inch(6.5), w: inch(1.8), h: inch(0.055), color: PPTX_COLORS.gold }));
    shapes.push(
      pptxTextBox({
        id: nextId(),
        name: 'Footer',
        x: inch(0.95),
        y: inch(6.66),
        w: PPTX_W - inch(1.6),
        h: inch(0.36),
        paragraphs: [pptxParagraph(`Cocoa  ·  ${deckTitle}`, { size: 1100, color: PPTX_COLORS.muted })],
      })
    );
  } else {
    // Content slide: burgundy + gold rule across the top, title, bullets, footer.
    shapes.push(pptxRect({ id: nextId(), name: 'Top rule burgundy', x: 0, y: 0, w: PPTX_W, h: inch(0.14), color: PPTX_COLORS.title }));
    shapes.push(pptxRect({ id: nextId(), name: 'Top rule gold', x: 0, y: inch(0.14), w: PPTX_W, h: inch(0.04), color: PPTX_COLORS.gold }));
    shapes.push(
      pptxTextBox({
        id: nextId(),
        name: 'Title',
        x: inch(0.7),
        y: inch(0.42),
        w: PPTX_W - inch(1.4),
        h: inch(1.0),
        anchor: 'b',
        paragraphs: [pptxParagraph(slide.title, { size: 3000, bold: true, color: PPTX_COLORS.title })],
      })
    );
    shapes.push(pptxRect({ id: nextId(), name: 'Title underline', x: inch(0.7), y: inch(1.5), w: inch(1.5), h: inch(0.055), color: PPTX_COLORS.gold }));

    const count = slide.bullets.length;
    const chars = slide.bullets.reduce((n, b) => n + b.length, 0);
    const size = count <= 4 && chars <= 280 ? 2000 : count <= 6 && chars <= 520 ? 1800 : 1600;
    const paras = [];
    if (slide.subtitle) paras.push(pptxParagraph(slide.subtitle, { size: Math.max(1600, size - 200), color: PPTX_COLORS.accent }));
    slide.bullets.forEach((b) => paras.push(pptxParagraph(b, { bullet: true, size, spaceBefore: 1000 })));
    shapes.push(
      pptxTextBox({
        id: nextId(),
        name: 'Body',
        x: inch(0.7),
        y: inch(1.8),
        w: PPTX_W - inch(1.4),
        h: inch(4.65),
        paragraphs: paras,
      })
    );
    shapes.push(
      pptxTextBox({
        id: nextId(),
        name: 'Footer left',
        x: inch(0.7),
        y: inch(6.95),
        w: inch(6),
        h: inch(0.32),
        paragraphs: [pptxParagraph(`Cocoa  ·  ${deckTitle}`, { size: 1000, color: PPTX_COLORS.muted })],
      })
    );
    shapes.push(
      pptxTextBox({
        id: nextId(),
        name: 'Footer slide number',
        x: PPTX_W - inch(1.9),
        y: inch(6.95),
        w: inch(1.2),
        h: inch(0.32),
        paragraphs: [pptxParagraph(`${number} / ${total}`, { size: 1000, color: PPTX_COLORS.muted, align: 'r' })],
      })
    );
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${PPTX_COLORS.bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

function pptxTheme() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="${A_NS}" name="Cocoa">
<a:themeElements>
<a:clrScheme name="Cocoa"><a:dk1><a:srgbClr val="${PPTX_COLORS.body}"/></a:dk1><a:lt1><a:srgbClr val="${PPTX_COLORS.bg}"/></a:lt1><a:dk2><a:srgbClr val="${PPTX_COLORS.title}"/></a:dk2><a:lt2><a:srgbClr val="F3E3C8"/></a:lt2><a:accent1><a:srgbClr val="${PPTX_COLORS.title}"/></a:accent1><a:accent2><a:srgbClr val="${PPTX_COLORS.accent}"/></a:accent2><a:accent3><a:srgbClr val="${PPTX_COLORS.gold}"/></a:accent3><a:accent4><a:srgbClr val="5B3A2E"/></a:accent4><a:accent5><a:srgbClr val="D98C9A"/></a:accent5><a:accent6><a:srgbClr val="${PPTX_COLORS.muted}"/></a:accent6><a:hlink><a:srgbClr val="${PPTX_COLORS.accent}"/></a:hlink><a:folHlink><a:srgbClr val="${PPTX_COLORS.title}"/></a:folHlink></a:clrScheme>
<a:fontScheme name="Cocoa"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="Cocoa"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="28575"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
</a:themeElements>
<a:objectDefaults/><a:extraClrSchemeLst/>
</a:theme>`;
}

const PPTX_EMPTY_TREE = `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>`;

function pptxSlideMaster() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}"><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${PPTX_EMPTY_TREE}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;
}

function pptxSlideLayout() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" type="blank" preserve="1"><p:cSld name="Blank">${PPTX_EMPTY_TREE}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
}

function pptxPresentation(slideCount) {
  const ids = Array.from({ length: slideCount }, (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}" saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${ids}</p:sldIdLst><p:sldSz cx="${PPTX_W}" cy="${PPTX_H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
}

const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL_TYPE = {
  slide: `${R_NS}/slide`,
  slideMaster: `${R_NS}/slideMaster`,
  slideLayout: `${R_NS}/slideLayout`,
  theme: `${R_NS}/theme`,
  presProps: `${R_NS}/presProps`,
  viewProps: `${R_NS}/viewProps`,
};

function rels(list) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${REL_NS}">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;
}

/** Turn light Markdown-ish text into slides: a heading starts a slide, "- " lines are its bullets. */
function slidesFromContent(content) {
  const slides = [];
  let current = null;
  for (const raw of String(content ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    const heading = /^\s*#{1,4}\s+(.*\S)\s*$/.exec(line) || /^\s*slides?\s*\d+\s*[:\-–.]\s*(.*\S)\s*$/i.exec(line);
    if (heading) {
      const text = cleanInline(heading[1]);
      if (text) {
        current = { title: text, bullets: [] };
        slides.push(current);
        continue;
      }
    }
    const bullet = /^\s*(?:[-*•–—]|\d+[.)])\s+(.*\S)\s*$/.exec(line);
    const text = cleanInline(bullet ? bullet[1] : line);
    if (!text) continue;
    if (!current) {
      current = { title: '', bullets: [] };
      slides.push(current);
    }
    current.bullets.push(text);
  }
  return slides;
}

function normalizeSlides(rawSlides, content, deckTitle) {
  let list = rawSlides;
  if (typeof list === 'string') list = null; // tolerate a string — fall through to content/empty
  if ((!Array.isArray(list) || !list.length) && typeof content === 'string' && content.trim()) list = slidesFromContent(content);
  if (!Array.isArray(list) || !list.length) throw err('slides_required', 'a presentation needs at least one slide — pass slides as an array of { title, bullets }');
  if (list.length > LIMITS.maxSlides) throw err('slides_too_many', `a presentation can have at most ${LIMITS.maxSlides} slides`);
  let totalChars = 0;
  let totalBullets = 0;
  const out = list.map((raw, index) => {
    const n = index + 1;
    const s = typeof raw === 'string' ? { title: raw } : raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
    if (!s) throw err('slide_invalid', `slide ${n} must be an object with a title and bullets`);
    const rawTitle = s.title ?? s.heading ?? '';
    const subtitle = cleanInline(s.subtitle ?? s.kicker ?? '').slice(0, LIMITS.maxSlideTitleChars);
    let rawBullets = s.bullets ?? s.points ?? s.items ?? s.body ?? s.text ?? s.content ?? [];
    if (typeof rawBullets === 'string') rawBullets = rawBullets.split(/\r?\n/);
    if (!Array.isArray(rawBullets)) throw err('slide_invalid', `slide ${n}: bullets must be an array of strings`);
    const title = cleanInline(rawTitle).slice(0, LIMITS.maxSlideTitleChars);
    const bullets = rawBullets
      .map((b) => cleanInline(String(b ?? '').replace(/^\s*(?:[-*•–—]|\d+[.)])\s+/, '')))
      .filter(Boolean)
      .map((b) => (b.length > LIMITS.maxBulletChars ? `${b.slice(0, LIMITS.maxBulletChars - 1).trimEnd()}…` : b));
    if (bullets.length > LIMITS.maxBulletsPerSlide) {
      throw err('bullets_too_many', `slide ${n} has ${bullets.length} bullets — a slide holds at most ${LIMITS.maxBulletsPerSlide}; split it into two slides`);
    }
    if (!title && !bullets.length) throw err('slide_invalid', `slide ${n} needs a title or at least one bullet`);
    totalChars += title.length + subtitle.length + bullets.reduce((sum, b) => sum + b.length, 0);
    totalBullets += bullets.length;
    return { title: title || deckTitle, subtitle, bullets };
  });
  if (totalChars > LIMITS.maxPptxChars) throw err('content_too_long', `presentation content exceeds ${LIMITS.maxPptxChars} characters`);
  return { slides: out, totalBullets };
}

/** Build a real PowerPoint presentation (.pptx) from slides. */
export function createPptx({ title, slides, content, filename, now = new Date() } = {}) {
  const cleanName = cleanTitle(title) || 'Cocoa presentation';
  const { slides: norm, totalBullets } = normalizeSlides(slides, content, cleanName);
  const total = norm.length;
  const slideParts = norm.map((slide, i) => ({ name: `ppt/slides/slide${i + 1}.xml`, data: pptxSlideXml(slide, cleanName, i + 1, total) }));

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>
<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>
${norm.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('\n')}
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRels = rels([
    { id: 'rId1', type: `${R_NS}/officeDocument`, target: 'ppt/presentation.xml' },
    { id: 'rId2', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' },
    { id: 'rId3', type: `${R_NS}/extended-properties`, target: 'docProps/app.xml' },
  ]);

  const presRels = rels([
    { id: 'rId1', type: REL_TYPE.slideMaster, target: 'slideMasters/slideMaster1.xml' },
    ...norm.map((_, i) => ({ id: `rId${i + 2}`, type: REL_TYPE.slide, target: `slides/slide${i + 1}.xml` })),
    { id: `rId${total + 2}`, type: REL_TYPE.presProps, target: 'presProps.xml' },
    { id: `rId${total + 3}`, type: REL_TYPE.viewProps, target: 'viewProps.xml' },
    { id: `rId${total + 4}`, type: REL_TYPE.theme, target: 'theme/theme1.xml' },
  ]);

  const masterRels = rels([
    { id: 'rId1', type: REL_TYPE.slideLayout, target: '../slideLayouts/slideLayout1.xml' },
    { id: 'rId2', type: REL_TYPE.theme, target: '../theme/theme1.xml' },
  ]);
  const layoutRels = rels([{ id: 'rId1', type: REL_TYPE.slideMaster, target: '../slideMasters/slideMaster1.xml' }]);
  const slideRels = rels([{ id: 'rId1', type: REL_TYPE.slideLayout, target: '../slideLayouts/slideLayout1.xml' }]);

  const presProps = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentationPr xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}"/>`;
  const viewProps = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:viewPr xmlns:a="${A_NS}" xmlns:r="${R_NS}" xmlns:p="${P_NS}"><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr snapToGrid="0"><p:cViewPr varScale="1"><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr></p:cSldViewPr></p:slideViewPr></p:viewPr>`;

  const props = docProps(cleanName, now);
  const entries = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'ppt/presentation.xml', data: pptxPresentation(total) },
    { name: 'ppt/_rels/presentation.xml.rels', data: presRels },
    { name: 'ppt/presProps.xml', data: presProps },
    { name: 'ppt/viewProps.xml', data: viewProps },
    { name: 'ppt/theme/theme1.xml', data: pptxTheme() },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: pptxSlideMaster() },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: masterRels },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: pptxSlideLayout() },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: layoutRels },
    ...slideParts.flatMap((part, i) => [part, { name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: slideRels }]),
    { name: 'docProps/core.xml', data: props.core },
    { name: 'docProps/app.xml', data: props.app },
  ];

  return {
    format: 'pptx',
    title: cleanName,
    filename: sanitizeFilename(filename, 'pptx', cleanName, now),
    mime: DOC_FORMATS.pptx.mime,
    bytes: zip(entries, now),
    slides: total,
    bullets: totalBullets,
  };
}

/* --------------------------------- PDF ---------------------------------- */

// Helvetica / Helvetica-Bold advance widths for ASCII 32–126 (per 1000 units).
const W_REG = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611,
  722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const W_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611,
  722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

// Unicode punctuation → WinAnsi byte (so smart quotes and dashes print properly).
const WINANSI_EXTRA = {
  '\u20ac': 0x80, '\u201a': 0x82, '\u0192': 0x83, '\u201e': 0x84, '\u2026': 0x85, '\u2020': 0x86, '\u2021': 0x87,
  '\u02c6': 0x88, '\u2030': 0x89, '\u0160': 0x8a, '\u2039': 0x8b, '\u0152': 0x8c, '\u017d': 0x8e, '\u2018': 0x91,
  '\u2019': 0x92, '\u201c': 0x93, '\u201d': 0x94, '\u2022': 0x95, '\u2013': 0x96, '\u2014': 0x97, '\u02dc': 0x98,
  '\u2122': 0x99, '\u0161': 0x9a, '\u203a': 0x9b, '\u0153': 0x9c, '\u017e': 0x9e, '\u0178': 0x9f, '\u00a0': 0x20,
};

/** Encode a Unicode string into WinAnsi bytes (unsupported glyphs are folded/dropped). */
function winAnsiBytes(text) {
  const out = [];
  const chars = Array.from(String(text ?? ''));
  for (const ch of chars) {
    if (WINANSI_EXTRA[ch] !== undefined) {
      out.push(WINANSI_EXTRA[ch]);
      continue;
    }
    const cp = ch.codePointAt(0);
    if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) {
      out.push(cp);
      continue;
    }
    if (cp === 0x0a || cp === 0x0d || cp === 0x09) {
      out.push(0x20);
      continue;
    }
    // Fold accented letters / full-width forms to ASCII; drop emoji & symbols.
    const folded = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    const fc = folded.charCodeAt(0);
    if (folded && fc >= 0x20 && fc <= 0x7e) out.push(fc);
  }
  return Buffer.from(out);
}

function textWidth(buffer, bold, size) {
  const table = bold ? W_BOLD : W_REG;
  let units = 0;
  for (const b of buffer) {
    if (b >= 32 && b <= 126) units += table[b - 32];
    else units += b === 0x95 ? 350 : 556;
  }
  return (units / 1000) * size;
}

function pdfEscape(buf) {
  const out = [];
  for (const b of buf) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) out.push(0x5c, b);
    else if (b >= 0x20) out.push(b);
  }
  return Buffer.from(out);
}

/** Word-wrap one paragraph into lines (by measured width), breaking long words. */
function wrapText(text, bold, size, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  let lineBuf = null;
  const flush = () => {
    if (line) lines.push(lineBuf);
    line = '';
    lineBuf = null;
  };
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    const candBuf = winAnsiBytes(candidate);
    if (textWidth(candBuf, bold, size) <= maxWidth) {
      line = candidate;
      lineBuf = candBuf;
      continue;
    }
    if (line) flush();
    // The word alone may be wider than the line: hard-break it by characters.
    let rest = Array.from(word);
    let chunk = '';
    while (rest.length) {
      const next = chunk + rest[0];
      const nextBuf = winAnsiBytes(next);
      if (chunk && textWidth(nextBuf, bold, size) > maxWidth) {
        lines.push(winAnsiBytes(chunk));
        chunk = '';
        continue;
      }
      chunk = next;
      rest.shift();
    }
    if (chunk) {
      line = chunk;
      lineBuf = winAnsiBytes(chunk);
    }
  }
  flush();
  return lines.length ? lines : [Buffer.alloc(0)];
}

const PDF_COLORS = {
  ink: [0.227, 0.114, 0.086], // #3A1D16
  red: [0.486, 0.078, 0.11], // #7C141C
  pine: [0.122, 0.361, 0.275], // #1F5C46
  gold: [0.475, 0.329, 0.063], // #7A5410
  muted: [0.435, 0.329, 0.278], // #6F5447
  rule: [0.788, 0.573, 0.165], // #C9922A
};

/** Build a real PDF 1.4 file on A4 pages with Helvetica text. */
export function createPdf({ title, content, filename, now = new Date() } = {}) {
  const cleanName = cleanTitle(title) || 'Cocoa document';
  const raw = contentText(content);
  const blocks = parseBlocks(raw);
  if (!blocks.length) throw err('content_required', 'document content is empty');

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X = 56;
  const MARGIN_TOP = 62;
  const MARGIN_BOTTOM = 58;
  const MAX_W = PAGE_W - MARGIN_X * 2;

  const pages = [];
  let ops = [];
  let y = PAGE_H - MARGIN_TOP;

  const newPage = () => {
    if (ops.length) pages.push(ops);
    if (pages.length >= LIMITS.maxPdfPages) throw err('doc_too_long', `PDF exceeds ${LIMITS.maxPdfPages} pages`);
    ops = [];
    y = PAGE_H - MARGIN_TOP;
  };
  const ensure = (needed) => {
    if (y - needed < MARGIN_BOTTOM) newPage();
  };
  const addText = (buf, x, yPos, { font = 'F1', size = 11, color = PDF_COLORS.ink } = {}) => {
    if (!buf.length) return;
    ops.push(
      `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg`,
      'BT',
      `/${font} ${size} Tf`,
      `1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm`,
      `(${pdfEscape(buf).toString('latin1')}) Tj`,
      'ET'
    );
  };
  const addRule = (yPos, x1 = MARGIN_X, x2 = PAGE_W - MARGIN_X, width = 0.9, color = PDF_COLORS.rule) => {
    ops.push(
      `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} RG`,
      `${width} w`,
      `${x1.toFixed(2)} ${yPos.toFixed(2)} m ${x2.toFixed(2)} ${yPos.toFixed(2)} l S`
    );
  };

  // Title block.
  const titleSize = 22;
  for (const line of wrapText(cleanName, true, titleSize, MAX_W)) {
    ensure(titleSize + 8);
    y -= titleSize + 2;
    addText(line, MARGIN_X, y, { font: 'F2', size: titleSize, color: PDF_COLORS.red });
    y -= 4;
  }
  y -= 8;
  addRule(y);
  y -= 18;

  const HEAD = {
    1: { size: 16, color: PDF_COLORS.red, before: 14, after: 7 },
    2: { size: 13.5, color: PDF_COLORS.pine, before: 12, after: 5 },
    3: { size: 11.5, color: PDF_COLORS.gold, before: 10, after: 4 },
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      const st = HEAD[block.level] || HEAD[3];
      const lines = wrapText(block.text, true, st.size, MAX_W);
      y -= st.before;
      for (let i = 0; i < lines.length; i++) {
        // Keep a heading with at least one following line of text.
        ensure(st.size + 6 + (i === lines.length - 1 ? st.size : 0));
        y -= st.size + 3;
        addText(lines[i], MARGIN_X, y, { font: 'F2', size: st.size, color: st.color });
        y -= 3;
      }
      y -= st.after;
      continue;
    }
    if (block.type === 'bullet') {
      const size = 11;
      const lineH = 15.4;
      const indent = 14;
      const lines = wrapText(block.text, false, size, MAX_W - indent);
      ensure(lineH);
      y -= lineH;
      addText(winAnsiBytes('•'), MARGIN_X + 2, y, { font: 'F1', size, color: PDF_COLORS.gold });
      addText(lines[0], MARGIN_X + indent, y, { font: 'F1', size, color: PDF_COLORS.ink });
      for (let i = 1; i < lines.length; i++) {
        ensure(lineH);
        y -= lineH;
        addText(lines[i], MARGIN_X + indent, y, { font: 'F1', size, color: PDF_COLORS.ink });
      }
      y -= 4;
      continue;
    }
    // Paragraph
    const size = 11;
    const lineH = 15.6;
    const lines = wrapText(block.text, false, size, MAX_W);
    for (const line of lines) {
      ensure(lineH);
      y -= lineH;
      addText(line, MARGIN_X, y, { font: 'F1', size, color: PDF_COLORS.ink });
    }
    y -= 8;
  }
  if (ops.length) pages.push(ops);
  if (!pages.length) pages.push([]);

  // Footer on every page (page N / total), centered near the bottom margin.
  const total = pages.length;
  const stampDate = new Date(now);
  const pdfDate = `D:${stampDate.getUTCFullYear()}${String(stampDate.getUTCMonth() + 1).padStart(2, '0')}${String(stampDate.getUTCDate()).padStart(2, '0')}${String(stampDate.getUTCHours()).padStart(2, '0')}${String(stampDate.getUTCMinutes()).padStart(2, '0')}${String(stampDate.getUTCSeconds()).padStart(2, '0')}Z`;
  const trimmedTitle = cleanName.slice(0, 60);
  const pageStreams = pages.map((pageOps, index) => {
    const label = winAnsiBytes(`Cocoa  ·  ${trimmedTitle}  ·  ${index + 1} / ${total}`);
    const x = (PAGE_W - textWidth(label, false, 8.5)) / 2;
    const footer = [
      `${PDF_COLORS.muted[0].toFixed(3)} ${PDF_COLORS.muted[1].toFixed(3)} ${PDF_COLORS.muted[2].toFixed(3)} rg`,
      'BT',
      `/F1 8.5 Tf`,
      `1 0 0 1 ${x.toFixed(2)} 30 Tm`,
      `(${pdfEscape(label).toString('latin1')}) Tj`,
      'ET',
    ];
    return [...pageOps, ...footer].join('\n');
  });

  // Object layout:
  //   1 Catalog, 2 Pages, 3 F1 Helvetica, 4 F2 Helvetica-Bold, 5 Info,
  //   then for each page: page object (6 + 2*i), content stream (7 + 2*i)
  const pageIds = pages.map((_, i) => 6 + i * 2);
  const objects = [];
  objects.push(Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1'));
  objects.push(Buffer.from(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${total} >>`, 'latin1'));
  objects.push(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'latin1'));
  objects.push(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>', 'latin1'));
  const infoTitle = pdfEscape(winAnsiBytes(cleanName)).toString('latin1');
  objects.push(Buffer.from(`<< /Title (${infoTitle}) /Author (Cocoa) /Creator (Cocoa - Hack-mas 2026) /Producer (Cocoa PDF writer) /CreationDate (${pdfDate}) >>`, 'latin1'));
  pageStreams.forEach((streamText, i) => {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    objects.push(
      Buffer.from(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
        'latin1'
      )
    );
    const compressed = zlib.deflateSync(Buffer.from(streamText, 'latin1'), { level: 9 });
    objects.push(Buffer.concat([Buffer.from(`<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), compressed, Buffer.from('\nendstream', 'latin1')]));
  });

  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (chunk) => {
    chunks.push(chunk);
    length += chunk.length;
  };
  push(Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1'));
  objects.forEach((body, i) => {
    offsets.push(length);
    push(Buffer.from(`${i + 1} 0 obj\n`, 'latin1'));
    push(body);
    push(Buffer.from('\nendobj\n', 'latin1'));
  });
  const xrefStart = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  push(Buffer.from(xref + trailer, 'latin1'));

  return {
    format: 'pdf',
    title: cleanName,
    filename: sanitizeFilename(filename, 'pdf', cleanName, now),
    mime: DOC_FORMATS.pdf.mime,
    bytes: Buffer.concat(chunks),
    pages: total,
  };
}

/* ------------------------------ dispatcher ------------------------------ */

/** Build a document of any supported format from tool arguments. */
export function buildDocument(kind, args = {}, now = new Date()) {
  if (kind === 'docx') return createDocx({ title: args.title, content: args.content, filename: args.filename, now });
  if (kind === 'xlsx') return createXlsx({ title: args.title, columns: args.columns, rows: args.rows, sheet_name: args.sheet_name, filename: args.filename, now });
  if (kind === 'pdf') return createPdf({ title: args.title, content: args.content, filename: args.filename, now });
  if (kind === 'pptx') return createPptx({ title: args.title, slides: args.slides, content: args.content, filename: args.filename, now });
  throw err('bad_format', `unknown document format: ${kind}`);
}
