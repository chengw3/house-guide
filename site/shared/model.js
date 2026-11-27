// Content model shared by the guest site and the editor.
// content.json is flat: areas[], spots[] (spot.areaId), items[] (item.places[].spotId).

const str = (v) => (typeof v === 'string' ? v : '');
const arr = (v) => (Array.isArray(v) ? v : []);
const strs = (v) => arr(v).filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim());

export function normalizeHighlight(hl) {
  if (!hl || typeof hl !== 'object') return null;
  const n = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  if (hl.shape === 'dot') return { shape: 'dot', x: n(hl.x), y: n(hl.y) };
  if (hl.shape === 'rect') return { shape: 'rect', x: n(hl.x), y: n(hl.y), w: n(hl.w), h: n(hl.h) };
  return null;
}

function normalizePhoto(p) {
  if (!p || typeof p !== 'object' || !str(p.src)) return null;
  return { id: str(p.id) || 'main', src: p.src, w: +p.w || 1600, h: +p.h || 1200 };
}

// Returns a clean copy with every field present, in a fixed key order (keeps JSON diffs tidy).
export function normalizeContent(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const house = c.house || {};
  return {
    schemaVersion: 1,
    house: {
      name: str(house.name) || 'House Guide',
      zh: str(house.zh),
      blueprint: normalizePhoto(house.blueprint),
      frontDoor: house.frontDoor && typeof house.frontDoor.x === 'number'
        ? { x: house.frontDoor.x, y: house.frontDoor.y } : null,
      contact: { label: str(house.contact?.label) || 'Text the host', phone: str(house.contact?.phone) },
      wifi: { ssid: str(house.wifi?.ssid), password: str(house.wifi?.password) },
    },
    areas: arr(c.areas).map((a) => ({
      id: str(a.id), name: str(a.name), zh: str(a.zh), keywords: strs(a.keywords),
      highlight: normalizeHighlight(a.highlight),
    })),
    spots: arr(c.spots).map((s) => ({
      id: str(s.id), areaId: str(s.areaId), name: str(s.name), zh: str(s.zh), keywords: strs(s.keywords),
      where: str(s.where), whereZh: str(s.whereZh),
      photos: arr(s.photos).map(normalizePhoto).filter(Boolean),
      planHighlight: normalizeHighlight(s.planHighlight),
    })),
    items: arr(c.items).map((i) => ({
      id: str(i.id), name: str(i.name), zh: str(i.zh), keywords: strs(i.keywords),
      note: str(i.note), noteZh: str(i.noteZh),
      places: arr(i.places).map((p) => {
        const place = { spotId: str(p.spotId), photoId: str(p.photoId), highlight: normalizeHighlight(p.highlight) };
        if (p.needsCheck) place.needsCheck = true;
        return place;
      }),
    })),
    guides: arr(c.guides).map((g) => ({
      id: str(g.id), title: str(g.title), zh: str(g.zh), keywords: strs(g.keywords),
      intro: str(g.intro), introZh: str(g.introZh), needs: strs(g.needs),
      steps: arr(g.steps).map((st) => {
        const step = { text: str(st.text), textZh: str(st.textZh), photo: normalizePhoto(st.photo), highlight: normalizeHighlight(st.highlight) };
        if (st.needsCheck) step.needsCheck = true;
        return step;
      }),
    })),
    todo: arr(c.todo).map((t) => ({
      id: str(t.id), title: str(t.title), zh: str(t.zh), keywords: strs(t.keywords),
      body: str(t.body), bodyZh: str(t.bodyZh),
      places: arr(t.places).map((p) => ({ name: str(p.name), note: str(p.note), url: str(p.url) })),
    })),
    synonyms: arr(c.synonyms).map(strs).filter((g) => g.length > 1),
  };
}

// Lookup tables for rendering.
export function buildModel(raw) {
  const c = normalizeContent(raw);
  const map = (list) => new Map(list.map((x) => [x.id, x]));
  const areas = map(c.areas), spots = map(c.spots), items = map(c.items);
  const guides = map(c.guides), todo = map(c.todo);
  const itemsBySpot = new Map(), spotsByArea = new Map();
  for (const s of c.spots) {
    if (!spotsByArea.has(s.areaId)) spotsByArea.set(s.areaId, []);
    spotsByArea.get(s.areaId).push(s);
  }
  for (const it of c.items) {
    for (const p of it.places) {
      if (!itemsBySpot.has(p.spotId)) itemsBySpot.set(p.spotId, []);
      if (!itemsBySpot.get(p.spotId).includes(it)) itemsBySpot.get(p.spotId).push(it);
    }
  }
  return { content: c, areas, spots, items, guides, todo, itemsBySpot, spotsByArea };
}

export function photoFor(spot, photoId) {
  if (!spot || !spot.photos.length) return null;
  return spot.photos.find((p) => p.id === photoId) || spot.photos[0];
}

// Latin names -> readable slug. Names with no Latin letters (e.g. Chinese) get a random id.
export function slugify(name) {
  const s = String(name || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 48).replace(/-+$/g, '');
  return s;
}

export function uniqueId(name, taken) {
  let base = slugify(name);
  if (!base) base = 'x' + Math.random().toString(36).slice(2, 8);
  let id = base, n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  return id;
}

export function allIds(c) {
  return new Set([...c.areas, ...c.spots, ...c.items, ...c.guides, ...c.todo].map((x) => x.id));
}
