// Buddy desktop shell: starts the Python service, shows the window, lives in the tray.
const { app, BrowserWindow, Tray, Menu, shell, ipcMain, nativeImage, dialog, session, screen } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');

const net = require('net');
let PORT = Number(process.env.CALLY_PORT || 8765);
let ORIGIN = ''; // set once the port is chosen
const TOKEN = crypto.randomBytes(32).toString('base64url');
const START_HIDDEN = process.argv.includes('--hidden');

let window = null;
let overlay = null;
let tray = null;
let backend = null;
let quitting = false;
let restarts = [];

// Other programs (Docker Desktop, for one) may already be using the usual port.
function portInUse(port) {
  return new Promise((resolve) => {
    const probe = net.connect({ host: '127.0.0.1', port });
    probe.once('connect', () => { probe.destroy(); resolve(true); });
    probe.once('error', () => {
      const server = net.createServer();
      server.once('error', () => resolve(true));
      server.listen(port, '127.0.0.1', () => server.close(() => resolve(false)));
    });
  });
}

async function choosePort() {
  const first = PORT;
  while (PORT < first + 50 && await portInUse(PORT)) PORT += 1;
  ORIGIN = process.env.CALLY_DEV_URL || `http://127.0.0.1:${PORT}`;
}

function backendCommand() {
  if (app.isPackaged) {
    const dir = path.join(process.resourcesPath, 'backend');
    return { cmd: path.join(dir, 'cally-backend.exe'), args: [], cwd: dir };
  }
  const dir = path.join(__dirname, '..', 'backend');
  return { cmd: path.join(dir, '.venv', 'Scripts', 'python.exe'), args: ['-m', 'cally'], cwd: dir };
}

function startBackend() {
  const { cmd, args, cwd } = backendCommand();
  // --managed: the service exits cleanly when our stdin pipe closes, even if we crash.
  backend = spawn(cmd, [...args, '--port', String(PORT), '--managed'], {
    cwd,
    env: { ...process.env, CALLY_TOKEN: TOKEN },
    stdio: ['pipe', 'ignore', 'ignore'],
    windowsHide: true,
  });
  backend.on('error', (err) => dialog.showErrorBox('Buddy could not start', err.message));
  backend.on('exit', (code) => {
    backend = null;
    if (quitting) return;
    // Reminders depend on the service, so bring it back, but don't loop forever.
    restarts = restarts.filter((t) => Date.now() - t < 120000);
    if (restarts.length >= 5) {
      dialog.showErrorBox('Buddy service keeps stopping',
        `Exit code ${code}. Check the log in %APPDATA%\\CALLY\\logs. Is another copy using port ${PORT}?`);
      return;
    }
    restarts.push(Date.now());
    setTimeout(startBackend, 2000);
  });
}

function request(pathname) {
  return new Promise((resolve) => {
    const req = http.get({
      host: '127.0.0.1', port: PORT, path: pathname,
      headers: { Authorization: `Bearer ${TOKEN}` }, timeout: 2000,
    }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve(0));
    req.on('timeout', () => { req.destroy(); resolve(0); });
  });
}

async function waitForBackend() {
  for (let i = 0; i < 120; i += 1) {
    // An authorised call proves it is our own service and not something else on the port.
    if ((await request('/api/settings')) === 200) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function createWindow() {
  window = new BrowserWindow({
    width: 1280, height: 820, minWidth: 760, minHeight: 560, show: false,
    title: 'Buddy', backgroundColor: '#0a0a0a', autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      additionalArguments: [`--cally-token=${TOKEN}`],
    },
  });
  window.loadURL(ORIGIN);
  window.on('close', (event) => {
    if (!quitting) { event.preventDefault(); window.hide(); }
  });
  // Meeting links open in the real browser; the app window never navigates away.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(ORIGIN)) event.preventDefault();
  });
}

