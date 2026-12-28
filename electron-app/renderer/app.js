const $ = (selector) => document.querySelector(selector);
const state = {
  book: { version: 1, folders: [], notes: [], trash: [] }, filePath: '', activeFolder: null, activeNote: null, view: 'notes',
  tabs: [], previewTab: null, closedTabs: [], expandedProjects: new Set(), query: '', saveTimer: null, toastTimer: null,
  contextNote: null, contextProject: null, tableCell: null, lastRange: null, deleteTarget: null, contextImage: null, dragChecklistItem: null, dragChecklistPointerX: 0, dragImage: null, dragSeparator: null, dragSidebarNote: null, dragSidebarFolder: null, dragSidebarPinned: false, unlockedNotes: new Set(), lockTarget: null, lockReturn: null, lockMode: null, linkRange: null, linkAnchor: null, referenceRange: null, findMatches: [], findIndex: -1, findNote: null, renameTarget: null
};
const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;' }[char]));
const plainText = (note) => note.format === 'html' ? String(note.body).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : String(note.body).replace(/\s+/g, ' ').trim();
const isBlankNote = (note) => note.title === 'Nota sin título' && !plainText(note);
const isNoteLocked = (note) => Boolean(note?.passwordHash) && !state.unlockedNotes.has(note?.id);
const notePreviewText = (note) => isNoteLocked(note) ? 'Nota protegida con contraseña' : (plainText(note) || 'Sin contenido');
const matchesQuery = (note) => !state.query || `${note.title} ${isNoteLocked(note) ? '' : plainText(note)}`.toLowerCase().includes(state.query.toLowerCase());
const sortNotes = (notes) => [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
const nextNoteSortOrder = (folder = null, pinned = false) => { const orders = state.book.notes.filter((note) => note.folder === folder && note.pinned === pinned).map((note) => Number(note.sortOrder)).filter(Number.isFinite); return orders.length ? Math.max(...orders) + 1 : 0; };
const notesInView = () => state.view === 'trash' ? sortNotes((state.book.trash || []).filter((note) => matchesQuery(note))) : sortNotes(state.book.notes.filter((note) => !note.folder && !isBlankNote(note) && matchesQuery(note)));

function showToast(message) { const toast = $('#toast'); toast.textContent = message; toast.classList.add('show'); clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => toast.classList.remove('show'), 2200); }
function markSaving(status = 'ready', message = '') { const dot = $('#sync-dot'); if (!dot) return; dot.classList.remove('ready', 'pending', 'error'); const isError = status === 'error'; dot.classList.add(isError ? 'error' : (status === 'pending' || status === 'saving' ? 'pending' : 'ready')); const label = isError ? `Error al guardar${message ? `: ${message}` : ''}` : (status === 'pending' || status === 'saving' ? 'Hay cambios pendientes de guardar' : 'Todo guardado'); dot.setAttribute('aria-label', label); if (isError) dot.dataset.tooltip = label; else delete dot.dataset.tooltip; }
function renderFileLocation(filePath) { const label = $('#file-location'); const icon = $('#file-location-icon'); if (!label || !icon) return; const isOneDrive = /onedrive/i.test(filePath || ''); label.textContent = isOneDrive ? 'OneDrive' : (filePath || 'Cuaderno local'); icon.textContent = isOneDrive ? 'cloud' : 'folder'; label.title = filePath || 'Cuaderno local'; }
function hideContextMenu() { $('#note-context-menu').classList.remove('visible'); $('#project-context-menu').classList.remove('visible'); $('#table-context-menu')?.classList.remove('visible'); $('#image-context-menu')?.classList.remove('visible'); state.contextNote = null; state.contextProject = null; state.tableCell = null; state.contextImage = null; }
function showTableContextMenu(event, cell) { event.preventDefault(); state.tableCell = cell; const menu = $('#table-context-menu'); menu.classList.add('visible'); menu.style.left = `${Math.min(event.clientX, window.innerWidth - 210)}px`; menu.style.top = `${Math.min(event.clientY, window.innerHeight - 230)}px`; }
function updateTable() { const body = $('#note-body'); if (body) body.dispatchEvent(new Event('input', { bubbles: true })); }
function ensureTableColumns(table, rebalance = false) { let colgroup = table.querySelector('colgroup'); const count = table.rows[0]?.cells.length || 0; if (!colgroup) { colgroup = document.createElement('colgroup'); table.insertBefore(colgroup, table.firstChild); } while (colgroup.children.length > count) colgroup.lastElementChild.remove(); while (colgroup.children.length < count) colgroup.appendChild(document.createElement('col')); if (rebalance && count) Array.from(colgroup.children).forEach((col) => { col.style.width = `${100 / count}%`; }); return colgroup; }
function replaceTableCell(cell, tagName) { const replacement = document.createElement(tagName); replacement.innerHTML = cell.innerHTML; replacement.contentEditable = 'true'; replacement.className = cell.className; for (const attribute of cell.attributes) if (attribute.name !== 'contenteditable' && attribute.name !== 'class') replacement.setAttribute(attribute.name, attribute.value); cell.replaceWith(replacement); return replacement; }
function setTableHeader(table, enabled) { if (!table.rows.length) return; const firstRow = table.rows[0]; Array.from(firstRow.cells).forEach((cell) => { const isHeader = cell.tagName.toLowerCase() === 'th'; if (enabled && !isHeader) replaceTableCell(cell, 'th'); if (!enabled && isHeader) replaceTableCell(cell, 'td'); }); }
function tableAction(action) { const cell = state.tableCell; const table = cell?.closest('.note-table'); if (!cell || !table) return; const row = cell.parentElement; const column = cell.cellIndex; const hadHeader = table.rows[0]?.cells[0]?.tagName.toLowerCase() === 'th'; ensureTableColumns(table); if (action === 'add-row') { const newRow = table.insertRow(row.rowIndex + 1); const count = table.rows[0]?.cells.length || 0; for (let index = 0; index < count; index += 1) { const newCell = newRow.insertCell(); newCell.contentEditable = 'true'; } } if (action === 'add-column') Array.from(table.rows).forEach((currentRow) => { const newCell = currentRow.insertCell(column + 1); newCell.contentEditable = 'true'; if (currentRow.rowIndex === 0 && hadHeader) replaceTableCell(newCell, 'th'); }); if (action === 'delete-row' && table.rows.length > 1) row.remove(); if (action === 'delete-column' && (table.rows[0]?.cells.length || 0) > 1) Array.from(table.rows).forEach((currentRow) => currentRow.deleteCell(column)); if (action === 'add-header') setTableHeader(table, true); if (action === 'remove-header') setTableHeader(table, false); if (action === 'merge-right' && cell.nextElementSibling) { const next = cell.nextElementSibling; cell.colSpan = (cell.colSpan || 1) + (next.colSpan || 1); if (next.innerHTML.trim()) cell.insertAdjacentHTML('beforeend', `<br>${next.innerHTML}`); next.remove(); } if (action === 'split-cell' && (cell.colSpan || 1) > 1) { const span = cell.colSpan; cell.colSpan = 1; for (let index = 1; index < span; index += 1) { const newCell = document.createElement(cell.tagName.toLowerCase()); newCell.contentEditable = 'true'; cell.after(newCell); } } if (action === 'delete-table') table.remove(); if (table.isConnected) ensureTableColumns(table, true); hideContextMenu(); updateTable(); }
function noteLockMarkup(note) { if (!note?.passwordHash || state.unlockedNotes.has(note.id)) return ''; return '<span class="material-symbols-rounded note-lock locked" title="Nota bloqueada" aria-label="Nota bloqueada">lock</span>'; }
function noteRowMarkup(note, extraClass = '') { const title = escapeHtml(note.title || 'Nota sin título'); const colorDot = note.color ? `<span class="note-color-dot" style="--note-accent:${note.color}" title="Nota con color"></span>` : ''; const status = `${colorDot}${noteLockMarkup(note)}${note.pinned ? '<span class="material-icons note-pin">push_pin</span>' : ''}`; const trashActions = state.view === 'trash' ? `<div class="trash-note-actions"><button type="button" data-trash-restore="${escapeHtml(note.id)}" title="Restaurar nota"><span class="material-symbols-rounded">restore</span></button><button type="button" data-trash-delete="${escapeHtml(note.id)}" title="Eliminar para siempre"><span class="material-symbols-rounded">delete_forever</span></button></div>` : `<button type="button" class="note-card-more" data-note-more="${escapeHtml(note.id)}" aria-label="Más opciones de ${title}"><span class="material-symbols-rounded">more_horiz</span></button>`; const colorClass = note.color ? 'has-note-color' : ''; const colorStyle = note.color ? `style="--note-accent:${note.color}"` : ''; return `<div class="note-card-row ${colorClass} ${state.view === 'trash' ? 'trash-note-row' : ''} ${state.activeNote === note.id ? 'active' : ''}" ${colorStyle} draggable="${state.view !== 'trash'}" data-note-row="${escapeHtml(note.id)}" data-note-folder="${escapeHtml(note.folder || '')}" data-note-pinned="${String(Boolean(note.pinned))}"><button class="note-card ${extraClass} ${state.activeNote === note.id ? 'active' : ''}" data-note="${escapeHtml(note.id)}" title="${title}"><div class="note-card-title"><span>${title}</span><span class="note-card-status">${status}</span></div><div class="note-card-preview">${escapeHtml(notePreviewText(note))}</div></button>${trashActions}</div>`; }
function renderFolders() { const projects = [...state.book.folders].sort((a, b) => Number(b.pinned) - Number(a.pinned)); $('#folders').innerHTML = projects.length ? projects.map((folder) => { const expanded = state.expandedProjects.has(folder.id); const children = sortNotes(state.book.notes.filter((note) => note.folder === folder.id && !isBlankNote(note) && matchesQuery(note))); return `<section class="project-group ${expanded ? 'expanded' : ''}" data-project-id="${escapeHtml(folder.id)}"><div class="project-row"><button class="project-toggle" data-project-toggle="${escapeHtml(folder.id)}"><span class="project-chevron">${expanded ? '⌄' : '›'}</span><span class="material-symbols-rounded project-icon">folder</span><span class="folder-name">${escapeHtml(folder.name)}</span></button>${folder.pinned ? '<span class="material-icons project-pin">push_pin</span>' : ''}<button type="button" class="project-more" data-project-more="${escapeHtml(folder.id)}" aria-label="Más opciones de ${escapeHtml(folder.name)}"><span class="material-symbols-rounded">more_horiz</span></button><button class="folder-delete" data-delete-folder="${escapeHtml(folder.id)}" title="Eliminar proyecto">×</button></div>${expanded ? `<div class="project-notes">${children.length ? children.map((note) => noteRowMarkup(note, 'project-note')).join('') : '<div class="empty-projects">Proyecto vacío</div>'}</div>` : ''}</section>`; }).join('') : '<div class="empty-projects">Sin proyectos todavía</div>'; }
function renderNotes() { const notes = notesInView(); const inTrash = state.view === 'trash'; $('#notes-heading-label').textContent = inTrash ? 'Papelera' : 'Notas'; $('#note-count').textContent = inTrash ? '—' : notes.length; const trashButton = $('#trash-nav'); trashButton.classList.toggle('active', inTrash); trashButton.title = inTrash ? 'Volver a notas' : 'Abrir papelera'; trashButton.setAttribute('aria-label', trashButton.title); trashButton.innerHTML = `<span class="material-symbols-rounded">${inTrash ? 'arrow_back' : 'delete'}</span><span id="trash-count" class="trash-count">${(state.book.trash || []).length}</span>`; $('#note-list').innerHTML = notes.length ? notes.map((note) => noteRowMarkup(note)).join('') : `<div class="empty-notes">${inTrash ? 'La papelera está vacía.' : 'No hay notas aquí todavía.'}</div>`; }
function renderTabs() { $('#tabs').innerHTML = state.tabs.map((id) => { const note = state.book.notes.find((item) => item.id === id); if (!note) return ''; return `<div class="tab ${state.activeNote === id ? 'active' : ''} ${state.previewTab === id ? 'preview' : ''}" data-tab="${escapeHtml(id)}"><button class="tab-title" data-note="${escapeHtml(id)}">${escapeHtml(note.title || 'Sin título')}</button><button class="tab-close" data-close-tab="${escapeHtml(id)}" title="Cerrar pestaña">×</button></div>`; }).join(''); }
function bodyAsHtml(note) { return note.format === 'html' ? note.body : escapeHtml(note.body).replace(/\n/g, '<br>'); }
function renderEditor() { const note = state.book.notes.find((item) => item.id === state.activeNote); const editor = $('#editor'); state.lastRange = null; if (state.findNote && state.findNote !== note?.id) { resetFindBar(); closeFindBar(); } if (!note) { editor.className = 'editor empty-editor'; editor.innerHTML = '<div class="empty-state"><div class="empty-glyph">✦</div><h1>Tu espacio para pensar</h1><p>Crea una nota nueva o selecciona una de tu cuaderno.</p><button id="empty-new" class="primary-button">Crear nota</button></div>'; return; } if (isNoteLocked(note)) { resetFindBar(); closeFindBar(); editor.className = 'editor locked-editor'; editor.innerHTML = '<div class="locked-state"><div class="locked-glyph"><span class="material-symbols-rounded">lock</span></div><h1>Nota protegida</h1><p>Esta nota está bloqueada. Introduce la contraseña para ver y editar su contenido.</p><div class="locked-actions"><button type="button" id="unlock-note" class="primary-button">Desbloquear</button><button type="button" id="remove-note-lock" class="quiet-button">Quitar protección</button></div></div>'; const unlockButton = editor.querySelector('#unlock-note'); const removeLockButton = editor.querySelector('#remove-note-lock'); if (unlockButton) unlockButton.addEventListener('click', () => openLockDialog(note.id)); if (removeLockButton) removeLockButton.addEventListener('click', () => openRemoveLockDialog(note.id)); return; } editor.className = 'editor'; editor.innerHTML = `<div class="editor-inner"><div class="editor-tools"><div class="format-tools"><button data-command="bold" title="Negrita"><b>B</b></button><button data-command="italic" title="Cursiva"><i>I</i></button><button data-command="underline" title="Subrayado"><u>U</u></button><button data-command="strikeThrough" title="Tachado"><s>S</s></button><span class="tool-divider"></span><button data-command="insertUnorderedList" title="Lista con viñetas"><span class="material-symbols-rounded">format_list_bulleted</span></button><button data-command="insertOrderedList" title="Lista numerada"><span class="material-symbols-rounded">format_list_numbered</span></button><button data-block="H1" title="Título H1">H1</button><button data-block="H2" title="Título H2">H2</button><button data-block="H3" title="Título H3">H3</button><div class="color-picker-wrap"><button id="font-color-trigger" class="color-trigger" title="Color del texto"><span></span></button><div id="color-palette" class="color-palette"><button data-color="#dfe3ef" title="Color por defecto">A</button><button data-color="#ff8e9e" title="Rojo">A</button><button data-color="#ffc97b" title="Amarillo">A</button><button data-color="#8fe1bf" title="Verde">A</button><button data-color="#8fb4ff" title="Azul">A</button><button data-color="#c09bff" title="Violeta">A</button><button data-color="#f59e0b" title="Ámbar">A</button><button data-color="#22d3ee" title="Cian">A</button><button data-color="#f472b6" title="Rosa">A</button><button data-color="#a3e635" title="Lima">A</button><button id="open-color-picker" title="Más colores">＋</button><input id="font-color" type="color" value="#dfe3ef" /></div></div><div class="highlight-wrap"><button id="highlight-trigger" class="highlight-trigger" title="Resaltar fondo"><span class="material-symbols-rounded">highlight</span></button><div id="highlight-palette" class="color-palette"><button data-highlight="#fff3a3" title="Amarillo">A</button><button data-highlight="#b9f5d0" title="Verde">A</button><button data-highlight="#bcd7ff" title="Azul">A</button><button data-highlight="#f2c2ff" title="Violeta">A</button><button data-highlight="#ffd6a5" title="Melocotón">A</button><button data-highlight="#d9f99d" title="Lima">A</button><button data-highlight="#c4b5fd" title="Lavanda">A</button><button data-highlight="#fecdd3" title="Rosa suave">A</button><button data-highlight="transparent" title="Quitar fondo">×</button><button id="open-highlight-picker" title="Más colores">＋</button><input id="highlight-color" type="color" value="#fff3a3" /></div></div></div><div class="editor-actions"><button id="spellcheck-toggle" class="spellcheck-toggle ${note.spellcheck !== false ? 'enabled' : ''}" title="Corrector ortográfico" aria-label="Activar o desactivar corrector ortográfico" aria-pressed="${note.spellcheck !== false}"><span class="material-symbols-rounded">spellcheck</span></button><button id="note-search-toggle" class="note-search-toggle" title="Buscar en esta nota" aria-label="Buscar en esta nota"><span class="material-symbols-rounded">search</span></button></div></div><input id="note-title" class="title-input" value="${escapeHtml(note.title)}" placeholder="Nota sin título" /><div class="meta-row"><span>Creada ${new Date(note.createdAt || note.updatedAt || Date.now()).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}</span><span>·</span><span>Actualizada ${new Date(note.updatedAt || Date.now()).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}</span><span>·</span><select id="note-folder"><option value="">Sin proyecto</option>${state.book.folders.map((folder) => `<option value="${escapeHtml(folder.id)}" ${folder.id === note.folder ? 'selected' : ''}>${escapeHtml(folder.name)}</option>`).join('')}</select></div><div id="note-body" class="body-input" contenteditable="true" spellcheck="${note.spellcheck !== false}" data-placeholder="Empieza a escribir…">${bodyAsHtml(note)}</div></div>`; editor.querySelectorAll('.checklist-item').forEach(ensureChecklistHandle); editor.querySelectorAll('[title]').forEach((item) => { item.dataset.tip = item.title; item.removeAttribute('title'); }); $('#note-title').focus(); }
function renderAll() { renderFolders(); renderNotes(); renderTabs(); renderEditor(); const active = state.book.notes.find((note) => note.id === state.activeNote); const activeBody = $('#note-body'); if (activeBody && active && ensureHeadingIds(activeBody)) { active.body = activeBody.innerHTML; active.format = 'html'; queueSave(); } const locked = isNoteLocked(active); if ($('#note-body')) $('#note-body').contentEditable = String(!locked); if ($('#note-title')) $('#note-title').disabled = locked; document.querySelectorAll('.table-resize-handle').forEach((handle) => handle.remove()); document.querySelectorAll('.note-image-wrap').forEach(ensureImageHandles); document.querySelectorAll('.note-separator').forEach(ensureSeparatorHandle); addAdvancedTools(); const findInput = $('#find-input'); if (!$('#find-bar')?.hidden && findInput?.value.trim() && state.findNote === state.activeNote) updateFindResults(); }
const bytesToHex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
function hexToBytes(hex) { const clean = String(hex).replace(/[^0-9a-f]/gi, ''); const bytes = new Uint8Array(Math.floor(clean.length / 2)); for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(clean.slice(index * 2, index * 2 + 2), 16); return bytes; }
function randomHex(length = 16) { const bytes = new Uint8Array(length); if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(bytes); else for (let index = 0; index < length; index += 1) bytes[index] = Math.floor(Math.random() * 256); return bytesToHex(bytes); }
function safeEqual(left, right) { const first = String(left); const second = String(right); if (first.length !== second.length) return false; let diff = 0; for (let index = 0; index < first.length; index += 1) diff |= first.charCodeAt(index) ^ second.charCodeAt(index); return diff === 0; }
async function sha256Hex(value) { const data = new TextEncoder().encode(String(value)); if (!globalThis.crypto?.subtle) return bytesToHex(data); const digest = await crypto.subtle.digest('SHA-256', data); return bytesToHex(new Uint8Array(digest)); }
async function hashPassword(value) { const password = String(value); const salt = randomHex(16); if (globalThis.crypto?.subtle) { try { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: hexToBytes(salt), iterations: 120000, hash: 'SHA-256' }, key, 256); return `pbkdf2$120000$${salt}$${bytesToHex(new Uint8Array(bits))}`; } catch { /* Usa el respaldo con SHA-256. */ } } return `sha256$${salt}$${await sha256Hex(`${salt}:${password}`)}`; }
async function verifyNotePassword(note, value) { const stored = String(note?.passwordHash || ''); if (!stored) return true; const password = String(value); if (stored.startsWith('pbkdf2$')) { const [, iterations, salt, hash] = stored.split('$'); if (!globalThis.crypto?.subtle || !salt || !hash) return false; try { const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: hexToBytes(salt), iterations: Number(iterations) || 120000, hash: 'SHA-256' }, key, 256); return safeEqual(bytesToHex(new Uint8Array(bits)), hash); } catch { return false; } } if (stored.startsWith('sha256$')) { const [, salt, hash] = stored.split('$'); if (!salt || !hash) return false; return safeEqual(await sha256Hex(`${salt}:${password}`), hash); } if (safeEqual(bytesToHex(new TextEncoder().encode(password)), stored)) return true; return safeEqual(await sha256Hex(password), stored); }
async function activateNote(id, preview = true) { const note = state.book.notes.find((item) => item.id === id); if (!note) return; if (isNoteLocked(note)) { openLockDialog(id, { id, preview }); return; } const existing = state.tabs.includes(id); if (preview && state.previewTab && state.tabs.includes(state.previewTab) && state.previewTab !== id) { const previewIndex = state.tabs.indexOf(state.previewTab); if (existing) state.tabs.splice(previewIndex, 1); else state.tabs[previewIndex] = id; } else if (!existing) state.tabs.push(id); state.tabs = [...new Set(state.tabs)]; state.activeNote = id; state.previewTab = preview && !existing ? id : null; hideContextMenu(); renderAll(); }
function promoteActiveTab() { if (state.previewTab === state.activeNote) state.previewTab = null; }
function newNote() { state.view = 'notes'; const now = new Date().toISOString(); const note = { id: makeId(), title: 'Nota sin título', body: '', format: 'html', spellcheck: true, pinned: false, sortOrder: nextNoteSortOrder(null, false), folder: null, createdAt: now, updatedAt: now }; state.book.notes.unshift(note); activateNote(note.id, false); }
function closeTab(id) { if (!state.tabs.includes(id)) return; const note = state.book.notes.find((item) => item.id === id); if (note && isBlankNote(note)) { state.book.notes = state.book.notes.filter((item) => item.id !== id); state.tabs = state.tabs.filter((tabId) => tabId !== id); if (state.activeNote === id) state.activeNote = state.tabs.at(-1) || null; if (state.previewTab === id) state.previewTab = null; renderAll(); return; } state.closedTabs = [id, ...state.closedTabs.filter((closedId) => closedId !== id)].slice(0, 30); state.tabs = state.tabs.filter((tabId) => tabId !== id); if (state.activeNote === id) state.activeNote = state.tabs.at(-1) || null; if (state.previewTab === id) state.previewTab = null; renderAll(); }
function reopenClosedTab() { const id = state.closedTabs.shift(); if (!id || !state.book.notes.some((note) => note.id === id)) { showToast('No hay pestañas cerradas'); return; } activateNote(id, false); }
function queueSave() { clearTimeout(state.saveTimer); markSaving('pending'); state.saveTimer = setTimeout(saveNow, 650); }
let pendingNotebookSave = Promise.resolve();
let restartingForUpdate = false;
async function saveNow() {
  if (!state.filePath) return true;
  const payload = { filePath: state.filePath, book: state.book };
  const save = pendingNotebookSave.then(async () => {
    markSaving('saving');
    try { await window.notesApi.saveNotebook(payload); markSaving('ready'); return true; }
    catch (error) { markSaving('error', error.message); showToast(error.message); return false; }
  });
  pendingNotebookSave = save;
  return save;
}

