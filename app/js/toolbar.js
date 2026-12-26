// The toolbar above the timeline: which buttons it shows, and the person's own programmed actions.
import { $, h, icon, iconButton, toast } from './dom.js';
import { checked, COMMANDS, defaults, runMacro, STEPS } from './commands.js';
import { uid } from './timeline.js';
import { state } from './store.js';

const STORE = 'escut.toolbar';
const START = ['split', 'delete', 'duplicate', 'freeze', 'detach', 'keyframe', 'marker', 'text', 'voice', 'captions', 'export1080'];
export const bar = read();

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (Array.isArray(s?.items) && Array.isArray(s.macros)) {
      const macros = s.macros.filter(m => m && m.id && Array.isArray(m.steps));
      return { items: s.items.filter(id => COMMANDS.some(c => c.id === id) || macros.some(m => m.id === id)), macros, names: Boolean(s.names) };
    }
  } catch { /* fall back to the standard toolbar */ }
  return { items: [...START], macros: [], names: false };
}
function save() { localStorage.setItem(STORE, JSON.stringify(bar)); renderToolbar(); }

const find = id => COMMANDS.find(c => c.id === id) || bar.macros.find(m => m.id === id);
export async function run(id) {
  const item = find(id);
  if (!item) return;
  try { await (item.steps ? runMacro(item) : item.run()); } catch (e) { toast(`${item.name} did not finish: ${e.message}`); }
}

export function renderToolbar() {
  $('custom-tools').replaceChildren(...bar.items.map(id => {
    const item = find(id), text = bar.names || item.steps ? item.name : item.label, title = item.key ? `${item.name} (${item.key})` : item.name;
    return h('button', { id: `tool-${id}`, title, 'aria-label': item.name, onclick: e => { e.currentTarget.blur(); run(id); } }, icon(item.steps ? 'bolt' : item.icon), text && h('span', null, text));
  }), iconButton('settings', 'Customize this toolbar', customize, { id: 'customize' }));
  updateToolbar();
}
export function updateToolbar() { for (const id of ['delete', 'duplicate']) { const b = $(`tool-${id}`); if (b) b.disabled = !state.sel.length; } }

/** Keys the editor already uses, plus plain typing keys, cannot be taken. */
const TAKEN = ['Ctrl+Z', 'Ctrl+Y', 'Ctrl+C', 'Ctrl+V', 'Ctrl+D', 'Ctrl+E', 'Ctrl+O', 'Ctrl+N', 'Ctrl+S', 'Ctrl+A', 'Ctrl+Shift+E', 'Ctrl+Shift+S', 'Ctrl+Shift+Z', 'Ctrl+R', 'Ctrl+W', 'Ctrl+Q', 'Alt+F4', 'F11', 'F12'];
export function keyName(e) {
  const k = e.code.replace(/^(Key|Digit)/, '');
  if (!/^([A-Z0-9]|F\d{1,2})$/.test(k)) return null;
  const name = [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+');
  return e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|\d)$/.test(k) ? name : null;
}
/** @returns true when the key belongs to a custom action */
export function handleKey(e) {
  const name = keyName(e), macro = name && bar.macros.find(m => m.key === name);
  if (!macro) return false;
  e.preventDefault();
  run(macro.id);
  return true;
}

export function customize() {
  const d = $('toolbar-dialog');
  if (!d.open) d.showModal();
  const move = (i, by) => { const [x] = bar.items.splice(i, 1); bar.items.splice(i + by, 0, x); save(); customize(); $(`row-${x}`)?.querySelector(by < 0 ? '.up' : '.down')?.focus(); };
  const row = (id, i) => {
    const el = h('li', { id: `row-${id}`, draggable: true }, icon(find(id).steps ? 'bolt' : find(id).icon), h('span.grow', null, find(id).name),
      h('button.up', { title: 'Move left', 'aria-label': `Move ${find(id).name} left`, disabled: !i, onclick: () => move(i, -1) }, '↑'),
      h('button.down', { title: 'Move right', 'aria-label': `Move ${find(id).name} right`, disabled: i === bar.items.length - 1, onclick: () => move(i, 1) }, '↓'),
      h('button', { title: 'Take off the toolbar', 'aria-label': `Take ${find(id).name} off the toolbar`, onclick: () => { bar.items.splice(i, 1); save(); customize(); } }, '×'));
    el.addEventListener('dragstart', e => e.dataTransfer.setData('text/escut-tool', id));
    el.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/escut-tool')) { e.preventDefault(); el.classList.add('over'); } });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', e => {
      const from = bar.items.indexOf(e.dataTransfer.getData('text/escut-tool'));
      if (from < 0) return;
      e.preventDefault();
      move(from, i - from);
    });
    return el;
  };
  const spare = COMMANDS.filter(c => !bar.items.includes(c.id));
  d.replaceChildren(h('h1', null, 'Customize toolbar'),
    h('div.two', null,
      h('div', null, h('h2', null, 'On the toolbar'), h('ul.tools', { id: 'on-bar' }, bar.items.map(row)),
        h('label.check', null, h('input', { type: 'checkbox', id: 'tool-names', checked: bar.names, onchange: e => { bar.names = e.target.checked; save(); } }), 'Show names next to icons')),
      h('div', null,
        h('h2', null, 'My actions'),
        h('p.note', null, 'Program your own button: a list of steps that runs with one click or key.'),
        h('ul.tools', { id: 'my-actions' }, bar.macros.map(m => h('li', null, icon('bolt'), h('span.grow', null, m.name, m.key && h('small', null, ` ${m.key}`)),
          !bar.items.includes(m.id) && h('button', { onclick: () => { bar.items.push(m.id); save(); customize(); } }, 'Add'), h('button', { onclick: () => editMacro(m) }, 'Edit')))),
        h('button.primary', { id: 'new-action', onclick: () => editMacro(null) }, icon('plus'), 'New action'),
        h('h2', null, 'More buttons'),
        h('ul.tools', { id: 'spare' }, spare.map(c => h('li', null, icon(c.icon), h('span.grow', null, c.name), h('button', { 'aria-label': `Add ${c.name}`, onclick: () => { bar.items.push(c.id); save(); customize(); } }, 'Add')))))),
    h('div.foot', null, h('button', { onclick: () => { bar.items = [...START, ...bar.macros.map(m => m.id)]; bar.names = false; save(); customize(); } }, 'Restore standard'), h('button.primary', { id: 'toolbar-done', onclick: () => d.close() }, 'Done')));
}

