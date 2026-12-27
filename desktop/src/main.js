'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {
  app, BrowserWindow, WebContentsView, Menu, dialog, ipcMain, net, protocol, session, shell,
} = require('electron');
const { isAdRequest } = require('./blocker');
const { adblockScript } = require('./shared');
const { Downloads, QUALITIES } = require('./downloads');
const { ensureTools } = require('./tools');
const { listLibrary, libraryFile, serveFile } = require('./library');
const { videoId, downloadUrl, staysInApp } = require('./urls');

const HOME = 'https://www.youtube.com/';
const TOOLBAR_HEIGHT = 52;

let win;
let view;
let downloads;
let settings;
let page = 'youtube';
let fullscreen = false;
let blocked = 0;
let loadError = null;

protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(start);

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => downloads?.cancelAll());

const settingsFile = () => path.join(app.getPath('userData'), 'einstellungen.json');

function loadSettings() {
  const defaults = { adblock: true, dir: path.join(app.getPath('videos'), 'PandaTube') };
  try {
    return { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch {
    return defaults;
  }
}

function saveSettings(changes) {
  Object.assign(settings, changes);
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

function start() {
  settings = loadSettings();
  Menu.setApplicationMenu(null);

  const toolsDir = path.join(app.getPath('userData'), 'werkzeuge');
  downloads = new Downloads({
    tools: () => ensureTools(toolsDir, (url) => net.fetch(url)),
    dir: () => {
      fs.mkdirSync(settings.dir, { recursive: true });
      return settings.dir;
    },
    node: process.execPath,
  });
  downloads.on('change', sendState);

  protocol.handle('media', (request) => {
    const name = decodeURIComponent(new URL(request.url).pathname.slice(1));
    const file = libraryFile(settings.dir, name);
    return file
      ? serveFile(file, request.headers.get('Range'))
      : new Response(null, { status: 404 });
  });

  const youtube = session.fromPartition('persist:youtube');
  // YouTube liefert unbekannten App-Kennungen teils eine abgespeckte Seite.
  youtube.setUserAgent(youtube.getUserAgent().replace(/ (pandatube|Electron)\/\S+/gi, ''));
  youtube.setPermissionRequestHandler((_wc, permission, allow) => {
    allow(['fullscreen', 'clipboard-sanitized-write'].includes(permission));
  });
  youtube.webRequest.onBeforeRequest((details, done) => {
    const cancel = settings.adblock && isAdRequest(details.url);
    if (cancel) {
      blocked++;
      sendState();
    }
    done({ cancel });
  });

  createWindow();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 720, minHeight: 480,
    title: 'PandaTube', backgroundColor: '#0f0f0f',
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js') },
  });
  win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  win.webContents.on('did-finish-load', sendState);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload-youtube.js'),
      partition: 'persist:youtube',
    },
  });
  view.setBackgroundColor('#0f0f0f');
  win.contentView.addChildView(view);
  layout();
  win.on('resize', layout);

  const wc = view.webContents;
  for (const event of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']) {
    wc.on(event, sendState);
  }
  wc.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) {
      loadError = null;
      layout();
    }
  });
  wc.on('did-fail-load', (_e, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3: Navigation wurde abgebrochen
    loadError = description;
    layout();
    sendState();
  });
  wc.on('will-navigate', (e) => {
    if (staysInApp(e.url)) return;
    e.preventDefault();
    openExternal(e.url);
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (staysInApp(url)) wc.loadURL(url);
    else openExternal(url);
    return { action: 'deny' };
  });
  // Eine WebContentsView füllt im Vollbild nicht von allein das Fenster.
  wc.on('enter-html-full-screen', () => {
    fullscreen = true;
    win.setFullScreen(true);
    layout();
  });
  wc.on('leave-html-full-screen', () => {
    fullscreen = false;
    win.setFullScreen(false);
    layout();
  });
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F5') wc.reload();
    else if (input.alt && input.key === 'ArrowLeft') wc.navigationHistory.goBack();
    else if (input.alt && input.key === 'ArrowRight') wc.navigationHistory.goForward();
    else return;
    e.preventDefault();
  });
  load(HOME);
}

// Fehler zeigt die Oberfläche über "did-fail-load" an.
const load = (url) => view.webContents.loadURL(url).catch(() => {});

function openExternal(url) {
  if (/^https?:/i.test(url)) shell.openExternal(url);
}

function layout() {
  const { width, height } = win.getContentBounds();
  const top = fullscreen ? 0 : TOOLBAR_HEIGHT;
  view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  view.setVisible(page === 'youtube' && !loadError);
}

function sendState() {
  if (!win || win.isDestroyed() || view.webContents.isDestroyed()) return;
  const history = view.webContents.navigationHistory;
  win.webContents.send('state', {
    page,
    loadError,
    blocked,
    adblock: settings.adblock,
    dir: settings.dir,
    canGoBack: history.canGoBack(),
    canGoForward: history.canGoForward(),
    canDownload: page === 'youtube' && Boolean(videoId(view.webContents.getURL())),
    downloads: downloads.items,
  });
}

ipcMain.on('adblock-script', (e) => {
  e.returnValue = settings.adblock ? adblockScript : '';
});

const actions = {
  back: () => view.webContents.navigationHistory.goBack(),
  forward: () => view.webContents.navigationHistory.goForward(),
  reload: () => (loadError ? load(view.webContents.getURL() || HOME) : view.webContents.reload()),
  home: () => load(HOME),
  show(target) {
    page = target === 'library' ? 'library' : 'youtube';
    if (page === 'library') {
      view.webContents.executeJavaScript(
        'document.querySelectorAll("video").forEach((v) => v.pause())').catch(() => {});
    }
    layout();
  },
  toggleAdblock() {
    saveSettings({ adblock: !settings.adblock });
    view.webContents.reload();
  },
  // Ein natives Menü, weil die YouTube-Ansicht HTML-Menüs verdecken würde.
  downloadCurrent() {
    const url = downloadUrl(view.webContents.getURL());
    if (!url) return;
    Menu.buildFromTemplate(Object.entries(QUALITIES)
      .sort(([a], [b]) => order(a) - order(b))
      .map(([quality, { label }]) => ({ label, click: () => downloads.start(url, quality) })))
      .popup({ window: win });
  },
  downloadLink(input, quality) {
    const url = downloadUrl(input);
    if (!url) return 'Das ist kein gültiger Link.';
    downloads.start(url, quality);
    return null;
  },
  cancel: (id) => downloads.cancel(id),
  dismiss: (id) => downloads.dismiss(id),
  library: () => listLibrary(settings.dir),
  async remove(name) {
    const file = libraryFile(settings.dir, name);
    if (file) await shell.trashItem(file);
  },
  reveal(name) {
    const file = libraryFile(settings.dir, name);
    if (file) shell.showItemInFolder(file);
  },
  async chooseDir() {
    const result = await dialog.showOpenDialog(win, {
      defaultPath: settings.dir, properties: ['openDirectory', 'createDirectory'],
    });
    if (!result.canceled) saveSettings({ dir: result.filePaths[0] });
  },
};

// Objektschlüssel aus Ziffern stehen in JS immer vorn, daher eine feste Reihenfolge.
const order = (quality) => ['best', '1080', '720', '480', 'audio'].indexOf(quality);

ipcMain.handle('ui', async (e, action, ...args) => {
  if (e.sender !== win.webContents || !Object.hasOwn(actions, action)) return undefined;
  const result = await actions[action](...args);
  sendState();
  return result;
});
