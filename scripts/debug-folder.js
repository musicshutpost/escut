// Builds dist/ESCUT-debug: a Windows folder that runs the plain source files, so an update is just a few small files.
// Electron and the libraries travel as one archive in parts, which the launcher unpacks on the first start.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { downloadArtifact } from '@electron/get';

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'dist', 'ESCUT-debug'), work = path.join(root, 'dist', 'debug-work');
const PART = 20 * 1024 * 1024;
for (const dir of [out, work]) { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); }
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const unzip = (zip, to) => { fs.mkdirSync(to, { recursive: true }); execFileSync(process.platform === 'win32' ? 'tar' : 'unzip', process.platform === 'win32' ? ['-xf', zip, '-C', to] : ['-q', zip, '-d', to]); };

const version = read('node_modules/electron/package.json').version;
unzip(await downloadArtifact({ version, platform: 'win32', arch: 'x64', artifactName: 'electron', checksums: read('node_modules/electron/checksums.json') }), path.join(work, 'runtime'));

// Only the library files that the app loads.
const copy = (from, filter) => fs.cpSync(path.join(root, 'node_modules', from), path.join(work, 'node_modules', from), { recursive: true, filter });
copy('mediabunny', f => !/[\\/](src|modules|node_modules)$|\.cjs$|[\\/]mediabunny\.mjs$|\.d\.ts$/.test(f));
copy('@mediabunny', f => !/[\\/](src|modules)$|\.js$|encoder\.mjs$|\.d\.ts$/.test(f));
copy('@fontsource', f => !/\.woff$/.test(f));
// Speech recognition: its libraries with everything they need, and the Windows build of the engine.
const engine = 'sherpa-onnx-win-x64', done = new Set();
(function add(names) {
  // "bare" packages serve another JavaScript runtime.
  for (const name of names.filter(n => !done.has(n) && !/^(bare-.*|teex)$/.test(n))) { done.add(name); copy(name, f => !/[\\/](test|bench|prebuilds)$/.test(f)); add(Object.keys(read(`node_modules/${name}/package.json`).dependencies || {})); }
})(['sherpa-onnx-node', 'tar-stream', 'unbzip2-stream']);
if (fs.existsSync(path.join(root, 'node_modules', engine))) copy(engine);
else {
  // npm installs only the engine of the system it runs on.
  const file = execFileSync('npm', ['pack', `${engine}@${read('node_modules/sherpa-onnx-node/package.json').version}`, '--silent', '--pack-destination', work], { encoding: 'utf8' }).trim();
  fs.mkdirSync(path.join(work, 'node_modules', engine));
  execFileSync('tar', ['-xzf', path.join(work, file), '-C', path.join(work, 'node_modules', engine), '--strip-components=1']);
}

const zip = path.join(work, 'bundle.zip');
if (process.platform === 'win32') execFileSync('tar', ['-a', '-cf', zip, '-C', work, 'runtime', 'node_modules']);
else execFileSync('zip', ['-qr', zip, 'runtime', 'node_modules'], { cwd: work });
const data = fs.readFileSync(zip), parts = [];
fs.mkdirSync(path.join(out, 'setup'));
for (let i = 0; i * PART < data.length; i++) {
  parts.push(`setup\\part-${String(i + 1).padStart(2, '0')}`);
  fs.writeFileSync(path.join(out, ...parts[i].split('\\')), data.subarray(i * PART, (i + 1) * PART));
}

fs.cpSync(path.join(root, 'app'), path.join(out, 'src', 'app'), { recursive: true });
fs.cpSync(path.join(root, 'electron'), path.join(out, 'src', 'electron'), { recursive: true });
const { name, productName, version: appVersion, main, type } = read('package.json');
fs.writeFileSync(path.join(out, 'src', 'package.json'), JSON.stringify({ name, productName, version: appVersion, main, type }, null, 2));

const lines = text => text.trim().split('\n').join('\r\n') + '\r\n';
fs.writeFileSync(path.join(out, 'ESCUT Debug.cmd'), lines(`
@echo off
setlocal
cd /d "%~dp0"
if exist "runtime\\electron.exe" if exist "src\\node_modules" goto run
echo Preparing ESCUT Debug. This happens only once and takes about a minute.
for %%f in (${parts.join(' ')}) do if not exist "%%f" goto missing
if exist unpack rd /s /q unpack
mkdir unpack
copy /b ${parts.join('+')} setup\\bundle.zip >nul || goto failed
certutil -hashfile setup\\bundle.zip SHA256 | findstr /i ${createHash('sha256').update(data).digest('hex')} >nul || goto failed
"%SystemRoot%\\System32\\tar.exe" -xf setup\\bundle.zip -C unpack || goto failed
if exist runtime rd /s /q runtime
if exist "src\\node_modules" rd /s /q "src\\node_modules"
move unpack\\node_modules src\\node_modules >nul || goto failed
move unpack\\runtime runtime >nul || goto failed
rd /s /q unpack
rd /s /q setup
:run
set "ESCUT_DEBUG=1"
set "ESCUT_USER_DATA=%~dp0data"
start "" "%~dp0runtime\\electron.exe" "%~dp0src"
exit /b 0
:missing
echo Some setup files are missing. The folder has not been copied completely.
if not defined CI pause
exit /b 1
:failed
echo Could not unpack ESCUT Debug. Check free disk space and start this file again.
if not defined CI pause
exit /b 1
`));
fs.rmSync(work, { recursive: true, force: true });
console.log(`${out}: ${parts.length} parts, ${Math.round(data.length / 1048576)} MB`);
