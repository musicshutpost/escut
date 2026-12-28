import * as T from './timeline.js';
import * as A from './actions.js';
import { $, h, icon, iconButton, toast } from './dom.js';
import { assets, loadBuiltins, loadMedia } from './media.js';
import { bitrateFor, exportVideo, outputSize } from './exporter.js';
import { whenUnavailable } from './fx.js';
import { Player } from './player.js';
import { byId, FONTS, FORMATS, TEXT_STYLES } from './presets.js';
import { begin, commit, edit, load, mediaChanged, redo, select, state, subscribe, undo } from './store.js';
import { hooks } from './commands.js';
import { handleKey, renderToolbar, run, updateToolbar } from './toolbar.js';
import { LANGUAGES, MODELS, recognise, voiceClips } from './speech.js';
import { isRecording, openRecorder, stop as stopRecording } from './recorder.js';
import { buildTabs, renderLibrary, styleSample } from './library.js';
import { renderInspector, updateInspector } from './inspector.js';
import { buildStage, layoutStage, showTime, updateHandles } from './stage.js';
import { buildTools, fit, movePlayhead, render as renderTimeline, setZoom, timeAt, updateTools, view } from './timeline-view.js';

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
  if (what === 'select') { renderTimeline(); renderInspector(); updateHandles(); updateTools(); updateToolbar(); if (state.tab === 'transitions') renderLibrary(); return; }
  if (what === 'tab') { renderLibrary(); return; }
  if (what === 'media') { if (['media', 'transitions'].includes(state.tab)) renderLibrary(); renderTimeline(); renderInspector(); player.refresh(); autosave(); return; }
  const f = FORMATS.find(x => x.w === state.p.w && x.h === state.p.h);
  $('format').value = f?.id || '16:9';
  if (what === 'load' || state.tab !== 'captions') renderLibrary();
  renderTimeline(); renderInspector(); layoutStage(); updateTools(); updateToolbar();
  player.refresh(); showTime(player.time);
  if (what === 'edit') desktop.setDirty(true);
  autosave();
});

player.onTime = t => { showTime(t); movePlayhead(t, player.playing); if (!player.playing) { updateHandles(); updateInspector(); } };

async function openInto(p) {
  player.pause();
  p.tracks.forEach(t => { t.mute ??= false; t.hide ??= false; });
  T.rescueStrayClips(p);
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
async function guarded(fn) { try { return await fn(); } catch (e) { toast(plain(e)); return null; } }
const file = {
  async new() { if (await discard()) { await desktop.newProject(); await openInto(T.newProject()); } },
  async open() { if (await discard()) { const p = await guarded(desktop.openProject); if (p) await openInto(p); } },
  async save(as) { const name = await guarded(() => desktop.saveProject(state.p, as === true)); if (name) toast(`Saved ${name}.`); }
};

/** Version 0.1.0 opened a built-in sample and autosaved it. Left as it was, it is not worth bringing back. */
const isOldSample = p => !p.media.length && p.clips.length === 7
  && ['SAMPLE PROJECT', 'Click a clip to change it', 'Import your own files to begin'].every(v => p.clips.some(c => c.text?.value === v));

const plain = e => e.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

/** With `quick`, goes straight to choosing a file: 1080p at the project's frame rate. */
function exportDialog(quick = false) {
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
  if (quick === true) run();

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
      if (!result) { go.disabled = false; if (quick === true) d.close(); return; }
      await desktop.exportClose(id, true);
      const codec = { avc: 'H.264', hevc: 'H.265', vp9: 'VP9', av1: 'AV1', vp8: 'VP8' }[result.video];
      body.replaceChildren(h('b', null, name), h('p.note', null, `${result.w} × ${result.h}, ${result.fps} fps, ${codec}${result.audio ? ` with ${result.audio.toUpperCase()} sound` : ', no sound'}`));
      foot.replaceChildren(h('button.soft', { onclick: () => desktop.revealExport() }, 'Show in folder'), h('button.primary', { id: 'ex-done', onclick: () => d.close() }, 'Done'));
    } catch (e) {
      if (id) await desktop.exportClose(id, false).catch(() => {});
      body.replaceChildren(h('p', { id: 'ex-error' }, e.name === 'AbortError' ? 'Export cancelled. Nothing was saved.' : plain(e)));
      foot.replaceChildren(h('button.primary', { onclick: () => d.close() }, 'Close'));
    } finally {
      d.oncancel = null;
      player.requestDraw(true);
    }
  }
}

const remembered = (key, value) => { try { if (value != null) localStorage.setItem(key, value); return localStorage.getItem(key); } catch { return null; } };

