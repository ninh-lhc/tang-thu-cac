/**
 * Đối chiếu danh mục với các manifest truyện còn trên đĩa.
 * Dùng khi khôi phục thư mục lúc mở app hoặc khi người dùng chọn lại thư mục.
 * Chỉ đọc file mô tả truyện, không đọc shard nội dung.
 */
import { NOVEL_STORAGE_SHARDED, novelManifestBaseNameCandidates } from './novelDiskLayout.js';
import { findGameCatalogFiles } from './workspaceDirectoryMarkers.js';

export async function readNovelCatalog(root) {
  const { hasCatalog, hasCatalogBackup } = await findGameCatalogFiles(root);
  if (hasCatalog || hasCatalogBackup) {
    const error = new Error('Thư mục này có danh mục Game. Hãy chọn thư mục riêng cho Truyện.');
    error.code = 'game_root_rejected';
    throw error;
  }

  let snapshot;
  let backup;
  let readError;
  for (const name of ['index.json', 'index.backup.json']) {
    let text;
    try {
      const handle = await root.getFileHandle(name);
      text = await (await handle.getFile()).text();
    } catch (error) {
      if (error?.name === 'NotFoundError') continue;
      // Tránh đồng bộ bản cũ đè lên index đang tạm thời không đọc được.
      if (name === 'index.json' || !snapshot) throw error;
      readError ??= error;
      continue;
    }
    try {
      const candidate = JSON.parse(text.replace(/^\uFEFF/, ''));
      if (!Array.isArray(candidate?.metadata)) throw new Error('Invalid story catalog');
      if (name === 'index.json') snapshot = candidate;
      else backup = candidate;
    } catch (error) {
      readError ??= error;
    }
  }

  const base = snapshot || backup;
  const indexed = new Map(base?.metadata.map((meta) => [meta?.id, meta]));
  const { byId, folderNames, legacyIds, scanError } = await scanNovelCatalog(root, indexed);
  // Chỉ dựng danh mục từ đĩa khi quét đủ, vì app sẽ đồng bộ kết quả khi kết nối.
  if (scanError && !indexed.size) throw scanError;
  if (!base && !byId.size) return { snapshot: null, readError };

  const metadata = [];
  const removedIds = new Set();
  for (const meta of base?.metadata ?? []) {
    const disk = byId.get(meta?.id);
    // Thư mục còn tồn tại có thể đang chờ đồng bộ manifest hoặc còn shard để cứu.
    const hasFolder = novelManifestBaseNameCandidates(meta).some((name) => folderNames.has(name));
    if (snapshot && !scanError && !disk && !hasFolder && !legacyIds.has(meta?.id)) {
      removedIds.add(meta?.id);
      continue;
    }
    metadata.push(disk?.folderName && disk.folderName !== meta?.folderName
      ? { ...meta, folderName: disk.folderName } : meta);
  }
  const backupById = new Map(backup?.metadata.filter((meta) => meta?.id).map((meta) => [meta.id, meta]));
  for (const meta of byId.values()) {
    if (indexed.has(meta.id)) continue;
    metadata.push({ ...meta, ...backupById.get(meta.id), folderName: meta.folderName });
  }
  const result = { ...base, metadata };
  if (removedIds.size && base.novelStats) {
    result.novelStats = Object.fromEntries(Object.entries(base.novelStats).filter(([id]) => !removedIds.has(id)));
  }
  return { snapshot: result, readError: readError || scanError };
}

async function readMetadata(file, folderName, indexed) {
  const novel = JSON.parse((await (await file.getFile()).text()).replace(/^\uFEFF/, ''));
  if (typeof novel?.id !== 'string' || !novel.id.trim()) return null;
  if (typeof novel.title !== 'string' || !novel.title.trim()) return null;
  if (!indexed.has(novel.id) && novel.storageLayout !== NOVEL_STORAGE_SHARDED &&
      !Array.isArray(novel.tabsConfig) && !novel.data) return null;
  const {
    id, title, author, genres, genre, theme, tags, chaptersRead, chaptersTotal,
    status, rating, review, ratingOpinion, cover,
  } = novel;
  return Object.fromEntries(Object.entries({
    id, title, author, genres, genre, theme, tags, chaptersRead, chaptersTotal,
    status, rating, review, ratingOpinion, cover, folderName,
  }).filter(([, value]) => value !== undefined));
}

async function scanNovelCatalog(root, indexed) {
  const byId = new Map();
  const folderNames = new Set();
  const legacyIds = new Set();
  let scanError;
  try {
    for await (const [folderName, folder] of root.entries()) {
      if (folder.kind !== 'directory') continue;
      folderNames.add(folderName);
      if (folderName === 'images') continue;
      try {
        const files = [];
        for await (const [name, handle] of folder.entries()) {
          if (handle.kind === 'file' && /\.json$/i.test(name) &&
              !/\.backup(?:-[^.]+)?\.json$/i.test(name)) {
            files.push([name, handle]);
          }
        }
        // Ưu tiên manifest trùng tên thư mục trước các bản đồng bộ trùng tên của OneDrive.
        files.sort(([a], [b]) =>
          Number(b === `${folderName}.json`) - Number(a === `${folderName}.json`));
        const legacy = folderName === 'novels';
        let foundPrimary = false;
        for (const [name, file] of files) {
          if (legacy) legacyIds.add(name.slice(0, -5));
          let meta;
          try {
            meta = await readMetadata(file, legacy ? undefined : folderName, indexed);
          } catch (error) {
            scanError ??= error;
            continue;
          }
          if (!meta || (legacy && name !== `${meta.id}.json`)) continue;
          if (!legacy && foundPrimary && !indexed.has(meta.id)) continue;
          if (!byId.has(meta.id) || indexed.get(meta.id)?.folderName === folderName) byId.set(meta.id, meta);
          foundPrimary = true;
        }
      } catch (error) {
        scanError ??= error;
      }
    }
  } catch (error) {
    scanError ??= error;
  }
  return { byId, folderNames, legacyIds, scanError };
}
