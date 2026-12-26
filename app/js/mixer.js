// Schedules every audible clip on an audio context. Used live by the player and offline by the exporter.
import { end, gainAt, gainPoints, mainClips, overlap } from './timeline.js';
import { assets } from './media.js';

/**
 * Play the project from timeline second `from` for `length` seconds, starting at context time `when`.
 * Returns the started nodes so they can be stopped.
 */
export function schedule(ctx, out, p, from, when, length = Infinity) {
  const nodes = [], main = mainClips(p);
  for (const c of p.clips) {
    const track = p.tracks.find(t => t.id === c.track), audio = c.type === 'media' && assets(c.mediaId).audio;
    if (!audio || !track || track.mute || c.volume <= 0) continue;
    const a = Math.max(from, c.start), b = Math.min(from + length, end(c));
    if (b <= a) continue;
    const i = main.indexOf(c), pts = i < 0 ? gainPoints(c) : gainPoints(c, overlap(main[i - 1], c), overlap(c, main[i + 1]));
    const gain = ctx.createGain(), node = ctx.createBufferSource(), at = t => when + t - from;
    gain.gain.setValueAtTime(gainAt(pts, a - c.start), at(a));
    for (const [t, v] of pts) if (c.start + t > a) gain.gain.linearRampToValueAtTime(v, at(c.start + t));
    node.buffer = audio;
    node.playbackRate.value = c.speed;
    node.connect(gain).connect(out);
    node.start(at(a), c.in + (a - c.start) * c.speed, (b - a) * c.speed);
    nodes.push(node);
  }
  return nodes;
}
