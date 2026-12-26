// Preview area: canvas size, transport, and moving, scaling and rotating clips by hand.
import * as T from './timeline.js';
import * as A from './actions.js';
import { $, drag, h, icon, iconButton } from './dom.js';
import { clipBox } from './render.js';
import { begin, commit, preview, select, selected, state } from './store.js';

let scale = 1, timeText, playButton;

export function buildStage() {
  timeText = h('span.time');
  playButton = h('button', { id: 'play', title: 'Play (Space)', 'aria-label': 'Play', onclick: () => A.player.toggle() }, icon('play'));
  const step = n => () => A.player.seek(A.player.time + n / state.p.fps);
  $('transport').append(timeText, h('span.grow'),
    iconButton('start', 'Go to start (Home)', () => A.player.seek(0)), iconButton('back', 'Previous frame (Left)', step(-1)), playButton, iconButton('next', 'Next frame (Right)', step(1)),
    h('span.grow'), h('div.side', null, iconButton('camera', 'Save this frame as an image', A.saveFrame), icon('sound'),
      h('input', { type: 'range', id: 'monitor', min: 0, max: 1, step: 0.01, value: 1, title: 'Preview volume', 'aria-label': 'Preview volume', oninput: e => A.player.setVolume(+e.target.value) })));
  A.player.onState = on => { playButton.replaceChildren(icon(on ? 'pause' : 'play')); playButton.setAttribute('aria-label', on ? 'Pause' : 'Play'); updateHandles(); };
  $('handles').append(...Array.from({ length: 5 }, () => h('i')));
  [...$('handles').children].forEach((el, i) => el.addEventListener('pointerdown', e => i === 4 ? rotate(e) : resize(e)));
  $('view').addEventListener('pointerdown', press);
  new ResizeObserver(layoutStage).observe($('view'));
}

export function layoutStage() {
  const box = $('view'), c = $('canvas'), { w, h: ph } = state.p, k = Math.min((box.clientWidth - 20) / w, (box.clientHeight - 60) / ph);
  if (!(k > 0)) return;
  scale = k;
  const cw = Math.round(w * k), ch = Math.round(ph * k);
  Object.assign(c.style, { width: `${cw}px`, height: `${ch}px`, left: `${(box.clientWidth - cw) / 2}px`, top: `${(box.clientHeight - ch) / 2}px` });
  // Preview resolution follows the window but stays light enough for real-time playback.
  const q = Math.min(1, 720 / Math.min(w, ph), Math.max(0.2, k * devicePixelRatio));
  A.player.resize(T.clamp(Math.round(w * q), 2, 4096), T.clamp(Math.round(ph * q), 2, 4096));
  updateHandles();
}

export function showTime(t) {
  timeText.replaceChildren(T.timecode(t, state.p.fps), h('em', null, ` / ${T.timecode(T.duration(state.p), state.p.fps)}`));
}

const active = () => { const c = selected(); return c && A.isVisual(c) && T.isActive(c, A.player.time) ? c : null; };
const boxOf = c => clipBox(state.p, c, A.player.time, state.p.w, state.p.h);

export function updateHandles() {
  const c = !A.player.playing && active(), el = $('handles');
  el.hidden = !c;
  if (!c) return;
  const b = boxOf(c), s = $('canvas').style, w = b.w * scale, hh = b.h * scale;
  Object.assign(el.style, { width: `${w}px`, height: `${hh}px`, left: `${parseFloat(s.left) + b.cx * scale - w / 2}px`, top: `${parseFloat(s.top) + b.cy * scale - hh / 2}px`, rotate: `${b.rot}deg` });
}

function pointIn(e) { const r = $('canvas').getBoundingClientRect(); return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }; }
function hit(e) {
  const pt = pointIn(e), t = A.player.time, order = [];
  for (const track of state.p.tracks) if (!track.hide && track.kind !== 'audio') order.push(...T.trackClips(state.p, track.id).filter(c => T.isActive(c, t) && A.isVisual(c)).reverse());
  return order.find(c => {
    const b = boxOf(c), a = -b.rot * Math.PI / 180, dx = pt.x - b.cx, dy = pt.y - b.cy;
    return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= b.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= b.h / 2;
  });
}

const change = (id, values) => { const c = T.findClip(state.p, id); T.setPose(c, A.player.time - c.start, values); preview(); A.player.requestDraw(); };

function guides(x, y) {
  const s = $('canvas').style;
  $('guides').replaceChildren(...[
    x && h('i', { style: { left: `${parseFloat(s.left) + parseFloat(s.width) / 2}px`, top: s.top, width: '1px', height: s.height } }),
    y && h('i', { style: { top: `${parseFloat(s.top) + parseFloat(s.height) / 2}px`, left: s.left, height: '1px', width: s.width } })
  ].filter(Boolean));
}

function press(e) {
  if (e.target.closest('#handles i')) return;
  if (A.player.playing) A.player.pause();
  const c = hit(e);
  if (!c) { select([]); return; }
  if (selected() !== c) select([c.id]);
  const from = T.poseAt(c, A.player.time - c.start);
  drag(e, (dx, dy, ev) => {
    begin();
    let x = from.x + dx / scale / state.p.w, y = from.y + dy / scale / state.p.h;
    const near = 7 / scale, sx = !ev.altKey && Math.abs(x * state.p.w) < near, sy = !ev.altKey && Math.abs(y * state.p.h) < near;
    if (sx) x = 0;
    if (sy) y = 0;
    guides(sx, sy);
    change(c.id, { x, y });
  }, moved => { guides(); if (moved) commit(); });
}

function resize(e) {
  e.stopPropagation();
  const c = active(), b = boxOf(c), from = T.poseAt(c, A.player.time - c.start), start = pointIn(e), d0 = Math.hypot(start.x - b.cx, start.y - b.cy) || 1;
  drag(e, (dx, dy, ev) => { begin(); const pt = pointIn(ev); change(c.id, { scale: T.clamp(from.scale * Math.hypot(pt.x - b.cx, pt.y - b.cy) / d0, 0.02, 20) }); }, m => m && commit());
}

function rotate(e) {
  e.stopPropagation();
  const c = active(), b = boxOf(c), from = T.poseAt(c, A.player.time - c.start), angle = pt => Math.atan2(pt.y - b.cy, pt.x - b.cx) * 180 / Math.PI, a0 = angle(pointIn(e));
  drag(e, (dx, dy, ev) => {
    begin();
    let r = from.rot + angle(pointIn(ev)) - a0;
    r = ((r + 180) % 360 + 360) % 360 - 180;
    const right = Math.round(r / 45) * 45;
    if (ev.shiftKey || Math.abs(r - right) < 2) r = ev.shiftKey ? Math.round(r / 15) * 15 : right;
    change(c.id, { rot: r });
  }, m => m && commit());
}
