// The catalogue behind the customizable toolbar: ready-made commands, and the steps custom actions are built from.
import * as T from './timeline.js';
import * as A from './actions.js';
import { batch, edit, redo, select, showTab, state, undo } from './store.js';
import { ANIMATIONS, byId, EFFECTS, LOOKS, SHAPES, TEXT_STYLES, TRANSITIONS } from './presets.js';
import { fit, setZoom, view } from './timeline-view.js';
import { showPage } from './inspector.js';
import { $ } from './dom.js';

/** Dialogs live in app.js; it fills these in. */
export const hooks = { exportQuick() {}, exportDialog() {}, captionsDialog() {}, recorder() {}, save() {} };

function addText() {
  A.addText(TEXT_STYLES[0]);
  showPage('Text');
  // Ready to type over the placeholder.
  const field = $('text-value');
  field?.focus();
  field?.select();
}

/** `step: true` commands can also be used inside custom actions. */
export const COMMANDS = [
  { id: 'split', icon: 'split', name: 'Split at playhead', key: 'S', run: A.split, step: true },
  { id: 'delete', icon: 'trash', name: 'Delete', key: 'Del', run: A.remove, step: true },
  { id: 'duplicate', icon: 'copy', name: 'Duplicate', key: 'Ctrl+D', run: A.duplicate, step: true },
  { id: 'freeze', icon: 'freeze', name: 'Freeze frame', run: A.freeze },
  { id: 'detach', icon: 'detach', name: 'Detach sound', run: A.detachAudio, step: true },
  { id: 'keyframe', icon: 'diamond', name: 'Keyframe', key: 'K', run: A.toggleKeyframe, step: true },
  { id: 'marker', icon: 'marker', name: 'Marker', key: 'M', run: A.toggleMarker, step: true },
  { id: 'text', icon: 'text', name: 'Add text', key: 'T', run: addText },
  { id: 'voice', icon: 'mic', name: 'Record voice', key: 'R', run: () => hooks.recorder() },
  { id: 'captions', icon: 'captions', name: 'Auto captions', run: () => hooks.captionsDialog() },
  { id: 'export1080', icon: 'export', label: '1080p', name: 'Export 1080p', key: 'Ctrl+Shift+E', run: () => hooks.exportQuick() },
  { id: 'export', icon: 'export', name: 'Export with options', key: 'Ctrl+E', run: () => hooks.exportDialog() },
  { id: 'copy', icon: 'copy', name: 'Copy', key: 'Ctrl+C', run: A.copy },
  { id: 'paste', icon: 'file', name: 'Paste', key: 'Ctrl+V', run: () => A.paste() },
  { id: 'undo', icon: 'undo', name: 'Undo', key: 'Ctrl+Z', run: undo },
  { id: 'redo', icon: 'redo', name: 'Redo', key: 'Ctrl+Y', run: redo },
  { id: 'save', icon: 'save', name: 'Save project', key: 'Ctrl+S', run: () => hooks.save() },
  { id: 'import', icon: 'media', name: 'Import files', run: A.pickFiles },
  { id: 'frame', icon: 'camera', name: 'Save frame as image', run: A.saveFrame },
  { id: 'transition', icon: 'transitions', name: 'Transitions', run: () => showTab('transitions') },
  { id: 'effects', icon: 'effects', name: 'Effects', run: () => showTab('effects') },
  { id: 'shapes', icon: 'shapes', name: 'Shapes', run: () => showTab('shapes') },
  { id: 'zoomin', icon: 'plus', name: 'Zoom in', key: '+', run: () => setZoom(view.zoom * 1.3) },
  { id: 'fit', icon: 'fit', name: 'Fit timeline', key: 'Shift+Z', run: fit }
];

const chosen = () => state.sel.map(id => T.findClip(state.p, id)).filter(Boolean);
/** Change every selected clip that `allow` accepts. */
const each = (allow, change) => edit(p => { for (const c of chosen()) if (allow(c)) change(c, p); });
const audible = c => c.type === 'media';
const timed = c => c.type === 'media' && T.EPS < c.dur && !/^scene:/.test(c.mediaId);
const picture = c => c.type === 'media' && !A.isAudioClip(c);

function cutTimes() {
  return [...new Set(state.p.clips.flatMap(c => [c.start, T.end(c)]))].sort((a, b) => a - b);
}
const MOVES = {
  start: () => 0, end: () => T.duration(state.p),
  next: () => cutTimes().find(t => t > A.player.time + 0.01) ?? T.duration(state.p),
  previous: () => cutTimes().reverse().find(t => t < A.player.time - 0.01) ?? 0
};
const names = list => list.map(x => [x.id, x.name]);
const number = (key, label, min, max, step, value) => ({ key, label, type: 'number', min, max, step, value });
const option = (key, label, options, value = options[0][0]) => ({ key, label, type: 'option', options, value });

