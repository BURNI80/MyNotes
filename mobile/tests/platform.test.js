import test from 'node:test';
import assert from 'node:assert/strict';
import { Platform } from '../src/platform.js';
import { MemoryStore } from '../src/storage.js';
import { parseNotebook, serializeBook } from '../src/book.js';

const BOOK_KEY = 'local.book.v2';
const META_KEY = 'local.meta.v2';

function note(id, title = `Nota ${id}`) {
  return {
    id,
    title,
    body: `<p>Contenido ${id}</p>`,
    format: 'html',
    spellcheck: true,
    pinned: false,
    passwordHash: null,
    folder: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };
}

function makeBook(...notes) {
  return { version: 1, folders: [], notes };
}

class FakeAndroidBridge {
  constructor({ files = {}, nextOpen = null, readName = 'MisNotas.mynotes' } = {}) {
    this.files = new Map(Object.entries(files));
    this.nextOpen = nextOpen;
    this.readName = readName;
    this.writes = [];
    this.openCalls = 0;
  }

  openTextFile() {
    this.openCalls += 1;
    if (typeof window.misNotasAndroidFileResult === 'function') {
      window.misNotasAndroidFileResult(JSON.stringify(this.nextOpen));
    }
  }

  readTextFile(uri) {
    if (!this.files.has(uri)) return JSON.stringify({ ok: false, error: 'Archivo no disponible.' });
    return JSON.stringify({
      ok: true,
      uri,
      name: this.readName,
      text: this.files.get(uri),
      writable: true
    });
  }

  writeTextFile(uri, text) {
    this.writes.push({ uri, text });
    this.files.set(uri, text);
    return JSON.stringify({ ok: true });
  }
}

if (!globalThis.CustomEvent) {
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
}
globalThis.window = { dispatchEvent() {}, misNotasAndroidFileResult: null };

test('Platform restaura el archivo de Android en modo lectura', async () => {
  const uri = 'content://com.android.providers.downloads.documents/document/42';
  const deviceBook = makeBook(note('device', 'Nota del archivo'));
  const store = new MemoryStore({
    [BOOK_KEY]: makeBook(note('old', 'Copia antigua')),
    [META_KEY]: {
      fileName: 'MisNotas.mynotes',
      source: 'device',
      androidUri: uri,
      fsLinked: false,
      dirty: false,
      lastSavedAt: 1000
    }
  });
  const bridge = new FakeAndroidBridge({ files: { [uri]: serializeBook(deviceBook) } });
  const platform = new Platform({ store, androidBridge: bridge, now: () => 5000 });
  await platform.ready;

  let snapshot = platform.getSnapshot();
  assert.equal(snapshot.hasFile, true);
  assert.equal(snapshot.status, 'local');
  assert.equal(snapshot.fileName, 'MisNotas.mynotes');
  assert.equal(snapshot.filePath, 'MisNotas.mynotes');
  assert.equal(snapshot.writable, false);
  assert.equal(platform.book.notes[0].id, 'device');

  const updated = makeBook(note('device', 'Nota editada'));
  const result = await platform.saveNotebook({ book: updated });
  assert.equal(result.ok, true);
  assert.equal(bridge.writes.length, 0);

  snapshot = platform.getSnapshot();
  assert.equal(snapshot.status, 'local');
  assert.equal(snapshot.dirty, false);
  assert.equal(snapshot.lastSavedAt, 5000);
  const storedBook = await store.get(BOOK_KEY);
  assert.equal(storedBook.notes[0].title, 'Nota editada');
});

test('Platform conserva cambios locales pendientes sin escribir en Android', async () => {
  const uri = 'content://docs/mynotes';
  const localBook = makeBook(note('local', 'Cambio pendiente'));
  const deviceBook = makeBook(note('device', 'Versión anterior'));
  const store = new MemoryStore({
    [BOOK_KEY]: localBook,
    [META_KEY]: {
      fileName: 'MisNotas.mynotes',
      source: 'device',
      androidUri: uri,
      fsLinked: false,
      dirty: true,
      lastSavedAt: 1000
    }
  });
  const bridge = new FakeAndroidBridge({ files: { [uri]: serializeBook(deviceBook) } });
  const platform = new Platform({ store, androidBridge: bridge, now: () => 7000 });
  await platform.ready;

  assert.equal(platform.book.notes[0].title, 'Cambio pendiente');
  assert.equal(bridge.writes.length, 0);
  const snapshot = platform.getSnapshot();
  assert.equal(snapshot.hasFile, true);
  assert.equal(snapshot.status, 'local');
  assert.equal(snapshot.dirty, false);
});

