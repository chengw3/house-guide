// House Guide editor - runs locally via tools/editor_server.py. Never deployed.
import { h, clear } from '/site/shared/dom.js';
import { normalizeContent, uniqueId, allIds, photoFor } from '/site/shared/model.js';

const $ = (id) => document.getElementById(id);
const treeEl = $('tree'), panelEl = $('panel'), stateEl = $('save-state');
const url = (src) => '/site/' + src;

let C = null;                 // content being edited (normalized)
let sel = { type: 'house' };  // current selection
let dirty = false, saving = false, saveTimer = null, lastIssues = { errors: [], warnings: [] }, version = '', conflict = false;
const undoStack = [];
// Previous photo per slot ("spot:<id>:<photoId>" | "step:<guide>:<n>" | "blueprint"), shown faded while re-checking highlights.
// Kept in this browser's storage so it survives a reload.
const oldPhotos = (() => {
  const KEY = 'house-editor:old-photos';
  let m = {};
  try { m = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* storage unavailable */ }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* ignore */ } };
  return { get: (k) => m[k] || null, set: (k, v) => { m[k] = v; persist(); } };
})();
let focusSnap = null;

// ---------------------------------------------------------------- server
async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'X-House-Editor': '1', ...(opts.headers || {}) } });
  const type = res.headers.get('Content-Type') || '';
  const data = type.includes('json') ? await res.json() : await res.blob();
  if (!res.ok) throw new Error(data.error || `Server error ${res.status}`);
  return data;
}

async function load() {
  try {
    const r = await api('/api/content');
    C = normalizeContent(r.content || {});
    version = r.version || '';
  } catch (e) {
    setState(e.message, 'error');
    panelEl.append(h('div', { class: 'box errbox' }, h('h1', null, 'Could not load content.json'), h('p', null, e.message)));
    return;
  }
  setState('All changes saved');
  const m = location.hash.match(/^#(\w+):(.+)$/) || location.hash.match(/^#(\w+)$/);
  if (m) { sel = { type: m[1], id: m[2] ? decodeURIComponent(m[2]) : undefined }; if (!findSel()) sel = { type: 'house' }; }
  renderTree();
  renderPanel();
  refreshIssues();
}

function setState(text, cls = '') {
  stateEl.textContent = text;
  stateEl.className = 'pill ' + cls;
}

function changed({ tree = true, panel = false } = {}) {
  dirty = true;
  setState('Saving…', 'dirty');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 900);
  if (tree) renderTree();
  if (panel) renderPanel();
}

async function save() {
  if (!dirty || saving || conflict) return;
  saving = true;
  dirty = false;
  try {
    const r = await api('/api/content', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Base-Version': version }, body: JSON.stringify(C) });
    version = r.version || version;
    lastIssues = r;
    setState(r.errors.length ? `Saved · ${r.errors.length} problem${r.errors.length > 1 ? 's' : ''} to fix` : 'All changes saved', r.errors.length ? 'error' : '');
  } catch (e) {
    dirty = true;
    if (/changed outside the editor/.test(e.message)) {
      conflict = true;
      setState('Not saved – content changed outside the editor', 'error');
      if (confirm(e.message + '\n\nReload now?')) { dirty = false; location.reload(); }
    } else setState('Not saved: ' + e.message, 'error');
  } finally {
    saving = false;
    if (dirty) { clearTimeout(saveTimer); saveTimer = setTimeout(save, 900); }
  }
}

async function flush() {
  clearTimeout(saveTimer);
  while (saving) await new Promise((r) => setTimeout(r, 100));
  if (dirty) await save();
}

async function refreshIssues() {
  try { lastIssues = await api('/api/check'); } catch { /* ignore */ }
}

window.addEventListener('beforeunload', (e) => { if (dirty || saving) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- undo
const snapshot = () => JSON.stringify(C);
function pushUndo(snap = snapshot()) {
  undoStack.push(snap);
  if (undoStack.length > 60) undoStack.shift();
  $('btn-undo').disabled = false;
}
function mutate(fn, opts = { panel: true }) {
  pushUndo();
  fn();
  changed(opts);
}
function undo() {
  const snap = undoStack.pop();
  if (!snap) return;
  C = normalizeContent(JSON.parse(snap));
  if (!findSel()) sel = { type: 'house' };
  $('btn-undo').disabled = !undoStack.length;
  changed({ tree: true, panel: true });
  toast('Undone');
}

// ---------------------------------------------------------------- helpers
const byId = (list, id) => list.find((x) => x.id === id);
function findSel() {
  const lists = { area: C.areas, spot: C.spots, item: C.items, guide: C.guides, todo: C.todo };
  return lists[sel.type] ? byId(lists[sel.type], sel.id) : true;
}
function select(s) {
  sel = s;
  history.replaceState(null, '', '#' + s.type + (s.id ? ':' + encodeURIComponent(s.id) : ''));
  renderTree();
  renderPanel();
  panelEl.scrollTop = 0;
  window.scrollTo(0, 0);
}
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, ms);
}
const itemsIn = (spotId) => C.items.filter((i) => i.places.some((p) => p.spotId === spotId));
const spotsIn = (areaId) => C.spots.filter((s) => s.areaId === areaId);
const needsZh = (x) => !x.zh;

function itemWarnings(it) {
  if (!it.places.length) return 'not placed';
  if (it.places.some((p) => p.needsCheck)) return 'check highlight';
  if (it.places.some((p) => !p.highlight && photoFor(byId(C.spots, p.spotId), p.photoId))) return 'no highlight';
  if (needsZh(it)) return 'no 中文';
  return '';
}

// Text inputs edit the object in place; one undo step per focus.
function field(label, obj, key, o = {}) {
  const input = h(o.textarea ? 'textarea' : 'input', { placeholder: o.placeholder || '', lang: o.lang || null, rows: o.textarea ? 3 : null });
  input.value = obj[key] || '';
  input.addEventListener('focus', () => { focusSnap = snapshot(); });
  input.addEventListener('input', () => {
    if (focusSnap) { pushUndo(focusSnap); focusSnap = null; }
    obj[key] = input.value;
    o.onInput?.(input.value);
    changed({ tree: !!o.tree });
  });
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, o.hint ? h('span', { class: 'hint' }, o.hint) : null);
}

function keywordsField(obj, hint = 'Other words guests might type, in English or Chinese, separated by commas.') {
  const proxy = { v: obj.keywords.join(', ') };
  return field('Search words', proxy, 'v', {
    hint, onInput: (v) => { obj.keywords = v.split(/[,，、]/).map((s) => s.trim()).filter(Boolean); },
  });
}

