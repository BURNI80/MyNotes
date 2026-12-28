const { join } = require('node:path');

function registerUpdates({ app, ipcMain, existsSync, updater, rendererUrl, resourcesPath = process.resourcesPath }) {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE ||
      !existsSync(join(resourcesPath, 'app-update.yml'))) return;

  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.on('error', (error) => console.warn('Actualización:', error.message));

  let availableVersion = null;
  let download = null;
  let downloaded = false;
  updater.on('update-available', ({ version }) => { availableVersion = version; });

  function handle(channel, action) {
    ipcMain.handle(`updates:${channel}`, (event) => {
      if (event.senderFrame?.url !== rendererUrl) throw new Error('Origen no autorizado.');
      return action();
    });
  }

  handle('check', async () => {
    try { await updater.checkForUpdates(); } catch { return null; }
    return availableVersion;
  });
  handle('download', async () => {
    if (!availableVersion) throw new Error('No hay una actualización disponible.');
    if (downloaded) return;
    if (!download) {
      download = updater.downloadUpdate().then(() => { downloaded = true; }).finally(() => { download = null; });
    }
    await download;
  });
  handle('install', () => {
    if (!downloaded || !updater.installerPath || !existsSync(updater.installerPath)) {
      downloaded = false;
      throw new Error('La actualización todavía no se ha descargado.');
    }
    let failed = false;
    const onError = () => { failed = true; };
    updater.once('error', onError);
    try { updater.quitAndInstall(true, true); }
    finally { updater.removeListener('error', onError); }
    if (failed) throw new Error('No se pudo iniciar el instalador.');
  });
}

module.exports = { registerUpdates };
