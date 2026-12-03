/**
 * Đọc/ghi package Game dưới games/<folderName>/game-package.json.
 * Layout G4: không dùng catalog Truyện; không đụng thư mục Truyện.
 * Ai gọi: gameLibraryOps.js. Test: gamePackageStorage.test.js / gameLibraryOps.test.js.
 */

import {
  GAME_DATA_VERSION,
  GAME_PACKAGE_SCHEMA_KIND,
  detectRejectedStoryPayload,
  normalizeGamePackage,
} from './gameSchema.js';

export const GAME_PACKAGES_DIR_NAME = 'games';
export const GAME_PACKAGE_FILE_NAME = 'game-package.json';

function isNotFoundError(error) {
  const name = String(error?.name || '');
  const message = String(error?.message || '').toLowerCase();
  return name === 'NotFoundError' || message.includes('missing') || message.includes('not found');
}

function assertSafeFolderSegment(folderName) {
  const name = String(folderName || '').trim();
  if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\') || name.includes('..')) {
    throw new Error('folderName package không hợp lệ.');
  }
  if (/[\\/:*?"<>|]/.test(name) || [...name].some((ch) => ch.charCodeAt(0) < 32)) {
    throw new Error('folderName chứa ký tự không an toàn.');
  }
  return name;
}

async function getGamesRoot(dirHandle, { create = false } = {}) {
  return dirHandle.getDirectoryHandle(GAME_PACKAGES_DIR_NAME, { create });
}

async function getGameFolder(dirHandle, folderName, { create = false } = {}) {
  const safe = assertSafeFolderSegment(folderName);
  const gamesRoot = await getGamesRoot(dirHandle, { create });
  return gamesRoot.getDirectoryHandle(safe, { create });
}

export function buildEmptyGamePackage({ id, title, blurb = '', folderName }) {
  const normalized = normalizeGamePackage({
    schemaKind: GAME_PACKAGE_SCHEMA_KIND,
    dataVersion: GAME_DATA_VERSION,
    id,
    title: title || '',
    blurb: blurb || '',
    cover: '',
    folderName,
    storageLayout: 'game-package-v1',
    wikiExactMatchOnly: false,
    updatedAt: new Date().toISOString(),
    groups: [],
  });
  if (!normalized.ok || !normalized.value) {
    throw new Error('Không tạo được package Game rỗng hợp lệ.');
  }
  return normalized.value;
}

/**
 * @returns {Promise<{ ok: true, pkg: object } | { ok: false, reason: string, errors?: array, error?: Error }>}
 */
export async function readGamePackage(dirHandle, folderName) {
  try {
    const folder = await getGameFolder(dirHandle, folderName, { create: false });
    const fileHandle = await folder.getFileHandle(GAME_PACKAGE_FILE_NAME);
    const file = await fileHandle.getFile();
    const text = await file.text();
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
        errors: [{ code: 'story_payload_rejected', message: storyHit.reason }],
      };
    }
    const normalized = normalizeGamePackage(parsed);
    if (!normalized.ok || !normalized.value) {
      return { ok: false, reason: 'invalid_package', errors: normalized.errors || [] };
    }
    return { ok: true, pkg: normalized.value };
  } catch (error) {
    if (isNotFoundError(error)) {
      return { ok: false, reason: 'package_missing' };
    }
    return {
      ok: false,
      reason: 'read_failed',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

/**
 * @returns {Promise<{ ok: true, pkg: object } | { ok: false, reason: string, error?: Error, errors?: array }>}
 */
export async function writeGamePackage(dirHandle, folderName, packageInput) {
  const normalized = normalizeGamePackage(packageInput);
  if (!normalized.ok || !normalized.value) {
    return { ok: false, reason: 'invalid_package', errors: normalized.errors || [] };
  }
  try {
    const folder = await getGameFolder(dirHandle, folderName, { create: true });
    const fileHandle = await folder.getFileHandle(GAME_PACKAGE_FILE_NAME, { create: true });
    if (typeof fileHandle.createWritable !== 'function') {
      return {
        ok: false,
        reason: 'write_unsupported',
        error: new Error('Trình duyệt không hỗ trợ ghi package Game.'),
      };
    }
    const writable = await fileHandle.createWritable();
    await writable.write(`${JSON.stringify(normalized.value, null, 2)}\n`);
    await writable.close();
    return { ok: true, pkg: normalized.value };
  } catch (error) {
    return {
      ok: false,
      reason: 'write_failed',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

/** Đếm thẻ trong package (mọi nhóm). */
export function countCardsInGamePackage(pkg) {
  const groups = Array.isArray(pkg?.groups) ? pkg.groups : [];
  let total = 0;
  for (const group of groups) {
    if (Array.isArray(group?.cards)) total += group.cards.length;
  }
  return total;
}

/**
 * Xóa thư mục package đã xác minh (chỉ dưới games/, có game-package khớp id).
 * @returns {Promise<{ ok: true } | { ok: false, reason: string, error?: Error }>}
 */
export async function removeVerifiedEmptyGamePackage(dirHandle, { folderName, gameId }) {
  const read = await readGamePackage(dirHandle, folderName);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.reason || 'package_unverified',
      error: read.error || new Error('Không xác minh được package trước khi xóa.'),
    };
  }
  if (String(read.pkg.id) !== String(gameId)) {
    return {
      ok: false,
      reason: 'package_id_mismatch',
      error: new Error('Package trên đĩa không khớp id game trong catalog.'),
    };
  }
  if (countCardsInGamePackage(read.pkg) > 0) {
    return {
      ok: false,
      reason: 'package_not_empty',
      error: new Error('Package còn thẻ/dữ liệu; từ chối xóa đệ quy.'),
    };
  }
  try {
    const safe = assertSafeFolderSegment(folderName);
    const gamesRoot = await getGamesRoot(dirHandle, { create: false });
    await gamesRoot.removeEntry(safe, { recursive: true });
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: 'remove_failed',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}