function nameFields(obj, nameKey = 'name', label = 'Name') {
  return h('div', { class: 'row' },
    field(label, obj, nameKey, { tree: true }),
    field('Chinese (繁體)', obj, 'zh', { tree: true, lang: 'zh-Hant', hint: 'Leave empty – Claude can fill it in.' }));
}

function btn(label, onClick, cls = '') {
  const b = h('button', { type: 'button', class: 'ed-btn ' + cls }, label);
  b.addEventListener('click', onClick);
  return b;
}

function moveIn(list, obj, dir, sameGroup = () => true) {
  const i = list.indexOf(obj);
  let j = i + dir;
  while (j >= 0 && j < list.length && !sameGroup(list[j])) j += dir;
  if (j < 0 || j >= list.length) return;
  mutate(() => { list.splice(i, 1); list.splice(j, 0, obj); }, { panel: false });
}

function guestLink(hash) {
  return btn('View on guest site ↗', async () => {
    const w = window.open('about:blank', '_blank');
    await flush();
    if (w) w.location = '/site/' + hash;
  });
}

// ---------------------------------------------------------------- photos
async function decodeImage(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* try <img> */ }
  const src = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  } catch { return null; }
}

// Resize on a canvas. Re-encoding drops ALL photo metadata (GPS location, camera, time).
async function processPhoto(file, { maxEdge = 1600, keepPng = false } = {}) {
  let source = await decodeImage(file);
  if (!source) {
    setState('Converting photo…', 'dirty');
    const converted = await api('/api/convert', { method: 'POST', body: file });
    source = await decodeImage(converted);
    if (!source) throw new Error('Could not read this photo. Export it as JPEG from Photos and try again.');
  }
  const w0 = source.width || source.naturalWidth, h0 = source.height || source.naturalHeight;
  const scale = Math.min(1, maxEdge / Math.max(w0, h0));
  const tw = Math.round(w0 * scale), th = Math.round(h0 * scale);
  let cur = source, cw = w0, ch = h0;
  while (cw / 2 >= tw && ch / 2 >= th) { // halve in steps (smoother) until within 2x of the target
    const c = document.createElement('canvas');
    c.width = Math.round(cw / 2); c.height = Math.round(ch / 2);
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(cur, 0, 0, c.width, c.height);
    cur = c; cw = c.width; ch = c.height;
  }
  const out = document.createElement('canvas');
  out.width = tw; out.height = th;
  const ctx = out.getContext('2d');
  const png = keepPng && /png|svg/.test(file.type);
  if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, tw, th); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, tw, th);
  const blob = await new Promise((r) => out.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.85));
  return { blob, w: tw, h: th, ext: png ? 'png' : 'jpg' };
}

async function uploadPhoto(file, name, opts) {
  setState('Processing photo…', 'dirty');
  const p = await processPhoto(file, opts);
  const r = await api(`/api/image?name=${encodeURIComponent(name)}&ext=${p.ext}`, { method: 'POST', body: p.blob });
  setState('Photo added');
  return { src: r.src, w: p.w, h: p.h };
}

// A drop zone / file picker. onFile(file) is awaited.
function photoPicker(label, onFile) {
  const input = h('input', { type: 'file', accept: 'image/*,.heic,.heif', hidden: true });
  const zone = h('div', { class: 'drop', tabindex: '0', role: 'button' }, label, h('div', { class: 'hint' }, 'Click to choose, or drag a photo here (iPhone HEIC is fine).'));
  const run = async (file) => {
    if (!file) return;
    try { await onFile(file); } catch (e) { console.error(e); setState('Photo not added', 'error'); toast('Photo not added: ' + e.message, 8000); }
  };
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => run(input.files[0]));
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); run(e.dataTransfer.files[0]); });
  return h('div', null, zone, input);
}

const PHOTO_TIPS = 'Tips: shoot in landscape, step back so a landmark (handle, edge) is visible, lights on, phone level.';

