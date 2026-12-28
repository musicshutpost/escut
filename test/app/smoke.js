// Starts the real app, edits a project, exports it and checks the file. Needs ffmpeg and ffprobe on PATH.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';
import electronPath from 'electron';

const out = path.resolve('test/output');
fs.mkdirSync(out, { recursive: true });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'escut-'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const clip = path.join(temp, 'Clip one.mp4'), green = path.join(temp, 'green.mp4'), tone = path.join(temp, 'tone.mp3'), photo = path.join(temp, 'photo.png');
// Each second of the clip has its own brightness, so a wrong frame is easy to notice.
ff('-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=30:d=6,geq=lum=\'40+30*floor(T)\':cb=128:cr=128', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', clip);
ff('-f', 'lavfi', '-i', 'color=c=0x00c853:s=640x360:r=30:d=4,drawbox=x=270:y=130:w=100:h=100:color=red:t=fill', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', green);
ff('-f', 'lavfi', '-i', 'sine=f=880:d=5', tone);
const voice = path.join(temp, 'voice.wav');
ff('-f', 'lavfi', '-i', 'sine=f=300:d=20', '-ar', '48000', '-ac', '1', voice);
ff('-f', 'lavfi', '-i', 'color=c=blue:s=800x800', '-frames:v', '1', photo);

const env = { ...process.env, ESCUT_USER_DATA: path.join(temp, 'data') };
delete env.NODE_OPTIONS;
const launch = () => _electron.launch({ executablePath: electronPath, args: ['--no-sandbox', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${voice}`, '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '.'], env });
let app = await launch();
const errors = [];
const watch = page => { page.on('pageerror', e => errors.push(e.stack || e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); };
let page = await app.firstWindow();
watch(page);
const ready = () => page.waitForSelector('html[data-ready=true]', { timeout: 60000 });
const shot = name => page.screenshot({ path: path.join(out, `${name}.png`) });
const run = (fn, arg) => page.evaluate(fn, arg);
const step = name => console.log('ok', name);

try {
  await ready();
  await page.setViewportSize({ width: 1440, height: 900 });
  assert.equal(await run(() => escut.state.p.clips.length), 0);
  await shot('0-empty');
  step('starts with an empty project');

  // A short film from the built-in scenes; also the picture in the README.
  await run(async () => {
    const { actions: A, timeline: T, state: s, player } = escut, { TEXT_STYLES } = await import('/js/presets.js');
    for (const id of ['scene:harbor', 'scene:ridges', 'scene:city']) await A.addMedia(id, { time: 1e6 });
    T.mainClips(s.p).slice(0, 2).forEach((c, i) => A.setTransition(c, ['dissolve', 'diagonal'][i], 0.8));
    player.seek(0.4); A.addText(TEXT_STYLES.find(x => x.id === 'headline'), { y: -0.18 });
    escut.edit(() => { T.findClip(s.p, s.sel[0]).text.value = 'BY THE SEA'; });
    await A.addMedia('sound:lantern', { time: 0 });
    escut.edit(p => { const c = p.clips.find(x => x.mediaId === 'sound:lantern'); c.dur = T.mainClips(p).at(-1).start + 5; });
    escut.select([]);
    player.seek(1.8);
  });
  await page.waitForTimeout(500);
  await shot('1-scenes');
  step('built-in scenes, titles and music');

  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  const played = await run(() => escut.player.time);
  await page.keyboard.press('Space');
  assert.ok(played > 2.2, `playback moved to ${played}`);
  step('playback runs');

  for (const tab of ['audio', 'text', 'captions', 'shapes', 'effects', 'transitions', 'media']) { await page.click(`#tab-${tab}`); await page.waitForTimeout(150); if (tab !== 'media') await shot(`tab-${tab}`); }
  step('every library tab opens');

  // Real project: import, cut, layer, effects.
  const ids = await run(async files => {
    const p = escut.state.p;
    escut.edit(q => { q.clips = []; escut.timeline.layout(q); });
    const added = await escut.actions.importFiles(await desktop.registerPaths(files));
    return { ids: added.map(m => m.id), media: p.media.map(m => [m.name, m.w, m.h, m.dur]) };
  }, [clip, green, tone, photo]);
  assert.equal(ids.ids.length, 4);
  await run(async ([video, key, audio, image]) => {
    const A = escut.actions, T = escut.timeline, s = escut.state;
    await A.addMedia(video);
    escut.player.seek(2); A.split();
    escut.player.seek(4); A.split();
    escut.select([T.mainClips(s.p)[1].id]); A.remove();       // keeps seconds 0-2 and 4-6
    await A.addMedia(image, { time: 99 });                               // 4 s still at the end
    A.setTransition(T.mainClips(s.p)[1], 'dissolve', 1);
    await A.addMedia(key, { time: 0, track: 'new' });
    escut.edit(() => { Object.assign(escut.timeline.findClip(s.p, s.sel[0]), { dur: 1.5, scale: 1, key: { on: true, color: '#00c853', tolerance: 0.35, softness: 0.2 } }); });
    await A.addMedia(audio, { time: 1 });
    escut.edit(p => { for (const c of p.clips) if (c.mediaId === audio) c.volume = 0.5; });
  }, ids.ids);
  const total = await run(() => escut.timeline.duration(escut.state.p));
  assert.ok(Math.abs(total - 7) < 0.05, `duration ${total}`);
  const pixel = (t, x, y) => run(async ([time, px, py]) => {
    const { player } = escut;
    player.seek(time);
    await new Promise(r => setTimeout(r, 700));
    player.draw();
    return [...player.g.getImageData(px * player.canvas.width, py * player.canvas.height, 1, 1).data].slice(0, 3);
  }, [t, x, y]);
  const preview = { first: await pixel(0.5, 0.1, 0.1), keyed: await pixel(0.5, 0.5, 0.5), afterCut: await pixel(2.5, 0.1, 0.1), still: await pixel(6, 0.5, 0.5) };
  console.log('   preview', JSON.stringify(preview));
  assert.ok(preview.afterCut[0] > preview.first[0] + 80, 'the cut skips the removed seconds');
  assert.ok(preview.keyed[0] > 150 && preview.keyed[1] < 90, 'the keyed clip keeps its red box');
  assert.ok(preview.first[1] - preview.first[0] < 12, 'the green screen is gone');
  await run(() => { escut.select([escut.state.p.clips.find(c => c.key).id]); escut.player.seek(0.5); });
  await page.waitForTimeout(400);
  await shot('2-edit');
  step('import, split, delete, transition and cutout');

  // Sound dropped from Explorer lands under the pointer, not far past the end of the project.
  const songs = ['one', 'two'].map(n => path.join(temp, `song ${n}.mp3`)), had = await run(() => escut.state.p.clips.length);
  for (const f of songs) fs.copyFileSync(tone, f);
  await run(() => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'test-files'; i.hidden = true; document.body.append(i); });
  await page.setInputFiles('#test-files', songs);
  const aim = await run(async () => {
    const { timeAt } = await import('/js/timeline-view.js'), r = document.querySelector('#scroller').getBoundingClientRect(), x = r.left + r.width / 2, dataTransfer = new DataTransfer(), at = timeAt(x);
    for (const f of document.querySelector('#test-files').files) dataTransfer.items.add(f);
    document.querySelector('#tracks').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: x, clientY: r.top + r.height / 2, dataTransfer }));
    document.querySelector('#test-files').remove();
    return at;
  });
  await page.waitForFunction(n => escut.state.p.clips.length === n + 2, had);
  const landed = await run(() => escut.state.p.clips.slice(-2).map(c => [c.start, c.dur]));
  console.log('  ', aim, JSON.stringify(landed));
  assert.ok(aim > 0 && Math.abs(landed[0][0] - aim) < 0.01 && Math.abs(landed[1][0] - aim - landed[0][1]) < 0.01, 'dropped sound starts at the pointer, one after another');
  for (let i = 0; i < 2; i++) await page.keyboard.press('Control+z');
  assert.equal(await run(() => escut.state.p.clips.length), had);
  step('sound dropped from Explorer');

  // Pointer work on the timeline and on the picture.
  const before = await run(() => escut.timeline.mainClips(escut.state.p)[0].dur);
  const first = await run(() => escut.timeline.mainClips(escut.state.p)[0].id);
  const edge = await page.locator(`.clip[data-id="${first}"] b`).last().boundingBox();
  await page.mouse.move(edge.x + 4, edge.y + 8); await page.mouse.down(); await page.mouse.move(edge.x - 40, edge.y + 8, { steps: 5 }); await page.mouse.up();
  assert.ok(await run(() => escut.timeline.mainClips(escut.state.p)[0].dur) < before - 0.1, 'dragging an edge trims');
  await page.keyboard.press('Control+z');
  assert.equal(await run(() => escut.timeline.mainClips(escut.state.p)[0].dur), before);
  await run(() => { escut.player.seek(0.5); escut.select([escut.state.p.clips.find(c => c.key).id]); });
  const box = await page.locator('#canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 5 }); await page.mouse.up();
  const x = await run(() => escut.state.p.clips.find(c => c.key).x);
  assert.ok(Math.abs(x - 0.2) < 0.02, `dragged to ${x}`);
  await page.keyboard.press('Control+z');
  step('trimming, dragging in the picture and undo');

  // Selection box: from the empty area under the tracks up across the audio and main tracks.
  await page.keyboard.press('Shift+Z');
  const lane = async i => page.locator('.track').nth(i).boundingBox();
  const audioLane = await lane(2), mainLane = await lane(1), photoClip = await page.locator('.track.main .clip').last().boundingBox();
  await run(() => { escut.select([]); escut.player.seek(0.5); });
  await page.mouse.move(photoClip.x + photoClip.width + 20, audioLane.y + audioLane.height + 25); await page.mouse.down();
  await page.mouse.move(photoClip.x + photoClip.width - 30, mainLane.y + 30, { steps: 6 });
  await shot('6-selection-box');
  const during = await page.locator('.clip.sel').count();
  await page.mouse.move(photoClip.x + 200, mainLane.y + 30, { steps: 6 }); await page.mouse.up();
  const names = await run(() => escut.state.sel.map(id => escut.state.p.media.find(m => m.id === escut.timeline.findClip(escut.state.p, id).mediaId).name).sort());
  assert.equal(during, 1); assert.deepEqual(names, ['photo.png', 'tone.mp3']);
  assert.equal(await run(() => escut.player.time), 0.5, 'drawing a box leaves the playhead alone');
  assert.equal(await page.locator('#marquee').isHidden(), true);
  // Drag the group to the front: the audio follows the picture.
  const kept0 = await run(() => JSON.stringify(escut.state.p.clips));
  const count = await run(() => escut.state.p.clips.length);
  await page.mouse.move(photoClip.x + 200, mainLane.y + 45); await page.mouse.down(); await page.mouse.move(photoClip.x - 260, mainLane.y + 45, { steps: 8 }); await page.mouse.up();
  assert.equal(await run(() => escut.state.sel.length), 2);
  assert.notEqual(await run(() => JSON.stringify(escut.state.p.clips)), kept0, 'the group moved');
  await page.keyboard.press('Control+z');
  assert.equal(await run(() => JSON.stringify(escut.state.p.clips)), kept0);
  await page.keyboard.press('Delete');
  assert.equal(await run(() => escut.state.p.clips.length), count - 2);
  await page.keyboard.press('Control+z');
  const empty = await lane(2);
  await page.mouse.click(empty.x + 100, empty.y + 20);
  assert.deepEqual(await run(() => [escut.state.sel.length, escut.player.time < 0.2]), [0, true]);
  step('selection box, moving and deleting a group');

  // Every inspector page, look, effect and transition draws without an error.
  await run(() => escut.select([escut.timeline.mainClips(escut.state.p)[0].id]));
  for (const name of await page.locator('.segments button').allTextContents()) { await page.click(`.segments button:text-is("${name}")`); await page.waitForTimeout(100); if (name === 'Color') await shot('3-color'); }
  await run(async () => {
    const { TRANSITIONS, EFFECTS, LOOKS, TEXT_STYLES, TEXT_ANIMATIONS, SHAPES } = await import('/js/presets.js'), { state: s, player } = escut, saved = JSON.stringify(s.p);
    const cut = escut.timeline.mainClips(s.p)[1];
    for (const t of TRANSITIONS) { cut.transition = { id: t.id, dur: 1 }; player.time = 3.4; player.draw(); }
    for (const l of LOOKS) { cut.look = l.id; player.draw(); }
    for (const e of EFFECTS) { escut.timeline.placeClip(s.p, escut.timeline.newClip({ type: 'fx', effect: e.id, amount: 1, dur: 1 }), 'overlay', 3); player.draw(); }
    for (const style of TEXT_STYLES) for (const a of TEXT_ANIMATIONS) { escut.timeline.placeClip(s.p, escut.timeline.newClip({ type: 'text', text: style.text, dur: 1, animIn: { id: a.id, dur: 0.8 }, animOut: { id: a.id, dur: 0.8 } }), 'overlay', 3.1); }
    for (const x of SHAPES) escut.timeline.placeClip(s.p, escut.timeline.newClip({ type: 'shape', shape: { id: x.id, color: x.color }, dur: 1 }), 'overlay', 3);
    player.draw();
    s.p = JSON.parse(saved);
    player.refresh();
  });
  step('all looks, effects, transitions, titles and shapes draw');

  // Toolbar: a text button, and a programmed action made by hand in the dialog.
  await run(() => { escut.select([]); escut.player.seek(0.2); });
  const clipsBefore = await run(() => JSON.stringify(escut.state.p.clips));
  await page.click('#tool-text');
  await page.keyboard.type('Привет, T and S');
  assert.equal(await run(() => escut.state.p.clips.find(c => c.id === escut.state.sel[0]).text.value), 'Привет, T and S');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  assert.equal(await run(() => JSON.stringify(escut.state.p.clips)), clipsBefore);
  await page.click('#customize'); await page.click('#new-action');
  await page.fill('#action-name', 'Quiet intro');
  await page.click('#action-key'); await page.keyboard.press('Control+z');
  assert.match(await page.textContent('#action-problem'), /already used/);
  await page.keyboard.press('F2');
  for (const s of ['select', 'volume', 'look', 'write']) await page.selectOption('#add-step', s);
  await page.selectOption('#steps [data-field=what]', 'main');
  await page.fill('#steps [data-field=value][type=number]', '30');
  await page.fill('#steps [data-field=value][type=text]', 'Intro');
  await shot('7-action');
  await page.click('#action-save');
  await page.click('#on-bar li:has-text("Freeze frame") button:last-child');
  await shot('8-customize');
  await page.click('#toolbar-done');
  assert.equal(await page.locator('#tool-freeze').count(), 0);
  const result = () => run(() => ({ main: escut.timeline.mainClips(escut.state.p).map(c => [c.volume, c.look]), text: escut.state.p.clips.filter(c => c.text?.value === 'Intro').length }));
  await page.keyboard.press('F2'); await page.waitForTimeout(200);
  const done = await result();
  assert.ok(done.main.every(([v, l]) => v === 0.3 && l === 'daylight') && done.text === 1, JSON.stringify(done));
  await page.keyboard.press('Control+z');
  assert.equal(await run(() => JSON.stringify(escut.state.p.clips)), clipsBefore, 'one undo reverts the whole action');
  await page.click('#custom-tools button:has-text("Quiet intro")'); await page.waitForTimeout(200);
  assert.equal((await result()).text, 1);
  await page.keyboard.press('Control+z');
  step('text button, toolbar settings and a programmed action');

  // Voice recording, with a made-up microphone that hums at 300 Hz.
  await run(() => { escut.select([]); escut.player.seek(1.5); });
  const clipCount = await run(() => escut.state.p.clips.length), length = await run(() => escut.timeline.duration(escut.state.p));
  await page.keyboard.press('r');
  await page.waitForSelector('#rec-start:enabled');
  await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('#rec-level')).transform).a > 0.3);
  assert.ok(await run(() => document.querySelector('#rec-device').options.length > 0));
  await shot('11-recorder');
  await page.click('#rec-start');
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  assert.equal(await run(() => document.body.className), '', 'the countdown can be cancelled');
  await page.click('#rec-start');
  await page.waitForSelector('#rec-time:not([hidden])', { state: 'visible' });
  await page.waitForTimeout(2500);
  await shot('12-recording');
  await page.keyboard.press('Space');
  await page.waitForFunction(n => escut.state.p.clips.length > n, clipCount);
  const spoken = await run(() => { const c = escut.state.p.clips.find(x => x.id === escut.state.sel[0]), m = escut.state.p.media.find(x => x.id === c.mediaId); return { start: c.start, in: c.in, dur: c.dur, file: m.path, whole: m.dur, tracks: escut.state.p.tracks.find(t => t.id === c.track).kind }; });
  console.log('  ', JSON.stringify(spoken));
  assert.ok(spoken.start === 1.5 && spoken.tracks === 'audio' && spoken.dur > 2 && spoken.dur < 6 && spoken.in < 0.5 && Math.abs(spoken.in + spoken.dur - spoken.whole) < 0.01);
  const heard = execFileSync('ffmpeg', ['-v', 'error', '-i', spoken.file, '-f', 's16le', '-']), pcm = new Int16Array(heard.buffer, heard.byteOffset, heard.length / 2);
  let crossings = 0;
  for (let i = 1; i < pcm.length; i++) if (pcm[i - 1] < 0 && pcm[i] >= 0) crossings++;
  assert.ok(Math.abs(crossings / (pcm.length / 48000) - 300) < 12, `pitch ${crossings / (pcm.length / 48000)}`);
  // Past the end of the project the recording goes on.
  await run(() => escut.player.seek(1e6));
  await page.click('#rec-start');
  await page.waitForSelector('#rec-time:not([hidden])', { state: 'visible' });
  await page.waitForTimeout(1200);
  await page.click('#rec-start');
  await page.waitForFunction(n => escut.state.p.clips.length > n + 1, clipCount);
  assert.ok(await run(() => escut.timeline.duration(escut.state.p)) > length + 1);
  await page.click('#rec-close');
  for (let i = 0; i < 2; i++) await page.keyboard.press('Control+z');
  assert.equal(await run(() => escut.state.p.clips.length), clipCount);
  step('voice recording');

  const target = path.join(out, 'export.mp4'), project = path.join(temp, 'My film.escut');
  await app.evaluate(({ dialog }, [video, saved]) => { dialog.showSaveDialog = async (w, o) => ({ canceled: false, filePath: o.title.startsWith('Export') ? video.replace('.mp4', `.${o.filters[0].extensions[0]}`) : saved }); }, [target, project]);
  await page.click('#export');
  await page.selectOption('#ex-size', '720');
  await shot('4-export');
  await page.click('#ex-go');
  await page.waitForSelector('#ex-done, #ex-error', { timeout: 180000 });
  assert.equal(await page.locator('#ex-error').count(), 0, await page.locator('#ex-error').textContent().catch(() => ''));
  console.log('  ', await page.locator('#export-dialog p').textContent());
  await page.click('#ex-done');
  const file = fs.existsSync(target) ? target : target.replace('.mp4', '.webm');
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames,duration', '-show_entries', 'format=duration', '-of', 'json', file]));
  console.log('  ', JSON.stringify(probe.streams), probe.format.duration);
  const v = probe.streams.find(s => s.width);
  assert.equal(v.width, 1280); assert.equal(Number(v.nb_read_frames), 210); assert.deepEqual(probe.streams.map(s => s.codec_name).sort(), ['aac', 'h264']);
  assert.ok(Math.abs(probe.format.duration - 7) < 0.1);
  const at = (t, px, py) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${px}:${py},scale=1:1:in_color_matrix=bt709`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];
  const exported = { first: at(0.5, 128, 72), keyed: at(0.5, 640, 360), afterCut: at(2.5, 128, 72), still: at(6, 640, 360) };
  console.log('   export ', JSON.stringify(exported));
  for (const k in exported) exported[k].forEach((n, i) => assert.ok(Math.abs(n - preview[k][i]) < 22, `${k}: export ${exported[k]} and preview ${preview[k]} differ`));
  const level = t => Number(/mean_volume: (-?[\d.]+)/.exec(spawnSync('ffmpeg', ['-ss', String(t), '-t', '0.5', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)[1]);
  assert.ok(level(0.3) > -40 && level(6.3) < -60, `sound where expected: ${level(0.3)}, ${level(6.3)}`);
  assert.equal(fs.existsSync(`${file}.part`), false);
  step('export matches the preview, frame for frame count');

  const full = path.join(out, 'export-1080.mp4');
  await app.evaluate(({ dialog }, [video, saved]) => { dialog.showSaveDialog = async (w, o) => ({ canceled: false, filePath: o.title.startsWith('Export') ? video : saved }); }, [full, project]);
  await page.click('#tool-export1080');
  await page.waitForSelector('#ex-done, #ex-error', { timeout: 180000 });
  assert.match(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', full]).toString(), /1920,1080/);
  await page.click('#ex-done');
  step('one-click 1080p export');

  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => document.title !== null && !document.getElementById('toast').hidden);
  assert.ok(fs.existsSync(project));
  await page.waitForTimeout(900);
  const kept = await run(() => escut.state.p.clips.length);
  await app.close();
  app = await launch(); page = await app.firstWindow(); watch(page); await ready();
  assert.equal(await run(() => escut.state.p.clips.length), kept);
  assert.equal(await run(() => escut.state.p.media.filter(m => m.missing).length), 0);
  assert.equal(await page.locator('#custom-tools button:has-text("Quiet intro")').count(), 1, 'the toolbar is remembered');
  await page.setViewportSize({ width: 980, height: 640 });
  await page.waitForTimeout(500);
  await shot('5-small-window');
  step('project saves and comes back after a restart');

  assert.deepEqual(errors, []);
  console.log('All app checks passed.');
} catch (e) {
  await shot('failure').catch(() => {});
  if (errors.length) console.error('Page errors:\n' + errors.join('\n'));
  throw e;
} finally {
  await app.close().catch(() => {});
  fs.rmSync(temp, { recursive: true, force: true });
}
