// Everything the person can do to a project, shared by buttons, shortcuts and drag and drop.
import * as T from './timeline.js';
import { keyWords, wordsOf } from './words.js';
import { assets, findMedia, loadMedia, loadSound, onMediaChange, sourceLength } from './media.js';
import { edit, mediaChanged, select, selected, state } from './store.js';
import { baseSize, drawFrame } from './render.js';
import { toast } from './dom.js';

export let player;
export const setPlayer = p => { player = p; };
onMediaChange(() => mediaChanged());

const isAudio = m => m.kind === 'audio';
const kindOf = m => isAudio(m) ? 'audio' : 'overlay';
export const isVisual = c => c.type !== 'fx' && !(c.type === 'media' && isAudioClip(c));
export const isAudioClip = c => { const m = c.type === 'media' && findMedia(state.p, c.mediaId); return Boolean(m && isAudio(m)); };

/** Add described files to the library. Returns their library entries once they are readable. */
export async function importFiles(files) {
  const added = [];
  for (const f of files) {
    const known = state.p.media.find(m => m.path === f.path);
    if (known && !known.missing) continue;
    const m = known || { id: 'm' + T.uid(), name: f.name, kind: f.kind };
    Object.assign(m, { path: f.path, url: f.url, size: f.size, missing: false });
    if (!known) state.p.media.push(m);
    added.push(m);
  }
  mediaChanged();
  for (const m of added) await loadMedia(m);
  const bad = added.filter(m => assets(m.id).error);
  if (bad.length) toast(`Could not read ${bad.map(m => m.name).join(', ')}.`);
  window.desktop.setDirty(true);
  return added.filter(m => !assets(m.id).error);
}
export const pickFiles = async () => importFiles(await window.desktop.pickMedia());

export async function relink(m) {
  const f = await window.desktop.locate(m.name);
  if (!f) return;
  if (f.kind !== m.kind) { toast(`Choose ${m.kind === 'image' ? 'an image' : m.kind === 'audio' ? 'an audio file' : 'a video'} to replace ${m.name}.`); return; }
  Object.assign(m, { path: f.path, url: f.url, name: f.name, missing: false });
  await loadMedia(m);
  player.refresh();
}

/** Put a voice recording where the playhead was. `late` seconds at its start are the delay of the sound hardware. */
export function addVoice(m, time, late) {
  const clip = T.newClip({ mediaId: m.id, in: late, dur: m.dur - late });
  edit(p => T.placeClip(p, clip, 'audio', time));
  select([clip.id]);
  player.seek(time);
}

export function removeMedia(id) {
  edit(p => { T.removeClips(p, p.clips.filter(c => c.mediaId === id).map(c => c.id)); });
  state.p.media = state.p.media.filter(m => m.id !== id);
  mediaChanged();
}

/** Put a library item on the timeline. Video and scenes go to the main track unless told otherwise. */
export async function addMedia(id, { time = player.time, track } = {}) {
  if (id.startsWith('sound:')) await loadSound(id);
  const m = findMedia(state.p, id);
  if (!m) return;
  if (assets(id).error) { toast(`${m.name} cannot be used: ${assets(id).error}`); return; }
  if (!m.dur && (m.kind === 'video' || m.kind === 'audio')) { toast(`${m.name} is still loading.`); return; }
  const clip = T.newClip({ mediaId: id, dur: m.dur || (m.kind === 'scene' ? 5 : 4) });
  edit(p => {
    if (isAudio(m)) T.placeClip(p, clip, 'audio', time, track);
    else if (track && track !== 'main') { clip.scale = 0.5; T.placeClip(p, clip, 'overlay', time, track === 'new' ? null : track); }
    else T.insertMain(p, clip, time);
  });
  select([clip.id]);
}