// ---------------------------------------------------------------- highlight editor
// photo {src,w,h}; value = highlight|null; tools ['rect','dot']; others [{...hl,label}]
function highlightEditor({ photo, value, tools = ['rect', 'dot'], others = [], onChange, onionSrc = null, help }) {
  if (!photo) return h('div', { class: 'he-empty' }, 'Add a photo first, then you can mark where things are.');
  let cur = value ? { ...value } : null;
  let tool = cur?.shape || tools[0];
  const stage = h('div', { class: 'he-stage', tabindex: '0', style: { '--ar': `${photo.w} / ${photo.h}` }, 'aria-label': 'Highlight editor. Arrow keys nudge.' },
    h('img', { src: url(photo.src), alt: '' }));
  let onion = null;
  if (onionSrc) {
    onion = h('img', { class: 'onion', src: url(onionSrc), alt: '' });
    onion.addEventListener('error', () => { onion.remove(); onionLabel?.remove(); });
    stage.append(onion);
  }
  let onionLabel = null;
  for (const o of others) {
    if (!o) continue;
    const el = h('div', { class: 'he-other ' + o.shape, style: { left: o.x + '%', top: o.y + '%', ...(o.shape === 'rect' ? { width: o.w + '%', height: o.h + '%' } : {}) } },
      o.label ? h('span', null, o.label) : null);
    stage.append(el);
  }
  const mark = h('div', { class: 'he-cur', hidden: true });
  stage.append(mark);

  const nums = {};
  const numBox = h('span', { class: 'he-tools' });
  const toolBtns = {};
  const tb = h('div', { class: 'he-tools' });
  if (tools.length > 1) {
    for (const t of tools) {
      toolBtns[t] = btn(t === 'rect' ? '▭ Box' : '● Dot', () => {
        tool = t;
        if (cur && cur.shape !== t) {
          cur = t === 'dot' ? { shape: 'dot', x: r1(cur.x + (cur.w || 0) / 2), y: r1(cur.y + (cur.h || 0) / 2) }
            : { shape: 'rect', x: clamp(cur.x - 6), y: clamp(cur.y - 6), w: 12, h: 12 };
          commit();
        }
        paintTools();
      }, 'ed-small');
      tb.append(toolBtns[t]);
    }
  }
  tb.append(btn('Clear', () => { cur = null; commit(); }, 'ed-small'), numBox);
  if (onion) {
    const cb = h('input', { type: 'checkbox', checked: true });
    cb.addEventListener('change', () => { onion.hidden = !cb.checked; });
    onionLabel = h('label', { class: 'num' }, cb, 'Show old photo (faded)');
    tb.append(onionLabel);
  }

  function paintTools() { for (const [t, b] of Object.entries(toolBtns)) b.classList.toggle('on', t === tool); }
  function paint() {
    mark.hidden = !cur;
    clear(mark);
    clear(numBox);
    if (!cur) { numBox.append(h('span', { class: 'hint' }, tool === 'dot' ? 'Click the photo to place a dot.' : 'Drag on the photo to draw a box.')); return; }
    mark.className = 'he-cur ' + cur.shape;
    mark.style.left = cur.x + '%';
    mark.style.top = cur.y + '%';
    mark.style.width = cur.shape === 'rect' ? cur.w + '%' : '';
    mark.style.height = cur.shape === 'rect' ? cur.h + '%' : '';
    if (cur.shape === 'rect') for (const c of ['nw', 'ne', 'sw', 'se']) mark.append(h('span', { class: 'he-h ' + c, dataset: { h: c } }));
    for (const k of cur.shape === 'rect' ? ['x', 'y', 'w', 'h'] : ['x', 'y']) {
      const inp = h('input', { type: 'number', step: '0.5', min: '0', max: '100', value: String(cur[k]) });
      inp.addEventListener('change', () => { cur[k] = clamp(+inp.value); commit(); });
      nums[k] = inp;
      numBox.append(h('label', { class: 'num' }, k, inp));
    }
  }
  function commit() { paint(); onChange(cur ? { ...cur } : null); }

  const pt = (e) => {
    const r = stage.getBoundingClientRect();
    return { x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) };
  };
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const p = pt(e);
    const handle = e.target.dataset?.h;
    try { stage.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
    if (handle && cur) drag = { mode: 'resize', handle, start: { ...cur } };
    else if (cur && (e.target === mark || mark.contains(e.target))) drag = { mode: 'move', from: p, start: { ...cur } };
    else if (tool === 'dot') { cur = { shape: 'dot', x: p.x, y: p.y }; drag = { mode: 'move', from: p, start: { ...cur } }; paint(); }
    else { cur = { shape: 'rect', x: p.x, y: p.y, w: 0, h: 0 }; drag = { mode: 'draw', from: p }; paint(); }
    e.preventDefault();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const p = pt(e);
    if (drag.mode === 'draw') {
      cur = { shape: 'rect', x: Math.min(p.x, drag.from.x), y: Math.min(p.y, drag.from.y), w: Math.abs(p.x - drag.from.x), h: Math.abs(p.y - drag.from.y) };
    } else if (drag.mode === 'move') {
      const s = drag.start, dx = p.x - drag.from.x, dy = p.y - drag.from.y;
      const maxX = s.shape === 'rect' ? 100 - s.w : 100, maxY = s.shape === 'rect' ? 100 - s.h : 100;
      cur = { ...s, x: Math.min(maxX, Math.max(0, s.x + dx)), y: Math.min(maxY, Math.max(0, s.y + dy)) };
    } else if (drag.mode === 'resize') {
      const s = drag.start;
      let x1 = s.x, y1 = s.y, x2 = s.x + s.w, y2 = s.y + s.h;
      if (drag.handle.includes('w')) x1 = p.x; else x2 = p.x;
      if (drag.handle.includes('n')) y1 = p.y; else y2 = p.y;
      cur = { shape: 'rect', x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
    }
    paint();
  });
  const end = () => {
    if (!drag) return;
    drag = null;
    if (cur?.shape === 'rect' && (cur.w < 1.5 || cur.h < 1.5)) {
      // a click without a drag: make a small box around the point
      cur = { shape: 'rect', x: clamp(cur.x - 6), y: clamp(cur.y - 6), w: 12, h: 12 };
    }
    cur = roundHl(cur);
    commit();
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('keydown', (e) => {
    if (!cur) return;
    const step = e.shiftKey ? 2 : 0.5;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    cur.x = clamp(cur.x + d[0]);
    cur.y = clamp(cur.y + d[1]);
    commit();
  });

  paint();
  paintTools();
  return h('div', { class: 'he' }, help ? h('p', { class: 'hint' }, help) : null, tb, stage);
}
const clamp = (v) => Math.min(100, Math.max(0, Math.round(v * 10) / 10));
const r1 = (v) => Math.round(v * 10) / 10;
function roundHl(hl) {
  if (!hl) return null;
  const o = { ...hl, x: r1(hl.x), y: r1(hl.y) };
  if (hl.shape === 'rect') { o.w = r1(Math.min(hl.w, 100 - o.x)); o.h = r1(Math.min(hl.h, 100 - o.y)); }
  return o;
}

// ---------------------------------------------------------------- tree
function renderTree() {
  clear(treeEl);
  const node = (label, s, { level = 0, zh = '', warn = '' } = {}) => {
    const b = h('button', { type: 'button', class: `t-node t-l${level}` + (sel.type === s.type && sel.id === s.id ? ' sel' : '') },
      h('span', null, label || '(no name)'), zh ? h('span', { class: 'zhs' }, zh) : null, warn ? h('span', { class: 'warn', title: warn }, '⚠ ' + warn) : null);
    b.addEventListener('click', () => select(s));
    return b;
  };
  const section = (title, addLabel, onAdd) => h('div', { class: 't-sec' }, h('span', { class: 'grow' }, title), addLabel ? btn(addLabel, onAdd, 'ed-small') : null);

  treeEl.append(node('House & floor plan', { type: 'house' }, { warn: C.house.blueprint ? '' : 'no floor plan' }));
  treeEl.append(section('Rooms › spots › things', '+ Room', addArea));
  for (const a of C.areas) {
    treeEl.append(node(a.name, { type: 'area', id: a.id }, { zh: a.zh, warn: !a.highlight && C.house.blueprint ? 'not on plan' : '' }));
    for (const s of spotsIn(a.id)) {
      treeEl.append(node(s.name, { type: 'spot', id: s.id }, { level: 1, zh: s.zh, warn: s.photos.length ? '' : 'no photo' }));
      for (const it of itemsIn(s.id)) treeEl.append(node(it.name, { type: 'item', id: it.id }, { level: 2, warn: itemWarnings(it) }));
    }
  }
  const loose = C.items.filter((i) => !i.places.length || i.places.every((p) => !byId(C.spots, p.spotId)));
  if (loose.length) {
    treeEl.append(section('Not placed yet'));
    for (const it of loose) treeEl.append(node(it.name, { type: 'item', id: it.id }, { level: 1, warn: 'not placed' }));
  }
  treeEl.append(section('How-to', '+ How-to', addGuide));
  for (const g of C.guides) treeEl.append(node(g.title, { type: 'guide', id: g.id }, { zh: g.zh, warn: needsZh(g) ? 'no 中文' : '' }));
  treeEl.append(section('Things to do', '+ Topic', addTodo));
  for (const t of C.todo) treeEl.append(node(t.title, { type: 'todo', id: t.id }, { zh: t.zh }));
  treeEl.append(section('Search'));
  treeEl.append(node('Search words (synonyms)', { type: 'synonyms' }));
  treeEl.append(node('Check for problems', { type: 'check' }));
}