async function captionsDialog() {
  const all = voiceClips(state.p), chosen = all.filter(c => state.sel.includes(c.id));
  // Sound is read in the background after an import.
  if (state.p.clips.some(c => c.type === 'media' && state.p.media.some(m => m.id === c.mediaId && !m.missing) && !assets(c.mediaId).ready && !assets(c.mediaId).error)) { toast('The sound is still loading. Try again in a moment.'); return; }
  if (!all.length) { toast('Add a clip with a voice to the timeline first.'); return; }
  player.pause();
  const d = $('speech-dialog'), have = await desktop.speechModels(), last = LANGUAGES.find(l => l.id === remembered('escut.speech'))?.id || '';
  const pick = (id, label, options, value, change) => h('div.row', null, h('label', { for: id }, label), h('select', { id, onchange: change }, options.map(([v, n]) => h('option', { value: v, selected: v === value }, n))));
  const note = h('p.note', { id: 'cap-note' });
  const explain = () => {
    const l = LANGUAGES.find(x => x.id === $('cap-language').value);
    $('cap-go').disabled = !l;
    if (l) note.textContent = have[l.model] ? 'Works offline. The sound never leaves this computer.' : `The first time, a ${MODELS[l.model].size} MB speech model is downloaded. After that it works offline, and the sound never leaves this computer.`;
  };
  const sampleBox = h('div', { id: 'cap-sample' }), show = () => sampleBox.replaceChildren(styleSample(byId(TEXT_STYLES, $('cap-style').value), 4));
  const body = h('div.stack', null,
    pick('cap-language', 'Spoken language', [...(last ? [] : [['', 'Choose a language']]), ...LANGUAGES.map(l => [l.id, l.id])], last, explain),
    chosen.length ? pick('cap-source', 'Listen to', [['selected', chosen.length === 1 ? 'Selected clip' : `${chosen.length} selected clips`], ['all', 'All clips with sound']], 'selected') : '',
    pick('cap-length', 'Line length', [[1, 'One word at a time'], [16, 'Short, 2 to 3 words'], [32, 'Normal'], [44, 'Long']], state.p.h > state.p.w ? 16 : 32),
    pick('cap-style', 'Style', TEXT_STYLES.map(s => [s.id, s.name]), byId(TEXT_STYLES, remembered('escut.captions'))?.id || 'wordpop', show), sampleBox, note);
  const foot = h('div.foot', null, h('button', { onclick: () => d.close() }, 'Cancel'), h('button.primary', { id: 'cap-go', onclick: start }, 'Create captions'));
  d.oncancel = null;
  d.replaceChildren(h('h1', null, 'Automatic captions'), body, foot);
  if (!d.open) d.showModal();
  explain();
  show();

  async function start() {
    const language = $('cap-language').value, maxChars = +$('cap-length').value, style = byId(TEXT_STYLES, $('cap-style').value), clips = $('cap-source')?.value === 'selected' ? chosen : all;
    remembered('escut.speech', language);
    remembered('escut.captions', style.id);
    const stop = new AbortController(), bar = h('progress', { max: 1, 'aria-label': 'Progress' }), text = h('p.note', { id: 'cap-progress' }, 'Starting');
    body.replaceChildren(text, bar);
    foot.replaceChildren(h('button.soft', { onclick: () => stop.abort() }, 'Cancel'));
    d.oncancel = e => e.preventDefault();
    try {
      const lines = await recognise(structuredClone(state.p), { model: LANGUAGES.find(l => l.id === language).model, maxChars, clips: structuredClone(clips) }, { signal: stop.signal, progress(stage, k) {
        if (stage === 'load') bar.removeAttribute('value'); else bar.value = k;
        text.textContent = stage === 'download' ? `Downloading the speech model, ${Math.round(k * 100)}%` : stage === 'load' ? 'Loading the speech model' : `Listening, ${Math.round(k * 100)}%`;
      } });
      if (!lines.length) throw new Error('No speech was found. Check the language and that the clip is not muted.');
      A.addCaptions(lines, style);
      d.close();
    } catch (e) {
      if (e.name === 'AbortError') { d.close(); return; }
      body.replaceChildren(h('p', { id: 'cap-error' }, plain(e)));
      foot.replaceChildren(h('button.primary', { onclick: () => d.close() }, 'Close'));
    } finally { d.oncancel = null; }
  }
}
Object.assign(hooks, { exportDialog: () => exportDialog(), exportQuick: () => exportDialog(true), captionsDialog, recorder: openRecorder, save: () => file.save() });

