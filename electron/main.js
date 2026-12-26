import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } from 'electron';
import { createReadStream, watch } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { extension, mediaExtensions, mediaKind, mimeFor, parseRange, resolveInside, wavHeader } from './paths.js';
import { Speech } from './speech.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appDir = path.join(root, 'app');
const vendorDir = path.join(root, 'node_modules');
const ORIGIN = 'app://escut';
const PROJECT_EXT = 'escut';

// The page may only read files that were registered here: picked in a dialog,
// dropped on the window, or listed in a project file the person opened.
const media = new Map();
const exportsOpen = new Map();
const takesOpen = new Map();
let win = null;
let dirty = false;
let projectPath = null;

if (process.env.ESCUT_USER_DATA) app.setPath('userData', process.env.ESCUT_USER_DATA);

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true }
}]);

async function describe(file) {
  const kind = mediaKind(file);
  if (!kind) return null;
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile()) return null;
    const known = [...media].find(([, m]) => m === file);
    const token = known ? known[0] : randomUUID();
    media.set(token, file);
    return { path: file, name: path.basename(file), kind, size: stat.size, url: `${ORIGIN}/media/${token}` };
  } catch {
    return null;
  }
}

async function serveFile(file, request) {
  let size;
  try { size = (await fs.stat(file)).size; } catch { return new Response('Not found', { status: 404 }); }
  const headers = { 'Content-Type': mimeFor(file), 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
  const range = parseRange(request.headers.get('range'), size);
  if (range === false) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  const span = range || { start: 0, end: size - 1 };
  headers['Content-Length'] = String(Math.max(0, span.end - span.start + 1));
  if (range) headers['Content-Range'] = `bytes ${span.start}-${span.end}/${size}`;
  const body = size ? Readable.toWeb(createReadStream(file, span)) : null;
  return new Response(body, { status: range ? 206 : 200, headers });
}

function handleRequest(request) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/media/')) {
    const file = media.get(pathname.slice(7));
    return file ? serveFile(file, request) : new Response('Not found', { status: 404 });
  }
  const file = pathname.startsWith('/vendor/')
    ? resolveInside(vendorDir, pathname.slice(8))
    : resolveInside(appDir, pathname === '/' ? 'index.html' : pathname.slice(1));
  return file ? serveFile(file, request) : new Response('Not found', { status: 404 });
}

/** Write through a temporary file so a crash never leaves a half-written project. */
async function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, file);
}

const autosaveFile = () => path.join(app.getPath('userData'), 'autosave.json');

/** Relative paths are stored next to absolute ones, so a project folder can be moved. */
function packProject(project, file) {
  const copy = structuredClone(project);
  for (const m of copy.media || []) {
    delete m.url;
    if (file && m.path) m.relative = path.relative(path.dirname(file), m.path);
  }
  return JSON.stringify(copy, null, 1);
}

async function unpackProject(text, file) {
  const project = JSON.parse(text);
  if (project?.app !== 'escut' || !Array.isArray(project.clips) || !Array.isArray(project.tracks)) {
    throw new Error('This file is not a ESCUT project.');
  }
  for (const m of project.media || []) {
    if (!m.path) continue;
    let found = await describe(m.path);
    if (!found && file && m.relative) found = await describe(path.resolve(path.dirname(file), m.relative));
    m.missing = !found;
    if (found) Object.assign(m, { path: found.path, url: found.url, size: found.size });
  }
  return project;
}

function updateTitle() {
  if (!win) return;
  const name = projectPath ? path.basename(projectPath, '.' + PROJECT_EXT) : 'Untitled';
  win.setTitle(`${dirty ? '* ' : ''}${name} - ESCUT${process.env.ESCUT_DEBUG ? ' Debug' : ''}`);
}

const speech = new Speech(path.join(app.getPath('userData'), 'models'), progress => win?.webContents.send('speech-progress', progress));

