/**
 * Xem và xóa ảnh mồ côi trong images/ của package Game đã đọc được.
 * Không tự xóa khi chỉ lập danh sách. Không đụng file ngoài images/.
 * Cùng khóa ghi với lưu/backup để không xóa ảnh vừa được tham chiếu.
 * Ai gọi: useGameBackup.js. Test: gameOrphanImages.test.js.
 */

import { readGameCatalog } from './gameCatalogStorage.js';
import {
  listGameImageFiles,
  parseGameImageRef,
  removeGameImageFile,
} from './gameImageStorage.js';
import { readGamePackage } from './gamePackageStorage.js';
import { withGameWriteLock } from './gameWriteLock.js';

function fail(reason, message) {
  return { ok: false, reason, error: new Error(message) };
}

function referencedNames(pkg) {
  const names = new Set();
  for (const group of pkg?.groups || []) {
    for (const card of group?.cards || []) {
      const avatar = parseGameImageRef(card?.avatar);
      if (avatar) names.add(avatar);
      for (const image of card?.images || []) {
        const name = parseGameImageRef(image);
        if (name) names.add(name);
      }
    }
  }
  return names;
}

async function planGameOrphanImagesUnlocked(dirHandle) {
  const catalog = await readGameCatalog(dirHandle);
  if (!catalog.ok) {
    return fail('cleanup_aborted', catalog.error?.message || 'Không đọc được catalog. Hủy dọn ảnh.');
  }
  const orphans = [];
  const skipped = [];
  for (const game of catalog.catalog.games || []) {
    const pkg = await readGamePackage(dirHandle, game.folderName);
    if (!pkg.ok || String(pkg.pkg.id) !== String(game.id)) {
      return fail(
        'cleanup_aborted',
        `Package «${game.folderName || game.id}» không đọc được. Hủy dọn ảnh, không xóa gì.`
      );
    }
    const referenced = referencedNames(pkg.pkg);
    const listed = await listGameImageFiles(dirHandle, game.folderName);
    if (!listed.ok) {
      return fail('cleanup_aborted', listed.error?.message || 'Không đọc được thư mục ảnh. Hủy dọn ảnh.');
    }
    for (const file of listed.files) {
      if (!parseGameImageRef(`game_image:${file.fileName}`)) {
        skipped.push({ folderName: game.folderName, fileName: file.fileName, byteLength: file.byteLength });
        continue;
      }
      if (!referenced.has(file.fileName)) {
        orphans.push({ folderName: game.folderName, fileName: file.fileName, byteLength: file.byteLength });
      }
    }
  }
  const totalBytes = orphans.reduce((sum, item) => sum + item.byteLength, 0);
  return { ok: true, dryRun: true, orphans, skipped, totalBytes };
}

async function deleteGameOrphanImagesUnlocked(dirHandle, { confirm = false } = {}) {
  const plan = await planGameOrphanImagesUnlocked(dirHandle);
  if (!plan.ok) return plan;
  if (!confirm) {
    return { ...plan, deleted: [], remaining: plan.orphans };
  }
  const deleted = [];
  const remaining = [];
  let failed = false;
  for (const orphan of plan.orphans) {
    if (failed) {
      remaining.push(orphan);
      continue;
    }
    const removed = await removeGameImageFile(dirHandle, orphan.folderName, orphan.fileName);
    if (!removed.ok) {
      failed = true;
      remaining.push(orphan);
    } else {
      deleted.push(orphan);
    }
  }
  if (failed) {
    return {
      ok: false,
      reason: 'partial_delete',
      error: new Error(`Đã xóa ${deleted.length} ảnh. Còn ${remaining.length} ảnh chưa xóa.`),
      deleted,
      remaining,
    };
  }
  return { ok: true, deleted, remaining: [] };
}

export function planGameOrphanImages(dirHandle) {
  return withGameWriteLock(() => planGameOrphanImagesUnlocked(dirHandle));
}

export function deleteGameOrphanImages(dirHandle, options) {
  return withGameWriteLock(() => deleteGameOrphanImagesUnlocked(dirHandle, options));
}