function field(f, values) {
  const label = h('span', null, f.label), set = e => { values[f.key] = f.type === 'number' ? +e.target.value : e.target.value; };
  const input = f.type === 'option' ? h('select', { onchange: set }, f.options.map(([v, n]) => h('option', { value: v, selected: v === values[f.key] }, n)))
    : h('input', { type: f.type, value: values[f.key], min: f.min, max: f.max, step: f.step, oninput: set });
  input.dataset.field = f.key;
  return h('label', null, label, input);
}

function editMacro(original) {
  const d = $('toolbar-dialog'), m = original ? structuredClone(original) : { id: 'my-' + uid(), name: '', key: '', steps: [] };
  const name = h('input', { id: 'action-name', type: 'text', maxLength: 30, value: m.name, placeholder: 'For example, Quick intro', oninput: e => { m.name = e.target.value; } });
  const key = h('input', { id: 'action-key', type: 'text', readOnly: true, value: m.key, placeholder: 'Click, then press a key', onkeydown: e => {
    if (e.key === 'Tab') return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); key.blur(); return; }
    e.preventDefault();
    if (e.key === 'Backspace' || e.key === 'Delete') { m.key = key.value = ''; return; }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const pressed = keyName(e), used = bar.macros.find(x => x.id !== m.id && x.key === pressed);
    problem.textContent = !pressed ? 'Use F1 to F10, a digit, or a letter with Ctrl or Alt.' : TAKEN.includes(pressed) ? `${pressed} is already used by the editor.` : used ? `${pressed} already runs ${used.name}.` : '';
    if (!problem.textContent) m.key = key.value = pressed;
  } });
  const problem = h('p.bad', { id: 'action-problem', role: 'alert' }), list = h('ol.steps', { id: 'steps' });
  const show = () => list.replaceChildren(...m.steps.map((s, i) => {
    const step = STEPS.find(x => x.id === s.id);
    const swap = by => { [m.steps[i], m.steps[i + by]] = [m.steps[i + by], m.steps[i]]; show(); };
    return h('li', null, h('b', null, step.name), step.fields.map(f => field(f, s.values)), h('span.grow'),
      h('button', { disabled: !i, 'aria-label': 'Move step up', onclick: () => swap(-1) }, '↑'), h('button', { disabled: i === m.steps.length - 1, 'aria-label': 'Move step down', onclick: () => swap(1) }, '↓'),
      h('button', { 'aria-label': 'Remove step', onclick: () => { m.steps.splice(i, 1); show(); } }, '×'));
  }));
  m.steps = m.steps.filter(s => STEPS.some(x => x.id === s.id)).map(s => ({ id: s.id, values: checked(STEPS.find(x => x.id === s.id), s.values) }));
  show();
  const add = h('select', { id: 'add-step', onchange: () => { const step = STEPS.find(x => x.id === add.value); if (step) m.steps.push({ id: step.id, values: defaults(step) }); add.value = ''; show(); list.lastElementChild?.scrollIntoView({ block: 'nearest' }); } },
    h('option', { value: '' }, 'Add a step'), STEPS.map(s => h('option', { value: s.id }, s.name)));
  const ready = () => {
    problem.textContent = !m.name.trim() ? 'Give the action a name.' : !m.steps.length ? 'Add at least one step.' : '';
    if (problem.textContent) return false;
    m.name = m.name.trim();
    for (const s of m.steps) s.values = checked(STEPS.find(x => x.id === s.id), s.values);
    return true;
  };
  d.replaceChildren(h('h1', null, original ? 'Edit action' : 'New action'),
    h('div.stack', null, h('div.row', null, h('label', { for: 'action-name' }, 'Name'), name), h('div.row', null, h('label', { for: 'action-key' }, 'Key (optional)'), key)),
    h('h2', null, 'Steps'), h('p.note', null, 'Steps run from top to bottom. Most of them change the selected clips, so “Select” is a good first step.'), list, add, problem,
    h('div.foot', null,
      original && h('button', { id: 'action-delete', onclick: () => { bar.macros = bar.macros.filter(x => x.id !== m.id); bar.items = bar.items.filter(x => x !== m.id); save(); customize(); } }, 'Delete'), h('span.grow'),
      h('button', { onclick: customize }, 'Cancel'),
      h('button.primary', { id: 'action-save', onclick: () => {
        if (!ready()) return;
        const i = bar.macros.findIndex(x => x.id === m.id);
        if (i < 0) { bar.macros.push(m); bar.items.push(m.id); } else bar.macros[i] = m;
        save(); customize();
      } }, 'Save')));
  name.focus();
}
