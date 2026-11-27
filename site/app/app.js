// House Guide - guest app. Hash routes, content from content/content.json.
import { h, clear, append } from '../shared/dom.js';
import { buildModel, photoFor } from '../shared/model.js';
import { renderShot, setZoom } from '../shared/highlight.js';
import { buildIndex, search, suggest } from './search.js';
import { createSearchBox, resultRow } from './searchbox.js';

const CACHE_KEY = 'house-guide:last-good';
const TEXT_KEY = 'house-guide:text-size';
const main = document.getElementById('main');
let model, index, stale = false, navCount = 0, firstRender = true;

const safeGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

// ---------- boot ----------
applyTextSize(+safeGet(TEXT_KEY) || 0);
boot();

async function boot() {
  const loaded = await loadContent();
  if (loaded.error) { showError(); return; }
  stale = !!loaded.stale;
  model = buildModel(loaded.data);
  index = buildIndex(model);
  document.title = model.content.house.name;
  window.addEventListener('hashchange', () => { navCount++; route(); });
  route();
}

async function loadContent() {
  try {
    const res = await fetch('content/content.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const data = JSON.parse(text);
    safeSet(CACHE_KEY, text);
    return { data };
  } catch (error) {
    const cached = safeGet(CACHE_KEY);
    if (cached) { try { return { data: JSON.parse(cached), stale: true }; } catch { /* fall through */ } }
    return { error };
  }
}

function showError() {
  clear(main);
  append(main, [
    h('div', { class: 'hero' }, h('img', { class: 'logo', src: 'img/logo.svg', alt: '' })),
    h('h1', { tabindex: '-1' }, 'The guide is being updated'),
    h('span', { class: 'zh' }, '指南正在更新中'),
    h('p', null, 'Please try again in a minute. If it still does not load, text the host.'),
    h('button', { class: 'btn btn-primary px', type: 'button', onclick: () => location.reload() }, 'Try again'),
  ]);
}

// ---------- routing ----------
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  return { parts, query: new URLSearchParams(qs || '') };
}

function route() {
  const { parts, query } = parseHash();
  const [a, b] = parts;
  let view;
  if (!a) view = viewHome();
  else if (a === 'item') view = viewItem(b);
  else if (a === 'spot') view = viewSpot(b);
  else if (a === 'area') view = viewArea(b);
  else if (a === 'how-to') view = b ? viewGuide(b) : viewGuides();
  else if (a === 'things-to-do') view = b ? viewTodo(b) : viewTodos();
  else if (a === 'search') view = viewSearch(query.get('q') || '');
  else view = null;
  show(view || viewNotFound(parts.slice(1).join(' ') || parts.join(' ')));
}

function show(view) {
  clear(main);
  main.classList.toggle('wide', !!view.wide);
  if (stale) main.append(h('p', { class: 'banner px', role: 'note' }, 'Showing a saved copy of the guide (no connection right now).'));
  append(main, view.nodes);
  main.append(footer(view.about));
  document.title = view.title ? `${view.title} · ${model.content.house.name}` : model.content.house.name;
  if (firstRender) { firstRender = false; return; }
  window.scrollTo(0, 0);
  const h1 = main.querySelector('h1');
  if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
}

function navigate(url) {
  if (location.hash === url) route();
  else location.hash = url;
}

function goBack() {
  if (navCount > 0) history.back();
  else navigate('#/');
}

// ---------- shared pieces ----------
function topbar() {
  return h('header', { class: 'topbar' },
    h('a', { class: 'home-link px', href: '#/' }, h('img', { src: 'img/logo.svg', alt: '' }), 'Home'),
    h('button', { class: 'back-btn px', type: 'button', onclick: goBack }, '‹ Back'),
    createSearchBox({ index, compact: true, onNavigate: navigate }));
}

function crumbs(list) {
  return h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' },
    h('ol', null, list.map((c, i) => h('li', null,
      i === list.length - 1 || !c.href ? h('span', { 'aria-current': 'page' }, c.label) : h('a', { href: c.href }, c.label)))));
}

const titleBlock = (name, zh) => [h('h1', null, name), zh ? h('span', { class: 'zh', lang: 'zh-Hant' }, zh) : null];
const zhLine = (zh) => (zh ? h('span', { class: 'zh', lang: 'zh-Hant' }, zh) : null);

