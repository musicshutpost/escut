// Pure timeline logic: no DOM, no media. Everything here is covered by test/unit.

import { shiftWords } from './words.js';

export const MIN_DUR = 0.1;
export const EPS = 1e-6;
export const POSE = ['x', 'y', 'scale', 'rot', 'opacity'];

let seq = 0;
export const uid = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const end = c => c.start + c.dur;
export const isActive = (c, t) => t >= c.start - EPS && t < end(c) - EPS;

export function newProject(w = 1920, h = 1080) {
  return {
    app: 'escut', version: 1, w, h, fps: 30, background: { mode: 'color', color: '#000000' },
    media: [], markers: [], clips: [],
    tracks: [{ id: 'main', kind: 'main', mute: false, hide: false }]
  };
}

export function newClip(props) {
  return {
    id: uid(), track: null, type: 'media', start: 0, dur: 3, in: 0, speed: 1,
    volume: 1, fadeIn: 0, fadeOut: 0,
    x: 0, y: 0, scale: 1, rot: 0, opacity: 1, flip: false, fit: 'fit',
    look: 'none', lookAmount: 1, adjust: {}, key: null,
    animIn: null, animOut: null, transition: null, keyframes: [],
    ...props
  };
}

export const mainClips = p => p.clips.filter(c => c.track === 'main').sort((a, b) => a.start - b.start);
export const trackClips = (p, id) => p.clips.filter(c => c.track === id).sort((a, b) => a.start - b.start);
export const duration = p => p.clips.reduce((m, c) => Math.max(m, end(c)), 0);
export const findClip = (p, id) => p.clips.find(c => c.id === id) || null;

/** Overlap between a main clip and the next one, limited so neither clip is swallowed. */
export function overlap(a, b) {
  return a?.transition && b ? Math.min(a.transition.dur, a.dur / 2, b.dur / 2) : 0;
}

/** The main track has no gaps: clips follow each other, overlapping only where there is a transition. */
export function layout(p) {
  const list = mainClips(p);
  let t = 0;
  list.forEach((c, i) => {
    c.start = t;
    t += c.dur - overlap(c, list[i + 1]);
  });
  p.tracks = p.tracks.filter(tr => tr.kind === 'main' || p.clips.some(c => c.track === tr.id));
  return p;
}

const collides = (p, trackId, start, dur, ignore) =>
  p.clips.some(c => c.track === trackId && c.id !== ignore && start < end(c) - 1e-3 && start + dur > c.start + 1e-3);

/** First track of this kind with room for the clip, or a new one. */
export function freeTrack(p, kind, clip, preferred) {
  const candidates = p.tracks.filter(t => t.kind === kind);
  if (kind === 'overlay') candidates.reverse();
  const order = [...candidates.filter(t => t.id === preferred), ...candidates.filter(t => t.id !== preferred)];
  const hit = order.find(t => !collides(p, t.id, clip.start, clip.dur, clip.id));
  if (hit) return hit.id;
  const track = { id: uid(), kind, mute: false, hide: false };
  if (kind === 'overlay') p.tracks.unshift(track); else p.tracks.push(track);
  return track.id;
}

/** Put a clip on the main track so that it lands where `time` points. */
export function insertMain(p, clip, time) {
  const list = mainClips(p).filter(c => c.id !== clip.id);
  let i = list.findIndex(c => time < c.start + c.dur / 2);
  if (i < 0) i = list.length;
  list.splice(i, 0, clip);
  clip.track = 'main';
  if (!p.clips.includes(clip)) p.clips.push(clip);
  list.forEach((c, k) => { c.start = k; });
  return layout(p);
}

export function placeClip(p, clip, kind, start, preferred) {
  clip.start = Math.max(0, start);
  clip.track = freeTrack(p, kind, clip, preferred);
  if (!p.clips.includes(clip)) p.clips.push(clip);
  return layout(p);
}

