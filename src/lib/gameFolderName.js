/**
 * Tạo folderName an toàn cho package Game trên đĩa.
 * Không dùng làm id. Không nối path nhiều cấp.
 */

const WINDOWS_RESERVED = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
]);

/**
 * Chuẩn hóa một segment thư mục: bỏ ký tự nguy hiểm, rút gọn.
 */
export function sanitizeGameFolderSegment(raw, fallback = 'game') {
  let text = String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ');
  text = [...text]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim()
    .toLowerCase();
  text = text
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  if (!text) text = fallback;
  if (WINDOWS_RESERVED.has(text)) text = `${text}-game`;
  if (text.length > 64) text = text.slice(0, 64).replace(/[-.]+$/g, '') || fallback;
  return text;
}

/**
 * Chọn folderName chưa dùng trong tập existing (catalog hoặc đĩa).
 * @param {string} title
 * @param {Iterable<string>} existingFolderNames
 */
export function allocateUniqueGameFolderName(title, existingFolderNames = []) {
  const used = new Set(
    [...existingFolderNames].map((name) => String(name || '').trim().toLowerCase()).filter(Boolean)
  );
  const base = sanitizeGameFolderSegment(title, 'game');
  if (!used.has(base)) return base;
  for (let i = 2; i < 10000; i += 1) {
    const suffix = `-${i}`;
    const clipped = sanitizeGameFolderSegment(
      `${base.slice(0, Math.max(1, 64 - suffix.length))}${suffix}`,
      `game${suffix}`
    );
    if (!used.has(clipped)) return clipped;
  }
  return sanitizeGameFolderSegment(`${base}-${Date.now().toString(36)}`, 'game');
}
