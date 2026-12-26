// Speech recognition in its own process: a heavy model never slows the window down, and a crash never closes it.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { net } = require('electron');

const BASE = process.env.ESCUT_SPEECH_BASE || 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models';
const MODELS = {
  ru: 'sherpa-onnx-nemo-transducer-punct-giga-am-v3-russian-2025-12-16',
  auto: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8'
};
const RATE = 16000, WINDOW = 512;
const send = message => process.parentPort.postMessage(message);

async function download(url, onBytes) {
  const response = await net.fetch(url).catch(() => null);
  if (!response) throw new Error('Could not download the speech model. Check the internet connection and try again.');
  if (!response.ok) throw new Error(`Could not download the speech model (error ${response.status}).`);
  const total = Number(response.headers.get('content-length')) || 0;
  let got = 0;
  const body = Readable.fromWeb(response.body);
  body.on('data', chunk => { got += chunk.length; onBytes(got, total); });
  return body;
}

/** Fetch and unpack a model once. It only gets its final name when it is complete. */
async function ensureModel(language, root) {
  const name = MODELS[language], dir = path.join(root, name), vad = path.join(root, 'silero_vad.onnx');
  fs.mkdirSync(root, { recursive: true });
  if (!fs.existsSync(vad)) {
    await pipeline(await download(`${BASE}/silero_vad.onnx`, () => {}), fs.createWriteStream(`${vad}.part`));
    fs.renameSync(`${vad}.part`, vad);
  }
  if (!fs.existsSync(dir)) {
    const part = `${dir}.part`, extract = require('tar-stream').extract();
    fs.rmSync(part, { recursive: true, force: true });
    fs.mkdirSync(part);
    extract.on('entry', (header, stream, next) => {
      // Flat file names only, so an archive can never write outside its folder.
      const file = path.basename(header.name);
      const wanted = header.type === 'file' && !header.name.includes('test_wavs') && /^[\w.-]+$/.test(file) && !file.startsWith('.');
      if (!wanted) { stream.on('end', next); stream.resume(); return; }
      pipeline(stream, fs.createWriteStream(path.join(part, file))).then(() => next(), next);
    });
    let last = 0;
    const body = await download(`${BASE}/${name}.tar.bz2`, (got, total) => {
      if (Date.now() - last > 200) { last = Date.now(); send({ type: 'progress', stage: 'download', got, total }); }
    });
    await pipeline(body, require('unbzip2-stream')(), extract);
    fs.renameSync(part, dir);
  }
  return { dir, vad };
}

function pick(dir, kind) {
  const files = fs.readdirSync(dir).filter(f => f.startsWith(kind) && f.endsWith('.onnx'));
  const file = files.find(f => f.includes('int8')) || files[0];
  if (!file) throw new Error('The speech model is incomplete. Delete the models folder and try again.');
  return path.join(dir, file);
}

let recognizer, vad, rest = new Float32Array(0);
const segments = [];

async function open({ language, root }) {
  const model = await ensureModel(language, root);
  send({ type: 'progress', stage: 'load' });
  const sherpa = require('sherpa-onnx-node');
  recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: pick(model.dir, 'encoder'), decoder: pick(model.dir, 'decoder'), joiner: pick(model.dir, 'joiner') },
      tokens: path.join(model.dir, 'tokens.txt'), modelType: 'nemo_transducer', provider: 'cpu',
      numThreads: Math.max(1, Math.min(6, os.availableParallelism() - 1))
    }
  });
  vad = new sherpa.Vad({
    sileroVad: { model: model.vad, threshold: 0.45, minSpeechDuration: 0.2, minSilenceDuration: 0.35, maxSpeechDuration: 18, windowSize: WINDOW },
    sampleRate: RATE, numThreads: 1
  }, 60);
  send({ type: 'ready' });
}

function drain() {
  while (!vad.isEmpty()) {
    // Electron does not allow buffers that point into native memory, hence "false".
    const { samples, start } = vad.front(false);
    vad.pop();
    const stream = recognizer.createStream();
    stream.acceptWaveform({ samples, sampleRate: RATE });
    recognizer.decode(stream);
    const { tokens, timestamps } = recognizer.getResult(stream);
    if (tokens.length) segments.push({ start: start / RATE, end: (start + samples.length) / RATE, tokens: [...tokens], times: [...timestamps] });
  }
}

function listen(samples) {
  const all = new Float32Array(rest.length + samples.length);
  all.set(rest);
  all.set(samples, rest.length);
  let i = 0;
  for (; i + WINDOW <= all.length; i += WINDOW) { vad.acceptWaveform(all.slice(i, i + WINDOW)); drain(); }
  rest = all.slice(i);
}

process.parentPort.on('message', async ({ data }) => {
  try {
    if (data.type === 'open') await open(data);
    if (data.type === 'audio') { listen(data.samples); send({ type: 'heard' }); }
    if (data.type === 'finish') { vad.flush(); drain(); send({ type: 'result', segments }); }
  } catch (e) {
    send({ type: 'error', message: e.message });
  }
});
