import assert from 'node:assert/strict';
import test from 'node:test';
import { keyWords, wordTimes } from '../../app/js/words.js';
import * as T from '../../app/js/timeline.js';

const clip = (value, extra = {}) => T.newClip({ type: 'text', dur: 4, text: { value }, words: [{ w: 'Шла', t: 0.1 }, { w: 'Саша', t: 1 }, { w: 'по', t: 2 }, { w: 'шоссе.', t: 2.4 }], ...extra });

test('words keep the time they were spoken at while the text is edited', () => {
  assert.deepEqual(wordTimes(clip('Шла Саша по шоссе.')), [0.1, 1, 2, 2.4]);
  assert.deepEqual(wordTimes(clip('Шла Маша по шоссе!')), [0.1, 1, 2, 2.4], 'a corrected word');
  assert.deepEqual(wordTimes(clip('Саша, шоссе')), [1, 2.4], 'removed words');
  assert.deepEqual(wordTimes(clip('Шла Саша быстро по\nшоссе')), [0.1, 1, 1.5, 2, 2.4], 'an added word');
  for (const text of ['И вот шла Саша по шоссе домой', 'совсем другое', '', 'a b c d e f']) {
    const t = wordTimes(clip(text));
    assert.ok(t.every((x, i) => Number.isFinite(x) && x >= 0 && x <= 4 && (!i || x >= t[i - 1])), `${text}: ${t}`);
  }
});

test('without speech the words are spread over the clip', () => {
  assert.deepEqual(wordTimes(clip('aaa bbb', { words: undefined })), [0, 2]);
});

test('splitting and trimming keep words in time with the voice', () => {
  const p = T.newProject(), c = clip('Шла Саша по шоссе.');
  T.placeClip(p, c, 'overlay', 10);
  const right = T.splitClip(p, c, 11.5);
  assert.deepEqual(right.words.map(w => +(right.start + w.t).toFixed(3)), [10.1, 11, 12, 12.4]);
  T.trimStart(p, right, 0.5, null);
  assert.deepEqual(right.words.map(w => +(right.start + w.t).toFixed(3)), [10.1, 11, 12, 12.4]);
});

test('caption lines carry their words, one line per word when asked', () => {
  const words = [{ text: 'раз', start: 1, end: 1.3 }, { text: 'два', start: 1.5, end: 1.8 }];
  assert.deepEqual(T.captionLines(words)[0].words, [{ w: 'раз', t: 1 }, { w: 'два', t: 1.5 }]);
  assert.deepEqual(T.captionLines(words, { maxChars: 1 }).map(l => l.text), ['раз', 'два']);
});

test('key words are numbers or the longest uncommon word', () => {
  assert.deepEqual(keyWords('Потом обрезал лишнее,'), ['обрезал']);
  assert.deepEqual(keyWords('всего 25 секунд'), ['25']);
  assert.deepEqual(keyWords('и вот так'), []);
});
