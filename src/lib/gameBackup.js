/**
 * Backup/export/import Game: envelope ttc-game-backup.
 * Ảnh tham chiếu được nhúng base64 (JSON thuần, lớn hơn ~33%, giữ trong bộ nhớ).
 * Bản đã validate (bytes, không còn base64) validate lại được, không giải mã lần hai.
 * Restore ghi staging, sao byte vào nhật ký, rồi mới promote. Lỗi thì khôi phục từ nhật ký.
 * Không đụng persistence Truyện. Ai gọi: useGameBackup.js.
 */

import { GAME_CATALOG_FILE_NAME, readGameCatalog, writeGameCatalog } from './gameCatalogStorage.js';
import {
  GAME_IMAGE_REF_PREFIX,
  GAME_IMAGES_DIR_NAME,
  inspectGameImageBytes,
  parseGameImageRef,
  readGameImage,
  writeGameImageBytes,
} from './gameImageStorage.js';
import {
  GAME_PACKAGE_FILE_NAME,
  GAME_PACKAGES_DIR_NAME,
  readGamePackage,
  writeGamePackage,
} from './gamePackageStorage.js';
import {
  detectRejectedStoryPayload,
  normalizeGameCatalog,
  normalizeGamePackage,
} from './gameSchema.js';
import {
  beginRestorePromotion,
  commitRestoreJournal,
  discardIdleRestoreJournal,
  prepareRestoreJournal,
  readPathBytes,
  rollbackRestoreJournal,
} from './gameRestoreJournal.js';
import { withGameWriteLock } from './gameWriteLock.js';

export const GAME_BACKUP_SCHEMA_KIND = 'ttc-game-backup';
export const GAME_BACKUP_DATA_VERSION = 1;
export const GAME_BACKUP_FILE_NAME = 'ttc-game-backup.json';
export const GAME_RESTORE_STAGING_DIR = '_ttc_game_restore_staging';

function fail(reason, message, extra = {}) {
  return { ok: false, reason, error: new Error(message), ...extra };
}

