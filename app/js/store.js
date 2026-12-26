// Project state, selection and undo history.
import { findClip, layout, newProject } from './timeline.js';

const LIMIT = 200;
export const state = { p: newProject(), sel: [], tab: 'media' };
const subs = new Set();
export const subscribe = fn => subs.add(fn);
const emit = what => subs.forEach(fn => fn(what));

let undoStack = [], redoStack = [], before = null, depth = 0;
const snap = () => JSON.stringify(state.p);

/** Begin a change that will be shown while it happens, such as a drag. */
export function begin() { before ??= snap(); }
export function preview() { emit('live'); }
/** Finish a change started with begin(). */
export function commit() {
  if (depth) { clean(); emit('live'); return; }
  if (before && before !== snap()) {
    undoStack.push(before);
    if (undoStack.length > LIMIT) undoStack.shift();
    redoStack = [];
    before = null;
    clean();
    emit('edit');
  } else { before = null; emit('live'); }
}
/** Run several edits as one step in the undo history. */
export async function batch(fn) {
  begin();
  depth++;
  try { return await fn(); } finally { depth--; commit(); }
}
export function edit(fn) { begin(); const r = fn(state.p); commit(); return r; }

function clean() { state.sel = state.sel.filter(id => findClip(state.p, id)); }
function step(from, to) {
  if (!from.length || before || depth) return;
  to.push(snap());
  // Media can be imported or relinked after the snapshot was taken, so the library is kept as it is now.
  const media = state.p.media;
  state.p = JSON.parse(from.pop());
  state.p.media = media;
  state.p.clips = state.p.clips.filter(c => !c.mediaId || /^(scene|sound):/.test(c.mediaId) || media.some(m => m.id === c.mediaId));
  layout(state.p);
  clean();
  emit('edit');
}
export const undo = () => step(undoStack, redoStack);
export const redo = () => step(redoStack, undoStack);
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

export function load(p) {
  state.p = p; state.sel = []; undoStack = []; redoStack = []; before = null;
  emit('load');
}
export function select(ids) { state.sel = ids; emit('select'); }
export function showTab(tab) { state.tab = tab; emit('tab'); }
export const selected = () => state.sel.length === 1 ? findClip(state.p, state.sel[0]) : null;
/** Library changes (imports, relinks) are not part of undo. */
export const mediaChanged = () => emit('media');
