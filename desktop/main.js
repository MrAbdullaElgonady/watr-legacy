'use strict';
const { app, BrowserWindow, ipcMain, dialog, protocol, net, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

const AUDIO = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus', 'wma', 'm4b'];
const VIDEO = ['mp4', 'mkv', 'webm', 'avi', 'mov', 'm4v', 'wmv', 'flv', 'ts', 'mpg', 'mpeg', '3gp'];
const MAX_FILES = 6000;

let win = null;
let prefsFile = null;
let prefs = {};

function loadPrefs() {
  prefsFile = path.join(app.getPath('userData'), 'watr-prefs.json');
  try { prefs = JSON.parse(fs.readFileSync(prefsFile, 'utf8')); } catch (e) { prefs = {}; }
}
function savePrefs() {
  try { fs.writeFileSync(prefsFile, JSON.stringify(prefs)); } catch (e) { }
}

function mediaKind(name) {
  const e = name.split('.').pop().toLowerCase();
  if (VIDEO.indexOf(e) >= 0) return 'video';
  if (AUDIO.indexOf(e) >= 0) return 'audio';
  return '';
}
function item(full, st, folderName) {
  return {
    id: 'd' + Buffer.from(full).toString('hex').slice(-24),
    title: path.basename(full).replace(/\.[^.]+$/, ''),
    path: full,
    folder: folderName,
    kind: mediaKind(full),
    ext: path.extname(full).replace('.', '').toLowerCase(),
    size: st.size,
    date: st.mtimeMs,
    dur: 0,
    artist: '',
    album: '',
    url: 'watr://m/' + encodeURIComponent(full)
  };
}

function roots() {
  const out = [];
  const add = (name, p) => { try { if (p && fs.existsSync(p) && !out.some(x => x.path === p)) out.push({ name, path: p }); } catch (e) { } };
  add('الموسيقى', app.getPath('music'));
  add('الفيديوهات', app.getPath('videos'));
  add('التنزيلات', app.getPath('downloads'));
  add('المستندات', app.getPath('documents'));
  add('مجلد المستخدم', os.homedir());
  (prefs.extraRoots || []).forEach(p => add(path.basename(p) || p, p));
  return out;
}

function walk(dir, depth, out) {
  if (depth > 6 || out.length >= MAX_FILES) return;
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const f of list) {
    if (out.length >= MAX_FILES) return;
    if (f.name.startsWith('.')) continue;
    const full = path.join(dir, f.name);
    if (f.isDirectory()) {
      if (['node_modules', 'AppData', 'Windows', 'Program Files', '$Recycle.Bin', 'ProgramData'].indexOf(f.name) >= 0) continue;
      walk(full, depth + 1, out);
    } else if (mediaKind(f.name)) {
      let st;
      try { st = fs.statSync(full); } catch (e) { continue; }
      out.push(item(full, st, path.basename(dir)));
    }
  }
}

ipcMain.handle('media:scan', () => {
  const out = [];
  roots().forEach(r => walk(r.path, 0, out));
  return JSON.stringify(out);
});

ipcMain.handle('media:browse', (_e, p) => {
  const res = { path: p, parent: '', dirs: [], files: [] };
  try {
    let dir = p;
    if (!dir || !fs.existsSync(dir)) dir = app.getPath('music');
    res.path = dir;
    res.parent = path.dirname(dir) === dir ? '' : path.dirname(dir);
    const list = fs.readdirSync(dir, { withFileTypes: true });
    list.forEach(f => {
      if (f.name.startsWith('.')) return;
      const full = path.join(dir, f.name);
      if (f.isDirectory()) { res.dirs.push({ name: f.name, path: full }); return; }
      if (!mediaKind(f.name)) return;
      let st; try { st = fs.statSync(full); } catch (e) { return; }
      res.files.push(item(full, st, path.basename(dir)));
    });
    res.dirs.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    res.files.sort((a, b) => a.title.localeCompare(b.title, 'ar'));
  } catch (e) { }
  return JSON.stringify(res);
});

ipcMain.handle('media:roots', () => JSON.stringify(roots()));

ipcMain.handle('media:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'] });
  if (!r.canceled && r.filePaths.length) {
    prefs.extraRoots = (prefs.extraRoots || []).concat(r.filePaths);
    savePrefs();
    if (win) win.webContents.send('app:menu', 'rescan');
  }
  return JSON.stringify(prefs.extraRoots || []);
});

ipcMain.handle('prefs:set', (_e, json) => {
  try { prefs.ui = JSON.parse(json); savePrefs(); } catch (e) { }
  return true;
});

ipcMain.handle('app:info', () => JSON.stringify({
  version: app.getVersion(), pkg: 'com.elgonady.watrdesktop', platform: 'windows'
}));

protocol.registerSchemesAsPrivileged([
  { scheme: 'watr', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true } }
]);

function menu() {
  return Menu.buildFromTemplate([
    {
      label: 'وتر', submenu: [
        { label: 'تحديث المكتبة', accelerator: 'F5', click: () => win && win.webContents.send('app:menu', 'rescan') },
        { label: 'بحث', accelerator: 'CmdOrCtrl+F', click: () => win && win.webContents.send('app:menu', 'search') },
        { label: 'مؤقت النوم', click: () => win && win.webContents.send('app:menu', 'sleep') },
        { type: 'separator' },
        { label: 'الإعدادات', click: () => win && win.webContents.send('app:menu', 'settings') },
        { type: 'separator' },
        { label: 'خروج', role: 'quit' }
      ]
    },
    {
      label: 'تشغيل', submenu: [
        { label: 'تشغيل/إيقاف', accelerator: 'Space', click: () => win && win.webContents.send('app:menu', 'toggle') },
        { label: 'التالي', accelerator: 'CmdOrCtrl+Right', click: () => win && win.webContents.send('app:menu', 'next') },
        { label: 'السابق', accelerator: 'CmdOrCtrl+Left', click: () => win && win.webContents.send('app:menu', 'prev') }
      ]
    },
    {
      label: 'مساعدة', submenu: [
        { label: 'عن وتر', click: () => win && win.webContents.send('app:menu', 'about') },
        { label: 'صفحة المشروع', click: () => shell.openExternal('https://github.com/MrAbdullaElgonady/watr') }
      ]
    }
  ]);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 780, minWidth: 420, minHeight: 520,
    backgroundColor: '#F3F6EC',
    title: 'وتر',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  loadPrefs();
  protocol.handle('watr', (req) => {
    try {
      const u = new URL(req.url);
      const p = decodeURIComponent(u.pathname.replace(/^\//, ''));
      if (!fs.existsSync(p)) return new Response('missing', { status: 404 });
      return net.fetch(pathToFileURL(p).toString(), { headers: req.headers });
    } catch (e) {
      return new Response('error', { status: 500 });
    }
  });
  Menu.setApplicationMenu(menu());
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
