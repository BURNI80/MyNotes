const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { mergeBooks, normalizeBook } = require('../sync-core.cjs');
const { SyncHub } = require('../sync-hub.cjs');
const { SyncServer } = require('../sync-server.cjs');

function note(id, title, updatedAt = '2026-01-01T00:00:00.000Z') {
  return {
    id,
    title,
    body: `<p>${title}</p>`,
    format: 'html',
    spellcheck: true,
    pinned: false,
    sortOrder: 0,
    passwordHash: null,
    folder: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt
  };
}

function book(...notes) {
  return { version: 1, folders: [], notes };
}

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'misnotas-sync-'));
}

test('mergeBooks conserva sortOrder y crea copia de conflicto si ambos editan la misma nota', () => {
  const base = book(note('n1', 'Original'));
  const local = book({ ...note('n1', 'Local'), sortOrder: 7, updatedAt: '2026-01-02T00:00:00.000Z' });
  const remote = book({ ...note('n1', 'Remoto'), updatedAt: '2026-01-03T00:00:00.000Z' });
  const result = mergeBooks(base, local, remote, { now: () => '2026-01-04T00:00:00.000Z' });
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.book.notes.length, 2);
  assert.equal(result.book.notes[0].title, 'Local');
  assert.equal(result.book.notes[0].sortOrder, 7);
  assert.equal(result.book.notes[1].title, 'Remoto (conflicto)');
  assert.equal(normalizeBook(result.book).notes.length, 2);
});

test('SyncHub combina cambios de escritorio y móvil y conserva las bases', async () => {
  const dir = await tempDir();
  const statePath = path.join(dir, 'sync-state.json');
  const hub = new SyncHub({ statePath, now: () => '2026-01-05T00:00:00.000Z', persistDelay: 10 });
  await hub.ready;

  const desktop1 = book(note('pc', 'Nota del PC'), note('compartida', 'Base'));
  const firstDesktop = await hub.syncFromDesktop({ book: desktop1, filePath: 'C:/Notas/MisNotas.mynotes' });
  assert.equal(firstDesktop.book.notes.length, 2);
  assert.equal(hub.state.filePath, 'C:/Notas/MisNotas.mynotes');

  const mobile1 = book(note('movil', 'Nota del móvil'));
  const mobileResult = await hub.syncFromMobile({ book: mobile1, base: book() });
  assert.equal(mobileResult.book.notes.length, 3);

  // El escritorio aún no tiene la nota del móvil; al sincronizar debe recibirla.
  const secondDesktop = await hub.syncFromDesktop({ book: desktop1, filePath: 'C:/Notas/MisNotas.mynotes' });
  assert.deepEqual(secondDesktop.book.notes.map((item) => item.id).sort(), ['compartida', 'movil', 'pc']);

  // Ediciones simultáneas en notas distintas se combinan sin conflicto.
  const desktop2 = book(note('pc', 'Nota del PC editada', '2026-01-06T00:00:00.000Z'), note('compartida', 'Base'), note('movil', 'Nota del móvil'));
  const mobile2 = book(note('compartida', 'Base'), note('movil', 'Nota del móvil editada', '2026-01-06T00:00:00.000Z'), note('pc', 'Nota del PC'));
  await hub.syncFromDesktop({ book: desktop2, filePath: 'C:/Notas/MisNotas.mynotes' });
  const combined = await hub.syncFromMobile({ book: mobile2, base: secondDesktop.book });
  assert.equal(combined.conflicts.length, 0);
  assert.equal(combined.book.notes.find((item) => item.id === 'pc').title, 'Nota del PC editada');
  assert.equal(combined.book.notes.find((item) => item.id === 'movil').title, 'Nota del móvil editada');

  // La misma nota editada en ambos lados genera una copia de conflicto.
  const conflictDesktop = { ...combined.book, notes: combined.book.notes.map((item) => item.id === 'compartida' ? { ...item, title: 'Editada en PC', updatedAt: '2026-01-07T00:00:00.000Z' } : item) };
  const conflictMobile = { ...combined.book, notes: combined.book.notes.map((item) => item.id === 'compartida' ? { ...item, title: 'Editada en móvil', updatedAt: '2026-01-07T01:00:00.000Z' } : item) };
  await hub.syncFromDesktop({ book: conflictDesktop, filePath: 'C:/Notas/MisNotas.mynotes' });
  const conflictResult = await hub.syncFromMobile({ book: conflictMobile, base: combined.book });
  assert.equal(conflictResult.conflicts.length, 1);
  assert.ok(conflictResult.book.notes.some((item) => item.title === 'Editada en móvil'));
  assert.ok(conflictResult.book.notes.some((item) => item.title === 'Editada en PC (conflicto)'));

  await hub.flush();
  const reloaded = new SyncHub({ statePath });
  await reloaded.ready;
  assert.equal(reloaded.state.code, hub.state.code);
  assert.equal(reloaded.state.filePath, 'C:/Notas/MisNotas.mynotes');
  assert.ok(reloaded.state.book.notes.length >= 4);

  await fs.rm(dir, { recursive: true, force: true });
});

test('SyncServer exige el código y sincroniza el cuaderno por HTTP', async () => {
  const dir = await tempDir();
  const hub = new SyncHub({ statePath: path.join(dir, 'sync-state.json') });
  await hub.ready;
  await hub.resetForFile({ filePath: 'C:/Notas/Prueba.mynotes', book: book(note('pc', 'Nota del PC')) });
  const server = new SyncServer({ hub, host: '127.0.0.1', port: 0 });
  const info = await server.start();
  assert.equal(info.running, true);
  const baseUrl = `http://127.0.0.1:${server.port}`;

  const badPing = await fetch(`${baseUrl}/api/ping?code=INCORRECTO`);
  assert.equal(badPing.status, 401);
  const goodPing = await fetch(`${baseUrl}/api/ping?code=${hub.state.code}`);
  assert.equal(goodPing.status, 200);
  assert.equal((await goodPing.json()).deviceName, os.hostname());

  const mobileBook = book(note('movil', 'Nota del móvil'));
  const badSync = await fetch(`${baseUrl}/api/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'MAL', book: mobileBook, base: book() })
  });
  assert.equal(badSync.status, 401);

  const goodSync = await fetch(`${baseUrl}/api/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: hub.state.code, book: mobileBook, base: book() })
  });
  assert.equal(goodSync.status, 200);
  const payload = await goodSync.json();
  assert.equal(payload.ok, true);
  assert.deepEqual(payload.book.notes.map((item) => item.id).sort(), ['movil', 'pc']);

  await server.stop();
  await fs.rm(dir, { recursive: true, force: true });
});
