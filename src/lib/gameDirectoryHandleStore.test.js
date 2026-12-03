/**
 * Test store handle thư mục Game — mock IndexedDB, không đụng FS/OneDrive thật.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GAME_DIRECTORY_DB_NAME,
  GAME_DIRECTORY_LAST_HANDLE_KEY,
  GAME_DIRECTORY_STORE_NAME,
  __setGameDirectoryIndexedDbForTests,
  clearGameDirectoryHandle,
  loadGameDirectoryHandle,
  saveGameDirectoryHandle,
} from './gameDirectoryHandleStore.js';

function createMemoryIndexedDb() {
  /** @type {Map<string, Map<string, Map<any, any>>>} */
  const databases = new Map();
  const openCounts = new Map();
  const openedNames = [];

  function ensureDb(name, version) {
    if (!databases.has(name)) {
      databases.set(name, {
        version,
        stores: new Map(),
      });
    }
    return databases.get(name);
  }

  function createRequest() {
    const request = {
      result: null,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
      onblocked: null,
    };
    return request;
  }

  function fire(request, handlerName) {
    Promise.resolve().then(() => {
      const handler = request[handlerName];
      if (typeof handler === 'function') handler({ target: request });
    });
  }

  const indexedDB = {
    open(name, version = 1) {
      openedNames.push(name);
      openCounts.set(name, (openCounts.get(name) || 0) + 1);
      const request = createRequest();
      const existing = databases.get(name);
      const needsUpgrade = !existing || existing.version < version;
      const record = ensureDb(name, version);

      const db = {
        name,
        version,
        objectStoreNames: {
          contains(storeName) {
            return record.stores.has(storeName);
          },
        },
        createObjectStore(storeName) {
          if (!record.stores.has(storeName)) record.stores.set(storeName, new Map());
          return record.stores.get(storeName);
        },
        transaction(storeName, mode) {
          if (!record.stores.has(storeName)) {
            throw new Error(`Store ${storeName} missing`);
          }
          const storeData = record.stores.get(storeName);
          let aborted = false;
          const tx = {
            error: null,
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore() {
              return {
                get(key) {
                  const getReq = createRequest();
                  Promise.resolve().then(() => {
                    if (aborted) {
                      getReq.error = new Error('aborted');
                      fire(getReq, 'onerror');
                      return;
                    }
                    getReq.result = storeData.has(key) ? storeData.get(key) : undefined;
                    fire(getReq, 'onsuccess');
                  });
                  return getReq;
                },
                put(value, key) {
                  const putReq = createRequest();
                  Promise.resolve().then(() => {
                    if (mode !== 'readwrite') {
                      putReq.error = new Error('readonly');
                      fire(putReq, 'onerror');
                      return;
                    }
                    storeData.set(key, value);
                    putReq.result = key;
                    fire(putReq, 'onsuccess');
                    Promise.resolve().then(() => {
                      if (typeof tx.oncomplete === 'function') tx.oncomplete();
                    });
                  });
                  return putReq;
                },
                delete(key) {
                  const delReq = createRequest();
                  Promise.resolve().then(() => {
                    storeData.delete(key);
                    fire(delReq, 'onsuccess');
                    Promise.resolve().then(() => {
                      if (typeof tx.oncomplete === 'function') tx.oncomplete();
                    });
                  });
                  return delReq;
                },
              };
            },
            abort() {
              aborted = true;
              if (typeof tx.onabort === 'function') tx.onabort();
            },
          };
          return tx;
        },
        close() {
          /* no-op for mock */
        },
      };

      Promise.resolve().then(() => {
        if (needsUpgrade) {
          record.version = version;
          request.result = db;
          fire(request, 'onupgradeneeded');
        }
        request.result = db;
        fire(request, 'onsuccess');
      });

      return request;
    },
    deleteDatabase(name) {
      databases.delete(name);
      const request = createRequest();
      Promise.resolve().then(() => fire(request, 'onsuccess'));
      return request;
    },
    __openedNames: openedNames,
    __openCounts: openCounts,
    __databases: databases,
  };

  return indexedDB;
}

