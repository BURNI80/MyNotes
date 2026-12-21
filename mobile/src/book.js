export const APP_VERSION = 1;
export const DEFAULT_NOTE_TITLE = 'Nota sin título';
const NOTE_COLORS = new Set(['#91a6ff', '#a477ff', '#8fe1bf', '#ffc97b', '#ff8e9e', '#22d3ee', '#f2c2ff']);

export function defaultBook() {
  return { version: APP_VERSION, folders: [], notes: [] };
}

// Mantiene exactamente la misma normalización que electron-app/main.cjs para que
// el móvil y el escritorio escriban archivos .mynotes compatibles.
export function normalizeBook(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const folders = Array.isArray(value.folders)
    ? value.folders
      .filter((folder) => folder && typeof folder.id === 'string' && typeof folder.name === 'string')
      .map((folder) => ({ id: folder.id, name: folder.name.trim() || 'Sin nombre', pinned: folder.pinned === true }))
    : [];
  const folderIds = new Set(folders.map((folder) => folder.id));
  const now = new Date().toISOString();
  const notes = Array.isArray(value.notes)
    ? value.notes
      .filter((note) => note && typeof note.id === 'string')
      .map((note) => ({
        id: note.id,
        title: typeof note.title === 'string' && note.title.trim() ? note.title : DEFAULT_NOTE_TITLE,
        body: typeof note.body === 'string' ? note.body : '',
        format: note.format === 'html' ? 'html' : 'text',
        spellcheck: note.spellcheck !== false,
        color: NOTE_COLORS.has(note.color) ? note.color : null,
        pinned: note.pinned === true,
        passwordHash: typeof note.passwordHash === 'string' && note.passwordHash ? note.passwordHash : null,
        folder: typeof note.folder === 'string' && folderIds.has(note.folder) ? note.folder : null,
        createdAt: typeof note.createdAt === 'string' ? note.createdAt : (typeof note.updatedAt === 'string' ? note.updatedAt : now),
        updatedAt: typeof note.updatedAt === 'string' ? note.updatedAt : now
      }))
    : [];
  const visibleNotes = notes.filter((note) => note.title !== DEFAULT_NOTE_TITLE || note.body.replace(/<[^>]*>/g, '').trim());
  return { version: APP_VERSION, folders, notes: visibleNotes };
}

export function cloneBook(value) {
  return normalizeBook(value) || defaultBook();
}

export function serializeBook(value) {
  return JSON.stringify(cloneBook(value), null, 2);
}

export function parseNotebook(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('El archivo está vacío o no es un cuaderno válido.');
  let value;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('El archivo no es un cuaderno de Mis Notas válido.');
  }
  const book = normalizeBook(value);
  if (!book) throw new Error('El archivo no es un cuaderno de Mis Notas válido.');
  return book;
}

export function booksEqual(left, right) {
  return serializeBook(left) === serializeBook(right);
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function hashString(value) {
  let hash = 0x811c9dc5;
  const text = String(value);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function indexById(items) {
  return new Map(items.map((item) => [item.id, item]));
}

function unionOrder(localItems, remoteItems) {
  const seen = new Set();
  const ids = [];
  for (const item of [...localItems, ...remoteItems]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    ids.push(item.id);
  }
  return ids;
}

/**
 * Combina tres versiones del cuaderno: la última sincronizada (base), la local y
 * la remota. Conserva ambos lados ante ediciones simultáneas: la versión local
 * mantiene su id y la remota se guarda como una nota de conflicto.
 */
export function mergeBooks(baseValue, localValue, remoteValue, { now = () => new Date().toISOString() } = {}) {
  const base = normalizeBook(baseValue) || defaultBook();
  const local = normalizeBook(localValue) || defaultBook();
  const remote = normalizeBook(remoteValue) || defaultBook();

  const baseFolders = indexById(base.folders);
  const localFolders = indexById(local.folders);
  const remoteFolders = indexById(remote.folders);
  const mergedFolders = [];

  for (const id of unionOrder(local.folders, remote.folders)) {
    const baseFolder = baseFolders.get(id);
    const localFolder = localFolders.get(id);
    const remoteFolder = remoteFolders.get(id);
    let chosen = null;
    if (localFolder && remoteFolder) {
      if (stableStringify(localFolder) === stableStringify(remoteFolder)) chosen = localFolder;
      else if (baseFolder && stableStringify(localFolder) === stableStringify(baseFolder)) chosen = remoteFolder;
      else if (baseFolder && stableStringify(remoteFolder) === stableStringify(baseFolder)) chosen = localFolder;
      else chosen = localFolder;
    } else if (localFolder) {
      if (!baseFolder) chosen = localFolder;
      else if (stableStringify(localFolder) === stableStringify(baseFolder)) chosen = null;
      else chosen = localFolder;
    } else if (remoteFolder) {
      if (!baseFolder) chosen = remoteFolder;
      else if (stableStringify(remoteFolder) === stableStringify(baseFolder)) chosen = null;
      else chosen = remoteFolder;
    }
    if (chosen) mergedFolders.push(chosen);
  }

  const baseNotes = indexById(base.notes);
  const localNotes = indexById(local.notes);
  const remoteNotes = indexById(remote.notes);
  const mergedNotes = [];
  const conflictCopies = [];
  const conflicts = [];
  const usedIds = new Set();
  for (const item of [...local.notes, ...remote.notes, ...base.notes]) usedIds.add(item.id);

  const addConflictCopy = (remoteNote) => {
    const seed = hashString(`${remoteNote.id}|${stableStringify(remoteNote)}`);
    let id = `${remoteNote.id}--conflicto-${seed}`;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${remoteNote.id}--conflicto-${seed}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    const originalTitle = remoteNote.title || DEFAULT_NOTE_TITLE;
    const copyTitle = `${originalTitle} (conflicto)`;
    conflictCopies.push({ ...remoteNote, id, title: copyTitle, updatedAt: now() });
    conflicts.push({ noteId: remoteNote.id, title: originalTitle, copyId: id, copyTitle });
  };

  for (const id of unionOrder(local.notes, remote.notes)) {
    const baseNote = baseNotes.get(id);
    const localNote = localNotes.get(id);
    const remoteNote = remoteNotes.get(id);

    if (localNote && remoteNote) {
      const localText = stableStringify(localNote);
      const remoteText = stableStringify(remoteNote);
      if (localText === remoteText) {
        mergedNotes.push(localNote);
      } else if (baseNote && localText === stableStringify(baseNote)) {
        mergedNotes.push(remoteNote);
      } else if (baseNote && remoteText === stableStringify(baseNote)) {
        mergedNotes.push(localNote);
      } else {
        mergedNotes.push(localNote);
        addConflictCopy(remoteNote);
      }
    } else if (localNote) {
      if (!baseNote) mergedNotes.push(localNote);
      else if (stableStringify(localNote) === stableStringify(baseNote)) {
        // La nota no cambió en local y desapareció en remoto: se respeta el borrado.
      } else {
        // Cambió en local mientras tanto: se conserva para no perder trabajo.
        mergedNotes.push(localNote);
      }
    } else if (remoteNote) {
      if (!baseNote) mergedNotes.push(remoteNote);
      else if (stableStringify(remoteNote) === stableStringify(baseNote)) {
        // Desapareció en local y no cambió en remoto: se respeta el borrado.
      } else {
        // Cambió en remoto mientras tanto: se recupera.
        mergedNotes.push(remoteNote);
      }
    }
  }

  const book = normalizeBook({ version: APP_VERSION, folders: mergedFolders, notes: [...mergedNotes, ...conflictCopies] }) || defaultBook();
  return { book, conflicts };
}
