'use strict';
// Läuft vor den Skripten der YouTube-Seite und setzt dort den Werbeblocker ein.
const { ipcRenderer, webFrame } = require('electron');

const script = ipcRenderer.sendSync('adblock-script');
if (script) webFrame.executeJavaScript(script);
