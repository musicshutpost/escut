import * as T from './timeline.js';
import * as A from './actions.js';
import { $, h, icon } from './dom.js';
import { assets, findMedia, sceneFrame } from './media.js';
import { ADJUST, ANIMATIONS, FONTS, LOOKS, SPOKEN, TEXT_ANIMATIONS } from './presets.js';
import { applyFx } from './fx.js';
import { bare, keyWords, wordsOf } from './words.js';
import { fontOf } from './render.js';
import { begin, commit, edit, preview, selected, state } from './store.js';
import { clipName } from './timeline-view.js';

let page = 'Frame', live = [];

/** Slider with a number box. `get` and `set` work on the clip as it is now, never on a stale copy. */
function slider(label, id, min, max, step, get, set, { unit = 1, digits = 0 } = {}) {
  const range = h('input', { type: 'range', id, min, max, step }), number = h('input', { type: 'number', id: `${id}-n`, 'aria-label': `${label} value`, step: step * unit });
  const show = () => { const v = get(); if (v == null) return; if (document.activeElement !== number) number.value = (v * unit).toFixed(digits); range.value = v; };
  const apply = v => { begin(); set(T.clamp(v, min, max)); preview(); A.player.requestDraw(true); };
  range.oninput = () => { apply(+range.value); number.value = (range.value * unit).toFixed(digits); };
  range.onchange = commit;
  number.onchange = () => { if (number.value !== '' && isFinite(number.value)) { apply(number.value / unit); commit(); } number.blur(); show(); };
  live.push(show);
  show();
  return h('div.row', null, h('label', { for: id }, label), range, number);
}

const choice = (label, id, options, value, change) => h('div.row.wide', null, h('label', { for: id }, label),
  h('select', { id, onchange: e => change(e.target.value) }, options.map(([v, name]) => h('option', { value: v, selected: v === value }, name))));

/** Colour pickers fire many times while open; treat that as one change. */
const color = (label, id, value, set) => h('div.row.wide', null, h('label', { for: id }, label), h('div.set', null,
  h('input', { type: 'color', id, value, oninput: e => { begin(); set(e.target.value); preview(); A.player.requestDraw(); }, onchange: commit })));

const now = () => selected();
const poseSlider = (label, key, min, max, step, opts) => slider(label, `pose-${key}`, min, max, step,
  () => { const c = now(); return c && T.poseAt(c, T.clamp(A.player.time - c.start, 0, c.dur))[key]; },
  v => { const c = now(); T.setPose(c, T.clamp(A.player.time - c.start, 0, c.dur), { [key]: v }); }, opts);
const prop = (label, key, min, max, step, opts) => slider(label, `clip-${key}`, min, max, step, () => now()?.[key], v => { now()[key] = v; }, opts);

function framePage(c) {
  const on = Boolean(T.keyframeAt(c, A.player.time - c.start));
  return [
    c.type === 'media' && c.track === 'main' && choice('Fit', 'fit', [['fit', 'Show whole picture'], ['fill', 'Fill the frame']], c.fit, v => edit(() => { c.fit = v; })),
    poseSlider('Size', 'scale', 0.05, 5, 0.01, { unit: 100 }), poseSlider('Across', 'x', -1, 1, 0.001, { unit: 100, digits: 1 }), poseSlider('Down', 'y', -1, 1, 0.001, { unit: 100, digits: 1 }),
    poseSlider('Rotation', 'rot', -180, 180, 1), poseSlider('Opacity', 'opacity', 0, 1, 0.01, { unit: 100 }),
    h('div.row.wide', null, h('span'), h('div.set', null,
      h('button.soft', { onclick: () => edit(() => { c.keyframes = []; Object.assign(c, { x: 0, y: 0, scale: 1, rot: 0, opacity: 1 }); }) }, 'Reset'),
      c.type === 'media' && h('button.soft', { class: c.flip ? 'on' : '', onclick: () => edit(() => { c.flip = !c.flip; }) }, 'Flip'))),
    h('h2', null, 'Keyframes'),
    h('button.soft', { id: 'keyframe', class: on ? 'on' : '', onclick: A.toggleKeyframe }, icon('diamond'), on ? 'Remove keyframe here' : 'Add keyframe here'),
    h('p.note', null, c.keyframes.length ? `${c.keyframes.length} on this clip. Move the playhead and change the frame to add another.` : 'Add one, move the playhead, then change size or position to make the clip move.')
  ];
}

