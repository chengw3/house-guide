import { h } from './dom.js';

// Renders an image with highlight overlays. Coordinates are % (0-100) of the image.
//   photo: {src, w, h}
//   marks: [{shape:'rect'|'dot', x, y, w?, h?, primary?, label?, faint?}]
//   opts:  {resolve(src) -> url, alt, zoomTo:{x,y,w,h}|null, door:{x,y}|null}
export function renderShot(photo, marks = [], opts = {}) {
  const resolve = opts.resolve || ((s) => s);
  const inner = h('div', { class: 'shot-inner' },
    h('img', { src: resolve(photo.src), width: photo.w, height: photo.h, alt: opts.alt || '', draggable: 'false', decoding: 'async' }));
  const hasPrimary = marks.some((m) => m.primary);
  for (const m of marks) if (m) inner.append(renderMark(m, hasPrimary));
  if (opts.door) {
    inner.append(h('span', { class: 'door-mark', style: { left: opts.door.x + '%', top: opts.door.y + '%' } },
      h('span', { class: 'door-label' }, 'You came in here')));
  }
  const shot = h('div', { class: 'shot', style: { '--ar': `${photo.w} / ${photo.h}` } }, inner);
  if (opts.zoomTo) setZoom(shot, opts.zoomTo);
  return shot;
}

function renderMark(m, hasPrimary) {
  const cls = ['hl', `hl-${m.shape}`];
  if (m.primary) cls.push('hl-primary');
  if (m.faint || (hasPrimary && !m.primary)) cls.push('hl-faint');
  const style = { left: m.x + '%', top: m.y + '%' };
  if (m.shape === 'rect') Object.assign(style, { width: m.w + '%', height: m.h + '%' });
  const el = h('span', { class: cls.join(' '), style, 'aria-hidden': 'true' });
  if (m.primary) {
    const topY = m.shape === 'rect' ? m.y : m.y - 3;
    el.append(h('span', { class: 'hl-arrow' + (topY < 14 ? ' hl-arrow-below' : '') }));
  }
  if (m.label) el.append(h('span', { class: 'hl-label' }, m.label));
  return el;
}

// Zoom the shot so `box` is centred and fills most of the frame; null resets.
export function setZoom(shot, box) {
  const inner = shot.querySelector('.shot-inner');
  if (!box) { inner.style.transform = ''; shot.classList.remove('zoomed'); return; }
  const bw = Math.max(box.w || 0, 8), bh = Math.max(box.h || 0, 8);
  const s = Math.min(2.6, Math.max(1, 70 / Math.max(bw, bh)));
  if (s <= 1.05) { setZoom(shot, null); return; }
  const cx = box.x + (box.w || 0) / 2, cy = box.y + (box.h || 0) / 2;
  const clamp = (v) => Math.min(0, Math.max(100 - s * 100, v));
  const tx = clamp(50 - s * cx), ty = clamp(50 - s * cy);
  inner.style.transform = `translate(${tx}%, ${ty}%) scale(${s})`;
  shot.classList.add('zoomed');
}
