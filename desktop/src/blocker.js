'use strict';
const list = require('./shared').blocklist;

const hostMatches = (host, suffix) => host === suffix || host.endsWith('.' + suffix);

/** Entscheidet, ob eine Netzwerkanfrage Werbung oder Werbe-Tracking ist. */
function isAdRequest(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (list.hosts.some((h) => hostMatches(url.hostname, h))) return true;
  return hostMatches(url.hostname, 'youtube.com') &&
    list.youtubePaths.some((p) => url.pathname.startsWith(p));
}

module.exports = { isAdRequest };
