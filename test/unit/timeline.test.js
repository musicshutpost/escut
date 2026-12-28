import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../app/js/timeline.js';

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg || ''} ${a} != ${b}`);
function three() {
  const p = T.newProject();
  for (const [id, dur] of [['a', 4], ['b', 2], ['c', 3]]) T.insertMain(p, T.newClip({ id, dur }), 99);
  return p;
}
const starts = p => T.mainClips(p).map(c => [c.id, c.start]);

test('main track closes gaps when a clip is removed', () => {
  const p = three();
  assert.deepEqual(starts(p), [['a', 0], ['b', 4], ['c', 6]]);
  T.removeClips(p, ['b']);
  assert.deepEqual(starts(p), [['a', 0], ['c', 4]]);
});

test('a transition overlaps clips and never swallows the shorter one', () => {
  const p = three();
  T.findClip(p, 'a').transition = { id: 'dissolve', dur: 5 };
  T.layout(p);
  close(T.findClip(p, 'b').start, 3);
  close(T.duration(p), 8);
});

test('insertMain reorders', () => {
  const p = three();
  T.insertMain(p, T.findClip(p, 'c'), 0.5);
  assert.deepEqual(starts(p).map(s => s[0]), ['c', 'a', 'b']);
});

test('split keeps the source continuous at any speed', () => {
  const p = T.newProject();
  T.insertMain(p, T.newClip({ id: 'a', dur: 4, in: 1, speed: 2, fadeOut: 1 }), 0);
  const r = T.splitClip(p, T.findClip(p, 'a'), 1.5);
  close(r.in, 4); close(r.dur, 2.5); close(r.start, 1.5);
  assert.equal(r.fadeOut, 1);
  assert.equal(T.findClip(p, 'a').fadeOut, 0);
  assert.equal(T.splitClip(p, r, 1.5), null);
});

test('split keeps keyframed motion continuous', () => {
  const p = T.newProject();
  const c = T.newClip({ id: 'a', dur: 4 });
  T.insertMain(p, c, 0);
  T.putKeyframe(c, 0, { x: 0, y: 0, scale: 1, rot: 0, opacity: 1 });
  T.putKeyframe(c, 4, { x: 1, y: 0, scale: 1, rot: 0, opacity: 1 });
  const before = T.poseAt(c, 2).x;
  const r = T.splitClip(p, c, 2);
  close(T.poseAt(c, 2).x, before); close(T.poseAt(r, 0).x, before); close(T.poseAt(r, 2).x, 1);
});

test('trim stops at the ends of the source', () => {
  const p = T.newProject();
  const c = T.newClip({ id: 'a', dur: 2, in: 1 });
  T.insertMain(p, c, 0);
  T.trimEnd(p, c, 100, 5); close(c.dur, 4);
  T.trimStart(p, c, -100, 5); close(c.in, 0); close(c.dur, 5);
  T.trimStart(p, c, 100, 5); close(c.dur, T.MIN_DUR);
});

test('trim on an overlay stops at its neighbours', () => {
  const p = T.newProject();
  const a = T.newClip({ id: 'a', type: 'text', dur: 2 }), b = T.newClip({ id: 'b', type: 'text', dur: 2 });
  T.placeClip(p, a, 'overlay', 0); T.placeClip(p, b, 'overlay', 3);
  assert.equal(a.track, b.track);
  T.trimEnd(p, a, 10, null); close(T.end(a), 3);
});

test('overlapping overlays go to separate tracks and empty tracks disappear', () => {
  const p = T.newProject();
  const a = T.newClip({ id: 'a', dur: 2 }), b = T.newClip({ id: 'b', dur: 2 });
  T.placeClip(p, a, 'overlay', 0); T.placeClip(p, b, 'overlay', 1);
  assert.equal(p.tracks.length, 3);
  T.removeClips(p, ['a', 'b']);
  assert.equal(p.tracks.length, 1);
});

test('speed keeps the source range', () => {
  const p = T.newProject();
  const c = T.newClip({ id: 'a', dur: 4 });
  T.insertMain(p, c, 0);
  T.setSpeed(p, c, 2); close(c.dur, 2);
  T.setSpeed(p, c, 0.5); close(c.dur, 8);
});

test('gain follows fades and transitions', () => {
  const pts = T.gainPoints(T.newClip({ dur: 4, volume: 0.8, fadeIn: 1 }), 0, 2);
  close(T.gainAt(pts, 0.5), 0.4); close(T.gainAt(pts, 1.5), 0.8); close(T.gainAt(pts, 3), 0.4); close(T.gainAt(pts, 4), 0);
});

test('snapping picks the nearest edge', () => {
  assert.deepEqual(T.snapOffset([1, 3], [3.05, 1.2], 0.1).at, 3.05);
  assert.equal(T.snapOffset([1], [5], 0.1).offset, 0);
});

test('subtitles: SRT and VTT', () => {
  const cues = T.parseSubtitles('\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n01:00:00,000 --> 01:00:01,000\r\nПривет\r\n');
  assert.deepEqual(cues, [{ start: 1.5, end: 3, text: 'Hello\nthere' }, { start: 3600, end: 3601, text: 'Привет' }]);
  assert.equal(T.parseSubtitles('WEBVTT\n\n00:01.000 --> 00:02.000 align:start\nHi')[0].start, 1);
});

test('script captions fill the range in order', () => {
  const cues = T.timeCaptions('One short line. Then a much longer sentence that has to be broken up.', 2, 10);
  close(cues[0].start, 2); close(cues.at(-1).end, 10);
  assert.ok(cues.every(c => c.text.length <= 32));
});

test('timecode', () => assert.equal(T.timecode(61.5, 30), '00:01:01:15'));

test('a group without main clips moves together and stops at zero', () => {
  const p = T.newProject();
  const a = T.newClip({ id: 'a', dur: 1 }), b = T.newClip({ id: 'b', dur: 1 });
  T.placeClip(p, a, 'overlay', 1); T.placeClip(p, b, 'overlay', 2);
  T.moveGroup(p, [a, b], 0.5);
  assert.deepEqual([a.start, b.start], [1.5, 2.5]);
  assert.equal(a.track, b.track);
  T.moveGroup(p, [a, b], -9);
  assert.deepEqual([a.start, b.start], [0, 1]);
});

test('a group with main clips moves as a block and layers stay in step', () => {
  const p = three();
  const t = T.newClip({ id: 't', type: 'text', dur: 1 });
  T.placeClip(p, t, 'overlay', 4.5);
  T.moveGroup(p, [T.findClip(p, 'b'), T.findClip(p, 'c'), t], -4);
  assert.deepEqual(starts(p), [['b', 0], ['c', 2], ['a', 5]]);
  close(t.start, 0.5);
  T.moveGroup(p, [T.findClip(p, 'b'), T.findClip(p, 'c'), t], 0.2);
  close(t.start, 0.5, 'a small drag changes nothing');
  T.moveGroup(p, [T.findClip(p, 'b'), T.findClip(p, 'c'), t], 3);
  assert.deepEqual(starts(p).map(x => x[0]), ['a', 'b', 'c']);
  close(t.start, 4.5);
});

test('recognised pieces become words and caption lines', () => {
  const words = T.wordsFrom([
    { start: 1, end: 3, tokens: [' При', 'вет', '.', ' Как', ' де', 'ла', '?'], times: [0, 0.2, 0.4, 0.8, 1.2, 1.4, 1.6] },
    { start: 5, end: 6, tokens: ['\u2581It', "'", 's', '\u2581fine'], times: [0, 0.1, 0.15, 0.4] }
  ]);
  assert.deepEqual(words.map(w => w.text), ['Привет.', 'Как', 'дела?', "It's", 'fine']);
  close(words[0].start, 1); close(words[3].start, 5);
  assert.deepEqual(T.wordsFrom([{ start: 0, end: 2, tokens: ['У', ' ', 'лу', 'ко', 'морья', ' ', 'дуб', ' ', '.'], times: [0, 0.1, 0.2, 0.3, 0.4, 0.8, 0.9, 1, 1.1] }]).map(w => w.text), ['У', 'лукоморья', 'дуб.']);
  const lines = T.captionLines(words);
  assert.deepEqual(lines.map(l => l.text), ['Привет.', 'Как дела?', "It's fine"]);
  assert.ok(lines.every((l, i) => l.end > l.start && l.end <= (lines[i + 1]?.start ?? Infinity)));
  assert.ok(T.captionLines(words, { maxChars: 5 }).length === 5);
});

test('clips lost a million seconds in come back when a project is opened', () => {
  const p = three(), sound = T.newClip({ id: 's', dur: 119 }), other = T.newClip({ id: 'o', dur: 5 });
  T.placeClip(p, other, 'audio', 2);
  T.placeClip(p, sound, 'audio', 1e6);
  assert.equal(T.rescueStrayClips(p), 1);
  close(sound.start, 0);
  close(other.start, 2);
  assert.notEqual(sound.track, other.track);
  close(T.duration(p), 119);
  assert.equal(T.rescueStrayClips(p), 0);
});

test('a lost clip is dropped when its file is already used in the project', () => {
  const p = three();
  T.placeClip(p, T.newClip({ id: 'piece', mediaId: 'song', dur: 2, in: 3 }), 'audio', 1);
  T.placeClip(p, T.newClip({ id: 'lost', mediaId: 'song', dur: 119 }), 'audio', 1e6);
  T.rescueStrayClips(p);
  assert.equal(T.findClip(p, 'lost'), null);
  close(T.findClip(p, 'piece').start, 1);
  close(T.duration(p), 9);
});
