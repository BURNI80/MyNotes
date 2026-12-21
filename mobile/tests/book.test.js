import test from 'node:test';
import assert from 'node:assert/strict';
import {
  booksEqual,
  defaultBook,
  hashString,
  mergeBooks,
  normalizeBook,
  parseNotebook,
  serializeBook,
  stableStringify,
  DEFAULT_NOTE_TITLE
} from '../src/book.js';

function note(id, overrides = {}) {
  return {
    id,
    title: `Nota ${id}`,
    body: `Contenido ${id}`,
    format: 'html',
    spellcheck: true,
    pinned: false,
    passwordHash: null,
    folder: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

function book(notes = [], folders = []) {
  return { version: 1, folders, notes };
}

test('normalizeBook completa valores, descarta notas vacías y limpia referencias', () => {
  const result = normalizeBook({
    version: 99,
    folders: [{ id: 'f1', name: '  Trabajo  ' }, { name: 'sin id' }],
    notes: [
      { id: 'n1', title: '  Hola  ', body: 'mundo', format: 'html', folder: 'f1', pinned: true, spellcheck: false, passwordHash: 'abc' },
      { id: 'n2', title: '', body: '' },
      { id: 'n3', title: '', body: '<p>  </p>' },
      { title: 'sin id', body: 'x' },
      { id: 'n4', title: 'Otra', body: 'texto', folder: 'no-existe', format: 'raro' }
    ]
  });
  assert.equal(result.version, 1);
  assert.deepEqual(result.folders, [{ id: 'f1', name: 'Trabajo', pinned: false }]);
  assert.equal(result.notes.length, 2);
  const first = result.notes[0];
  assert.equal(first.id, 'n1');
  assert.equal(first.folder, 'f1');
  assert.equal(first.pinned, true);
  assert.equal(first.spellcheck, false);
  assert.equal(first.passwordHash, 'abc');
  assert.equal(first.format, 'html');
  assert.equal(first.createdAt, first.updatedAt);
  const second = result.notes[1];
  assert.equal(second.id, 'n4');
  assert.equal(second.folder, null);
  assert.equal(second.format, 'text');
  assert.equal(second.title, 'Otra');
  assert.equal(normalizeBook(null), null);
  assert.equal(normalizeBook('texto'), null);
});

test('parseNotebook acepta BOM y rechaza contenido inválido', () => {
  const parsed = parseNotebook(`\uFEFF${JSON.stringify(book([note('a')]))}`);
  assert.equal(parsed.notes[0].id, 'a');
  assert.throws(() => parseNotebook(''), /vacío/);
  assert.throws(() => parseNotebook('no es json'), /no es un cuaderno/);
  assert.throws(() => parseNotebook('[]'), /no es un cuaderno/);
});

test('serializeBook es estable y booksEqual ignora propiedades no normalizadas', () => {
  const left = book([note('a', { extra: 1 })]);
  const right = book([note('a')]);
  assert.equal(serializeBook(left), serializeBook(right));
  assert.equal(booksEqual(left, right), true);
  assert.equal(stableStringify({ b: 1, a: [2, { d: 3, c: 4 }] }), '{"a":[2,{"c":4,"d":3}],"b":1}');
  assert.match(hashString('hola'), /^[0-9a-f]{8}$/);
});

test('mergeBooks conserva cambios simultáneos en notas distintas', () => {
  const base = book([note('a', { body: 'A0' }), note('b', { body: 'B0' })]);
  const local = book([note('a', { body: 'A-local' }), note('b', { body: 'B0' })]);
  const remote = book([note('a', { body: 'A0' }), note('b', { body: 'B-remoto' })]);
  const merged = mergeBooks(base, local, remote);
  assert.deepEqual(merged.book.notes.map((n) => [n.id, n.body]), [['a', 'A-local'], ['b', 'B-remoto']]);
  assert.deepEqual(merged.conflicts, []);
});

test('mergeBooks crea una copia de conflicto determinista ante ediciones incompatibles', () => {
  const base = book([note('a', { body: 'original', title: 'Diario' })]);
  const local = book([note('a', { body: 'versión local', title: 'Diario' })]);
  const remote = book([note('a', { body: 'versión remota', title: 'Diario' })]);
  const options = { now: () => '2026-06-01T10:00:00.000Z' };
  const first = mergeBooks(base, local, remote, options);
  const second = mergeBooks(base, local, remote, options);
  assert.deepEqual(first, second);
  assert.equal(first.conflicts.length, 1);
  const conflict = first.conflicts[0];
  assert.equal(first.book.notes.length, 2);
  const localNote = first.book.notes.find((n) => n.id === 'a');
  const copy = first.book.notes.find((n) => n.id === conflict.copyId);
  assert.equal(localNote.body, 'versión local');
  assert.equal(copy.body, 'versión remota');
  assert.equal(copy.title, 'Diario (conflicto)');
  assert.equal(copy.updatedAt, '2026-06-01T10:00:00.000Z');
  assert.match(copy.id, /^a--conflicto-[0-9a-f]{8}$/);
  assert.equal(conflict.noteId, 'a');
  assert.equal(conflict.copyTitle, 'Diario (conflicto)');
});

test('mergeBooks respeta altas y borrados en ambos lados', () => {
  const base = book([note('vieja'), note('quitada-local'), note('quitada-remota')]);
  const local = book([note('quitada-remota'), note('nueva-local'), note('cambiada-y-borrada', { body: 'local cambio' })]);
  const remote = book([note('nueva-remota'), note('quitada-local'), note('cambiada-y-borrada-remota', { body: 'remoto' })]);
  const merged = mergeBooks(base, local, remote, { now: () => '2026-06-01T10:00:00.000Z' });
  const ids = merged.book.notes.map((n) => n.id);
  assert.ok(ids.includes('nueva-local'));
  assert.ok(ids.includes('nueva-remota'));
  // 'quitada-local' sigue en remoto sin cambios respecto a base → se respeta el borrado local.
  assert.ok(!ids.includes('quitada-local'));
  // 'quitada-remota' sigue en local sin cambios respecto a base → se respeta el borrado remoto.
  assert.ok(!ids.includes('quitada-remota'));
  // 'vieja' desapareció en ambos → no vuelve.
  assert.ok(!ids.includes('vieja'));
  // 'cambiada-y-borrada' cambió en local y desapareció en remoto → se conserva.
  const kept = merged.book.notes.find((n) => n.id === 'cambiada-y-borrada');
  assert.equal(kept.body, 'local cambio');
});

test('mergeBooks resuelve carpetas y notas con el mismo cambio en ambos lados', () => {
  const base = book([note('a')], [{ id: 'f1', name: 'Uno', pinned: false }]);
  const local = book([note('a', { pinned: true })], [{ id: 'f1', name: 'Uno', pinned: false }, { id: 'f2', name: 'Local', pinned: false }]);
  const remote = book([note('a', { pinned: true })], [{ id: 'f1', name: 'Renombrada', pinned: false }, { id: 'f3', name: 'Remota', pinned: true }]);
  const merged = mergeBooks(base, local, remote);
  assert.equal(merged.conflicts.length, 0);
  assert.equal(merged.book.notes.length, 1);
  assert.equal(merged.book.notes[0].pinned, true);
  const folders = Object.fromEntries(merged.book.folders.map((f) => [f.id, f.name]));
  assert.equal(folders.f3, 'Remota');
  assert.equal(folders.f2, 'Local');
  // Cambio de nombre solo en remoto: se aplica en la fusión.
  assert.equal(folders.f1, 'Renombrada');
});

test('defaultBook está vacío y normalizado', () => {
  assert.deepEqual(normalizeBook(defaultBook()), defaultBook());
  assert.equal(DEFAULT_NOTE_TITLE, 'Nota sin título');
});
