// Chuyển truyện chỉ có trong IndexedDB sang thư mục đang kết nối.
// Gọi từ useAppDirectoryBackup sau khi đọc được index của thư mục.
// Truyện đã có trong thư mục được giữ nguyên. Ảnh idb/ được ghi vào images/ của thư mục gốc.

const IDB_REF = /local_image:idb\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

function extensionFor(blob) {
  const type = String(blob?.type || '').toLowerCase();
  if (type === 'image/png') return 'png';
  if (type === 'image/gif') return 'gif';
  if (type === 'image/webp') return 'webp';
  if (type === 'image/jpeg' || type === 'image/jpg') return 'jpg';
  return 'img';
}

async function writeBlob(rootDir, fileName, blob) {
  const imagesDir = await rootDir.getDirectoryHandle('images', { create: true });
  const handle = await imagesDir.getFileHandle(fileName, { create: true });
  const writer = await handle.createWritable();
  try {
    await writer.write(blob);
    await writer.close();
  } catch (error) {
    await writer.abort?.().catch(() => {});
    throw error;
  }
}

export async function rewriteBrowserImageRefs(payload, rootDir, readImage) {
  const json = JSON.stringify(payload ?? null);
  const ids = [...new Set([...json.matchAll(IDB_REF)].map((match) => match[1]))];
  if (!ids.length) return payload;
  const names = new Map();
  for (const id of ids) {
    const blob = await readImage(id);
    const fileName = `${id}.${extensionFor(blob)}`;
    await writeBlob(rootDir, fileName, blob);
    names.set(id, `local_image:${fileName}`);
  }
  return JSON.parse(json.replace(IDB_REF, (_, id) => names.get(id)));
}

export async function moveBrowserOnlyNovelsIntoFolder(rootDir, folderMetadata, deps) {
  const indexRead = await deps.readRecord('tangthu_index');
  const browserIndex = indexRead?.value;
  const metadata = Array.isArray(browserIndex?.metadata) ? browserIndex.metadata : [];
  const have = new Set((folderMetadata || []).map((row) => String(row?.id || '')));
  const missing = metadata.filter((row) => row?.id && !have.has(String(row.id)));
  if (!missing.length) return { metadata: folderMetadata || [], imported: 0, failed: 0 };

  const imported = [];
  const failed = [];
  for (const meta of missing) {
    try {
      const novelRead = await deps.readRecord(`tangthu_novel_${meta.id}`);
      if (!novelRead?.value || String(novelRead.value.id) !== String(meta.id)) {
        failed.push(meta.id);
        continue;
      }
      const novel = await rewriteBrowserImageRefs(novelRead.value, rootDir, deps.readImage);
      const nextMeta = await rewriteBrowserImageRefs(meta, rootDir, deps.readImage);
      const result = await deps.writeNovel(novel);
      if (!result?.ok) {
        failed.push(meta.id);
        continue;
      }
      await deps.deleteRecord(`tangthu_novel_${meta.id}`);
      imported.push(nextMeta);
    } catch {
      failed.push(meta.id);
    }
  }

  if (imported.length) {
    const importedIds = new Set(imported.map((row) => String(row.id)));
    await deps.writeRecord('tangthu_index', {
      ...browserIndex,
      metadata: metadata.filter((row) => !importedIds.has(String(row.id))),
    });
  }

  return {
    metadata: [...(folderMetadata || []), ...imported],
    imported: imported.length,
    failed: failed.length,
  };
}