test('Platform usa la copia local y avisa si el archivo enlazado ya no se puede abrir', async () => {
  const uri = 'content://docs/perdido';
  const localBook = makeBook(note('local', 'Nota local'));
  const store = new MemoryStore({
    [BOOK_KEY]: localBook,
    [META_KEY]: {
      fileName: 'MisNotas.mynotes',
      source: 'device',
      androidUri: uri,
      fsLinked: false,
      dirty: false,
      lastSavedAt: 1000
    }
  });
  const bridge = new FakeAndroidBridge();
  const platform = new Platform({ store, androidBridge: bridge, now: () => 9000 });
  await platform.ready;

  const snapshot = platform.getSnapshot();
  assert.equal(snapshot.hasFile, false);
  assert.equal(snapshot.status, 'error');
  assert.match(snapshot.message, /vuelve a elegirlo/i);
  assert.equal(platform.book.notes[0].title, 'Nota local');
  const meta = await store.get(META_KEY);
  assert.equal(meta.androidUri, null);
});

test('Platform permite abrir otro archivo sin escribir el anterior', async () => {
  const oldUri = 'content://docs/old';
  const newUri = 'content://docs/new';
  const oldBook = makeBook(note('old', 'Archivo anterior'));
  const editedOldBook = makeBook(note('old', 'Cambios del anterior'));
  const newBook = makeBook(note('new', 'Archivo nuevo'));
  const store = new MemoryStore({
    [BOOK_KEY]: oldBook,
    [META_KEY]: {
      fileName: 'Viejo.mynotes',
      source: 'device',
      androidUri: oldUri,
      fsLinked: false,
      dirty: false,
      lastSavedAt: 1000
    }
  });
  const bridge = new FakeAndroidBridge({
    files: { [oldUri]: serializeBook(oldBook), [newUri]: serializeBook(newBook) },
    nextOpen: {
      ok: true,
      uri: newUri,
      name: 'Nuevo.mynotes',
      text: serializeBook(newBook),
      writable: true
    }
  });
  const platform = new Platform({ store, androidBridge: bridge, now: () => 12000 });
  await platform.ready;
  platform.app = { state: { book: editedOldBook } };

  const result = await platform.openNotebook();
  assert.ok(result);
  assert.equal(result.filePath, 'Nuevo.mynotes');
  assert.equal(result.book.notes[0].title, 'Archivo nuevo');
  assert.equal(bridge.openCalls, 1);
  assert.equal(bridge.writes.length, 0);

  const snapshot = platform.getSnapshot();
  assert.equal(snapshot.hasFile, true);
  assert.equal(snapshot.fileName, 'Nuevo.mynotes');
  assert.equal(snapshot.status, 'local');
  const meta = await store.get(META_KEY);
  assert.equal(meta.androidUri, newUri);
  assert.equal(meta.fileName, 'Nuevo.mynotes');
});

test('Platform devuelve null sin cambios si se cancela el selector de archivos', async () => {
  const uri = 'content://docs/current';
  const currentBook = makeBook(note('current', 'Actual'));
  const store = new MemoryStore({
    [BOOK_KEY]: currentBook,
    [META_KEY]: {
      fileName: 'Actual.mynotes',
      source: 'device',
      androidUri: uri,
      fsLinked: false,
      dirty: false,
      lastSavedAt: 1000
    }
  });
  const bridge = new FakeAndroidBridge({
    files: { [uri]: serializeBook(currentBook) },
    readName: 'Actual.mynotes',
    nextOpen: { ok: false, cancelled: true }
  });
  const platform = new Platform({ store, androidBridge: bridge, now: () => 15000 });
  await platform.ready;

  const result = await platform.openNotebook();
  assert.equal(result, null);
  assert.equal(platform.getSnapshot().fileName, 'Actual.mynotes');
  assert.equal(bridge.writes.length, 0);
});

