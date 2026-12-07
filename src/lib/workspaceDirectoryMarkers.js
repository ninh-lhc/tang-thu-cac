/**
 * Nhận diện thư mục lưu trữ theo các file danh mục của từng khu vực.
 * Dùng chung giữa kết nối Truyện và Game, chỉ đọc File System Access API.
 * Hỗ trợ db.json cũ của Truyện để bảo vệ thư mục chưa được chuyển đổi.
 */
export const GAME_CATALOG_FILE_NAME = 'game-catalog.json';
export const GAME_CATALOG_BACKUP_FILE_NAME = 'game-catalog.backup.json';
export const STORY_INDEX_FILE_NAME = 'index.json';
export const STORY_INDEX_BACKUP_FILE_NAME = 'index.backup.json';

async function findFile(dirHandle, fileName) {
  try {
    return await dirHandle.getFileHandle(fileName);
  } catch (error) {
    if (error?.name !== 'NotFoundError') throw error;
    return null;
  }
}

export async function findGameCatalogFiles(dirHandle) {
  const [catalog, backup] = await Promise.all([
    findFile(dirHandle, GAME_CATALOG_FILE_NAME),
    findFile(dirHandle, GAME_CATALOG_BACKUP_FILE_NAME),
  ]);
  return { hasCatalog: Boolean(catalog), hasCatalogBackup: Boolean(backup) };
}

export async function hasStoryDirectoryMarkers(dirHandle) {
  const [index, backup] = await Promise.all([
    findFile(dirHandle, STORY_INDEX_FILE_NAME),
    findFile(dirHandle, STORY_INDEX_BACKUP_FILE_NAME),
  ]);
  if (index || backup) return true;

  const legacy = await findFile(dirHandle, 'db.json');
  if (!legacy) return false;
  const text = await (await legacy.getFile()).text();
  try {
    return Array.isArray(JSON.parse(text.replace(/^\uFEFF/, ''))?.novels);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return false;
  }
}
