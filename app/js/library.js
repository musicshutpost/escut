import * as A from './actions.js';
import { hooks } from './commands.js';
import { $, h, icon, toast } from './dom.js';
import { parseSubtitles, timeCaptions, duration, layout, newClip } from './timeline.js';
import { assets, sceneFrame } from './media.js';
import { SCENES } from './scenes.js';
import { renderSound, SOUNDS } from './sounds.js';
import { byId, EFFECTS, SHAPES, TEXT_STYLES, TRANSITIONS } from './presets.js';
import { drawFrame, fontOf } from './render.js';
import { edit, showTab, state } from './store.js';
import { applyFx } from './fx.js';

const TABS = [['media', 'Media'], ['audio', 'Audio'], ['text', 'Text'], ['captions', 'Captions'], ['shapes', 'Shapes'], ['effects', 'Effects'], ['transitions', 'Transitions']];
let draft = '', captionStyle = 'caption', hearing = null;

export function buildTabs() {
  $('tabs').append(...TABS.map(([id, name]) => h('button', { id: `tab-${id}`, role: 'tab', onclick: () => showTab(id) }, icon(id), name)));
}

const clock = s => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;

/** A small picture drawn by the real renderer, so cards show what the item does. */
function sample(w, h2, draw) {
  const c = h('canvas', { width: w, height: h2 });
  draw(c.getContext('2d'), w, h2);
  return c;
}
const mini = (clips, w = 1920, hh = 1080) => ({ w, h: hh, media: [], markers: [], clips, background: { mode: 'color', color: '#0e0f10' }, tracks: [{ id: 'o', kind: 'overlay' }, { id: 'main', kind: 'main' }] });
const sceneSource = (c, t, W, H) => sceneFrame(c.mediaId, t, W, H, 'card' + c.mediaId);

function draggable(card, id) {
  card.draggable = true;
  card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/escut', id); e.dataTransfer.effectAllowed = 'copy'; });
  return card;
}

function mediaCard(m) {
  const a = assets(m.id);
  const card = h('div.card', { role: 'button', tabIndex: 0, title: `${m.name}\nClick to add at the playhead, or drag to the timeline`, onclick: () => a.error ? A.relink(m) : A.addMedia(m.id), onkeydown: e => { if (e.key === 'Enter') e.currentTarget.click(); } },
    sample(192, 120, (g, W, H) => {
      const img = a.thumbs?.[Math.floor(a.thumbs.length / 3)];
      if (img) { const k = Math.max(W / img.width, H / img.height); g.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k); }
      if (m.kind === 'audio' && a.peaks) { g.fillStyle = '#8fa1ee'; for (let x = 0; x < W; x += 3) { const v = a.peaks[Math.floor(x / W * a.peaks.length)] * H * 0.8; g.fillRect(x, (H - v) / 2, 2, Math.max(1, v)); } }
    }),
    h('span', null, a.ready || a.error ? m.name : `Reading ${m.name}`), m.dur && h('small', null, clock(m.dur)),
    a.error && h('div.bad', null, m.missing ? 'File not found. Click to locate it.' : a.error),
    h('button.del', { title: 'Remove from project', 'aria-label': `Remove ${m.name}`, onclick: async e => {
      e.stopPropagation();
      const used = state.p.clips.filter(c => c.mediaId === m.id).length;
      if (!used || await window.desktop.confirm(`Remove ${m.name}?`, `${used} clip${used > 1 ? 's' : ''} on the timeline will be removed too. The file itself stays on your disk.`, 'Remove')) A.removeMedia(m.id);
    } }, icon('trash')));
  return a.error ? card : draggable(card, m.id);
}

async function hear(id, button) {
  const ctx = A.player.audio;
  await ctx.resume();
  const was = hearing;
  if (was) { was.node.stop(); was.button.replaceChildren(icon('play')); hearing = null; if (was.id === id) return; }
  const node = ctx.createBufferSource();
  node.buffer = await renderSound(id);
  node.connect(A.player.master);
  node.onended = () => { if (hearing?.node === node) { button.replaceChildren(icon('play')); hearing = null; } };
  node.start();
  hearing = { node, button, id };
  button.replaceChildren(icon('pause'));
}

const soundRow = s => draggable(h('div.sound', { role: 'button', tabIndex: 0, title: 'Click to add at the playhead', onclick: () => A.addMedia(s.id), onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) A.addMedia(s.id); } },
  h('button.hear', { 'aria-label': `Listen to ${s.name}`, onclick: e => { e.stopPropagation(); hear(s.id, e.currentTarget); } }, icon('play')),
  h('span', null, s.name, h('small', null, s.mood ? `${s.mood}, ${clock(s.dur)}` : `${s.dur.toFixed(1)} s`)), icon('plus')), s.id);

