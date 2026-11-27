// Search over items, places (spots + areas), how-to guides and things to do.
// Pure logic, no DOM. Ranking tiers: exact > starts-with > word-starts-with > contains > typo.

const MARKS = /[̀-ͯ]/g;
const CJK = /[぀-ヿ㐀-鿿豈-﫿가-힯]/;
const STOP = new Set(['where', 'is', 'are', 'the', 'a', 'an', 'my', 'i', 'find', 'can', 'do', 'to', 'of', 'for', 'in', 'some', 'any', 'please', '在哪', '在哪裡', '在哪里']);
const HOW = new Set(['how', 'use', 'make', 'turn', 'operate', 'work', 'works', '怎麼', '怎么', '如何']);
const TYPE_ORDER = { item: 0, guide: 1, todo: 2, spot: 3, area: 4 };

export function normalize(s) {
  return String(s ?? '')
    .normalize('NFKC').normalize('NFD').replace(MARKS, '').normalize('NFC')
    .toLowerCase().replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const isCJK = (t) => CJK.test(t);

export function stem(t) {
  if (isCJK(t) || t.length <= 3) return t;
  if (t.endsWith('ies') && t.length > 4) return t.slice(0, -3) + 'y';
  if (/(ss|x|ch|sh)es$/.test(t)) return t.slice(0, -2);
  if (t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us')) return t.slice(0, -1);
  return t;
}

const tokens = (norm) => (norm ? norm.split(' ').map(stem) : []);

function field(text, weight, kind) {
  const norm = normalize(text);
  if (!norm) return null;
  const toks = tokens(norm);
  return { raw: text, norm, toks, joined: toks.join(' '), weight, kind };
}

// ---------- index ----------
export function buildIndex(model) {
  const c = model.content;
  const syn = c.synonyms.map((g) => g.map((w) => tokens(normalize(w)).join(' ')).filter(Boolean));
  const entries = [];
  const add = (e, fields) => entries.push({ ...e, fields: fields.flat().filter(Boolean) });
  const kw = (list, w = 0.9) => list.map((k) => field(k, w, 'keyword'));

  for (const it of c.items) {
    const spot = model.spots.get(it.places[0]?.spotId);
    const area = spot && model.areas.get(spot.areaId);
    const ctx = [];
    for (const p of it.places) {
      const s = model.spots.get(p.spotId);
      const a = s && model.areas.get(s.areaId);
      if (s) ctx.push(field(s.name, 0.45, 'context'), field(s.zh, 0.45, 'context'));
      if (a) ctx.push(field(a.name, 0.35, 'context'), field(a.zh, 0.35, 'context'));
    }
    add({
      type: 'item', id: it.id, title: it.name, zh: it.zh, url: `#/item/${it.id}`,
      context: [area?.name, spot?.name].filter(Boolean).join(' › ') + (it.places.length > 1 ? ` (+${it.places.length - 1} more)` : ''),
      thumb: spot?.photos[0]?.src || null,
    }, [field(it.name, 1, 'title'), field(it.zh, 1, 'zh'), kw(it.keywords), ctx]);
  }
  for (const s of c.spots) {
    const area = model.areas.get(s.areaId);
    add({ type: 'spot', id: s.id, title: s.name, zh: s.zh, url: `#/spot/${s.id}`, context: area?.name || '', thumb: s.photos[0]?.src || null },
      [field(s.name, 1, 'title'), field(s.zh, 1, 'zh'), kw(s.keywords), field(area?.name, 0.4, 'context'), field(area?.zh, 0.4, 'context')]);
  }
  for (const a of c.areas) {
    add({ type: 'area', id: a.id, title: a.name, zh: a.zh, url: `#/area/${a.id}`, context: 'Room', thumb: null },
      [field(a.name, 1, 'title'), field(a.zh, 1, 'zh'), kw(a.keywords)]);
  }
  for (const g of c.guides) {
    add({ type: 'guide', id: g.id, title: g.title, zh: g.zh, url: `#/how-to/${g.id}`, context: 'How-to', thumb: null },
      [field(g.title, 1, 'title'), field(g.zh, 1, 'zh'), kw(g.keywords), field(g.intro, 0.3, 'body'),
        g.steps.map((st) => field(st.text, 0.3, 'body'))]);
  }
  for (const t of c.todo) {
    add({ type: 'todo', id: t.id, title: t.title, zh: t.zh, url: `#/things-to-do/${t.id}`, context: 'Things to do', thumb: null },
      [field(t.title, 1, 'title'), field(t.zh, 1, 'zh'), kw(t.keywords), field(t.body, 0.3, 'body'),
        t.places.map((p) => field(p.name, 0.6, 'keyword'))]);
  }
  return { entries, syn };
}

// ---------- matching ----------
// Optimal-string-alignment distance with an early exit above `max`.
export function osa(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array(b.length + 1), prev = new Array(b.length + 1), cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) { prev2[j] = prev[j]; prev[j] = cur[j]; }
  }
  return prev[b.length];
}

function tierScore(q, f) {
  if (isCJK(q)) {
    const n = f.norm.replace(/ /g, '');
    if (n === q) return 100;
    if (n.startsWith(q)) return 90;
    if (n.includes(q)) return 70;
    return 0;
  }
  let best = 0;
  if (f.joined === q) best = 100;
  else if (f.joined.startsWith(q)) best = 90;
  for (const t of f.toks) {
    if (t === q) best = Math.max(best, 80);
    else if (t.startsWith(q)) best = Math.max(best, 75);
    else if (q.length >= 3 && t.includes(q)) best = Math.max(best, 50);
  }
  if (best || q.length < 5) return best;
  const maxD = q.length >= 8 ? 2 : 1;
  for (const t of f.toks) {
    if (isCJK(t) || t.length < 4) continue;
    let d = osa(q, t, maxD);
    if (t.length > q.length) {
      d = Math.min(d, osa(q, t.slice(0, q.length), maxD), osa(q, t.slice(0, q.length + 1), maxD));
    }
    if (d <= maxD) best = Math.max(best, 30 - 6 * d);
  }
  return best;
}

