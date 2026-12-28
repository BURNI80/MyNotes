const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { registerUpdates } = require('../updates.cjs');

const rendererUrl = 'file:///misnotas/renderer/index.html';

function setup(updater, packaged = true) {
  const handlers = new Map();
  registerUpdates({ app: { isPackaged: packaged }, ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    existsSync: () => true, updater, rendererUrl, resourcesPath: '/resources' });
  const call = (action, url = rendererUrl) => handlers.get(`updates:${action}`)({ senderFrame: { url } });
  return { handlers, call };
}

test('avisa sin descargar y solo instala tras la descarga solicitada', async () => {
  const updater = new EventEmitter();
  let downloads = 0;
  let installs = 0;
  updater.checkForUpdates = async () => updater.emit('update-available', { version: '1.3.0' });
  updater.downloadUpdate = async () => { downloads++; updater.installerPath = '/installer.exe'; };
  updater.quitAndInstall = (...options) => { installs++; assert.deepEqual(options, [true, true]); };
  const { call } = setup(updater);
  assert.equal(await call('check'), '1.3.0');
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(downloads, 0);
  assert.throws(() => call('install'), /todavía no se ha descargado/);
  assert.throws(() => call('download', 'file:///other.html'), /Origen no autorizado/);
  await Promise.all([call('download'), call('download')]);
  assert.equal(downloads, 1);
  assert.equal(installs, 0);
  call('install');
  assert.equal(installs, 1);
});

test('ignora el arranque en desarrollo y las comprobaciones sin conexión', async () => {
  assert.equal(setup(new EventEmitter(), false).handlers.size, 0);
  const updater = new EventEmitter();
  updater.checkForUpdates = async () => { throw new Error('Sin conexión'); };
  const { call } = setup(updater);
  assert.equal(await call('check'), null);
  await assert.rejects(call('download'), /No hay una actualización/);
});
