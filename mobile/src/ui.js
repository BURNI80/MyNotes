const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const ICONS = {
  spark: '<path d="M12 2.6c.7 5.2 4.2 8.7 9.4 9.4-5.2.7-8.7 4.2-9.4 9.4-.7-5.2-4.2-8.7-9.4-9.4 5.2-.7 8.7-4.2 9.4-9.4Z" fill="currentColor" stroke="none"/>',
  sync: '<path d="M20 11a8 8 0 0 0-13.8-5L4 8M4 4v4h4M4 13a8 8 0 0 0 13.8 5L20 16m0 4v-4h-4"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  folder: '<path d="M3.5 7.5h5.7l1.8 2H20a1 1 0 0 1 1 1v7a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5V8.2a.7.7 0 0 1 .5-.7Z"/>',
  file: '<path d="M7 3.5h6.5L18 8v12.5H7z"/><path d="M13.5 3.5V8H18M10 12h5M10 15.5h5"/>',
  download: '<path d="M12 3v12m0 0 4-4m-4 4-4-4M4 20h16"/>',
  upload: '<path d="M12 21V9m0 0 4 4m-4-4-4 4M4 4h16"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17h.01"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.8 2.2c-.8.5-1.3 1-1.3 2M12 17h.01"/>',
  install: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2M12 6v7m0 0 2.5-2.5M12 13l-2.5-2.5"/>',
  shield: '<path d="M12 3 5 6v5c0 4.4 2.8 8.2 7 10 4.2-1.8 7-5.6 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
  save: '<path d="M5 3.5h11l3 3v14H5z"/><path d="M8 3.5V9h7V3.5M8 20.5v-6h8v6"/>'
};

function icon(name, className = '') {
  const content = ICONS[name] || ICONS.file;
  return `<svg class="m-icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`;
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[char]));

function isMobileLayout() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 920px)').matches;
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function relativeTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = Math.max(0, Date.now() - date.getTime());
  if (diff < 45_000) return 'hace un momento';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `hace ${days} d`;
  return `el ${date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`;
}

function isIosStandaloneHint() {
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone === true;
  return ios && !standalone;
}

function pluralNotes(count) {
  return `${count} ${count === 1 ? 'nota' : 'notas'}`;
}

function baseStatusInfo(snapshot) {
  const hasFile = Boolean(snapshot?.hasFile);
  if (!hasFile) {
    if (snapshot?.status === 'error') {
      return {
        tone: 'error',
        icon: 'alert',
        title: 'No se pudo abrir el archivo',
        subtitle: snapshot.message || 'Toca para elegir otro archivo.',
        editor: 'Sin archivo abierto',
        cardTitle: 'No se pudo abrir el archivo',
        cardSubtitle: 'Toca para volver a intentarlo'
      };
    }
    const notes = Number(snapshot?.noteCount) || 0;
    return {
      tone: 'local',
      icon: 'file',
      title: 'Abrir archivo del dispositivo',
      subtitle: notes > 0 ? `${pluralNotes(notes)} guardadas solo en este dispositivo` : 'Elige un .mynotes de tu móvil para empezar',
      editor: 'Sin archivo abierto',
      cardTitle: 'Abrir archivo del dispositivo',
      cardSubtitle: notes > 0 ? `${pluralNotes(notes)} solo aquí · toca para abrir o guardar copia` : 'Toca para elegir un archivo .mynotes'
    };
  }

  const fileName = snapshot.fileName || 'MisNotas.mynotes';
  switch (snapshot.status) {
    case 'saving':
      return {
        tone: 'sync',
        icon: 'sync',
        title: 'Guardando…',
        subtitle: `Escribiendo en ${fileName}`,
        editor: 'Guardando en el archivo…',
        cardTitle: fileName,
        cardSubtitle: 'Guardando cambios…'
      };
    case 'pending':
      return {
        tone: 'pending',
        icon: 'sync',
        title: 'Cambios pendientes',
        subtitle: `${fileName} · se guardarán en unos segundos`,
        editor: 'Guardando cambios…',
        cardTitle: fileName,
        cardSubtitle: 'Cambios pendientes de guardar'
      };
    case 'error':
      return {
        tone: 'error',
        icon: 'alert',
        title: 'No se pudo guardar en el archivo',
        subtitle: snapshot.message || 'El archivo original no se ha modificado.',
        editor: 'Error al guardar',
        cardTitle: fileName,
        cardSubtitle: 'No se pudo guardar · toca para revisar'
      };
    default:
      if (snapshot.writable === false) {
        return {
          tone: 'local',
          icon: 'file',
          title: fileName,
          subtitle: snapshot.message || 'Abierto en modo lectura · usa Guardar copia',
          editor: 'Guardado en este dispositivo',
          cardTitle: fileName,
          cardSubtitle: snapshot.message ? 'No se pudo escribir en el archivo · copia local guardada' : 'Modo lectura · guarda una copia para actualizarlo'
        };
      }
      return {
        tone: 'ok',
        icon: 'file',
        title: fileName,
        subtitle: snapshot.lastSavedAt ? `Guardado ${relativeTime(snapshot.lastSavedAt)}` : 'Archivo abierto y listo para guardar',
        editor: 'Guardado en el archivo',
        cardTitle: fileName,
        cardSubtitle: snapshot.lastSavedAt ? `Guardado ${relativeTime(snapshot.lastSavedAt)}` : 'Archivo abierto'
      };
  }
}

