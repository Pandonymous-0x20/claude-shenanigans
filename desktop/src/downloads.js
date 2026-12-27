'use strict';
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const readline = require('node:readline');

const QUALITIES = {
  best: { label: 'Beste Qualität', args: ['-S', 'res,ext:mp4:m4a'] },
  1080: { label: '1080p', args: ['-S', 'res:1080,vcodec:h264,acodec:aac'] },
  720: { label: '720p', args: ['-S', 'res:720,vcodec:h264,acodec:aac'] },
  480: { label: '480p', args: ['-S', 'res:480,vcodec:h264,acodec:aac'] },
  audio: { label: 'Nur Ton (MP3)', args: ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '0'] },
};

function buildArgs({ url, quality, dir, ffmpeg, node }) {
  return [
    '--ignore-config', '--no-playlist', '--encoding', 'utf-8', '--color', 'never',
    '--windows-filenames', '--no-mtime', '--newline', '--progress', '--no-simulate',
    '--progress-template',
    'download:@P|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s|%(progress.speed)s',
    '--print', 'before_dl:@T|%(title)s',
    '--print', 'after_move:@F|%(filepath)s',
    '--js-runtimes', `node:${node}`,
    '--ffmpeg-location', ffmpeg,
    '--merge-output-format', 'mp4',
    '-P', dir, '-o', '%(title).150B [%(id)s].%(ext)s',
    ...QUALITIES[quality].args,
    '--', url,
  ];
}

function parseLine(line) {
  const kind = line.slice(0, 3);
  const rest = line.slice(3);
  if (kind === '@T|') return { title: rest };
  if (kind === '@F|') return { file: rest };
  if (kind === '@P|') {
    const [done, total, speed] = rest.split('|').map(Number);
    return {
      progress: total > 0 ? Math.min(1, done / total) : null,
      speed: Number.isFinite(speed) ? speed : null,
    };
  }
  return null;
}

function killTree(child) {
  if (process.platform === 'win32') {
    // yt-dlp.exe startet sich selbst als Kindprozess, kill() träfe nur den ersten.
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    child.kill('SIGTERM');
  }
}

/** Startet Downloads und meldet jede Änderung über das Ereignis "change". */
class Downloads extends EventEmitter {
  constructor({ tools, dir, node }) {
    super();
    Object.assign(this, { tools, dir, node });
    this.items = [];
    this.children = new Map();
    this.nextId = 1;
  }

  update(item, changes) {
    Object.assign(item, changes);
    this.emit('change');
  }

  async start(url, quality) {
    if (!QUALITIES[quality]) throw new Error('Unbekannte Qualität');
    const item = {
      id: this.nextId++, url, quality, title: url,
      status: 'preparing', progress: null, speed: null, file: null, error: null,
    };
    this.items.unshift(item);
    this.emit('change');
    try {
      const { ytdlp, ffmpeg } = await this.tools();
      if (item.status === 'canceled') return item;
      await this.run(item, ytdlp, buildArgs({ url, quality, dir: this.dir(), ffmpeg, node: this.node }));
    } catch (err) {
      if (item.status !== 'canceled') this.update(item, { status: 'error', error: err.message });
    }
    return item;
  }

  run(item, ytdlp, args) {
    return new Promise((resolve, reject) => {
      const child = spawn(ytdlp, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        // Damit dient die Electron-Datei yt-dlp als Node-Laufzeit.
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      });
      this.children.set(item.id, child);
      this.update(item, { status: 'running' });

      let error = '';
      readline.createInterface({ input: child.stdout }).on('line', (line) => {
        const changes = parseLine(line);
        if (changes) this.update(item, changes);
      });
      readline.createInterface({ input: child.stderr }).on('line', (line) => {
        if (line.startsWith('ERROR:')) error = line.slice(6).trim();
      });
      child.on('error', reject);
      child.on('close', (code) => {
        this.children.delete(item.id);
        if (item.status === 'canceled') return resolve();
        if (code !== 0 || !item.file) {
          return reject(new Error(error || `yt-dlp wurde mit Code ${code} beendet`));
        }
        this.update(item, { status: 'done', progress: 1 });
        resolve();
      });
    });
  }

  cancel(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item || !['preparing', 'running'].includes(item.status)) return;
    this.update(item, { status: 'canceled' });
    const child = this.children.get(id);
    if (child) killTree(child);
  }

  dismiss(id) {
    this.items = this.items.filter((i) => i.id !== id || ['preparing', 'running'].includes(i.status));
    this.emit('change');
  }

  cancelAll() {
    for (const id of [...this.children.keys()]) this.cancel(id);
  }
}

module.exports = { Downloads, QUALITIES, buildArgs, parseLine };