function speedPage(c) {
  const speed = v => { const x = now(); T.setSpeed(state.p, x, v); };
  return [slider('Speed', 'speed', 0.1, 8, 0.05, () => now()?.speed, speed, { digits: 2 }),
    h('div.row.wide', null, h('span'), h('div.set', null, [0.25, 0.5, 1, 1.5, 2, 4].map(v => h('button.soft', { onclick: () => edit(() => speed(v)) }, `${v}×`)))),
    h('p.note', null, 'Sound changes pitch together with speed.')];
}

const soundPage = () => [prop('Volume', 'volume', 0, 2, 0.01, { unit: 100 }), prop('Fade in', 'fadeIn', 0, 5, 0.1, { digits: 1 }), prop('Fade out', 'fadeOut', 0, 5, 0.1, { digits: 1 })];

function lookThumb(c, look) {
  const canvas = h('canvas', { width: 96, height: 60 }), m = findMedia(state.p, c.mediaId), a = assets(c.mediaId);
  const img = m?.kind === 'scene' ? sceneFrame(m.id, c.in + 1, 96, 60, 'look').image : a.thumbs?.[Math.floor(a.thumbs.length / 2)];
  if (img) {
    const small = h('canvas', { width: 96, height: 60 }), k = Math.max(96 / img.width, 60 / img.height);
    small.getContext('2d').drawImage(img, (96 - img.width * k) / 2, (60 - img.height * k) / 2, img.width * k, img.height * k);
    canvas.getContext('2d').drawImage(applyFx(small, 96, 60, look.fx, null, 0), 0, 0);
  }
  return canvas;
}

function colorPage(c) {
  return [h('h2', null, 'Looks'),
    h('div.cards.three', { id: 'looks' }, LOOKS.map(l => h('button.card', { class: c.look === l.id ? 'on' : '', onclick: () => edit(() => { c.look = l.id; }) }, lookThumb(c, l), h('span', null, l.name)))),
    c.look !== 'none' && prop('Strength', 'lookAmount', 0, 1, 0.01, { unit: 100 }),
    h('h2', null, 'Adjust'),
    ...ADJUST.map(([key, label, min, max]) => slider(label, `adj-${key}`, min, max, 0.01, () => now()?.adjust?.[key] || 0, v => { now().adjust[key] = v; }, { unit: 100 })),
    h('button.soft', { onclick: () => edit(() => { c.adjust = {}; }) }, 'Reset adjustments')];
}

function keyPage(c) {
  const k = c.key || { on: false, color: '#00c853', tolerance: 0.35, softness: 0.2 };
  return [h('div.row.wide', null, h('label', { for: 'key-on' }, 'Remove color'), h('input', { type: 'checkbox', id: 'key-on', checked: k.on, onchange: e => edit(() => { c.key = { ...k, on: e.target.checked }; }) })),
    ...(k.on ? [color('Color', 'key-color', k.color, v => { now().key.color = v; }),
      slider('Range', 'key-tolerance', 0, 1, 0.01, () => now()?.key?.tolerance, v => { now().key.tolerance = v; }, { unit: 100 }),
      slider('Soft edge', 'key-softness', 0, 1, 0.01, () => now()?.key?.softness, v => { now().key.softness = v; }, { unit: 100 })] : []),
    h('p.note', null, 'For green or blue screens. Put the clip on a layer above the background, then pick the screen color.')];
}

