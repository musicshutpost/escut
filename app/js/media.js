// Media library: turns files, built-in scenes and built-in sounds into things the renderer and mixer can use.
import * as MB from 'mediabunny';
import { SCENES } from './scenes.js';
import { renderSound, SOUNDS } from './sounds.js';

export const RATE = 48000;
/** id -> { image, audio, peaks, thumbs, ready, error } */
const runtime = new Map();
const listeners = new Set();
export const onMediaChange = fn => listeners.add(fn);
const changed = id => listeners.forEach(fn => fn(id));

export const assets = id => runtime.get(id) || {};
export const sceneOf = id => SCENES.find(s => s.id === id);

/** Look an item up in the project or among the built-ins. */
export function findMedia(p, id) {
  const own = p.media.find(m => m.id === id);
  if (own) return own;
  const scene = sceneOf(id);
  if (scene) return { id, name: scene.name, kind: 'scene', w: 1920, h: 1080, dur: null };
  const sound = SOUNDS.find(s => s.id === id);
  return sound ? { id, name: sound.name, kind: 'audio', dur: sound.dur } : null;
}

/** Length of the source, or null for images, scenes and drawn clips. */
export function sourceLength(p, clip) {
  if (clip.type !== 'media') return null;
  const m = findMedia(p, clip.mediaId);
  return m && (m.kind === 'video' || m.kind === 'audio') ? m.dur : null;
}

export const openInput = url => new MB.Input({ source: new MB.UrlSource(url), formats: MB.ALL_FORMATS });

function peaksOf(buffer) {
  const per = 100, n = Math.ceil(buffer.duration * per), out = new Float32Array(n), d = buffer.getChannelData(0), step = buffer.sampleRate / per;
  for (let i = 0; i < n; i++) {
    let max = 0;
    for (let j = Math.floor(i * step), e = Math.min(d.length, (i + 1) * step); j < e; j += 4) max = Math.max(max, Math.abs(d[j]));
    out[i] = max;
  }
  return out;
}

async function decodeAudio(input) {
  const track = await input.getPrimaryAudioTrack();
  if (!track || !(await track.canDecode())) return null;
  const length = await track.computeDuration();
  if (!(length > 0)) return null;
  let out = null;
  for await (const { buffer, timestamp } of new MB.AudioBufferSink(track).buffers()) {
    out ||= new AudioBuffer({ numberOfChannels: Math.min(2, buffer.numberOfChannels), length: Math.ceil(length * buffer.sampleRate) + 1, sampleRate: buffer.sampleRate });
    // Encoder priming can give the first packets a negative time; skip that part.
    const at = Math.round(timestamp * out.sampleRate), skip = Math.max(0, -at);
    for (let ch = 0; ch < out.numberOfChannels; ch++) {
      if (skip < buffer.length && at + skip < out.length) out.copyToChannel(buffer.getChannelData(ch).subarray(skip), ch, at + skip);
    }
  }
  return out;
}

const once = (el, ok) => new Promise((resolve, reject) => {
  el.addEventListener(ok, resolve, { once: true });
  el.addEventListener('error', () => reject(new Error(el.error?.message || 'This file cannot be played.')), { once: true });
});

async function videoThumbs(input, m) {
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) return [];
  const n = Math.min(24, Math.max(4, Math.ceil(m.dur / 2))), height = 72, first = await track.getFirstTimestamp();
  const sink = new MB.CanvasSink(track, { height, width: Math.max(2, Math.round(height * m.w / m.h)), fit: 'fill' });
  const times = Array.from({ length: n }, (_, i) => Math.max(first, (i + 0.5) * m.dur / n));
  const out = [];
  for await (const r of sink.canvasesAtTimestamps(times)) if (r) out.push(r.canvas);
  return out;
}

/** Read what a file contains and fill in w, h, dur. Audio and thumbnails continue in the background. */
export async function loadMedia(m) {
  const r = { ready: false };
  runtime.set(m.id, r);
  if (m.missing || !m.url) { r.error = 'File not found'; changed(m.id); return; }
  try {
    if (m.kind === 'image') {
      const img = new Image();
      img.src = m.url;
      await img.decode();
      // Rasterise once: decoding a large photo on every frame is slow.
      const k = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      Object.assign(m, { w: c.width, h: c.height, dur: null });
      Object.assign(r, { image: c, thumbs: [c] });
    } else if (m.kind === 'video') {
      const v = document.createElement('video');
      v.muted = true; v.preload = 'metadata';
      const loaded = once(v, 'loadedmetadata');
      v.src = m.url;
      await loaded;
      if (!v.videoWidth) throw new Error('This file has no picture that can be shown.');
      Object.assign(m, { w: v.videoWidth, h: v.videoHeight, dur: v.duration });
      v.removeAttribute('src'); v.load();
    }
    if (m.kind !== 'image') {
      const input = openInput(m.url);
      r.audio = await decodeAudio(input).catch(() => null);
      if (r.audio) r.peaks = peaksOf(r.audio);
      if (m.kind === 'audio') {
        if (!r.audio) throw new Error('This audio format is not supported.');
        m.dur = r.audio.duration;
      } else {
        r.ready = true;
        changed(m.id);
        r.thumbs = await videoThumbs(input, m).catch(() => []);
      }
      input.dispose?.();
    }
    r.ready = true;
  } catch (e) {
    r.error = e.message || 'This file cannot be read.';
  }
  changed(m.id);
}

/** Make sure a built-in sound is rendered. */
export async function loadSound(id) {
  if (runtime.has(id)) return;
  const r = { ready: false };
  runtime.set(id, r);
  r.audio = await renderSound(id);
  r.peaks = peaksOf(r.audio);
  r.ready = true;
  changed(id);
}

export function loadBuiltins(p) {
  return Promise.all([...new Set(p.clips.map(c => c.mediaId))].filter(id => id?.startsWith('sound:')).map(loadSound));
}

const sceneCanvas = new Map();
/** Draw a built-in scene at a given time, sized for the frame it goes into. */
export function sceneFrame(id, time, W, H, slot = '') {
  const scene = sceneOf(id);
  if (!scene) return null;
  const key = id + slot;
  let c = sceneCanvas.get(key);
  if (!c) sceneCanvas.set(key, c = document.createElement('canvas'));
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  scene.draw(g, W, H, Math.max(0, time));
  return { image: c, w: W, h: H };
}