async function installAppUpdate(install) {
  const shell = $('.app-shell');
  shell.inert = true;
  clearTimeout(state.saveTimer);
  try {
    if (!await saveNow()) throw new Error('No se pudieron guardar las notas. Vuelve a intentarlo.');
    restartingForUpdate = Boolean(window.notesUpdate);
    await install();
  } catch (error) {
    restartingForUpdate = false;
    throw error;
  } finally {
    shell.inert = false;
  }
}
async function saveAs() { try { const result = await window.notesApi.saveAsNotebook({ filePath: state.filePath, book: state.book }); if (result) { state.filePath = result.filePath; renderFileLocation(state.filePath); markSaving('ready'); showToast('Cuaderno guardado'); } } catch (error) { markSaving('error', error.message); showToast(error.message); } }
async function openNotebook() { try { const result = await window.notesApi.openNotebook(); if (!result) return; state.book = result.book; state.filePath = result.filePath; renderFileLocation(state.filePath); state.tabs = []; state.previewTab = null; state.closedTabs = []; state.activeNote = null; state.activeFolder = null; state.unlockedNotes = new Set(); renderAll(); markSaving('ready'); if (result.recovered) showToast('Se recuperó una copia de seguridad'); } catch (error) { markSaving('error', error.message); showToast(error.message); } }
function openProjectDialog() { const dialog = $('#project-dialog'); dialog.hidden = false; $('#project-name').value = ''; requestAnimationFrame(() => $('#project-name').focus()); }
function closeProjectDialog() { $('#project-dialog').hidden = true; }
function createProject(name) { if (!name || !name.trim()) return; const project = { id: makeId(), name: name.trim() }; state.book.folders.push(project); state.expandedProjects.add(project.id); renderAll(); queueSave(); showToast('Proyecto creado'); }
function openRenameDialog(type, id) {
  const isNote = type === 'note';
  const item = isNote ? state.book.notes.find((note) => note.id === id) : state.book.folders.find((folder) => folder.id === id);
  if (!item) return;
  state.renameTarget = { type, id };
  $('#rename-dialog-kicker').textContent = isNote ? 'Renombrar nota' : 'Renombrar proyecto';
  $('#rename-dialog-title').textContent = isNote ? 'Nuevo nombre de la nota' : 'Nuevo nombre del proyecto';
  $('#rename-submit').textContent = isNote ? 'Guardar nombre' : 'Guardar nombre';
  const input = $('#rename-name');
  input.value = isNote ? item.title : item.name;
  input.placeholder = isNote ? 'Nombre de la nota' : 'Nombre del proyecto';
  $('#rename-error').textContent = '';
  $('#rename-error').hidden = true;
  $('#rename-dialog').hidden = false;
  requestAnimationFrame(() => { input.focus(); input.select(); });
}
function closeRenameDialog() {
  const dialog = $('#rename-dialog');
  if (dialog) dialog.hidden = true;
  state.renameTarget = null;
}
function submitRenameDialog(event) {
  event.preventDefault();
  const target = state.renameTarget;
  if (!target) { closeRenameDialog(); return; }
  const input = $('#rename-name');
  const name = input.value.trim();
  const error = $('#rename-error');
  if (!name) {
    error.textContent = 'Escribe un nombre.';
    error.hidden = false;
    input.focus();
    return;
  }
  let savedName = name;
  if (target.type === 'note') {
    const note = state.book.notes.find((item) => item.id === target.id);
    if (!note) { closeRenameDialog(); return; }
    note.title = name;
    note.updatedAt = new Date().toISOString();
  } else {
    const project = state.book.folders.find((item) => item.id === target.id);
    if (!project) { closeRenameDialog(); return; }
    project.name = name;
    savedName = project.name;
  }
  closeRenameDialog();
  renderAll();
  queueSave();
  showToast(target.type === 'note' ? 'Nota renombrada' : 'Proyecto renombrado');
}
function renameNote(id) { openRenameDialog('note', id); }
function deleteNoteNow(id) { const note = state.book.notes.find((item) => item.id === id); if (!note) return; state.book.trash = state.book.trash || []; state.book.trash = [{ ...note, deletedAt: new Date().toISOString() }, ...state.book.trash.filter((item) => item.id !== id)]; state.book.notes = state.book.notes.filter((item) => item.id !== id); state.tabs = state.tabs.filter((tabId) => tabId !== id); state.closedTabs = state.closedTabs.filter((tabId) => tabId !== id); if (state.activeNote === id) state.activeNote = state.tabs.at(-1) || null; renderAll(); queueSave(); showToast('Nota movida a la papelera'); }
function restoreNoteNow(id) { const note = (state.book.trash || []).find((item) => item.id === id); if (!note) return; const restored = { ...note }; delete restored.deletedAt; restored.folder = state.book.folders.some((folder) => folder.id === restored.folder) ? restored.folder : null; state.book.trash = state.book.trash.filter((item) => item.id !== id); state.book.notes.unshift(restored); state.view = 'notes'; renderAll(); queueSave(); showToast('Nota restaurada'); }
function deleteTrashNoteNow(id) { const note = (state.book.trash || []).find((item) => item.id === id); if (!note) return; state.book.trash = state.book.trash.filter((item) => item.id !== id); renderAll(); queueSave(); showToast('Nota eliminada para siempre'); }
function openDeleteDialog(type, id) { const dialog = $('#delete-dialog'); const title = $('#delete-dialog-title'); const message = $('#delete-dialog-message'); state.deleteTarget = { type, id }; if (type === 'note') { const note = state.book.notes.find((item) => item.id === id); title.textContent = 'Mover a la papelera'; message.textContent = `«${note?.title || 'Esta nota'}» se podrá recuperar desde la papelera.`; } else if (type === 'trash-note') { const note = (state.book.trash || []).find((item) => item.id === id); title.textContent = 'Eliminar para siempre'; message.textContent = `¿Eliminar «${note?.title || 'esta nota'}» definitivamente? Esta acción no se puede deshacer.`; } else { const project = state.book.folders.find((item) => item.id === id); const count = state.book.notes.filter((note) => note.folder === id).length; title.textContent = 'Eliminar proyecto'; message.textContent = `Se eliminará «${project?.name || 'este proyecto'}» y sus ${count} notas pasarán a la papelera.`; } dialog.hidden = false; }
function closeDeleteDialog() { $('#delete-dialog').hidden = true; state.deleteTarget = null; }
function togglePin(id) { const note = state.book.notes.find((item) => item.id === id); if (!note) return; const nextPinned = !note.pinned; note.pinned = nextPinned; note.sortOrder = nextNoteSortOrder(note.folder || null, nextPinned); renderAll(); queueSave(); showToast(note.pinned ? 'Nota fijada' : 'Nota desfijada'); }
function showContextMenu(event, id) { event.preventDefault(); state.contextNote = id; const menu = $('#note-context-menu'); const pinLabel = menu.querySelector('[data-context-action="pin"] span:last-child'); const lockAction = menu.querySelector('[data-context-action="lock"]'); const lockLabel = lockAction?.querySelector('span:last-child'); const lockIcon = lockAction?.querySelector('.material-symbols-rounded'); const changeLockAction = menu.querySelector('[data-context-action="change-lock"]'); const note = state.book.notes.find((item) => item.id === id); if (pinLabel) pinLabel.textContent = note?.pinned ? 'Desfijar nota' : 'Fijar nota'; if (lockLabel) lockLabel.textContent = note?.passwordHash ? 'Quitar contraseña' : 'Bloquear nota'; if (lockIcon) lockIcon.textContent = note?.passwordHash ? 'lock_open' : 'lock'; if (changeLockAction) changeLockAction.hidden = !note?.passwordHash; menu.querySelectorAll('[data-note-color]').forEach((swatch) => swatch.classList.toggle('selected', (swatch.dataset.noteColor || '') === (note?.color || ''))); menu.classList.add('visible'); menu.style.left = `${Math.min(event.clientX, window.innerWidth - 230)}px`; menu.style.top = `${Math.min(event.clientY, window.innerHeight - 270)}px`; }
function renameProject(id) { openRenameDialog('project', id); }
function togglePinProject(id) { const project = state.book.folders.find((item) => item.id === id); if (!project) return; project.pinned = !project.pinned; renderFolders(); queueSave(); showToast(project.pinned ? 'Proyecto fijado' : 'Proyecto desfijado'); }
function deleteProjectNow(id) { const deleted = state.book.notes.filter((note) => note.folder === id).map((note) => ({ ...note, folder: null, deletedAt: new Date().toISOString() })); state.book.trash = [...deleted, ...(state.book.trash || []).filter((item) => !deleted.some((note) => note.id === item.id))]; const deletedIds = new Set(deleted.map((note) => note.id)); state.book.notes = state.book.notes.filter((note) => note.folder !== id); state.book.folders = state.book.folders.filter((item) => item.id !== id); state.tabs = state.tabs.filter((tabId) => !deletedIds.has(tabId)); state.closedTabs = state.closedTabs.filter((tabId) => !deletedIds.has(tabId)); if (deletedIds.has(state.activeNote)) state.activeNote = state.tabs.at(-1) || null; renderAll(); queueSave(); showToast('Proyecto eliminado; sus notas están en la papelera'); }
function showProjectContextMenu(event, id) { event.preventDefault(); state.contextProject = id; const menu = $('#project-context-menu'); const label = menu.querySelector('[data-project-action="pin"] span:last-child'); const project = state.book.folders.find((item) => item.id === id); if (label) label.textContent = project?.pinned ? 'Desfijar proyecto' : 'Fijar proyecto'; menu.classList.add('visible'); menu.style.left = `${Math.min(event.clientX, window.innerWidth - 210)}px`; menu.style.top = `${Math.min(event.clientY, window.innerHeight - 130)}px`; }
function rememberSelection() { const body = $('#note-body'); const selection = window.getSelection(); if (!body || !selection.rangeCount || !body.contains(selection.anchorNode) || !body.contains(selection.focusNode)) return; state.lastRange = selection.getRangeAt(0).cloneRange(); }
function normalizeLinkUrl(value) { const raw = String(value).trim(); if (!raw) return ''; return /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`; }
function insertPastedMarkdown(text) {
  let html;
  try {
    html = globalThis.renderPastedMarkdown(text);
  } catch {
    return false;
  }
  if (!html) return false;

  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('table').forEach((table) => table.classList.add('note-table'));
  ensureHeadingIds(template.content);

  // Use the browser's editing transaction for cursor placement, input and undo.
  const inserted = document.execCommand('insertHTML', false, template.innerHTML);
  if (inserted) rememberSelection();
  return inserted;
}
function insertPastedLinks(body, value) { const pattern = /((?:https?:\/\/|www\.)[^\s<]+)/gi; const matches = [...String(value).matchAll(pattern)]; if (!matches.length) return false; const selection = window.getSelection(); if (!selection.rangeCount || !body.contains(selection.anchorNode)) return false; const range = selection.getRangeAt(0); range.deleteContents(); const fragment = document.createDocumentFragment(); let cursor = 0; matches.forEach((match) => { const start = match.index || 0; if (start > cursor) fragment.appendChild(document.createTextNode(String(value).slice(cursor, start))); const original = match[0]; const clean = original.replace(/[),.;:!?]+$/g, ''); const punctuation = original.slice(clean.length); const link = document.createElement('a'); link.className = 'note-link'; link.href = normalizeLinkUrl(clean); link.textContent = clean; link.dataset.external = 'true'; fragment.appendChild(link); if (punctuation) fragment.appendChild(document.createTextNode(punctuation)); cursor = start + original.length; }); if (cursor < String(value).length) fragment.appendChild(document.createTextNode(String(value).slice(cursor))); range.insertNode(fragment); range.collapse(false); selection.removeAllRanges(); selection.addRange(range); state.lastRange = range.cloneRange(); body.dispatchEvent(new Event('input', { bubbles: true })); return true; }
function insertImageAtSelection(body, source, name = 'Imagen') { if (!body || !source || !restoreSelection()) return false; const selection = window.getSelection(); const range = selection.getRangeAt(0); range.deleteContents(); const wrapper = document.createElement('span'); wrapper.className = 'note-image-wrap'; wrapper.setAttribute('contenteditable', 'false'); wrapper.setAttribute('draggable', 'true'); wrapper.dataset.image = 'true'; const image = document.createElement('img'); image.className = 'note-image'; image.alt = name; image.draggable = false; image.addEventListener('load', () => { const naturalWidth = image.naturalWidth || 560; const availableWidth = Math.max(280, body.clientWidth - 24); wrapper.style.width = `${Math.min(naturalWidth, 640, availableWidth)}px`; body.dispatchEvent(new Event('input', { bubbles: true })); }, { once: true }); image.src = source; wrapper.appendChild(image); ensureImageHandles(wrapper); range.insertNode(wrapper); const spacer = document.createTextNode(' '); wrapper.after(spacer); range.setStartAfter(spacer); range.collapse(true); selection.removeAllRanges(); selection.addRange(range); state.lastRange = range.cloneRange(); body.dispatchEvent(new Event('input', { bubbles: true })); return true; }
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result));
    reader.addEventListener('error', () => reject(reader.error || new Error('No se pudo leer la imagen.')));
    reader.readAsDataURL(file);
  });
}
function loadImageElement(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image), { once: true });
    image.addEventListener('error', () => reject(new Error('No se pudo leer la imagen.')), { once: true });
    image.src = source;
  });
}
async function optimizeImageFile(file) {
  const original = await fileToDataUrl(file);
  if (['image/gif', 'image/svg+xml'].includes(file.type)) return original;
  try {
    const image = await loadImageElement(original);
    const maxSide = 1800;
    const widest = Math.max(image.naturalWidth, image.naturalHeight);
    const needsResize = widest > maxSide;
    const needsCompress = file.size > 1200 * 1024;
    if (!needsResize && !needsCompress) return original;
    const scale = Math.min(1, maxSide / widest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return original;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let optimized;
    if (file.type === 'image/png') {
      optimized = canvas.toDataURL('image/webp', 0.86);
      if (!optimized.startsWith('data:image/webp')) optimized = canvas.toDataURL('image/png');
    } else {
      optimized = canvas.toDataURL('image/jpeg', 0.84);
    }
    return optimized && optimized.length < original.length ? optimized : original;
  } catch {
    return original;
  }
}
async function readImageFile(file, body) {
  if (!file || !file.type.startsWith('image/')) return;
  try {
    const source = await optimizeImageFile(file);
    insertImageAtSelection(body, source, file.name || 'Imagen');
  } catch {
    showToast('No se pudo insertar la imagen.');
  }
}
function caretRangeFromPoint(x, y) { if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y); const position = document.caretPositionFromPoint?.(x, y); if (!position) return null; const range = document.createRange(); range.setStart(position.offsetNode, position.offset); range.collapse(true); return range; }
function restoreSelection() { const body = $('#note-body'); if (!body) return false; const selection = window.getSelection(); const current = selection.rangeCount ? selection.getRangeAt(0) : null; const currentIsValid = current && body.contains(current.startContainer) && body.contains(current.endContainer); const saved = state.lastRange; const savedIsValid = saved && body.contains(saved.startContainer) && body.contains(saved.endContainer); const range = currentIsValid ? current : (savedIsValid ? saved : null); if (!range) return false; selection.removeAllRanges(); selection.addRange(range); body.focus({ preventScroll: true }); selection.removeAllRanges(); selection.addRange(range); return true; }
function restoreSavedRange(body, saved) { if (!body || !saved || !body.contains(saved.startContainer) || !body.contains(saved.endContainer)) return restoreSelection(); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(saved); body.focus({ preventScroll: true }); selection.removeAllRanges(); selection.addRange(saved); return true; }
function updateFindResults() { const bar = $('#find-bar'); const input = $('#find-input'); const body = $('#note-body'); if (!bar || !input || !body) return; const query = input.value.trim().toLowerCase(); state.findMatches = []; state.findIndex = -1; state.findNote = state.activeNote; if (query) { const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT); let node; while ((node = walker.nextNode())) { if (node.parentElement.closest('.note-image-wrap')) continue; let index = node.nodeValue.toLowerCase().indexOf(query); while (index >= 0) { state.findMatches.push({ node, index, length: query.length }); index = node.nodeValue.toLowerCase().indexOf(query, index + query.length); } } } if (state.findMatches.length) { selectFindMatch(0); } else { $('#find-count').textContent = '0/0'; clearFindHighlights(); } }
function applyFindHighlights() { if (!window.CSS?.highlights || typeof Highlight === 'undefined') return; const ranges = state.findMatches.slice(0, 1000).map((match) => { const range = document.createRange(); range.setStart(match.node, match.index); range.setEnd(match.node, match.index + match.length); return range; }); if (!ranges.length) { clearFindHighlights(); return; } CSS.highlights.set('note-find-all', new Highlight(...ranges)); const current = state.findMatches[state.findIndex]; if (current) { const range = document.createRange(); range.setStart(current.node, current.index); range.setEnd(current.node, current.index + current.length); CSS.highlights.set('note-find-current', new Highlight(range)); } else { CSS.highlights.delete('note-find-current'); } }
function clearFindHighlights() { if (!window.CSS?.highlights) return; CSS.highlights.delete('note-find-all'); CSS.highlights.delete('note-find-current'); }
function selectFindMatch(index) { const match = state.findMatches[index]; if (!match) return; state.findIndex = index; $('#find-count').textContent = `${index + 1}/${state.findMatches.length}`; applyFindHighlights(); revealFindMatch(match); }
function moveFindMatch(step) { if (!state.findMatches.length) return; selectFindMatch((state.findIndex + step + state.findMatches.length) % state.findMatches.length); }
function openFindBar() { const bar = $('#find-bar'); if (!bar) return; const note = state.book.notes.find((item) => item.id === state.activeNote); if (!note || isNoteLocked(note)) return; bar.hidden = false; requestAnimationFrame(() => bar.classList.add('visible')); const input = $('#find-input'); input.focus(); input.select(); if (input.value.trim()) updateFindResults(); }
function closeFindBar() { const bar = $('#find-bar'); if (!bar) return; clearFindHighlights(); bar.classList.remove('visible'); setTimeout(() => { bar.hidden = true; }, 140); }
function resetFindBar() { clearFindHighlights(); const input = $('#find-input'); if (input) input.value = ''; const count = $('#find-count'); if (count) count.textContent = '0/0'; state.findMatches = []; state.findIndex = -1; state.findNote = null; }
function colorToHex(value) { const match = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i); if (!match) return String(value).startsWith('#') ? value : '#dfe3ef'; return `#${[match[1], match[2], match[3]].map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`; }
function updateToolbarState() { const body = $('#note-body'); if (!body) return; document.querySelectorAll('.format-tools [data-command]').forEach((button) => button.classList.toggle('active', document.queryCommandState(button.dataset.command))); const block = String(document.queryCommandValue('formatBlock') || '').toUpperCase().replace(/[<>]/g, ''); document.querySelectorAll('.format-tools [data-block]').forEach((button) => button.classList.toggle('active', button.dataset.block === block)); const selection = window.getSelection(); const node = selection.rangeCount && body.contains(selection.anchorNode) ? (selection.anchorNode.nodeType === Node.ELEMENT_NODE ? selection.anchorNode : selection.anchorNode.parentElement) : null; const color = colorToHex(node ? getComputedStyle(node).color : document.queryCommandValue('foreColor')); const colorDot = $('#font-color-trigger span'); if (colorDot) colorDot.style.background = color; }
function contrastTextColor(value) { const match = String(value).match(/^#([0-9a-f]{6})$/i); if (!match) return '#f4f6ff'; const rgb = [0, 2, 4].map((index) => parseInt(match[1].slice(index, index + 2), 16) / 255).map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4); const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]; return luminance > 0.52 ? '#182033' : '#f4f6ff'; }
function applyInlineStyle(value, property, command, adjustTextContrast = false) { const body = $('#note-body'); if (!body || !restoreSelection()) return; const selection = window.getSelection(); const range = selection.getRangeAt(0); const startBlock = (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement)?.closest('p,h1,h2,h3,li,div'); const endBlock = (range.endContainer.nodeType === Node.ELEMENT_NODE ? range.endContainer : range.endContainer.parentElement)?.closest('p,h1,h2,h3,li,div'); if (!range.collapsed && startBlock && startBlock === endBlock) { if (value === 'transparent' && property === 'backgroundColor') { const selectedText = range.toString(); let ancestor = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement; while (ancestor && ancestor !== body) { if (ancestor.textContent === selectedText && ancestor.style.backgroundColor) { ancestor.style.removeProperty('background-color'); if (ancestor.dataset.autoContrast) { ancestor.style.removeProperty('color'); delete ancestor.dataset.autoContrast; } } ancestor = ancestor.parentElement; } } const fragment = range.extractContents(); const span = document.createElement('span'); if (value === 'transparent' && property === 'backgroundColor') { span.appendChild(fragment); } else { span.style[property] = value; if (adjustTextContrast) { span.style.color = contrastTextColor(value); span.dataset.autoContrast = 'true'; } span.appendChild(fragment); } range.insertNode(span); if (value === 'transparent' && property === 'backgroundColor') span.style.removeProperty('background-color'); const nextRange = document.createRange(); nextRange.selectNodeContents(span); selection.removeAllRanges(); selection.addRange(nextRange); state.lastRange = nextRange.cloneRange(); } else { document.execCommand('styleWithCSS', false, true); document.execCommand(command, false, value); } body.dispatchEvent(new Event('input', { bubbles: true })); rememberSelection(); updateToolbarState(); }
function applyInlineColor(value) { applyInlineStyle(value, 'color', 'foreColor'); }
function applyFormat(command, value = null) { if (command === 'foreColor') { applyInlineColor(value); return; } if (command === 'backColor') { applyInlineStyle(value, 'backgroundColor', 'backColor', true); return; } const body = $('#note-body'); if (!body) return; if (!restoreSelection()) return; document.execCommand(command, false, value); body.dispatchEvent(new Event('input', { bubbles: true })); rememberSelection(); updateToolbarState(); }
function applyBlock(block) { applyFormat('formatBlock', `<${block}>`); }
function applyFontSize(value) { const size = Number(value); if (!size || size < 10 || size > 96) return; restoreSelection(); document.execCommand('fontSize', false, '7'); document.querySelectorAll('#note-body font[size="7"]').forEach((font) => { const span = document.createElement('span'); span.style.fontSize = `${size}px`; span.innerHTML = font.innerHTML; font.replaceWith(span); }); $('#note-body').dispatchEvent(new Event('input', { bubbles: true })); rememberSelection(); }
function setLinkError(message = '') { const error = $('#link-error'); if (!error) return; error.textContent = message; error.hidden = !message; }
function closeLinkDialog() { const dialog = $('#link-dialog'); if (dialog) dialog.hidden = true; setLinkError(''); state.linkRange = null; state.linkAnchor = null; }
function linkAnchorForRange(body, range) { if (!body || !range) return null; const node = range.commonAncestorContainer; const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement; const anchor = element?.closest?.('a.note-link, a[href^="http://"], a[href^="https://"]'); return anchor && body.contains(anchor) ? anchor : null; }
function openLinkDialog() {
  const body = $('#note-body');
  if (!body) { showToast('Abre una nota para añadir un enlace.'); return; }
  const saved = state.lastRange;
  const range = saved && body.contains(saved.startContainer) && body.contains(saved.endContainer) ? saved.cloneRange() : null;
  state.linkRange = range;
  state.linkAnchor = linkAnchorForRange(body, range);
  const anchor = state.linkAnchor;
  const selected = anchor ? anchor.textContent.trim() : (range ? range.toString().trim() : '');
  const looksLikeUrl = /^(?:https?:\/\/|www\.)\S+$/i.test(selected);
  const urlInput = $('#link-url');
  const textInput = $('#link-text');
  const title = $('#link-dialog-title');
  const kicker = $('#link-dialog-kicker');
  const submit = $('#submit-link');
  if (kicker) kicker.textContent = anchor ? 'Editar enlace' : 'Insertar enlace';
  if (title) title.textContent = anchor ? 'Editar vínculo' : 'Añadir vínculo';
  if (submit) submit.textContent = anchor ? 'Guardar enlace' : 'Insertar enlace';
  if (urlInput) urlInput.value = anchor ? (anchor.href || anchor.getAttribute('href') || '') : (looksLikeUrl ? normalizeLinkUrl(selected) : '');
  if (textInput) textInput.value = selected;
  setLinkError('');
  $('#link-dialog').hidden = false;
  requestAnimationFrame(() => { if (!urlInput) return; urlInput.focus(); if (urlInput.select) urlInput.select(); });
}
function submitLinkDialog(event) {
  event.preventDefault();
  const body = $('#note-body');
  const rawUrl = $('#link-url').value.trim();
  const text = $('#link-text').value.trim();
  if (!body) { closeLinkDialog(); return; }
  if (!rawUrl) { setLinkError('Escribe una URL.'); $('#link-url').focus(); return; }
  const url = normalizeLinkUrl(rawUrl);
  if (!/^https?:\/\//i.test(url)) { setLinkError('Solo se admiten enlaces http:// o https://.'); $('#link-url').focus(); return; }
  try { if (!new URL(url).hostname) throw new Error('URL sin dominio'); } catch (error) { setLinkError('La URL no es válida.'); $('#link-url').focus(); return; }
  const label = text || url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const anchor = state.linkAnchor && body.contains(state.linkAnchor) ? state.linkAnchor : null;
  let target;
  if (anchor) {
    anchor.classList.add('note-link');
    anchor.setAttribute('href', url);
    anchor.textContent = label;
    anchor.dataset.external = 'true';
    target = document.createRange();
    target.setStartAfter(anchor);
    target.collapse(true);
  } else {
    const saved = state.linkRange;
    const range = saved && body.contains(saved.startContainer) && body.contains(saved.endContainer) ? saved.cloneRange() : null;
    target = range || document.createRange();
    if (!range) { target.selectNodeContents(body); target.collapse(false); }
    target.deleteContents();
    const link = document.createElement('a');
    link.className = 'note-link';
    link.href = url;
    link.textContent = label;
    link.dataset.external = 'true';
    target.insertNode(link);
    target = document.createRange();
    target.setStartAfter(link);
    target.collapse(true);
  }
  body.focus({ preventScroll: true });
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(target);
  state.lastRange = target.cloneRange();
  body.dispatchEvent(new Event('input', { bubbles: true }));
  closeLinkDialog();
  showToast(anchor ? 'Enlace actualizado' : 'Enlace insertado');
}
function ensureHeadingIds(root) { let changed = false; root?.querySelectorAll('h1').forEach((heading) => { if (!heading.dataset.headingId) { heading.dataset.headingId = `h1-${makeId()}`; changed = true; } if (heading.id !== heading.dataset.headingId) { heading.id = heading.dataset.headingId; changed = true; } }); return changed; }
function referenceHeadings(note) { if (!note || note.format !== 'html' || isNoteLocked(note)) return []; const template = document.createElement('template'); template.innerHTML = note.body || ''; if (ensureHeadingIds(template.content)) { note.body = template.innerHTML; note.format = 'html'; queueSave(); } return [...template.content.querySelectorAll('h1')].map((heading) => ({ id: heading.dataset.headingId, text: heading.textContent.trim() || 'Título sin texto' })); }
function openReferenceDialog() {
  const body = $('#note-body');
  if (!body) { showToast('Abre una nota para insertar una referencia.'); return; }
  const saved = state.lastRange;
  state.referenceRange = saved && body.contains(saved.startContainer) && body.contains(saved.endContainer) ? saved.cloneRange() : null;
  const search = $('#reference-search');
  if (search) search.value = '';
  renderReferenceList();
  const dialog = $('#reference-dialog');
  if (dialog) dialog.hidden = false;
  if (search) { search.focus(); if (search.select) search.select(); }
  requestAnimationFrame(() => { if (!search) return; search.focus(); if (search.select) search.select(); });
}
function renderReferenceList() { const list = $('#reference-list'); const empty = $('#reference-empty'); const search = $('#reference-search'); if (!list) return; const query = (search?.value || '').trim().toLowerCase(); const notes = state.book.notes.filter((note) => note.id !== state.activeNote && (note.title || 'Nota sin título').toLowerCase().includes(query)); list.innerHTML = notes.map((note) => { const title = note.title || 'Nota sin título'; const folder = note.folder ? state.book.folders.find((item) => item.id === note.folder) : null; const meta = folder ? folder.name : 'Sin proyecto'; const icon = note.passwordHash ? 'lock' : 'description'; const headings = referenceHeadings(note); const headingMarkup = headings.map((heading) => `<button type="button" class="reference-heading" data-reference-id="${escapeHtml(note.id)}" data-reference-heading="${escapeHtml(heading.id)}" role="option"><span class="material-symbols-rounded reference-heading-icon">subdirectory_arrow_right</span><span class="reference-item-copy"><span class="reference-item-title">${escapeHtml(heading.text)}</span><span class="reference-item-meta">H1 de «${escapeHtml(title)}»</span></span></button>`).join(''); return `<div class="reference-group"><button type="button" class="reference-item" data-reference-id="${escapeHtml(note.id)}" role="option"><span class="material-symbols-rounded reference-item-icon">${icon}</span><span class="reference-item-copy"><span class="reference-item-title">${escapeHtml(title)}</span><span class="reference-item-meta">${escapeHtml(meta)} · Nota completa</span></span></button>${headingMarkup ? `<div class="reference-headings">${headingMarkup}</div>` : ''}</div>`; }).join(''); list.hidden = notes.length === 0; if (empty) empty.hidden = notes.length > 0; }
function closeReferenceDialog() {
  const dialog = $('#reference-dialog');
  if (dialog) dialog.hidden = true;
  state.referenceRange = null;
}
function openImageViewer(image) { const viewer = $('#image-viewer'); const preview = $('#image-viewer-image'); if (!viewer || !preview) return; preview.src = image.src; preview.alt = image.alt || 'Vista ampliada'; viewer.hidden = false; requestAnimationFrame(() => viewer.classList.add('visible')); }
function closeImageViewer() { const viewer = $('#image-viewer'); if (!viewer) return; viewer.classList.remove('visible'); setTimeout(() => { viewer.hidden = true; }, 160); }
function setLockError(message = '') { const error = $('#lock-error'); if (!error) return; error.textContent = message; error.hidden = !message; }
function closeLockDialog() { const dialog = $('#lock-dialog'); if (dialog) dialog.hidden = true; const current = $('#lock-password'); const fresh = $('#lock-password-new'); const confirmation = $('#lock-password-confirm'); if (current) current.value = ''; if (fresh) fresh.value = ''; if (confirmation) confirmation.value = ''; setLockError(''); state.lockTarget = null; state.lockReturn = null; state.lockMode = null; }
function insertNoteReference(noteId, headingId = '') { const body = $('#note-body'); const note = state.book.notes.find((item) => item.id === noteId); if (!body || !note) { closeReferenceDialog(); return; } const saved = state.referenceRange; let range = saved && body.contains(saved.startContainer) && body.contains(saved.endContainer) ? saved.cloneRange() : null; if (!range) { range = document.createRange(); range.selectNodeContents(body); range.collapse(false); } range.deleteContents(); const link = document.createElement('a'); link.className = 'note-reference'; link.href = `#note-${note.id}${headingId ? `-${headingId}` : ''}`; link.dataset.noteRef = note.id; if (headingId) link.dataset.headingRef = headingId; const heading = headingId ? referenceHeadings(note).find((item) => item.id === headingId) : null; link.textContent = heading ? `${note.title || 'Nota sin título'} · ${heading.text}` : (note.title || 'Nota sin título'); range.insertNode(link); const after = document.createRange(); after.setStartAfter(link); after.collapse(true); body.focus({ preventScroll: true }); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(after); state.lastRange = after.cloneRange(); body.dispatchEvent(new Event('input', { bubbles: true })); closeReferenceDialog(); showToast(heading ? 'Referencia al H1 insertada' : 'Referencia insertada'); }
function configureLockDialog(mode) { const note = state.book.notes.find((item) => item.id === state.lockTarget); if (!note) return; const currentPassword = $('#lock-password').value; const title = $('#lock-dialog-title'); const message = $('#lock-dialog-message'); const confirmButton = $('#confirm-lock'); const removeButton = $('#remove-lock'); const icon = $('#lock-dialog-icon'); const passwordLabel = $('#lock-password-label'); const newLabel = $('#lock-password-new-label'); setLockError(''); if (mode === 'set') { title.textContent = 'Bloquear nota'; message.textContent = 'Define una contraseña. La nota quedará protegida y se pedirá al volver a abrirla. No hay forma de recuperarla si la olvidas.'; confirmButton.textContent = 'Añadir contraseña'; if (icon) icon.textContent = 'lock'; } else if (mode === 'unlock') { title.textContent = 'Nota protegida'; message.textContent = 'Introduce la contraseña para ver y editar esta nota durante esta sesión.'; confirmButton.textContent = 'Desbloquear'; if (icon) icon.textContent = 'lock'; } else if (mode === 'change') { title.textContent = 'Cambiar contraseña'; message.textContent = 'Introduce la contraseña actual y define una nueva.'; confirmButton.textContent = 'Guardar contraseña'; if (icon) icon.textContent = 'vpn_key'; } else { title.textContent = 'Quitar protección'; message.textContent = 'La nota dejará de estar protegida para siempre. Introduce la contraseña actual para confirmarlo.'; confirmButton.textContent = 'Quitar protección'; if (icon) icon.textContent = 'lock_open'; } $('#lock-current-wrap').hidden = mode === 'set'; $('#lock-new-wrap').hidden = mode === 'unlock' || mode === 'remove'; if (passwordLabel) passwordLabel.textContent = mode === 'remove' ? 'Contraseña actual' : 'Contraseña'; if (newLabel) newLabel.textContent = mode === 'change' ? 'Nueva contraseña' : 'Contraseña'; if (removeButton) removeButton.hidden = !note.passwordHash || mode === 'set' || mode === 'remove'; $('#lock-password').value = mode === 'remove' ? currentPassword : ''; $('#lock-password-new').value = ''; $('#lock-password-confirm').value = ''; const focusTarget = mode === 'set' ? '#lock-password-new' : '#lock-password'; requestAnimationFrame(() => { const target = $(focusTarget); if (target) { target.focus(); if (target.select) target.select(); } }); }
function openLockDialogMode(noteId, mode, continuation = null) { const note = state.book.notes.find((item) => item.id === noteId); if (!note) { showToast('Selecciona una nota primero.'); return; } if (mode !== 'set' && !note.passwordHash) { showToast('La nota no tiene contraseña.'); return; } state.lockTarget = note.id; state.lockReturn = continuation; state.lockMode = mode; $('#lock-password').value = ''; $('#lock-password-new').value = ''; $('#lock-password-confirm').value = ''; $('#lock-dialog').hidden = false; configureLockDialog(mode); }
function openLockDialog(noteId = state.activeNote, continuation = null) { const note = state.book.notes.find((item) => item.id === noteId); if (!note) { showToast('Selecciona una nota primero.'); return; } openLockDialogMode(note.id, !note.passwordHash ? 'set' : (isNoteLocked(note) ? 'unlock' : 'change'), continuation); }
function openRemoveLockDialog(noteId = state.activeNote) { openLockDialogMode(noteId, 'remove'); }
function openChangeLockDialog(noteId = state.activeNote) { openLockDialogMode(noteId, 'change'); }
function switchLockDialogToRemove() { if (!state.lockTarget) return; const note = state.book.notes.find((item) => item.id === state.lockTarget); if (!note?.passwordHash) return; const currentPassword = $('#lock-password').value; state.lockMode = 'remove'; configureLockDialog('remove'); $('#lock-password').value = currentPassword; const input = $('#lock-password'); if (input) { input.focus(); if (input.select) input.select(); } }
async function submitLockDialog(event) { event.preventDefault(); const note = state.book.notes.find((item) => item.id === state.lockTarget); if (!note) return; const mode = state.lockMode || 'set'; const currentPassword = $('#lock-password').value; const newPassword = $('#lock-password-new').value; const confirmation = $('#lock-password-confirm').value; setLockError(''); if (mode === 'set' && note.passwordHash) { setLockError('Esta nota ya está protegida. Cambia la contraseña o quita la protección.'); return; } if (mode !== 'set') { if (!currentPassword) { setLockError('Introduce la contraseña actual.'); $('#lock-password').focus(); return; } if (!(await verifyNotePassword(note, currentPassword))) { setLockError('La contraseña no es correcta.'); const input = $('#lock-password'); if (input.select) input.select(); return; } } if (mode === 'set' || mode === 'change') { if (!newPassword) { setLockError('La nueva contraseña no puede estar vacía.'); $('#lock-password-new').focus(); return; } if (newPassword.length < 4) { setLockError('Usa al menos 4 caracteres.'); $('#lock-password-new').focus(); return; } if (newPassword !== confirmation) { setLockError('Las contraseñas no coinciden.'); $('#lock-password-confirm').focus(); return; } } try { if (mode === 'set') { note.passwordHash = await hashPassword(newPassword); state.unlockedNotes.delete(note.id); showToast('Nota bloqueada'); } else if (mode === 'change') { note.passwordHash = await hashPassword(newPassword); state.unlockedNotes.add(note.id); showToast('Contraseña actualizada'); } else if (mode === 'unlock') { state.unlockedNotes.add(note.id); showToast('Nota desbloqueada durante esta sesión'); } else if (mode === 'remove') { delete note.passwordHash; state.unlockedNotes.delete(note.id); showToast('Protección eliminada para siempre'); } } catch (error) { setLockError('No se pudo actualizar la contraseña.'); return; } const continuation = state.lockReturn; note.updatedAt = new Date().toISOString(); closeLockDialog(); renderAll(); clearTimeout(state.saveTimer); await saveNow(); if (continuation) activateNote(continuation.id, continuation.preview); }
function startImageResize(handle, startX, startY, touch = false) {
  const wrapper = handle.closest('.note-image-wrap');
  const image = wrapper?.querySelector('.note-image');
  if (!wrapper || !image) return;
  const rect = wrapper.getBoundingClientRect();
  const ratio = image.naturalWidth && image.naturalHeight ? image.naturalWidth / image.naturalHeight : rect.width / Math.max(1, rect.height);
  const startWidth = rect.width;
  const startHeight = rect.height;
  const direction = handle.dataset.direction || 'se';
  const horizontal = direction.includes('e') ? 1 : direction.includes('w') ? -1 : 0;
  const vertical = direction.includes('s') ? 1 : direction.includes('n') ? -1 : 0;
  const body = $('#note-body');
  const maxWidth = Math.max(120, (body?.clientWidth || window.innerWidth) - 24);
  wrapper.classList.add('resizing');
  if (!touch) document.body.style.cursor = getComputedStyle(handle).cursor;
  const move = (moveEvent) => {
    const point = touch ? (moveEvent.touches?.[0] || moveEvent.changedTouches?.[0]) : moveEvent;
    if (!point) return;
    if (moveEvent.cancelable) moveEvent.preventDefault();
    const dx = point.clientX - startX;
    const dy = point.clientY - startY;
    let width = horizontal ? startWidth + dx * horizontal : startWidth;
    let height = vertical ? startHeight + dy * vertical : startHeight;
    if (horizontal && vertical) {
      if (Math.abs(dx) >= Math.abs(dy * ratio)) height = width / ratio;
      else width = height * ratio;
    }
    width = Math.max(80, Math.min(width, maxWidth));
    height = Math.max(60, height);
    if (horizontal && vertical) {
      if (width === maxWidth) height = width / ratio;
      if (height === 60) width = height * ratio;
    }
    width = Math.max(80, Math.min(width, maxWidth));
    height = Math.max(60, height);
    wrapper.style.width = `${Math.round(width)}px`;
    wrapper.style.height = `${Math.round(height)}px`;
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', up);
    document.removeEventListener('touchcancel', up);
    wrapper.classList.remove('resizing');
    wrapper.dataset.resizedAt = String(Date.now());
    document.body.style.cursor = '';
    if (body) body.dispatchEvent(new Event('input', { bubbles: true }));
  };
  if (touch) {
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', up);
    document.addEventListener('touchcancel', up);
  } else {
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }
}
function revealNoteHeading(headingId) { const body = $('#note-body'); if (!body || !headingId) return; const heading = [...body.querySelectorAll('h1')].find((item) => item.dataset.headingId === headingId); if (!heading) return; heading.scrollIntoView({ behavior: 'smooth', block: 'center' }); heading.classList.add('reference-target'); setTimeout(() => heading.classList.remove('reference-target'), 1300); }
function revealFindMatch(match) { const editor = $('#editor'); const scrollContainer = editor?.querySelector('.editor-inner') || editor; const body = $('#note-body'); if (!scrollContainer || !body || !match) return; const range = document.createRange(); range.setStart(match.node, match.index); range.setEnd(match.node, match.index + match.length); const rects = range.getClientRects(); const rect = rects.length ? rects[0] : range.getBoundingClientRect(); if (!rect || (!rect.width && !rect.height)) return; const containerRect = scrollContainer.getBoundingClientRect(); const tools = $('.editor-tools'); const topGuard = Math.max(containerRect.top, tools ? tools.getBoundingClientRect().bottom + 18 : containerRect.top + 78); const bottomGuard = containerRect.bottom - 36; if (rect.top < topGuard) scrollContainer.scrollTop -= topGuard - rect.top; else if (rect.bottom > bottomGuard) scrollContainer.scrollTop += rect.bottom - bottomGuard; }
function wireNotePreviewToggle() {
  const storageKey = 'misnotas.hideNotePreviews';
  const button = $('#notes-preview-toggle');
  const sidebar = button.closest('.sidebar');
  const icon = button.querySelector('.material-symbols-rounded');
  let hidden = false;
  try {
    hidden = localStorage.getItem(storageKey) === 'true';
  } catch {
    // Keep the toggle usable even when local storage is unavailable.
  }

  function update() {
    sidebar.classList.toggle('hide-note-previews', hidden);
    button.setAttribute('aria-pressed', String(!hidden));
    button.title = hidden ? 'Mostrar descripciones' : 'Ocultar descripciones';
    icon.textContent = hidden ? 'visibility_off' : 'visibility';
  }

  update();
  button.addEventListener('click', () => {
    hidden = !hidden;
    update();
    try {
      localStorage.setItem(storageKey, String(hidden));
    } catch {
      // The current setting still applies until the app closes.
    }
  });
}

function wireEvents() {
  wireNotePreviewToggle();
  $('#rename-form').addEventListener('submit', submitRenameDialog);
  $('#cancel-rename').addEventListener('click', closeRenameDialog);
  $('#rename-dialog').addEventListener('click', (event) => { if (event.target.id === 'rename-dialog') closeRenameDialog(); });
  $('#rename-name').addEventListener('input', () => { $('#rename-error').hidden = true; });
  $('#image-file-input').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const body = $('#note-body');
    if (file && body) readImageFile(file, body);
  });
  $('#link-form').addEventListener('submit', submitLinkDialog);
  $('#cancel-link').addEventListener('click', closeLinkDialog);
  $('#link-dialog').addEventListener('click', (event) => { if (event.target.id === 'link-dialog') closeLinkDialog(); });
  $('#cancel-reference').addEventListener('click', closeReferenceDialog);
  $('#reference-dialog').addEventListener('click', (event) => { if (event.target.id === 'reference-dialog') closeReferenceDialog(); });
  $('#reference-search').addEventListener('input', renderReferenceList);
  $('#reference-search').addEventListener('keydown', (event) => { if (event.key === 'Enter') { const first = $('#reference-list [data-reference-id]'); if (first) { event.preventDefault(); first.click(); } } if (event.key === 'ArrowDown') { event.preventDefault(); const first = $('#reference-list [data-reference-id]'); if (first) first.focus(); } });
  $('#reference-list').addEventListener('click', (event) => { const item = event.target.closest('[data-reference-id]'); if (item) insertNoteReference(item.dataset.referenceId, item.dataset.referenceHeading || ''); });
  $('#reference-list').addEventListener('keydown', (event) => { const item = event.target.closest('[data-reference-id]'); if (!item) return; if (event.key === 'ArrowDown') { event.preventDefault(); (item.nextElementSibling || item).focus(); } if (event.key === 'ArrowUp') { event.preventDefault(); (item.previousElementSibling || item).focus(); } });
  $('#lock-form').addEventListener('submit', submitLockDialog);
  $('#cancel-lock').addEventListener('click', closeLockDialog);
  $('#remove-lock').addEventListener('click', switchLockDialogToRemove);
  $('#lock-dialog').addEventListener('click', (event) => { if (event.target.id === 'lock-dialog') closeLockDialog(); });
  document.addEventListener('input', (event) => { if (event.target.id === 'find-input') updateFindResults(); });
  document.addEventListener('keydown', (event) => { if (event.target.id === 'find-input' && event.key === 'Enter') { event.preventDefault(); moveFindMatch(event.shiftKey ? -1 : 1); } if (event.key === 'Escape' && !$('#find-bar')?.hidden) closeFindBar(); if (event.key === 'Escape' && !$('#link-dialog')?.hidden) closeLinkDialog(); if (event.key === 'Escape' && !$('#rename-dialog')?.hidden) closeRenameDialog(); if (event.key === 'Escape' && !$('#lock-dialog')?.hidden) closeLockDialog(); if (event.key === 'Escape' && !$('#reference-dialog')?.hidden) closeReferenceDialog(); if (event.key === 'Escape' && !$('#image-viewer')?.hidden) closeImageViewer(); });
  document.addEventListener('beforeinput', (event) => { const note = state.book.notes.find((item) => item.id === state.activeNote); if (note?.passwordHash && !state.unlockedNotes.has(note.id) && (event.target.closest?.('#note-body') || event.target.id === 'note-title')) { event.preventDefault(); event.stopImmediatePropagation(); showToast('La nota está bloqueada.'); } });
  document.addEventListener('mousedown', (event) => { if (event.target.closest?.('#find-bar button')) event.preventDefault(); });
  document.addEventListener('mousedown', (event) => { const tool = event.target.closest?.('.format-tools [data-editor-action]'); if (!tool) return; if (['link', 'reference', 'lock', 'image'].includes(tool.dataset.editorAction)) { rememberSelection(); event.stopImmediatePropagation(); } });
  document.addEventListener('click', (event) => { const tool = event.target.closest?.('.format-tools [data-editor-action]'); if (tool && ['link', 'reference', 'lock', 'image'].includes(tool.dataset.editorAction)) { event.preventDefault(); if (tool.dataset.editorAction === 'link') openLinkDialog(); else if (tool.dataset.editorAction === 'reference') openReferenceDialog(); else if (tool.dataset.editorAction === 'image') { rememberSelection(); $('#image-file-input')?.click(); } else openLockDialog(); return; } if (event.target.closest?.('#note-search-toggle')) { openFindBar(); return; } if (event.target.closest?.('#search-button')) { openFindBar(); return; } const reference = event.target.closest?.('#note-body a.note-reference'); if (reference) { event.preventDefault(); const targetNote = state.book.notes.find((note) => note.id === reference.dataset.noteRef); if (targetNote) { const canReveal = !isNoteLocked(targetNote); activateNote(targetNote.id, false); if (canReveal && reference.dataset.headingRef) requestAnimationFrame(() => revealNoteHeading(reference.dataset.headingRef)); } else showToast('La nota referenciada ya no existe.'); return; } if (event.target.closest?.('#find-prev')) moveFindMatch(-1); if (event.target.closest?.('#find-next')) moveFindMatch(1); if (event.target.closest?.('#find-close')) closeFindBar(); if (event.target.closest?.('#view-image-fullscreen')) { if (state.contextImage) openImageViewer(state.contextImage); hideContextMenu(); } });
  document.addEventListener('click', (event) => { if (event.target.id === 'image-viewer' || event.target.id === 'image-viewer-image' || event.target.closest?.('#image-viewer-close')) closeImageViewer(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'F3') { event.preventDefault(); openFindBar(); } });
  document.addEventListener('mousedown', (event) => {
    const handle = event.target.closest?.('.image-resize-handle');
    if (!handle || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    startImageResize(handle, event.clientX, event.clientY, false);
  });
  document.addEventListener('touchstart', (event) => {
    const handle = event.target.closest?.('.image-resize-handle');
    if (!handle || event.touches.length !== 1) return;
    event.preventDefault();
    event.stopPropagation();
    startImageResize(handle, event.touches[0].clientX, event.touches[0].clientY, true);
  }, { passive: false });
  document.addEventListener('paste', (event) => {
    const body = event.target.closest?.('#note-body');
    if (!body || !event.target.isContentEditable) return;

    const imageItem = [...(event.clipboardData?.items || [])].find((item) => item.type.startsWith('image/'));
    if (imageItem) {
      event.preventDefault();
      readImageFile(imageItem.getAsFile(), body);
      return;
    }

    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    if (insertPastedMarkdown(text)) {
      event.preventDefault();
      return;
    }
    if (insertPastedLinks(body, text)) event.preventDefault();
  });
  document.addEventListener('dragstart', (event) => { const image = event.target.closest?.('.note-image-wrap'); if (!image) return; state.dragImage = image; image.classList.add('dragging'); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', 'note-image'); });
  document.addEventListener('dragover', (event) => { const body = event.target.closest?.('#note-body'); if (!body) return; if (state.dragImage || [...(event.dataTransfer?.types || [])].includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = state.dragImage ? 'move' : 'copy'; } });
  document.addEventListener('drop', (event) => { const body = event.target.closest?.('#note-body'); if (!body) return; if (state.dragImage) { event.preventDefault(); const range = caretRangeFromPoint(event.clientX, event.clientY); if (range && body.contains(range.startContainer) && !event.target.closest('.note-image-wrap')) { range.insertNode(state.dragImage); body.dispatchEvent(new Event('input', { bubbles: true })); } state.dragImage.classList.remove('dragging'); state.dragImage = null; return; } const file = [...(event.dataTransfer?.files || [])].find((item) => item.type.startsWith('image/')); if (file) { event.preventDefault(); readImageFile(file, body); } });
  document.addEventListener('dragend', () => { if (state.dragImage) state.dragImage.classList.remove('dragging'); state.dragImage = null; });
  document.addEventListener('click', (event) => { const link = event.target.closest?.('#note-body a.note-link, #note-body a[href^="http://"], #note-body a[href^="https://"]'); if (!link) return; if (event.ctrlKey || event.metaKey) { event.preventDefault(); window.notesApi.openExternal(link.href).catch((error) => showToast(error.message || 'No se pudo abrir el enlace.')); return; } event.preventDefault(); const body = $('#note-body'); if (!body) return; const range = document.createRange(); range.selectNodeContents(link); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); body.focus({ preventScroll: true }); state.lastRange = range.cloneRange(); });
  window.addEventListener('mouseup', () => { document.body.style.cursor = ''; });
  document.addEventListener('mousedown', (event) => { const table = event.target.closest?.('.note-table'); if (!table) return; const rect = table.getBoundingClientRect(); const atCorner = Math.abs(rect.right - event.clientX) <= 14 && Math.abs(rect.bottom - event.clientY) <= 14; if (!atCorner) return; event.preventDefault(); event.stopImmediatePropagation(); const startX = event.clientX; const startWidth = rect.width; const body = $('#note-body'); const maxWidth = Math.max(280, (body?.getBoundingClientRect().right || rect.right) - rect.left); table.style.maxWidth = 'none'; const move = (moveEvent) => { table.style.width = `${Math.max(280, Math.min(maxWidth, startWidth + moveEvent.clientX - startX))}px`; }; const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); updateTable(); }; document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); });
  document.addEventListener('mousemove', (event) => { document.querySelectorAll('.table-resize-edge').forEach((cell) => cell.classList.remove('table-resize-edge')); document.querySelectorAll('.table-corner-resize').forEach((table) => table.classList.remove('table-corner-resize')); const table = event.target.closest?.('.note-table'); if (table) { const rect = table.getBoundingClientRect(); if (Math.abs(rect.right - event.clientX) <= 14 && Math.abs(rect.bottom - event.clientY) <= 14) { table.classList.add('table-corner-resize'); return; } } const cell = event.target.closest?.('.note-table th, .note-table td'); if (!cell) return; const rect = cell.getBoundingClientRect(); const rightDistance = rect.right - event.clientX; const leftDistance = event.clientX - rect.left; if ((rightDistance >= 0 && rightDistance <= 5) || (leftDistance >= 0 && leftDistance <= 5 && cell.cellIndex > 0)) cell.classList.add('table-resize-edge'); });
  document.addEventListener('mousedown', (event) => { const handle = event.target.closest?.('.checklist-drag-handle'); if (handle) state.dragChecklistPointerX = event.clientX; });
  document.addEventListener('dragstart', (event) => { const handle = event.target.closest?.('.checklist-drag-handle'); if (!handle) return; const item = handle.closest('.checklist-item'); if (!item) return; ensureChecklistDepth(item); state.dragChecklistItem = item; state.dragChecklistStartX = state.dragChecklistPointerX || event.clientX; state.dragChecklistDepth = checklistDepth(item); item.classList.add('dragging'); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', 'checklist-item'); });
  document.addEventListener('dragover', (event) => { const target = event.target.closest?.('.checklist-item'); const dragged = state.dragChecklistItem; if (!dragged) return; const body = $('#note-body'); const horizontalDelta = event.clientX - state.dragChecklistStartX; const nextDepth = horizontalDelta > 28 ? 1 : (horizontalDelta < -28 ? 0 : state.dragChecklistDepth); if (!target || target === dragged) { if (body?.contains(event.target)) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setChecklistDepth(dragged, nextDepth); } return; } if (target.parentElement !== dragged.parentElement) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; const targetRect = target.getBoundingClientRect(); const before = event.clientY < targetRect.top + targetRect.height / 2; target.classList.toggle('drop-before', before); target.classList.toggle('drop-after', !before); target.parentElement.insertBefore(dragged, before ? target : target.nextSibling); setChecklistDepth(dragged, nextDepth); });
  document.addEventListener('drop', (event) => { if (!state.dragChecklistItem) return; event.preventDefault(); const body = $('#note-body'); if (body) body.dispatchEvent(new Event('input', { bubbles: true })); });
  document.addEventListener('dragend', () => { document.querySelectorAll('.checklist-item.drop-before,.checklist-item.drop-after').forEach((item) => item.classList.remove('drop-before', 'drop-after')); if (state.dragChecklistItem) state.dragChecklistItem.classList.remove('dragging'); state.dragChecklistItem = null; state.dragChecklistStartX = 0; state.dragChecklistDepth = 0; state.dragChecklistPointerX = 0; });
  document.addEventListener('dragstart', (event) => { const row = event.target.closest?.('.note-card-row[data-note-row]'); if (!row || event.target.closest?.('.note-card-more')) return; const note = state.book.notes.find((item) => item.id === row.dataset.noteRow); if (!note) return; state.dragSidebarNote = note.id; state.dragSidebarFolder = note.folder || null; state.dragSidebarPinned = Boolean(note.pinned); row.classList.add('dragging'); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', 'sidebar-note'); });
  document.addEventListener('dragover', (event) => { const id = state.dragSidebarNote; if (!id) return; const target = event.target.closest?.('.note-card-row[data-note-row]'); const dragged = document.querySelector(`.note-card-row[data-note-row="${CSS.escape(id)}"]`); if (!target || !dragged || target === dragged || target.dataset.noteFolder !== String(state.dragSidebarFolder || '') || target.dataset.notePinned !== String(state.dragSidebarPinned)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; document.querySelectorAll('.note-card-row.drop-before,.note-card-row.drop-after').forEach((row) => row.classList.remove('drop-before', 'drop-after')); const before = event.clientY < target.getBoundingClientRect().top + target.getBoundingClientRect().height / 2; target.classList.add(before ? 'drop-before' : 'drop-after'); const reference = before ? target : target.nextElementSibling; if (reference !== dragged) target.parentElement.insertBefore(dragged, reference); });
  document.addEventListener('drop', (event) => { if (!state.dragSidebarNote) return; const target = event.target.closest?.('.note-card-row[data-note-row]'); if (!target || target.dataset.noteFolder !== String(state.dragSidebarFolder || '') || target.dataset.notePinned !== String(state.dragSidebarPinned)) return; event.preventDefault(); });
  document.addEventListener('dragend', () => { const wasDragging = Boolean(state.dragSidebarNote); if (wasDragging) persistSidebarOrder(); document.querySelectorAll('.note-card-row.drop-before,.note-card-row.drop-after').forEach((row) => row.classList.remove('drop-before', 'drop-after')); document.querySelectorAll('.note-card-row.dragging').forEach((row) => row.classList.remove('dragging')); state.dragSidebarNote = null; state.dragSidebarFolder = null; state.dragSidebarPinned = false; });
  document.addEventListener('dragstart', (event) => { const separator = event.target.closest?.('.note-separator'); if (!separator) return; state.dragSeparator = separator; separator.classList.add('dragging'); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', 'note-separator'); });
  document.addEventListener('dragover', (event) => { const dragged = state.dragSeparator; const body = event.target.closest?.('#note-body'); if (!dragged || !body || !body.contains(dragged)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'move'; document.querySelectorAll('.note-separator.drop-before,.note-separator.drop-after').forEach((item) => item.classList.remove('drop-before', 'drop-after')); const target = editorBlockFromNode(event.target, body); if (!target || target === dragged) return; const before = event.clientY < target.getBoundingClientRect().top + target.getBoundingClientRect().height / 2; target.classList.add(before ? 'drop-before' : 'drop-after'); const reference = before ? target : target.nextElementSibling; if (reference !== dragged) body.insertBefore(dragged, reference); });
  document.addEventListener('drop', (event) => { if (!state.dragSeparator) return; event.preventDefault(); const body = $('#note-body'); if (body) body.dispatchEvent(new Event('input', { bubbles: true })); });
  document.addEventListener('dragend', () => { document.querySelectorAll('.note-separator.drop-before,.note-separator.drop-after').forEach((item) => item.classList.remove('drop-before', 'drop-after')); if (state.dragSeparator) state.dragSeparator.classList.remove('dragging'); state.dragSeparator = null; });
  document.addEventListener('click', (event) => { const checklistBox = event.target.closest('.checklist-box'); if (checklistBox) { event.preventDefault(); event.stopPropagation(); const checked = checklistBox.classList.toggle('checked'); checklistBox.setAttribute('aria-checked', String(checked)); const body = $('#note-body'); if (body) body.dispatchEvent(new Event('input', { bubbles: true })); return; }
    const tableActionButton = event.target.closest('[data-table-action]'); if (tableActionButton) { tableAction(tableActionButton.dataset.tableAction); return; }
    const projectAction = event.target.closest('[data-project-action]'); if (projectAction) { const id = state.contextProject; hideContextMenu(); if (projectAction.dataset.projectAction === 'pin') togglePinProject(id); if (projectAction.dataset.projectAction === 'rename') renameProject(id); if (projectAction.dataset.projectAction === 'delete') openDeleteDialog('project', id); return; }
    const contextAction = event.target.closest('[data-context-action]'); if (contextAction) { const id = state.contextNote; hideContextMenu(); if (contextAction.dataset.contextAction === 'open') activateNote(id, false); if (contextAction.dataset.contextAction === 'pin') togglePin(id); if (contextAction.dataset.contextAction === 'rename') renameNote(id); if (contextAction.dataset.contextAction === 'lock') { const note = state.book.notes.find((item) => item.id === id); if (note?.passwordHash) openRemoveLockDialog(id); else openLockDialog(id); } if (contextAction.dataset.contextAction === 'change-lock') openChangeLockDialog(id); if (contextAction.dataset.contextAction === 'delete') openDeleteDialog('note', id); return; }
    if (!event.target.closest('#note-context-menu')) hideContextMenu();
    const close = event.target.closest('[data-close-tab]'); if (close) { closeTab(close.dataset.closeTab); return; }
    const note = event.target.closest('[data-note]'); if (note) { const fromTab = event.target.closest('[data-tab]'); activateNote(note.dataset.note, !fromTab && event.detail < 2); return; }
    const projectToggle = event.target.closest('[data-project-toggle]'); if (projectToggle) { const id = projectToggle.dataset.projectToggle; if (state.expandedProjects.has(id)) state.expandedProjects.delete(id); else state.expandedProjects.add(id); renderFolders(); return; }
    const deleteFolderButton = event.target.closest('[data-delete-folder]'); if (deleteFolderButton) { openDeleteDialog('project', deleteFolderButton.dataset.deleteFolder); return; }
    const folder = event.target.closest('[data-folder]'); if (folder) { state.activeFolder = folder.dataset.folder || null; renderAll(); return; }
    if (event.target.closest('#new-note') || event.target.closest('#empty-new')) { newNote(); return; }
    if (event.target.closest('#new-project')) { openProjectDialog(); return; }
    if (event.target.closest('#open-file')) { openNotebook(); return; } if (event.target.closest('#save-as')) saveAs();
  });
  document.addEventListener('contextmenu', (event) => { const wrapper = event.target.closest?.('#note-body .note-image-wrap'); const image = wrapper?.querySelector('img.note-image'); if (image) { event.preventDefault(); hideContextMenu(); state.contextImage = image; const menu = $('#image-context-menu'); menu.classList.add('visible'); menu.style.left = `${Math.min(event.clientX, window.innerWidth - 250)}px`; menu.style.top = `${Math.min(event.clientY, window.innerHeight - 70)}px`; return; } hideContextMenu(); const tableCell = event.target.closest('.note-table th, .note-table td'); if (tableCell) { showTableContextMenu(event, tableCell); return; } const note = event.target.closest('[data-note]'); if (note) { showContextMenu(event, note.dataset.note); return; } const project = event.target.closest('[data-project-id]'); if (project) { showProjectContextMenu(event, project.dataset.projectId); return; } hideContextMenu(); });
  document.addEventListener('dblclick', (event) => { const note = event.target.closest('[data-note]'); if (note && !event.target.closest('[data-tab]')) { activateNote(note.dataset.note, false); } });
  document.addEventListener('mousedown', (event) => { const tab = event.target.closest('[data-tab]'); if (tab && event.button === 1) event.preventDefault(); });
  document.addEventListener('auxclick', (event) => { const tab = event.target.closest('[data-tab]'); if (tab && event.button === 1) { event.preventDefault(); event.stopPropagation(); closeTab(tab.dataset.tab); } });
  document.addEventListener('click', (event) => { if (event.target.closest('#font-color-trigger')) { $('#color-palette').classList.toggle('visible'); return; } if (event.target.closest('#highlight-trigger')) { $('#highlight-palette').classList.toggle('visible'); return; } if (event.target.closest('#open-color-picker')) { $('#font-color').click(); return; } if (event.target.closest('#open-highlight-picker')) { $('#highlight-color').click(); return; } const spellcheck = event.target.closest('#spellcheck-toggle'); if (spellcheck) { const note = state.book.notes.find((item) => item.id === state.activeNote); if (note) { note.spellcheck = note.spellcheck === false; const body = $('#note-body'); body.spellcheck = note.spellcheck; body.contentEditable = 'false'; body.contentEditable = 'true'; body.focus(); spellcheck.classList.toggle('enabled', note.spellcheck); spellcheck.setAttribute('aria-pressed', String(note.spellcheck)); queueSave(); } return; } });
  document.addEventListener('mousedown', (event) => { const tool = event.target.closest('.format-tools button'); if (!tool) return; rememberSelection(); event.preventDefault(); if (tool.dataset.editorAction === 'table') { insertTable(); return; } if (tool.dataset.editorAction === 'checklist') { insertChecklist(); return; } if (tool.dataset.editorAction === 'separator') { insertSeparator(); return; } if (tool.dataset.color) { applyFormat('foreColor', tool.dataset.color); $('#color-palette').classList.remove('visible'); return; } if (tool.dataset.highlight) { applyFormat('backColor', tool.dataset.highlight); $('#highlight-palette').classList.remove('visible'); return; } const command = tool.dataset.command; if (command) { applyFormat(command, tool.dataset.value || null); return; } const block = tool.dataset.block; if (block) { const current = String(document.queryCommandValue('formatBlock') || '').toUpperCase().replace(/[<>]/g, ''); applyBlock(current === block ? 'P' : block); } });
  document.addEventListener('mousedown', (event) => { const cell = event.target.closest('.note-table th, .note-table td'); if (!cell) return; const rect = cell.getBoundingClientRect(); const rightDistance = rect.right - event.clientX; const leftDistance = event.clientX - rect.left; const fromRight = rightDistance >= 0 && rightDistance <= 5; const fromLeft = leftDistance >= 0 && leftDistance <= 5 && cell.cellIndex > 0; if (!fromRight && !fromLeft) return; const table = cell.closest('.note-table'); const column = fromRight ? cell.cellIndex : cell.cellIndex - 1; const columns = ensureTableColumns(table); const count = columns.children.length; const adjacent = column < count - 1 ? column + 1 : column - 1; if (adjacent < 0) return; event.preventDefault(); const direction = column < count - 1 ? 1 : -1; const startX = event.clientX; const startWidth = columns.children[column].getBoundingClientRect().width; const adjacentWidth = columns.children[adjacent].getBoundingClientRect().width; document.body.style.cursor = 'col-resize'; const move = (moveEvent) => { const delta = (moveEvent.clientX - startX) * direction; const width = Math.max(80, startWidth + delta); const neighborWidth = Math.max(80, adjacentWidth - delta); columns.children[column].style.width = `${width}px`; columns.children[adjacent].style.width = `${neighborWidth}px`; }; const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.style.cursor = ''; updateTable(); }; document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); });
  document.addEventListener('keydown', (event) => { const selection = window.getSelection(); const selectionNode = selection?.anchorNode?.nodeType === Node.ELEMENT_NODE ? selection.anchorNode : selection?.anchorNode?.parentElement; const text = event.target.closest?.('.checklist-text') || selectionNode?.closest?.('.checklist-text'); const item = text?.closest('.checklist-item'); if (!item) return; const isEmpty = !text.textContent.trim(); if (event.key === 'Backspace' && isEmpty && selection?.isCollapsed) { event.preventDefault(); event.stopPropagation(); const previous = item.previousElementSibling?.classList.contains('checklist-item') ? item.previousElementSibling : null; item.remove(); if (previous) placeCaretAtEnd(previous.querySelector('.checklist-text')); else { const body = $('#note-body'); body?.focus(); } const body = $('#note-body'); if (body) body.dispatchEvent(new Event('input', { bubbles: true })); return; } if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return; event.preventDefault(); event.stopPropagation(); if (isEmpty) { const paragraph = document.createElement('p'); paragraph.innerHTML = '<br>'; item.after(paragraph); item.remove(); placeCaretAtEnd(paragraph); } else { const next = createChecklistItem(); item.after(next); placeCaretAtEnd(next.querySelector('.checklist-text')); } const body = $('#note-body'); if (body) body.dispatchEvent(new Event('input', { bubbles: true })); });
  document.addEventListener('beforeinput', (event) => { if (event.inputType !== 'insertParagraph' && event.inputType !== 'insertLineBreak') return; const selection = window.getSelection(); const node = selection?.anchorNode?.nodeType === Node.ELEMENT_NODE ? selection.anchorNode : selection?.anchorNode?.parentElement; const item = node?.closest?.('.checklist-item'); if (!item) return; const text = item.querySelector('.checklist-text'); event.preventDefault(); if (!text.textContent.trim()) { const paragraph = document.createElement('p'); paragraph.innerHTML = '<br>'; item.after(paragraph); item.remove(); placeCaretAtEnd(paragraph); } else { const next = createChecklistItem(); item.after(next); placeCaretAtEnd(next.querySelector('.checklist-text')); } const body = $('#note-body'); if (body) body.dispatchEvent(new Event('input', { bubbles: true })); });
  document.addEventListener('selectionchange', () => { rememberSelection(); updateToolbarState(); });
  document.addEventListener('input', (event) => { if (event.target.id === 'font-color') { applyFormat('foreColor', event.target.value); return; } if (event.target.id === 'highlight-color') { applyFormat('backColor', event.target.value); return; } const note = state.book.notes.find((item) => item.id === state.activeNote); if (!note) return; if (event.target.id === 'note-title') note.title = event.target.value || 'Nota sin título'; if (event.target.id === 'note-body') { note.body = event.target.innerHTML; note.format = 'html'; promoteActiveTab(); } note.updatedAt = new Date().toISOString(); if (event.target.id === 'note-title') { promoteActiveTab(); renderNotes(); } renderTabs(); queueSave(); });
  document.addEventListener('change', (event) => { if (event.target.id === 'font-size') { applyFontSize(event.target.value); return; } if (event.target.id === 'note-folder') { const note = state.book.notes.find((item) => item.id === state.activeNote); if (note) { note.folder = event.target.value || null; note.updatedAt = new Date().toISOString(); renderNotes(); queueSave(); } } });
  $('#search').addEventListener('input', (event) => { state.query = event.target.value; renderFolders(); renderNotes(); });
  $('#project-form').addEventListener('submit', (event) => { event.preventDefault(); const name = $('#project-name').value; if (!name.trim()) { $('#project-name').focus(); return; } createProject(name); closeProjectDialog(); });
  $('#cancel-project').addEventListener('click', closeProjectDialog);
  $('#project-dialog').addEventListener('click', (event) => { if (event.target.id === 'project-dialog') closeProjectDialog(); });
  $('#cancel-delete').addEventListener('click', closeDeleteDialog); $('#delete-dialog').addEventListener('click', (event) => { if (event.target.id === 'delete-dialog') closeDeleteDialog(); }); $('#confirm-delete').addEventListener('click', () => { if (!state.deleteTarget) return; if (state.deleteTarget.type === 'note') deleteNoteNow(state.deleteTarget.id); else if (state.deleteTarget.type === 'trash-note') deleteTrashNoteNow(state.deleteTarget.id); else deleteProjectNow(state.deleteTarget.id); closeDeleteDialog(); });
  window.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 't') { event.preventDefault(); reopenClosedTab(); return; } if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('#search').focus(); } if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') { event.preventDefault(); newNote(); } if (event.key === 'Escape') hideContextMenu(); });
  window.addEventListener('beforeunload', () => { if (!restartingForUpdate && state.filePath) window.notesApi.saveNotebook({ filePath: state.filePath, book: state.book }); });
}
document.addEventListener('click', (event) => { if (event.target.closest?.('#trash-nav')) { state.view = state.view === 'trash' ? 'notes' : 'trash'; state.activeFolder = null; state.activeNote = null; renderAll(); return; } const restore = event.target.closest?.('[data-trash-restore]'); if (restore) { event.preventDefault(); event.stopPropagation(); restoreNoteNow(restore.dataset.trashRestore); return; } const remove = event.target.closest?.('[data-trash-delete]'); if (remove) { event.preventDefault(); event.stopPropagation(); openDeleteDialog('trash-note', remove.dataset.trashDelete); return; } const color = event.target.closest?.('[data-note-color]'); if (color && state.contextNote) { const note = state.book.notes.find((item) => item.id === state.contextNote); if (note) { note.color = color.dataset.noteColor || null; note.updatedAt = new Date().toISOString(); hideContextMenu(); renderAll(); queueSave(); saveNow(); showToast(note.color ? 'Color de nota actualizado' : 'Color de nota quitado'); } } });
function addAdvancedTools() { const tools = document.querySelector('.format-tools'); if (!tools || tools.querySelector('[data-editor-action="table"]')) return; tools.insertAdjacentHTML('beforeend', '<span class="tool-divider advanced-divider"></span><button data-editor-action="table" data-tip="Insertar tabla"><span class="material-symbols-rounded">table_chart</span></button><button data-editor-action="checklist" data-tip="Crear checklist"><span class="material-symbols-rounded">checklist</span></button><button data-editor-action="separator" data-tip="Insertar separador"><span class="material-symbols-rounded">horizontal_rule</span></button><button data-editor-action="image" data-tip="Insertar imagen"><span class="material-symbols-rounded">image</span></button><button data-editor-action="link" data-tip="Insertar enlace"><span class="material-symbols-rounded">link</span></button><button data-editor-action="reference" data-tip="Referenciar nota"><span class="material-symbols-rounded">bookmark</span></button><button data-editor-action="lock" data-tip="Bloquear nota"><span class="material-symbols-rounded">lock</span></button>'); const lockButton = tools.querySelector('[data-editor-action="lock"]'); const activeNote = state.book.notes.find((note) => note.id === state.activeNote); const isProtected = Boolean(activeNote?.passwordHash); if (lockButton) { const icon = lockButton.querySelector('.material-symbols-rounded'); if (icon) icon.textContent = isProtected ? 'lock' : 'lock_open'; lockButton.dataset.tip = isProtected ? 'Gestionar contraseña' : 'Bloquear nota'; lockButton.classList.toggle('is-protected', isProtected); lockButton.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); openLockDialog(); }); } }
function checklistDepth(item) { return Math.max(0, Math.min(1, Number.parseInt(item.dataset.depth || '0', 10) || 0)); }
function setChecklistDepth(item, depth) { const safeDepth = Math.max(0, Math.min(1, Number(depth) || 0)); item.dataset.depth = String(safeDepth); item.style.setProperty('--checklist-depth', String(safeDepth)); return safeDepth; }
function ensureChecklistDepth(item) { return setChecklistDepth(item, checklistDepth(item)); }
function editorBlockFromNode(node, body) { let current = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement; while (current && current.parentElement !== body) current = current.parentElement; return current?.parentElement === body ? current : null; }
function ensureSeparatorHandle(separator) { separator.classList.add('note-separator'); separator.setAttribute('contenteditable', 'false'); separator.setAttribute('draggable', 'true'); if (!separator.querySelector('.separator-grip')) { const grip = document.createElement('span'); grip.className = 'separator-grip'; grip.setAttribute('contenteditable', 'false'); grip.innerHTML = '<span class="material-symbols-rounded">drag_indicator</span>'; separator.appendChild(grip); } return separator; }
function insertSeparator() { const body = $('#note-body'); if (!body || !restoreSelection()) return; const selection = window.getSelection(); const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null; if (!range) return; const current = editorBlockFromNode(range.startContainer, body); const separator = ensureSeparatorHandle(document.createElement('div')); let tailBlock = null; if (current && current !== body && !current.classList.contains('note-separator') && !current.classList.contains('checklist-item') && !current.closest('.note-code-shell')) { const tailRange = document.createRange(); tailRange.setStart(range.startContainer, range.startOffset); tailRange.setEndAfter(current); const tail = tailRange.extractContents(); tailBlock = current.cloneNode(false); tailBlock.innerHTML = ''; if (tail.textContent.trim() || tail.querySelector('img,table,.note-image-wrap,.checklist-item')) tailBlock.appendChild(tail); else tailBlock = null; if (!current.textContent.trim() && !current.querySelector('img,table,.note-image-wrap,.checklist-item')) current.remove(); } if (current?.isConnected) current.after(separator); else body.append(separator); const after = document.createElement('p'); after.innerHTML = '<br>'; separator.after(after); if (tailBlock) after.after(tailBlock); placeCaretAtEnd(after); body.dispatchEvent(new Event('input', { bubbles: true })); }
function sidebarRowsForGroup(folder, pinned) { return [...document.querySelectorAll('[data-note-row]')].filter((row) => row.dataset.noteFolder === String(folder || '') && row.dataset.notePinned === String(Boolean(pinned))); }
function persistSidebarOrder() { const rows = sidebarRowsForGroup(state.dragSidebarFolder, state.dragSidebarPinned); const visibleIds = rows.map((row) => row.dataset.noteRow); const visibleSet = new Set(visibleIds); const group = state.book.notes.filter((note) => (note.folder || null) === (state.dragSidebarFolder || null) && Boolean(note.pinned) === Boolean(state.dragSidebarPinned)); const currentOrder = sortNotes(group); const visibleNotes = visibleIds.map((id) => group.find((note) => note.id === id)).filter(Boolean); let visibleIndex = 0; const nextOrder = currentOrder.map((note) => visibleSet.has(note.id) ? visibleNotes[visibleIndex++] : note); nextOrder.forEach((note, index) => { note.sortOrder = index; }); renderFolders(); renderNotes(); clearTimeout(state.saveTimer); saveNow(); showToast('Orden de notas actualizado'); }
function ensureChecklistHandle(item) { ensureChecklistDepth(item); if (!item.querySelector('.checklist-drag-handle')) { const handle = document.createElement('span'); handle.className = 'checklist-drag-handle'; handle.setAttribute('contenteditable', 'false'); handle.setAttribute('draggable', 'true'); handle.setAttribute('title', 'Arrastrar tarea'); handle.innerHTML = '<span class="material-symbols-rounded">drag_indicator</span>'; item.insertBefore(handle, item.firstChild); } return item; }
function ensureImageHandles(wrapper) { const directions = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']; directions.forEach((direction) => { if (wrapper.querySelector(`.image-resize-handle[data-direction="${direction}"]`)) return; const handle = document.createElement('span'); handle.className = `image-resize-handle image-resize-${direction}`; handle.dataset.direction = direction; handle.setAttribute('contenteditable', 'false'); handle.setAttribute('draggable', 'false'); wrapper.appendChild(handle); }); return wrapper; }
function ensureTableResizeHandle(table) { let handle = table.nextElementSibling; if (!handle?.classList.contains('table-resize-handle')) { handle = document.createElement('span'); handle.className = 'table-resize-handle'; handle.setAttribute('contenteditable', 'false'); handle.setAttribute('draggable', 'false'); handle.setAttribute('title', 'Redimensionar tabla'); handle.innerHTML = '<span class="material-symbols-rounded">south_east</span>'; table.after(handle); } return handle; }
function createChecklistItem(text = '') { const item = document.createElement('div'); item.className = 'checklist-item'; item.setAttribute('role', 'listitem'); item.innerHTML = `<span class="checklist-drag-handle" contenteditable="false" draggable="true" title="Arrastrar tarea"><span class="material-symbols-rounded">drag_indicator</span></span><span class="checklist-box" role="checkbox" tabindex="0" aria-checked="false" aria-label="Marcar tarea"></span><span class="checklist-text" contenteditable="true" data-placeholder="Escribe una tarea...">${escapeHtml(text)}</span>`; return item; }
function placeCaretAtEnd(element) { const range = document.createRange(); const selection = window.getSelection(); range.selectNodeContents(element); range.collapse(false); selection.removeAllRanges(); selection.addRange(range); state.lastRange = range.cloneRange(); }
function insertTable() { const body = $('#note-body'); if (!body || !restoreSelection()) return; const selection = window.getSelection(); const range = selection.getRangeAt(0); range.deleteContents(); const table = document.createElement('table'); table.className = 'note-table'; table.style.width = '100%'; table.style.tableLayout = 'fixed'; const tbody = document.createElement('tbody'); for (let row = 0; row < 3; row += 1) { const tr = document.createElement('tr'); for (let column = 0; column < 3; column += 1) { const cell = document.createElement(row === 0 ? 'th' : 'td'); cell.contentEditable = 'true'; cell.textContent = row === 0 ? `Columna ${column + 1}` : ''; tr.appendChild(cell); } tbody.appendChild(tr); } table.appendChild(tbody); ensureTableColumns(table, true); range.insertNode(table); const after = document.createElement('p'); after.innerHTML = '<br>'; table.after(after); placeCaretAtEnd(table.rows[1].cells[0]); body.dispatchEvent(new Event('input', { bubbles: true })); updateToolbarState(); }
function insertChecklist() { const body = $('#note-body'); if (!body || !restoreSelection()) return; const selection = window.getSelection(); const range = selection.getRangeAt(0); const current = (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement)?.closest('.checklist-item,p,div,h1,h2,h3,li'); if (current?.classList.contains('checklist-item')) { const item = createChecklistItem(); current.after(item); placeCaretAtEnd(item.querySelector('.checklist-text')); } else if (current && body.contains(current)) { const item = createChecklistItem(current.textContent.trim()); current.replaceWith(item); placeCaretAtEnd(item.querySelector('.checklist-text')); } else { const item = createChecklistItem(); range.insertNode(item); placeCaretAtEnd(item.querySelector('.checklist-text')); } body.dispatchEvent(new Event('input', { bubbles: true })); }
async function init() { wireEvents(); try { const result = await window.notesApi.loadDefault(); state.book = result.book; state.filePath = result.filePath; renderFileLocation(state.filePath); state.unlockedNotes = new Set(); renderAll(); markSaving('ready'); if (result.recovered) showToast('Se recuperó una copia de seguridad'); } catch (error) { markSaving('error', error.message); showToast(error.message); } }
window.misNotasApp = {
  state,
  renderAll,
  renderNotes,
  renderFolders,
  showToast,
  hideContextMenu,
  showContextMenu,
  showProjectContextMenu,
  activateNote,
  openNotebook,
  saveNow,
  saveAs,
  queueSave,
  openImageViewer,
  markSaving,
  renderFileLocation,
  isNoteLocked,
  ready: null
};
window.misNotasApp.ready = init();
window.misNotasApp.ready.then(() => window.initAppUpdates?.(installAppUpdate));