/** Steps with settings. `fields` describe the settings, `run` gets their values. */
export const STEPS = [
  ...COMMANDS.filter(c => c.step).map(c => ({ id: c.id, name: c.name, fields: [], run: c.run })),
  { id: 'select', name: 'Select', fields: [option('what', 'Clips', [['playhead', 'Under the playhead'], ['main', 'Whole main track'], ['text', 'All text'], ['audio', 'All audio'], ['all', 'Everything'], ['none', 'Nothing']])],
    run({ what }) {
      const t = A.player.time, test = { playhead: c => T.isActive(c, t), main: c => c.track === 'main', text: c => c.type === 'text', audio: A.isAudioClip, all: () => true, none: () => false }[what];
      select(state.p.clips.filter(test).map(c => c.id));
    } },
  { id: 'move', name: 'Move playhead', fields: [option('to', 'To', [['next', 'Next cut'], ['previous', 'Previous cut'], ['start', 'Start'], ['end', 'End']])], run: ({ to }) => A.player.seek(MOVES[to]()) },
  { id: 'jump', name: 'Skip seconds', fields: [number('seconds', 'Seconds', -600, 600, 0.1, 1)], run: ({ seconds }) => A.player.seek(A.player.time + seconds) },
  { id: 'speed', name: 'Set speed', fields: [number('value', 'Speed ×', 0.1, 8, 0.05, 2)], run: ({ value }) => each(timed, (c, p) => T.setSpeed(p, c, value)) },
  { id: 'volume', name: 'Set volume', fields: [number('value', 'Percent', 0, 200, 1, 50)], run: ({ value }) => each(audible, c => { c.volume = value / 100; }) },
  { id: 'fades', name: 'Fade sound', fields: [number('in', 'In, s', 0, 5, 0.1, 0.5), number('out', 'Out, s', 0, 5, 0.1, 0.5)], run: v => each(audible, c => { c.fadeIn = v.in; c.fadeOut = v.out; }) },
  { id: 'size', name: 'Set size', fields: [number('value', 'Percent', 5, 500, 1, 120)], run: ({ value }) => each(A.isVisual, c => { c.scale = value / 100; for (const k of c.keyframes) k.scale = c.scale; }) },
  { id: 'opacity', name: 'Set opacity', fields: [number('value', 'Percent', 0, 100, 1, 50)], run: ({ value }) => each(A.isVisual, c => { c.opacity = value / 100; for (const k of c.keyframes) k.opacity = c.opacity; }) },
  { id: 'length', name: 'Set length', fields: [number('value', 'Seconds', 0.1, 600, 0.1, 3)], run: ({ value }) => each(() => true, (c, p) => T.trimEnd(p, c, value - c.dur, A.sourceLength(p, c))) },
  { id: 'look', name: 'Apply look', fields: [option('look', 'Look', names(LOOKS), 'daylight')], run: ({ look }) => each(picture, c => { c.look = look; }) },
  { id: 'enter', name: 'Entrance animation', fields: [option('id', 'Motion', names(ANIMATIONS)), number('dur', 'Seconds', 0.1, 5, 0.1, 0.5)], run: v => each(A.isVisual, c => { c.animIn = { ...v }; }) },
  { id: 'leave', name: 'Exit animation', fields: [option('id', 'Motion', names(ANIMATIONS)), number('dur', 'Seconds', 0.1, 5, 0.1, 0.5)], run: v => each(A.isVisual, c => { c.animOut = { ...v }; }) },
  { id: 'join', name: 'Transition after clip', fields: [option('id', 'Transition', names(TRANSITIONS)), number('dur', 'Seconds', 0.1, 3, 0.1, 0.6)],
    run: v => edit(p => { const last = T.mainClips(p).at(-1); for (const c of chosen()) if (c.track === 'main' && c !== last) c.transition = { ...v }; T.layout(p); }) },
  { id: 'write', name: 'Add text', fields: [{ key: 'value', label: 'Text', type: 'text', value: 'Your text' }, option('style', 'Style', names(TEXT_STYLES)), number('dur', 'Seconds', 0.1, 60, 0.1, 3)],
    run({ value, style, dur }) { const s = byId(TEXT_STYLES, style); A.addText({ ...s, text: { ...s.text, value } }, { dur }); } },
  { id: 'effect', name: 'Add effect', fields: [option('id', 'Effect', names(EFFECTS))], run: ({ id }) => A.addEffect(byId(EFFECTS, id)) },
  { id: 'shape', name: 'Add shape', fields: [option('id', 'Shape', names(SHAPES))], run: ({ id }) => A.addShape(byId(SHAPES, id)) }
];

export const defaults = step => Object.fromEntries(step.fields.map(f => [f.key, f.value]));

/** Settings come from storage, so bring them back inside their limits. */
export function checked(step, values = {}) {
  return Object.fromEntries(step.fields.map(f => {
    const v = values[f.key];
    if (f.type === 'number') return [f.key, v !== '' && v != null && Number.isFinite(+v) ? T.clamp(+v, f.min, f.max) : f.value];
    if (f.type === 'option') return [f.key, f.options.some(o => o[0] === v) ? v : f.value];
    return [f.key, typeof v === 'string' ? v : f.value];
  }));
}

/** Run a custom action. All of it is one step for Undo. */
export function runMacro(macro) {
  return batch(async () => {
    for (const s of macro.steps) {
      const step = STEPS.find(x => x.id === s.id);
      if (step) await step.run(checked(step, s.values));
    }
  });
}
