// Preview playback. The audio clock is the master; video elements follow it.
import { clamp, duration, end, isActive } from './timeline.js';
import { assets, findMedia, RATE, sceneFrame } from './media.js';
import { drawFrame } from './render.js';
import { schedule } from './mixer.js';

export class Player {
  constructor(canvas, getProject) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false });
    this.getProject = getProject;
    this.time = 0;
    this.playing = false;
    this.videos = new Map();
    this.nodes = [];
    this.onTime = () => {};
    this.onState = () => {};
    this.source = this.source.bind(this);
    this.tick = this.tick.bind(this);
  }

  get audio() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  setVolume(v) { this.audio; this.master.gain.value = v; }

  resize(w, h) {
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w; this.canvas.height = h;
    this.draw();
  }

  /** The <video> for a clip. Each clip has its own, so cuts within one file play without a seek. */
  video(c) {
    let v = this.videos.get(c.id);
    const m = findMedia(this.getProject(), c.mediaId);
    if (!v && m?.url && !assets(m.id).error) {
      v = document.createElement('video');
      v.muted = true; v.preload = 'auto'; v.src = m.url; v.preservesPitch = false;
      v.addEventListener('seeked', () => { if (!this.playing) this.requestDraw(); });
      v.addEventListener('loadeddata', () => this.requestDraw());
      this.videos.set(c.id, v);
    }
    return v;
  }

  source(c, time, W, H) {
    const m = findMedia(this.getProject(), c.mediaId);
    if (!m) return null;
    if (m.kind === 'scene') return sceneFrame(m.id, time, W, H, c.id);
    if (m.kind === 'image') { const image = assets(m.id).image; return image ? { image, w: image.width, h: image.height } : null; }
    if (m.kind !== 'video') return null;
    const v = this.video(c);
    return v?.readyState >= 2 ? { image: v, w: v.videoWidth, h: v.videoHeight } : null;
  }

  sync() {
    const p = this.getProject(), t = this.time, live = new Set();
    for (const c of p.clips) {
      if (c.type !== 'media' || findMedia(p, c.mediaId)?.kind !== 'video') continue;
      const active = isActive(c, t), soon = c.start > t && c.start - t < 2, recent = t >= end(c) && t - end(c) < 1;
      if (!active && !soon && !recent) continue;
      live.add(c.id);
      const v = this.video(c);
      if (!v || v.readyState < 1) continue;
      const want = clamp(c.in + (active ? t - c.start : 0) * c.speed, 0, Math.max(0, v.duration - 0.02));
      if (this.playing && active) {
        v.playbackRate = clamp(c.speed, 0.1, 16);
        const drift = Math.abs(v.currentTime - want);
        if (v.paused) { if (drift > 0.04) v.currentTime = want; v.play().catch(() => {}); }
        else if (drift > 0.18 && !v.seeking) v.currentTime = want;
      } else {
        if (!v.paused) v.pause();
        if (!recent && Math.abs(v.currentTime - want) > 0.008 && !v.seeking) v.currentTime = want;
        else if (!recent && v.seeking) v.addEventListener('seeked', () => this.requestDraw(true), { once: true });
      }
    }
    for (const [id, v] of this.videos) if (!live.has(id)) { v.pause(); v.removeAttribute('src'); v.load(); this.videos.delete(id); }
  }

  draw() { drawFrame(this.g, this.getProject(), this.time, this.canvas.width, this.canvas.height, this.source); }

  requestDraw(resync) {
    this.resync ||= resync;
    if (this.queued) return;
    this.queued = requestAnimationFrame(() => {
      this.queued = null;
      if (this.resync) { this.resync = false; this.sync(); }
      this.draw();
    });
  }

  seek(t) {
    this.time = clamp(t, 0, Math.max(0, duration(this.getProject())));
    if (this.playing) this.restart();
    this.sync();
    this.requestDraw();
    this.onTime(this.time);
  }

  /** Call after any edit. */
  refresh() {
    if (!this.open) this.time = Math.min(this.time, duration(this.getProject()));
    if (this.playing) this.restart();
    this.sync();
    this.requestDraw();
  }

  stopNodes() { for (const n of this.nodes) try { n.stop(); n.disconnect(); } catch { /* already ended */ } this.nodes = []; }

  restart() {
    this.stopNodes();
    this.epoch = this.audio.currentTime + 0.03;
    this.from = this.time;
    this.nodes = this.silent ? [] : schedule(this.ctx, this.master, this.getProject(), this.time, this.epoch);
  }

  /** `open` keeps going after the end of the project, for recording. `silent` plays the picture only. */
  async play({ open = false, silent = false } = {}) {
    const total = duration(this.getProject());
    if (this.playing || !total && !open) return;
    if (this.time >= total - 0.05 && !open) this.time = 0;
    this.open = open;
    this.silent = silent;
    await this.audio.resume();
    this.playing = true;
    this.restart();
    this.sync();
    this.onState(true);
    requestAnimationFrame(this.tick);
  }

  pause() {
    if (!this.playing) return;
    this.playing = this.open = this.silent = false;
    this.stopNodes();
    this.sync();
    this.requestDraw();
    this.onState(false);
  }

  toggle() { return this.playing ? this.pause() : this.play(); }

  tick() {
    if (!this.playing) return;
    const total = duration(this.getProject());
    this.time = Math.max(this.time, this.from + this.ctx.currentTime - this.epoch);
    if (this.time >= total && !this.open) { this.time = total; this.pause(); this.onTime(this.time); return; }
    this.sync();
    this.draw();
    this.onTime(this.time);
    requestAnimationFrame(this.tick);
  }
}