function motionPage(c) {
  const list = c.type === 'text' ? TEXT_ANIMATIONS : ANIMATIONS;
  return [['animIn', 'Entrance'], ['animOut', 'Exit']].flatMap(([key, label]) => [
    choice(label, key, [['', 'None'], ...list.map(a => [a.id, a.name])], c[key]?.id || '', v => { edit(() => { c[key] = v ? { id: v, dur: c[key]?.dur || (v === 'type' || v === 'words' ? Math.min(1.5, c.dur * 0.6) : 0.5) } : null; }); if (v) A.player.seek(key === 'animIn' ? c.start : Math.max(c.start, T.end(c) - c[key].dur)), A.player.play(); }),
    c[key] && slider('Length', `${key}-dur`, 0.1, 5, 0.1, () => now()?.[key]?.dur, v => { now()[key].dur = v; }, { digits: 1 })]);
}

function textPage(c) {
  const t = c.text, set = (k, v) => edit(() => { c.text[k] = v; });
  const size = (label, key, min, max, step, o) => slider(label, `text-${key}`, min, max, step, () => now()?.text?.[key], v => { now().text[key] = v; }, o);
  const toggle = (key, label, value) => h('div.row.wide', null, h('label', { for: `has-${key}` }, label), h('div.set', null,
    h('input', { type: 'checkbox', id: `has-${key}`, checked: Boolean(t[key]), onchange: e => set(key, e.target.checked ? value : null) }),
    t[key] && h('input', { type: 'color', 'aria-label': `${label} color`, value: t[key], oninput: e => { begin(); now().text[key] = e.target.value; preview(); A.player.requestDraw(); }, onchange: commit })));
  return [
    h('textarea', { id: 'text-value', rows: 3, value: t.value, 'aria-label': 'Text', oninput: e => { begin(); now().text.value = e.target.value; preview(); A.player.requestDraw(); }, onchange: commit }),
    choice('Font', 'font', FONTS.map(([f]) => [f, f]), t.font, v => { const next = { ...t, font: v, weight: byName(v) }; document.fonts.load(fontOf(next), t.value).then(() => A.player.requestDraw()); edit(() => { c.text = next; }); }),
    size('Size', 'size', 16, 400, 1), color('Color', 'text-color', t.color, v => { now().text.color = v; }),
    h('div.row.wide', null, h('label', null, 'Align'), h('div.set', null, ['left', 'center', 'right'].map(a => h('button.soft', { class: t.align === a ? 'on' : '', onclick: () => set('align', a) }, a[0].toUpperCase() + a.slice(1))), h('button.soft', { class: t.upper ? 'on' : '', title: 'Capital letters', onclick: () => set('upper', !t.upper) }, 'AA'))),
    size('Spacing', 'spacing', -10, 60, 1), size('Line height', 'line', 0.7, 2.5, 0.05, { digits: 2 }),
    size('Outline', 'strokeWidth', 0, 60, 1), t.strokeWidth > 0 && color('Outline color', 'stroke-color', t.stroke, v => { now().text.stroke = v; }),
    size('Shadow', 'shadow', 0, 1, 0.01, { unit: 100 }), toggle('box', 'Box', '#16171a'), toggle('highlight', 'Spoken word', '#ffd23e'),
    t.highlight && choice('Way', 'text-spoken', SPOKEN, t.spoken || 'fill', v => set('spoken', v)),
    t.highlight && size('Word growth', 'grow', 0, 0.5, 0.01, { unit: 100 }),
    t.highlight && !c.words && h('p.note', null, 'Words are spread evenly here. Captions made from speech follow the voice.'),
    h('div.row.wide', null, h('label', { for: 'has-keyColor' }, 'Key words'), h('div.set', null,
      h('input', { type: 'checkbox', id: 'has-keyColor', checked: Boolean(t.keyColor), onchange: e => edit(() => { t.keyColor = e.target.checked ? '#5dff8f' : null; if (e.target.checked && !c.keys?.length) c.keys = keyWords(t.value); }) }),
      t.keyColor && h('input', { type: 'color', 'aria-label': 'Key words color', value: t.keyColor, oninput: e => { begin(); now().text.keyColor = e.target.value; preview(); A.player.requestDraw(); }, onchange: commit }))),
    t.keyColor && h('div.words', { id: 'key-words' }, [...new Map(wordsOf(t.value).filter(bare).map(w => [bare(w), w]))].map(([k, w]) => {
      const on = Boolean(c.keys?.includes(k));
      return h('button.soft', { class: on ? 'on' : '', 'aria-pressed': on, title: on ? 'Stop coloring this word' : 'Color this word', onclick: () => edit(() => { c.keys = on ? c.keys.filter(x => x !== k) : [...(c.keys || []), k]; }) }, w);
    })),
    c.group && h('button.soft', { style: { marginTop: '10px' }, onclick: () => edit(p => { for (const x of p.clips) if (x.group === c.group) { x.text = { ...c.text, value: x.text.value }; if (c.text.keyColor && !x.keys) x.keys = keyWords(x.text.value); Object.assign(x, { x: c.x, y: c.y, scale: c.scale }); } }) }, 'Use this style on all captions')
  ];
}
const byName = f => FONTS.find(x => x[0] === f)[1];

