// Automatic captions: mixes the voice down and hands it to the recogniser in the desktop process.
import { captionLines, duration, wordsFrom } from './timeline.js';
import { assets, loadBuiltins } from './media.js';
import { schedule } from './mixer.js';

const { desktop } = window;
const RATE = 16000, CHUNK = 20;
const names = 'English, Ukrainian, Bulgarian, Croatian, Czech, Danish, Dutch, Estonian, Finnish, French, German, Greek, Hungarian, Italian, Latvian, Lithuanian, Maltese, Polish, Portuguese, Romanian, Slovak, Slovenian, Spanish, Swedish';
/** `late`: measured delay between the sound of a word and the time the model reports, in seconds. Russian has its own, more accurate model. The other one covers the rest and finds the language itself. */
export const MODELS = { ru: { size: 170, late: 0.05 }, auto: { size: 490, late: 0 } };
export const LANGUAGES = [{ id: 'Russian', model: 'ru' }, ...[...names.split(', '), 'Several languages'].map(id => ({ id, model: 'auto' }))];

const cancelled = () => new DOMException('Cancelled', 'AbortError');

/** Built-in music never holds speech, so it is left out. */
export const voiceClips = p => p.clips.filter(c => c.type === 'media' && c.volume > 0 && !c.mediaId.startsWith('sound:') && assets(c.mediaId).audio && !p.tracks.find(t => t.id === c.track)?.mute);

/** @returns caption lines [{start, end, text}] in timeline time */
export async function recognise(p, { model, clips, maxChars }, { progress, signal }) {
  await loadBuiltins(p);
  const voice = { ...p, clips }, total = duration(voice), from = Math.min(...clips.map(c => c.start)), stop = () => desktop.speechCancel();
  signal.addEventListener('abort', stop);
  desktop.onSpeechProgress(m => progress(m.stage, m.total ? m.got / m.total : 0));
  try {
    await desktop.speechOpen(model);
    for (let t = from; t < total; t += CHUNK) {
      if (signal.aborted) throw cancelled();
      const ctx = new OfflineAudioContext(1, Math.ceil(Math.min(CHUNK, total - t) * RATE), RATE);
      schedule(ctx, ctx.destination, voice, t, 0, CHUNK);
      await desktop.speechHear((await ctx.startRendering()).getChannelData(0));
      progress('listen', Math.min(1, (t + CHUNK - from) / (total - from)));
    }
    const segments = await desktop.speechFinish();
    const words = wordsFrom(segments, MODELS[model].late).map(w => ({ ...w, start: w.start + from, end: w.end + from }));
    return captionLines(words, { maxChars });
  } catch (e) {
    if (signal.aborted) throw cancelled();
    throw e;
  } finally {
    signal.removeEventListener('abort', stop);
    desktop.speechCancel();
  }
}
