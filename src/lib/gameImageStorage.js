/**
 * Đọc/ghi ảnh trong games/<folderName>/images/.
 * Tham chiếu trên thẻ: game_image:<tên file an toàn> (chuỗi avatar/images của schema G1).
 * Không I/O trong schema. Ai gọi: gameCardOps.js, useGameLibrary.js.
 */

import { GAME_PACKAGES_DIR_NAME } from './gamePackageStorage.js';
import { generateGameEntityId } from './gameId.js';

export const GAME_IMAGES_DIR_NAME = 'images';
export const GAME_IMAGE_REF_PREFIX = 'game_image:';
/** Ngưỡng trước khi đọc/ghi: 4 MiB. */
export const GAME_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

const MIME_TO_EXT = Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
});

const EXT_TO_MIME = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
});

function fail(reason, message) {
  return { ok: false, reason, error: new Error(message) };
}

function assertSafeSegment(name, label) {
  const segment = String(name || '').trim();
  if (!segment || segment === '.' || segment === '..' || segment.includes('/') || segment.includes('\\') || segment.includes('..')) {
    throw new Error(`${label} không hợp lệ.`);
  }
  if (/[\\/:*?"<>|]/.test(segment) || [...segment].some((ch) => ch.charCodeAt(0) < 32)) {
    throw new Error(`${label} chứa ký tự không an toàn.`);
  }
  return segment;
}

function fileExtension(fileName) {
  const base = String(fileName || '').split(/[/\\]/).pop() || '';
  const match = base.match(/\.([a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : '';
}

/**
 * Kiểm tra MIME, đuôi và dung lượng trước khi đọc nội dung.
 * @param {{ name?: string, type?: string, size?: number }} file
 */
export function inspectGameImageFile(file) {
  if (!file) return fail('empty_file', 'Chưa chọn file ảnh.');
  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) return fail('empty_file', 'File ảnh rỗng.');
  if (size > GAME_IMAGE_MAX_BYTES) {
    return fail('file_too_large', `Ảnh vượt quá ${GAME_IMAGE_MAX_BYTES} byte.`);
  }
  const mime = String(file.type || '').trim().toLowerCase();
  const storedExt = MIME_TO_EXT[mime];
  if (!storedExt) return fail('unsupported_mime', `MIME «${mime || '(trống)'}» không được hỗ trợ. Chỉ nhận PNG, JPEG, WebP, GIF.`);
  const ext = fileExtension(file.name);
  const allowed = storedExt === 'jpg' ? ['jpg', 'jpeg'] : [storedExt];
  if (!allowed.includes(ext)) {
    return fail('unsupported_extension', 'Đuôi file không khớp định dạng ảnh đã chọn.');
  }
  return { ok: true, mime, ext: storedExt };
}

export function parseGameImageRef(ref) {
  const text = String(ref || '').trim();
  if (!text.startsWith(GAME_IMAGE_REF_PREFIX)) return null;
  const fileName = text.slice(GAME_IMAGE_REF_PREFIX.length);
  if (!fileName || fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) return null;
  if (!EXT_TO_MIME[fileExtension(fileName)]) return null;
  return fileName;
}

export function gameImageRef(fileName) {
  return `${GAME_IMAGE_REF_PREFIX}${fileName}`;
}

function mimeForFileName(fileName) {
  return EXT_TO_MIME[fileExtension(fileName)] || '';
}

/** Kiểm tra tên, MIME và bytes trước khi ghi một file ảnh đã biết tên. */
export function inspectGameImageBytes({ fileName, mime, bytes }) {
  let safeName;
  try {
    safeName = assertSafeSegment(fileName, 'tên file ảnh');
  } catch (error) {
    return fail('unsafe_path', error instanceof Error ? error.message : 'Tên file ảnh không an toàn.');
  }
  const normalizedMime = String(mime || mimeForFileName(safeName) || '').trim().toLowerCase();
  const expectedExt = MIME_TO_EXT[normalizedMime];
  if (!expectedExt) return fail('unsupported_mime', `MIME «${normalizedMime || '(trống)'}» không được hỗ trợ.`);
  const ext = fileExtension(safeName);
  const allowed = expectedExt === 'jpg' ? ['jpg', 'jpeg'] : [expectedExt];
  if (!allowed.includes(ext)) return fail('unsupported_extension', 'Đuôi file không khớp MIME.');
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return fail('empty_file', 'File ảnh rỗng.');
  if (bytes.byteLength > GAME_IMAGE_MAX_BYTES) {
    return fail('file_too_large', `Ảnh vượt quá ${GAME_IMAGE_MAX_BYTES} byte.`);
  }
  return { ok: true, fileName: safeName, mime: normalizedMime };
}

export async function writeGameImageBytes(dirHandle, folderName, payload) {
  const inspected = inspectGameImageBytes(payload || {});
  if (!inspected.ok) return inspected;
  if (!dirHandle || typeof dirHandle.getDirectoryHandle !== 'function') {
    return fail('no_directory', 'Chưa kết nối thư mục Game hợp lệ.');
  }
  try {
    const imagesDir = await getImagesDir(dirHandle, folderName, { create: true });
    const fileHandle = await imagesDir.getFileHandle(inspected.fileName, { create: true });
    if (typeof fileHandle.createWritable !== 'function') {
      return fail('write_unsupported', 'Trình duyệt không hỗ trợ ghi ảnh Game.');
    }
    const writable = await fileHandle.createWritable();
    await writable.write(payload.bytes);
    await writable.close();
    return { ok: true, fileName: inspected.fileName, ref: gameImageRef(inspected.fileName), mime: inspected.mime };
  } catch (error) {
    return fail('write_failed', error instanceof Error ? error.message : 'Ghi file ảnh thất bại.');
  }
}

function isNotFound(error) {
  const name = String(error?.name || '');
  const message = String(error?.message || '').toLowerCase();
  return name === 'NotFoundError' || message.includes('missing') || message.includes('not found');
}

/** Liệt kê file trong images/ của một package. Không tạo thư mục. */
export async function listGameImageFiles(dirHandle, folderName) {
  if (!dirHandle || typeof dirHandle.getDirectoryHandle !== 'function') {
    return fail('no_directory', 'Chưa kết nối thư mục Game hợp lệ.');
  }
  let imagesDir;
  try {
    imagesDir = await getImagesDir(dirHandle, folderName, { create: false });
  } catch (error) {
    if (isNotFound(error)) return { ok: true, files: [] };
    return fail('read_failed', error instanceof Error ? error.message : 'Không đọc được thư mục ảnh.');
  }
  if (typeof imagesDir.values !== 'function') return { ok: true, files: [] };
  const files = [];
  try {
    for await (const entry of imagesDir.values()) {
      if (entry?.kind !== 'file' || !entry.name) continue;
      const fileHandle = await imagesDir.getFileHandle(entry.name);
      const file = await fileHandle.getFile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      files.push({ fileName: entry.name, byteLength: bytes.byteLength });
    }
  } catch (error) {
    return fail('read_failed', error instanceof Error ? error.message : 'Không đọc được file ảnh.');
  }
  return { ok: true, files };
}

/** Xóa một file ảnh đã xác minh nằm trực tiếp trong images/. Không xóa đệ quy. */
export async function removeGameImageFile(dirHandle, folderName, fileName) {
  const inspected = inspectGameImageBytes({
    fileName,
    mime: mimeForFileName(fileName),
    bytes: new Uint8Array([1]),
  });
  if (!inspected.ok) return inspected;
  try {
    const imagesDir = await getImagesDir(dirHandle, folderName, { create: false });
    await imagesDir.removeEntry(inspected.fileName, { recursive: false });
    return { ok: true, fileName: inspected.fileName };
  } catch (error) {
    return fail('delete_failed', error instanceof Error ? error.message : 'Không xóa được ảnh.');
  }
}

async function getImagesDir(dirHandle, folderName, { create = false } = {}) {
  const safeFolder = assertSafeSegment(folderName, 'folderName');
  const gamesRoot = await dirHandle.getDirectoryHandle(GAME_PACKAGES_DIR_NAME, { create });
  const gameFolder = await gamesRoot.getDirectoryHandle(safeFolder, { create });
  return gameFolder.getDirectoryHandle(GAME_IMAGES_DIR_NAME, { create });
}

/**
 * Ghi file ảnh mới. Tên file sinh từ id, không lấy tên người dùng.
 * @returns {Promise<{ ok: true, fileName: string, ref: string, mime: string } | { ok: false, reason: string, error: Error }>}
 */
export async function writeGameImage(dirHandle, folderName, file) {
  const inspected = inspectGameImageFile(file);
  if (!inspected.ok) return inspected;
  if (!dirHandle || typeof dirHandle.getDirectoryHandle !== 'function') {
    return fail('no_directory', 'Chưa kết nối thư mục Game hợp lệ.');
  }
  if (typeof file.arrayBuffer !== 'function') {
    return fail('unreadable_file', 'Không đọc được nội dung file ảnh.');
  }

  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    return fail('read_failed', error instanceof Error ? error.message : 'Không đọc được file ảnh.');
  }
  if (bytes.byteLength === 0) return fail('empty_file', 'File ảnh rỗng.');
  if (bytes.byteLength > GAME_IMAGE_MAX_BYTES) {
    return fail('file_too_large', `Ảnh vượt quá ${GAME_IMAGE_MAX_BYTES} byte.`);
  }

  const fileName = `${generateGameEntityId('img')}.${inspected.ext}`;
  try {
    assertSafeSegment(fileName, 'tên file ảnh');
    const imagesDir = await getImagesDir(dirHandle, folderName, { create: true });
    const fileHandle = await imagesDir.getFileHandle(fileName, { create: true });
    if (typeof fileHandle.createWritable !== 'function') {
      return fail('write_unsupported', 'Trình duyệt không hỗ trợ ghi ảnh Game.');
    }
    const writable = await fileHandle.createWritable();
    await writable.write(bytes);
    await writable.close();
    return { ok: true, fileName, ref: gameImageRef(fileName), mime: inspected.mime };
  } catch (error) {
    return fail('write_failed', error instanceof Error ? error.message : 'Ghi file ảnh thất bại.');
  }
}

/**
 * Đọc bytes của một tham chiếu game_image: trong package game.
 */
export async function readGameImage(dirHandle, folderName, ref) {
  const fileName = parseGameImageRef(ref);
  if (!fileName) return fail('invalid_image_ref', 'Tham chiếu ảnh Game không hợp lệ.');
  if (!dirHandle || typeof dirHandle.getDirectoryHandle !== 'function') {
    return fail('no_directory', 'Chưa kết nối thư mục Game hợp lệ.');
  }
  try {
    const imagesDir = await getImagesDir(dirHandle, folderName, { create: false });
    const fileHandle = await imagesDir.getFileHandle(fileName);
    const file = await fileHandle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { ok: true, bytes, fileName, mime: EXT_TO_MIME[fileExtension(fileName)] };
  } catch (error) {
    return fail('read_failed', error instanceof Error ? error.message : 'Không đọc được ảnh Game.');
  }
}