function bytesToBase64(bytes) {
  let binary = '';
  const size = 0x8000;
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(String(value || ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function assertSafeSegment(name) {
  const segment = String(name || '').trim();
  if (!segment || segment === '.' || segment === '..' || /[\\/]/.test(segment) || segment.includes('..')) {
    return null;
  }
  if (/[\\/:*?"<>|]/.test(segment) || [...segment].some((ch) => ch.charCodeAt(0) < 32)) return null;
  return segment;
}

function collectGameImageRefs(pkg) {
  const refs = [];
  for (const group of pkg?.groups || []) {
    for (const card of group?.cards || []) {
      if (card?.avatar) refs.push(String(card.avatar));
      for (const image of card?.images || []) refs.push(String(image));
    }
  }
  return refs;
}

async function exportGameBackupUnlocked(dirHandle) {
  const catalogResult = await readGameCatalog(dirHandle);
  if (!catalogResult.ok) {
    return fail(catalogResult.reason || 'catalog_read_failed', catalogResult.error?.message || 'Không đọc được catalog Game.');
  }
  const packages = [];
  const images = [];
  const seenImages = new Set();

  for (const game of catalogResult.catalog.games || []) {
    const folderName = assertSafeSegment(game.folderName);
    if (!folderName) return fail('unsafe_path', `folderName «${game.folderName || ''}» không an toàn.`);
    const pkgResult = await readGamePackage(dirHandle, folderName);
    if (!pkgResult.ok) {
      return fail(
        'package_read_failed',
        `Không đọc được package «${folderName}». Không xuất backup thiếu dữ liệu.`
      );
    }
    if (String(pkgResult.pkg.id) !== String(game.id) || String(pkgResult.pkg.folderName) !== folderName) {
      return fail('package_id_mismatch', `Package «${folderName}» không khớp catalog.`);
    }
    packages.push(pkgResult.pkg);
    for (const ref of collectGameImageRefs(pkgResult.pkg)) {
      const fileName = parseGameImageRef(ref);
      if (!fileName) continue;
      const key = `${folderName}/${fileName}`;
      if (seenImages.has(key)) continue;
      const image = await readGameImage(dirHandle, folderName, ref);
      if (!image.ok) {
        return fail(
          'image_read_failed',
          `Không đọc được ảnh «${ref}» của «${folderName}». Không xuất backup thiếu ảnh.`
        );
      }
      seenImages.add(key);
      images.push({
        folderName,
        fileName,
        mime: image.mime,
        base64: bytesToBase64(image.bytes),
      });
    }
  }

  return {
    ok: true,
    fileName: GAME_BACKUP_FILE_NAME,
    backup: {
      schemaKind: GAME_BACKUP_SCHEMA_KIND,
      dataVersion: GAME_BACKUP_DATA_VERSION,
      exportedAt: new Date().toISOString(),
      catalog: catalogResult.catalog,
      packages,
      images,
    },
  };
}

export function validateGameBackup(raw) {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (error) {
      return fail('invalid_json', error instanceof Error ? error.message : 'JSON backup không hợp lệ.');
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fail('invalid_backup', 'Backup Game phải là object.');
  }
  const story = detectRejectedStoryPayload(raw);
  if (story.rejected) return fail('story_payload_rejected', story.reason);
  if (raw.schemaKind !== GAME_BACKUP_SCHEMA_KIND) {
    return fail('invalid_schema_kind', `schemaKind phải là «${GAME_BACKUP_SCHEMA_KIND}».`);
  }
  if (raw.dataVersion !== GAME_BACKUP_DATA_VERSION) {
    return fail('unsupported_data_version', `dataVersion ${raw.dataVersion} chưa được hỗ trợ.`);
  }
  const catalog = normalizeGameCatalog(raw.catalog);
  if (!catalog.ok || !catalog.value) return fail('invalid_catalog', 'Catalog trong backup không hợp lệ.', { errors: catalog.errors });

  if (!Array.isArray(raw.packages) || !Array.isArray(raw.images)) {
    return fail('invalid_backup', 'Backup thiếu packages hoặc images.');
  }
  const games = catalog.value.games || [];
  if (raw.packages.length !== games.length) {
    return fail('package_catalog_mismatch', 'Số package không khớp catalog.');
  }
  const packages = [];
  const byId = new Map();
  for (const pkgRaw of raw.packages) {
    const normalized = normalizeGamePackage(pkgRaw);
    if (!normalized.ok || !normalized.value) {
      return fail('invalid_package', 'Package trong backup không hợp lệ.', { errors: normalized.errors });
    }
    const folderName = assertSafeSegment(normalized.value.folderName);
    if (!folderName) return fail('unsafe_path', 'folderName package không an toàn.');
    packages.push(normalized.value);
    byId.set(String(normalized.value.id), normalized.value);
  }
  for (const game of games) {
    const pkg = byId.get(String(game.id));
    if (!pkg || pkg.folderName !== game.folderName) {
      return fail('package_id_mismatch', `Package không khớp game «${game.id}».`);
    }
  }

  const imageIndex = new Map();
  for (const image of raw.images) {
    const folderName = assertSafeSegment(image?.folderName);
    const fileName = assertSafeSegment(image?.fileName);
    if (!folderName || !fileName) return fail('unsafe_path', 'Đường dẫn ảnh trong backup không an toàn.');
    let bytes = image?.bytes;
    const alreadyDecoded = bytes instanceof Uint8Array && (image?.base64 == null || image.base64 === '');
    if (!alreadyDecoded) {
      try {
        bytes = base64ToBytes(image?.base64);
      } catch (error) {
        return fail('invalid_image', error instanceof Error ? error.message : 'Ảnh backup không giải mã được.');
      }
    }
    const inspected = inspectGameImageBytes({ fileName, mime: image.mime, bytes });
    if (!inspected.ok) return inspected;
    const key = `${folderName}/${fileName}`;
    if (imageIndex.has(key)) return fail('duplicate_image', `Ảnh «${key}» bị lặp.`);
    imageIndex.set(key, { folderName, fileName, mime: inspected.mime, bytes });
  }

  for (const pkg of packages) {
    for (const ref of collectGameImageRefs(pkg)) {
      if (!String(ref).startsWith(GAME_IMAGE_REF_PREFIX)) continue;
      const fileName = parseGameImageRef(ref);
      if (!fileName) return fail('invalid_image_ref', `Tham chiếu ảnh không an toàn: ${ref}`);
      if (!imageIndex.has(`${pkg.folderName}/${fileName}`)) {
        return fail('missing_image', `Backup thiếu ảnh «${ref}» của «${pkg.folderName}».`);
      }
    }
  }

  return {
    ok: true,
    backup: {
      schemaKind: GAME_BACKUP_SCHEMA_KIND,
      dataVersion: GAME_BACKUP_DATA_VERSION,
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
      catalog: catalog.value,
      packages,
      images: [...imageIndex.values()],
    },
    summary: {
      gameCount: games.length,
      packageCount: packages.length,
      imageCount: imageIndex.size,
      titles: games.map((game) => game.title || game.id),
    },
  };
}

async function writeJson(dirHandle, fileName, value) {
  const handle = await dirHandle.getFileHandle(fileName, { create: true });
  if (typeof handle.createWritable !== 'function') throw new Error('Không ghi được file JSON.');
  const writable = await handle.createWritable();
  await writable.write(`${JSON.stringify(value, null, 2)}\n`);
  await writable.close();
}

async function writeStaging(dirHandle, backup) {
  const staging = await dirHandle.getDirectoryHandle(GAME_RESTORE_STAGING_DIR, { create: true });
  await writeJson(staging, GAME_CATALOG_FILE_NAME, backup.catalog);
  const gamesRoot = await staging.getDirectoryHandle(GAME_PACKAGES_DIR_NAME, { create: true });
  for (const pkg of backup.packages) {
    const folder = await gamesRoot.getDirectoryHandle(pkg.folderName, { create: true });
    await writeJson(folder, GAME_PACKAGE_FILE_NAME, pkg);
  }
  for (const image of backup.images) {
    const folder = await gamesRoot.getDirectoryHandle(image.folderName, { create: true });
    const imagesDir = await folder.getDirectoryHandle('images', { create: true });
    const handle = await imagesDir.getFileHandle(image.fileName, { create: true });
    const writable = await handle.createWritable();
    await writable.write(image.bytes);
    await writable.close();
  }
}

async function destinationOccupied(dirHandle) {
  try {
    await dirHandle.getFileHandle(GAME_CATALOG_FILE_NAME);
    return true;
  } catch {
    // chưa có catalog
  }
  try {
    await dirHandle.getDirectoryHandle(GAME_PACKAGES_DIR_NAME);
    return true;
  } catch {
    return false;
  }
}

function sameBytes(left, right) {
  if (!ArrayBuffer.isView(left) || !ArrayBuffer.isView(right)) return false;
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function promoteDescriptors(backup) {
  const descriptors = [{ type: 'dir', segments: [GAME_PACKAGES_DIR_NAME] }];
  const seenDirs = new Set([GAME_PACKAGES_DIR_NAME]);
  const addDir = (segments) => {
    const key = segments.join('/');
    if (seenDirs.has(key)) return;
    seenDirs.add(key);
    descriptors.push({ type: 'dir', segments });
  };
  for (const pkg of backup.packages) {
    addDir([GAME_PACKAGES_DIR_NAME, pkg.folderName]);
    descriptors.push({
      type: 'file',
      segments: [GAME_PACKAGES_DIR_NAME, pkg.folderName, GAME_PACKAGE_FILE_NAME],
    });
  }
  for (const image of backup.images) {
    addDir([GAME_PACKAGES_DIR_NAME, image.folderName, GAME_IMAGES_DIR_NAME]);
    descriptors.push({
      type: 'file',
      segments: [GAME_PACKAGES_DIR_NAME, image.folderName, GAME_IMAGES_DIR_NAME, image.fileName],
    });
  }
  descriptors.push({ type: 'file', segments: [GAME_CATALOG_FILE_NAME] });
  return descriptors;
}

async function rollbackAfterPromoteFailure(dirHandle, promoteResult) {
  const rolled = await rollbackRestoreJournal(dirHandle);
  if (!rolled.ok) {
    return fail(
      'rollback_failed',
      rolled.error?.message || 'Rollback restore thất bại. Nhật ký được giữ lại.',
      { unrestored: rolled.unrestored || [], journalKept: true, promoteReason: promoteResult?.reason }
    );
  }
  return fail(
    promoteResult?.reason || 'promote_failed',
    `${promoteResult?.error?.message || 'Đưa backup vào thư mục Game thất bại.'} Dữ liệu đang dùng đã được khôi phục từ nhật ký.`,
    { rolledBack: true, journalKept: true }
  );
}

async function verifyPromoted(dirHandle, backup, writtenPackages, writtenCatalog) {
  const encoder = new TextEncoder();
  try {
    for (let index = 0; index < backup.packages.length; index += 1) {
      const pkg = writtenPackages[index];
      const live = await readPathBytes(dirHandle, [
        GAME_PACKAGES_DIR_NAME,
        backup.packages[index].folderName,
        GAME_PACKAGE_FILE_NAME,
      ]);
      const expected = encoder.encode(`${JSON.stringify(pkg, null, 2)}\n`);
      if (!sameBytes(live, expected)) {
        return fail('promote_verify_failed', `Package «${backup.packages[index].folderName}» không khớp bản vừa ghi.`);
      }
    }
    for (const image of backup.images) {
      const live = await readPathBytes(dirHandle, [
        GAME_PACKAGES_DIR_NAME,
        image.folderName,
        GAME_IMAGES_DIR_NAME,
        image.fileName,
      ]);
      if (!sameBytes(live, image.bytes)) {
        return fail('promote_verify_failed', `Ảnh «${image.folderName}/${image.fileName}» không khớp bản vừa ghi.`);
      }
    }
    const catalogLive = await readPathBytes(dirHandle, [GAME_CATALOG_FILE_NAME]);
    const catalogExpected = encoder.encode(`${JSON.stringify(writtenCatalog, null, 2)}\n`);
    if (!sameBytes(catalogLive, catalogExpected)) {
      return fail('promote_verify_failed', 'Catalog Game không khớp bản vừa ghi.');
    }
    return { ok: true };
  } catch (error) {
    return fail('promote_verify_failed', error instanceof Error ? error.message : 'Không đọc lại được dữ liệu vừa ghi.');
  }
}

async function promoteStaging(dirHandle, backup) {
  const writtenPackages = [];
  for (const pkg of backup.packages) {
    const written = await writeGamePackage(dirHandle, pkg.folderName, pkg);
    if (!written.ok) return rollbackAfterPromoteFailure(dirHandle, written);
    writtenPackages.push(written.pkg);
  }
  for (const image of backup.images) {
    const written = await writeGameImageBytes(dirHandle, image.folderName, image);
    if (!written.ok) return rollbackAfterPromoteFailure(dirHandle, written);
    let live;
    try {
      live = await readPathBytes(dirHandle, [
        GAME_PACKAGES_DIR_NAME,
        image.folderName,
        GAME_IMAGES_DIR_NAME,
        image.fileName,
      ]);
    } catch (error) {
      return rollbackAfterPromoteFailure(
        dirHandle,
        fail('promote_verify_failed', error instanceof Error ? error.message : 'Không đọc lại được ảnh vừa ghi.')
      );
    }
    if (!sameBytes(live, image.bytes)) {
      return rollbackAfterPromoteFailure(
        dirHandle,
        fail('promote_verify_failed', `Ảnh «${image.fileName}» đọc lại không khớp.`)
      );
    }
  }
  const catalogWrite = await writeGameCatalog(dirHandle, backup.catalog);
  if (!catalogWrite.ok) return rollbackAfterPromoteFailure(dirHandle, catalogWrite);
  const verified = await verifyPromoted(dirHandle, backup, writtenPackages, catalogWrite.catalog);
  if (!verified.ok) return rollbackAfterPromoteFailure(dirHandle, verified);
  return { ok: true, catalog: catalogWrite.catalog };
}

/**
 * Khôi phục vào thư mục Game. Không xóa cây đích trước khi có bản sao đã xác minh.
 * Thư mục đã có catalog hoặc games/ cần confirmOverwrite; nếu không thì không ghi gì.
 * Staging rồi nhật ký byte. Promote lỗi thì ghi lại bản sao, không chỉ giữ staging.
 */
async function restoreGameBackupUnlocked(dirHandle, rawBackup, { confirmOverwrite = false } = {}) {
  if (!dirHandle || typeof dirHandle.getDirectoryHandle !== 'function') {
    return fail('no_directory', 'Chưa có thư mục Game để khôi phục.');
  }
  const validated = validateGameBackup(rawBackup);
  if (!validated.ok) return validated;

  let occupied = false;
  try {
    occupied = await destinationOccupied(dirHandle);
  } catch (error) {
    return fail('inspect_failed', error instanceof Error ? error.message : 'Không kiểm tra được thư mục đích.');
  }
  if (occupied && !confirmOverwrite) {
    return fail(
      'overwrite_not_confirmed',
      `Thư mục đã có dữ liệu Game (${validated.summary.gameCount} game, ${validated.summary.imageCount} ảnh). Chưa ghi đè vì chưa xác nhận.`,
      { summary: validated.summary }
    );
  }

  const idleJournal = await discardIdleRestoreJournal(dirHandle);
  if (!idleJournal.ok) return idleJournal;

  try {
    await writeStaging(dirHandle, validated.backup);
  } catch (error) {
    return fail(
      'staging_failed',
      `Ghi bản khôi phục tạm thất bại: ${error instanceof Error ? error.message : error}. Dữ liệu Game hiện tại không bị ghi đè.`
    );
  }

  const prepared = await prepareRestoreJournal(dirHandle, promoteDescriptors(validated.backup));
  if (!prepared.ok) return prepared;
  const started = await beginRestorePromotion(dirHandle);
  if (!started.ok) return started;

  const promoted = await promoteStaging(dirHandle, validated.backup);
  if (!promoted.ok) return { ...promoted, summary: validated.summary };

  const committed = await commitRestoreJournal(dirHandle);
  if (!committed.ok) {
    if (committed.dataCommitted) {
      return fail(
        committed.reason || 'journal_cleanup_failed',
        'Dữ liệu Game đã ghi xong nhưng chưa xóa được nhật ký tạm.',
        { dataCommitted: true, catalog: promoted.catalog, summary: validated.summary }
      );
    }
    const rolled = await rollbackRestoreJournal(dirHandle);
    if (!rolled.ok) {
      return fail('rollback_failed', rolled.error?.message || 'Rollback sau khi commit lỗi thất bại.', {
        unrestored: rolled.unrestored || [],
        journalKept: true,
        summary: validated.summary,
      });
    }
    return fail(
      committed.reason || 'journal_write_failed',
      'Không đánh dấu được nhật ký sau khi ghi. Dữ liệu đang dùng đã được khôi phục.',
      { rolledBack: true, journalKept: true, summary: validated.summary }
    );
  }
  return { ok: true, catalog: promoted.catalog, summary: validated.summary };
}

export function exportGameBackup(dirHandle) {
  return withGameWriteLock(() => exportGameBackupUnlocked(dirHandle));
}

export function restoreGameBackup(dirHandle, rawBackup, options) {
  return withGameWriteLock(() => restoreGameBackupUnlocked(dirHandle, rawBackup, options));
}

export function rollbackGameRestoreJournal(dirHandle, { confirm = false } = {}) {
  return withGameWriteLock(async () => {
    if (!confirm) {
      return fail('confirmation_required', 'Chưa xác nhận khôi phục từ nhật ký. Không ghi gì.');
    }
    return rollbackRestoreJournal(dirHandle);
  });
}
