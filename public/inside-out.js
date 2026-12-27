// The care label is a view of Cocoa's existing session, not a second store.
const el = (id) => document.getElementById(id);
function part(tag, value, cls) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (cls) node.className = cls;
  return node;
}

export function createCare({ api, refreshState, newTranscript, renderOpening, closePopover }) {
  const chat = el('care').parentElement;
  const stage = el('sweater');
  let inside = false, pulling = false, id = false, pulled = false, pulledName = '', failed = false;
  let signature, single, drag;
  const spool = el('spool');
  function wind(x) {
    const y = 436 + 36 * x / 306;
    el('trail').setAttribute('d', 'M58 444 Q' + (58 + x/2) + ' ' + (y+16) + ' ' + (58+x) + ' ' + y);
    spool.setAttribute('transform', 'translate(' + (58+x) + ' ' + y + ') rotate(' + (13+1.8*x) + ')');
  }
  function rewind() {
    drag = null;
    wind(0);
  }
  const canDrag = () => inside && single && !drag && !pulling;
  function moveDrag(clientX) {
    drag.x = Math.min(306, Math.max(0, (clientX - drag.start) * 520 / stage.getBoundingClientRect().width));
    wind(drag.x);
  }
  async function endDrag() {
    const { record, x } = drag;
    drag = null;
    // The arrow sits at x = 306; accept from 230 so a thumb that reaches the arrow's edge still counts.
    if (x >= 230 && record.id === single?.id && inside) await pull(record);
    if (!pulled || single) wind(0);
  }
  // Mouse and pen ride pointer events.
  spool.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || !canDrag() || e.button !== 0) return;
    e.preventDefault();
    spool.setPointerCapture(e.pointerId);
    drag = { pointer: e.pointerId, start: e.clientX, x: 0, record: single };
  });
  spool.addEventListener('pointermove', (e) => {
    if (drag?.pointer !== e.pointerId) return;
    moveDrag(e.clientX);
  });
  spool.addEventListener('pointerup', async (e) => {
    if (drag?.pointer !== e.pointerId) return;
    await endDrag();
  });
  spool.addEventListener('pointercancel', () => { if (drag?.pointer !== undefined) rewind(); });
  // Touch rides touch events with preventDefault: Chromium and WebKit cancel a
  // pointer stream once the finger moves, even with touch-action:none on SVG.
  spool.addEventListener('touchstart', (e) => {
    if (!canDrag() || e.touches.length !== 1) return;
    e.preventDefault();
    drag = { touch: e.touches[0].identifier, start: e.touches[0].clientX, x: 0, record: single };
  }, { passive: false });
  spool.addEventListener('touchmove', (e) => {
    if (drag?.touch === undefined) return;
    e.preventDefault();
    const t = [...e.touches].find((p) => p.identifier === drag.touch);
    if (t) moveDrag(t.clientX);
  }, { passive: false });
  spool.addEventListener('touchend', async (e) => {
    if (drag?.touch === undefined) return;
    e.preventDefault();
    if ([...e.touches].some((p) => p.identifier === drag.touch)) return;
    await endDrag();
  }, { passive: false });
  spool.addEventListener('touchcancel', () => { if (drag?.touch !== undefined) rewind(); });
  const tr = (en, ind) => id ? ind : en;

  function flip(open) {
    if (pulling) return;
    closePopover();
    rewind();
    inside = open;
    signature = '';
    pulled = failed = false;
    pulledName = '';
    chat.classList.toggle('inside', open);
    stage.classList.toggle('inside', open);
    stage.classList.remove('turning');
    void stage.getBoundingClientRect();
    stage.classList.add('turning');
    renderOpening();
    const target = open ? el('care-title') : el('turn').hidden ? el('input') : el('turn');
    target.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 940px)').matches) {
      stage.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }

  async function pull(memory) {
    if (pulling) return;
    const shown = memory.text.length > 90 ? memory.text.slice(0, 87) + '…' : memory.text;
    if (!memory.demo && !window.confirm(tr(`Remove “${shown}” from Cocoa’s memory and start a fresh chat?`, `Hapus “${shown}” dari ingatan Cocoa dan mulai obrolan baru?`))) return;
    pulling = true;
    failed = pulled = false;
    renderOpening();
    try {
      const result = await api('/api/memory/' + encodeURIComponent(memory.id), { method: 'DELETE' });
      newTranscript();
      const st = await refreshState();
      if (result?.removed !== 1 || !st || st.memory.some(m => m.id === memory.id) ||
          st.stitches.some(s => s.kind === 'memory' && s.ref === memory.id)) throw new Error('unconfirmed');
      pulled = true;
      pulledName = memory.text;
    } catch {
      failed = true;
    } finally {
      pulling = false;
      renderOpening();
      if (window.matchMedia('(max-width: 940px)').matches) {
        el('care').scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
      el('care-title').focus({ preventScroll: true });
    }
  }

  function render(state, lang, busy) {
    id = lang === 'id';
    const memories = state?.memory || [];
    const n = memories.length;
    // The pink ball always pulls the top thread in the list (the newest fact).
    const top = n ? memories[n - 1] : null;
    if (top?.id !== single?.id) rewind();
    single = top;
    el('loose-strand').classList.toggle('draggable', !!single);
    const bells = state?.reminders || [];
    const delivered = (state?.fired || []).filter(r => state.inbox.some(m => m.reminderId === r.id));
    const hasBell = Boolean(bells.length || delivered.length);
    el('turn').hidden = !n && !hasBell;
    el('turn').disabled = busy || pulling;
    el('turn').textContent = tr('↻  Turn inside out', '↻  Balik sweater');
    el('turn-back').textContent = tr('↻  Back to chat', '↻  Kembali ke chat');
    el('turn-back').disabled = pulling;
    el('btn-reset').disabled = inside;
    el('care').hidden = !inside;
    el('knit-band').classList.toggle('has-thread', !!n);
    const cinnamon = memories.some(m => m.demo && /cinnamon|kayu manis/i.test(m.text));
    el('knit-count').textContent = cinnamon && n === 1 ? tr('CINNAMON', 'KAYU MANIS')
      : n + tr(n === 1 ? ' MEMORY' : ' MEMORIES', ' INGATAN');
    if (!inside) return;
    el('care-tally').textContent = String(n).padStart(2, '0');
    el('care-name').textContent = tr(n === 1 ? 'MEMORY' : 'MEMORIES', 'INGATAN');
    el('care-bell').textContent = bells.length ? bells.length + tr(' PENDING', ' MENUNGGU')
      : delivered.length ? tr('DELIVERED', 'TERKIRIM') : tr('NO BELLS', 'TANPA BEL');
    el('loose-strand').classList.toggle('gone', !n);
    el('care-label').textContent = tr('Cocoa  /  Care instructions', 'Cocoa  /  Petunjuk perawatan');
    el('care-title').textContent = pulled
      ? (hasBell ? tr('One thread gone. Bell intact.', 'Benang lepas. Lonceng tetap ada.') : tr('One thread gone.', 'Satu benang lepas.'))
      : tr('Inside my sweater', 'Di balik sweaterku');
    el('care-lead').textContent = pulled
      ? (n ? (hasBell
            ? tr('The pulled thread is gone for good. Pull another, or close this tab — your reminder is kept.', 'Benang yang ditarik sudah hilang. Tarik yang lain, atau tutup tab ini — pengingatmu tetap aman.')
            : tr('The pulled thread is gone for good. Pull another, or go back to chat.', 'Benang yang ditarik sudah hilang. Tarik yang lain, atau kembali ke chat.'))
        : bells.length ? tr('Close this tab. Come back in the same browser for your reminder.', 'Tutup tab ini. Buka lagi di browser yang sama untuk melihat pengingatmu.')
        : tr('I’ve started a fresh chat for you.', 'Aku sudah membuka obrolan baru untukmu.'))
      : n === 1 ? tr('Drag the pink ball to the arrow to forget this fact and start a fresh chat.', 'Geser gulungan merah muda ke panah untuk menghapus ingatan ini dan memulai obrolan baru.')
      : n ? tr('Drag the pink ball to the arrow to forget the top thread — or use Pull to forget on any other. Each pull starts a fresh chat.', 'Geser gulungan merah muda ke panah untuk menghapus benang paling atas — atau tekan Tarik untuk hapus di benang lain. Setiap tarikan memulai obrolan baru.')
        : tr('No saved facts in this sweater.', 'Belum ada ingatan yang tersimpan di sweater ini.');
    // The concept line belongs to the exact moment it is true: the cinnamon
    // thread is gone and the bell that was knitted beside it is still kept.
    const motto = el('care-motto');
    const showMotto = pulled && hasBell && /cinnamon|kayu manis/i.test(pulledName);
    motto.hidden = !showMotto;
    if (showMotto) motto.textContent = tr('Forgot the cinnamon. Kept the promise.', 'Lupa kayu manisnya. Janjinya tetap ditepati.');
    el('care-status').textContent = failed
      ? tr('Couldn’t verify the change. Check again before retrying.', 'Perubahan belum bisa dikonfirmasi. Periksa lagi sebelum mengulang.')
      : pulling ? tr('Checking the stitches…', 'Memeriksa rajutan…') : '';
    el('care-scope').textContent = tr('This removes a saved fact from Cocoa. Separate reminders, past searches, briefings and data already sent to providers stay as they are.',
      'Hanya ingatan tersimpan di Cocoa yang dihapus. Pengingat, pencarian, pesan pagi dan data yang sudah dikirim ke penyedia tetap ada.');
    const next = JSON.stringify([lang, memories.map(m => m.id), bells.map(r => r.id), delivered.map(r => r.id), pulled, pulling, pulledName]);
    if (signature === next) return;
    signature = next;
    const list = el('care-list');
    list.replaceChildren();
    if (!n) list.append(part('div', tr('0 saved facts', '0 ingatan tersimpan'), 'empty-tag'));
    for (const m of memories.slice().reverse()) {
      const row = part('article', '', 'thread');
      const label = part('div', '');
      label.append(part('small', tr('Saved memory', 'Ingatan tersimpan')), part('strong', m.text));
      const btn = part('button', tr('Pull to forget', 'Tarik untuk hapus'), 'btn pull');
      btn.type = 'button';
      btn.disabled = pulling;
      btn.setAttribute('aria-label', btn.textContent + ' · ' + m.text);
      btn.addEventListener('click', () => pull(m));
      row.append(label, btn);
      list.append(row);
    }
    const kept = el('care-kept');
    kept.replaceChildren();
    for (const bell of [...bells, ...delivered]) {
      const row = part('article', '', 'thread kept');
      const label = part('div', '');
      label.append(part('small', tr('Reminder', 'Pengingat')), part('strong', bell.text));
      row.append(label, part('span', bell.firedAt ? tr('✓ Delivered', '✓ Terkirim') : tr('Still set', 'Tetap aktif'), 'kept-state'));
      kept.append(row);
    }
  }
  el('turn').addEventListener('click', () => flip(true));
  el('turn-back').addEventListener('click', () => flip(false));
  document.addEventListener('keydown', e => { if (inside && e.key === 'Escape') flip(false); });
  return { render, get active() { return inside; } };
}
