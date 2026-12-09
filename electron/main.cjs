// SwaraSense desktop shell (Windows). Serves the built web app from a private app:// scheme
// so module scripts, workers and the microphone behave exactly as on the website.
const { app, BrowserWindow, protocol, net, ipcMain, dialog, session, shell, Menu, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

const DIST = path.join(__dirname, '..', 'dist');

// Solid Windows 11-style surfaces. (A transparent Mica backdrop rendered black on some machines, so it stays off.)
const MICA = false;
const SURFACE = { light: '#f1ecea', dark: '#1d1918' };
const SYMBOL = { light: '#1e1514', dark: '#f7efed' };
function overlay(dark) {
  return { color: MICA ? '#00000000' : SURFACE[dark ? 'dark' : 'light'], symbolColor: SYMBOL[dark ? 'dark' : 'light'], height: 40 };
}

// One window only: a second launch focuses the running app.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}
app.on('second-instance', () => {
  const [w] = BrowserWindow.getAllWindows();
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});

// Remember window size, position and maximised state between launches.
const STATE_FILE = () => path.join(app.getPath('userData'), 'window-state.json');
function readState() {
  try { return JSON.parse(require('node:fs').readFileSync(STATE_FILE(), 'utf8')); } catch { return {}; }
}
function saveState(win) {
  try {
    const b = win.getNormalBounds();
    require('node:fs').writeFileSync(STATE_FILE(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch { /* ignore */ }
}

function createWindow() {
  const st = readState();
  const win = new BrowserWindow({
    width: st.width || 1280,
    height: st.height || 860,
    ...(Number.isFinite(st.x) && Number.isFinite(st.y) ? { x: st.x, y: st.y } : {}),
    minWidth: 380,
    minHeight: 600,
    backgroundColor: MICA ? '#00000000' : (nativeTheme.shouldUseDarkColors ? SURFACE.dark : SURFACE.light),
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay(nativeTheme.shouldUseDarkColors),
    title: 'SwaraSense',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  if (st.maximized) win.maximize();
  win.on('close', () => saveState(win));
  // keyboard: F11 full screen, Ctrl +/-/0 zoom, Ctrl+R reload (menu bar is hidden)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const wc = win.webContents;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (input.control && (input.key === '=' || input.key === '+')) { wc.setZoomLevel(Math.min(4, wc.getZoomLevel() + 0.5)); e.preventDefault(); }
    else if (input.control && input.key === '-') { wc.setZoomLevel(Math.max(-3, wc.getZoomLevel() - 0.5)); e.preventDefault(); }
    else if (input.control && input.key === '0') { wc.setZoomLevel(0); e.preventDefault(); }
    else if (input.control && input.key.toLowerCase() === 'r') { wc.reload(); e.preventDefault(); }
  });
  win.loadURL('app://swarasense/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    let rel = decodeURIComponent(pathname);
    if (!rel || rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  // microphone for Identify > Record and the Live tuner; nothing else
  // microphone (recording) and Web MIDI input (keyboards and controllers; no SysEx)
  const ALLOWED = new Set(['media', 'midi']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(ALLOWED.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED.has(permission));
  ipcMain.handle('save-file', async (e, name, data) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('music'), name),
      filters: [{ name: name.split('.').pop().toUpperCase(), extensions: [name.split('.').pop()] }, { name: 'All files', extensions: ['*'] }],
    });
    if (canceled || !filePath) return null;
    await fs.writeFile(filePath, Buffer.from(data));
    return filePath;
  });
  // the page tells us its theme so the window buttons and Mica tint match it
  ipcMain.on('set-theme', (e, dark) => {
    nativeTheme.themeSource = dark ? 'dark' : 'light';
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return;
    try { win.setTitleBarOverlay(overlay(!!dark)); } catch { /* not supported */ }
    if (!MICA) win.setBackgroundColor(SURFACE[dark ? 'dark' : 'light']);
  });
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
