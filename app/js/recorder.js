// Voice recording: a small panel over the library, so the preview stays visible while you speak.
import * as A from './actions.js';
import { $, h, icon, toast } from './dom.js';
import { state } from './store.js';

const { desktop } = window;
const STORE = 'escut.recorder', COUNT = 3;
const options = { device: '', clean: true, listen: false };
try { Object.assign(options, JSON.parse(localStorage.getItem(STORE))); } catch { /* keep the standard settings */ }
const remember = () => localStorage.setItem(STORE, JSON.stringify(options));

let mic = null, take = null, opening = 0, quiet = 0;
export const isRecording = () => Boolean(take);
const isOpen = () => !$('recorder').hidden;

const REASONS = {
  NotAllowedError: 'Windows does not let ESCUT use the microphone. Allow desktop apps in Settings, Privacy & security, Microphone.',
  NotFoundError: 'No microphone was found. Connect one and it will appear here.',
  NotReadableError: 'The microphone is busy in another program, or it was disconnected.'
};

function closeMic() {
  opening++;
  if (!mic) return;
  mic.stream.getTracks().forEach(t => { t.onended = null; t.stop(); });
  mic.source.disconnect(); mic.node.disconnect(); mic.node.port.onmessage = null;
  mic = null;
}

async function openMic() {
  closeMic();
  const turn = opening, ctx = A.player.audio;
  message('Starting the microphone');
  let stream;
  try {
    const wanted = { channelCount: 1, noiseSuppression: options.clean, autoGainControl: options.clean, echoCancellation: options.listen };
    const get = id => navigator.mediaDevices.getUserMedia({ audio: id ? { ...wanted, deviceId: { exact: id } } : wanted });
    // The remembered microphone may be unplugged today.
    stream = await get(options.device).catch(e => { if (options.device && ['OverconstrainedError', 'NotFoundError'].includes(e.name)) return get(''); throw e; });
    await ctx.resume();
    await (ctx.escutRecorder ||= ctx.audioWorklet.addModule('/js/recorder-worklet.js'));
  } catch (e) {
    stream?.getTracks().forEach(t => t.stop());
    if (turn === opening) { message(REASONS[e.name] || `The microphone did not start: ${e.message}`, true); listDevices(); }
    return;
  }
  // Closed, or another microphone chosen, in the meantime.
  if (turn !== opening) { stream.getTracks().forEach(t => t.stop()); return; }
  const source = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'escut-recorder', { numberOfOutputs: 0 });
  source.connect(node);
  const [track] = stream.getAudioTracks();
  mic = { stream, source, node, id: track.getSettings().deviceId, latency: track.getSettings().latency || 0 };
  node.port.onmessage = ({ data }) => hear(data);
  track.onended = () => { if (take) stop(); closeMic(); message('The microphone was disconnected.', true); };
  quiet = 0;
  message('');
  $('rec-start').disabled = false;
  await listDevices();
}

function hear({ frame, samples }) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const level = $('rec-level');
  // A decibel scale from -50 to 0, as ears hear it.
  level.style.transform = `scaleX(${Math.max(0, Math.min(1, 1 + Math.log10(Math.max(peak, 1e-6)) / 2.5))})`;
  level.classList.toggle('hot', peak > 0.98);
  quiet = peak < 0.0005 ? quiet + samples.length / A.player.audio.sampleRate : 0;
  if (!take && mic) message(quiet > 2 ? 'No sound from this microphone. Check that it is not muted.' : '');
  if (take?.first == null || take.ending) return;
  const skip = Math.max(0, take.first - frame);
  if (skip >= samples.length) return;
  const pcm = Int16Array.from(samples.subarray(skip), v => Math.max(-1, Math.min(1, v)) * 32767);
  take.frames += pcm.length;
  $('rec-time').textContent = clock(take.frames / A.player.audio.sampleRate);
  const t = take;
  t.writing = t.writing.then(() => t.error || desktop.recordWrite(t.id, new Uint8Array(pcm.buffer))).catch(e => { t.error = e; if (take === t) stop(); });
}
const clock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

function lock(on) {
  document.body.classList.toggle('recording', on);
  if (on) document.activeElement?.blur();
  render();
}

