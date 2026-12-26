import path from 'node:path';

const MEDIA = {
  video: ['mp4', 'm4v', 'mov', 'webm', 'mkv'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac']
};

const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', woff2: 'font/woff2', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac'
};

export const extension = file => path.extname(file).slice(1).toLowerCase();
export const mimeFor = file => MIME[extension(file)] || 'application/octet-stream';
export const mediaExtensions = Object.values(MEDIA).flat();

export function mediaKind(file) {
  const ext = extension(file);
  return Object.keys(MEDIA).find(kind => MEDIA[kind].includes(ext)) || null;
}

/** Parse a single-range HTTP Range header. Returns null for "send everything", false for "not satisfiable". */
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null;
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? false : { start, end };
}

/** Resolve a URL path inside root, or null when it would escape it. */
export function resolveInside(root, urlPath) {
  let clean;
  try { clean = decodeURIComponent(urlPath); } catch { return null; }
  if (clean.includes('\0')) return null;
  const full = path.resolve(root, '.' + path.sep + clean);
  const rel = path.relative(root, full);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? full : null;
}

/** Header of a 16-bit mono WAV file with `size` bytes of sound. */
export function wavHeader(rate, size) {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0); b.writeUInt32LE(36 + size, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(size, 40);
  return b;
}
