/**
 * Lưu/khôi phục FileSystemDirectoryHandle gốc của vùng Game (IndexedDB riêng).
 * Chỉ save/load/clear handle. Không chọn thư mục, không xin quyền, không I/O file.
 * Namespace IndexedDB riêng vùng Game; không import/gọi store handle của Truyện.
 * Ai gọi sau: bước G3 kết nối thư mục Game. Test: gameDirectoryHandleStore.test.js.
 */

export const GAME_DIRECTORY_DB_NAME = 'ttc_game_directory_connection';
export const GAME_DIRECTORY_DB_VERSION = 1;
export const GAME_DIRECTORY_STORE_NAME = 'handles';
export const GAME_DIRECTORY_LAST_HANDLE_KEY = 'last_game_root_directory';

const OPEN_DB_TIMEOUT_MS = 4000;

/** Cho phép test thay IndexedDB mà không đụng global của Truyện. */
let indexedDbOverride = null;

export function __setGameDirectoryIndexedDbForTests(fakeIndexedDb) {
  indexedDbOverride = fakeIndexedDb;
}

function getIndexedDb() {
  if (indexedDbOverride) return indexedDbOverride;
  if (typeof indexedDB === 'undefined') return null;
  return indexedDB;
}

function openDatabase() {
  const idb = getIndexedDb();
  if (!idb) {
    return Promise.reject(new Error('IndexedDB is not available'));
  }

  return new Promise((resolve, reject) => {
    const request = idb.open(GAME_DIRECTORY_DB_NAME, GAME_DIRECTORY_DB_VERSION);
    let timeoutId = null;
    let settled = false;

    const settle = (handler, value) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      handler(value);
    };

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(GAME_DIRECTORY_STORE_NAME)) {
        db.createObjectStore(GAME_DIRECTORY_STORE_NAME);
      }
    };

    request.onerror = () => {
      settle(reject, request.error || new Error('Failed to open game directory handle store'));
    };

    request.onblocked = () => {
      settle(reject, new Error('Opening game directory handle store was blocked by another browser context'));
    };

    request.onsuccess = () => {
      settle(resolve, request.result);
    };

    timeoutId = setTimeout(() => {
      settle(reject, new Error('Timed out while opening game directory handle store'));
    }, OPEN_DB_TIMEOUT_MS);
  });
}

function readValue(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GAME_DIRECTORY_STORE_NAME, 'readonly');
    const store = tx.objectStore(GAME_DIRECTORY_STORE_NAME);
    const request = store.get(key);

    request.onsuccess = () => {
      resolve(request.result ?? null);
    };
    request.onerror = () => {
      reject(request.error || new Error('Failed to read game directory handle'));
    };
    tx.onabort = () => {
      reject(tx.error || new Error('Game directory handle read aborted'));
    };
  });
}

function writeValue(db, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GAME_DIRECTORY_STORE_NAME, 'readwrite');
    const store = tx.objectStore(GAME_DIRECTORY_STORE_NAME);
    store.put(value, key);

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to persist game directory handle'));
    tx.onabort = () => reject(tx.error || new Error('Game directory handle write aborted'));
  });
}

function deleteValue(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(GAME_DIRECTORY_STORE_NAME, 'readwrite');
    const store = tx.objectStore(GAME_DIRECTORY_STORE_NAME);
    store.delete(key);

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to clear game directory handle'));
    tx.onabort = () => reject(tx.error || new Error('Game directory handle clear aborted'));
  });
}

function closeDb(db) {
  try {
    db?.close();
  } catch {
    /* ignore close errors */
  }
}

function isPersistableHandle(handle) {
  return Boolean(handle) && handle !== 'LOCAL_STORAGE' && typeof handle === 'object';
}

/**
 * @returns {Promise<{ ok: true } | { ok: false, reason: string, error?: Error }>}
 */
export async function saveGameDirectoryHandle(handle) {
  if (!isPersistableHandle(handle)) {
    return {
      ok: false,
      reason: 'invalid_handle',
      error: new Error('Game directory handle must be a FileSystemDirectoryHandle object'),
    };
  }

  let db = null;
  try {
    db = await openDatabase();
    await writeValue(db, GAME_DIRECTORY_LAST_HANDLE_KEY, handle);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: 'indexeddb_error',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  } finally {
    closeDb(db);
  }
}

/**
 * @returns {Promise<{ ok: true, handle: object|null } | { ok: false, reason: string, error?: Error, handle: null }>}
 */
export async function loadGameDirectoryHandle() {
  let db = null;
  try {
    db = await openDatabase();
    const handle = await readValue(db, GAME_DIRECTORY_LAST_HANDLE_KEY);
    return { ok: true, handle: handle ?? null };
  } catch (error) {
    return {
      ok: false,
      reason: 'indexeddb_error',
      error: error instanceof Error ? error : new Error(String(error)),
      handle: null,
    };
  } finally {
    closeDb(db);
  }
}

/**
 * @returns {Promise<{ ok: true } | { ok: false, reason: string, error?: Error }>}
 */
export async function clearGameDirectoryHandle() {
  let db = null;
  try {
    db = await openDatabase();
    await deleteValue(db, GAME_DIRECTORY_LAST_HANDLE_KEY);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: 'indexeddb_error',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  } finally {
    closeDb(db);
  }
}