test('Platform guarda solo localmente si el archivo Android es de lectura', async () => {
  const uri = 'content://docs/readonly';
  const deviceBook = makeBook(note('a', 'Original'));
  const store = new MemoryStore({
    [BOOK_KEY]: deviceBook,
    [META_KEY]: {
      fileName: 'MisNotas.mynotes',
      source: 'device',
      androidUri: uri,
      fsLinked: false,
      dirty: false,
      lastSavedAt: 1000
    }
  });
  const bridge = new FakeAndroidBridge({ files: { [uri]: serializeBook(deviceBook) } });
  const platform = new Platform({ store, androidBridge: bridge, now: () => 20000 });
  await platform.ready;

  const updated = makeBook(note('a', 'Editada sin permiso'));
  const result = await platform.saveNotebook({ book: updated });
  assert.equal(result.ok, true);
  const snapshot = platform.getSnapshot();
  assert.equal(snapshot.status, 'local');
  assert.equal(snapshot.writable, false);
  assert.equal(snapshot.hasFile, true);
  assert.equal(bridge.writes.length, 0);
  const storedBook = await store.get(BOOK_KEY);
  assert.equal(storedBook.notes[0].title, 'Editada sin permiso');
});

test('Platform no crea otro archivo si OneDrive rechaza el URI original', async () => {
  const uri = 'content://onedrive/read-only';
  const deviceBook = makeBook(note('a', 'Original'));
  const store = new MemoryStore({
    [BOOK_KEY]: deviceBook,
    [META_KEY]: {
      fileName: 'MisNotas.mynotes',
      source: 'device',
      androidUri: uri,
      fsLinked: false,
      dirty: false,
      lastSavedAt: 1000
    }
  });
  const bridge = new FakeAndroidBridge({ files: { [uri]: serializeBook(deviceBook) } });
  bridge.writeTextFile = () => JSON.stringify({ ok: false, error: 'write failed: EBADF (Bad file descriptor)' });
  const platform = new Platform({ store, androidBridge: bridge, now: () => 21000 });
  await platform.ready;

  const updated = makeBook(note('a', 'Guardada solo en el dispositivo'));
  const result = await platform.saveNotebook({ book: updated });
  assert.equal(result.ok, true);
  assert.equal(platform.file.uri, uri);
  assert.equal(platform.getSnapshot().status, 'local');
  assert.equal(platform.getSnapshot().writable, false);
  assert.equal(bridge.writes.length, 0);
  assert.equal(bridge.files.has('content://onedrive/relinked'), false);
  assert.equal((await store.get(META_KEY)).androidUri, uri);
});

test('Platform permite cambiar de archivo tras guardar el cambio localmente', async () => {
  const uri = 'content://docs/actual';
  const otherUri = 'content://docs/otro';
  const deviceBook = makeBook(note('a', 'Original'));
  const store = new MemoryStore({
    [BOOK_KEY]: deviceBook,
    [META_KEY]: {
      fileName: 'Actual.mynotes',
      source: 'device',
      androidUri: uri,
      fsLinked: false,
      dirty: false,
      lastSavedAt: 1000
    }
  });
  const bridge = new FakeAndroidBridge({
    files: { [uri]: serializeBook(deviceBook), [otherUri]: serializeBook(makeBook(note('b', 'Otro'))) },
    readName: 'Actual.mynotes',
    nextOpen: { ok: true, uri: otherUri, name: 'Otro.mynotes', text: serializeBook(makeBook(note('b', 'Otro'))), writable: true }
  });
  const platform = new Platform({ store, androidBridge: bridge, now: () => 25000 });
  await platform.ready;
  const saved = await platform.saveNotebook({ book: makeBook(note('a', 'Cambio local')) });
  assert.equal(saved.ok, true);

  const result = await platform.openNotebook();
  assert.ok(result);
  assert.equal(result.filePath, 'Otro.mynotes');
  assert.equal(platform.book.notes[0].title, 'Otro');
});

