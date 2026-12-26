// Built-in music and sound effects, synthesised on first use. Nothing is sampled, so exports are free to publish.

const RATE = 48000;
const hz = midi => 440 * 2 ** ((midi - 69) / 12);

function noise(ctx, seconds) {
  const b = ctx.createBuffer(1, Math.ceil(RATE * seconds), RATE), d = b.getChannelData(0);
  let s = 1;
  for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; }
  return b;
}

function kit(ctx) {
  const out = ctx.createDynamicsCompressor(), hiss = noise(ctx, 2);
  out.connect(ctx.destination);
  const env = (t, a, peak, d) => { const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); g.connect(out); return g; };
  return {
    note(type, midi, t, d, v, { attack = 0.01, cutoff = 6000, detune = 0, slide } = {}) {
      const o = ctx.createOscillator(), f = ctx.createBiquadFilter();
      o.type = type; o.detune.value = detune; f.frequency.value = cutoff;
      o.frequency.setValueAtTime(hz(midi), t);
      if (slide) o.frequency.exponentialRampToValueAtTime(hz(slide), t + d);
      o.connect(f).connect(env(t, attack, v, d));
      o.start(t); o.stop(t + attack + d + 0.05);
    },
    hit(t, d, v, type, from, to = from, attack = 0.002) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
      s.buffer = hiss; s.loop = true; f.type = type;
      f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + d);
      s.connect(f).connect(env(t, attack, v, d));
      s.start(t); s.stop(t + attack + d + 0.05);
    },
    kick(t, v = 0.9) { this.note('sine', 60, t, 0.28, v, { attack: 0.002, slide: 26 }); }
  };
}

function song(bpm, bars, play) {
  const beat = 60 / bpm;
  return { dur: beat * 4 * bars, build: k => { for (let b = 0; b < bars; b++) play(k, b, b * 4 * beat, beat); } };
}

const lantern = song(82, 12, (k, bar, t, q) => {
  const chord = [[50, 57, 60, 65], [55, 59, 62, 65], [48, 55, 59, 64], [45, 52, 60, 64]][bar % 4];
  chord.forEach((n, i) => k.note('triangle', n + 12, t + i * 0.02, q * 3.6, 0.12, { attack: 0.03, cutoff: 1500 }));
  k.note('sine', chord[0] - 12, t, q * 1.8, 0.4); k.note('sine', chord[0] - 12, t + q * 2.5, q * 1.2, 0.32);
  if (bar < 2) return;
  [0, 2.5].forEach(b => k.kick(t + b * q, 0.7));
  [1, 3].forEach(b => k.hit(t + b * q, 0.16, 0.22, 'bandpass', 1900));
  for (let i = 0; i < 8; i++) k.hit(t + (i / 2 + (i % 2) * 0.08) * q, 0.05, i % 2 ? 0.05 : 0.08, 'highpass', 8000);
  if (bar > 3) [[0.5, 2], [1.5, 3], [2, 1], [3.5, 2]].forEach(([b, i]) => (bar + i) % 3 && k.note('sine', chord[i] + 24, t + b * q, q * 0.9, 0.1));
});

const sprint = song(124, 16, (k, bar, t, q) => {
  const root = [45, 41, 48, 43][Math.floor(bar / 2) % 4];
  for (let b = 0; b < 4; b++) {
    k.kick(t + b * q);
    k.hit(t + (b + 0.5) * q, 0.07, 0.14, 'highpass', 7500);
    k.note('sawtooth', root - 12, t + (b + 0.5) * q, q * 0.4, 0.3, { cutoff: 600 });
    if (bar > 1 && b % 2) k.hit(t + b * q, 0.15, 0.25, 'bandpass', 1700);
  }
  if (bar > 3) for (let i = 0; i < 16; i++) k.note('square', root + 24 + [0, 7, 12, 16, 12, 7, 19, 12][i % 8] - (root === 45 && i % 8 === 3 ? 1 : 0), t + i * q / 4, 0.14, 0.05, { cutoff: 900 + 220 * bar });
});

