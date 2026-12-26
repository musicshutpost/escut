import * as T from './timeline.js';
import * as A from './actions.js';
import { $, drag, h, icon, iconButton } from './dom.js';
import { assets, findMedia, sceneFrame, sourceLength } from './media.js';
import { byId, EFFECTS, SHAPES } from './presets.js';
import { begin, canRedo, canUndo, commit, edit, preview, select, showTab, state } from './store.js';

const HEAD = 92;
export const view = { zoom: 60, snap: true };
const X = t => HEAD + t * view.zoom;
let pixels = 0, zoomInput;

export function buildTools() {
  zoomInput = h('input', { type: 'range', id: 'zoom', min: 0, max: 1, step: 0.001, 'aria-label': 'Timeline zoom', oninput: () => setZoom(4 * 200 ** zoomInput.value) });
  const snap = iconButton('magnet', 'Snapping (N)', () => { view.snap = !view.snap; snap.classList.toggle('on', view.snap); }, { id: 'snap', class: 'on' });
  $('tools').append(
    iconButton('split', 'Split at playhead (S)', A.split, { id: 'split' }), iconButton('trash', 'Delete (Del)', A.remove, { id: 'delete' }),
    iconButton('copy', 'Duplicate (Ctrl+D)', A.duplicate), iconButton('freeze', 'Freeze frame', A.freeze), iconButton('detach', 'Detach sound', A.detachAudio),
    iconButton('diamond', 'Keyframe (K)', A.toggleKeyframe), iconButton('marker', 'Marker (M)', A.toggleMarker),
    h('span.grow'), snap, iconButton('fit', 'Fit timeline (Shift+Z)', fit), zoomInput
  );
  setZoomSlider();
  const s = $('scroller');
  s.addEventListener('scroll', drawRuler);
  s.addEventListener('wheel', e => {
    if (e.ctrlKey) { e.preventDefault(); setZoom(view.zoom * Math.exp(-e.deltaY * 0.002), e.clientX); }
    else if (!e.shiftKey && s.scrollHeight <= s.clientHeight) { e.preventDefault(); s.scrollLeft += e.deltaY; }
  }, { passive: false });
  $('ruler').addEventListener('pointerdown', scrub);
  s.addEventListener('pointerdown', e => {
    const r = s.getBoundingClientRect(), onScrollbar = e.clientX - r.left >= s.clientWidth || e.clientY - r.top >= s.clientHeight;
    if (e.button === 0 && !onScrollbar && !e.target.closest('.clip,button,.headbox,#ruler')) marquee(e);
  });
  new ResizeObserver(drawRuler).observe(s);
  s.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/escut')) e.preventDefault(); });
  s.addEventListener('drop', e => {
    const id = e.dataTransfer.getData('text/escut');
    if (!id) return;
    e.preventDefault();
    A.addMedia(id, { time: Math.max(0, timeAt(e.clientX)), track: trackAt(e.clientY) || (state.p.clips.length ? 'new' : 'main') });
  });
}

const timeAt = x => { const s = $('scroller'); return (x - s.getBoundingClientRect().left + s.scrollLeft - HEAD) / view.zoom; };
const trackAt = y => [...document.querySelectorAll('.track')].find(el => { const r = el.getBoundingClientRect(); return y >= r.top && y < r.bottom + 3; })?.dataset.id;

function scrub(e) {
  const go = x => A.player.seek(Math.round(Math.max(0, timeAt(x)) * state.p.fps) / state.p.fps);
  go(e.clientX);
  drag(e, (dx, dy, ev) => go(ev.clientX));
}