function footer(about) {
  const c = model.content.house.contact;
  const sizes = ['Normal', 'Large', 'Larger'];
  const cur = +safeGet(TEXT_KEY) || 0;
  const sizeBtn = h('button', { class: 'btn btn-small px text-size', type: 'button' }, `Text size: ${sizes[cur]}`);
  sizeBtn.addEventListener('click', () => {
    const next = ((+safeGet(TEXT_KEY) || 0) + 1) % sizes.length;
    safeSet(TEXT_KEY, String(next));
    applyTextSize(next);
    sizeBtn.textContent = `Text size: ${sizes[next]}`;
  });
  return h('footer', { class: 'contact' },
    c.phone ? contactBlock(c, about) : null,
    h('p', null, sizeBtn));
}

function contactBlock(c, about) {
  const body = about ? `Hi! I'm staying at ${model.content.house.name} and can't find: ${about}` : `Hi! I'm staying at ${model.content.house.name}.`;
  const sms = `sms:${c.phone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(body)}`;
  const copy = h('button', { class: 'btn btn-small px', type: 'button' }, 'Copy number');
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(c.phone); copy.textContent = 'Copied!'; } catch { copy.textContent = c.phone; }
  });
  return h('div', null,
    h('a', { class: 'btn btn-berry px', href: sms },
      h('img', { src: 'img/icon-phone.svg', alt: '', width: 28, height: 28, style: { 'image-rendering': 'pixelated' } }),
      about ? 'Still can’t find it? Text the host' : c.label),
    h('span', { class: 'zh' }, '傳訊息給房東'),
    h('div', { class: 'contact-number' }, h('span', null, c.phone), copy));
}

function applyTextSize(n) {
  if (n) document.documentElement.dataset.text = String(n);
  else delete document.documentElement.dataset.text;
}

// ---------- figures ----------
function blueprintFigure(area, spot) {
  const house = model.content.house;
  const bp = house.blueprint;
  if (!bp) return null;
  const marks = [];
  if (area?.highlight) marks.push({ ...area.highlight, primary: !spot?.planHighlight, label: spot?.planHighlight ? null : area.name });
  if (spot?.planHighlight) marks.push({ ...spot.planHighlight, primary: true });
  let zoom = null;
  if (area?.highlight?.shape === 'rect') zoom = area.highlight;
  else if (spot?.planHighlight) zoom = { x: spot.planHighlight.x - 15, y: spot.planHighlight.y - 15, w: 30, h: 30 };
  const alt = `Floor plan of the house.${area ? ` The ${area.name} is highlighted.` : ''}`;
  const shot = renderShot(bp, marks, { alt, door: house.frontDoor, zoomTo: zoom });
  const nodes = [h('div', { class: 'px' }, shot)];
  if (zoom && shot.classList.contains('zoomed')) {
    const btn = h('button', { class: 'btn btn-small px', type: 'button', 'aria-pressed': 'false' }, 'Show whole house');
    btn.addEventListener('click', () => {
      const whole = shot.classList.contains('zoomed');
      setZoom(shot, whole ? null : zoom);
      btn.textContent = whole ? 'Zoom in' : 'Show whole house';
      btn.setAttribute('aria-pressed', String(whole));
    });
    nodes.push(h('div', { class: 'figure-actions' }, btn));
  }
  return h('figure', { class: 'figure' }, nodes);
}

function photoFigure(photo, highlight, alt) {
  if (!photo) return h('p', { class: 'muted' }, 'No photo yet.');
  const marks = highlight ? [{ ...highlight, primary: true }] : [];
  const open = () => openViewer(photo, marks, alt);
  const btn = h('button', { class: 'shot-btn', type: 'button', 'aria-label': `Enlarge photo: ${alt}` }, renderShot(photo, marks, { alt }));
  btn.addEventListener('click', open);
  return h('figure', { class: 'figure' },
    h('div', { class: 'px' }, btn),
    h('div', { class: 'figure-actions' }, h('button', { class: 'btn btn-small px', type: 'button', onclick: open }, 'Enlarge photo')));
}