/**
 * Older versions put sound files dropped from Explorer a million seconds into the project. Bring such clips back,
 * or drop the lost one when the same file is already in use, so that it does not play over finished work.
 */
export function rescueStrayClips(p) {
  const far = 1e6, stray = p.clips.filter(c => c.track !== 'main' && c.start >= far);
  const used = new Set(p.clips.filter(c => !stray.includes(c)).map(c => c.mediaId).filter(Boolean));
  const extra = stray.filter(c => used.has(c.mediaId));
  p.clips = p.clips.filter(c => !extra.includes(c));
  for (const c of stray) {
    if (extra.includes(c)) continue;
    const { id, kind } = p.tracks.find(t => t.id === c.track);
    placeClip(p, c, kind, c.start - far, id);
  }
  return stray.length;
}

export function removeClips(p, ids) {
  p.clips = p.clips.filter(c => !ids.includes(c.id));
  return layout(p);
}

/**
 * Move several clips together by `shift` seconds. Clips on the main track travel as one block to the nearest cut,
 * and everything else moves by exactly as much as that block did, so the group stays in step.
 */
export function moveGroup(p, clips, shift) {
  const block = clips.filter(c => c.track === 'main').sort((a, b) => a.start - b.start);
  const others = clips.filter(c => c.track !== 'main').map(c => ({ c, start: c.start, track: c.track, kind: p.tracks.find(t => t.id === c.track).kind }));
  let delta = others.length ? Math.max(shift, -Math.min(...others.map(o => o.start))) : 0;
  if (block.length) {
    const before = block[0].start, edge = (shift > 0 ? end(block[block.length - 1]) : before) + shift;
    const list = mainClips(p).filter(c => !block.includes(c));
    let i = list.findIndex(c => edge < c.start + c.dur / 2);
    if (i < 0) i = list.length;
    list.splice(i, 0, ...block);
    list.forEach((c, k) => { c.start = k; });
    layout(p);
    delta = block[0].start - before;
  }
  // Lift them all first, so they do not collide with each other's old places.
  for (const o of others) o.c.track = null;
  for (const o of others) {
    o.c.start = Math.max(0, o.start + delta);
    o.c.track = freeTrack(p, o.kind, o.c, o.track);
  }
  return layout(p);
}

const ease = k => k * k * (3 - 2 * k);

/** Position, size, rotation and opacity at `local` seconds into the clip. */
export function poseAt(c, local) {
  const pose = Object.fromEntries(POSE.map(k => [k, c[k]]));
  const kf = c.keyframes;
  if (!kf?.length) return pose;
  const i = kf.findIndex(k => k.t > local);
  if (i === 0) return pick(kf[0]);
  if (i < 0) return pick(kf[kf.length - 1]);
  const a = kf[i - 1], b = kf[i], k = ease((local - a.t) / (b.t - a.t));
  for (const n of POSE) pose[n] = a[n] + (b[n] - a[n]) * k;
  return pose;
}
const pick = k => Object.fromEntries(POSE.map(n => [n, k[n]]));

/** Change the pose. A clip with keyframes gets one at this moment; otherwise the whole clip changes. */
export function setPose(c, local, values) {
  if (!c.keyframes?.length) return Object.assign(c, values);
  putKeyframe(c, local, { ...poseAt(c, local), ...values });
  return c;
}

export function putKeyframe(c, local, pose = poseAt(c, local)) {
  const t = clamp(local, 0, c.dur);
  const near = c.keyframes.find(k => Math.abs(k.t - t) < 0.02);
  if (near) Object.assign(near, pose);
  else c.keyframes = [...c.keyframes, { t, ...pose }].sort((a, b) => a.t - b.t);
}

export const keyframeAt = (c, local) => c.keyframes?.find(k => Math.abs(k.t - local) < 0.02) || null;

export function removeKeyframe(c, local) {
  const pose = poseAt(c, local);
  c.keyframes = c.keyframes.filter(k => Math.abs(k.t - local) >= 0.02);
  if (!c.keyframes.length) Object.assign(c, pose);
}