function effectiveStatusInfo(snapshot, dotStatus, dotError = '') {
  const info = baseStatusInfo(snapshot);
  if (snapshot?.status === 'error') return info;
  if (dotStatus === 'error') {
    return {
      ...info,
      tone: 'error',
      icon: 'alert',
      title: 'No se pudo completar la operación',
      subtitle: dotError || info.subtitle,
      editor: 'Error en el archivo',
      cardTitle: info.cardTitle,
      cardSubtitle: snapshot?.hasFile ? 'No se pudo guardar o abrir · toca para revisar' : 'No se pudo abrir o guardar · toca para revisar'
    };
  }
  if (dotStatus === 'pending' && snapshot?.status !== 'saving') {
    return {
      ...info,
      tone: 'pending',
      icon: 'sync',
      editor: snapshot?.hasFile ? 'Guardando cambios…' : 'Guardando en este dispositivo…',
      cardSubtitle: snapshot?.hasFile ? 'Cambios pendientes de guardar' : info.cardSubtitle
    };
  }
  return info;
}

export function initMobileUI({ platform, app }) {
  const state = {
    snapshot: platform.getSnapshot(),
    fileOpen: false,
    noteViewOpen: false,
    lastObservedActive: app.state.activeNote || null,
    dotStatus: 'ready',
    dotError: '',
    installPrompt: null,
    confirmResolve: null,
    confirmLastFocus: null,
    busyAction: ''
  };

  const syncModal = $('#m-sync-modal');
  const syncContent = $('#m-sync-content');
  const confirmModal = $('#m-confirm-modal');
  const boot = $('#m-boot');
  const syncDot = $('#sync-dot');

  function readDotError() {
    if (!syncDot) return '';
    const raw = syncDot.dataset.tooltip || syncDot.getAttribute('aria-label') || '';
    return raw.replace(/^Error al guardar:\s*/i, '').trim();
  }

  if (syncDot) {
    state.dotStatus = syncDot.classList.contains('error') ? 'error' : (syncDot.classList.contains('pending') ? 'pending' : 'ready');
    state.dotError = state.dotStatus === 'error' ? readDotError() : '';
  }

  // Debe ejecutarse antes de registrar los listeners de los botones inyectados.
  injectChrome();
  observeEditor();
  observeSaveDot();

  /* ------------------------------------------------------------------ */
  /* Estructura y estilos propios del móvil                              */
  /* ------------------------------------------------------------------ */

  function injectChrome() {
    const sidebar = $('.sidebar');
    if (sidebar && !$('#m-cloud-card')) {
      sidebar.insertAdjacentHTML('afterbegin', `
        <button type="button" id="m-cloud-card" class="m-cloud-card m-file-home-card" aria-label="Abrir archivo y estado del cuaderno"></button>
      `);
    }

    const workspace = $('.workspace');
    if (workspace && !$('#m-editor-bar')) {
      workspace.insertAdjacentHTML('afterbegin', `
        <header class="m-editor-bar">
          <button type="button" id="m-back" class="m-bar-button" aria-label="Volver a las notas">${icon('back')}</button>
          <div class="m-editor-copy">
            <span class="m-editor-kicker">Mis Notas</span>
            <span id="m-editor-status" class="m-editor-status">Guardando…</span>
          </div>
          <button type="button" id="m-editor-sync" class="m-bar-button m-sync-mini" data-tone="local" aria-label="Estado del archivo">${icon('file')}</button>
          <button type="button" id="m-note-more" class="m-bar-button" aria-label="Más opciones de la nota">${icon('more')}</button>
        </header>
      `);
    }

    const fileActions = $('.topbar .file-actions');
    if (fileActions && !$('#m-topbar-sync')) {
      fileActions.insertAdjacentHTML('afterbegin', `
        <button type="button" id="m-topbar-sync" class="quiet-button m-sync-topbar">${icon('file')}<span>Archivo</span></button>
      `);
    }

    const fileLocation = $('.sidebar-footer .file-location');
    if (fileLocation) {
      fileLocation.setAttribute('role', 'button');
      fileLocation.setAttribute('tabindex', '0');
      fileLocation.setAttribute('title', 'Abrir archivo y estado del cuaderno');
      fileLocation.setAttribute('aria-label', 'Abrir archivo y estado del cuaderno');
    }

    document.body.classList.add('m-app');
    renderChromeStatus(state.snapshot);
  }

  function renderChromeStatus(snapshot = state.snapshot) {
    const info = effectiveStatusInfo(snapshot, state.dotStatus, state.dotError);
    const card = $('#m-cloud-card');
    if (card) {
      card.dataset.tone = info.tone;
      card.setAttribute('aria-label', `${info.cardTitle}. ${info.cardSubtitle}. Abrir archivo.`);
      card.innerHTML = `
        <span class="m-cloud-icon tone-${info.tone}">${icon(info.icon)}<span class="m-cloud-dot"></span></span>
        <span class="m-cloud-copy">
          <strong>${escapeHtml(info.cardTitle)}</strong>
          <small>${escapeHtml(info.cardSubtitle)}</small>
        </span>
        <span class="m-chevron">${icon('chevron')}</span>
      `;
    }
    const mini = $('#m-editor-sync');
    if (mini) {
      mini.dataset.tone = info.tone;
      mini.setAttribute('aria-label', `Archivo: ${info.title}. ${info.subtitle}`);
      mini.innerHTML = `${icon(info.icon)}<span class="m-mini-dot"></span>`;
    }
    const editorStatus = $('#m-editor-status');
    if (editorStatus) {
      editorStatus.textContent = info.editor;
      editorStatus.dataset.tone = info.tone;
    }
  }

  function observeSaveDot() {
    if (!syncDot) return;
    const observer = new MutationObserver(() => {
      const next = syncDot.classList.contains('error') ? 'error' : (syncDot.classList.contains('pending') ? 'pending' : 'ready');
      const nextError = next === 'error' ? readDotError() : '';
      if (next === state.dotStatus && nextError === state.dotError) return;
      state.dotStatus = next;
      state.dotError = nextError;
      renderChromeStatus(platform.getSnapshot());
      if (state.fileOpen) renderFileModal(false);
    });
    observer.observe(syncDot, { attributes: true, attributeFilter: ['class'] });
  }

  /* ------------------------------------------------------------------ */
  /* Vista de nota a pantalla completa                                   */
  /* ------------------------------------------------------------------ */

  function openNoteView() {
    if (!isMobileLayout()) return;
    state.noteViewOpen = true;
    document.body.classList.add('m-note-open');
  }

  function closeNoteView() {
    state.noteViewOpen = false;
    document.body.classList.remove('m-note-open');
    const active = document.activeElement;
    if (active?.closest?.('.workspace')) active.blur();
  }

  function noteEditorHasBody() {
    const editor = $('#editor');
    return Boolean(
      app.state.activeNote &&
      editor &&
      !editor.classList.contains('empty-editor') &&
      !editor.classList.contains('locked-editor') &&
      editor.querySelector('#note-body')
    );
  }

  function observeEditor() {
    const editor = $('#editor');
    if (!editor) return;
    const observer = new MutationObserver(() => {
      const current = app.state.activeNote || null;
      if (!current) {
        state.lastObservedActive = null;
        closeNoteView();
        return;
      }
      if (current !== state.lastObservedActive && noteEditorHasBody()) openNoteView();
      state.lastObservedActive = current;
    });
    observer.observe(editor, { childList: true, subtree: false, attributes: true, attributeFilter: ['class'] });
  }

  /* ------------------------------------------------------------------ */
  /* Hoja de archivo                                                     */
  /* ------------------------------------------------------------------ */

  function fileBodyLock() {
    document.body.classList.toggle('m-sync-open', Boolean(state.fileOpen));
  }

  function confirmBodyLock() {
    document.body.classList.toggle('m-confirm-open', Boolean(state.confirmResolve));
  }

  function openFileModal() {
    if (!syncModal) return;
    if (!state.fileOpen) {
      state.fileOpen = true;
      syncModal.hidden = false;
      fileBodyLock();
      renderFileModal(true);
      requestAnimationFrame(() => $('[data-m-close-sync]', syncModal)?.focus({ preventScroll: true }));
    } else {
      renderFileModal(true);
    }
  }

  function closeFileModal() {
    if (!state.fileOpen) return;
    state.fileOpen = false;
    if (syncModal) syncModal.hidden = true;
    fileBodyLock();
    const card = $('#m-cloud-card');
    if (card) card.focus({ preventScroll: true });
  }

  function statusHeroMarkup(info) {
    return `
      <div class="m-status-hero tone-${info.tone}">
        <span class="m-status-orb">${icon(info.icon)}</span>
        <div class="m-status-copy">
          <strong>${escapeHtml(info.title)}</strong>
          <span>${escapeHtml(info.subtitle)}</span>
        </div>
      </div>
    `;
  }

  function bannerMarkup(kind, message) {
    if (!message) return '';
    const glyph = kind === 'ok' ? 'check' : 'alert';
    return `
      <div class="m-banner ${kind}" role="${kind === 'error' ? 'alert' : 'status'}">
        ${icon(glyph)}
        <div class="m-banner-copy"><p>${escapeHtml(message)}</p></div>
      </div>
    `;
  }

  function actionButton(label, action, { variant = 'primary', glyph = '', disabled = false, block = false } = {}) {
    return `<button type="button" class="m-button ${variant}${block ? ' block' : ''}" data-m-action="${action}" ${disabled ? 'disabled' : ''}>${glyph ? icon(glyph) : ''}<span>${escapeHtml(label)}</span></button>`;
  }

  function toolsMarkup(snapshot) {
    const installTool = state.installPrompt
      ? `<button type="button" class="m-tool-button" data-m-action="install">
           <span class="m-tool-icon">${icon('install')}</span>
           <span class="m-tool-copy"><strong>Instalar en el móvil</strong><small>Abre Mis Notas como app</small></span>
         </button>`
      : '';
    return `
      <section class="m-tools" aria-label="Copias y dispositivo">
        <div class="m-section-head">
          <span class="m-section-kicker">Copias y dispositivo</span>
          <span class="m-section-line"></span>
        </div>
        <div class="m-tool-buttons">
          <button type="button" class="m-tool-button" data-m-action="export">
            <span class="m-tool-icon">${icon('download')}</span>
            <span class="m-tool-copy"><strong>Guardar copia .mynotes</strong><small>Exporta el cuaderno a un archivo</small></span>
          </button>
          ${installTool}
        </div>
        <p class="m-fineprint">${snapshot.hasFile ? 'El archivo .mynotes es compatible con la app de escritorio.' : 'Puedes abrir en el escritorio cualquier copia .mynotes que guardes aquí.'}</p>
        ${isIosStandaloneHint() ? `<p class="m-install-hint">${icon('install')} <span>Para abrirla como app en iPhone: Compartir → Añadir a pantalla de inicio.</span></p>` : ''}
      </section>
    `;
  }

  function noFileMarkup(snapshot, info) {
    const notes = Number(snapshot.noteCount) || 0;
    const errorMessage = snapshot.status === 'error' && snapshot.message
      ? snapshot.message
      : (state.dotStatus === 'error' ? (state.dotError || 'No se pudo completar la última operación de archivo.') : '');
    const error = errorMessage ? bannerMarkup('error', errorMessage) : '';
    return `
      ${error}
      ${statusHeroMarkup(info)}
      <div class="m-intro-card">
        <div class="m-intro-glyph">${icon('shield')}</div>
        <div>
          <strong>Tu archivo, sin cuentas ni servidores</strong>
          <p>Elige un archivo <b>.mynotes</b> guardado en tu móvil. Los cambios se escribirán en ese mismo archivo y también se guardará una copia local de seguridad.</p>
        </div>
      </div>
      <div class="m-primary-actions">
        ${actionButton(state.busyAction === 'open' ? 'Abriendo…' : 'Abrir archivo .mynotes', 'open', { variant: 'primary', glyph: 'folder', block: true, disabled: state.busyAction === 'open' })}
      </div>
      <p class="m-sync-note">${icon('shield')} ${
        notes > 0
          ? `Tienes ${pluralNotes(notes)} guardadas en este dispositivo. Si abres otro archivo, guarda antes una copia si quieres conservarlas.`
          : 'En Android los cambios se guardan automáticamente en el archivo elegido. En el navegador se guardan en el dispositivo y puedes exportar una copia.'
      }</p>
      ${toolsMarkup(snapshot)}
    `;
  }

  function openedFileMarkup(snapshot, info) {
    const writable = snapshot.writable !== false;
    let banners = '';
    if (snapshot.status === 'error') {
      banners += bannerMarkup('error', snapshot.message || 'No se pudo guardar en el archivo.');
    } else if (!writable) {
      banners += bannerMarkup(
        'warn',
        snapshot.message
          ? `No se pudo escribir en el archivo original: ${snapshot.message} El cambio queda solo en este dispositivo.`
          : 'Este archivo está abierto en modo lectura. Los cambios quedan solo en este dispositivo.'
      );
    } else if (state.dotStatus === 'error') {
      banners += bannerMarkup('error', state.dotError || 'No se pudo completar la última operación de archivo.');
    } else if (snapshot.status === 'pending' || state.dotStatus === 'pending') {
      banners += bannerMarkup('warn', 'Hay cambios pendientes de guardar en el archivo.');
    }

    const size = formatBytes(snapshot.size);
    const saved = snapshot.lastSavedAt ? `Guardado ${relativeTime(snapshot.lastSavedAt)}` : 'Abierto';
    const saveLabel = snapshot.status === 'saving' ? 'Guardando…' : 'Guardar ahora';
    const disableSave = snapshot.status === 'saving' || !writable || state.busyAction === 'save';
    return `
      ${banners}
      ${statusHeroMarkup(info)}
      <div class="m-file-card">
        <span class="m-file-glyph">${icon('file')}</span>
        <div class="m-file-copy">
          <strong>${escapeHtml(snapshot.fileName)}</strong>
          <span>${writable ? 'En este dispositivo · se guarda automáticamente' : 'En este dispositivo · solo lectura en este navegador'}</span>
          <small>${escapeHtml([size, saved].filter(Boolean).join(' · '))}</small>
        </div>
      </div>
      <div class="m-primary-actions">
        ${actionButton(saveLabel, 'save', { variant: 'primary', glyph: 'save', block: true, disabled: disableSave })}
        ${actionButton(state.busyAction === 'open' ? 'Abriendo…' : 'Abrir otro archivo', 'open', { variant: 'secondary', glyph: 'folder', block: true, disabled: state.busyAction === 'open' })}
      </div>
      <p class="m-sync-note">${icon('shield')} ${
        writable
          ? 'Cada cambio se escribe en el archivo elegido y en una copia local para que no pierdas nada.'
          : 'Los cambios se guardan en la copia local del dispositivo; el archivo original no se sustituye ni se crea otro automáticamente.'
      }</p>
      ${toolsMarkup(snapshot)}
    `;
  }

  function fileModalMarkup() {
    const snapshot = state.snapshot;
    const info = effectiveStatusInfo(snapshot, state.dotStatus, state.dotError);
    return snapshot.hasFile ? openedFileMarkup(snapshot, info) : noFileMarkup(snapshot, info);
  }

  function renderFileModal(force = false) {
    if (!state.fileOpen || !syncModal || !syncContent) return;
    const eyebrow = $('#m-sync-eyebrow');
    const title = $('#m-sync-title');
    if (eyebrow) eyebrow.textContent = 'Tu cuaderno';
    if (title) title.textContent = 'Archivo';
    const active = document.activeElement;
    const focusAction = active?.closest?.('#m-sync-content') && active.dataset?.mAction ? active.dataset.mAction : null;
    const html = fileModalMarkup();
    if (!force && syncContent.innerHTML === html) return;
    if (syncContent.innerHTML === html && !force) return;
    const scrollTop = syncContent.scrollTop;
    syncContent.innerHTML = html;
    syncContent.scrollTop = scrollTop;
    if (focusAction) {
      const replacement = $(`[data-m-action="${focusAction}"]`, syncContent);
      if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Acciones de archivo                                                 */
  /* ------------------------------------------------------------------ */

  function showToast(message) {
    app.showToast(message);
  }

  async function handleOpenFile() {
    if (state.busyAction) return;
    const before = platform.getSnapshot();
    const count = Number(before.noteCount) || 0;
    if (count > 0) {
      const confirmed = await confirmAction({
        title: '¿Abrir otro archivo?',
        message: `Elegirás un archivo .mynotes de tu dispositivo y sus notas sustituirán a las actuales (${pluralNotes(count)}).${
          before.hasFile
            ? ' Los cambios ya guardados en el archivo actual no se modifican.'
            : ' Si quieres conservar estas notas locales, cancela y guarda antes una copia.'
        }`,
        confirmLabel: 'Elegir archivo',
        kicker: 'Abrir archivo',
        glyph: 'folder'
      });
      if (!confirmed) return;
    }

    state.busyAction = 'open';
    if (state.fileOpen) renderFileModal(true);
    try {
      // En Android y navegadores con acceso a archivos se vacía primero el
      // guardado pendiente. En el selector <input> antiguo se evita esperar
      // para no perder el gesto del usuario.
      const canAwaitBeforePicker = Boolean(platform.getBridge?.()?.openTextFile) || typeof globalThis.showOpenFilePicker === 'function';
      if (canAwaitBeforePicker) await app.saveNow();
      await app.openNotebook();
      const after = platform.getSnapshot();
      if (after.hasFile && after.lastSavedAt !== before.lastSavedAt) {
        closeFileModal();
        closeNoteView();
        showToast(`Archivo abierto: ${after.fileName}`);
      }
    } catch (error) {
      showToast(error?.message || 'No se pudo abrir el archivo.');
    } finally {
      state.busyAction = '';
      if (state.fileOpen) renderFileModal(true);
    }
  }

  async function handleSaveNow() {
    if (state.busyAction) return;
    state.busyAction = 'save';
    if (state.fileOpen) renderFileModal(true);
    try {
      await app.saveNow();
      const snapshot = platform.getSnapshot();
      if (snapshot.status === 'error') {
        showToast(snapshot.message || 'No se pudo guardar.');
      } else if (snapshot.hasFile && snapshot.writable !== false) {
        showToast('Cambios guardados en el archivo');
      } else {
        showToast('Cambios guardados en este dispositivo');
      }
    } catch (error) {
      showToast(error?.message || 'No se pudo guardar.');
    } finally {
      state.busyAction = '';
      if (state.fileOpen) renderFileModal(true);
    }
  }

  async function handleExport() {
    if (state.busyAction) return;
    state.busyAction = 'export';
    if (state.fileOpen) renderFileModal(true);
    try {
      await app.saveNow();
      const result = await platform.exportNotebook(app.state.book);
      showToast(result?.androidPicker
        ? 'Elige dónde guardar la copia .mynotes'
        : `Copia .mynotes descargada${result?.fileName ? `: ${result.fileName}` : ''}`);
    } catch (error) {
      showToast(error?.message || 'No se pudo exportar el cuaderno.');
    } finally {
      state.busyAction = '';
      if (state.fileOpen) renderFileModal(true);
    }
  }

  async function handleInstall() {
    if (!state.installPrompt) return;
    const prompt = state.installPrompt;
    state.installPrompt = null;
    prompt.prompt();
    try { await prompt.userChoice; } catch { /* Nada que hacer. */ }
    if (state.fileOpen) renderFileModal(true);
  }

  async function runAction(action) {
    if (!action) return;
    if (action === 'open') return handleOpenFile();
    if (action === 'save') return handleSaveNow();
    if (action === 'export') return handleExport();
    if (action === 'install') return handleInstall();
  }

  syncContent?.addEventListener('click', (event) => {
    const target = event.target.closest('button[data-m-action]');
    if (!target || target.disabled) return;
    event.preventDefault();
    Promise.resolve(runAction(target.dataset.mAction)).catch((error) => showToast(error?.message || 'Algo salió mal.'));
  });

  /* ------------------------------------------------------------------ */
  /* Confirmaciones propias                                              */
  /* ------------------------------------------------------------------ */

  function confirmAction({ title, message, confirmLabel = 'Continuar', kicker = 'Confirmar', glyph = 'help', danger = false }) {
    if (!confirmModal) return Promise.resolve(window.confirm(message));
    return new Promise((resolve) => {
      if (state.confirmResolve) {
        const previous = state.confirmResolve;
        state.confirmResolve = null;
        previous(false);
      }
      state.confirmResolve = resolve;
      state.confirmLastFocus = document.activeElement;
      $('#m-confirm-kicker').textContent = kicker;
      $('#m-confirm-title').textContent = title;
      $('#m-confirm-message').textContent = message;
      const glyphWrap = $('.m-confirm-icon', confirmModal);
      if (glyphWrap) glyphWrap.innerHTML = icon(glyph);
      const okButton = $('#m-confirm-ok');
      okButton.textContent = confirmLabel;
      okButton.classList.toggle('danger', Boolean(danger));
      confirmModal.hidden = false;
      confirmModal.dataset.danger = danger ? 'true' : 'false';
      confirmBodyLock();
      requestAnimationFrame(() => okButton.focus({ preventScroll: true }));
    });
  }

  function resolveConfirm(value) {
    if (!state.confirmResolve) return;
    const resolve = state.confirmResolve;
    state.confirmResolve = null;
    if (confirmModal) confirmModal.hidden = true;
    confirmBodyLock();
    resolve(Boolean(value));
    if (state.confirmLastFocus?.isConnected && !state.fileOpen) state.confirmLastFocus.focus?.({ preventScroll: true });
    state.confirmLastFocus = null;
  }

  $('#m-confirm-ok')?.addEventListener('click', () => resolveConfirm(true));
  $('[data-m-confirm-cancel]', confirmModal)?.addEventListener('click', () => resolveConfirm(false));
  confirmModal?.addEventListener('click', (event) => {
    if (event.target === confirmModal) resolveConfirm(false);
  });

  /* ------------------------------------------------------------------ */
  /* Eventos de plataforma                                               */
  /* ------------------------------------------------------------------ */

  platform.subscribe((snapshot) => {
    state.snapshot = snapshot;
    renderChromeStatus(snapshot);
    if (state.fileOpen) renderFileModal(false);
  });

  window.addEventListener('misnotas:book-applied', () => {
    if (!app.state.activeNote) closeNoteView();
    state.lastObservedActive = app.state.activeNote || null;
  });

  /* ------------------------------------------------------------------ */
  /* Botones del chrome y delegación general                             */
  /* ------------------------------------------------------------------ */

  function focusSyncButton() {
    const button = $('#m-cloud-card');
    button?.focus({ preventScroll: true });
  }

  $('#m-back')?.addEventListener('click', (event) => {
    event.preventDefault();
    closeNoteView();
  });

  for (const selector of ['#m-cloud-card', '#m-editor-sync', '#m-topbar-sync']) {
    $(selector)?.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openFileModal();
    });
  }

  $('#m-note-more')?.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    app.hideContextMenu();
    if (!app.state.activeNote) return;
    app.showContextMenu({ preventDefault() {}, clientX: 8, clientY: Math.max(8, window.innerHeight - 240) }, app.state.activeNote);
  });

  $('[data-m-close-sync]', syncModal)?.addEventListener('click', (event) => {
    event.preventDefault();
    closeFileModal();
  });

  syncModal?.addEventListener('click', (event) => {
    if (event.target === syncModal) closeFileModal();
  });

  $('.sidebar-footer .file-location')?.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openFileModal();
  });
  $('.sidebar-footer .file-location')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openFileModal();
    }
  });

  function openContextFromMore(button, kind) {
    const rect = button.getBoundingClientRect();
    const event = { preventDefault() {}, clientX: Math.max(8, Math.min(rect.left, window.innerWidth - 200)), clientY: Math.max(8, rect.top) };
    if (kind === 'note') app.showContextMenu(event, button.dataset.noteMore);
    else app.showProjectContextMenu(event, button.dataset.projectMore);
  }

  document.addEventListener('click', (event) => {
    const noteMore = event.target.closest?.('[data-note-more]');
    if (noteMore) {
      event.preventDefault();
      event.stopPropagation();
      openContextFromMore(noteMore, 'note');
      return;
    }
    const projectMore = event.target.closest?.('[data-project-more]');
    if (projectMore) {
      event.preventDefault();
      event.stopPropagation();
      openContextFromMore(projectMore, 'project');
      return;
    }

    const contextAction = event.target.closest?.('[data-context-action="open"]');
    if (contextAction) {
      requestAnimationFrame(() => {
        if (noteEditorHasBody()) openNoteView();
      });
      return;
    }

    const noteCard = event.target.closest?.('.note-card[data-note]');
    if (noteCard) {
      const id = noteCard.dataset.note;
      requestAnimationFrame(() => {
        if (app.state.activeNote === id && noteEditorHasBody()) openNoteView();
      });
      return;
    }

    if (event.target.closest?.('#new-note')) {
      requestAnimationFrame(() => {
        if (noteEditorHasBody()) openNoteView();
      });
      return;
    }

    const externalLink = event.target.closest?.('#note-body a.note-link[data-external="true"], #note-body a[href^="http://"]:not(.note-reference), #note-body a[href^="https://"]:not(.note-reference)');
    if (externalLink) {
      if (event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      platform.openExternal(externalLink.href).catch((error) => showToast(error?.message || 'No se pudo abrir el enlace.'));
      return;
    }

    const imageWrap = event.target.closest?.('#note-body .note-image-wrap');
    if (imageWrap) {
      if (event.target.closest?.('.image-resize-handle')) return;
      if (typeof event.button === 'number' && event.button !== 0) return;
      const resizedAt = Number(imageWrap.dataset.resizedAt || 0);
      if (Date.now() - resizedAt < 600) return;
      const image = imageWrap.querySelector('img.note-image');
      if (image) {
        event.preventDefault();
        app.openImageViewer(image);
      }
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    // Se captura antes que el renderer compartido para que Escape cierre solo
    // la capa superior. Si hay un diálogo o el buscador interno abierto, el
    // renderer se encarga de cerrarlo.
    if (state.confirmResolve) {
      event.preventDefault();
      event.stopPropagation();
      resolveConfirm(false);
      return;
    }
    if (state.fileOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeFileModal();
      return;
    }
    const sharedDialogOpen = $$('.dialog-backdrop').some((element) => !element.hidden) || Boolean($('.context-menu.visible')) || Boolean($('#find-bar') && !$('#find-bar').hidden);
    if (!sharedDialogOpen && state.noteViewOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeNoteView();
    }
  }, true);

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
    if (state.fileOpen) renderFileModal(true);
  });

  window.addEventListener('appinstalled', () => {
    state.installPrompt = null;
    showToast('Mis Notas instalada en el dispositivo');
    if (state.fileOpen) renderFileModal(true);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      renderChromeStatus(platform.getSnapshot());
      if (state.fileOpen) renderFileModal(false);
    }
  });

  window.addEventListener('resize', () => {
    if (!isMobileLayout()) {
      document.body.classList.remove('m-note-open');
    } else if (state.noteViewOpen && app.state.activeNote) {
      document.body.classList.add('m-note-open');
    }
  });

  /* ------------------------------------------------------------------ */
  /* Arranque                                                            */
  /* ------------------------------------------------------------------ */

  function handleBack() {
    if (state.confirmResolve) {
      resolveConfirm(false);
      return true;
    }
    if (state.fileOpen) {
      closeFileModal();
      return true;
    }
    const sharedDialogOpen = $$('.dialog-backdrop').some((element) => !element.hidden)
      || Boolean($('.context-menu.visible'))
      || Boolean($('#find-bar') && !$('#find-bar').hidden)
      || Boolean($('#image-viewer') && !$('#image-viewer').hidden);
    if (sharedDialogOpen) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      return true;
    }
    if (state.noteViewOpen) {
      closeNoteView();
      return true;
    }
    return false;
  }

  function afterStart(startResult) {
    state.snapshot = platform.getSnapshot();
    renderChromeStatus(state.snapshot);
    if (startResult?.ok === false && startResult.error) showToast(startResult.error);
    if (state.fileOpen) renderFileModal(true);
    document.body.classList.add('m-ready');
    if (boot) {
      boot.classList.add('hidden');
      setTimeout(() => boot.remove(), 420);
    }
    if (!isMobileLayout() && state.noteViewOpen) document.body.classList.remove('m-note-open');
  }

  return {
    afterStart,
    handleBack,
    closeNoteView,
    openFileModal,
    closeFileModal,
    focusSyncButton,
    // Alias de compatibilidad con el arranque anterior.
    openSyncModal: openFileModal,
    closeSyncModal: closeFileModal
  };
}