const panels = {
  media: () => [
    h('button.primary', { id: 'import', style: { width: '100%', marginBottom: '12px' }, onclick: A.pickFiles }, icon('plus'), 'Import files'),
    state.p.media.length ? h('div.cards', null, state.p.media.map(mediaCard)) : h('div.empty', null, 'Your videos, pictures and sounds appear here. They stay where they are on your disk.'),
    h('h2', null, 'Backgrounds'),
    h('div.cards', null, SCENES.map(s => draggable(h('button.card', { title: 'Click to add at the playhead', onclick: () => A.addMedia(s.id) }, sample(192, 120, (g, W, H) => s.draw(g, W, H, 1.4)), h('span', null, s.name)), s.id)))
  ],
  audio: () => [
    h('button.soft', { id: 'record-voice', style: { width: '100%', marginBottom: '8px' }, onclick: () => hooks.recorder() }, icon('mic'), 'Record voice'),
    h('button.primary', { style: { width: '100%', marginBottom: '12px' }, onclick: A.pickFiles }, icon('plus'), 'Import audio'),
    h('h2', null, 'Music'), ...SOUNDS.filter(s => s.kind === 'Music').map(soundRow),
    h('h2', null, 'Sound effects'), ...SOUNDS.filter(s => s.kind === 'Effect').map(soundRow),
    h('p.note', null, 'These sounds are made by ESCUT itself, so you can publish them freely.')
  ],
  text: () => [h('h2', null, 'Titles'), h('div.cards', null, TEXT_STYLES.map(s => h('button.card', { onclick: () => A.addText(s) }, styleSample(s), h('span', null, s.name))))],
  captions: () => {
    const area = h('textarea', { id: 'script', rows: 8, placeholder: 'Paste what is said in the video', value: draft, 'aria-label': 'Script', oninput: e => { draft = e.target.value; } });
    const style = h('select', { id: 'caption-style', 'aria-label': 'Caption style', onchange: e => { captionStyle = e.target.value; } }, TEXT_STYLES.map(s => h('option', { value: s.id, selected: s.id === captionStyle }, s.name)));
    const chosen = () => byId(TEXT_STYLES, captionStyle);
    return [
      h('h2', null, 'Automatic captions'),
      h('button.primary', { id: 'auto-captions', onclick: () => hooks.captionsDialog() }, icon('captions'), 'Recognize speech'),
      h('p.note', null, 'Turns the voice in your clips into captions, on this computer.'),
      h('h2', null, 'Captions from a script'),
      h('div.stack', null, area, h('label.row.wide', null, h('span.dim', null, 'Style'), style),
        h('button.primary', { onclick: () => {
          const from = A.player.time, to = duration(state.p) > from + 1 ? duration(state.p) : from + Math.max(3, draft.length / 14);
          if (!draft.trim()) { toast('Paste a script first.'); return; }
          A.addCaptions(timeCaptions(draft, from, to), chosen());
        } }, 'Split into captions')),
      h('p.note', null, 'Lines are spread from the playhead to the end of the video, longer lines for longer. Drag their edges to match the voice.'),
      h('h2', null, 'Subtitle file'),
      h('button.soft', { onclick: async () => { const text = await window.desktop.readSubtitles(); if (text != null) A.addCaptions(parseSubtitles(text), chosen()); } }, icon('file'), 'Import SRT or VTT')
    ];
  },
  shapes: () => [h('h2', null, 'Shapes and marks'), h('div.cards.three', null, SHAPES.map(s => h('button.card.square', { onclick: () => A.addShape(s) },
    sample(96, 96, (g, W, H) => drawFrame(g, { ...mini([newClip({ type: 'shape', track: 'o', dur: 1, scale: 2.7, shape: { id: s.id, color: s.id === 'bar' ? '#6a6c72' : s.color } })], 1080, 1080), background: { mode: 'color', color: '#1b1c1e' } }, 0, W, H, () => null)), h('span', null, s.name))))],
  effects: () => [h('h2', null, 'Effects'), h('p.note', null, 'An effect changes everything below it for as long as its bar lasts.'), h('div.cards', null, EFFECTS.map(s => h('button.card', { onclick: () => A.addEffect(s) },
    sample(192, 120, (g, W, H) => g.drawImage(applyFx(sceneFrame('scene:harbor', 1.4, W, H, 'fx').image, W, H, s.fx, null, 0.58), 0, 0)), h('span', null, s.name))))],
  transitions: () => {
    const c = A.nearestCut();
    return [h('h2', null, 'Transitions'),
      h('p.note', null, c ? 'Applies to the selected cut, or the one nearest the playhead.' : 'Put two clips on the main track to use transitions.'),
      h('div.cards', null, TRANSITIONS.map(s => h('button.card', { class: c?.transition?.id === s.id ? 'on' : '', disabled: !c, onclick: () => { const cut = A.nearestCut(); if (cut) A.setTransition(cut, s.id); } },
        sample(192, 120, (g, W, H) => drawFrame(g, mini([newClip({ track: 'main', mediaId: 'scene:harbor', dur: 2, transition: { id: s.id, dur: 1 } }), newClip({ track: 'main', mediaId: 'scene:ridges', start: 1, dur: 2 })]), 1.42, W, H, sceneSource)), h('span', null, s.name)))),
      c && state.p.clips.filter(x => x.track === 'main').length > 2 && h('button.soft', { style: { marginTop: '12px' }, disabled: !c.transition, onclick: () => edit(p => { for (const x of p.clips) if (x.track === 'main') x.transition = { ...c.transition }; layout(p); }) }, 'Use on every cut')];
  }
};

export function styleSample(s, k = 1) {
  const draw = (g, W, H) => drawFrame(g, { ...mini([newClip({ type: 'text', track: 'o', dur: 1, scale: 1.7, text: s.text })]), background: { mode: 'color', color: '#33363b' } }, 0.5, W, H, () => null);
  const c = sample(192 * k, 120 * k, draw);
  document.fonts.load(fontOf(s.text), s.text.value).then(() => draw(c.getContext('2d'), c.width, c.height));
  return c;
}

export function renderLibrary() {
  for (const [id] of TABS) { const b = $(`tab-${id}`); b.classList.toggle('on', id === state.tab); b.setAttribute('aria-selected', id === state.tab); }
  const el = $('library'), same = el.dataset.tab === state.tab, top = el.scrollTop;
  el.replaceChildren(...panels[state.tab]().filter(Boolean));
  el.dataset.tab = state.tab;
  el.scrollTop = same ? top : 0;
}