/** Cut a clip in two at timeline time t. Returns the right half, or null when t is not inside it. */
export function splitClip(p, c, t) {
  const at = t - c.start;
  if (at < MIN_DUR || c.dur - at < MIN_DUR) return null;
  const right = structuredClone(c);
  right.id = uid();
  right.start = t;
  right.dur = c.dur - at;
  right.in = c.in + at * c.speed;
  shiftWords(right, at);
  right.animIn = null;
  right.fadeIn = 0;
  if (c.keyframes.length) {
    const mid = poseAt(c, at);
    right.keyframes = [{ t: 0, ...mid }, ...c.keyframes.filter(k => k.t > at + 0.02).map(k => ({ ...k, t: k.t - at }))];
    c.keyframes = [...c.keyframes.filter(k => k.t < at - 0.02), { t: at, ...mid }];
  }
  c.dur = at;
  c.animOut = null;
  c.fadeOut = 0;
  c.transition = null;
  p.clips.push(right);
  layout(p);
  return right;
}

/** Move the left edge by `delta` seconds of timeline time. `source` is the media length, or null when endless. */
export function trimStart(p, c, delta, source) {
  let lo = -Infinity;
  if (source != null) lo = -c.in / c.speed;
  if (c.track !== 'main') {
    const prev = trackClips(p, c.track).filter(o => o.id !== c.id && o.start < c.start).pop();
    lo = Math.max(lo, (prev ? end(prev) : 0) - c.start);
  }
  const d = clamp(delta, lo, c.dur - MIN_DUR);
  c.dur -= d;
  c.in = source != null ? Math.max(0, c.in + d * c.speed) : 0;
  if (c.track !== 'main') c.start += d;
  shiftWords(c, d);
  c.keyframes = c.keyframes.map(k => ({ ...k, t: k.t - d })).filter(k => k.t >= -EPS);
  return layout(p);
}

export function trimEnd(p, c, delta, source) {
  let hi = Infinity;
  if (source != null) hi = (source - c.in) / c.speed - c.dur;
  if (c.track !== 'main') {
    const next = trackClips(p, c.track).find(o => o.id !== c.id && o.start >= end(c) - 1e-3);
    if (next) hi = Math.min(hi, next.start - end(c));
  }
  c.dur += clamp(delta, MIN_DUR - c.dur, Math.max(0, hi));
  return layout(p);
}

/** Change speed and keep the same piece of source material. */
export function setSpeed(p, c, speed) {
  const ratio = c.speed / speed;
  c.dur = Math.max(MIN_DUR, c.dur * ratio);
  c.keyframes = c.keyframes.map(k => ({ ...k, t: k.t * ratio }));
  c.speed = speed;
  if (c.track !== 'main' && collides(p, c.track, c.start, c.dur, c.id)) {
    c.track = freeTrack(p, p.tracks.find(t => t.id === c.track).kind, c);
  }
  return layout(p);
}

/** Closest snap target to any of `edges`, as an offset to add; 0 when nothing is near. */
export function snapOffset(edges, targets, tolerance) {
  let best = tolerance, off = 0, at = null;
  for (const e of edges) for (const t of targets) {
    const d = Math.abs(t - e);
    if (d < best) { best = d; off = t - e; at = t; }
  }
  return { offset: off, at };
}

/** Gain breakpoints [localTime, gain] for a clip, including fades and the crossfade of a transition. */
export function gainPoints(c, before = 0, after = 0) {
  const fi = Math.min(Math.max(c.fadeIn, before), c.dur), fo = Math.min(Math.max(c.fadeOut, after), c.dur - fi);
  const v = c.volume, pts = [[0, fi ? 0 : v]];
  if (fi) pts.push([fi, v]);
  if (fo) pts.push([c.dur - fo, v], [c.dur, 0]); else pts.push([c.dur, v]);
  return pts;
}

