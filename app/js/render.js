// Draws one frame of the project. Preview and export both call drawFrame, so what you see is what you get.
import { clamp, end, isActive, mainClips, overlap, poseAt, trackClips } from './timeline.js';
import { byId, EFFECTS, LOOKS, SHAPES } from './presets.js';
import { bare, wordTimes } from './words.js';
import { applyFx, hasFx, mix } from './fx.js';

const pool = {};
function scratch(name, w, h) {
  const c = pool[name] ||= document.createElement('canvas');
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.clearRect(0, 0, w, h);
  return g;
}

const unit = (w, h) => Math.min(w, h) / 1080;
const easeOut = k => 1 - (1 - k) ** 3;
const paths = new Map();
const shapePath = s => paths.get(s.id) || paths.set(s.id, new Path2D(s.d)).get(s.id);

/** Progress of the entrance (0 to 1) and exit (1 to 0) animations. */
function animate(c, local, W, H) {
  const m = { dx: 0, dy: 0, scale: 1, rot: 0, alpha: 1 };
  for (const [anim, k] of [[c.animIn, c.animIn && local / c.animIn.dur], [c.animOut, c.animOut && (c.dur - local) / c.animOut.dur]]) {
    if (!anim || k >= 1) continue;
    const p = easeOut(clamp(k, 0, 1)), q = 1 - p;
    if (anim.id === 'fade') m.alpha *= clamp(k, 0, 1);
    if (['left', 'right', 'up', 'down', 'spin'].includes(anim.id)) m.alpha *= Math.min(1, p * 1.6);
    if (anim.id === 'left') m.dx -= q * W * 0.4;
    if (anim.id === 'right') m.dx += q * W * 0.4;
    if (anim.id === 'up') m.dy += q * H * 0.3;
    if (anim.id === 'down') m.dy -= q * H * 0.3;
    if (anim.id === 'grow') { m.scale *= 0.4 + 0.6 * p; m.alpha *= p; }
    if (anim.id === 'shrink') { m.scale *= 1 + 0.8 * q; m.alpha *= p; }
    if (anim.id === 'pop') { const b = clamp(k, 0, 1); m.scale *= Math.max(0, 1 + 2.7 * (b - 1) ** 3 + 1.7 * (b - 1) ** 2); }
    if (anim.id === 'spin') { m.rot -= q * 180; m.scale *= Math.max(0.01, p); }
  }
  return m;
}

export const fontOf = t => `${t.weight} ${t.size}px "${t.font}", "Golos Text", sans-serif`;
/** Room for the current word to grow without touching its neighbours. */
const roomOf = t => `${t.highlight ? (t.grow || 0) * t.size * 1.6 : 0}px`;
const measureCtx = document.createElement('canvas').getContext('2d');

/** Text layout in 1080-unit space. */
function textLayout(t) {
  const g = measureCtx;
  g.font = fontOf(t);
  g.letterSpacing = `${t.spacing}px`;
  g.wordSpacing = roomOf(t);
  const lines = (t.upper ? t.value.toUpperCase() : t.value).split('\n').map(s => ({ s, w: g.measureText(s).width }));
  const lh = t.size * t.line, pad = t.box ? t.size * 0.32 : t.strokeWidth / 2 + t.size * 0.08;
  return { lines, lh, pad, w: Math.max(t.size * 0.4, ...lines.map(l => l.w)) + pad * 2, h: lines.length * lh + (t.box ? pad : 0) };
}

/** Untransformed size of a clip on a W x H canvas, in pixels. */
export function baseSize(p, c, W, H, source) {
  const u = unit(W, H);
  if (c.type === 'text') { const l = textLayout(c.text); return { w: l.w * u, h: l.h * u }; }
  if (c.type === 'shape') return { w: 300 * u, h: 300 * u };
  const m = source || p.media.find(x => x.id === c.mediaId) || { w: 16, h: 9 };
  const w = m.w || 16, h = m.h || 9;
  const k = (c.fit === 'fill' ? Math.max : Math.min)(W / w, H / h);
  return { w: w * k, h: h * k };
}