function openViewer(photo, marks, alt) {
  const scroller = h('div', { class: 'viewer-scroll', style: { '--arn': String(photo.w / photo.h) } }, renderShot(photo, marks, { alt }));
  const close = h('button', { class: 'btn btn-primary px viewer-close', type: 'button' }, 'Close ✕');
  const dlg = h('dialog', { class: 'viewer', 'aria-label': alt || 'Photo' }, close, scroller);
  scroller.addEventListener('dblclick', () => scroller.classList.toggle('big'));
  const opener = document.activeElement;
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('popstate', onPop);
    if (dlg.open) dlg.close();
    dlg.remove();
    opener?.focus?.();
  };
  const onPop = () => finish();
  close.addEventListener('click', () => { if (history.state?.viewer) history.back(); else finish(); });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close.click(); });
  document.body.append(dlg);
  history.pushState({ viewer: true }, '');
  window.addEventListener('popstate', onPop);
  dlg.showModal();
  close.focus();
}

const chipLink = (href, label, zh) => h('li', null, h('a', { class: 'btn px', href }, h('span', null, label, zhLine(zh))));

// ---------- views ----------
function viewHome() {
  const house = model.content.house;
  const nodes = [
    h('div', { class: 'hero' },
      h('a', { href: '#/', 'aria-label': 'Home' }, h('img', { class: 'logo', src: 'img/logo.svg', alt: '' })),
      h('h1', { class: 'wordmark' }, house.name),
      zhLine(house.zh)),
    createSearchBox({ index, autofocus: true, onNavigate: navigate }),
    h('nav', { class: 'home-nav', 'aria-label': 'Sections' },
      h('a', { class: 'btn px', href: '#/how-to' }, h('img', { src: 'img/icon-book.svg', alt: '' }), 'How-to', h('span', { class: 'zh' }, '使用說明')),
      h('a', { class: 'btn px', href: '#/things-to-do' }, h('img', { src: 'img/icon-sun.svg', alt: '' }), 'Things to do', h('span', { class: 'zh' }, '附近好去處'))),
  ];
  if (house.wifi.ssid) {
    nodes.push(h('section', { class: 'wifi px', 'aria-label': 'Wi-Fi' },
      h('h2', { style: { margin: '0 0 .5rem' } }, 'Wi-Fi', h('span', { class: 'zh-inline' }, '  無線網路')),
      h('dl', null, h('dt', null, 'Network'), h('dd', null, house.wifi.ssid),
        house.wifi.password ? [h('dt', null, 'Password'), h('dd', null, house.wifi.password)] : null)));
  }
  return { title: '', nodes };
}

function placeInfo(it) {
  return it.places.map((p) => {
    const spot = model.spots.get(p.spotId);
    return spot ? { place: p, spot, area: model.areas.get(spot.areaId) } : null;
  }).filter(Boolean);
}

function whereBox(spot, area) {
  const text = spot.where || `In the ${spot.name}${area ? `, ${area.name}` : ''}.`;
  return h('p', { class: 'where px' }, text, zhLine(spot.whereZh));
}

function viewItem(id) {
  const it = model.items.get(id);
  if (!it) return null;
  const places = placeInfo(it);
  const first = places[0];
  const nodes = [topbar(), crumbs([
    { label: 'Home', href: '#/' },
    first?.area && { label: first.area.name, href: `#/area/${first.area.id}` },
    first && { label: first.spot.name, href: `#/spot/${first.spot.id}` },
    { label: it.name },
  ].filter(Boolean)), titleBlock(it.name, it.zh)];

  if (!places.length) {
    nodes.push(h('p', { class: 'where px' }, 'We haven’t marked where this lives yet. Please text the host.'));
  }
  if (it.note || it.noteZh) nodes.push(h('p', { class: 'note px' }, it.note, zhLine(it.noteZh)));
  if (places.length > 1) nodes.push(h('p', null, `Kept in ${places.length} places:`));

  places.forEach(({ place, spot, area }, i) => {
    if (places.length > 1) nodes.push(h('h2', null, `${i + 1}. ${spot.name}`, zhLine(spot.zh)));
    nodes.push(whereBox(spot, area));
    const photo = photoFor(spot, place.photoId);
    nodes.push(h('div', { class: 'item-figures' },
      h('section', null, h('h2', null, 'Where in the house'), blueprintFigure(area, spot)),
      h('section', null, h('h2', null, 'Close-up'), photoFigure(photo, place.highlight, `${spot.name}. The ${it.name} is highlighted.`))));
  });

  const others = (first ? model.itemsBySpot.get(first.spot.id) || [] : []).filter((x) => x.id !== it.id);
  if (others.length) {
    nodes.push(h('h2', null, `Also in the ${first.spot.name}`),
      h('ul', { class: 'chips' }, others.slice(0, 16).map((o) => chipLink(`#/item/${o.id}`, o.name, o.zh))));
  }
  if (places.length) nodes.push(h('p', { class: 'put-back' }, 'Please put it back here when you’re done. Thank you!', zhLine('用完請放回原處，謝謝！')));
  return { title: it.name, nodes, wide: true, about: it.name };
}

