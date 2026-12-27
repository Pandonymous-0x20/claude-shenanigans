'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

const TYPES = {
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.opus': 'audio/ogg',
};

function listLibrary(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const items = [];
  for (const name of names) {
    const ext = path.extname(name).toLowerCase();
    // "titel.f137.mp4" sind Zwischendateien laufender Downloads.
    if (!TYPES[ext] || /\.(temp|f\d+[\w-]*)\.\w+$/.test(name)) continue;
    let stat;
    try {
      stat = fs.statSync(path.join(dir, name));
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    items.push({
      name,
      title: path.basename(name, path.extname(name)).replace(/ \[[^\]]+\]$/, ''),
      audio: TYPES[ext].startsWith('audio/'),
      size: stat.size,
      time: stat.mtimeMs,
    });
  }
  return items.sort((a, b) => b.time - a.time);
}

/** Pfad einer Bibliotheksdatei; null, wenn der Name aus dem Ordner herausführt. */
function libraryFile(dir, name) {
  if (typeof name !== 'string' || !name || path.basename(name) !== name) return null;
  const file = path.join(dir, name);
  return TYPES[path.extname(name).toLowerCase()] && fs.existsSync(file) ? file : null;
}

/** Wertet einen Range-Header aus: Bereich, null (keiner) oder false (ungültig). */
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start < size && start <= end ? { start, end } : false;
}

/** Liefert eine Datei an den Player; Bereiche sind fürs Spulen nötig. */
function serveFile(file, rangeHeader) {
  const { size } = fs.statSync(file);
  const range = parseRange(rangeHeader, size);
  if (range === false) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const { start, end } = range || { start: 0, end: size - 1 };
  const headers = {
    'Content-Type': TYPES[path.extname(file).toLowerCase()],
    'Content-Length': String(size === 0 ? 0 : end - start + 1),
    'Accept-Ranges': 'bytes',
  };
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  const body = size === 0 ? null : Readable.toWeb(fs.createReadStream(file, { start, end }));
  return new Response(body, { status: range ? 206 : 200, headers });
}

module.exports = { listLibrary, libraryFile, parseRange, serveFile };
