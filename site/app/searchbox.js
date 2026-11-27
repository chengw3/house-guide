// Live search box (ARIA 1.2 combobox with a listbox popup).
import { h, clear } from '../shared/dom.js';
import { search, matchRanges, suggest } from './search.js';

let uid = 0;
const TYPE_LABEL = { item: 'Item', spot: 'Place', area: 'Room', guide: 'How-to', todo: 'Things to do' };
const TYPE_ICON = { item: 'img/icon-box.svg', spot: 'img/icon-box.svg', area: 'img/logo.svg', guide: 'img/icon-book.svg', todo: 'img/icon-sun.svg' };

export function highlightText(text, qToks) {
  const frag = document.createDocumentFragment();
  let pos = 0;
  for (const [a, b] of matchRanges(text, qToks)) {
    if (a > pos) frag.append(text.slice(pos, a));
    frag.append(h('mark', null, text.slice(a, b)));
    pos = b;
  }
  frag.append(text.slice(pos));
  return frag;
}

export function resultRow(r, qToks, attrs = {}, tag = 'div') {
  const e = r.entry;
  const icon = e.thumb
    ? h('img', { class: 'thumb', src: e.thumb, alt: '', loading: 'lazy' })
    : h('img', { class: 'thumb thumb-icon', src: TYPE_ICON[e.type], alt: '', style: { 'image-rendering': 'pixelated', padding: '6px' } });
  const sub = [];
  if (e.context && e.type !== 'guide' && e.type !== 'todo') sub.push(e.context);
  const titleHit = matchRanges(e.title, qToks).length || matchRanges(e.zh || '', qToks).length;
  if (r.reason && !titleHit) sub.push(`matches “${r.reason}”`);
  return h(tag, attrs,
    icon,
    h('div', { class: 's-main' },
      h('div', { class: 's-title' },
        h('span', { class: `badge badge-${e.type}` }, TYPE_LABEL[e.type]),
        highlightText(e.title, qToks)),
      e.zh ? h('span', { class: 'zh' }, highlightText(e.zh, qToks)) : null,
      sub.length ? h('div', { class: 's-sub' }, sub.join(' · ')) : null));
}

// opts: { index, compact, autofocus, initial, onNavigate(url) }
export function createSearchBox(opts) {
  const id = `q${++uid}`;
  const listId = `${id}-list`;
  const input = h('input', {
    id, class: 'search-input', type: 'search', name: 'q', role: 'combobox',
    'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId,
    placeholder: opts.compact ? 'Search…' : 'e.g. bowl, soap, 垃圾',
    inputmode: 'search', enterkeyhint: 'search', autocomplete: 'off', autocorrect: 'off',
    autocapitalize: 'none', spellcheck: 'false', value: opts.initial || '',
  });
  const clearBtn = h('button', { type: 'button', class: 'search-clear', 'aria-label': 'Clear search', hidden: !opts.initial }, '×');
  const list = h('ul', { id: listId, class: 'suggestions px', role: 'listbox', 'aria-label': 'Suggestions', hidden: true });
  const status = h('div', { class: 'visually-hidden', role: 'status' });
  const form = h('form', { class: 'search', role: 'search', action: '#/search', novalidate: true },
    opts.compact
      ? h('label', { for: id, class: 'visually-hidden' }, 'Search the house')
      : h('label', { for: id, class: 'search-label' }, 'What are you looking for?', h('span', { class: 'zh' }, '你在找什麼？')),
    h('div', { class: 'search-row' },
      h('div', { class: 'search-field px' }, input, clearBtn),
      h('button', { type: 'submit', class: 'btn btn-primary px search-btn' }, 'Search')),
    list, status);

  let results = [], active = -1, composing = false, lastQuery = '', statusTimer;

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function setActive(i) {
    const opts = list.querySelectorAll('[role="option"]');
    if (!opts.length) return;
    active = (i + opts.length) % opts.length;
    opts.forEach((o, n) => o.setAttribute('aria-selected', String(n === active)));
    input.setAttribute('aria-activedescendant', opts[active].id);
    opts[active].scrollIntoView({ block: 'nearest' });
  }

  function render() {
    const q = input.value;
    clearBtn.hidden = !q;
    if (!q.trim()) { clear(list); close(); results = []; return; }
    const res = search(opts.index, q, { limit: 6 });
    results = res.results;
    clear(list);
    active = -1;
    res.results.forEach((r, n) => {
      const row = resultRow(r, res.tokens, { id: `${id}-opt-${n}`, role: 'option', class: 'suggestion', 'aria-selected': 'false' }, 'li');
      row.addEventListener('mousedown', (ev) => ev.preventDefault());
      row.addEventListener('click', () => go(r.entry.url));
      list.append(row);
    });
    if (res.total > res.results.length) {
      const more = h('li', { id: `${id}-opt-all`, role: 'option', class: 'suggestion see-all', 'aria-selected': 'false' }, `See all ${res.total} results ›`);
      more.addEventListener('mousedown', (ev) => ev.preventDefault());
      more.addEventListener('click', () => go(`#/search?q=${encodeURIComponent(q)}`));
      list.append(more);
    }
    if (!res.results.length) {
      const near = suggest(opts.index, q);
      list.append(h('li', { class: 'suggestion empty', role: 'presentation' },
        h('div', { class: 's-title' }, `No match for “${q.trim()}”.`),
        near.length ? h('div', { class: 's-sub' }, 'Did you mean: ', near.map((e, n) => [n ? ', ' : '', e.title])) : null,
        h('div', { class: 's-sub' }, 'Press Search for more help.')));
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', String(res.results.length > 0));
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      status.textContent = res.total ? `${res.total} result${res.total === 1 ? '' : 's'} available` : 'No results';
    }, 500);
  }

  function go(url) {
    input.blur();
    close();
    opts.onNavigate(url);
  }

  // Enter and the Search button both open the top hit (or the highlighted row).
  function submit() {
    const q = input.value.trim();
    if (!q) { input.focus(); return; }
    if (q !== lastQuery || !results.length) { lastQuery = q; render(); }
    const rows = list.querySelectorAll('[role="option"]');
    if (active >= 0 && rows[active]) { rows[active].click(); return; }
    if (results.length) go(results[0].entry.url);
    else go(`#/search?q=${encodeURIComponent(q)}`);
  }

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; render(); });
  input.addEventListener('input', () => { if (!composing) { lastQuery = input.value.trim(); render(); } });
  input.addEventListener('focus', () => {
    if (input.value.trim()) render();
    if (!opts.compact && window.matchMedia('(max-width: 700px)').matches) {
      setTimeout(() => form.scrollIntoView({ block: 'start', behavior: 'smooth' }), 250);
    }
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // IME (Chinese/Japanese) is confirming a word
    if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) render(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Escape') {
      if (!list.hidden) close();
      else { input.value = ''; render(); }
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (composing) return;
    submit();
  });
  clearBtn.addEventListener('click', () => { input.value = ''; render(); input.focus(); });

  if (opts.autofocus && window.matchMedia('(pointer: fine)').matches) setTimeout(() => input.focus(), 0);
  return form;
}
