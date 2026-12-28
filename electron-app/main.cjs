const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { defaultBook, normalizeBook } = require('./book-core.cjs');
const { registerUpdates } = require('./updates.cjs');

const APP_ICON_PATH = path.join(__dirname, 'assets', 'icon.png');
const FALLBACK_ICON_PATH = path.join(__dirname, '..', 'icons', 'icon.ico');

function getAppIconPath() {
  if (fsSync.existsSync(APP_ICON_PATH)) return APP_ICON_PATH;
  if (fsSync.existsSync(FALLBACK_ICON_PATH)) return FALLBACK_ICON_PATH;
  return undefined;
}

function lastNotebookConfigPath() {
  return path.join(app.getPath('userData'), 'last-notebook.json');
}

async function readLastNotebookPath() {
  try {
    const data = JSON.parse(await fs.readFile(lastNotebookConfigPath(), 'utf8'));
    return typeof data.filePath === 'string' && data.filePath ? data.filePath : null;
  } catch {
    return null;
  }
}

async function rememberNotebookPath(filePath) {
  if (!filePath) return;
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(lastNotebookConfigPath(), JSON.stringify({ filePath }), 'utf8');
}

function isExternalUrl(value) { try { const url = new URL(String(value)); return ['http:', 'https:'].includes(url.protocol); } catch { return false; } }
function openExternalUrl(value) { if (!isExternalUrl(value)) throw new Error('El enlace no es una URL HTTP o HTTPS válida.'); return shell.openExternal(new URL(String(value)).toString()); }

async function readBook(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const book = normalizeBook(JSON.parse(raw));
    return book ? { filePath, book, recovered: false } : null;
  } catch {
    return null;
  }
}

async function loadBook(filePath) {
  const direct = await readBook(filePath);
  if (direct) return direct;
  const temporary = await readBook(`${filePath}.tmp`);
  if (temporary) return { ...temporary, recovered: true };
  const backup = await readBook(`${filePath}.bak`);
  if (backup) return { ...backup, recovered: true };
  return null;
}

async function persistBook(filePath, book) {
  const normalized = normalizeBook(book);
  if (!normalized) throw new Error('El archivo de notas no tiene un formato válido.');
  const directory = path.dirname(filePath);
  await fs.mkdir(directory, { recursive: true });
  try { await fs.copyFile(filePath, `${filePath}.bak`); } catch {}
  const historyDirectory = `${filePath}.history`;
  await fs.mkdir(historyDirectory, { recursive: true });
  const stamp = new Date().toISOString().replaceAll(':', '-');
  await fs.writeFile(path.join(historyDirectory, `${stamp}.json`), JSON.stringify(normalized, null, 2), 'utf8');
  const temporary = `${filePath}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(normalized, null, 2), 'utf8');
  await fs.rm(filePath, { force: true });
  await fs.rename(temporary, filePath);
  const snapshots = (await fs.readdir(historyDirectory)).sort().reverse();
  await Promise.all(snapshots.slice(30).map((name) => fs.rm(path.join(historyDirectory, name), { force: true })));
  return { filePath, book: normalized, savedAt: new Date().toISOString() };
}

function registerIpc() {
  ipcMain.handle('open-external', async (_event, value) => {
    await openExternalUrl(value);
    return true;
  });
  ipcMain.handle('load-default', async () => {
    const rememberedPath = await readLastNotebookPath();
    if (rememberedPath) {
      const remembered = await loadBook(rememberedPath);
      if (remembered) return remembered;
    }
    const filePath = path.join(app.getPath('documents'), 'MisNotas.mynotes');
    return (await loadBook(filePath)) || { filePath, book: defaultBook(), recovered: false };
  });
  ipcMain.handle('open-notebook', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Abrir cuaderno',
      properties: ['openFile'],
      filters: [{ name: 'Cuadernos de Mis Notas', extensions: ['mynotes'] }]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const loaded = await loadBook(result.filePaths[0]);
    if (!loaded) throw new Error('No se pudo leer este cuaderno.');
    await rememberNotebookPath(loaded.filePath);
    return loaded;
  });
  ipcMain.handle('save-notebook', async (_event, payload) => {
    const saved = await persistBook(payload.filePath, payload.book);
    await rememberNotebookPath(saved.filePath);
    return saved;
  });
  ipcMain.handle('save-as-notebook', async (_event, payload) => {
    const result = await dialog.showSaveDialog({
      title: 'Guardar cuaderno como',
      defaultPath: payload.filePath || path.join(app.getPath('documents'), 'MisNotas.mynotes'),
      filters: [{ name: 'Cuadernos de Mis Notas', extensions: ['mynotes'] }]
    });
    if (result.canceled || !result.filePath) return null;
    const filePath = result.filePath.toLowerCase().endsWith('.mynotes') ? result.filePath : `${result.filePath}.mynotes`;
    const saved = await persistBook(filePath, payload.book);
    await rememberNotebookPath(saved.filePath);
    return saved;
  });
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1480,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    resizable: true,
    maximizable: true,
    minimizable: true,
    frame: true,
    show: false,
    icon: getAppIconPath(),
    backgroundColor: '#0a0c12',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  window.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  window.webContents.setWindowOpenHandler(({ url }) => { if (isExternalUrl(url)) openExternalUrl(url).catch(() => {}); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('file:')) { event.preventDefault(); if (isExternalUrl(url)) openExternalUrl(url).catch(() => {}); } });
  if (process.env.MYNOTAS_DEV === '1') {
    let reloadTimer = null;
    const watcher = fsSync.watch(path.join(__dirname, 'renderer'), { recursive: true }, (_event, fileName) => {
      if (!fileName || !/\.(css|html|js)$/.test(String(fileName))) return;
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => window.webContents.reload(), 120);
    });
    window.on('closed', () => { clearTimeout(reloadTimer); watcher.close(); });
  }
  window.webContents.on('context-menu', (event, params) => {
    if (!params.isEditable) return;
    const suggestions = params.dictionarySuggestions || [];
    const template = [];
    if (suggestions.length) {
      suggestions.slice(0, 5).forEach((suggestion) => template.push({ label: suggestion, click: () => window.webContents.replaceMisspelling(suggestion) }));
      template.push({ type: 'separator' });
    }
    template.push({ role: 'cut', enabled: params.editFlags.canCut });
    template.push({ role: 'copy', enabled: params.editFlags.canCopy });
    template.push({ role: 'paste', enabled: params.editFlags.canPaste });
    template.push({ role: 'selectAll' });
    Menu.buildFromTemplate(template).popup({ window });
  });
  window.once('ready-to-show', () => window.show());
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.misnotas.app');
  Menu.setApplicationMenu(null);
  registerIpc();
  registerUpdates({ app, ipcMain, existsSync: fsSync.existsSync, updater: require('electron-updater').autoUpdater,
    rendererUrl: pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
