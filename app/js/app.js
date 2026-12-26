import * as T from './timeline.js';
import * as A from './actions.js';
import { $, h, icon, iconButton, toast } from './dom.js';
import { loadBuiltins, loadMedia } from './media.js';
import { bitrateFor, exportVideo, outputSize } from './exporter.js';
import { whenUnavailable } from './fx.js';
import { Player } from './player.js';
import { byId, FONTS, FORMATS, TEXT_STYLES } from './presets.js';
import { begin, commit, edit, load, mediaChanged, redo, select, state, subscribe, undo } from './store.js';
import { buildTabs, renderLibrary } from './library.js';
import { renderInspector, updateInspector } from './inspector.js';
import { buildStage, layoutStage, showTime, updateHandles } from './stage.js';
import { buildTools, fit, movePlayhead, render as renderTimeline, setZoom, updateTools, view } from './timeline-view.js';

const desktop = window.desktop;
const player = new Player($('canvas'), () => state.p);
A.setPlayer(player);

whenUnavailable(() => toast('Color, cutout and effects need WebGL, which this graphics driver does not offer. Updating the driver usually helps.'));

let saveTimer;
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => desktop.autosave(state.p).catch(() => toast('Autosave failed. Check free disk space.')), 500);
}

subscribe(what => {
  if (what === 'live') { renderTimeline(); updateHandles(); updateInspector(); return; }
  if (what === 'select') { renderTimeline(); renderInspector(); updateHandles(); updateTools(); if (state.tab === 'transitions') renderLibrary(); return; }
  if (what === 'tab') { renderLibrary(); return; }
  if (what === 'media') { if (['media', 'transitions'].includes(state.tab)) renderLibrary(); renderTimeline(); renderInspector(); player.refresh(); autosave(); return; }
  const f = FORMATS.find(x => x.w === state.p.w && x.h === state.p.h);
  $('format').value = f?.id || '16:9';
  if (what === 'load' || state.tab !== 'captions') renderLibrary();
  renderTimeline(); renderInspector(); layoutStage(); updateTools();
  player.refresh(); showTime(player.time);
  if (what === 'edit') desktop.setDirty(true);
  autosave();
});

player.onTime = t => { showTime(t); movePlayhead(t, player.playing); if (!player.playing) { updateHandles(); updateInspector(); } };

async function openInto(p) {
  player.pause();
  p.tracks.forEach(t => { t.mute ??= false; t.hide ??= false; });
  T.layout(p);
  load(p);
  player.seek(0);
  fit();
  await loadBuiltins(p);
  mediaChanged();
  for (const m of p.media) await loadMedia(m);
  const missing = p.media.filter(m => m.missing);
  if (missing.length) toast(`${missing.length} file${missing.length > 1 ? 's were' : ' was'} not found. Click them in Media to locate them.`);
}

