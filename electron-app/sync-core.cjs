const APP_VERSION = 1;
const DEFAULT_NOTE_TITLE = 'Nota sin título';
const NOTE_COLORS = new Set(['#91a6ff', '#a477ff', '#8fe1bf', '#ffc97b', '#ff8e9e', '#22d3ee', '#f2c2ff']);

function defaultBook() {
  return { version: APP_VERSION, folders: [], notes: [] };
}

function normalizeBook(value) {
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
      .map((note, index) => ({
        id: note.id,
        title: typeof note.title === 'string' && note.title.trim() ? note.title : DEFAULT_NOTE_TITLE,
        body: typeof note.body === 'string' ? note.body : '',
        format: note.format === 'html' ? 'html' : 'text',
        spellcheck: note.spellcheck !== false,
        color: NOTE_COLORS.has(note.color) ? note.color : null,
        pinned: note.pinned === true,
        sortOrder: Number.isFinite(Number(note.sortOrder)) ? Number(note.sortOrder) : index,
        passwordHash: typeof note.passwordHash === 'string' && note.passwordHash ? note.passwordHash : null,
        folder: typeof note.folder === 'string' && folderIds.has(note.folder) ? note.folder : null,
        createdAt: typeof note.createdAt === 'string' ? note.createdAt : (typeof note.updatedAt === 'string' ? note.updatedAt : now),
        updatedAt: typeof note.updatedAt === 'string' ? note.updatedAt : now
      }))
    : [];
  const visibleNotes = notes.filter((note) => note.title !== DEFAULT_NOTE_TITLE || note.body.replace(/<[^>]*>/g, '').trim());
  return { version: APP_VERSION, folders, notes: visibleNotes };
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function hashString(value) {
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
function mergeBooks(baseValue, localValue, remoteValue, { now = () => new Date().toISOString() } = {}) {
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
      else if (stableStringify(localNote) !== stableStringify(baseNote)) mergedNotes.push(localNote);
    } else if (remoteNote) {
      if (!baseNote) mergedNotes.push(remoteNote);
      else if (stableStringify(remoteNote) !== stableStringify(baseNote)) mergedNotes.push(remoteNote);
    }
  }

  const book = normalizeBook({ version: APP_VERSION, folders: mergedFolders, notes: [...mergedNotes, ...conflictCopies] }) || defaultBook();
  return { book, conflicts };
}

module.exports = {
  APP_VERSION,
  DEFAULT_NOTE_TITLE,
  defaultBook,
  normalizeBook,
  stableStringify,
  hashString,
  mergeBooks
};
