/**
 * Đọc/ghi game-catalog.json trên thư mục gốc Game (File System Access).
 * Không tạo index.json, không import persistence/handle store Truyện.
 * Ai gọi: useGameDirectory.js. Test: gameCatalogStorage.test.js.
 */

import {
  GAME_CATALOG_SCHEMA_KIND,
  GAME_DATA_VERSION,
  detectRejectedStoryPayload,
  normalizeGameCatalog,
} from './gameSchema.js';

export const GAME_CATALOG_FILE_NAME = 'game-catalog.json';
export const GAME_CATALOG_BACKUP_FILE_NAME = 'game-catalog.backup.json';
export const STORY_INDEX_FILE_NAME = 'index.json';
export const STORY_INDEX_BACKUP_FILE_NAME = 'index.backup.json';

function isNotFoundError(error) {
  const name = String(error?.name || '');
  const message = String(error?.message || '').toLowerCase();
  return name === 'NotFoundError' || message.includes('missing file') || message.includes('not found');
}

async function fileExists(dirHandle, fileName) {
  try {
    await dirHandle.getFileHandle(fileName);
    return true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw error;
  }
}

/**
 * Kiểm tra root có dấu hiệu dữ liệu Truyện hoặc catalog Game.
 * @returns {Promise<{ ok: true, looksLikeStoryRoot: boolean, hasCatalog: boolean, hasCatalogBackup: boolean } | { ok: false, reason: string, error: Error }>}
 */
export async function inspectGameRoot(dirHandle) {
  if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
    return {
      ok: false,
      reason: 'invalid_directory_handle',
      error: new Error('Thư mục Game không hợp lệ.'),
    };
  }
  try {
    const [hasStoryIndex, hasStoryBackup, hasCatalog, hasCatalogBackup] = await Promise.all([
      fileExists(dirHandle, STORY_INDEX_FILE_NAME),
      fileExists(dirHandle, STORY_INDEX_BACKUP_FILE_NAME),
      fileExists(dirHandle, GAME_CATALOG_FILE_NAME),
      fileExists(dirHandle, GAME_CATALOG_BACKUP_FILE_NAME),
    ]);
    return {
      ok: true,
      looksLikeStoryRoot: hasStoryIndex || hasStoryBackup,
      hasCatalog,
      hasCatalogBackup,
    };
  } catch (error) {
    return {
      ok: false,
      reason: 'inspect_failed',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

/** Catalog rỗng hợp lệ theo schema G1. */
export function buildEmptyGameCatalog(overrides = {}) {
  const normalized = normalizeGameCatalog({
    schemaKind: GAME_CATALOG_SCHEMA_KIND,
    dataVersion: GAME_DATA_VERSION,
    updatedAt: new Date().toISOString(),
    games: [],
    ...overrides,
  });
  if (!normalized.ok || !normalized.value) {
    throw new Error('Không tạo được catalog Game rỗng hợp lệ.');
  }
  return normalized.value;
}

async function readJsonFile(dirHandle, fileName) {
  const fileHandle = await dirHandle.getFileHandle(fileName);
  const file = await fileHandle.getFile();
  const text = await file.text();
  return { text, fileHandle };
}

/**
 * Đọc và normalize catalog Game. Không ghi đè khi hỏng/sai schema/payload Truyện.
 * @returns {Promise<{ ok: true, catalog: object, warnings: array, source: string } | { ok: false, reason: string, errors?: array, error?: Error }>}
 */
export async function readGameCatalog(dirHandle) {
  if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
    return {
      ok: false,
      reason: 'invalid_directory_handle',
      error: new Error('Thư mục Game không hợp lệ.'),
    };
  }

  let text;
  try {
    ({ text } = await readJsonFile(dirHandle, GAME_CATALOG_FILE_NAME));
  } catch (error) {
    if (isNotFoundError(error)) {
      return { ok: false, reason: 'catalog_missing' };
    }
    return {
      ok: false,
      reason: 'read_failed',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      reason: 'invalid_json',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  const storyHit = detectRejectedStoryPayload(parsed);
  if (storyHit.rejected) {
    return {
      ok: false,
      reason: 'story_payload_rejected',
      errors: [{ path: '', code: 'story_payload_rejected', message: storyHit.reason }],
    };
  }

  const normalized = normalizeGameCatalog(parsed);
  if (!normalized.ok || !normalized.value) {
    return {
      ok: false,
      reason: 'invalid_catalog',
      errors: normalized.errors || [],
    };
  }

  return {
    ok: true,
    catalog: normalized.value,
    warnings: normalized.warnings || [],
    source: GAME_CATALOG_FILE_NAME,
  };
}

/**
 * Ghi catalog (thường catalog rỗng lần đầu). Không tạo backup trong G3.
 * @returns {Promise<{ ok: true, catalog: object } | { ok: false, reason: string, error?: Error, errors?: array }>}
 */
export async function writeGameCatalog(dirHandle, catalogInput) {
  if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
    return {
      ok: false,
      reason: 'invalid_directory_handle',
      error: new Error('Thư mục Game không hợp lệ.'),
    };
  }

  const normalized = normalizeGameCatalog(catalogInput);
  if (!normalized.ok || !normalized.value) {
    return {
      ok: false,
      reason: 'invalid_catalog',
      errors: normalized.errors || [],
    };
  }

  try {
    const fileHandle = await dirHandle.getFileHandle(GAME_CATALOG_FILE_NAME, { create: true });
    if (typeof fileHandle.createWritable !== 'function') {
      return {
        ok: false,
        reason: 'write_unsupported',
        error: new Error('Trình duyệt không hỗ trợ ghi file catalog Game.'),
      };
    }
    const writable = await fileHandle.createWritable();
    await writable.write(`${JSON.stringify(normalized.value, null, 2)}\n`);
    await writable.close();
    return { ok: true, catalog: normalized.value };
  } catch (error) {
    return {
      ok: false,
      reason: 'write_failed',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

/**
 * Khởi tạo catalog rỗng nếu root an toàn (không phải Truyện, chưa có catalog).
 */
export async function initializeEmptyGameCatalog(dirHandle) {
  const inspected = await inspectGameRoot(dirHandle);
  if (!inspected.ok) return inspected;
  if (inspected.looksLikeStoryRoot) {
    return {
      ok: false,
      reason: 'story_root_rejected',
      error: new Error(
        'Thư mục có vẻ chứa dữ liệu Truyện (index.json / index.backup.json). Hãy chọn thư mục Game khác.'
      ),
    };
  }
  if (inspected.hasCatalog) {
    return {
      ok: false,
      reason: 'catalog_already_exists',
      error: new Error('Catalog Game đã tồn tại; không ghi đè trong bước khởi tạo.'),
    };
  }
  return writeGameCatalog(dirHandle, buildEmptyGameCatalog());
}