const discard = () => !state.p.clips.length || desktop.confirm('Start with another project?', 'Changes that you have not saved will be lost.', 'Continue');
async function guarded(fn) { try { return await fn(); } catch (e) { toast(e.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')); return null; } }
const file = {
  async new() { if (await discard()) { await desktop.newProject(); await openInto(T.newProject()); } },
  async open() { if (await discard()) { const p = await guarded(desktop.openProject); if (p) await openInto(p); } },
  async save(as) { const name = await guarded(() => desktop.saveProject(state.p, as === true)); if (name) toast(`Saved ${name}.`); }
};

/** The first start opens a short sample, so every part of the editor has something to show. */
function sample() {
  const p = T.newProject();
  const scenes = [['scene:harbor', 4, 'dissolve'], ['scene:ridges', 3.5, 'diagonal'], ['scene:city', 4, null]];
  for (const [mediaId, dur, tr] of scenes) T.insertMain(p, T.newClip({ mediaId, dur, transition: tr && { id: tr, dur: 0.8 } }), 1e6);
  const text = (id, value, start, dur, more) => T.placeClip(p, T.newClip({ type: 'text', dur, text: { ...byId(TEXT_STYLES, id).text, value }, ...more }), 'overlay', start);
  text('headline', 'SAMPLE PROJECT', 0.4, 2.8, { y: -0.18, animIn: { id: 'up', dur: 0.6 }, animOut: { id: 'fade', dur: 0.4 } });
  text('caption', 'Click a clip to change it', 3.6, 2.8, { y: 0.34, animIn: { id: 'words', dur: 1 } });
  text('label', 'Import your own files to begin', 7, 2.8, { y: 0.3, animIn: { id: 'pop', dur: 0.4 } });
  T.placeClip(p, T.newClip({ mediaId: 'sound:lantern', dur: T.duration(p), fadeIn: 0.5, fadeOut: 1.5, volume: 0.8 }), 'audio', 0);
  return p;
}

function exportDialog() {
  if (!state.p.clips.length) { toast('Add a clip to the timeline first.'); return; }
  player.pause();
  const d = $('export-dialog'), total = T.duration(state.p);
  const pick = (id, label, options, value) => h('div.row', null, h('label', { for: id }, label), h('select', { id, onchange: estimate }, options.map(([v, n]) => h('option', { value: v, selected: v === value }, n))));
  const info = h('p.note', { id: 'export-info' }), body = h('div.stack', null,
    pick('ex-size', 'Resolution', [[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']], 1080),
    pick('ex-fps', 'Frame rate', [24, 25, 30, 50, 60].map(f => [f, `${f} fps`]), state.p.fps),
    pick('ex-level', 'Quality', [[1, 'Small file'], [2, 'Balanced'], [3, 'High']], 2), info);
  const options = () => ({ shortSide: +$('ex-size').value, fps: +$('ex-fps').value, level: +$('ex-level').value });
  function estimate() { const o = options(), s = outputSize(state.p, o.shortSide); info.textContent = `${s.w} × ${s.h}, about ${Math.max(1, Math.round((bitrateFor(s.w, s.h, o.fps, o.level) + 192000) * total / 8e6))} MB`; }
  const close = h('button', { onclick: () => d.close() }, 'Cancel'), go = h('button.primary', { id: 'ex-go', onclick: run }, 'Export');
  const foot = h('div.foot', null, close, go);
  d.replaceChildren(h('h1', null, 'Export video'), body, foot);
  d.oncancel = null;
  d.showModal();
  estimate();

  async function run() {
    const o = options(), stop = new AbortController(), bar = h('progress', { max: 1, value: 0, 'aria-label': 'Export progress' }), left = h('p.note', null, 'Preparing');
    let id = null, name = '', began = 0;
    go.disabled = true;
    try {
      const result = await exportVideo(structuredClone(state.p), o, {
        signal: stop.signal,
        async open(ext) {
          const f = await desktop.exportOpen(ext);
          if (!f) return null;
          ({ id, name } = f);
          began = performance.now();
          body.replaceChildren(h('b', null, name), bar, left);
          foot.replaceChildren(h('button.soft', { onclick: () => stop.abort() }, 'Cancel export'));
          d.oncancel = e => e.preventDefault();
          return { write: (data, position) => desktop.exportWrite(id, data, position) };
        },
        progress(k) {
          bar.value = k;
          const s = (performance.now() - began) / 1000 * (1 - k) / k;
          left.textContent = `${Math.round(k * 100)}%${k > 0.03 && k < 1 ? `, about ${s > 90 ? `${Math.round(s / 60)} min` : `${Math.ceil(s)} s`} left` : ''}`;
        }
      });
      if (!result) { go.disabled = false; return; }
      await desktop.exportClose(id, true);
      const codec = { avc: 'H.264', hevc: 'H.265', vp9: 'VP9', av1: 'AV1', vp8: 'VP8' }[result.video];
      body.replaceChildren(h('b', null, name), h('p.note', null, `${result.w} × ${result.h}, ${result.fps} fps, ${codec}${result.audio ? ` with ${result.audio.toUpperCase()} sound` : ', no sound'}`));
      foot.replaceChildren(h('button.soft', { onclick: () => desktop.revealExport() }, 'Show in folder'), h('button.primary', { id: 'ex-done', onclick: () => d.close() }, 'Done'));
    } catch (e) {
      if (id) await desktop.exportClose(id, false).catch(() => {});
      body.replaceChildren(h('p', { id: 'ex-error' }, e.name === 'AbortError' ? 'Export cancelled. Nothing was saved.' : e.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')));
      foot.replaceChildren(h('button.primary', { onclick: () => d.close() }, 'Close'));
    } finally {
      d.oncancel = null;
      player.requestDraw(true);
    }
  }
}

const KEYS = [['Space', 'Play or pause'], ['S', 'Split at the playhead'], ['Del', 'Delete'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+C / Ctrl+V', 'Copy / paste at the playhead'], ['Ctrl+D', 'Duplicate'],
  ['Left / Right', 'One frame; with Shift, one second'], ['Home / End', 'Start / end'], ['K', 'Add or remove a keyframe'], ['M', 'Add or remove a marker'], ['N', 'Snapping on or off'], ['+ / -', 'Zoom the timeline'], ['Shift+Z', 'Fit the timeline'], ['Ctrl+S / Ctrl+O', 'Save / open'], ['Ctrl+E', 'Export']];
function help() {
  const d = $('help-dialog');
  d.replaceChildren(h('h1', null, 'Keyboard shortcuts'), h('div.keys', null, KEYS.flatMap(([k, what]) => [h('kbd', null, k), h('span', null, what)])), h('div.foot', null, h('button.primary', { onclick: () => d.close() }, 'Close')));
  d.showModal();
}

addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  const typing = e.target.closest?.('textarea,select,input:not([type=range],[type=checkbox],[type=color])'), ctrl = e.ctrlKey || e.metaKey, k = e.code;
  if (ctrl && k === 'KeyS') { e.preventDefault(); e.target.blur?.(); return void file.save(e.shiftKey); }
  if (typing) { if (k === 'Escape') e.target.blur(); return; }
  const step = e.shiftKey ? 1 : 1 / state.p.fps;
  const action = ctrl
    ? { KeyZ: e.shiftKey ? redo : undo, KeyY: redo, KeyC: A.copy, KeyV: () => A.paste(), KeyD: A.duplicate, KeyE: exportDialog, KeyO: file.open, KeyN: file.new, KeyA: () => select(state.p.clips.map(c => c.id)) }[k]
    : { Space: () => player.toggle(), KeyS: A.split, Delete: A.remove, Backspace: A.remove, KeyK: A.toggleKeyframe, KeyM: A.toggleMarker, KeyN: () => $('snap').click(), KeyZ: e.shiftKey && fit,
      ArrowLeft: () => player.seek(player.time - step), ArrowRight: () => player.seek(player.time + step), Home: () => player.seek(0), End: () => player.seek(T.duration(state.p)),
      Equal: () => setZoom(view.zoom * 1.3), NumpadAdd: () => setZoom(view.zoom * 1.3), Minus: () => setZoom(view.zoom / 1.3), NumpadSubtract: () => setZoom(view.zoom / 1.3), Escape: () => select([]) }[k];
  if (!action || (e.target.type === 'range' && k.startsWith('Arrow'))) return;
  e.preventDefault();
  action();
});

let depth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0; $('drop').hidden = true;
  const onTimeline = e.target.closest('#timeline'), files = await desktop.registerPaths([...e.dataTransfer.files].map(f => desktop.pathForFile(f)));
  if (!files.length) { toast('Only video, image and audio files can be imported.'); return; }
  const added = await A.importFiles(files);
  if (onTimeline) for (const m of added) await A.addMedia(m.id, { time: 1e6, track: m.kind === 'audio' ? null : 'main' });
});

$('file-menu').append(
  h('button', { onclick: file.new, title: 'New project (Ctrl+N)' }, icon('file'), 'New'), h('button', { onclick: file.open, title: 'Open project (Ctrl+O)' }, icon('open'), 'Open'),
  h('button', { onclick: file.save, title: 'Save project (Ctrl+S)' }, icon('save'), 'Save'));
$('history-menu').append(iconButton('undo', 'Undo (Ctrl+Z)', undo, { id: 'undo' }), iconButton('redo', 'Redo (Ctrl+Y)', redo, { id: 'redo' }), iconButton('help', 'Keyboard shortcuts', help));
$('format').append(...FORMATS.map(f => h('option', { value: f.id }, `${f.id} ${f.name}`)));
$('format').onchange = e => { const f = byId(FORMATS, e.target.value); edit(p => { p.w = f.w; p.h = f.h; }); e.target.blur(); };
$('export').onclick = exportDialog;

buildTabs();
buildStage();
buildTools();
const restored = await desktop.restore().catch(() => null);
await openInto(restored || sample());
Promise.all(FONTS.map(([f, w]) => document.fonts.load(`${w} 40px "${f}"`, 'Aя'))).then(() => { player.requestDraw(); renderLibrary(); });
document.documentElement.dataset.ready = 'true';

// For the app test, which drives the editor without a pointer.
window.escut = { state, player, actions: A, timeline: T, edit, begin, commit, undo, redo, select };
