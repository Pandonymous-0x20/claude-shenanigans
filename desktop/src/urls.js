'use strict';

const ID = /^[\w-]{11}$/;
const isHost = (host, suffix) => host === suffix || host.endsWith('.' + suffix);

/** Liefert die Video-ID einer YouTube-Adresse oder null. */
function videoId(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  let id = null;
  if (url.hostname === 'youtu.be') {
    id = url.pathname.slice(1);
  } else if (isHost(url.hostname, 'youtube.com')) {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else id = (url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/) || [])[1];
  }
  return id && ID.test(id) ? id : null;
}

/** Bereinigt eine Eingabe zu einer ladbaren Adresse oder liefert null. */
function downloadUrl(input) {
  const text = String(input || '').trim();
  const id = ID.test(text) ? text : videoId(text);
  if (id) return `https://www.youtube.com/watch?v=${id}`;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Seiten, die in der App bleiben; alles andere öffnet der Standardbrowser. */
function staysInApp(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:') return false;
    if (isHost(url.hostname, 'youtube.com')) return url.pathname !== '/redirect';
    // Sicherheitsabfrage, zu der YouTube bei auffälligem Verkehr weiterleitet
    if (/^www\.google\.[a-z.]+$/.test(url.hostname)) return url.pathname.startsWith('/sorry/');
    return url.hostname === 'youtu.be' || /^accounts\.google\.[a-z.]+$/.test(url.hostname);
  } catch {
    return false;
  }
}

module.exports = { videoId, downloadUrl, staysInApp };
