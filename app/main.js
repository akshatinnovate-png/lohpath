// Electron main process: window, the app:// protocol (files, tile cache, settings, live data, GPS), and the tray-free window lifecycle.
import { app, BrowserWindow, protocol, shell, Menu } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
app.setAppUserModelId('in.lohpath.app');
if (!app.requestSingleInstanceLock()) app.quit();

let win;
app.whenReady().then(() => {
  const pack = app.isPackaged ? join(process.resourcesPath, 'pack') : join(here, 'pack');
  const srv = createServer({ root: here, pack, data: app.getPath('userData') });
  protocol.handle('app', req => { const u = new URL(req.url); if (u.pathname === '/') u.pathname = '/dist/index.html'; else if (!/^\/(pack|tiles|api|dist)\//.test(u.pathname)) u.pathname = '/dist' + u.pathname;
    return srv.handle(new Request(u.toString().replace(/^app:/, 'http:'), req)); });
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, backgroundColor: '#0b1526', title: 'Lohpath', show: false, autoHideMenuBar: true,
    icon: join(here, 'build', 'icon.png'), webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: !process.env.LOHPATH_SMOKE } });
  const smoke = process.env.LOHPATH_SMOKE; // automated check: load hidden, report what the page shows, quit
  if (smoke) win.webContents.once('did-finish-load', () => setTimeout(async () => {
    const r = await win.webContents.executeJavaScript(`JSON.stringify({ count: document.querySelector('#count')?.textContent, trains: window.__lohpath?.net?.trains.length, map: !!window.__lohpath?.map?.loaded(), trainsOnMap: window.__lohpath?.map?.querySourceFeatures('trains').length, tracksOnMap: window.__lohpath?.map?.querySourceFeatures('tracks').length })`).catch(e => String(e));
    process.stdout.write('SMOKE ' + r + '\n'); let ok = false; try { const j = JSON.parse(r); ok = j.trainsOnMap > 0 && j.tracksOnMap > 0; } catch {} app.exit(ok ? 0 : 1); }, +smoke || 15000));
  else win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.webContents.on('before-input-event', (e, i) => { if (i.key === 'F11' && i.type === 'keyDown') win.setFullScreen(!win.isFullScreen()); if (i.key === 'F12' && i.type === 'keyDown') win.webContents.toggleDevTools(); });
  win.loadURL('app://lohpath/');
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