export function addText(style, extra = {}) {
  const clip = T.newClip({ type: 'text', dur: 3, text: { ...style.text }, ...extra });
  edit(p => T.placeClip(p, clip, 'overlay', player.time));
  select([clip.id]);
}
export function addShape(shape) {
  const clip = T.newClip({ type: 'shape', dur: 3, shape: { id: shape.id, color: shape.color }, animIn: { id: 'pop', dur: 0.4 } });
  edit(p => T.placeClip(p, clip, 'overlay', player.time));
  select([clip.id]);
}
export function addEffect(effect) {
  const clip = T.newClip({ type: 'fx', dur: 2, effect: effect.id, amount: 1 });
  edit(p => T.placeClip(p, clip, 'overlay', player.time));
  select([clip.id]);
}

/** Break a caption that is wider than the frame into two lines of similar length, and shrink it if that is not enough. */
function fitCaption(p, clip) {
  const room = p.w * 0.88, wide = () => baseSize(p, clip, p.w, p.h).w, words = wordsOf(clip.text.value);
  if (wide() > room && words.length > 1) {
    const options = words.slice(1).map((w, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
    clip.text.value = options.sort((a, b) => Math.max(...a.map(s => s.length)) - Math.max(...b.map(s => s.length)))[0].join('\n');
  }
  clip.scale = Math.min(1, room / wide());
}
export function addCaptions(cues, style) {
  if (!cues.length) { toast('No captions found.'); return; }
  const group = 'cap' + T.uid();
  edit(p => {
    let track;
    for (const q of cues) {
      const clip = T.newClip({ type: 'text', dur: Math.max(T.MIN_DUR, q.end - q.start), y: 0.36, group, text: { ...style.text, value: q.text } });
      if (!q.text.includes('\n')) fitCaption(p, clip);
      if (q.words) clip.words = q.words.map(x => ({ w: x.w, t: x.t - q.start }));
      if (style.text.keyColor) clip.keys = keyWords(q.text);
      T.placeClip(p, clip, 'overlay', q.start, track);
      track = clip.track;
    }
  });
  toast(`Added ${cues.length} captions.`);
}

export function setTransition(clip, id, dur) {
  const list = T.mainClips(state.p), i = list.indexOf(clip);
  if (i < 0 || !list[i + 1]) { toast('Select a clip on the main track that has another clip after it.'); return; }
  edit(p => { clip.transition = id ? { id, dur: dur ?? clip.transition?.dur ?? 0.6 } : null; T.layout(p); });
}
/** The cut nearest to the playhead, used when nothing suitable is selected. */
export function nearestCut() {
  const list = T.mainClips(state.p), sel = selected();
  if (sel && list.indexOf(sel) >= 0 && list.indexOf(sel) < list.length - 1) return sel;
  return list.slice(0, -1).sort((a, b) => Math.abs(T.end(a) - player.time) - Math.abs(T.end(b) - player.time))[0] || null;
}

export function split() {
  const t = player.time, inside = c => t > c.start + T.MIN_DUR && t < T.end(c) - T.MIN_DUR;
  const chosen = state.sel.map(id => T.findClip(state.p, id)).filter(inside);
  const targets = chosen.length ? chosen : T.mainClips(state.p).filter(inside).slice(0, 1);
  if (!targets.length) { toast('Move the playhead over a clip to split it.'); return; }
  const made = edit(p => targets.map(c => T.splitClip(p, c, t)).filter(Boolean));
  if (made.length) select(made.map(c => c.id));
}

export function remove() {
  if (!state.sel.length) return;
  const ids = state.sel;
  edit(p => T.removeClips(p, ids));
}

export function duplicate() {
  const clips = state.sel.map(id => T.findClip(state.p, id)).filter(Boolean);
  if (!clips.length) return;
  paste(clips, T.end(clips[clips.length - 1]));
}

let clipboard = [];
export function copy() {
  clipboard = state.sel.map(id => structuredClone(T.findClip(state.p, id)));
  if (clipboard.length) toast(clipboard.length === 1 ? 'Clip copied.' : `${clipboard.length} clips copied.`);
}
export function paste(source = clipboard, time = player.time) {
  if (!source.length) return;
  const first = Math.min(...source.map(c => c.start));
  const made = edit(p => source.map(c => {
    const copyOf = { ...structuredClone(c), id: T.uid() }, at = time + c.start - first;
    if (c.track === 'main') T.insertMain(p, copyOf, at + 1e-3);
    else T.placeClip(p, copyOf, isAudioClip(copyOf) ? 'audio' : 'overlay', at, c.track);
    return copyOf.id;
  }));
  select(made);
}

export function detachAudio() {
  const c = selected();
  if (!c || c.type !== 'media' || isAudioClip(c) || !assets(c.mediaId).audio) { toast('Select a video clip with sound.'); return; }
  // The picture and the sound share one source file; the copy is told to play as audio only.
  const m = findMedia(state.p, c.mediaId);
  const id = m.id + ':audio';
  if (!state.p.media.some(x => x.id === id)) {
    const entry = { ...m, id, name: `${m.name} (sound)`, kind: 'audio' };
    state.p.media.push(entry);
    loadMedia(entry);
  }
  edit(p => {
    const sound = T.newClip({ mediaId: id, dur: c.dur, in: c.in, speed: c.speed, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut });
    c.volume = 0;
    T.placeClip(p, sound, 'audio', c.start);
  });
}

export async function freeze() {
  const c = selected(), t = player.time;
  if (!c || c.track !== 'main' || !T.isActive(c, t)) { toast('Select a clip on the main track and put the playhead on the frame to hold.'); return; }
  const source = player.source(c, c.in + (t - c.start) * c.speed, state.p.w, state.p.h);
  if (!source) return;
  const canvas = document.createElement('canvas');
  canvas.width = source.w; canvas.height = source.h;
  canvas.getContext('2d').drawImage(source.image, 0, 0);
  const file = await window.desktop.storeFrame(await bytes(canvas));
  const [m] = await importFiles([file]);
  if (!m) return;
  const still = { ...structuredClone(c), id: T.uid(), mediaId: m.id, in: 0, speed: 1, dur: 2, keyframes: [], animIn: null, animOut: null, transition: null };
  Object.assign(still, T.poseAt(c, t - c.start));
  edit(p => {
    const right = T.splitClip(p, c, t);
    T.insertMain(p, still, right ? right.start + 1e-3 : t - c.start < c.dur / 2 ? c.start : T.end(c) + 1e-3);
  });
  select([still.id]);
}

const bytes = canvas => new Promise(r => canvas.toBlob(async b => r(new Uint8Array(await b.arrayBuffer())), 'image/png'));
export async function saveFrame() {
  const canvas = document.createElement('canvas'), { w, h } = state.p;
  canvas.width = w; canvas.height = h;
  drawFrame(canvas.getContext('2d', { alpha: false }), state.p, player.time, w, h, player.source);
  player.requestDraw();
  if (await window.desktop.saveFrame(await bytes(canvas))) toast('Frame saved.');
}

export function toggleMarker() {
  const t = player.time;
  edit(p => {
    const near = p.markers.find(m => Math.abs(m - t) < 0.05);
    p.markers = near != null ? p.markers.filter(m => m !== near) : [...p.markers, t].sort((a, b) => a - b);
  });
}

export function toggleKeyframe() {
  const c = selected(), local = c && player.time - c.start;
  if (!c || !isVisual(c) || local < 0 || local > c.dur) { toast('Select a clip and put the playhead on it.'); return; }
  edit(() => T.keyframeAt(c, local) ? T.removeKeyframe(c, local) : T.putKeyframe(c, local));
}

/** Drop a dragged clip: onto the main track, another track, or a new one. */
export function moveClip(p, c, time, targetTrack) {
  const kind = isAudioClip(c) ? 'audio' : 'overlay';
  if (targetTrack === 'main' && kind === 'overlay' && c.type === 'media') {
    if (c.track !== 'main') Object.assign(c, { x: 0, y: 0, scale: 1 });
    return T.insertMain(p, c, time);
  }
  if (c.track === 'main') {
    if (targetTrack === 'main' || !targetTrack) return T.insertMain(p, c, time);
    c.transition = null;
  }
  const t = p.tracks.find(x => x.id === targetTrack);
  c.track = null;
  return T.placeClip(p, c, kind, time, t?.kind === kind ? targetTrack : null);
}
export { kindOf, sourceLength };
