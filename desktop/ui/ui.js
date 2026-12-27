'use strict';
const $ = (id) => document.getElementById(id);
const call = window.app.call;
const video = document.querySelector('#player video');
const mediaUrl = (name) => 'media://datei/' + encodeURIComponent(name);

let state = null;
let finished = '';

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const size = (bytes) => bytes >= 1e9
  ? (bytes / 1e9).toLocaleString('de', { maximumFractionDigits: 1 }) + ' GB'
  : (bytes / 1e6).toLocaleString('de', { maximumFractionDigits: 1 }) + ' MB';

document.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (button?.dataset.action) call(button.dataset.action);
  if (button?.dataset.page) {
    video.pause();
    call('show', button.dataset.page);
  }
});

$('link-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const error = await call('downloadLink', $('link').value, $('quality').value);
  $('link-error').textContent = error || '';
  $('link-error').hidden = !error;
  if (!error) $('link').value = '';
});

function closePlayer() {
  video.removeAttribute('src');
  video.load();
  $('player').hidden = true;
}
$('player-close').addEventListener('click', closePlayer);

function play(item) {
  $('player').hidden = false;
  $('player-title').textContent = item.title;
  video.src = mediaUrl(item.name);
  video.play().catch(() => {});
  $('library').scrollTop = 0;
}

function jobInfo(job) {
  switch (job.status) {
    case 'preparing': return 'Wird vorbereitet … (beim ersten Mal werden yt-dlp und FFmpeg geladen)';
    case 'running':
      if (job.progress === null) return 'Lädt …';
      return `${Math.round(job.progress * 100)} %` + (job.speed ? ` · ${size(job.speed)}/s` : '');
    case 'done': return 'Fertig';
    case 'canceled': return 'Abgebrochen';
    default: return job.error;
  }
}

function renderJob(job) {
  const active = job.status === 'preparing' || job.status === 'running';
  const row = el('div', { className: 'job' },
    el('div', { className: 'title', textContent: job.title }),
    el('div', { className: 'info' + (job.status === 'error' ? ' error' : ''), textContent: jobInfo(job) }),
    el('button', {
      textContent: active ? 'Abbrechen' : 'Ausblenden',
      onclick: () => call(active ? 'cancel' : 'dismiss', job.id),
    }));
  if (active) {
    const bar = el('progress', { max: 1 });
    if (job.progress !== null) bar.value = job.progress;
    row.append(bar);
  }
  return row;
}

function renderItem(item) {
  const thumb = el('button', { className: 'thumb', title: 'Abspielen', onclick: () => play(item) });
  thumb.setAttribute('aria-label', `${item.title} abspielen`);
  thumb.append(item.audio ? '♪' : el('video', { preload: 'metadata', muted: true, src: mediaUrl(item.name) + '#t=3' }));
  return el('article', { className: 'item' },
    thumb,
    el('div', { className: 'title', textContent: item.title, title: item.title }),
    el('div', { className: 'row' },
      el('span', { textContent: size(item.size) }),
      el('button', { textContent: 'Ordner', title: 'Im Ordner zeigen', onclick: () => call('reveal', item.name) }),
      el('button', {
        textContent: 'Löschen',
        onclick: async () => {
          if (!confirm(`„${item.title}“ in den Papierkorb verschieben?`)) return;
          if (video.src === mediaUrl(item.name)) closePlayer();
          await call('remove', item.name);
          loadLibrary();
        },
      })));
}

async function loadLibrary() {
  const items = await call('library');
  $('items').replaceChildren(...items.map(renderItem));
  $('empty').hidden = items.length > 0;
}

window.app.onState((next) => {
  const previous = state;
  state = next;

  $('back').disabled = !next.canGoBack;
  $('forward').disabled = !next.canGoForward;
  $('download').disabled = !next.canDownload;
  $('download').title = next.canDownload ? 'Dieses Video herunterladen' : 'Öffne zuerst ein Video';
  $('adblock').setAttribute('aria-pressed', next.adblock);
  $('adblock').textContent = next.adblock ? `Werbeblocker an · ${next.blocked}` : 'Werbeblocker aus';
  $('adblock').title = next.adblock ? 'Blockierte Anfragen. Klicken zum Ausschalten' : 'Klicken zum Einschalten';
  for (const tab of document.querySelectorAll('[data-page]')) {
    if (tab.dataset.page === next.page) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  const active = next.downloads.filter((d) => d.status === 'preparing' || d.status === 'running').length;
  $('active').textContent = active;
  $('active').hidden = !active;

  $('library').hidden = next.page !== 'library';
  $('error').hidden = next.page !== 'youtube' || !next.loadError;
  $('error-text').textContent = next.loadError || '';
  $('dir').textContent = next.dir;
  $('downloads').replaceChildren(...next.downloads.map(renderJob));

  const done = next.downloads.filter((d) => d.status === 'done').map((d) => d.id).join();
  if (done !== finished || previous?.dir !== next.dir ||
      (next.page === 'library' && previous?.page !== 'library')) {
    finished = done;
    loadLibrary();
  }
});