// Multi-word synonym members are matched as phrases inside a field.
function phraseScore(phrase, f) {
  if (f.joined === phrase) return 100;
  if (f.joined.startsWith(phrase)) return 90;
  if ((' ' + f.joined + ' ').includes(' ' + phrase + ' ')) return 75;
  return 0;
}

function scoreEntry(e, qToks, expansions) {
  let total = 0, reason = null;
  for (const q of qToks) {
    let best = 0, bestField = null;
    for (const f of e.fields) {
      const s = tierScore(q, f) * f.weight;
      if (s > best) { best = s; bestField = f; }
    }
    for (const x of expansions.get(q) || []) {
      for (const f of e.fields) {
        const s = (x.includes(' ') ? phraseScore(x, f) : tierScore(x, f)) * f.weight * 0.85;
        if (s > best) { best = s; bestField = f; }
      }
    }
    if (!best) return { total: 0, matched: 0, reason: null, missed: true, partial: total };
    total += best;
    if (!reason && bestField && bestField.kind !== 'title' && bestField.kind !== 'zh') reason = bestField;
  }
  return { total, reason };
}

export function search(index, query, { limit = 6 } = {}) {
  const norm = normalize(query);
  if (!norm) return { results: [], total: 0, query: norm };
  let qToks = tokens(norm);
  const howIntent = qToks.some((t) => HOW.has(t));
  const kept = qToks.filter((t) => !STOP.has(t) && !HOW.has(t));
  if (kept.length) qToks = kept;
  qToks = [...new Set(qToks)];

  const expansions = new Map();
  for (const q of qToks) {
    const ex = new Set();
    for (const g of index.syn) if (g.includes(q)) g.forEach((w) => w !== q && ex.add(w));
    expansions.set(q, [...ex]);
  }
  const joinedQ = qToks.join(' ');
  for (const g of index.syn) if (qToks.length > 1 && g.includes(joinedQ)) {
    // whole query is a multi-word synonym ("wi fi"): treat other members as alternatives for the first token
    const first = expansions.get(qToks[0]);
    g.forEach((w) => w !== joinedQ && first.push(w));
  }

  const score = (e, orMode) => {
    let total = 0, reason = null, hits = 0;
    for (const q of qToks) {
      const r = scoreEntry(e, [q], expansions);
      if (r.missed) { if (!orMode) return null; continue; }
      total += r.total; hits++;
      reason = reason || r.reason;
    }
    if (!hits) return null;
    const title = tokens(normalize(e.title)).join(' ');
    if (title === joinedQ) total += 40;
    else if (title.startsWith(joinedQ)) total += 20;
    total += e.type === 'item' ? 3 : e.type === 'spot' ? 1 : 0;
    if (howIntent && e.type === 'guide') total *= 1.3;
    if (orMode) total *= 0.6 * (hits / qToks.length);
    return { entry: e, score: total, reason: reason && reason.kind !== 'context' ? reason.raw : null, via: reason?.kind || null };
  };

  let hits = index.entries.map((e) => score(e, false)).filter(Boolean);
  if (!hits.length && qToks.length > 1) hits = index.entries.map((e) => score(e, true)).filter(Boolean);
  hits.sort((a, b) => b.score - a.score
    || TYPE_ORDER[a.entry.type] - TYPE_ORDER[b.entry.type]
    || a.entry.title.length - b.entry.title.length
    || a.entry.title.localeCompare(b.entry.title));
  return { results: hits.slice(0, limit), total: hits.length, all: hits, query: norm, tokens: qToks };
}

// Close titles for the "Did you mean" line when nothing matched.
export function suggest(index, query, n = 3) {
  const q = normalize(query).replace(/ /g, '');
  if (q.length < 3) return [];
  return index.entries
    .map((e) => {
      const t = normalize(e.title).replace(/ /g, '');
      return { e, d: osa(q, t.slice(0, q.length + 2), 3) };
    })
    .filter((x) => x.d <= 3)
    .sort((a, b) => a.d - b.d)
    .slice(0, n)
    .map((x) => x.e);
}

// [start, end) ranges in `text` that match any query token (for <mark>).
export function matchRanges(text, qToks) {
  const src = String(text || '');
  let out = '';
  const map = [];
  for (let i = 0; i < src.length;) {
    const ch = String.fromCodePoint(src.codePointAt(i));
    let n = ch.normalize('NFKC').normalize('NFD').replace(MARKS, '').toLowerCase().replace(/['’]/g, '');
    n = n.replace(/[^\p{L}\p{N}]/gu, ' ');
    for (const c of n) { out += c; map.push(i); }
    i += ch.length;
  }
  const ranges = [];
  for (const q0 of qToks || []) {
    const q = q0;
    if (!q) continue;
    let from = 0, idx;
    while ((idx = out.indexOf(q, from)) !== -1) {
      const atWord = idx === 0 || out[idx - 1] === ' ' || isCJK(q);
      if (atWord || q.length >= 3) {
        const start = map[idx], endIdx = idx + q.length - 1;
        const end = (map[endIdx] ?? src.length - 1) + 1;
        ranges.push([start, end]);
      }
      from = idx + 1;
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}