export function gainAt(pts, t) {
  if (t <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [t0, a] = pts[i - 1], [t1, b] = pts[i];
    if (t <= t1) return t1 === t0 ? b : a + (b - a) * (t - t0) / (t1 - t0);
  }
  return pts[pts.length - 1][1];
}

const stamp = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const seconds = (h, m, s, ms) => (h || 0) * 3600 + m * 60 + +s + ms.padEnd(3, '0') / 1000;

/** Parse SRT or WebVTT into [{start, end, text}]. */
export function parseSubtitles(source) {
  const cues = [];
  for (const block of source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const i = lines.findIndex(l => stamp.test(l));
    if (i < 0) continue;
    const m = stamp.exec(lines[i]);
    const text = lines.slice(i + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '').trim();
    const cue = { start: seconds(...m.slice(1, 5)), end: seconds(...m.slice(5, 9)), text };
    if (text && cue.end > cue.start) cues.push(cue);
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** Break a script into short caption lines and time them by length across [from, to]. */
export function timeCaptions(script, from, to, maxChars = 32) {
  const lines = [];
  for (const sentence of script.split(/\n+|(?<=[.!?…])\s+/)) {
    let line = '';
    for (const word of sentence.split(/\s+/).filter(Boolean)) {
      if (line && line.length + word.length + 1 > maxChars) { lines.push(line); line = ''; }
      line += (line ? ' ' : '') + word;
    }
    if (line) lines.push(line);
  }
  const weight = lines.map(l => l.length + 6), total = weight.reduce((a, b) => a + b, 0);
  let t = from;
  return lines.map((text, i) => {
    const start = t;
    t += (to - from) * weight[i] / total;
    return { start, end: t, text };
  });
}

export function timecode(t, fps) {
  const f = Math.max(0, Math.round(t * fps)), s = Math.floor(f / fps);
  const two = n => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}:${two(f % fps)}`;
}

/** Join recognised pieces of words into [{text, start, end}]. A piece that starts with a space starts a word. */
export function wordsFrom(segments, late = 0) {
  const words = [];
  for (const s of segments) {
    let word = null, space = false;
    s.tokens.forEach((raw, i) => {
      const token = raw.replace(/\u2581/g, ' '), text = token.trim(), start = s.start + Math.max(0, (s.times[i] ?? 0) - late);
      // The space before a word is sometimes a token of its own.
      space ||= token.startsWith(' ');
      if (!text) return;
      const mark = /^[\p{P}\p{S}]+$/u.test(text) && !/^[«„“"(¿¡]/.test(text);
      if (!word || (space && !mark)) {
        if (word) word.end = Math.min(start, word.end + 0.6);
        words.push(word = { text, start, end: start });
      } else word.text += text;
      if (!mark) word.end = start + 0.08;
      space = /\s$/.test(token);
    });
    if (word) word.end = Math.max(word.end, Math.min(s.end, word.end + 0.6));
  }
  return words;
}

/** Break words into caption lines at pauses, ends of sentences and the length limit. */
export function captionLines(words, { maxChars = 32, maxGap = 0.7, maxTime = 5 } = {}) {
  const lines = [];
  let line = null;
  for (const w of words) {
    const full = line && (line.text.length + w.text.length + 1 > maxChars || w.start - line.end > maxGap || w.end - line.start > maxTime || /[.!?…]$/.test(line.text));
    if (!line || full) lines.push(line = { ...w, words: [] });
    else { line.text += ` ${w.text}`; line.end = w.end; }
    line.words.push({ w: w.text, t: w.start });
  }
  lines.forEach((l, i) => {
    // Hold short lines long enough to read, without running into the next one.
    const next = lines[i + 1]?.start ?? Infinity;
    l.end = Math.min(next, Math.max(l.end + 0.15, l.start + 0.7));
    if (next - l.end < 0.25) l.end = next;
  });
  return lines.filter(l => l.end - l.start > 0.02);
}