async function start() {
  if (take || !mic) return;
  const { player } = A;
  player.pause();
  const t = take = { from: player.time, frames: 0, first: null, writing: Promise.resolve() };
  lock(true);
  for (let n = COUNT; n; n--) {
    $('countdown').textContent = n;
    await new Promise(done => { t.skip = done; setTimeout(done, 1000); });
    if (take !== t) return;
  }
  $('countdown').textContent = '';
  try {
    t.id = await desktop.recordOpen(player.audio.sampleRate);
    if (take !== t) { desktop.recordClose(t.id, false); return; }
    await player.play({ open: true, silent: !options.listen });
    t.first = Math.round(player.epoch * player.audio.sampleRate);
    // The voice arrives later than the picture and sound it answers to.
    t.late = Math.min(0.5, mic.latency + (player.audio.outputLatency || player.audio.baseLatency || 0));
    render();
  } catch (e) {
    take = null;
    if (t.id) desktop.recordClose(t.id, false);
    player.pause();
    lock(false);
    toast(`Recording did not start: ${e.message}`);
  }
}

/** Finish the take and put it on the timeline. During the countdown this just cancels. */
export async function stop() {
  const t = take;
  if (!t || t.ending) return;
  if (t.first == null) { take = null; $('countdown').textContent = ''; t.skip?.(); lock(false); return; }
  t.ending = true;
  A.player.pause();
  try {
    await t.writing;
    const keep = t.frames / A.player.audio.sampleRate > t.late + 0.2;
    const file = await desktop.recordClose(t.id, keep);
    if (t.error) toast('The disk stopped accepting the recording. What was saved before that is on the timeline.');
    if (!keep) toast('That recording was too short to keep.');
    else {
      const [m] = await A.importFiles([file]);
      if (m) A.addVoice(m, t.from, t.late);
    }
  } catch (e) {
    toast(`The recording could not be saved: ${e.message}`);
  } finally {
    take = null;
    lock(false);
  }
}

function message(text, bad) {
  const el = $('rec-note');
  if (!el || el.textContent === text) return;
  el.textContent = text;
  el.classList.toggle('bad', Boolean(bad));
}

async function listDevices() {
  const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications');
  const select = $('rec-device');
  if (!select) return;
  select.replaceChildren(...list.map((d, i) => h('option', { value: d.deviceId, selected: d.deviceId === (mic?.id || options.device) }, d.label || `Microphone ${i + 1}`)));
  select.disabled = !list.length;
}

function render() {
  const busy = Boolean(take), live = take?.first != null;
  $('rec-start').replaceChildren(...busy ? [h('i.square'), take.ending ? 'Saving' : live ? 'Stop' : 'Cancel'] : [h('i.dot'), 'Record']);
  $('rec-start').title = busy ? 'Stop (Space)' : 'Record from the playhead';
  $('rec-start').disabled = !busy && !mic || Boolean(take?.ending);
  $('rec-options').hidden = busy;
  $('rec-time').hidden = !live;
  if (live) $('rec-time').textContent = clock(0);
}

export function openRecorder() {
  if (take) return;
  if (isOpen()) { closeRecorder(); return; }
  const check = (key, label) => h('label.check', null, h('input', { type: 'checkbox', id: `rec-${key}`, checked: options[key], onchange: e => { options[key] = e.target.checked; remember(); openMic(); } }), label);
  $('recorder').replaceChildren(
    h('div.top', null, h('h2', null, 'Voice recording'), h('span.grow'), h('b', { id: 'rec-time', hidden: true })),
    h('div', { id: 'rec-options' },
      h('select', { id: 'rec-device', 'aria-label': 'Microphone', onchange: e => { options.device = e.target.value; remember(); openMic(); } }),
      check('clean', 'Reduce noise'), check('listen', 'Hear the video (use headphones)')),
    h('div.level', { title: 'Microphone level' }, h('div', { id: 'rec-level' })),
    h('p.note', { id: 'rec-note', role: 'status' }),
    h('div.foot', null, h('button', { id: 'rec-close', onclick: closeRecorder }, 'Close'), h('button.primary', { id: 'rec-start', onclick: () => take ? stop() : start() })));
  $('recorder').hidden = false;
  render();
  openMic();
}
function closeRecorder() {
  if (take) return;
  closeMic();
  $('recorder').hidden = true;
}
navigator.mediaDevices.addEventListener('devicechange', () => { if (isOpen() && !take) mic ? listDevices() : openMic(); });
