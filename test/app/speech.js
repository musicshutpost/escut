// Makes captions in the real app with the real Russian model, from a local copy of its download page.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { _electron } from 'playwright-core';
import electronPath from 'electron';
import tar from 'tar-stream';
import bunzip from 'unbzip2-stream';

const MODEL = 'sherpa-onnx-nemo-transducer-punct-giga-am-v3-russian-2025-12-16.tar.bz2', files = ['silero_vad.onnx', MODEL];
const cache = path.resolve(process.env.ESCUT_SPEECH_CACHE || 'test/models'), out = path.resolve('test/output'), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'escut-speech-'));
for (const dir of [cache, out]) fs.mkdirSync(dir, { recursive: true });
for (const file of files) {
  const to = path.join(cache, file);
  if (fs.existsSync(to)) continue;
  const r = await fetch(`https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${file}`);
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(`${to}.part`));
  fs.renameSync(`${to}.part`, to);
}
// The archive carries a sample recording of Russian speech.
const wav = path.join(temp, 'speech.wav'), extract = tar.extract();
extract.on('entry', (header, stream, next) => { stream.on('end', next); if (header.name.endsWith('example.wav')) stream.pipe(fs.createWriteStream(wav)); else stream.resume(); });
await pipeline(fs.createReadStream(path.join(cache, MODEL)), bunzip(), extract);
const video = path.join(temp, 'speech.mp4');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=640x360:r=30', '-i', wav, '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video]);

let requests = 0;
const server = http.createServer((q, r) => {
  const file = path.join(cache, path.basename(q.url));
  requests++;
  if (!fs.existsSync(file)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-length': fs.statSync(file).size });
  fs.createReadStream(file).pipe(r);
}).listen(0, '127.0.0.1');
await new Promise(done => server.once('listening', done));

const env = { ...process.env, ESCUT_USER_DATA: path.join(temp, 'data'), ESCUT_SPEECH_BASE: `http://127.0.0.1:${server.address().port}`, NO_PROXY: '127.0.0.1,localhost' };
delete env.NODE_OPTIONS;
const executablePath = process.env.ESCUT_APP || electronPath;
const app = await _electron.launch({ executablePath, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', ...(process.env.ESCUT_APP ? [] : ['.'])], env });
try {
  const page = await app.firstWindow(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('html[data-ready=true]', { timeout: 60000 });
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const captions = () => page.evaluate(() => escut.state.p.clips.filter(c => c.type === 'text').map(c => [c.start, c.start + c.dur, c.text.value]).sort((a, b) => a[0] - b[0]));
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, video);
  await page.evaluate(async () => { await escut.actions.pickFiles(); await escut.actions.addMedia(escut.state.p.media[0].id, { time: 0 }); });
  await page.waitForFunction(async () => { const { assets } = await import('/js/media.js'); return assets(escut.state.p.media[0].id).ready; });
  const dialog = async language => {
    await page.click('#tool-captions');
    if (language) await page.selectOption('#cap-language', language);
  };
  await dialog();
  assert.ok(await page.isDisabled('#cap-go'), 'the language is asked first');
  await page.selectOption('#cap-language', 'Russian');
  await page.screenshot({ path: path.join(out, '9-captions.png') });
  // Cancelling half-way leaves nothing behind, and the next try starts clean.
  await page.click('#cap-go');
  await page.waitForFunction(() => /[1-9]\d?%/.test(document.querySelector('#cap-progress')?.textContent), null, { timeout: 60000 });
  await page.click('#speech-dialog .foot button');
  await page.waitForSelector('#speech-dialog:not([open])', { state: 'attached' });
  assert.equal((await captions()).length, 0);

  const make = async () => {
    await page.click('#cap-go');
    await page.waitForFunction(() => !document.querySelector('#speech-dialog').open || document.querySelector('#cap-error'), null, { timeout: 240000 });
    assert.equal(await page.locator('#cap-error').count(), 0, await page.locator('#speech-dialog').innerText().catch(() => ''));
    return captions();
  };
  await dialog('Russian');
  let started = Date.now();
  const first = await make();
  console.log(`first run ${Date.now() - started} ms`, first);
  assert.ok(first.length > 3 && first.every(c => /[а-яё]/i.test(c[2])));
  assert.ok(first.every((c, i) => c[0] >= 0 && c[1] > c[0] && c[1] <= 12.5 && (!i || c[0] >= first[i - 1][1] - 0.01)), 'in order, inside the clip');
  await page.evaluate(t => escut.player.seek(t), (first[1][0] + first[1][1]) / 2);
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, '10-captions-made.png') });
  const heard = await page.evaluate(() => escut.state.p.clips.filter(c => c.type === 'text').map(c => ({ dur: c.dur, count: c.text.value.split(/\s+/).length, times: c.words.map(w => w.t), style: c.text.spoken })));
  assert.ok(heard.every(c => c.style === 'word' && c.times.length === c.count && c.times.every((t, i) => t >= 0 && t < c.dur && (!i || t >= c.times[i - 1]))), `every word has its time: ${JSON.stringify(heard)}`);
  await page.keyboard.press('Control+z');
  assert.equal((await captions()).length, 0, 'one undo removes the captions');

  // The model is stored now. A moved clip moves its captions too.
  const before = requests;
  await page.evaluate(async () => { const { state, actions } = escut; await actions.addMedia('scene:harbor', { time: 0 }); const c = state.p.clips.find(x => !x.mediaId.startsWith('scene')); globalThis.speechStart = c.start; });
  const offset = await page.evaluate(() => speechStart);
  assert.ok(offset > 1, `clip moved to ${offset}`);
  await dialog();
  started = Date.now();
  const second = await make();
  console.log(`second run ${Date.now() - started} ms`);
  assert.equal(requests, before, 'nothing is downloaded twice');
  assert.ok(Math.abs(second[0][0] - first[0][0] - offset) < 0.3, `${second[0][0]} ${first[0][0]} ${offset}`);
  assert.deepEqual(errors, []);
  console.log('Speech checks passed');
} finally { await app.close(); server.close(); fs.rmSync(temp, { recursive: true, force: true }); }