const KEYS = [['T', 'Add text'], ['R', 'Record voice'], ['Ctrl+Shift+E', 'Export in 1080p'], ['Space', 'Play or pause'], ['S', 'Split at the playhead'], ['Del', 'Delete'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['Ctrl+C / Ctrl+V', 'Copy / paste at the playhead'], ['Ctrl+D', 'Duplicate'], ['Drag on empty timeline', 'Select clips with a box; Shift adds to the selection'],
  ['Left / Right', 'One frame; with Shift, one second'], ['Home / End', 'Start / end'], ['K', 'Add or remove a keyframe'], ['M', 'Add or remove a marker'], ['N', 'Snapping on or off'], ['+ / -', 'Zoom the timeline'], ['Shift+Z', 'Fit the timeline'], ['Ctrl+S / Ctrl+O', 'Save / open'], ['Ctrl+E', 'Export']];
function help() {
  const d = $('help-dialog');
  d.replaceChildren(h('h1', null, 'Keyboard shortcuts'), h('div.keys', null, KEYS.flatMap(([k, what]) => [h('kbd', null, k), h('span', null, what)])), h('div.foot', null, h('button.primary', { onclick: () => d.close() }, 'Close')));
  d.showModal();
}

addEventListener('keydown', e => {
  if (isRecording()) { e.preventDefault(); if (['Space', 'Escape', 'Enter', 'KeyR'].includes(e.code)) stopRecording(); return; }
  if (document.querySelector('dialog[open]')) return;
  const typing = e.target.closest?.('textarea,select,input:not([type=range],[type=checkbox],[type=color])'), ctrl = e.ctrlKey || e.metaKey, k = e.code;
  if (ctrl && k === 'KeyS') { e.preventDefault(); e.target.blur?.(); return void file.save(e.shiftKey); }
  if (typing) { if (k === 'Escape') e.target.blur(); return; }
  if (handleKey(e)) return;
  const step = e.shiftKey ? 1 : 1 / state.p.fps;
  const action = ctrl
    ? { KeyZ: e.shiftKey ? redo : undo, KeyY: redo, KeyC: A.copy, KeyV: () => A.paste(), KeyD: A.duplicate, KeyE: () => exportDialog(e.shiftKey), KeyO: file.open, KeyN: file.new, KeyA: () => select(state.p.clips.map(c => c.id)) }[k]
    : { Space: () => player.toggle(), KeyS: A.split, Delete: A.remove, Backspace: A.remove, KeyK: A.toggleKeyframe, KeyM: A.toggleMarker, KeyT: () => run('text'), KeyR: () => run('voice'), KeyN: () => $('snap').click(), KeyZ: e.shiftKey && fit,
      ArrowLeft: () => player.seek(player.time - step), ArrowRight: () => player.seek(player.time + step), Home: () => player.seek(0), End: () => player.seek(T.duration(state.p)),
      Equal: () => setZoom(view.zoom * 1.3), NumpadAdd: () => setZoom(view.zoom * 1.3), Minus: () => setZoom(view.zoom / 1.3), NumpadSubtract: () => setZoom(view.zoom / 1.3), Escape: () => select([]) }[k];
  if (!action || (e.target.type === 'range' && k.startsWith('Arrow'))) return;
  e.preventDefault();
  action();
});

let depth = 0;
const hasFiles = e => !isRecording() && e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0; $('drop').hidden = true;
  // Sound starts where it was dropped, one file after another. Pictures and video go to the end of the main track.
  const onTimeline = e.target.closest('#timeline');
  let at = state.p.clips.length ? Math.max(0, timeAt(e.clientX)) : 0;
  const files = await desktop.registerPaths([...e.dataTransfer.files].map(f => desktop.pathForFile(f)));
  if (!files.length) { toast('Only video, image and audio files can be imported.'); return; }
  const added = await A.importFiles(files);
  if (onTimeline) for (const m of added) {
    if (m.kind !== 'audio') { await A.addMedia(m.id, { time: Infinity, track: 'main' }); continue; }
    await A.addMedia(m.id, { time: at });
    at += m.dur || 0;
  }
});

$('file-menu').append(
  h('button', { onclick: file.new, title: 'New project (Ctrl+N)' }, icon('file'), 'New'), h('button', { onclick: file.open, title: 'Open project (Ctrl+O)' }, icon('open'), 'Open'),
  h('button', { onclick: file.save, title: 'Save project (Ctrl+S)' }, icon('save'), 'Save'));
$('history-menu').append(iconButton('undo', 'Undo (Ctrl+Z)', undo, { id: 'undo' }), iconButton('redo', 'Redo (Ctrl+Y)', redo, { id: 'redo' }), iconButton('help', 'Keyboard shortcuts', help));
$('format').append(...FORMATS.map(f => h('option', { value: f.id }, `${f.id} ${f.name}`)));
$('format').onchange = e => { const f = byId(FORMATS, e.target.value); edit(p => { p.w = f.w; p.h = f.h; }); e.target.blur(); };
$('export').onclick = () => exportDialog();

buildTabs();
buildStage();
buildTools();
renderToolbar();
const restored = await desktop.restore().catch(() => null);
await openInto(restored && !isOldSample(restored) ? restored : T.newProject());
Promise.all(FONTS.map(([f, w]) => document.fonts.load(`${w} 40px "${f}"`, 'Aя'))).then(() => { player.requestDraw(); renderLibrary(); });
document.documentElement.dataset.ready = 'true';

// For the app test, which drives the editor without a pointer.
window.escut = { state, player, actions: A, timeline: T, edit, begin, commit, undo, redo, select };