function transitionPage(c) {
  return [slider('Length', 'transition-dur', 0.1, 3, 0.1, () => now()?.transition?.dur, v => { now().transition.dur = v; T.layout(state.p); }, { digits: 1 }),
    h('button.soft', { onclick: () => A.setTransition(c, null) }, 'Remove transition')];
}

function projectPage() {
  const p = state.p, b = p.background;
  return [h('h2', null, 'Project'),
    choice('Frame rate', 'fps', [24, 25, 30, 50, 60].map(f => [String(f), `${f} fps`]), String(p.fps), v => edit(() => { p.fps = +v; })),
    choice('Empty area', 'bg-mode', [['color', 'Solid color'], ['blur', 'Blurred clip']], b.mode, v => edit(() => { state.p.background.mode = v; })),
    color('Color', 'bg-color', b.color, v => { state.p.background.color = v; }),
    h('p.note', null, 'Select a clip to change its size, color, sound and motion.')];
}

export function renderInspector() {
  const c = selected(), el = $('inspector'), top = el.scrollTop;
  live = [];
  if (!c) { el.replaceChildren(...(state.sel.length > 1 ? [h('h2', null, `${state.sel.length} clips selected`), h('p.note', null, 'Drag, copy, split or delete them together.')] : projectPage())); el.dataset.key = ''; return; }
  const audio = A.isAudioClip(c), m = c.type === 'media' && findMedia(state.p, c.mediaId), pages = {};
  if (c.type === 'text') pages.Text = textPage;
  if (A.isVisual(c)) pages.Frame = framePage;
  if (c.type === 'shape') pages.Shape = x => [color('Color', 'shape-color', x.shape.color, v => { now().shape.color = v; })];
  if (c.type === 'fx') pages.Effect = () => [prop('Strength', 'amount', 0, 1.5, 0.01, { unit: 100 })];
  if (m && !audio) Object.assign(pages, { Color: colorPage, Cutout: keyPage });
  if (audio || assets(c.mediaId).audio) pages.Sound = soundPage;
  if (m && (m.kind === 'video' || audio)) pages.Speed = speedPage;
  if (A.isVisual(c)) pages.Motion = motionPage;
  if (c.transition) pages.Cut = transitionPage;
  const shown = pages[page] ? page : Object.keys(pages)[0], key = `${c.id}/${shown}`;
  el.replaceChildren(h('h2', null, clipName(c)),
    Object.keys(pages).length > 1 && h('div.segments', null, Object.keys(pages).map(name => h('button', { class: name === shown ? 'on' : '', onclick: () => { page = name; renderInspector(); } }, name))) || '',
    ...pages[shown](c).filter(Boolean));
  el.scrollTop = el.dataset.key === key ? top : 0;
  el.dataset.key = key;
}

/** Open a page, such as Text, when the selected clip has it. */
export function showPage(name) { page = name; renderInspector(); }

/** Refresh numbers while something else is moving them. */
export const updateInspector = () => live.forEach(f => f());