// ---------------------------------------------------------------- add / delete
function addArea() {
  const name = prompt('Room name (e.g. Kitchen, Bathroom):');
  if (!name?.trim()) return;
  const id = uniqueId(name, allIds(C));
  mutate(() => C.areas.push({ id, name: name.trim(), zh: '', keywords: [], highlight: null }));
  select({ type: 'area', id });
}
function addSpot(areaId) {
  const name = prompt('Spot name (e.g. Sink Drawer (Upper), Hallway Closet):');
  if (!name?.trim()) return;
  const id = uniqueId(name, allIds(C));
  mutate(() => C.spots.push({ id, areaId, name: name.trim(), zh: '', keywords: [], where: '', whereZh: '', photos: [], planHighlight: null }));
  select({ type: 'spot', id });
}
function addItems(spotId, names) {
  const added = [];
  mutate(() => {
    for (const n of names) {
      const id = uniqueId(n, allIds(C));
      C.items.push({ id, name: n, zh: '', keywords: [], note: '', noteZh: '', places: [{ spotId, photoId: '', highlight: null }] });
      added.push(id);
    }
  });
  return added;
}
function addGuide() {
  const name = prompt('How-to title (e.g. Use the washing machine):');
  if (!name?.trim()) return;
  const id = uniqueId(name, allIds(C));
  mutate(() => C.guides.push({ id, title: name.trim(), zh: '', keywords: [], intro: '', introZh: '', needs: [], steps: [{ text: '', textZh: '', photo: null, highlight: null }] }));
  select({ type: 'guide', id });
}
function addTodo() {
  const name = prompt('Topic (e.g. You want to EAT):');
  if (!name?.trim()) return;
  const id = uniqueId(name, allIds(C));
  mutate(() => C.todo.push({ id, title: name.trim(), zh: '', keywords: [], body: '', bodyZh: '', places: [] }));
  select({ type: 'todo', id });
}

function deleteSpots(spotIds) {
  const set = new Set(spotIds);
  C.spots = C.spots.filter((s) => !set.has(s.id));
  for (const it of C.items) it.places = it.places.filter((p) => !set.has(p.spotId));
}
function orphanedBy(spotIds) {
  const set = new Set(spotIds);
  return C.items.filter((i) => i.places.length && i.places.every((p) => set.has(p.spotId)));
}
function confirmDelete(what, spotIds) {
  const lost = orphanedBy(spotIds);
  const extra = lost.length ? `\n\n${lost.length} thing${lost.length > 1 ? 's' : ''} kept only here will also be deleted:\n${lost.slice(0, 12).map((i) => '• ' + i.name).join('\n')}${lost.length > 12 ? '\n…' : ''}` : '';
  if (!confirm(`Delete ${what}?${extra}\n\n(You can undo this.)`)) return false;
  const lostIds = new Set(lost.map((i) => i.id));
  C.items = C.items.filter((i) => !lostIds.has(i.id));
  for (const g of C.guides) g.needs = g.needs.filter((n) => !lostIds.has(n));
  return true;
}

// ---------------------------------------------------------------- panels
function renderPanel() {
  clear(panelEl);
  const obj = findSel();
  if (!obj) { sel = { type: 'house' }; return renderPanel(); }
  if (!['house', 'synonyms', 'check'].includes(sel.type) && obj === true) { sel = { type: 'house' }; return renderPanel(); }
  const views = { house: panelHouse, area: panelArea, spot: panelSpot, item: panelItem, guide: panelGuide, todo: panelTodo, synonyms: panelSynonyms, check: panelCheck };
  views[sel.type](obj);
}

function panelHouse() {
  const H = C.house;
  panelEl.append(h('h1', null, 'House & floor plan'), h('p', { class: 'sub' }, 'Basics shown on the home page, plus the one floor plan used on every item page.'),
    nameFields(H, 'name', 'House name'),
    h('h2', null, 'Contact button'),
    h('div', { class: 'row' }, field('Button text', H.contact, 'label'), field('Phone number for texts', H.contact, 'phone', { hint: 'Leave empty to hide the button. The site is public, so anyone with the link can see this.' })),
    h('h2', null, 'Wi-Fi card (optional)'),
    h('div', { class: 'row' }, field('Network name', H.wifi, 'ssid'), field('Password', H.wifi, 'password', { hint: 'Public site – consider a printed card in the house instead.' })),
    h('h2', null, 'Floor plan'));
  panelEl.append(photoPicker(H.blueprint ? 'Replace floor plan' : 'Add floor plan (photo of a sketch is fine)', async (file) => {
    const p = await uploadPhoto(file, 'floorplan', { maxEdge: 2400, keepPng: true });
    mutate(() => {
      if (H.blueprint) oldPhotos.set('blueprint', H.blueprint.src);
      H.blueprint = { id: 'main', src: p.src, w: p.w, h: p.h };
    });
    if (C.areas.some((a) => a.highlight)) toast('Floor plan replaced – check each room’s box still lines up');
  }));
  if (H.blueprint) {
    panelEl.append(h('h2', null, 'Front door'),
      highlightEditor({
        photo: H.blueprint, tools: ['dot'], value: H.frontDoor ? { shape: 'dot', ...H.frontDoor } : null,
        others: C.areas.map((a) => a.highlight && { ...a.highlight, label: a.name }), onionSrc: oldPhotos.get('blueprint'),
        help: 'Click where guests come in. It shows as “You came in here” on the map.',
        onChange: (v) => mutate(() => { H.frontDoor = v ? { x: v.x, y: v.y } : null; }, { panel: false }),
      }));
  }
}

