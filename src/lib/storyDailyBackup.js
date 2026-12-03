// Bản sao theo ngày của thư viện Truyện, dùng lại định dạng JSON nhập thủ công.
// Chỉ xoay vòng file của app sau khi bản mới đã ghi xong.
// IndexedDB lưu cùng định dạng khi người dùng chọn thư viện trình duyệt.
import { listBrowserBackupKeys, readBrowserRecord, writeBrowserRecord, deleteBrowserRecord } from './browserLibraryStore.js';

const owned = /^TTC-daily-\d{4}-\d{2}-\d{2}\.backup\.json$/;
const folderName = 'backup';

export async function writeFolderBackup(root, name, payload) {
  const dir = await root.getDirectoryHandle(folderName, { create: true });
  const file = await dir.getFileHandle(name, { create: true });
  const writer = await file.createWritable();
  try {
    await writer.write(JSON.stringify(payload));
    await writer.close();
  } catch (error) {
    await writer.abort?.().catch(() => {});
    throw error;
  }
}

export async function listDailyBackups(root) {
  if (root === 'LOCAL_STORAGE') return (await listBrowserBackupKeys()).filter(name => owned.test(name)).sort().reverse();
  let dir;
  try { dir = await root.getDirectoryHandle(folderName); }
  catch (error) { if (error.name === 'NotFoundError') return []; throw error; }
  const names = [];
  for await (const [name, file] of dir.entries()) {
    if (owned.test(name) && file.kind === 'file' && (await file.getFile()).size > 0) names.push(name);
  }
  return names.sort().reverse();
}

export async function readDailyBackup(root, name) {
  if (!owned.test(name)) throw new Error('Tên bản sao không hợp lệ.');
  if (root === 'LOCAL_STORAGE') return (await readBrowserRecord(name)).value;
  const dir = await root.getDirectoryHandle(folderName);
  const file = await dir.getFileHandle(name);
  return JSON.parse(await (await file.getFile()).text());
}

export async function saveDailyBackup(root, build, active, now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const date = `${now.getFullYear()}-${month}-${day}`;
  const name = `TTC-daily-${date}.backup.json`;
  const names = await listDailyBackups(root);
  if (!active()) return names;
  if (!names.includes(name)) {
    const payload = await build();
    if (!active() || !payload.metadata.length) return names;
    if (root === 'LOCAL_STORAGE') {
      await writeBrowserRecord(name, payload);
    } else {
      await writeFolderBackup(root, name, payload);
    }
    names.push(name);
    names.sort().reverse();
  }
  for (const old of names.slice(3)) {
    if (root === 'LOCAL_STORAGE') await deleteBrowserRecord(old);
    else await (await root.getDirectoryHandle(folderName)).removeEntry(old);
  }
  return names.slice(0, 3);
}
