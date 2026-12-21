import { APP_CONFIG, DEFAULT_LOCAL_NAME } from './config.js';
import { IndexedDBStore } from './storage.js';
import { cloneBook, defaultBook, normalizeBook, parseNotebook, serializeBook } from './book.js';

const STORE_BOOK_KEY = 'local.book.v2';
const STORE_META_KEY = 'local.meta.v2';
const STORE_HANDLE_KEY = 'device.handle.v1';
const LEGACY_BOOK_KEY = 'book';

function isHttpUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseBridgeResult(raw) {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function ensureNotebookName(value) {
  const clean = String(value || '').trim() || DEFAULT_LOCAL_NAME;
  return clean.toLowerCase().endsWith('.mynotes') ? clean : `${clean}.mynotes`;
}

/**
 * Plataforma móvil basada en un archivo .mynotes del propio dispositivo.
 *
 * - En la APK de Android se usa el puente nativo SAF para abrir archivos.
 * - En navegadores compatibles se usa File System Access API.
 * - En el resto se abre el archivo en modo lectura/importación.
 *
 * En todos los casos se mantiene una copia local en IndexedDB para no perder
 * cambios si el archivo deja de estar disponible.
 */
export class Platform {
  constructor({
    store = new IndexedDBStore(),
    config = APP_CONFIG,
    androidBridge = globalThis.MisNotasAndroid || null,
    documentImpl = typeof document !== 'undefined' ? document : null,
    now = () => Date.now(),
  } = {}) {
    this.store = store;
    this.config = config;
    this.androidBridge = androidBridge;
    this.document = documentImpl;
    this.now = now;
    this.app = null;
    this.book = defaultBook();
    this.file = null;
    this.status = 'local';
    this.dirty = false;
    this.error = '';
    this.lastSavedAt = null;
    this.lastSize = 0;
    this.writeQueue = Promise.resolve();
    this.onSnapshot = null;
    this.snapshot = this.buildSnapshot();

    this.api = {
      loadDefault: () => this.loadDefault(),
      openNotebook: () => this.openNotebook(),
      saveNotebook: (payload) => this.saveNotebook(payload),
      saveAsNotebook: (payload) => this.saveAsNotebook(payload),
      openExternal: (url) => this.openExternal(url),
    };

    this.ready = this.init();
  }

  getBridge() {
    return this.androidBridge || globalThis.MisNotasAndroid || null;
  }

  async init() {
    let savedBook = null;
    let meta = null;
    try {
      savedBook = await this.store.get(STORE_BOOK_KEY);
      meta = await this.store.get(STORE_META_KEY);
      if (!savedBook) {
        const legacy = await this.store.get(LEGACY_BOOK_KEY);
        if (legacy) savedBook = legacy;
      }
    } catch {
      // Sin almacenamiento local seguimos con un cuaderno vacío en memoria.
    }

    const localBook = normalizeBook(savedBook) || defaultBook();
    const localDirty = Boolean(meta?.dirty);
    let lastSavedAt = Number(meta?.lastSavedAt) > 0 ? Number(meta.lastSavedAt) : null;
    let file = null;
    let restored = false;
    let error = '';

    const bridge = this.getBridge();
    // Archivo de Android abierto anteriormente (SAF con permiso persistente).
    if (meta?.androidUri && bridge?.readTextFile) {
      try {
        const result = parseBridgeResult(bridge.readTextFile(meta.androidUri));
        if (!result?.ok) throw new Error(result?.error || 'No se pudo leer el archivo.');
        const deviceBook = parseNotebook(result.text);
        file = {
          kind: 'android',
          uri: meta.androidUri,
          name: result.name || meta.fileName || DEFAULT_LOCAL_NAME,
          writable: false
        };
        this.file = file;
        if (localDirty && savedBook) {
          // El archivo Android se mantiene deliberadamente en lectura. Los
          // cambios pendientes se conservan en IndexedDB, nunca se suben.
          this.book = localBook;
          this.dirty = false;
          this.status = 'local';
          this.error = '';
          lastSavedAt = this.now();
        } else {
          this.book = deviceBook;
          this.dirty = false;
          this.status = 'local';
          lastSavedAt = this.now();
        }
        restored = true;
      } catch {
        error = 'No se pudo volver a abrir el archivo. Vuelve a elegirlo para seguir guardando en él.';
      }
    }

    // 2. Archivo del navegador (File System Access API).
    if (!restored && meta?.fsLinked) {
      try {
        const handle = await this.store.get(STORE_HANDLE_KEY);
        if (handle?.getFile) {
          const permission = await (handle.queryPermission?.({ mode: 'readwrite' }) || 'granted');
          if (permission === 'granted') {
            const fileObject = await handle.getFile();
            const deviceBook = parseNotebook(await fileObject.text());
            file = {
              kind: 'fs',
              handle,
              name: fileObject.name || handle.name || meta.fileName || DEFAULT_LOCAL_NAME,
              writable: true
            };
            this.file = file;
            if (localDirty && savedBook) {
              this.book = localBook;
              this.status = 'saved';
              try {
                await this.writeFsFile(this.book, file);
                this.dirty = false;
                this.error = '';
                lastSavedAt = this.now();
              } catch (writeError) {
                this.dirty = true;
                file.writable = false;
                this.status = 'error';
                this.error = writeError.message || 'No se pudieron guardar los cambios pendientes en el archivo.';
              }
            } else {
              this.book = deviceBook;
              this.dirty = false;
              this.status = 'saved';
              lastSavedAt = this.now();
            }
            restored = true;
          }
        }
      } catch {
        error = 'Vuelve a abrir el archivo del dispositivo para seguir guardando en él.';
      }
    }

    if (!restored) {
      this.book = localBook;
      this.file = null;
      this.dirty = false;
      this.error = error;
      this.status = error ? 'error' : 'local';
    } else if (!this.file) {
      this.status = this.error ? 'error' : 'local';
    }

    this.lastSavedAt = lastSavedAt;
    this.lastSize = serializeBook(this.book).length;
    this.snapshot = this.buildSnapshot();

    try {
      if (savedBook) await this.store.set(STORE_BOOK_KEY, this.book);
      await this.persistMeta();
    } catch {
      // La copia local se reintentará en el siguiente guardado.
    }
    return this.snapshot;
  }

  buildSnapshot() {
    const hasFile = Boolean(this.file);
    const writable = hasFile ? this.file.writable !== false : false;
    return {
      connected: hasFile,
      hasFile,
      source: hasFile ? 'device' : 'local',
      fileName: this.file?.name || DEFAULT_LOCAL_NAME,
      filePath: hasFile ? this.file.name : 'Cuaderno local',
      status: this.status,
      dirty: this.dirty,
      writable,
      message: this.error || '',
      lastSavedAt: this.lastSavedAt,
      size: this.lastSize,
      noteCount: this.book.notes.length
    };
  }

  emit() {
    this.snapshot = this.buildSnapshot();
    try {
      this.onSnapshot?.(this.snapshot);
    } catch {
      // La UI nunca debe bloquear el guardado.
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try {
        const makeEvent = typeof CustomEvent === 'function'
          ? (type) => new CustomEvent(type, { detail: this.snapshot })
          : (type) => Object.assign(new Event(type), { detail: this.snapshot });
        window.dispatchEvent(makeEvent('misnotas:file'));
      } catch {
        // Los eventos son solo un extra de integración; la UI usa subscribe().
      }
    }
  }

  async attachRenderer(app) {
    this.app = app;
  }

  getSnapshot() {
    return this.snapshot;
  }

  subscribe(callback) {
    this.onSnapshot = callback;
    callback(this.getSnapshot());
    return () => {
      if (this.onSnapshot === callback) this.onSnapshot = null;
    };
  }

  async persistMeta() {
    const meta = {
      fileName: this.file?.name || null,
      source: this.file ? 'device' : 'local',
      androidUri: this.file?.kind === 'android' ? this.file.uri : null,
      fsLinked: this.file?.kind === 'fs',
      dirty: this.dirty,
      lastSavedAt: this.lastSavedAt
    };
    await this.store.set(STORE_META_KEY, meta);
  }

  async loadDefault() {
    await this.ready;
    return {
      book: cloneBook(this.book),
      filePath: this.snapshot.filePath,
      fileName: this.snapshot.fileName
    };
  }

  async start() {
    await this.ready;
    if (typeof window !== 'undefined' && window.misNotasApp) this.app = window.misNotasApp;
    this.emit();
    return { ok: true, snapshot: this.snapshot };
  }

  /* ------------------------------------------------------------------ */
  /* Guardado                                                            */
  /* ------------------------------------------------------------------ */

  async saveNotebook({ book } = {}) {
    await this.ready;
    const nextBook = cloneBook(book);
    this.book = nextBook;
    this.lastSize = serializeBook(nextBook).length;
    const canWriteLinkedFile = this.file && this.file.writable !== false;
    if (!this.file || canWriteLinkedFile) this.error = '';
    this.status = 'saving';
    this.emit();

    try {
      await this.store.set(STORE_BOOK_KEY, nextBook);

      if (canWriteLinkedFile) {
        this.dirty = true;
        await this.persistMeta();
        await this.writeLinkedFile(nextBook);
        this.dirty = false;
        this.status = 'saved';
      } else {
        this.dirty = false;
        this.status = 'local';
      }

      this.lastSavedAt = this.now();
      await this.persistMeta();
      this.emit();
      return { ok: true, filePath: this.snapshot.filePath };
    } catch (error) {
      this.dirty = Boolean(this.file && this.file.writable !== false);
      if (this.file) {
        // Conservamos el cambio en IndexedDB, pero no cambiamos el URI ni
        // creamos otro archivo: el vínculo siempre sigue siendo el original.
        this.file.writable = false;
      }
      this.status = 'error';
      const rawMessage = error?.message || 'No se pudo guardar en el archivo.';
      this.error = this.file?.kind === 'android' && /EBADF|bad file descriptor/i.test(rawMessage)
        ? 'OneDrive no permite escribir directamente sobre el archivo original (EBADF). El cambio queda guardado en este dispositivo.'
        : rawMessage;
      this.lastSavedAt = this.now();
      try { await this.persistMeta(); } catch { /* copia local ya intentada */ }
      this.emit();
      throw error;
    }
  }

  async writeLinkedFile(book) {
    if (!this.file) return;
    if (this.file.kind === 'android') return;
    if (this.file.kind === 'fs') return this.writeFsFile(book, this.file);
    // Archivos abiertos con <input type=file>: el navegador no permite escribir
    // de vuelta; los cambios quedan en la copia local y se pueden exportar.
  }

  async writeAndroidFile(book, file, bridge) {
    if (!bridge?.writeTextFile) throw new Error('Esta versión de la app no puede guardar en el archivo abierto.');
    const task = async () => {
      const result = parseBridgeResult(bridge.writeTextFile(file.uri, serializeBook(book)));
      if (!result?.ok) throw new Error(result?.error || 'No se pudo guardar en el archivo. Comprueba que siga disponible.');
    };
    this.writeQueue = this.writeQueue.then(task, task);
    await this.writeQueue;
  }

  async writeFsFile(book, file) {
    const task = async () => {
      if (!file.handle) throw new Error('El archivo ya no está disponible.');
      let permission = await (file.handle.queryPermission?.({ mode: 'readwrite' }) || 'granted');
      if (permission !== 'granted') permission = await file.handle.requestPermission?.({ mode: 'readwrite' });
      if (permission !== 'granted') throw new Error('No hay permiso para guardar en el archivo.');
      const writable = await file.handle.createWritable();
      try {
        await writable.write(serializeBook(book));
      } finally {
        await writable.close();
      }
    };
    this.writeQueue = this.writeQueue.then(task, task);
    await this.writeQueue;
  }

  /* ------------------------------------------------------------------ */
  /* Apertura de archivos                                                */
  /* ------------------------------------------------------------------ */

  async openNotebook() {
    const previousBook = cloneBook(this.app?.state?.book || this.book);
    const previousFile = this.file ? { ...this.file } : null;

    // El selector debe abrirse dentro del gesto del usuario, sin esperas previas.
    const picked = await this.pickDeviceFile();
    if (!picked) return null;

    await this.ready;
    const nextBook = parseNotebook(picked.text);

    const sameFile = previousFile ? await this.isSameFile(previousFile, picked.file) : false;
    if (previousFile && !sameFile) {
      if (previousFile.writable === false && (this.dirty || this.error)) {
        throw new Error('El archivo actual tiene cambios pendientes que no se pudieron guardar. Guarda una copia antes de abrir otro archivo.');
      }
      try {
        await this.writeSpecificFile(previousFile, previousBook);
      } catch (error) {
        throw new Error(`No se pudo guardar el archivo actual (${error?.message || 'error desconocido'}). No se abrió otro para no perder cambios.`);
      }
    }

    this.book = nextBook;
    this.file = picked.file;
    this.dirty = false;
    this.error = '';
    this.status = this.file.writable === false ? 'local' : 'saved';
    this.lastSavedAt = this.now();
    this.lastSize = serializeBook(nextBook).length;

    try {
      await this.store.set(STORE_BOOK_KEY, nextBook);
      if (this.file.kind === 'fs') await this.store.set(STORE_HANDLE_KEY, this.file.handle);
      else await this.store.remove(STORE_HANDLE_KEY);
      await this.persistMeta();
    } catch {
      // La copia local se guardará en el siguiente cambio.
    }

    this.emit();
    return {
      book: cloneBook(nextBook),
      filePath: this.snapshot.filePath,
      fileName: this.file.name
    };
  }

  async isSameFile(left, right) {
    if (!left || !right || left.kind !== right.kind) return false;
    if (left.kind === 'graph') return left.itemId === right.itemId;
    if (left.kind === 'android') return left.uri === right.uri;
    if (left.kind === 'fs') {
      try { return await left.handle.isSameEntry(right.handle); } catch { return left.handle === right.handle; }
    }
    if (left.kind === 'input') return left.name === right.name;
    return false;
  }

  async writeSpecificFile(file, book) {
    if (!file || file.writable === false) return;
    if (file.kind === 'android') return this.writeAndroidFile(book, file, this.getBridge());
    if (file.kind === 'fs') return this.writeFsFile(book, file);
  }

  pickDeviceFile() {
    const bridge = this.getBridge();
    if (bridge?.openTextFile) {
      return this.openAndroidFile(bridge).then((result) => {
        if (!result) return null;
        return {
          file: {
            kind: 'android',
            uri: result.uri,
            name: result.name || DEFAULT_LOCAL_NAME,
            writable: false
          },
          text: result.text
        };
      });
    }

    const picker = typeof globalThis.showOpenFilePicker === 'function'
      ? globalThis.showOpenFilePicker
      : (typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function' ? window.showOpenFilePicker : null);
    if (picker) {
      return picker.call(typeof window !== 'undefined' ? window : globalThis, { multiple: false })
        .then(async (handles) => {
          const handle = handles?.[0];
          if (!handle) return null;
          const fileObject = await handle.getFile();
          return {
            file: {
              kind: 'fs',
              handle,
              name: fileObject.name || handle.name || DEFAULT_LOCAL_NAME,
              writable: true
            },
            text: await fileObject.text()
          };
        })
        .catch((error) => {
          if (error?.name === 'AbortError') return null;
          throw error;
        });
    }

    return this.pickFileWithInput();
  }

  openAndroidFile(bridge) {
    return new Promise((resolve, reject) => {
      if (typeof window === 'undefined') {
        reject(new Error('El selector nativo solo está disponible en la app de Android.'));
        return;
      }
      const previous = window.misNotasAndroidFileResult;
      let settled = false;
      const cleanup = () => {
        if (window.misNotasAndroidFileResult !== handler) return;
        if (previous) window.misNotasAndroidFileResult = previous;
        else {
          try { delete window.misNotasAndroidFileResult; } catch { window.misNotasAndroidFileResult = undefined; }
        }
      };
      const handler = (raw) => {
        if (settled) return;
        settled = true;
        cleanup();
        const result = parseBridgeResult(raw);
        if (!result) {
          reject(new Error('No se pudo leer la respuesta del selector de archivos.'));
          return;
        }
        if (result.cancelled) {
          resolve(null);
          return;
        }
        if (!result.ok) {
          reject(new Error(result.error || 'No se pudo abrir el archivo.'));
          return;
        }
        resolve(result);
      };
      window.misNotasAndroidFileResult = handler;
      try {
        bridge.openTextFile();
      } catch (error) {
        settled = true;
        cleanup();
        reject(error);
      }
    });
  }

  pickFileWithInput() {
    return new Promise((resolve, reject) => {
      if (!this.document?.createElement || !this.document.body) {
        reject(new Error('Este dispositivo no permite abrir archivos desde la app.'));
        return;
      }
      const input = this.document.createElement('input');
      input.type = 'file';
      input.accept = '.mynotes,application/json,text/plain';
      input.hidden = true;
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(value);
      };
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) {
          finish(null);
          return;
        }
        try {
          const text = await file.text();
          finish({
            file: { kind: 'input', name: file.name || DEFAULT_LOCAL_NAME, writable: false },
            text
          });
        } catch (error) {
          if (settled) return;
          settled = true;
          input.remove();
          reject(error);
        }
      });
      input.addEventListener('cancel', () => finish(null));
      this.document.body.appendChild(input);
      try {
        input.click();
      } catch (error) {
        if (settled) return;
        settled = true;
        input.remove();
        reject(error);
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Copias de seguridad                                                 */
  /* ------------------------------------------------------------------ */

  async exportNotebook(book = this.app?.state?.book || this.book) {
    const text = serializeBook(book);
    const fileName = ensureNotebookName(this.file?.name || DEFAULT_LOCAL_NAME);
    const bridge = this.getBridge();
    if (bridge?.saveTextFile) {
      bridge.saveTextFile(fileName, text);
      return { fileName, androidPicker: true };
    }
    const doc = this.document || (typeof document !== 'undefined' ? document : null);
    if (!doc?.createElement) throw new Error('No se pudo preparar la descarga del cuaderno.');
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = doc.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    doc.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { fileName };
  }

  async saveAsNotebook({ book } = {}) {
    await this.ready;
    await this.exportNotebook(book || this.book);
    return { filePath: this.snapshot.filePath };
  }

  async openExternal(url) {
    if (!isHttpUrl(url)) throw new Error('El enlace no es una URL HTTP o HTTPS válida.');
    const target = new URL(String(url)).toString();
    const opened = window.open(target, '_blank', 'noopener,noreferrer');
    if (!opened) window.location.assign(target);
    return true;
  }
}

export function createPlatform(options = {}) {
  return new Platform(options);
}
