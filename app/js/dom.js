/** h('button.primary', {onclick}, 'text', child). Text is always inserted as text, never as markup. */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.'), el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'style') Object.assign(el.style, v);
    else if (k === 'class') v.split(' ').filter(Boolean).forEach(c => el.classList.add(c));
    else if (k.includes('-') || k === 'role' || k === 'for') el.setAttribute(k, v);
    else el[k] = v;
  }
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
}
export const $ = id => document.getElementById(id);

const ICONS = {
  media: 'M3 6h18v13H3zM3 10h18M8 6v4M13 6v4M18 6v4', audio: 'M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4', text: 'M5 7V5h14v2M12 5v14M9 19h6',
  captions: 'M3 5h18v14H3zM7 11h4M13 11h4M7 15h7', shapes: 'M4 4h8v8H4zM16 10a5 5 0 1 1-1 10 5 5 0 0 1 1-10z', effects: 'M4 20L15 9M14 4v3M20 10h-3M18.500 5.500L17 7M10 5l1 1M19 14l-1-1',
  transitions: 'M3 6h8l2 12H3zM15 6h6v12h-4z', plus: 'M12 5v14M5 12h14', play: 'M7 4l13 8-13 8z', pause: 'M8 5v14M16 5v14', start: 'M6 5v14M19 5l-9 7 9 7z',
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
  split: 'M12 3v18M8 7H4v10h4M16 7h4v10h-4', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', freeze: 'M4 5h16v14H4zM9 9v6M15 9v6',
  detach: 'M4 5h16v6H4zM7 15v4M12 14v6M17 15v4', magnet: 'M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4', marker: 'M7 4h10v11l-5 5-5-5z', fit: 'M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3',
  eye: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', hide: 'M4 4l16 16M9 6.500A9 9 0 0 1 21 12a14 14 0 0 1-3 3.500M6 8a13 13 0 0 0-3 4s3 6 9 6a9 9 0 0 0 4-1',
  sound: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6', mute: 'M4 9v6h4l5 4V5L8 9zM16 10l5 5M21 10l-5 5', diamond: 'M12 4l8 8-8 8-8-8z', help: 'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17.500v.1',
  file: 'M6 3h8l4 4v14H6zM14 3v5h4', open: 'M3 6h6l2 2h10v11H3z', save: 'M4 4h13l3 3v13H4zM8 4v5h7V4M8 20v-6h8v6', mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', bolt: 'M13 3L5 14h6l-1 7 8-11h-6z', export: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICONS[name]); s.append(p);
  return s;
}
export const iconButton = (name, label, onclick, props = {}) => h('button', { title: label, 'aria-label': label.replace(/ \(.*/, ''), onclick, ...props }, icon(name));

let timer;
export function toast(message) {
  const t = $('toast');
  t.textContent = message; t.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { t.hidden = true; }, 4000);
}

/** Follow a pointer until release. `move` gets the distance from the start. */
export function drag(e, move, done) {
  const x = e.clientX, y = e.clientY, id = e.pointerId;
  let moved = false;
  const onMove = ev => { if (ev.pointerId !== id) return; if (!moved && Math.hypot(ev.clientX - x, ev.clientY - y) < 3) return; moved = true; move(ev.clientX - x, ev.clientY - y, ev); };
  const onUp = ev => {
    if (ev.pointerId !== id) return;
    for (const [n, f] of [['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp]]) removeEventListener(n, f);
    done?.(moved, ev);
  };
  for (const [n, f] of [['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp]]) addEventListener(n, f);
}