/** Box of a clip on the canvas, for the selection handles. */
export function clipBox(p, c, t, W, H) {
  const pose = poseAt(c, t - c.start), s = baseSize(p, c, W, H);
  return { cx: W / 2 + pose.x * W, cy: H / 2 + pose.y * H, w: s.w * pose.scale, h: s.h * pose.scale, rot: pose.rot };
}

function drawText(g, c, local, u) {
  const t = c.text, l = textLayout(t);
  g.scale(u, u);
  if (t.box) {
    g.fillStyle = t.box;
    g.beginPath();
    g.roundRect(-l.w / 2, -l.h / 2, l.w, l.h, t.size * 0.16);
    g.fill();
  }
  g.font = fontOf(t);
  g.letterSpacing = `${t.spacing}px`;
  g.wordSpacing = roomOf(t);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.lineJoin = 'round';

  const total = l.lines.reduce((n, x) => n + x.s.length, 0);
  let visible = Infinity;
  for (const [a, k] of [[c.animIn, c.animIn && local / c.animIn.dur], [c.animOut, c.animOut && (c.dur - local) / c.animOut.dur]]) {
    if (!a || k >= 1) continue;
    if (a.id === 'type') visible = Math.min(visible, Math.floor(total * clamp(k, 0, 1)));
    if (a.id === 'words') {
      const words = l.lines.flatMap(x => x.s.split(/(?<=\s)/)), n = Math.ceil(words.length * clamp(k, 0, 1));
      visible = Math.min(visible, words.slice(0, n).reduce((s, w) => s + w.length, 0));
    }
  }
  // Pieces of text to draw: whole lines, or single words when words look different from each other.
  const byWord = Boolean(t.highlight || t.keyColor && c.keys?.length), pieces = [];
  let offset = 0, count = 0;
  l.lines.forEach((line, i) => {
    const left = t.align === 'left' ? -l.w / 2 + l.pad : t.align === 'right' ? l.w / 2 - l.pad - line.w : -line.w / 2;
    const y = (i - (l.lines.length - 1) / 2) * l.lh + t.size * 0.04, text = line.s.slice(0, Math.max(0, visible - offset));
    offset += line.s.length;
    if (!byWord) { if (text) pieces.push({ s: text, x: left, y }); return; }
    let pos = 0;
    for (const s of line.s.split(/(?<=\s)(?=\S)/)) {
      const shown = text.slice(pos, pos + s.length).trimEnd(), lead = s.length - s.trimStart().length;
      if (s.trim()) {
        if (shown.trim()) pieces.push({ s: shown.trimStart(), x: left + g.measureText(line.s.slice(0, pos + lead)).width, y, w: g.measureText(shown.trimStart()).width - t.spacing, word: count });
        count++;
      }
      pos += s.length;
    }
  });
  if (byWord) {
    const spoken = t.spoken || 'fill', grow = t.grow || 0;
    const times = t.highlight ? wordTimes(c) : [], keys = new Set(t.keyColor ? c.keys : []);
    // The last word that has started. The tolerance keeps a frame that lands exactly on a word.
    let current = -1;
    times.forEach((at, i) => { if (at <= local + 1e-4) current = i; });
    for (const q of pieces) {
      const on = spoken === 'fill' ? q.word <= current : q.word === current;
      q.color = keys.has(bare(q.s)) ? t.keyColor : t.color;
      if (!t.highlight) continue;
      if (spoken === 'show' && q.word > current) q.hidden = true;
      if (on && spoken === 'box') q.box = t.highlight;
      else if (on && !(keys.has(bare(q.s)) && spoken !== 'fill')) q.color = t.highlight;
      if (q.word === current) q.scale = 1 + grow * easeOut(clamp((local - times[current]) / 0.12, 0, 1));
      q.top = q.word === current;
    }
    // The current word can be larger than its place, so it goes on top.
    pieces.sort((a, b) => (a.top ? 1 : 0) - (b.top ? 1 : 0));
  }

  const pass = mode => {
    for (const q of pieces) {
      if (q.hidden) continue;
      g[mode === 'stroke' ? 'strokeStyle' : 'fillStyle'] = mode === 'stroke' ? t.stroke : q.color || t.color;
      if (!(q.scale > 1)) { g[mode + 'Text'](q.s, q.x, q.y); continue; }
      g.save();
      g.translate(q.x + q.w / 2, q.y);
      g.scale(q.scale, q.scale);
      g[mode + 'Text'](q.s, -q.w / 2, 0);
      g.restore();
    }
  };
  for (const q of pieces) {
    if (!q.box) continue;
    const px = t.size * 0.16, h = t.size * 1.16;
    g.fillStyle = q.box;
    g.beginPath();
    g.roundRect(q.x - px, q.y - h / 2 - t.size * 0.04, q.w + px * 2, h, t.size * 0.18);
    g.fill();
  }

  if (t.shadow) { g.shadowColor = `rgba(0,0,0,${t.shadow})`; g.shadowBlur = t.size * 0.25 * u; g.shadowOffsetY = t.size * 0.06 * u; }
  if (t.strokeWidth) { g.lineWidth = t.strokeWidth; pass('stroke'); g.shadowColor = 'transparent'; }
  pass('fill');
  g.shadowColor = 'transparent';
}

