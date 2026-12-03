/**
 * Sinh id ổn định cho Game (không dùng tên hiển thị làm id).
 * Thuần JS; không phụ thuộc MasterUtils/Truyện.
 */

export function generateGameEntityId(prefix = 'g') {
  const safePrefix = String(prefix || 'g').replace(/[^a-zA-Z0-9_-]/g, '') || 'g';
  const rand = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  return `${safePrefix}_${time}_${rand}`;
}