function panelArea(a) {
  panelEl.append(h('h1', null, a.name || 'Room'), h('p', { class: 'sub' }, 'A room on the floor plan.'),
    nameFields(a), keywordsField(a),
    h('h2', null, 'Mark this room on the floor plan'),
    highlightEditor({
      photo: C.house.blueprint, tools: ['rect'], value: a.highlight,
      others: C.areas.filter((x) => x !== a).map((x) => x.highlight && { ...x.highlight, label: x.name }),
      onionSrc: oldPhotos.get('blueprint'), help: 'Drag a box around the room. Drag inside it to move, corners to resize.',
      onChange: (v) => mutate(() => { a.highlight = v; }, { panel: false }),
    }),
    h('h2', null, 'Spots in this room'),
    h('ul', { class: 'chip-list' }, spotsIn(a.id).map((s) => h('li', null, s.name, btn('Open', () => select({ type: 'spot', id: s.id }), 'ed-small')))),
    h('div', { class: 'actions' },
      btn('+ Add a spot in this room', () => addSpot(a.id), 'ed-primary'),
      btn('↑ Move up', () => moveIn(C.areas, a, -1)), btn('↓ Move down', () => moveIn(C.areas, a, 1)),
      guestLink(`#/area/${a.id}`),
      btn('Delete room', () => {
        const spots = spotsIn(a.id).map((s) => s.id);
        pushUndo();
        if (!confirmDelete(`room “${a.name}” and its ${spots.length} spot(s)`, spots)) { undoStack.pop(); return; }
        deleteSpots(spots);
        C.areas = C.areas.filter((x) => x !== a);
        changed();
        select({ type: 'house' });
      }, 'ed-danger')));
}

function panelSpot(s) {
  const area = byId(C.areas, s.areaId);
  const areaSel = h('select', { class: 'ed-select' }, C.areas.map((a) => h('option', { value: a.id, selected: a.id === s.areaId }, a.name)));
  areaSel.addEventListener('change', () => mutate(() => { s.areaId = areaSel.value; }, { panel: false }));
  panelEl.append(h('h1', null, s.name || 'Spot'), h('p', { class: 'sub' }, `A cupboard, drawer or shelf in the ${area?.name || '…'}. It has a close-up photo.`),
    nameFields(s), keywordsField(s),
    h('div', { class: 'row' },
      field('Where is it? (one sentence)', s, 'where', { placeholder: 'Top drawer, directly under the kitchen sink.' }),
      field('Where – Chinese', s, 'whereZh', { lang: 'zh-Hant' })),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Room'), areaSel),
    h('h2', null, 'Close-up photo'), h('p', { class: 'hint' }, PHOTO_TIPS));

  const cards = h('div', { class: 'photos' });
  s.photos.forEach((p, n) => {
    const replace = photoPicker('Replace', async (file) => {
      const np = await uploadPhoto(file, s.id, {});
      mutate(() => {
        oldPhotos.set(`spot:${s.id}:${p.id}`, p.src);
        const old = { ...p };
        Object.assign(p, { src: np.src, w: np.w, h: np.h });
        for (const it of C.items) for (const pl of it.places) {
          const usesThis = pl.spotId === s.id && (pl.photoId === p.id || (!s.photos.some((x) => x.id === pl.photoId) && n === 0));
          if (usesThis && pl.highlight) pl.needsCheck = true;
        }
        if (Math.abs(old.w / old.h - np.w / np.h) > 0.05) toast('Photo shape changed (portrait/landscape) – highlights will need redrawing');
      });
    });
    cards.append(h('div', { class: 'photo-card' }, h('img', { src: url(p.src), alt: '' }),
      h('div', { class: 'hint', style: { padding: '0 .4rem' } }, s.photos.length > 1 ? `Photo ${n + 1}${n === 0 ? ' (main)' : ''}` : 'Main photo'),
      h('div', { class: 'actions' }, replace,
        btn('Remove', () => { if (confirm('Remove this photo? Highlights on it will be cleared.')) mutate(() => {
          s.photos.splice(n, 1);
          for (const it of C.items) for (const pl of it.places) if (pl.spotId === s.id && (pl.photoId === p.id || (!pl.photoId && n === 0))) { pl.highlight = null; pl.photoId = ''; delete pl.needsCheck; }
        }); }, 'ed-small ed-danger'))));
  });
  panelEl.append(cards, photoPicker(s.photos.length ? '+ Add another photo of this spot' : '+ Add the close-up photo', async (file) => {
    const p = await uploadPhoto(file, s.id, {});
    const ids = new Set(s.photos.map((x) => x.id));
    let pid = s.photos.length ? 'photo-2' : 'main', k = 2;
    while (ids.has(pid)) pid = `photo-${++k}`;
    mutate(() => s.photos.push({ id: pid, src: p.src, w: p.w, h: p.h }));
  }));

  panelEl.append(h('h2', null, 'On the floor plan'),
    highlightEditor({
      photo: C.house.blueprint, tools: ['dot', 'rect'], value: s.planHighlight,
      others: [area?.highlight && { ...area.highlight, label: area.name }, ...spotsIn(s.areaId).filter((x) => x !== s).map((x) => x.planHighlight && { ...x.planHighlight, label: x.name })],
      help: 'Optional: a dot exactly where this spot is, inside its room.',
      onChange: (v) => mutate(() => { s.planHighlight = v; }, { panel: false }),
    }));

  const items = itemsIn(s.id);
  const quick = h('textarea', { rows: 4, placeholder: 'Colander\nMixing Bowl\nStrainer' });
  panelEl.append(h('h2', null, `Things in this spot (${items.length})`),
    h('ul', { class: 'chip-list' }, items.map((it) => h('li', null, it.name, btn('Open', () => select({ type: 'item', id: it.id }), 'ed-small')))),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Quick add – one thing per line'), quick),
    h('div', { class: 'actions' },
      btn('Add these things', () => {
        const names = quick.value.split('\n').map((x) => x.replace(/^[-*•\s]+/, '').trim()).filter(Boolean);
        if (!names.length) return;
        const added = addItems(s.id, names);
        toast(`Added ${added.length} thing${added.length > 1 ? 's' : ''} – open each to mark it on the photo`);
      }, 'ed-primary'),
      btn('↑ Move up', () => moveIn(C.spots, s, -1, (x) => x.areaId === s.areaId)), btn('↓ Move down', () => moveIn(C.spots, s, 1, (x) => x.areaId === s.areaId)),
      guestLink(`#/spot/${s.id}`),
      btn('Delete spot', () => {
        pushUndo();
        if (!confirmDelete(`spot “${s.name}”`, [s.id])) { undoStack.pop(); return; }
        deleteSpots([s.id]);
        changed();
        select(area ? { type: 'area', id: area.id } : { type: 'house' });
      }, 'ed-danger')));
}