function drawShape(g, c, u) {
  const s = byId(SHAPES, c.shape.id);
  if (!s) return;
  g.scale(1.5 * u, 1.5 * u);
  if (s.stroke) {
    g.strokeStyle = c.shape.color;
    g.lineWidth = s.stroke;
    g.lineCap = g.lineJoin = 'round';
    g.stroke(shapePath(s));
  } else {
    g.fillStyle = c.shape.color;
    g.fill(shapePath(s));
  }
}

function drawClip(g, p, c, t, W, H, getSource) {
  const local = t - c.start, u = unit(W, H);
  const source = c.type === 'media' ? getSource(c, c.in + local * c.speed, W, H) : null;
  if (c.type === 'media' && !source) return;
  const pose = poseAt(c, local), a = animate(c, local, W, H);
  g.save();
  g.globalAlpha *= clamp(pose.opacity * a.alpha, 0, 1);
  g.translate(W / 2 + pose.x * W + a.dx, H / 2 + pose.y * H + a.dy);
  g.rotate((pose.rot + a.rot) * Math.PI / 180);
  g.scale(pose.scale * a.scale * (c.flip ? -1 : 1), pose.scale * a.scale);
  if (c.type === 'text') drawText(g, c, local, u);
  else if (c.type === 'shape') drawShape(g, c, u);
  else {
    const { w, h } = baseSize(p, c, W, H, source);
    const fx = mix([byId(LOOKS, c.look)?.fx || {}, c.lookAmount], [c.adjust, 1]);
    let image = source.image;
    if (hasFx(fx, c.key)) {
      // The shader only needs as many pixels as will be shown.
      const k = Math.min(1, w * pose.scale / source.w);
      let input = image, iw = source.w, ih = source.h;
      if (k < 0.75) {
        iw = Math.max(2, Math.round(source.w * k)); ih = Math.max(2, Math.round(source.h * k));
        const small = scratch('small', iw, ih);
        small.drawImage(image, 0, 0, iw, ih);
        input = small.canvas;
      }
      image = applyFx(input, iw, ih, fx, c.key, t);
    }
    g.imageSmoothingQuality = 'high';
    g.drawImage(image, -w / 2, -h / 2, w, h);
  }
  g.restore();
}

/** Fill behind a main clip that does not cover the frame. */
function drawBackdrop(g, p, c, t, W, H, getSource) {
  g.fillStyle = p.background.color;
  g.fillRect(0, 0, W, H);
  if (p.background.mode !== 'blur' || !c) return;
  const s = getSource(c, c.in + (t - c.start) * c.speed, W, H);
  if (!s) return;
  const sw = 160, sh = Math.max(2, Math.round(160 * H / W)), k = Math.max(sw / s.w, sh / s.h) * 1.1;
  const tiny = scratch('tiny', sw, sh);
  tiny.drawImage(s.image, (sw - s.w * k) / 2, (sh - s.h * k) / 2, s.w * k, s.h * k);
  g.drawImage(applyFx(tiny.canvas, sw, sh, { blur: 1.6, exposure: -0.35 }, null, 0), 0, 0, W, H);
}

