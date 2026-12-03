/**
 * Hàng đợi một lượt cho ghi Game: lưu, backup, restore, dọn ảnh.
 * Không re-entrant — hàm gọi lẫn nhau phải dùng bản không khóa.
 * Ai gọi: gameLibraryOps, gameCardOps, gameBackup, gameOrphanImages.
 */

import { readGameCatalog } from './gameCatalogStorage.js';

let tail = Promise.resolve();

export function withGameWriteLock(task) {
  const run = tail.then(task, task);
  tail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * Catalog trên đĩa là bản để ghi. Handle chưa kết nối thì giữ catalog người gọi
 * để lỗi no_directory/no_catalog không đổi.
 */
export async function catalogForWrite(dirHandle, fallbackCatalog) {
  if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
    return { ok: true, catalog: fallbackCatalog };
  }
  const live = await readGameCatalog(dirHandle);
  if (live.ok) return { ok: true, catalog: live.catalog };
  if (live.reason === 'catalog_missing') return { ok: true, catalog: null };
  return live;
}

export function withFreshCatalog(fn) {
  return (dirHandle, catalog, ...rest) =>
    withGameWriteLock(async () => {
      const fresh = await catalogForWrite(dirHandle, catalog);
      if (!fresh.ok) return fresh;
      return fn(dirHandle, fresh.catalog, ...rest);
    });
}
