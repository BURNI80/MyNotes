const APP_VERSION = 1;
const DEFAULT_NOTE_TITLE = 'Nota sin título';
const NOTE_COLORS = new Set(['#91a6ff', '#a477ff', '#8fe1bf', '#ffc97b', '#ff8e9e', '#22d3ee', '#f2c2ff']);

function defaultBook() {
  return { version: APP_VERSION, folders: [], notes: [], trash: [] };
}

function normalizeNote(note, index, folderIds, now, inTrash = false) {
  return {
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
    updatedAt: typeof note.updatedAt === 'string' ? note.updatedAt : now,
    ...(inTrash && typeof note.deletedAt === 'string' ? { deletedAt: note.deletedAt } : {})
  };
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
      .map((note, index) => normalizeNote(note, index, folderIds, now))
    : [];
  const trash = Array.isArray(value.trash)
    ? value.trash
      .filter((note) => note && typeof note.id === 'string')
      .map((note, index) => normalizeNote(note, index, folderIds, now, true))
    : [];
  const visibleNotes = notes.filter((note) => note.title !== DEFAULT_NOTE_TITLE || note.body.replace(/<[^>]*>/g, '').trim());
  return { version: APP_VERSION, folders, notes: visibleNotes, trash };
}

module.exports = {
  APP_VERSION,
  DEFAULT_NOTE_TITLE,
  defaultBook,
  normalizeBook
};