// A small always-on-top bar, so it is obvious that Buddy heard you while the app is in the tray.
function createOverlay() {
  overlay = new BrowserWindow({
    width: 460, height: 240, show: false, frame: false, transparent: true, resizable: false,
    movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false, // must keep listening for events while hidden
      additionalArguments: [`--cally-token=${TOKEN}`],
    },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.webContents.on('will-navigate', (event) => event.preventDefault());
  overlay.loadURL(`${ORIGIN}/#/overlay`);
}

function setOverlayVisible(visible) {
  if (!overlay || overlay.isDestroyed()) return;
  // The main window already shows the conversation when it is in front.
  if (!visible || (window?.isVisible() && window.isFocused())) {
    overlay.hide();
    return;
  }
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const [width, height] = overlay.getSize();
  overlay.setPosition(Math.round(area.x + (area.width - width) / 2), area.y + area.height - height - 8);
  overlay.showInactive(); // never steal focus from what the user is typing
}

function show(route) {
  if (!window) return;
  if (route) window.webContents.send('navigate', route);
  window.show();
  if (window.isMinimized()) window.restore();
  window.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip('Buddy');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Buddy', click: () => show('/') },
    { label: 'Talk to Buddy', click: () => show('/assistant') },
    { label: 'Settings', click: () => show('/settings') },
    { type: 'separator' },
    { label: 'Quit (stops wake word and spoken reminders)', click: () => app.quit() },
  ]));
  tray.on('click', () => show());
}

// Login items need the same path and args for reading and writing.
const loginItem = () => ({
  path: process.execPath,
  args: app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden'],
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => show());
  app.setAppUserModelId('local.cally.assistant');

  app.whenReady().then(async () => {
    // The microphone is used by the Python service, so the web page needs no permissions.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));

    ipcMain.handle('autostart:get', () => app.getLoginItemSettings(loginItem()).openAtLogin);
    ipcMain.handle('autostart:set', (_e, on) => {
      app.setLoginItemSettings({ ...loginItem(), openAtLogin: !!on, name: 'Buddy' });
      return app.getLoginItemSettings(loginItem()).openAtLogin;
    });
    ipcMain.on('settings:microphone', () => shell.openExternal('ms-settings:privacy-microphone'));
    ipcMain.on('overlay:visible', (event, visible) => {
      if (event.sender === overlay?.webContents) setOverlayVisible(visible);
    });
    ipcMain.on('overlay:open', () => { overlay?.hide(); show('/assistant'); });
    ipcMain.on('settings:notifications', () => shell.openExternal('ms-settings:notifications'));

    createTray();
    await choosePort();
    startBackend();
    if (!(await waitForBackend())) {
      dialog.showErrorBox('Buddy could not start',
        `The background service did not answer on port ${PORT}. See %APPDATA%\\CALLY\\logs.`);
      app.quit();
      return;
    }
    createWindow();
    createOverlay();
    if (!START_HIDDEN) window.once('ready-to-show', () => show());
    if (process.env.CALLY_SMOKE) smokeTest(process.env.CALLY_SMOKE);
  });

  app.on('window-all-closed', () => {}); // stay in the tray

  app.on('before-quit', (event) => {
    if (quitting) return;
    quitting = true;
    if (!backend) return;
    event.preventDefault();
    const done = () => app.quit();
    const timer = setTimeout(() => { backend?.kill(); done(); }, 15000);
    backend.once('exit', () => { clearTimeout(timer); done(); });
    backend.stdin.end(); // graceful shutdown
  });
}

// Automated check used by scripts/smoke.ps1: report what the window rendered, then quit.
function smokeTest(outFile) {
  window.webContents.once('did-finish-load', () => setTimeout(async () => {
    const result = await window.webContents.executeJavaScript(
      '({ bridge: !!window.cally, text: document.body.innerText.slice(0, 600) })');
    window.show();
    await new Promise((r) => setTimeout(r, 1500));
    fs.writeFileSync(`${outFile}.main.png`, (await window.webContents.capturePage()).toPNG());
    window.hide();
    result.tray = !!tray;
    result.overlay = await overlay.webContents.executeJavaScript(
      '({ text: document.body.innerText, bridge: !!window.cally })');
    setOverlayVisible(true);
    result.overlayShows = overlay.isVisible();
    const picture = await overlay.webContents.capturePage();
    fs.writeFileSync(`${outFile}.png`, picture.toPNG());
    setOverlayVisible(false);
    window.close(); // must hide to tray, not destroy
    result.hiddenNotDestroyed = !window.isDestroyed() && !window.isVisible();
    fs.writeFileSync(outFile, JSON.stringify(result));
    app.quit();
  }, 4000));
}