const drift = song(60, 8, (k, bar, t, q) => {
  [[50, 57, 62, 66], [47, 54, 62, 69], [43, 55, 59, 66], [45, 57, 61, 64]][bar % 4].forEach((n, i) => {
    k.note('sawtooth', n, t, q * 5, 0.05, { attack: q * 1.5, cutoff: 700, detune: -7 });
    k.note('sawtooth', n, t, q * 5, 0.05, { attack: q * 1.5, cutoff: 700, detune: 7 });
    k.note('sine', n + 24, t + i * q + 0.2, q * 1.8, 0.07);
  });
});

const stroll = song(104, 12, (k, bar, t, q) => {
  const c = [[48, 64, 67, 72], [53, 65, 69, 72], [45, 64, 69, 72], [43, 62, 67, 71]][bar % 4];
  [0, 2].forEach(b => k.note('triangle', c[0] - (b ? 5 : 0), t + b * q, q * 0.7, 0.4, { cutoff: 900 }));
  [0.5, 1, 1.75, 2.5, 3, 3.5].forEach((b, i) => c.slice(1).forEach((n, j) => k.note('triangle', n, t + b * q + j * 0.012, 0.28, 0.11 - (i % 2) * 0.03, { cutoff: 3000 })));
  if (bar > 1) [1, 3].forEach(b => k.hit(t + b * q, 0.09, 0.2, 'bandpass', 2400));
  if (bar > 3) [[0, 3], [1, 2], [1.5, 3], [3, 1]].forEach(([b, i]) => k.note('sine', c[i] + 12, t + b * q, q * 0.6, 0.14));
});

const fx = (dur, build) => ({ dur, build });
export const SOUNDS = [
  { id: 'sound:lantern', name: 'Lantern', kind: 'Music', mood: 'Calm beat', ...lantern },
  { id: 'sound:sprint', name: 'Sprint', kind: 'Music', mood: 'Fast', ...sprint },
  { id: 'sound:stroll', name: 'Stroll', kind: 'Music', mood: 'Cheerful', ...stroll },
  { id: 'sound:drift', name: 'Drift', kind: 'Music', mood: 'Ambient', ...drift },
  { id: 'sound:whoosh', name: 'Whoosh', kind: 'Effect', ...fx(0.7, k => k.hit(0, 0.4, 0.7, 'bandpass', 300, 5000, 0.22)) },
  { id: 'sound:pop', name: 'Pop', kind: 'Effect', ...fx(0.25, k => k.note('sine', 62, 0, 0.09, 0.7, { attack: 0.002, slide: 88 })) },
  { id: 'sound:click', name: 'Click', kind: 'Effect', ...fx(0.15, k => { k.hit(0, 0.02, 0.6, 'bandpass', 3200); k.hit(0.06, 0.02, 0.35, 'bandpass', 2300); }) },
  { id: 'sound:chime', name: 'Chime', kind: 'Effect', ...fx(1.6, k => [76, 83, 88].forEach((n, i) => k.note('sine', n, i * 0.09, 1.2, 0.28))) },
  { id: 'sound:boom', name: 'Boom', kind: 'Effect', ...fx(1.8, k => { k.note('sine', 48, 0, 1.4, 0.95, { attack: 0.004, slide: 22 }); k.hit(0, 0.6, 0.35, 'lowpass', 900, 90); }) },
  { id: 'sound:riser', name: 'Riser', kind: 'Effect', ...fx(2.2, k => { k.hit(0, 0.12, 0.5, 'bandpass', 400, 7000, 1.9); k.note('sawtooth', 40, 0, 0.1, 0.12, { attack: 1.9, cutoff: 1800, slide: 76 }); }) },
  { id: 'sound:shutter', name: 'Shutter', kind: 'Effect', ...fx(0.3, k => { k.hit(0, 0.04, 0.6, 'highpass', 2500); k.hit(0.11, 0.06, 0.5, 'highpass', 1800); }) },
  { id: 'sound:error', name: 'Buzzer', kind: 'Effect', ...fx(0.6, k => [0, 0.22].forEach(t => k.note('square', 45, t, 0.16, 0.25, { cutoff: 1200 }))) }
];

const cache = new Map();
export function renderSound(id) {
  if (!cache.has(id)) {
    const s = SOUNDS.find(x => x.id === id);
    if (!s) return Promise.resolve(null);
    const ctx = new OfflineAudioContext(2, Math.ceil(RATE * s.dur), RATE);
    s.build(kit(ctx));
    cache.set(id, ctx.startRendering());
  }
  return cache.get(id);
}
