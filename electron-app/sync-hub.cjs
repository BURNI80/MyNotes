const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { defaultBook, normalizeBook, mergeBooks } = require('./sync-core.cjs');

function createCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

function normalizeCode(value) {
  return String(value || '').replace(/[^0-9a-z]/gi, '').toUpperCase();
}

/**
 * Estado de sincronización compartido entre la app de escritorio y el móvil.
 *
 * No hay nube: la app de escritorio hace de punto de encuentro en la red local.
 * Cada lado guarda la última versión acordada (base) y el hub combina los
 * cambios con una mezcla a tres bandas. Si ambos editan la misma nota, la
 * versión remota se conserva como una copia de conflicto.
 */
class SyncHub {
  constructor({ statePath, now = () => new Date().toISOString(), persistDelay = 1200 } = {}) {
    this.statePath = statePath;
    this.now = now;
    this.persistDelay = persistDelay;
    this.state = {
      code: createCode(),
      filePath: null,
      book: defaultBook(),
      desktopBase: defaultBook(),
      mobileBase: defaultBook(),
      updatedAt: null
    };
    this.operation = Promise.resolve();
    this.saveTimer = null;
    this.ready = this.load();
  }

  async load() {
    if (!this.statePath) return this.state;
    try {
      const raw = await fs.readFile(this.statePath, 'utf8');
      const parsed = JSON.parse(raw);
      const code = normalizeCode(parsed.code);
      this.state = {
        code: code.length >= 6 ? code : createCode(),
        filePath: typeof parsed.filePath === 'string' && parsed.filePath ? parsed.filePath : null,
        book: normalizeBook(parsed.book) || defaultBook(),
        desktopBase: normalizeBook(parsed.desktopBase) || defaultBook(),
        mobileBase: normalizeBook(parsed.mobileBase) || defaultBook(),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null
      };
    } catch {
      // Primera ejecución o archivo dañado: se empieza con un hub vacío.
    }
    return this.state;
  }

  enqueue(task) {
    const run = this.operation.then(task, task);
    this.operation = run.catch(() => {});
    return run;
  }

  async saveNow() {
    if (!this.statePath) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    await fs.mkdir(path.dirname(this.statePath), { recursive: true });
    const temporary = `${this.statePath}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(temporary, this.statePath);
  }

  scheduleSave() {
    if (!this.statePath) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow().catch(() => {});
    }, this.persistDelay);
    this.saveTimer.unref?.();
  }

  async flush() {
    await this.operation.catch(() => {});
    await this.saveNow().catch(() => {});
  }

  codeMatches(value) {
    const expected = normalizeCode(this.state.code);
    const received = normalizeCode(value);
    if (!expected || expected.length !== received.length) return false;
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
    } catch {
      return false;
    }
  }

  ensureFile(filePath, book) {
    const normalizedPath = typeof filePath === 'string' ? filePath : '';
    const normalizedBook = normalizeBook(book) || defaultBook();
    if (normalizedPath && this.state.filePath && this.state.filePath !== normalizedPath) {
      this.state.filePath = normalizedPath;
      this.state.book = normalizedBook;
      this.state.desktopBase = normalizedBook;
      this.state.mobileBase = defaultBook();
      this.state.updatedAt = this.now();
      return true;
    }
    if (normalizedPath && !this.state.filePath) this.state.filePath = normalizedPath;
    return false;
  }

  async resetForFile({ filePath, book } = {}) {
    return this.enqueue(async () => {
      const normalizedPath = typeof filePath === 'string' ? filePath : '';
      const normalizedBook = normalizeBook(book) || defaultBook();
      this.state.filePath = normalizedPath || this.state.filePath;
      this.state.book = normalizedBook;
      this.state.desktopBase = normalizedBook;
      this.state.mobileBase = defaultBook();
      this.state.updatedAt = this.now();
      await this.saveNow();
      return this.getInfo();
    });
  }

  async syncFromDesktop({ book, filePath } = {}) {
    return this.enqueue(async () => {
      const local = normalizeBook(book) || defaultBook();
      this.ensureFile(filePath, local);
      const result = mergeBooks(this.state.desktopBase, local, this.state.book, { now: this.now });
      this.state.book = result.book;
      this.state.desktopBase = result.book;
      this.state.updatedAt = this.now();
      await this.saveNow();
      return { book: result.book, conflicts: result.conflicts, updatedAt: this.state.updatedAt };
    });
  }

  async syncFromMobile({ book, base } = {}) {
    return this.enqueue(async () => {
      const local = normalizeBook(book) || defaultBook();
      const clientBase = normalizeBook(base);
      const baseBook = clientBase || this.state.mobileBase || defaultBook();
      const result = mergeBooks(baseBook, local, this.state.book, { now: this.now });
      this.state.book = result.book;
      this.state.mobileBase = result.book;
      this.state.updatedAt = this.now();
      await this.saveNow();
      return { book: result.book, conflicts: result.conflicts, updatedAt: this.state.updatedAt };
    });
  }

  async publishDesktop({ book, filePath } = {}) {
    return this.enqueue(async () => {
      const local = normalizeBook(book) || defaultBook();
      const reset = this.ensureFile(filePath, local);
      if (reset) {
        await this.saveNow();
        return { book: this.state.book, conflicts: [], updatedAt: this.state.updatedAt };
      }
      const result = mergeBooks(this.state.desktopBase, local, this.state.book, { now: this.now });
      this.state.book = result.book;
      // El escritorio todavía no ha recibido la mezcla; su base sigue siendo lo
      // que tiene abierto para que el próximo "Sincronizar" le entregue cambios.
      this.state.desktopBase = local;
      this.state.updatedAt = this.now();
      this.scheduleSave();
      return { book: result.book, conflicts: result.conflicts, updatedAt: this.state.updatedAt };
    });
  }

  getInfo() {
    return {
      filePath: this.state.filePath,
      updatedAt: this.state.updatedAt,
      hasBook: this.state.book.notes.length > 0 || this.state.book.folders.length > 0
    };
  }
}

module.exports = { SyncHub, createCode, normalizeCode };