function createFailingOpenIndexedDb(message = 'open failed') {
  return {
    open() {
      const request = {
        result: null,
        error: new Error(message),
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      Promise.resolve().then(() => {
        if (typeof request.onerror === 'function') request.onerror({ target: request });
      });
      return request;
    },
  };
}

const STORY_DB = 'tangthu_directory_connection';
const STORY_KEY = 'last_root_directory';

afterEach(() => {
  __setGameDirectoryIndexedDbForTests(null);
});

describe('gameDirectoryHandleStore', () => {
  let idb;

  beforeEach(() => {
    idb = createMemoryIndexedDb();
    __setGameDirectoryIndexedDbForTests(idb);
  });

  it('saves and loads a Game directory handle', async () => {
    const handle = { kind: 'directory', name: 'GameRootMock' };
    const saveResult = await saveGameDirectoryHandle(handle);
    expect(saveResult).toEqual({ ok: true });

    const loadResult = await loadGameDirectoryHandle();
    expect(loadResult.ok).toBe(true);
    expect(loadResult.handle).toEqual(handle);
    expect(idb.__openedNames.every((name) => name === GAME_DIRECTORY_DB_NAME)).toBe(true);
  });

  it('clears the Game handle without touching Story DB/keys', async () => {
    // Giả lập dữ liệu Truyện nằm DB khác trong cùng mock factory.
    const storyDbReq = idb.open(STORY_DB, 1);
    await new Promise((resolve) => {
      storyDbReq.onupgradeneeded = () => {
        storyDbReq.result.createObjectStore('handles');
      };
      storyDbReq.onsuccess = resolve;
    });
    const storyDb = storyDbReq.result;
    await new Promise((resolve, reject) => {
      const tx = storyDb.transaction('handles', 'readwrite');
      tx.objectStore('handles').put({ kind: 'directory', name: 'StoryRoot' }, STORY_KEY);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    storyDb.close();

    const gameHandle = { kind: 'directory', name: 'GameRoot' };
    await saveGameDirectoryHandle(gameHandle);
    const clearResult = await clearGameDirectoryHandle();
    expect(clearResult.ok).toBe(true);

    const loadedGame = await loadGameDirectoryHandle();
    expect(loadedGame.ok).toBe(true);
    expect(loadedGame.handle).toBeNull();

    const storyRecheckReq = idb.open(STORY_DB, 1);
    const storyStillThere = await new Promise((resolve, reject) => {
      storyRecheckReq.onsuccess = () => {
        const db = storyRecheckReq.result;
        const tx = db.transaction('handles', 'readonly');
        const getReq = tx.objectStore('handles').get(STORY_KEY);
        getReq.onsuccess = () => {
          const value = getReq.result;
          db.close();
          resolve(value);
        };
        getReq.onerror = () => reject(getReq.error);
      };
      storyRecheckReq.onerror = () => reject(storyRecheckReq.error);
    });
    expect(storyStillThere).toEqual({ kind: 'directory', name: 'StoryRoot' });
  });

  it('returns an explicit IndexedDB error instead of pretending success', async () => {
    __setGameDirectoryIndexedDbForTests(createFailingOpenIndexedDb('boom-open'));
    const saveResult = await saveGameDirectoryHandle({ kind: 'directory', name: 'X' });
    expect(saveResult.ok).toBe(false);
    expect(saveResult.reason).toBe('indexeddb_error');
    expect(saveResult.error).toBeInstanceOf(Error);
    expect(String(saveResult.error.message)).toMatch(/boom-open|Failed to open/i);

    const loadResult = await loadGameDirectoryHandle();
    expect(loadResult.ok).toBe(false);
    expect(loadResult.handle).toBeNull();
    expect(loadResult.reason).toBe('indexeddb_error');
  });

  it('rejects non-handle values without writing', async () => {
    expect((await saveGameDirectoryHandle(null)).ok).toBe(false);
    expect((await saveGameDirectoryHandle('LOCAL_STORAGE')).reason).toBe('invalid_handle');
    expect((await saveGameDirectoryHandle('C:\\Users\\demo\\OneDrive')).reason).toBe('invalid_handle');

    const loaded = await loadGameDirectoryHandle();
    expect(loaded.ok).toBe(true);
    expect(loaded.handle).toBeNull();
  });

  it('does not reference Story directory store names in source', () => {
    const source = readFileSync(path.resolve('src/lib/gameDirectoryHandleStore.js'), 'utf8');
    expect(source).not.toMatch(/['"]tangthu_directory_connection['"]/);
    expect(source).not.toMatch(/['"]last_root_directory['"]/);
    expect(source).not.toMatch(/from ['"].*directoryHandleStore/);
    expect(source).toContain(GAME_DIRECTORY_DB_NAME);
    expect(source).toContain(GAME_DIRECTORY_LAST_HANDLE_KEY);
    expect(source).toContain(GAME_DIRECTORY_STORE_NAME);
    expect(source).not.toMatch(/['"]index\.json['"]/);
    expect(source).not.toMatch(/['"]game-catalog\.json['"]/);
  });
});
