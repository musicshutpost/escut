import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mediaKind, parseRange, resolveInside } from '../../electron/paths.js';

test('media kinds', () => {
  assert.equal(mediaKind('C:/a/B.MP4'), 'video');
  assert.equal(mediaKind('x.exe'), null);
});

test('range headers', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=900-', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 });
  assert.equal(parseRange('bytes=1000-', 1000), false);
  assert.equal(parseRange(null, 1000), null);
});

test('served paths cannot leave their folder', () => {
  const root = path.resolve('app');
  assert.equal(resolveInside(root, 'js/app.js'), path.join(root, 'js', 'app.js'));
  for (const bad of ['../package.json', '%2e%2e/package.json', 'js/../../package.json', '', '%00']) assert.equal(resolveInside(root, bad), null);
});
