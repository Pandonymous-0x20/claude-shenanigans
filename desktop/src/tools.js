'use strict';
// Lädt yt-dlp und FFmpeg beim ersten Download und hält yt-dlp aktuell.
// YouTube ändert sich oft, eine fest eingebaute Version wäre schnell veraltet.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');

const YTDLP = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
const FFMPEG = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/';
const UPDATE_INTERVAL = 3 * 24 * 60 * 60 * 1000;

const PLATFORMS = {
  win32: {
    ytdlp: 'yt-dlp.exe',
    ffmpeg: 'ffmpeg-win32-x64.gz',
    ffmpegSha: '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77',
    ext: '.exe',
  },
  linux: {
    ytdlp: 'yt-dlp_linux',
    ffmpeg: 'ffmpeg-linux-x64.gz',
    ffmpegSha: 'bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa',
    ext: '',
  },
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

async function get(fetch, url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${path.basename(url)}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function install(file, data) {
  const tmp = file + '.neu';
  fs.writeFileSync(tmp, data, { mode: 0o755 });
  fs.renameSync(tmp, file);
}

function verify(name, data, expected) {
  if (sha256(data) !== expected) throw new Error(`Prüfsumme von ${name} stimmt nicht`);
}

async function updateYtdlp(fetch, file, asset) {
  const sums = (await get(fetch, YTDLP + 'SHA2-256SUMS')).toString();
  const line = sums.split('\n').find((l) => l.trim().split(/\s+/)[1] === asset);
  if (!line) throw new Error(`Keine Prüfsumme für ${asset} gefunden`);
  const expected = line.trim().split(/\s+/)[0];
  if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === expected) {
    fs.utimesSync(file, new Date(), new Date());
    return;
  }
  const data = await get(fetch, YTDLP + asset);
  verify(asset, data, expected);
  install(file, data);
}

async function prepare(dir, fetch, platform) {
  const p = PLATFORMS[platform];
  if (!p) throw new Error('Downloads werden auf diesem System nicht unterstützt');
  fs.mkdirSync(dir, { recursive: true });
  const ytdlp = path.join(dir, 'yt-dlp' + p.ext);
  const ffmpeg = path.join(dir, 'ffmpeg' + p.ext);

  const installFfmpeg = async () => {
    if (fs.existsSync(ffmpeg)) return;
    const data = await get(fetch, FFMPEG + p.ffmpeg);
    verify('FFmpeg', data, p.ffmpegSha);
    install(ffmpeg, zlib.gunzipSync(data));
  };
  const installYtdlp = async () => {
    const exists = fs.existsSync(ytdlp);
    if (exists && Date.now() - fs.statSync(ytdlp).mtimeMs < UPDATE_INTERVAL) return;
    try {
      await updateYtdlp(fetch, ytdlp, p.ytdlp);
    } catch (err) {
      // Ein fehlgeschlagenes Update darf eine vorhandene Version nicht blockieren.
      if (!exists) throw err;
      console.warn('yt-dlp-Update fehlgeschlagen:', err.message);
    }
  };
  await Promise.all([installFfmpeg(), installYtdlp()]);
  return { ytdlp, ffmpeg };
}

let pending = null;
/** Gleichzeitige Downloads teilen sich eine Vorbereitung. */
function ensureTools(dir, fetch, platform = process.platform) {
  pending ??= prepare(dir, fetch, platform).finally(() => { pending = null; });
  return pending;
}

module.exports = { ensureTools };
