'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { isAdRequest } = require('../src/blocker');
const { adblockScript } = require('../src/shared');
const { videoId, downloadUrl, staysInApp } = require('../src/urls');
const { parseLine, buildArgs } = require('../src/downloads');
const { listLibrary, libraryFile, parseRange, serveFile } = require('../src/library');

test('Netzwerkfilter blockt Werbung, nicht Videos', () => {
  for (const url of [
    'https://googleads.g.doubleclick.net/pagead/id',
    'https://www.youtube.com/pagead/viewthroughconversion/1/',
    'https://www.youtube.com/api/stats/ads?ver=2',
  ]) assert.equal(isAdRequest(url), true, url);
  for (const url of [
    'https://rr1---sn-4g5e6nz7.googlevideo.com/videoplayback?id=1',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/api/stats/watchtime',
    'https://notdoubleclick.net/',
    'kein link',
  ]) assert.equal(isAdRequest(url), false, url);
});

test('Seitenskript entfernt Werbeeinträge und lässt den Rest stehen', async () => {
  const context = vm.createContext({ setInterval() {}, Response, document: { addEventListener() {} } });
  vm.runInContext('var window = globalThis;', context);
  vm.runInContext(adblockScript, context);
  const run = (code) => JSON.stringify(vm.runInContext(code, context));
  assert.equal(run(`JSON.parse('{"adPlacements":[1],"adSlots":[1],"videoDetails":{"a":1}}')`), '{"videoDetails":{"a":1}}');
  assert.equal(run(`JSON.parse('{"playerResponse":{"playerAds":[1],"b":2}}')`), '{"playerResponse":{"b":2}}');
  assert.equal(run(`JSON.parse('[{"playerResponse":{"adSlots":[1]}},null,3]')`), '[{"playerResponse":{}},null,3]');
  assert.equal(run(`JSON.parse('null')`), 'null');
  assert.equal(run(`var ytInitialPlayerResponse = {adPlacements: [1], c: 3}; ytInitialPlayerResponse`), '{"c":3}');
  assert.deepEqual(await new Response('{"adSlots":[1],"d":4}').json(), { d: 4 });
});

test('Links werden erkannt', () => {
  const id = 'dQw4w9WgXcQ';
  for (const url of [
    `https://www.youtube.com/watch?v=${id}&list=PL1`, `https://youtu.be/${id}?t=3`,
    `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/live/${id}`,
  ]) assert.equal(videoId(url), id, url);
  assert.equal(videoId('https://www.youtube.com/'), null);
  assert.equal(videoId(`https://evil.com/watch?v=${id}`), null);
  assert.equal(downloadUrl(` ${id} `), `https://www.youtube.com/watch?v=${id}`);
  assert.equal(downloadUrl('file:///etc/passwd'), null);
  assert.equal(downloadUrl('--exec=calc'), null);
  assert.equal(staysInApp('https://www.youtube.com/feed'), true);
  assert.equal(staysInApp('https://www.youtube.com/redirect?q=x'), false);
  assert.equal(staysInApp('https://youtube.com.evil.com/'), false);
  assert.equal(staysInApp('https://accounts.google.com/x'), true);
  assert.equal(staysInApp('https://www.google.com/sorry/index?continue=x'), true);
  assert.equal(staysInApp('https://www.google.com/search?q=x'), false);
});

test('yt-dlp-Ausgabe wird gelesen', () => {
  assert.deepEqual(parseLine('@P|50|200|1000.5'), { progress: 0.25, speed: 1000.5 });
  assert.deepEqual(parseLine('@P|50|NA|NA'), { progress: null, speed: null });
  assert.deepEqual(parseLine('@T|A|B'), { title: 'A|B' });
  assert.equal(parseLine('[info] x'), null);
  const args = buildArgs({ url: 'https://x/', quality: 'audio', dir: 'd', ffmpeg: 'f', node: 'n' });
  assert.deepEqual(args.slice(-2), ['--', 'https://x/']);
});

test('Bibliothek listet fertige Dateien und bleibt im Ordner', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'panda-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const name of ['Hallo [abc].mp4', 'x.f137.mp4', 'x.temp.mp4', 'y.mp4.part', 'z.txt']) {
    fs.writeFileSync(path.join(dir, name), '0123456789');
  }
  assert.deepEqual(listLibrary(dir).map((i) => i.title), ['Hallo']);
  assert.equal(libraryFile(dir, '../x.mp4'), null);
  assert.equal(libraryFile(dir, 'z.txt'), null);
  const file = libraryFile(dir, 'Hallo [abc].mp4');
  const res = serveFile(file, 'bytes=2-4');
  assert.equal(res.status, 206);
  assert.equal(await res.text(), '234');
  assert.equal(serveFile(file, 'bytes=99-').status, 416);
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
});