function spotSelect(value, onChange) {
  const s = h('select', { class: 'ed-select' }, h('option', { value: '' }, '— choose a spot —'),
    C.areas.map((a) => h('optgroup', { label: a.name }, spotsIn(a.id).map((sp) => h('option', { value: sp.id, selected: sp.id === value }, sp.name)))));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

function panelItem(it) {
  panelEl.append(h('h1', null, it.name || 'Thing'), h('p', { class: 'sub' }, 'Something guests look for. Mark exactly where it is on the spot’s photo.'),
    nameFields(it), keywordsField(it),
    h('div', { class: 'row' }, field('Note (optional)', it, 'note', { placeholder: 'e.g. Gas canisters are in the same drawer.' }), field('Note – Chinese', it, 'noteZh', { lang: 'zh-Hant' })));

  it.places.forEach((pl, n) => {
    const spot = byId(C.spots, pl.spotId);
    const box = h('div', { class: 'box place' });
    box.append(h('h2', { style: { 'margin-top': 0 } }, it.places.length > 1 ? `Place ${n + 1}` : 'Where it is'),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Spot (move it by choosing another)'),
        spotSelect(pl.spotId, (v) => mutate(() => { pl.spotId = v; pl.photoId = ''; pl.highlight = null; delete pl.needsCheck; }))));
    if (spot) {
      if (spot.photos.length > 1) {
        const ps = h('select', { class: 'ed-select' }, spot.photos.map((p, k) => h('option', { value: p.id, selected: p.id === (pl.photoId || spot.photos[0].id) }, `Photo ${k + 1}`)));
        ps.addEventListener('change', () => mutate(() => { pl.photoId = ps.value; pl.highlight = null; delete pl.needsCheck; }));
        box.append(h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Which photo shows it best?'), ps));
      }
      const photo = photoFor(spot, pl.photoId);
      const effectivePid = photo?.id;
      if (pl.needsCheck) {
        box.append(h('div', { class: 'box warnbox' },
          h('strong', null, 'The photo was replaced. '), 'Check the highlight still sits on the right thing (the old photo is shown faded while this editor is open). ',
          btn('Looks right ✓', () => mutate(() => { delete pl.needsCheck; }), 'ed-small ed-primary')));
      }
      const others = C.items.filter((x) => x !== it).flatMap((x) => x.places
        .filter((q) => q.spotId === spot.id && (photoFor(spot, q.photoId)?.id === effectivePid) && q.highlight)
        .map((q) => ({ ...q.highlight, label: x.name })));
      box.append(highlightEditor({
        photo, value: pl.highlight, others, onionSrc: photo ? oldPhotos.get(`spot:${spot.id}:${photo.id}`) : null,
        help: 'Drag a box around it, or switch to Dot for small things. Dashed outlines are the other things in this spot.',
        onChange: (v) => mutate(() => { pl.highlight = v; pl.photoId = effectivePid || ''; delete pl.needsCheck; }, { panel: false }),
      }));
      if (!photo) box.append(btn('Go to the spot to add its photo', () => select({ type: 'spot', id: spot.id })));
    }
    if (it.places.length > 1) box.append(btn('Remove this place', () => mutate(() => it.places.splice(n, 1)), 'ed-small ed-danger'));
    panelEl.append(box);
  });
  if (!it.places.length) panelEl.append(h('div', { class: 'box warnbox' }, 'Not placed anywhere yet.'));
  panelEl.append(h('div', { class: 'actions' },
    btn(it.places.length ? '+ Also kept somewhere else' : '+ Place it in a spot', () => mutate(() => it.places.push({ spotId: '', photoId: '', highlight: null }))),
    btn('↑ Move up', () => moveIn(C.items, it, -1, (x) => x.places[0]?.spotId === it.places[0]?.spotId)),
    btn('↓ Move down', () => moveIn(C.items, it, 1, (x) => x.places[0]?.spotId === it.places[0]?.spotId)),
    guestLink(`#/item/${it.id}`),
    btn('Delete thing', () => {
      if (!confirm(`Delete “${it.name}”? (You can undo this.)`)) return;
      const spotId = it.places[0]?.spotId;
      mutate(() => { C.items = C.items.filter((x) => x !== it); for (const g of C.guides) g.needs = g.needs.filter((x) => x !== it.id); });
      select(spotId && byId(C.spots, spotId) ? { type: 'spot', id: spotId } : { type: 'house' });
    }, 'ed-danger')));
}

function panelGuide(g) {
  panelEl.append(h('h1', null, g.title || 'How-to'), h('p', { class: 'sub' }, 'Step-by-step instructions. Each step can have a photo with a highlight.'),
    nameFields(g, 'title', 'Title'), keywordsField(g),
    h('div', { class: 'row' }, field('Intro (optional)', g, 'intro', { textarea: true }), field('Intro – Chinese', g, 'introZh', { textarea: true, lang: 'zh-Hant' })));

  const needSel = h('select', { class: 'ed-select' }, h('option', { value: '' }, '+ add a thing guests will need…'),
    C.items.filter((i) => !g.needs.includes(i.id)).map((i) => h('option', { value: i.id }, i.name)));
  needSel.addEventListener('change', () => { if (needSel.value) mutate(() => g.needs.push(needSel.value)); });
  panelEl.append(h('h2', null, 'You’ll need (links to things)'),
    h('ul', { class: 'chip-list' }, g.needs.map((id) => h('li', null, byId(C.items, id)?.name || id,
      h('button', { type: 'button', 'aria-label': 'Remove', onclick: () => mutate(() => { g.needs = g.needs.filter((x) => x !== id); }) }, '×')))),
    needSel, h('h2', null, 'Steps'));

  g.steps.forEach((st, n) => {
    const box = h('div', { class: 'box' }, h('h2', { style: { 'margin-top': 0 } }, `Step ${n + 1}`),
      h('div', { class: 'row' }, field('What to do', st, 'text', { textarea: true }), field('Chinese', st, 'textZh', { textarea: true, lang: 'zh-Hant' })));
    if (st.photo) {
      if (st.needsCheck) box.append(h('div', { class: 'box warnbox' }, 'Photo replaced – check the highlight. ', btn('Looks right ✓', () => mutate(() => { delete st.needsCheck; }), 'ed-small ed-primary')));
      box.append(highlightEditor({
        photo: st.photo, value: st.highlight, onionSrc: oldPhotos.get(`step:${g.id}:${n}`),
        help: 'Optional: highlight the button or part this step is about.',
        onChange: (v) => mutate(() => { st.highlight = v; delete st.needsCheck; }, { panel: false }),
      }));
    }
    box.append(h('div', { class: 'actions' },
      photoPicker(st.photo ? 'Replace photo' : '+ Add a photo for this step', async (file) => {
        const p = await uploadPhoto(file, `${g.id}-step`, {});
        mutate(() => {
          if (st.photo) { oldPhotos.set(`step:${g.id}:${n}`, st.photo.src); if (st.highlight) st.needsCheck = true; }
          st.photo = { id: 'main', src: p.src, w: p.w, h: p.h };
        });
      }),
      st.photo ? btn('Remove photo', () => mutate(() => { st.photo = null; st.highlight = null; delete st.needsCheck; }), 'ed-small ed-danger') : null,
      btn('↑', () => n > 0 && mutate(() => g.steps.splice(n - 1, 0, g.steps.splice(n, 1)[0])), 'ed-small'),
      btn('↓', () => n < g.steps.length - 1 && mutate(() => g.steps.splice(n + 1, 0, g.steps.splice(n, 1)[0])), 'ed-small'),
      btn('Delete step', () => confirm('Delete this step?') && mutate(() => g.steps.splice(n, 1)), 'ed-small ed-danger')));
    panelEl.append(box);
  });
  panelEl.append(h('div', { class: 'actions' },
    btn('+ Add a step', () => mutate(() => g.steps.push({ text: '', textZh: '', photo: null, highlight: null })), 'ed-primary'),
    btn('↑ Move up', () => moveIn(C.guides, g, -1)), btn('↓ Move down', () => moveIn(C.guides, g, 1)),
    guestLink(`#/how-to/${g.id}`),
    btn('Delete how-to', () => { if (confirm(`Delete “${g.title}”?`)) { mutate(() => { C.guides = C.guides.filter((x) => x !== g); }); select({ type: 'house' }); } }, 'ed-danger')));
}

function panelTodo(t) {
  panelEl.append(h('h1', null, t.title || 'Things to do'), h('p', { class: 'sub' }, 'A topic with suggestions nearby.'),
    nameFields(t, 'title', 'Title'), keywordsField(t),
    h('div', { class: 'row' }, field('Text', t, 'body', { textarea: true }), field('Text – Chinese', t, 'bodyZh', { textarea: true, lang: 'zh-Hant' })),
    h('h2', null, 'Places'));
  t.places.forEach((p, n) => {
    panelEl.append(h('div', { class: 'box' },
      h('div', { class: 'row' }, field('Name', p, 'name'), field('Map link', p, 'url', { placeholder: 'https://maps.google.com/…' })),
      field('Note', p, 'note', { placeholder: '5 min walk. Try the hand drip.' }),
      btn('Remove place', () => mutate(() => t.places.splice(n, 1)), 'ed-small ed-danger')));
  });
  panelEl.append(h('div', { class: 'actions' },
    btn('+ Add a place', () => mutate(() => t.places.push({ name: '', note: '', url: '' })), 'ed-primary'),
    btn('↑ Move up', () => moveIn(C.todo, t, -1)), btn('↓ Move down', () => moveIn(C.todo, t, 1)),
    guestLink(`#/things-to-do/${t.id}`),
    btn('Delete topic', () => { if (confirm(`Delete “${t.title}”?`)) { mutate(() => { C.todo = C.todo.filter((x) => x !== t); }); select({ type: 'house' }); } }, 'ed-danger')));
}

function panelSynonyms() {
  const proxy = { v: C.synonyms.map((g) => g.join(', ')).join('\n') };
  panelEl.append(h('h1', null, 'Search words'),
    h('p', { class: 'sub' }, 'Words that mean the same thing. One group per line, separated by commas. Searching any word in a group finds the others.'),
    field('Groups', proxy, 'v', {
      textarea: true, hint: 'e.g.  trash, garbage, rubbish, 垃圾',
      onInput: (v) => { C.synonyms = v.split('\n').map((l) => l.split(/[,，、]/).map((s) => s.trim()).filter(Boolean)).filter((g) => g.length > 1); },
    }));
  panelEl.querySelector('textarea').rows = 12;
}

async function panelCheck() {
  panelEl.append(h('h1', null, 'Check for problems'), h('p', { class: 'sub' }, 'Errors stop publishing. Warnings are fine to publish but worth fixing.'));
  const wait = h('p', null, 'Checking…');
  panelEl.append(wait);
  await flush();
  const r = await api('/api/check');
  lastIssues = r;
  wait.remove();
  if (sel.type !== 'check') return;
  const missingZh = [...C.areas, ...C.spots, ...C.items, ...C.guides, ...C.todo].filter(needsZh).length;
  if (missingZh) {
    panelEl.append(h('div', { class: 'box' }, h('strong', null, `${missingZh} entr${missingZh > 1 ? 'ies need' : 'y needs'} Chinese. `),
      'In VS Code, ask Claude: ', h('code', null, '/fill-translations'), ' – it adds Traditional Chinese names and extra search words for everything missing them. Then reload this page.'));
  }
  panelEl.append(r.errors.length ? h('div', { class: 'box errbox' }, h('h2', { style: { 'margin-top': 0 } }, `${r.errors.length} error(s)`), h('ul', { class: 'issues' }, r.errors.map((e) => h('li', null, e))))
    : h('div', { class: 'box' }, '✓ No errors – ready to publish.'));
  if (r.warnings.length) panelEl.append(h('div', { class: 'box warnbox' }, h('h2', { style: { 'margin-top': 0 } }, `${r.warnings.length} warning(s)`), h('ul', { class: 'issues' }, r.warnings.map((w) => h('li', null, w)))));
  const { files } = await api('/api/orphans');
  if (files.length) {
    panelEl.append(h('div', { class: 'box' }, h('h2', { style: { 'margin-top': 0 } }, 'Unused photo files'), h('ul', { class: 'issues' }, files.map((f) => h('li', null, f))),
      btn(`Delete ${files.length} unused file${files.length > 1 ? 's' : ''}`, async () => {
        if (!confirm('Delete these photo files from the project folder?')) return;
        await api('/api/orphans/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }) });
        toast('Deleted');
        renderPanel();
      }, 'ed-danger')));
  }
}

// ---------------------------------------------------------------- paste a list
function parseList(text) {
  const lines = text.split('\n').map((l) => l.replace(/\t/g, '    ')).filter((l) => l.trim());
  const indents = lines.map((l) => l.match(/^ */)[0].length);
  const unit = Math.min(...indents.filter((n) => n > 0), 4) || 4;
  const raw = lines.map((l, i) => {
    const bullet = /^\s*[-*•]\s+/.test(l);
    return { name: l.replace(/^\s*[-*•]?\s*/, '').trim(), level: Math.round(indents[i] / unit) + (bullet ? 1 : 0) };
  });
  const min = Math.min(...raw.map((r) => r.level));
  return raw.map((r) => ({ ...r, level: Math.min(2, r.level - min) }));
}

function importList() {
  const ta = h('textarea', { rows: 14, style: { width: '100%', font: 'inherit', padding: '.5rem' }, placeholder: 'Kitchen\n- Sink Drawer (Upper)\n    - Colander\n    - Mixing Bowl\nBathroom\n- Mirror Cabinet\n    - Toothpaste' });
  const preview = h('p', { class: 'hint' }, 'Rooms have no indent, spots one level, things two levels.');
  const dlg = h('dialog', { class: 'ed-dialog' }, h('h1', null, 'Paste a list'),
    h('p', { class: 'sub' }, 'Same format as your notes. Existing rooms and spots with the same name are reused; nothing is deleted.'), ta, preview);
  const plan = () => {
    const rows = parseList(ta.value);
    let area = null, spot = null;
    const out = { areas: 0, spots: 0, items: 0, skipped: 0, ops: [] };
    const ci = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
    for (const r of rows) {
      if (r.level === 0) { area = C.areas.find((a) => ci(a.name, r.name)) || { new: true, name: r.name }; spot = null; if (area.new && !out.ops.includes(area)) { out.areas++; out.ops.push(area); } }
      else if (r.level === 1) {
        if (!area) { out.skipped++; continue; }
        spot = (!area.new && C.spots.find((s) => s.areaId === area.id && ci(s.name, r.name))) || { new: true, name: r.name, area };
        if (spot.new) { out.spots++; out.ops.push(spot); }
      } else {
        if (!spot) { out.skipped++; continue; }
        const exists = !spot.new && itemsIn(spot.id).some((i) => ci(i.name, r.name));
        if (exists) { out.skipped++; continue; }
        out.items++; out.ops.push({ item: true, name: r.name, spot });
      }
    }
    return out;
  };
  ta.addEventListener('input', () => {
    const p = plan();
    preview.textContent = `Will add ${p.areas} room(s), ${p.spots} spot(s), ${p.items} thing(s)` + (p.skipped ? ` · ${p.skipped} line(s) skipped (already there or no parent)` : '') + '.';
  });
  const apply = btn('Add to the guide', () => {
    const p = plan();
    if (!p.ops.length) { dlg.close(); return; }
    mutate(() => {
      for (const op of p.ops) {
        if (op.item) {
          const id = uniqueId(op.name, allIds(C));
          C.items.push({ id, name: op.name, zh: '', keywords: [], note: '', noteZh: '', places: [{ spotId: op.spot.id, photoId: '', highlight: null }] });
        } else if (op.area) {
          op.id = uniqueId(op.name, allIds(C));
          C.spots.push({ id: op.id, areaId: op.area.id, name: op.name, zh: '', keywords: [], where: '', whereZh: '', photos: [], planHighlight: null });
        } else {
          op.id = uniqueId(op.name, allIds(C));
          C.areas.push({ id: op.id, name: op.name, zh: '', keywords: [], highlight: null });
        }
      }
    });
    dlg.close();
    toast(`Added ${p.areas} room(s), ${p.spots} spot(s), ${p.items} thing(s)`);
  }, 'ed-primary');
  dlg.append(h('div', { class: 'actions' }, apply, btn('Cancel', () => dlg.close())));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  ta.focus();
}

// ---------------------------------------------------------------- publish
async function publish() {
  await flush();
  const [status, check] = await Promise.all([api('/api/status'), api('/api/check')]);
  const msg = h('input', { value: 'Update house guide', style: { width: '100%', font: 'inherit', padding: '.45rem' } });
  const log = h('pre', { class: 'log', hidden: true });
  const dlg = h('dialog', { class: 'ed-dialog' }, h('h1', null, 'Publish to the live site'));
  if (!status.git) {
    dlg.append(h('p', null, 'This folder isn’t connected to GitHub yet. Follow docs/SETUP.md, or ask Claude in VS Code: “set up GitHub publishing for this project”.'));
  } else {
    dlg.append(h('p', { class: 'sub' }, status.changes ? `${status.changes} changed file(s) will be uploaded to ${status.remote || 'GitHub'}.` : 'No changes since the last publish.'));
    if (check.errors.length) dlg.append(h('div', { class: 'box errbox' }, `${check.errors.length} error(s) must be fixed first – see Check.`));
    dlg.append(h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'What changed? (short note)'), msg));
  }
  const go = btn('Publish', async () => {
    go.disabled = true;
    log.hidden = false;
    log.textContent = 'Publishing…';
    try {
      const r = await api('/api/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: msg.value }) });
      log.textContent = r.log;
      if (r.ok) toast('Published – live in about 1–2 minutes');
    } catch (e) { log.textContent = e.message; }
    go.disabled = false;
  }, 'ed-primary');
  if (!status.git || check.errors.length) go.disabled = true;
  dlg.append(log, h('div', { class: 'actions' }, go, btn('Close', () => dlg.close())));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// ---------------------------------------------------------------- wire up
$('btn-undo').addEventListener('click', undo);
$('btn-undo').disabled = true;
$('btn-import').addEventListener('click', importList);
$('btn-check').addEventListener('click', () => select({ type: 'check' }));
$('btn-publish').addEventListener('click', publish);
$('btn-guest').addEventListener('click', async () => { const w = window.open('about:blank', '_blank'); await flush(); if (w) w.location = '/site/'; });
document.addEventListener('keydown', (e) => {
  const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); flush(); }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey && !inField) { e.preventDefault(); undo(); }
});
load();