function viewSpot(id) {
  const spot = model.spots.get(id);
  if (!spot) return null;
  const area = model.areas.get(spot.areaId);
  const items = model.itemsBySpot.get(spot.id) || [];
  const nodes = [topbar(), crumbs([{ label: 'Home', href: '#/' }, area && { label: area.name, href: `#/area/${area.id}` }, { label: spot.name }].filter(Boolean)),
    titleBlock(spot.name, spot.zh), whereBox(spot, area),
    h('div', { class: 'item-figures' },
      h('section', null, h('h2', null, 'Where in the house'), blueprintFigure(area, spot)),
      h('section', null, h('h2', null, 'Close-up'),
        spot.photos.length ? spot.photos.map((p) => photoFigure(p, null, spot.name)) : photoFigure(null)))];
  if (items.length) nodes.push(h('h2', null, `What’s in here (${items.length})`), h('ul', { class: 'chips' }, items.map((o) => chipLink(`#/item/${o.id}`, o.name, o.zh))));
  return { title: spot.name, nodes, wide: true, about: spot.name };
}

function viewArea(id) {
  const area = model.areas.get(id);
  if (!area) return null;
  const spots = model.spotsByArea.get(area.id) || [];
  const nodes = [topbar(), crumbs([{ label: 'Home', href: '#/' }, { label: area.name }]), titleBlock(area.name, area.zh), blueprintFigure(area, null)];
  if (spots.length) {
    nodes.push(h('h2', null, 'Places in this room'), h('ul', { class: 'list' }, spots.map((s) => {
      const n = (model.itemsBySpot.get(s.id) || []).length;
      return h('li', null, h('a', { class: 'px', href: `#/spot/${s.id}` },
        h('img', { class: 'icon', src: 'img/icon-box.svg', alt: '' }),
        h('span', { class: 'grow' }, s.name, zhLine(s.zh), h('span', { class: 'muted', style: { 'font-weight': '400', 'font-size': '1.05rem' } }, `${n} thing${n === 1 ? '' : 's'}`)),
        h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')));
    })));
  }
  return { title: area.name, nodes, wide: true, about: area.name };
}

function listView(title, zh, entries, hrefBase, icon) {
  return [topbar(), crumbs([{ label: 'Home', href: '#/' }, { label: title }]), titleBlock(title, zh),
    h('ul', { class: 'list' }, entries.map((e) => h('li', null, h('a', { class: 'px', href: `${hrefBase}${e.id}` },
      h('img', { class: 'icon', src: icon, alt: '' }),
      h('span', { class: 'grow' }, e.title, zhLine(e.zh)),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')))))];
}

function viewGuides() {
  const g = model.content.guides;
  const nodes = listView('How-to', '使用說明', g, '#/how-to/', 'img/icon-book.svg');
  if (!g.length) nodes.push(h('p', null, 'No guides yet.'));
  return { title: 'How-to', nodes };
}

function viewGuide(id) {
  const g = model.guides.get(id);
  if (!g) return null;
  const needs = g.needs.map((n) => model.items.get(n)).filter(Boolean);
  const nodes = [topbar(), crumbs([{ label: 'Home', href: '#/' }, { label: 'How-to', href: '#/how-to' }, { label: g.title }]), titleBlock(g.title, g.zh)];
  if (g.intro || g.introZh) nodes.push(h('p', null, g.intro, zhLine(g.introZh)));
  if (needs.length) nodes.push(h('h2', null, 'You’ll need'), h('ul', { class: 'chips' }, needs.map((o) => chipLink(`#/item/${o.id}`, o.name, o.zh))));
  nodes.push(h('ol', { class: 'steps' }, g.steps.map((st, i) => h('li', { class: 'px' },
    h('p', { style: { margin: 0 } }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'visually-hidden' }, `Step ${i + 1}: `), st.text),
    zhLine(st.textZh),
    st.photo ? photoFigure(st.photo, st.highlight, `Step ${i + 1}`) : null))));
  nodes.push(h('p', null, h('a', { class: 'btn px', href: '#/how-to' }, '‹ All how-to guides')));
  return { title: g.title, nodes, about: g.title };
}

function viewTodos() {
  return { title: 'Things to do', nodes: listView('Things to do', '附近好去處', model.content.todo, '#/things-to-do/', 'img/icon-sun.svg') };
}

function viewTodo(id) {
  const t = model.todo.get(id);
  if (!t) return null;
  const nodes = [topbar(), crumbs([{ label: 'Home', href: '#/' }, { label: 'Things to do', href: '#/things-to-do' }, { label: t.title }]), titleBlock(t.title, t.zh)];
  if (t.body || t.bodyZh) nodes.push(h('p', { class: 'card px' }, t.body, zhLine(t.bodyZh)));
  if (t.places.length) {
    nodes.push(h('ul', { class: 'places' }, t.places.map((p) => h('li', { class: 'px' },
      h('h2', { style: { margin: 0 } }, p.name),
      p.note ? h('p', null, p.note) : null,
      /^https?:\/\//.test(p.url) ? h('a', { class: 'btn btn-small px', href: p.url, target: '_blank', rel: 'noopener' }, 'Open in Maps ›') : null))));
  }
  nodes.push(h('p', null, h('a', { class: 'btn px', href: '#/things-to-do' }, '‹ All things to do')));
  return { title: t.title, nodes };
}

const GROUPS = [['item', 'Things'], ['spot', 'Places'], ['area', 'Rooms'], ['guide', 'How-to'], ['todo', 'Things to do']];

function viewSearch(q) {
  const nodes = [h('header', { class: 'topbar' },
    h('a', { class: 'home-link px', href: '#/' }, h('img', { src: 'img/logo.svg', alt: '' }), 'Home'),
    h('button', { class: 'back-btn px', type: 'button', onclick: goBack }, '‹ Back')),
  h('h1', null, q ? `Results for “${q}”` : 'Search'),
  createSearchBox({ index, compact: true, initial: q, onNavigate: navigate })];
  const res = search(index, q, { limit: 100 });
  if (q && !res.total) nodes.push(noResults(q));
  for (const [type, label] of GROUPS) {
    const hits = res.all ? res.all.filter((r) => r.entry.type === type) : [];
    if (!hits.length) continue;
    nodes.push(h('section', { class: 'result-group' }, h('h2', null, `${label} (${hits.length})`),
      h('ul', { class: 'list' }, hits.map((r) => h('li', null,
        h('a', { class: 'px result', href: r.entry.url, style: { 'font-weight': '400', 'font-size': '1.2rem' } }, resultRow(r, res.tokens, { class: 'suggestion', style: { border: '0', padding: '0', flex: '1' } })))))));
  }
  return { title: q ? `Search: ${q}` : 'Search', nodes, about: q };
}

function noResults(q) {
  const near = suggest(index, q);
  return h('div', { class: 'card px' },
    h('p', null, h('strong', null, `No match for “${q}”.`)),
    near.length ? h('p', null, 'Did you mean: ', near.map((e, i) => [i ? ', ' : '', h('a', { href: e.url }, e.title)])) : null,
    h('p', null, 'Try a simpler word (like “bowl” or “soap”), or browse ', h('a', { href: '#/how-to' }, 'How-to'), ' and ', h('a', { href: '#/things-to-do' }, 'Things to do'), '.'));
}

function viewNotFound(words) {
  const q = String(words || '').replace(/[-_]+/g, ' ').trim();
  const nodes = [topbar(), h('h1', null, 'This may have moved'), h('span', { class: 'zh' }, '這個項目可能已移動'),
    h('p', null, 'We couldn’t find that page. Here’s what we found instead:')];
  const res = q ? search(index, q, { limit: 8 }) : { results: [] };
  if (res.results.length) {
    nodes.push(h('ul', { class: 'list' }, res.results.map((r) => h('li', null,
      h('a', { class: 'px result', href: r.entry.url, style: { 'font-weight': '400' } }, resultRow(r, res.tokens, { class: 'suggestion', style: { border: '0', padding: '0', flex: '1' } }))))));
  } else nodes.push(h('p', null, h('a', { class: 'btn btn-primary px', href: '#/' }, 'Go to the home page')));
  return { title: 'Not found', nodes, about: q };
}