const handlers = {
  speechOpen: language => speech.open(language),
  speechHear: samples => speech.hear(samples),
  speechFinish: () => speech.finish(),
  speechCancel: () => speech.cancel(),
  async speechModels() {
    const names = await fs.readdir(speech.modelsDir).catch(() => []);
    return { ru: names.some(n => n.endsWith('russian-2025-12-16')), auto: names.some(n => n.endsWith('v3-int8')) };
  },
  async pickMedia() {
    const r = await dialog.showOpenDialog(win, {
      title: 'Import media', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Video, images and audio', extensions: mediaExtensions }]
    });
    return (await Promise.all(r.filePaths.map(describe))).filter(Boolean);
  },
  async registerPaths(files) {
    return (await Promise.all(files.map(f => describe(String(f))))).filter(Boolean);
  },
  async locate(name) {
    const r = await dialog.showOpenDialog(win, {
      title: `Locate ${name}`, properties: ['openFile'],
      filters: [{ name: 'Video, images and audio', extensions: mediaExtensions }]
    });
    return r.filePaths[0] ? describe(r.filePaths[0]) : null;
  },
  async saveProject(project, saveAs) {
    let file = projectPath;
    if (!file || saveAs) {
      const r = await dialog.showSaveDialog(win, {
        title: 'Save project', defaultPath: projectPath || path.join(app.getPath('documents'), `Untitled.${PROJECT_EXT}`),
        filters: [{ name: 'ESCUT project', extensions: [PROJECT_EXT] }]
      });
      if (r.canceled) return null;
      file = r.filePath;
    }
    await writeAtomic(file, packProject(project, file));
    projectPath = file;
    dirty = false;
    updateTitle();
    return path.basename(file, '.' + PROJECT_EXT);
  },
  async openProject() {
    const r = await dialog.showOpenDialog(win, {
      title: 'Open project', properties: ['openFile'],
      filters: [{ name: 'ESCUT project', extensions: [PROJECT_EXT] }]
    });
    if (!r.filePaths[0]) return null;
    const project = await unpackProject(await fs.readFile(r.filePaths[0], 'utf8'), r.filePaths[0]);
    projectPath = r.filePaths[0];
    dirty = false;
    updateTitle();
    return project;
  },
  async newProject() {
    projectPath = null;
    dirty = false;
    updateTitle();
  },
  async autosave(project) {
    await writeAtomic(autosaveFile(), JSON.stringify({ projectPath, dirty, project: JSON.parse(packProject(project)) }));
  },
  async restore() {
    try {
      const saved = JSON.parse(await fs.readFile(autosaveFile(), 'utf8'));
      const project = await unpackProject(JSON.stringify(saved.project), saved.projectPath);
      projectPath = saved.projectPath;
      dirty = saved.dirty;
      updateTitle();
      return project;
    } catch {
      return null;
    }
  },
  async setDirty(value) {
    dirty = Boolean(value);
    updateTitle();
  },
  async confirm(message, detail, action) {
    const r = await dialog.showMessageBox(win, { type: 'question', message, detail, buttons: [action, 'Cancel'], defaultId: 1, cancelId: 1, noLink: true });
    return r.response === 0;
  },
  async readSubtitles() {
    const r = await dialog.showOpenDialog(win, { title: 'Import subtitles', properties: ['openFile'], filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt'] }] });
    return r.filePaths[0] ? fs.readFile(r.filePaths[0], 'utf8') : null;
  },
  async exportOpen(ext) {
    if (!['mp4', 'webm'].includes(ext)) throw new Error('Unsupported format');
    const base = projectPath ? path.basename(projectPath, '.' + PROJECT_EXT) : 'My video';
    const r = await dialog.showSaveDialog(win, {
      title: 'Export video', defaultPath: path.join(app.getPath('videos'), `${base}.${ext}`),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
    });
    if (r.canceled) return null;
    // Overwriting a source clip while reading from it would destroy it.
    if ([...media.values()].some(m => path.resolve(m).toLowerCase() === path.resolve(r.filePath).toLowerCase())) {
      throw new Error('That file is used in this project. Choose another name.');
    }
    const tmp = `${r.filePath}.part`;
    const id = randomUUID();
    exportsOpen.set(id, { handle: await fs.open(tmp, 'w'), tmp, file: r.filePath });
    return { id, name: path.basename(r.filePath) };
  },
  async exportWrite(id, data, position) {
    const job = exportsOpen.get(id);
    if (!job) throw new Error('Export is closed');
    await job.handle.write(data, 0, data.byteLength, position);
  },
  async exportClose(id, keep) {
    const job = exportsOpen.get(id);
    if (!job) return;
    exportsOpen.delete(id);
    await job.handle.close();
    if (keep) {
      await fs.rename(job.tmp, job.file);
      lastExport = job.file;
    } else {
      await fs.rm(job.tmp, { force: true });
    }
  },
  /** Voice recordings are the person's own files, so they go where they can be found, not into app data. */
  async recordOpen(rate) {
    if (!Number.isInteger(rate) || rate < 8000 || rate > 192000) throw new Error('Unsupported sample rate');
    const dir = process.env.ESCUT_USER_DATA ? path.join(app.getPath('userData'), 'recordings') : path.join(app.getPath('documents'), 'ESCUT recordings');
    await fs.mkdir(dir, { recursive: true });
    const d = new Date(), two = n => String(n).padStart(2, '0');
    const file = path.join(dir, `Voice ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}.wav`);
    const handle = await fs.open(file, 'wx'), id = randomUUID();
    await handle.write(wavHeader(rate, 0), 0, 44, 0);
    takesOpen.set(id, { handle, file, rate, size: 0 });
    return id;
  },
  async recordWrite(id, data) {
    const take = takesOpen.get(id);
    if (!take) throw new Error('Recording is closed');
    await take.handle.write(data, 0, data.byteLength, 44 + take.size);
    take.size += data.byteLength;
  },
  async recordClose(id, keep) {
    const take = takesOpen.get(id);
    if (!take) return null;
    takesOpen.delete(id);
    if (keep) await take.handle.write(wavHeader(take.rate, take.size), 0, 44, 0);
    await take.handle.close();
    if (keep) return describe(take.file);
    await fs.rm(take.file, { force: true });
    return null;
  },
  async revealExport() {
    if (lastExport) shell.showItemInFolder(lastExport);
  },
  async saveFrame(data) {
    const r = await dialog.showSaveDialog(win, { title: 'Save frame', defaultPath: path.join(app.getPath('pictures'), 'Frame.png'), filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (r.canceled) return null;
    const file = extension(r.filePath) === 'png' ? r.filePath : `${r.filePath}.png`;
    await fs.writeFile(file, Buffer.from(data));
    return describe(file);
  },
  /** A freeze frame has to outlive the session, so it is kept beside the autosave. */
  async storeFrame(data) {
    const dir = path.join(app.getPath('userData'), 'frames');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `Freeze ${Date.now()}.png`);
    await fs.writeFile(file, Buffer.from(data));
    return describe(file);
  }
};
let lastExport = null;

for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(name, async (event, ...args) => {
    if (!event.senderFrame?.url.startsWith(ORIGIN + '/')) throw new Error('Blocked');
    return fn(...args);
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640, backgroundColor: '#1b1c1e', show: false,
    webPreferences: { preload: path.join(root, 'electron', 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false }
  });
  win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('close', e => {
    if (!exportsOpen.size && !takesOpen.size) return;
    const text = exportsOpen.size ? { message: 'An export is still running.', detail: 'Closing now cancels it.', buttons: ['Close anyway', 'Keep exporting'] }
      : { message: 'Your voice is being recorded.', detail: 'Closing now keeps the sound file, but does not add it to the project.', buttons: ['Close anyway', 'Keep recording'] };
    const choice = dialog.showMessageBoxSync(win, { type: 'warning', ...text, defaultId: 1, cancelId: 1, noLink: true });
    if (choice === 1) e.preventDefault();
  });
  updateTitle();
  win.loadURL(`${ORIGIN}/`);
}

/** In the debug folder, show changed interface files right away. Files arrive one by one, so wait until it is quiet. */
function reloadOnChange() {
  let timer;
  const reload = () => {
    clearTimeout(timer);
    timer = setTimeout(() => exportsOpen.size || takesOpen.size ? reload() : win?.webContents.reload(), 3000);
  };
  watch(appDir, { recursive: true }, reload);
}

app.whenReady().then(() => {
  if (process.env.ESCUT_DEBUG) reloadOnChange();
  protocol.handle('app', handleRequest);
  // The page may use the microphone for voice recording, and nothing else that needs permission.
  const microphone = (url, kinds) => Boolean(url?.startsWith(ORIGIN)) && kinds.every(k => k === 'audio');
  session.defaultSession.setPermissionRequestHandler((contents, permission, done, details) => done(permission === 'media' && microphone(details.requestingUrl, details.mediaTypes || ['unknown'])));
  session.defaultSession.setPermissionCheckHandler((contents, permission, origin, details) => permission === 'media' && microphone(origin, [details.mediaType || 'unknown']));
  if (app.isPackaged) Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on('window-all-closed', async () => {
  speech.cancel();
  for (const id of [...takesOpen.keys()]) await handlers.recordClose(id, true);
  for (const id of [...exportsOpen.keys()]) await handlers.exportClose(id, false);
  app.quit();
});
