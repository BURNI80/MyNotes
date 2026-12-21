const DB_NAME = 'misnotas-mobile';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result), { once: true });
    request.addEventListener('error', () => reject(request.error || new Error('No se pudo acceder al almacenamiento local.')), { once: true });
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve(), { once: true });
    transaction.addEventListener('abort', () => reject(transaction.error || new Error('La escritura local se canceló.')), { once: true });
    transaction.addEventListener('error', () => reject(transaction.error || new Error('No se pudo guardar en el almacenamiento local.')), { once: true });
  });
}

/**
 * Almacén clave-valor sobre IndexedDB. El cuaderno con imágenes puede superar
 * ampliamente el límite de localStorage, por eso se guarda aquí.
 */
export class IndexedDBStore {
  constructor({ indexedDBImpl = globalThis.indexedDB, localStorageImpl = globalThis.localStorage, dbName = DB_NAME } = {}) {
    this.indexedDB = indexedDBImpl;
    this.localStorage = localStorageImpl;
    this.dbName = dbName;
    this.dbPromise = null;
  }

  open() {
    if (!this.indexedDB) return Promise.resolve(null);
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const request = this.indexedDB.open(this.dbName, DB_VERSION);
        request.addEventListener('upgradeneeded', () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        });
        request.addEventListener('success', () => resolve(request.result), { once: true });
        request.addEventListener('error', () => reject(request.error || new Error('No se pudo abrir el almacenamiento local.')), { once: true });
        request.addEventListener('blocked', () => reject(new Error('El almacenamiento local está bloqueado por otra pestaña.')), { once: true });
      });
    }
    return this.dbPromise;
  }

  async get(key) {
    const db = await this.open().catch(() => null);
    if (!db) return this.getFallback(key);
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const result = await requestToPromise(transaction.objectStore(STORE_NAME).get(key));
    return result === undefined ? null : result;
  }

  async set(key, value) {
    const db = await this.open().catch(() => null);
    if (!db) {
      this.setFallback(key, value);
      return;
    }
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put(value, key);
    await transactionDone(transaction);
  }

  async remove(key) {
    const db = await this.open().catch(() => null);
    if (!db) {
      this.removeFallback(key);
      return;
    }
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(key);
    await transactionDone(transaction);
  }

  getFallback(key) {
    try {
      const raw = this.localStorage?.getItem(`misnotas.fallback.${key}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  setFallback(key, value) {
    try {
      this.localStorage?.setItem(`misnotas.fallback.${key}`, JSON.stringify(value));
    } catch {
      // Sin almacenamiento disponible: el cuaderno seguirá en memoria durante la sesión.
    }
  }

  removeFallback(key) {
    try {
      this.localStorage?.removeItem(`misnotas.fallback.${key}`);
    } catch {
      // Nada que hacer.
    }
  }
}

export class MemoryStore {
  constructor(initial = {}) {
    this.data = new Map(Object.entries(initial));
  }

  async get(key) {
    return this.data.has(key) ? structuredClone(this.data.get(key)) : null;
  }

  async set(key, value) {
    this.data.set(key, structuredClone(value));
  }

  async remove(key) {
    this.data.delete(key);
  }
}
