// Renders the project frame by frame and writes it straight to disk.
import * as MB from 'mediabunny';
import { duration, isActive } from './timeline.js';
import { assets, findMedia, loadBuiltins, openInput, RATE, sceneFrame } from './media.js';
import { drawFrame, fontOf } from './render.js';
import { schedule } from './mixer.js';

const AUDIO_CHUNK = 5;
export const even = n => Math.max(2, Math.round(n / 2) * 2);

export function outputSize(p, shortSide) {
  const k = shortSide / Math.min(p.w, p.h);
  return { w: even(p.w * k), h: even(p.h * k) };
}

/** Bits per second for H.264 at a quality level of 1 (small) to 3 (high). */
export const bitrateFor = (w, h, fps, level) => Math.round(w * h * fps * [0.05, 0.09, 0.16][level - 1]);

/** Not every system has an AAC encoder, and MP4 files with other sound do not play everywhere. */
async function ensureAac() {
  if (await MB.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 })) return;
  const { registerAacEncoder } = await import('/vendor/@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.min.mjs');
  registerAacEncoder();
}

async function chooseCodecs(w, h, bitrate) {
  await ensureAac().catch(() => {});
  for (const [ext, Format, codecs] of [['mp4', MB.Mp4OutputFormat, ['avc', 'hevc', 'vp9', 'av1']], ['webm', MB.WebMOutputFormat, ['vp9', 'vp8']]]) {
    const video = await MB.getFirstEncodableVideoCodec(codecs, { width: w, height: h, bitrate });
    if (!video) continue;
    const audio = await MB.getFirstEncodableAudioCodec(ext === 'mp4' ? ['aac', 'opus', 'mp3'] : ['opus'], { numberOfChannels: 2, sampleRate: RATE, bitrate: 192000 });
    return { ext, format: new Format({ fastStart: false }), video, audio };
  }
  throw new Error('This computer has no video encoder for that size. Try a lower resolution.');
}

/** Exact frames from a video file, one decoder per clip. */
async function frameReader(p, c, times) {
  const m = findMedia(p, c.mediaId), input = openInput(m.url), track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) { input.dispose?.(); throw new Error(`"${m.name}" uses a video format this computer cannot decode.`); }
  const first = await track.getFirstTimestamp();
  const config = await track.getDecoderConfig();
  if (!config.colorSpace?.matrix && await track.getDisplayHeight() < 720) {
    // Standard-definition files without color information are BT.601. The preview already assumes so.
    const colorSpace = { primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m', fullRange: false };
    track.getDecoderConfig = async () => ({ ...config, colorSpace });
  }
  const sink = new MB.CanvasSink(track, { poolSize: 2 });
  const frames = sink.canvasesAtTimestamps(times.map(t => Math.max(first, c.in + Math.max(0, t - c.start) * c.speed)));
  return {
    left: times.length, last: null,
    async next() {
      const { value } = await frames.next();
      if (value) this.last = { image: value.canvas, w: value.canvas.width, h: value.canvas.height };
      this.left--;
    },
    async close() { await frames.return?.(); input.dispose?.(); }
  };
}

/**
 * @param options  { shortSide, fps, level }
 * @param hooks    { open(ext) => {write(data, position)} | null, progress(0..1), signal }
 * @returns details of what was written, or null when no file was chosen
 */
export async function exportVideo(p, options, { open, progress, signal }) {
  const total = duration(p);
  if (!total) throw new Error('Add a clip to the timeline first.');
  const missing = p.clips.map(c => findMedia(p, c.mediaId)).find(m => m && assets(m.id).error);
  if (missing) throw new Error(`"${missing.name}" is missing or cannot be read. Relink or remove it first.`);

  const { fps, level } = options, { w, h } = outputSize(p, options.shortSide), bitrate = bitrateFor(w, h, fps, level);
  const codecs = await chooseCodecs(w, h, bitrate);
  const file = await open(codecs.ext);
  if (!file) return null;

  await loadBuiltins(p);
  await Promise.all(p.clips.filter(c => c.text).map(c => document.fonts.load(fontOf(c.text), c.text.value)));

  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d', { alpha: false });
  const output = new MB.Output({
    format: codecs.format,
    target: new MB.StreamTarget(new WritableStream({ write: chunk => file.write(chunk.data, chunk.position) }), { chunked: true, chunkSize: 4 * 1024 * 1024 })
  });
  const video = new MB.CanvasSource(canvas, { codec: codecs.video, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: fps });
  const sound = codecs.audio && p.clips.some(c => assets(c.mediaId).audio) ? new MB.AudioBufferSource({ codec: codecs.audio, bitrate: 192000 }) : null;
  if (sound) output.addAudioTrack(sound);

  const count = Math.max(1, Math.round(total * fps)), readers = new Map();
  const timesOf = new Map();
  for (const c of p.clips) {
    if (c.type !== 'media' || findMedia(p, c.mediaId)?.kind !== 'video' || p.tracks.find(t => t.id === c.track)?.hide) continue;
    const times = [];
    for (let i = Math.max(0, Math.floor(c.start * fps) - 1); i < count; i++) {
      if (isActive(c, i / fps)) times.push(i / fps); else if (times.length) break;
    }
    if (times.length) timesOf.set(c.id, times);
  }

  const source = (c, time, W, H) => {
    const m = findMedia(p, c.mediaId);
    if (m?.kind === 'scene') return sceneFrame(m.id, time, W, H, 'export' + c.id);
    if (m?.kind === 'image') { const image = assets(m.id).image; return { image, w: image.width, h: image.height }; }
    return readers.get(c.id)?.last || null;
  };

  const stopIfAsked = () => { if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError'); };
  try {
    await output.start();
    let mixed = 0;
    for (let i = 0; i < count; i++) {
      stopIfAsked();
      const t = i / fps;
      while (sound && mixed < total && mixed <= t) {
        const length = Math.min(AUDIO_CHUNK, total - mixed);
        const ctx = new OfflineAudioContext(2, Math.max(1, Math.round(length * RATE)), RATE);
        schedule(ctx, ctx.destination, p, mixed, 0, length);
        await sound.add(await ctx.startRendering());
        mixed += AUDIO_CHUNK;
      }
      for (const c of p.clips) {
        if (!timesOf.has(c.id) || !isActive(c, t)) continue;
        if (!readers.has(c.id)) readers.set(c.id, await frameReader(p, c, timesOf.get(c.id)));
        await readers.get(c.id).next();
      }
      drawFrame(g, p, t, w, h, source);
      await video.add(t, 1 / fps);
      for (const [id, r] of readers) if (r.left <= 0) { await r.close(); readers.delete(id); timesOf.delete(id); }
      if (i % 3 === 0) { progress((i + 1) / count); await new Promise(r => setTimeout(r)); }
    }
    stopIfAsked();
    await output.finalize();
    progress(1);
    return { w, h, fps, seconds: total, ext: codecs.ext, video: codecs.video, audio: sound ? codecs.audio : null };
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    for (const r of readers.values()) await r.close().catch(() => {});
  }
}
