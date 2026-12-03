/**
 * Parse/resolve [[Tên]] trong notes của thẻ Game.
 * Chỉ so trong danh sách card được truyền (một game). Không import wiki Truyện.
 * Không sửa chuỗi notes. Ai gọi: AppGameCardPanel.jsx. Test: gameWikiLinks.test.js.
 */

function normalizeWikiLabel(value) {
  return String(value ?? '').trim().toLocaleLowerCase('vi');
}

/**
 * @param {string} label
 * @param {Array<{ id?: string, name?: string, aliases?: string[] }>} cards
 * @returns {{ status: 'resolved', cardId: string } | { status: 'missing' | 'ambiguous' }}
 */
export function resolveGameWikiLabel(label, cards) {
  const key = normalizeWikiLabel(label);
  if (!key) return { status: 'missing' };
  const hits = new Set();
  for (const card of cards || []) {
    if (!card || card.id == null || String(card.id).trim() === '') continue;
    const names = [card.name, ...(Array.isArray(card.aliases) ? card.aliases : [])];
    if (names.some((name) => normalizeWikiLabel(name) === key)) hits.add(String(card.id));
  }
  if (hits.size === 1) return { status: 'resolved', cardId: [...hits][0] };
  if (hits.size > 1) return { status: 'ambiguous' };
  return { status: 'missing' };
}

/**
 * Tách notes thành đoạn chữ và link. Chuỗi gốc không bị đổi.
 * Link không khớp hoặc khớp nhiều card được trả về như chữ thường.
 * @returns {Array<{ type: 'text', text: string } | { type: 'link', text: string, label: string, cardId: string }>}
 */
export function segmentGameWikiNotes(notes, cards) {
  const text = typeof notes === 'string' ? notes : '';
  const parts = [];
  const pattern = /\[\[([^\]\n]+)\]\]/g;
  let last = 0;
  let match = pattern.exec(text);
  while (match) {
    if (match.index > last) parts.push({ type: 'text', text: text.slice(last, match.index) });
    const raw = match[0];
    const label = match[1].trim();
    const resolved = resolveGameWikiLabel(label, cards);
    if (resolved.status === 'resolved') {
      parts.push({ type: 'link', text: raw, label, cardId: resolved.cardId });
    } else {
      parts.push({ type: 'text', text: raw });
    }
    last = match.index + raw.length;
    match = pattern.exec(text);
  }
  if (last < text.length) parts.push({ type: 'text', text: text.slice(last) });
  return parts;
}