function drawTransition(g, a, b, id, k, W, H) {
  const e = k * k * (3 - 2 * k), put = (img, x = 0, y = 0) => g.drawImage(img, x, y);
  const clip = build => { put(a); g.save(); g.beginPath(); build(); g.clip(); put(b); g.restore(); };
  const about = (img, scale, alpha, rot = 0) => { g.save(); g.globalAlpha = clamp(alpha, 0, 1); g.translate(W / 2, H / 2); g.rotate(rot); g.scale(scale, scale); g.drawImage(img, -W / 2, -H / 2); g.restore(); };
  switch (id) {
    case 'black': case 'white':
      put(k < 0.5 ? a : b);
      g.save(); g.globalAlpha = 1 - Math.abs(k - 0.5) * 2; g.fillStyle = id === 'black' ? '#000' : '#fff'; g.fillRect(0, 0, W, H); g.restore();
      break;
    case 'slideLeft': put(a); put(b, W * (1 - e)); break;
    case 'slideUp': put(a); put(b, 0, H * (1 - e)); break;
    case 'push': put(a, -W * e); put(b, W * (1 - e)); break;
    case 'wipe': clip(() => g.rect(0, 0, W * e, H)); break;
    case 'diagonal': { const x = (W + H) * e; clip(() => { g.moveTo(0, 0); g.lineTo(x, 0); g.lineTo(x - H, H); g.lineTo(-H, H); }); break; }
    case 'iris': clip(() => g.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * e, 0, 7)); break;
    case 'blinds': clip(() => { for (let i = 0; i < 8; i++) g.rect(0, i * H / 8, W, H / 8 * e + 1); }); break;
    case 'zoom': about(b, 1, 1); about(a, 1 + e * 1.6, 1 - e); break;
    case 'spin': if (k < 0.5) about(a, 1 + e, 1, e * 0.7); else about(b, 2 - e, 1, (e - 1) * 0.7); break;
    default: put(a); g.save(); g.globalAlpha = k; put(b); g.restore();
  }
}

/**
 * @param g          2D context to draw into, W x H pixels
 * @param getSource  (clip, sourceTime, W, H) => {image, w, h} | null
 */
export function drawFrame(g, p, t, W, H, getSource) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  const main = p.tracks.find(x => x.kind === 'main');
  const list = main.hide ? [] : mainClips(p);
  const active = list.filter(c => isActive(c, t));
  if (active.length > 1) {
    const [a, b] = active, layers = [];
    for (const [name, c] of [['a', a], ['b', b]]) {
      const s = scratch('layer-' + name, W, H);
      drawBackdrop(s, p, c, t, W, H, getSource);
      drawClip(s, p, c, t, W, H, getSource);
      layers.push(s.canvas);
    }
    g.fillStyle = p.background.color;
    g.fillRect(0, 0, W, H);
    drawTransition(g, ...layers, a.transition?.id, clamp((t - b.start) / (overlap(a, b) || 1), 0, 1), W, H);
  } else {
    drawBackdrop(g, p, active[0], t, W, H, getSource);
    if (active[0]) drawClip(g, p, active[0], t, W, H, getSource);
  }
  for (const track of [...p.tracks].reverse()) {
    if (track.kind !== 'overlay' || track.hide) continue;
    for (const c of trackClips(p, track.id)) {
      if (!isActive(c, t)) continue;
      if (c.type === 'fx') {
        const copy = scratch('fx', W, H);
        copy.drawImage(g.canvas, 0, 0);
        const edge = Math.min(1, (t - c.start) / 0.15 + 0.2, (end(c) - t) / 0.15 + 0.2);
        g.drawImage(applyFx(copy.canvas, W, H, mix([byId(EFFECTS, c.effect)?.fx || {}, c.amount * edge]), null, t), 0, 0, W, H);
      } else drawClip(g, p, c, t, W, H, getSource);
    }
  }
}
