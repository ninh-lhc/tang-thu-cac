/**
 * Lọc thẻ trong một game đang mở. Không mutate, không đọc file ảnh, không ghi package.
 * Khóa stat của levels không đưa vào chuỗi tìm. Tên build, tiến trình và ghi chú lịch sử thì có.
 * Ai gọi: AppGameCardPanel.jsx. Test: gameCardSearch.test.js.
 */

function fold(value) {
  return String(value ?? '').trim().toLocaleLowerCase('vi');
}

function pushScalar(parts, value) {
  if (value == null) return;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const text = fold(value);
    if (text) parts.push(text);
  }
}

export function cardHasImage(card) {
  if (fold(card?.avatar)) return true;
  return Array.isArray(card?.images) && card.images.some((item) => fold(item));
}

function searchableText(card) {
  const parts = [];
  pushScalar(parts, card?.name);
  pushScalar(parts, card?.notes);
  for (const alias of card?.aliases || []) pushScalar(parts, alias);
  for (const tag of card?.tags || []) pushScalar(parts, tag);
  if (card?.dynamicData && typeof card.dynamicData === 'object' && !Array.isArray(card.dynamicData)) {
    for (const value of Object.values(card.dynamicData)) pushScalar(parts, value);
  }
  for (const level of card?.levels || []) {
    pushScalar(parts, level?.label);
    if (level?.stats && typeof level.stats === 'object' && !Array.isArray(level.stats)) {
      for (const value of Object.values(level.stats)) pushScalar(parts, value);
    }
  }
  for (const build of card?.builds || []) {
    pushScalar(parts, build?.name);
    pushScalar(parts, build?.description);
    pushScalarMap(parts, build?.entries);
  }
  pushScalar(parts, card?.progress?.current);
  pushScalar(parts, card?.progress?.target);
  pushScalar(parts, card?.progress?.note);
  for (const event of card?.upgradeHistory || []) {
    pushScalar(parts, event?.fromLabel);
    pushScalar(parts, event?.toLabel);
    pushScalar(parts, event?.note);
    pushScalarMap(parts, event?.statChanges);
  }
  return parts.join('\n');
}

function pushScalarMap(parts, map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return;
  for (const [key, value] of Object.entries(map)) {
    pushScalar(parts, key);
    pushScalar(parts, value);
  }
}

/**
 * @param {Array<object>} cards thẻ của một game
 * @param {{ query?: string, groupId?: string, tag?: string, image?: 'any'|'with'|'without' }} [filters]
 * Điều kiện kết hợp AND. Query rỗng không loại thẻ.
 */
export function filterGameCards(cards, filters = {}) {
  const list = Array.isArray(cards) ? cards : [];
  const query = fold(filters.query || '');
  const groupId = String(filters.groupId || '').trim();
  const tag = fold(filters.tag || '');
  const image = filters.image === 'with' || filters.image === 'without' ? filters.image : 'any';

  return list.filter((card) => {
    if (!card || typeof card !== 'object') return false;
    if (groupId && String(card.groupId || '') !== groupId) return false;
    if (tag) {
      const tags = Array.isArray(card.tags) ? card.tags : [];
      if (!tags.some((item) => fold(item) === tag)) return false;
    }
    const hasImage = cardHasImage(card);
    if (image === 'with' && !hasImage) return false;
    if (image === 'without' && hasImage) return false;
    if (query && !searchableText(card).includes(query)) return false;
    return true;
  });
}