/** Drag over empty space to select every clip the box touches. A plain click moves the playhead instead. */
function marquee(e) {
  const s = $('scroller'), box = $('marquee'), keep = e.shiftKey || e.ctrlKey ? state.sel : [];
  const at = (x, y) => { const r = s.getBoundingClientRect(); return { x: x - r.left + s.scrollLeft, y: y - r.top + s.scrollTop }; };
  const from = at(e.clientX, e.clientY);
  let last = null, picked = keep, timer;
  const update = () => {
    const r = s.getBoundingClientRect();
    const to = at(T.clamp(last.x, r.left + HEAD, r.left + s.clientWidth), T.clamp(last.y, r.top + 26, r.top + s.clientHeight));
    const a = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y) }, b = { x: Math.max(from.x, to.x), y: Math.max(from.y, to.y) };
    Object.assign(box.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${b.x - a.x}px`, height: `${b.y - a.y}px` });
    box.hidden = false;
    picked = [...keep];
    for (const el of document.querySelectorAll('.clip')) {
      const c = el.getBoundingClientRect(), p = at(c.left, c.top);
      const touched = p.x < b.x && p.x + c.width > a.x && p.y < b.y && p.y + c.height > a.y;
      if (touched && !picked.includes(el.dataset.id)) picked.push(el.dataset.id);
      el.classList.toggle('sel', picked.includes(el.dataset.id));
    }
  };
  // Keep scrolling while the pointer rests at an edge.
  const scroll = () => {
    const r = s.getBoundingClientRect(), near = (v, lo, hi) => v < lo ? -14 : v > hi ? 14 : 0;
    const dx = near(last.x, r.left + HEAD + 8, r.left + s.clientWidth - 24), dy = near(last.y, r.top + 30, r.top + s.clientHeight - 12);
    if (dx || dy) { s.scrollBy(dx, dy); update(); }
  };
  drag(e, (dx, dy, ev) => {
    last = { x: ev.clientX, y: ev.clientY };
    timer ||= setInterval(scroll, 30);
    update();
  }, moved => {
    clearInterval(timer);
    box.hidden = true;
    select(picked);
    if (!moved && !keep.length) A.player.seek(Math.round(Math.max(0, timeAt(e.clientX)) * state.p.fps) / state.p.fps);
  });
}

function setZoomSlider() { zoomInput.value = Math.log(view.zoom / 4) / Math.log(200); }
export function setZoom(z, anchorX) {
  const s = $('scroller'), r = s.getBoundingClientRect();
  const inView = X(A.player.time) - s.scrollLeft, local = anchorX != null ? anchorX - r.left : inView > HEAD && inView < r.width ? inView : r.width / 2;
  const t = (s.scrollLeft + local - HEAD) / view.zoom;
  view.zoom = T.clamp(z, 4, 800);
  setZoomSlider();
  render();
  s.scrollLeft = X(t) - local;
}
export function fit() {
  const total = T.duration(state.p);
  if (total) { setZoom(($('scroller').clientWidth - HEAD - 40) / total); $('scroller').scrollLeft = 0; }
}

export function clipName(c) {
  if (c.type === 'text') return c.text.value.replace(/\n/g, ' ');
  if (c.type === 'shape') return byId(SHAPES, c.shape.id)?.name || 'Shape';
  if (c.type === 'fx') return byId(EFFECTS, c.effect)?.name || 'Effect';
  return findMedia(state.p, c.mediaId)?.name || 'Missing';
}

export function render() {
  const p = state.p, total = T.duration(p), s = $('scroller');
  pixels = Math.max(s.clientWidth - 4, X(total) + 300);
  $('ruler').style.width = `${pixels}px`;
  const box = $('tracks'), left = s.scrollLeft, top = s.scrollTop;
  box.style.width = `${pixels}px`;
  box.replaceChildren(...p.tracks.map(renderTrack));
  s.scrollLeft = left; s.scrollTop = top;
  drawRuler();
  movePlayhead(A.player.time, false);
}

function renderTrack(track) {
  const flag = (key, on, off, labels) => iconButton(track[key] ? off : on, labels[track[key] ? 1 : 0], () => edit(() => { track[key] = !track[key]; }));
  const el = h(`div.track.${track.kind}`, { class: (track.kind === 'audio' ? track.mute : track.hide) ? 'off' : '' },
    h('div.headbox', null, h('span.grow', null, { main: 'Main', overlay: 'Layer', audio: 'Audio' }[track.kind]),
      track.kind !== 'audio' && flag('hide', 'eye', 'hide', ['Hide track', 'Show track']), flag('mute', 'sound', 'mute', ['Mute track', 'Unmute track'])));
  el.dataset.id = track.id;
  const clips = T.trackClips(state.p, track.id);
  el.append(...clips.map(c => renderClip(c, track)));
  if (track.kind === 'main') {
    clips.slice(0, -1).forEach((c, i) => {
      const at = T.end(c) - T.overlap(c, clips[i + 1]) / 2, wide = Math.min(c.dur, clips[i + 1].dur) * view.zoom;
      if (wide > 34) el.append(h('button.joint', { class: c.transition ? 'set' : '', title: c.transition ? 'Change transition' : 'Add transition', 'aria-label': 'Transition', style: { left: `${X(at)}px` }, onclick: () => { select([c.id]); showTab('transitions'); } }, icon('transitions')));
    });
    if (!state.p.clips.length) el.append(h('div.hint', null, 'Drop video, images or audio here, or click an item in the library.'));
  }
  return el;
}

function renderClip(c, track) {
  const m = c.type === 'media' ? findMedia(state.p, c.mediaId) : null, a = m ? assets(m.id) : {};
  const type = m ? (m.kind === 'audio' ? 'audio' : 'video') : c.type;
  const el = h(`div.clip.${type}`, { class: `${state.sel.includes(c.id) ? 'sel' : ''} ${a.error ? 'missing' : ''}`, title: clipName(c), style: { left: `${X(c.start)}px`, width: `${Math.max(6, c.dur * view.zoom - 1)}px` } },
    h('span', null, clipName(c), c.speed !== 1 && ` ${+c.speed.toFixed(2)}×`), h('b'), h('b'),
    c.keyframes.map(k => h('u', { style: { left: `${k.t * view.zoom}px` } })));
  el.dataset.id = c.id;
  if (m) el.prepend(clipArt(c, m, a, track));
  el.addEventListener('pointerdown', e => grab(e, c, el));
  return el;
}

/** Filmstrip and waveform. Drawn at a limited width and stretched for very long clips. */
function clipArt(c, m, a, track) {
  const w = Math.max(6, Math.round(c.dur * view.zoom)), cw = Math.min(w, 6000), ch = { main: 62, overlay: 42, audio: 38 }[track.kind] || 42;
  const canvas = h('canvas', { width: cw, height: ch, style: { width: `${w}px` } }), g = canvas.getContext('2d'), kx = cw / w;
  const wave = a.peaks && m.kind !== 'scene', filmH = m.kind === 'audio' ? 0 : wave ? ch * 0.7 : ch;
  if (filmH) {
    const tw = filmH * Math.min(2, (m.w || 16) / (m.h || 9));
    for (let x = 0; x < w; x += tw) {
      const t = c.in + (x + tw / 2) / view.zoom * c.speed;
      const img = m.kind === 'scene' ? sceneFrame(m.id, t, 128, 72, 'thumb')?.image : a.thumbs?.[T.clamp(Math.floor(t / (m.dur || 1) * a.thumbs.length), 0, a.thumbs.length - 1)] || a.thumbs?.[0];
      if (img) g.drawImage(img, x * kx, 0, tw * kx + 0.5, filmH);
    }
  }
  if (wave) {
    const base = ch, high = (ch - filmH) * 0.92;
    g.fillStyle = m.kind === 'audio' ? '#c9d2ff' : '#bfe6ea';
    for (let x = 0; x < cw; x++) {
      const t0 = (c.in + x / kx / view.zoom * c.speed) * 100, t1 = Math.max(t0 + 1, (c.in + (x + 1) / kx / view.zoom * c.speed) * 100);
      let v = 0;
      for (let i = Math.floor(t0); i < t1 && i < a.peaks.length; i++) v = Math.max(v, a.peaks[i]);
      const y = Math.min(high, v * c.volume * high);
      g.fillRect(x, base - y, 1, y);
    }
  }
  return canvas;
}

function targets(skip) {
  const t = [0, A.player.time, ...state.p.markers];
  for (const c of state.p.clips) if (!skip.includes(c.id)) t.push(c.start, T.end(c));
  return t;
}
function snapTo(edges, skip) {
  const s = view.snap ? T.snapOffset(edges, targets(skip), 8 / view.zoom) : { offset: 0, at: null };
  const line = $('snapline');
  line.hidden = s.at == null;
  if (s.at != null) { line.style.left = `${X(s.at)}px`; line.style.height = `${$('tracks').offsetHeight}px`; }
  return s.offset;
}

function grab(e, c, el) {
  if (e.button === 2) return;
  e.stopPropagation();
  const edges = el.querySelectorAll('b'), side = e.target === edges[0] ? 'start' : e.target === edges[1] ? 'end' : null;
  if (e.shiftKey || e.ctrlKey) { select(state.sel.includes(c.id) ? state.sel.filter(x => x !== c.id) : [...state.sel, c.id]); return; }
  const group = state.sel.includes(c.id) && !side ? state.sel : [c.id];
  if (!state.sel.includes(c.id) || (group.length === 1 && state.sel.length > 1 && side)) select([c.id]);
  if (side) return trim(e, c, side);

  const live = [...document.querySelectorAll('.clip')].filter(x => group.includes(x.dataset.id)), startTime = timeAt(e.clientX);
  let time = c.start, over = c.track;
  drag(e, (dx, dy, ev) => {
    begin();
    const s = $('scroller'), r = s.getBoundingClientRect();
    if (ev.clientX > r.right - 30) s.scrollLeft += 12; else if (ev.clientX < r.left + HEAD + 20) s.scrollLeft -= 12;
    const raw = Math.max(0, c.start + timeAt(ev.clientX) - startTime);
    time = Math.max(0, raw + snapTo([raw, raw + c.dur], group));
    over = trackAt(ev.clientY) || 'new';
    for (const x of live) {
      x.classList.add('drag');
      // A group keeps its tracks, so it only moves sideways.
      x.style.transform = `translate(${(time - c.start) * view.zoom}px, ${group.length > 1 ? 0 : dy}px)`;
    }
  }, moved => {
    $('snapline').hidden = true;
    if (!moved) { if (state.sel.length > 1) select([c.id]); return; }
    const shift = time - c.start;
    if (group.length > 1) {
      T.moveGroup(state.p, group.map(id => T.findClip(state.p, id)).filter(Boolean), shift);
    } else {
      const center = c.track === 'main' && over === 'main' ? time + (shift > 0 ? c.dur : 0) : time;
      A.moveClip(state.p, c, center, over);
    }
    commit();
    if (live[0].isConnected) render();
  });
}

function trim(e, c, side) {
  const c0 = structuredClone(state.p.clips), length = sourceLength(state.p, c), at = side === 'start' ? c.start : T.end(c);
  drag(e, dx => {
    begin();
    // Start again from the original each time, so limits never accumulate rounding.
    state.p.clips = structuredClone(c0);
    const clip = T.findClip(state.p, c.id), want = at + dx / view.zoom, delta = want + snapTo([want], [c.id]) - at;
    (side === 'start' ? T.trimStart : T.trimEnd)(state.p, clip, delta, length);
    preview();
    A.player.time = T.clamp(side === 'start' ? clip.start : T.end(clip) - 1 / state.p.fps, 0, T.duration(state.p));
    A.player.refresh();
    movePlayhead(A.player.time, false);
  }, () => { $('snapline').hidden = true; commit(); });
}

function drawRuler() {
  const canvas = $('ruler').firstElementChild, s = $('scroller'), w = Math.max(10, s.clientWidth - HEAD), d = devicePixelRatio;
  canvas.width = w * d; canvas.height = 26 * d; canvas.style.width = `${w}px`;
  const g = canvas.getContext('2d'), from = s.scrollLeft / view.zoom;
  g.scale(d, d);
  g.font = '500 12px "Golos Text", sans-serif'; g.textBaseline = 'middle';
  const step = [1 / state.p.fps, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(x => x * view.zoom >= 74) || 1200;
  for (let i = Math.floor(from / step); i * step <= from + w / view.zoom; i++) {
    const t = i * step, x = (t - from) * view.zoom;
    g.fillStyle = '#5b5d63'; g.fillRect(x, 16, 1, 10);
    for (let k = 1; k < 5; k++) g.fillRect(x + k * step * view.zoom / 5, 21, 1, 5);
    g.fillStyle = '#a9aaae';
    const mm = Math.floor(t / 60 + 1e-6), ss = t - mm * 60;
    g.fillText(step < 0.1 ? T.timecode(t, state.p.fps).slice(3) : `${mm}:${(step < 1 ? ss.toFixed(1) : String(Math.round(ss))).padStart(step < 1 ? 4 : 2, '0')}`, x + 5, 10);
  }
  g.fillStyle = '#ffd23e';
  for (const m of state.p.markers) { const x = (m - from) * view.zoom; g.beginPath(); g.moveTo(x - 5, 13); g.lineTo(x + 5, 13); g.lineTo(x, 25); g.fill(); }
  $('playhead').hidden = A.player && X(A.player.time) - s.scrollLeft < HEAD - 1;
}

export function movePlayhead(t, follow) {
  const el = $('playhead'), s = $('scroller'), x = X(t);
  el.style.left = `${x}px`;
  el.style.height = `${Math.max(s.clientHeight, $('tracks').offsetHeight + 26)}px`;
  if (follow && (x > s.scrollLeft + s.clientWidth - 40 || x < s.scrollLeft + HEAD)) s.scrollLeft = x - HEAD - 40;
  el.hidden = x - s.scrollLeft < HEAD - 1;
}

export function updateTools() {
  $('delete').disabled = !state.sel.length;
  $('undo').disabled = !canUndo(); $('redo').disabled = !canRedo();
}
