// Werbeblocker, der direkt in der YouTube-Seite läuft (Windows und Android).
// Muss vor den Skripten der Seite ausgeführt werden.
//  1. Entfernt Werbeeinträge aus den Player-Daten, bevor YouTube sie liest.
//  2. Blendet Werbekacheln und Banner per CSS aus.
//  3. Überspringt Spots, die trotzdem durchkommen.
(function () {
  'use strict';
  if (window.__pandaAdblock) return;
  Object.defineProperty(window, '__pandaAdblock', { value: true });

  const AD_KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams'];

  function prune(data) {
    if (!data || typeof data !== 'object') return data;
    // Player-Antworten stehen je nach Endpunkt direkt, in einer Liste oder
    // unter "playerResponse".
    const candidates = Array.isArray(data) ? data : [data];
    for (const item of candidates) {
      if (!item || typeof item !== 'object') continue;
      for (const target of [item, item.playerResponse]) {
        if (!target || typeof target !== 'object') continue;
        for (const key of AD_KEYS) {
          if (key in target) delete target[key];
        }
      }
    }
    return data;
  }

  const parse = JSON.parse;
  JSON.parse = function (...args) {
    return prune(parse.apply(this, args));
  };

  const json = Response.prototype.json;
  Response.prototype.json = function (...args) {
    return json.apply(this, args).then(prune);
  };

  let initial = window.ytInitialPlayerResponse;
  Object.defineProperty(window, 'ytInitialPlayerResponse', {
    configurable: true,
    get: () => initial,
    set: (value) => { initial = prune(value); },
  });

  const CSS = `
    #masthead-ad, #player-ads, #merch-shelf,
    ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-display-ad-renderer,
    ytd-promoted-sparkles-web-renderer, ytd-promoted-video-renderer,
    ytd-companion-slot-renderer, ytd-action-companion-ad-renderer,
    ytd-banner-promo-renderer, ytd-statement-banner-renderer,
    ytd-rich-item-renderer:has(> #content > ytd-ad-slot-renderer),
    ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
    ytm-promoted-sparkles-web-renderer, ytm-promoted-video-renderer,
    ytm-companion-slot, ytm-companion-ad-renderer,
    ytm-rich-item-renderer:has(ad-slot-renderer), ad-slot-renderer,
    .ytp-ad-overlay-container, .ytp-ad-message-container
    { display: none !important; }`;

  function addStyle() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.documentElement.appendChild(style);
  }
  if (document.documentElement) addStyle();
  else document.addEventListener('DOMContentLoaded', addStyle, { once: true });

  const SKIP = '.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern';
  let mutedByUs = false;

  setInterval(() => {
    const player = document.querySelector('.html5-video-player');
    const video = player && player.querySelector('video');
    if (!video) return;
    if (player.classList.contains('ad-showing')) {
      if (!video.muted) {
        video.muted = true;
        mutedByUs = true;
      }
      const button = player.querySelector(SKIP);
      if (button) button.click();
      if (Number.isFinite(video.duration) && video.duration > 0 &&
          video.currentTime < video.duration - 0.2) {
        video.currentTime = video.duration;
      }
    } else if (mutedByUs) {
      video.muted = false;
      mutedByUs = false;
    }
  }, 250);
})();
