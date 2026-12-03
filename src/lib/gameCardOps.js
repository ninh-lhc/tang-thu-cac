/**
 * CRUD thẻ đối tượng Game: nhúng trong groups[].cards của game-package.json.
 * Layout không đổi hợp đồng G1/G4 (không shard, không migration, dataVersion 1).
 * G14: build, tiến trình và lịch sử nâng cấp nằm trên thẻ; levels không bị ghi thành lịch sử.
 * G16: referenceSources trên thẻ — link/mẫu tìm kiếm thủ công.
 * Cùng khóa ghi catalog: hai lần lưu không ghi package từ snapshot cũ.
 * Ai gọi: useGameLibrary.js. Test: gameCardOps.test.js.
 */

import { writeGameCatalog } from './gameCatalogStorage.js';
import { generateGameEntityId } from './gameId.js';
import { normalizeGameCard, normalizeGameGroup } from './gameSchema.js';
import { writeGameImage } from './gameImageStorage.js';
import { readGamePackage, writeGamePackage } from './gamePackageStorage.js';
import { withFreshCatalog } from './gameWriteLock.js';

function nowIso() {
  return new Date().toISOString();
}

function requireConnected(dirHandle, catalog) {
  if (!dirHandle || typeof dirHandle.getFileHandle !== 'function') {
    return { ok: false, reason: 'no_directory', error: new Error('Chưa kết nối thư mục Game hợp lệ.') };
  }
  if (!catalog || catalog.schemaKind !== 'ttc-game-catalog' || !Array.isArray(catalog.games)) {
    return { ok: false, reason: 'no_catalog', error: new Error('Catalog Game chưa sẵn sàng để ghi.') };
  }
  return { ok: true };
}

function findCatalogGame(catalog, gameId) {
  return (catalog.games || []).find((game) => String(game.id) === String(gameId)) || null;
}

function fail(reason, error, extra = {}) {
  return { ok: false, reason, error, ...extra };
}

function formatSchemaErrors(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return 'Dữ liệu thẻ không hợp lệ.';
  return errors
    .slice(0, 4)
    .map((item) => item.message || item.code)
    .join(' ');
}

async function loadVerifiedPackage(dirHandle, entry) {
  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) {
    return fail(
      read.reason || 'package_read_failed',
      read.error || new Error('Không đọc được package. Không ghi đè dữ liệu.'),
      { errors: read.errors }
    );
  }
  if (String(read.pkg.id) !== String(entry.id)) {
    return fail('package_id_mismatch', new Error('Package không khớp id catalog; từ chối ghi thẻ.'));
  }
  return { ok: true, pkg: read.pkg };
}

function findGroup(pkg, groupId) {
  const groups = Array.isArray(pkg.groups) ? pkg.groups : [];
  const index = groups.findIndex((group) => String(group.id) === String(groupId));
  return { groups, index, group: index >= 0 ? groups[index] : null };
}

function isScalar(value) {
  const t = typeof value;
  return value === null || t === 'string' || t === 'number' || t === 'boolean';
}

function sanitizeStats(raw) {
  if (raw == null) return { ok: true, stats: {} };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return fail('invalid_stats', new Error('Stats của level phải là object.'));
  }
  const stats = {};
  for (const [key, value] of Object.entries(raw)) {
    const statKey = String(key || '').trim();
    if (!statKey) continue;
    if (!isScalar(value)) {
      return fail('invalid_stats', new Error(`Stat «${statKey}» chỉ nhận string, number, boolean hoặc null.`));
    }
    stats[statKey] = value;
  }
  return { ok: true, stats };
}

function applyTemplateTypes(dynamicData, fieldsTemplate) {
  const template = Array.isArray(fieldsTemplate) ? fieldsTemplate : [];
  const byId = new Map(template.map((field) => [String(field.id), field]));
  const out = {};
  for (const [key, value] of Object.entries(dynamicData || {})) {
    const field = byId.get(key);
    if (!field) {
      if (!isScalar(value)) {
        return fail('invalid_dynamic_value', new Error(`dynamicData.«${key}» không phải giá trị đơn.`));
      }
      out[key] = value;
      continue;
    }
    if (value == null || value === '') {
      out[key] = null;
      continue;
    }
    if (field.valueType === 'number') {
      const n = typeof value === 'number' ? value : Number(String(value).trim());
      if (!Number.isFinite(n)) {
        return fail('invalid_dynamic_value', new Error(`Trường «${field.label || key}» phải là số.`));
      }
      out[key] = n;
      continue;
    }
    if (field.valueType === 'boolean') {
      if (typeof value === 'boolean') {
        out[key] = value;
        continue;
      }
      if (value === 'true' || value === 'false') {
        out[key] = value === 'true';
        continue;
      }
      return fail('invalid_dynamic_value', new Error(`Trường «${field.label || key}» phải là đúng/sai.`));
    }
    out[key] = typeof value === 'string' ? value : String(value);
  }
  return { ok: true, dynamicData: out };
}

function normalizeTags(raw) {
  if (raw == null) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  return list.map((item) => String(item || '').trim()).filter(Boolean);
}

function buildLevels(rawLevels, existingLevels = []) {
  if (!Array.isArray(rawLevels)) {
    return fail('invalid_levels', new Error('levels phải là mảng.'));
  }
  const existingIds = new Set((existingLevels || []).map((level) => String(level.id)));
  const levels = [];
  for (let index = 0; index < rawLevels.length; index += 1) {
    const level = rawLevels[index];
    if (!level || typeof level !== 'object') {
      return fail('invalid_levels', new Error('Mỗi level phải là object.'));
    }
    const requested = String(level.id || '').trim();
    const id = requested || generateGameEntityId('lvl');
    if (requested && existingLevels.length > 0 && !existingIds.has(requested) && level.existingOnly) {
      return fail('level_not_found', new Error(`Không tìm thấy level «${requested}».`));
    }
    const statsResult = sanitizeStats(level.stats);
    if (!statsResult.ok) return statsResult;
    levels.push({
      id,
      label: String(level.label || '').trim() || id,
      sortOrder: index,
      stats: statsResult.stats,
    });
  }
  return { ok: true, levels };
}

function draftCard({ id, groupId, existing, input, fieldsTemplate }) {
  const dynamicMerged = {
    ...(existing?.dynamicData || {}),
    ...(input.dynamicData || {}),
  };
  const typed = applyTemplateTypes(dynamicMerged, fieldsTemplate);
  if (!typed.ok) return typed;
  const levelsResult = buildLevels(
    input.levels != null ? input.levels : existing?.levels || [],
    existing?.levels || []
  );
  if (!levelsResult.ok) return levelsResult;
  return {
    ok: true,
    card: {
      id,
      groupId,
      name: String(input.name != null ? input.name : existing?.name || '').trim(),
      avatar: input.avatar != null ? String(input.avatar) : existing?.avatar || '',
      images: input.images != null ? input.images : existing?.images || [],
      tags: input.tags != null ? normalizeTags(input.tags) : existing?.tags || [],
      aliases: input.aliases != null ? normalizeTags(input.aliases) : existing?.aliases || [],
      notes: input.notes != null ? String(input.notes) : existing?.notes || '',
      dynamicData: typed.dynamicData,
      levels: levelsResult.levels,
      builds: input.builds != null ? input.builds : existing?.builds || [],
      progress: input.progress != null ? input.progress : existing?.progress || {},
      upgradeHistory: input.upgradeHistory != null ? input.upgradeHistory : existing?.upgradeHistory || [],
      referenceSources:
        input.referenceSources != null ? input.referenceSources : existing?.referenceSources || [],
      updatedAt: nowIso(),
    },
  };
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

function nextSortOrder(items) {
  return (items || []).reduce((max, item) => Math.max(max, Number(item?.sortOrder) || 0), 0) + 10;
}

async function commitPackage(dirHandle, catalog, entry, nextPkg) {
  const written = await writeGamePackage(dirHandle, entry.folderName, nextPkg);
  if (!written.ok) {
    return fail(
      written.reason || 'package_write_failed',
      written.error || new Error(formatSchemaErrors(written.errors)),
      { errors: written.errors }
    );
  }
  const updatedAt = written.pkg.updatedAt || nowIso();
  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).map((game) =>
      String(game.id) === String(entry.id) ? { ...game, updatedAt } : game
    ),
  };
  const catalogWrite = await writeGameCatalog(dirHandle, nextCatalog);
  if (!catalogWrite.ok) {
    return fail(
      catalogWrite.reason || 'catalog_write_failed',
      catalogWrite.error || new Error('Đã ghi package nhưng cập nhật catalog thất bại. Không báo thành công.'),
      { errors: catalogWrite.errors }
    );
  }
  return { ok: true, catalog: catalogWrite.catalog, pkg: written.pkg };
}

async function createGameCardUnlocked(dirHandle, catalog, gameId, groupId, input = {}) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) return fail('game_not_found', new Error('Không tìm thấy game trong catalog.'));

  const loaded = await loadVerifiedPackage(dirHandle, entry);
  if (!loaded.ok) return loaded;
  const { groups, index, group } = findGroup(loaded.pkg, groupId);
  if (!group) return fail('group_not_found', new Error('Không tìm thấy nhóm.'));

  const cardId = generateGameEntityId('card');
  const drafted = draftCard({
    id: cardId,
    groupId: group.id,
    existing: null,
    input,
    fieldsTemplate: group.fieldsTemplate || [],
  });
  if (!drafted.ok) return drafted;

  const normalized = normalizeGameCard(drafted.card, {
    fieldsTemplate: group.fieldsTemplate || [],
    defaultGroupId: group.id,
  });
  if (!normalized.ok || !normalized.value) {
    return fail('invalid_card', new Error(formatSchemaErrors(normalized.errors)), { errors: normalized.errors });
  }

  const nextGroups = groups.map((item, itemIndex) =>
    itemIndex === index ? { ...item, cards: [...(item.cards || []), normalized.value] } : item
  );
  const committed = await commitPackage(dirHandle, catalog, entry, {
    ...loaded.pkg,
    updatedAt: nowIso(),
    groups: nextGroups,
  });
  if (!committed.ok) return committed;
  return { ...committed, card: normalized.value };
}

async function updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, input = {}) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) return fail('game_not_found', new Error('Không tìm thấy game trong catalog.'));

  const loaded = await loadVerifiedPackage(dirHandle, entry);
  if (!loaded.ok) return loaded;
  const { groups, index, group } = findGroup(loaded.pkg, groupId);
  if (!group) return fail('group_not_found', new Error('Không tìm thấy nhóm.'));

  const cards = Array.isArray(group.cards) ? [...group.cards] : [];
  const cardIndex = cards.findIndex((card) => String(card.id) === String(cardId));
  if (cardIndex < 0) return fail('card_not_found', new Error('Không tìm thấy thẻ.'));
  const existing = cards[cardIndex];

  const drafted = draftCard({
    id: existing.id,
    groupId: group.id,
    existing,
    input,
    fieldsTemplate: group.fieldsTemplate || [],
  });
  if (!drafted.ok) return drafted;

  const normalized = normalizeGameCard(drafted.card, {
    fieldsTemplate: group.fieldsTemplate || [],
    defaultGroupId: group.id,
  });
  if (!normalized.ok || !normalized.value) {
    return fail('invalid_card', new Error(formatSchemaErrors(normalized.errors)), { errors: normalized.errors });
  }
  if (String(normalized.value.id) !== String(existing.id)) {
    return fail('card_id_changed', new Error('Từ chối ghi vì id thẻ bị đổi.'));
  }

  cards[cardIndex] = normalized.value;
  const nextGroups = groups.map((item, itemIndex) => (itemIndex === index ? { ...item, cards } : item));
  const committed = await commitPackage(dirHandle, catalog, entry, {
    ...loaded.pkg,
    updatedAt: nowIso(),
    groups: nextGroups,
  });
  if (!committed.ok) return committed;
  return { ...committed, card: normalized.value };
}

async function deleteGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) return fail('game_not_found', new Error('Không tìm thấy game trong catalog.'));

  const loaded = await loadVerifiedPackage(dirHandle, entry);
  if (!loaded.ok) return loaded;
  const { groups, index, group } = findGroup(loaded.pkg, groupId);
  if (!group) return fail('group_not_found', new Error('Không tìm thấy nhóm.'));

  const cards = Array.isArray(group.cards) ? [...group.cards] : [];
  const nextCards = cards.filter((card) => String(card.id) !== String(cardId));
  if (nextCards.length === cards.length) {
    return fail('card_not_found', new Error('Không tìm thấy thẻ cần xóa.'));
  }
  const nextGroups = groups.map((item, itemIndex) =>
    itemIndex === index ? { ...item, cards: nextCards } : item
  );
  return commitPackage(dirHandle, catalog, entry, {
    ...loaded.pkg,
    updatedAt: nowIso(),
    groups: nextGroups,
  });
}

/**
 * Tạo/sửa fieldsTemplate của nhóm. Không xóa dynamicData cũ trên thẻ.
 */
async function updateGroupFieldsTemplateUnlocked(dirHandle, catalog, gameId, groupId, fieldsTemplate) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) return fail('game_not_found', new Error('Không tìm thấy game trong catalog.'));
  if (!Array.isArray(fieldsTemplate)) {
    return fail('invalid_fields_template', new Error('fieldsTemplate phải là mảng.'));
  }

  const loaded = await loadVerifiedPackage(dirHandle, entry);
  if (!loaded.ok) return loaded;
  const { groups, index, group } = findGroup(loaded.pkg, groupId);
  if (!group) return fail('group_not_found', new Error('Không tìm thấy nhóm.'));

  const probe = normalizeGameGroup({
    ...group,
    fieldsTemplate,
  });
  if (!probe.ok || !probe.value) {
    return fail('invalid_fields_template', new Error(formatSchemaErrors(probe.errors)), { errors: probe.errors });
  }

  const nextGroups = groups.map((item, itemIndex) =>
    itemIndex === index ? { ...item, fieldsTemplate: probe.value.fieldsTemplate, cards: item.cards } : item
  );
  return commitPackage(dirHandle, catalog, entry, {
    ...loaded.pkg,
    updatedAt: nowIso(),
    groups: nextGroups,
  });
}

function findCard(group, cardId) {
  const cards = Array.isArray(group?.cards) ? group.cards : [];
  return cards.find((card) => String(card.id) === String(cardId)) || null;
}

/**
 * Ghi file ảnh mới rồi cập nhật avatar hoặc images.
 * Nếu package không ghi được, giữ nguyên tham chiếu cũ và không xóa file vừa ghi.
 */
async function attachGameCardImageUnlocked(dirHandle, catalog, gameId, groupId, cardId, file, { role = 'avatar' } = {}) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) return fail('game_not_found', new Error('Không tìm thấy game trong catalog.'));
  if (role !== 'avatar' && role !== 'extra') {
    return fail('invalid_image_role', new Error('Ảnh chỉ gắn được làm đại diện hoặc ảnh bổ sung.'));
  }

  const loaded = await loadVerifiedPackage(dirHandle, entry);
  if (!loaded.ok) return loaded;
  const { group } = findGroup(loaded.pkg, groupId);
  if (!group) return fail('group_not_found', new Error('Không tìm thấy nhóm.'));
  const card = findCard(group, cardId);
  if (!card) return fail('card_not_found', new Error('Không tìm thấy thẻ.'));

  const written = await writeGameImage(dirHandle, entry.folderName, file);
  if (!written.ok) return written;

  const input = role === 'avatar' ? { avatar: written.ref } : { images: [...(card.images || []), written.ref] };
  const updated = await updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, card.id, input);
  if (!updated.ok) {
    return {
      ...updated,
      orphanImage: written.ref,
      error: new Error(
        `${updated.error?.message || 'Cập nhật package thất bại.'} File ảnh mới đã ghi nhưng thẻ vẫn giữ tham chiếu cũ.`
      ),
    };
  }
  return { ...updated, ref: written.ref, card: updated.card };
}

/**
 * Gỡ tham chiếu ảnh trên package trước. Không xóa file vật lý.
 */
async function detachGameCardImageUnlocked(dirHandle, catalog, gameId, groupId, cardId, { role = 'avatar', ref = '' } = {}) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) return fail('game_not_found', new Error('Không tìm thấy game trong catalog.'));

  const loaded = await loadVerifiedPackage(dirHandle, entry);
  if (!loaded.ok) return loaded;
  const { group } = findGroup(loaded.pkg, groupId);
  if (!group) return fail('group_not_found', new Error('Không tìm thấy nhóm.'));
  const card = findCard(group, cardId);
  if (!card) return fail('card_not_found', new Error('Không tìm thấy thẻ.'));

  let input;
  if (role === 'avatar') {
    input = { avatar: '' };
  } else {
    const target = String(ref || '').trim();
    const images = Array.isArray(card.images) ? card.images : [];
    if (!images.includes(target)) {
      return fail('image_not_found', new Error('Thẻ không còn tham chiếu ảnh này.'));
    }
    input = { images: images.filter((item) => item !== target) };
  }

  const updated = await updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, card.id, input);
  if (!updated.ok) return updated;
  return { ...updated, keptImageFile: true };
}

async function loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) return fail('game_not_found', new Error('Không tìm thấy game trong catalog.'));
  const loaded = await loadVerifiedPackage(dirHandle, entry);
  if (!loaded.ok) return loaded;
  const { group } = findGroup(loaded.pkg, groupId);
  if (!group) return fail('group_not_found', new Error('Không tìm thấy nhóm.'));
  const card = findCard(group, cardId);
  if (!card) return fail('card_not_found', new Error('Không tìm thấy thẻ.'));
  return { ok: true, card };
}

/**
 * Tạo hoặc sửa một build. Không đụng levels hay lịch sử nâng cấp.
 * Thiếu id là tạo mới. Có id thì chỉ sửa đúng build đó.
 */
async function saveGameCardBuildUnlocked(dirHandle, catalog, gameId, groupId, cardId, input = {}) {
  const loaded = await loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId);
  if (!loaded.ok) return loaded;
  const builds = Array.isArray(loaded.card.builds) ? [...loaded.card.builds] : [];
  const requestedId = String(input.id || '').trim();
  if (!requestedId) {
    builds.push({
      id: generateGameEntityId('bld'),
      name: input.name,
      description: input.description || '',
      entries: input.entries || {},
      sortOrder: nextSortOrder(builds),
    });
  } else {
    const index = builds.findIndex((build) => String(build.id) === requestedId);
    if (index < 0) return fail('build_not_found', new Error('Không tìm thấy cấu hình cần sửa.'));
    const current = builds[index];
    builds[index] = {
      ...current,
      id: current.id,
      name: hasOwn(input, 'name') ? input.name : current.name,
      description: hasOwn(input, 'description') ? input.description : current.description,
      entries: hasOwn(input, 'entries') ? input.entries : current.entries,
      sortOrder: current.sortOrder,
    };
  }
  const updated = await updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, { builds });
  if (!updated.ok) return updated;
  const build = (updated.card.builds || []).find((item) => item.id === (requestedId || builds[builds.length - 1].id));
  return { ...updated, build };
}

async function deleteGameCardBuildUnlocked(dirHandle, catalog, gameId, groupId, cardId, buildId) {
  const loaded = await loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId);
  if (!loaded.ok) return loaded;
  const builds = Array.isArray(loaded.card.builds) ? loaded.card.builds : [];
  const next = builds.filter((build) => String(build.id) !== String(buildId));
  if (next.length === builds.length) {
    return fail('build_not_found', new Error('Không tìm thấy cấu hình cần xóa.'));
  }
  return updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, { builds: next });
}

/**
 * Gộp tiến trình. Khóa không gửi giữ nguyên. Chuỗi rỗng là xóa nội dung ô đó.
 */
async function setGameCardProgressUnlocked(dirHandle, catalog, gameId, groupId, cardId, patch = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return fail('invalid_progress', new Error('Tiến trình phải là object.'));
  }
  const loaded = await loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId);
  if (!loaded.ok) return loaded;
  const prev = loaded.card.progress || {};
  const progress = { ...prev };
  if (hasOwn(patch, 'current')) progress.current = patch.current;
  if (hasOwn(patch, 'target')) progress.target = patch.target;
  if (hasOwn(patch, 'note')) progress.note = patch.note;
  return updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, { progress });
}

/**
 * Thêm một mốc mới vào cuối. Không sửa các mốc đã có và không đọc levels.
 */
async function appendGameCardUpgradeUnlocked(dirHandle, catalog, gameId, groupId, cardId, input = {}) {
  const loaded = await loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId);
  if (!loaded.ok) return loaded;
  const upgradeHistory = Array.isArray(loaded.card.upgradeHistory) ? [...loaded.card.upgradeHistory] : [];
  const event = {
    id: generateGameEntityId('upg'),
    at: input.at,
    fromLabel: input.fromLabel || '',
    toLabel: input.toLabel || '',
    statChanges: input.statChanges || {},
    note: input.note || '',
  };
  upgradeHistory.push(event);
  const updated = await updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, { upgradeHistory });
  if (!updated.ok) return updated;
  return { ...updated, event: (updated.card.upgradeHistory || []).find((item) => item.id === event.id) };
}

/** Sửa đúng một mốc theo id. Các mốc khác giữ nguyên nội dung và thứ tự. */
async function updateGameCardUpgradeUnlocked(dirHandle, catalog, gameId, groupId, cardId, eventId, input = {}) {
  const loaded = await loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId);
  if (!loaded.ok) return loaded;
  const upgradeHistory = Array.isArray(loaded.card.upgradeHistory) ? [...loaded.card.upgradeHistory] : [];
  const index = upgradeHistory.findIndex((event) => String(event.id) === String(eventId));
  if (index < 0) return fail('upgrade_not_found', new Error('Không tìm thấy mốc nâng cấp cần sửa.'));
  const current = upgradeHistory[index];
  upgradeHistory[index] = {
    ...current,
    id: current.id,
    at: hasOwn(input, 'at') ? input.at : current.at,
    fromLabel: hasOwn(input, 'fromLabel') ? input.fromLabel : current.fromLabel,
    toLabel: hasOwn(input, 'toLabel') ? input.toLabel : current.toLabel,
    statChanges: hasOwn(input, 'statChanges') ? input.statChanges : current.statChanges,
    note: hasOwn(input, 'note') ? input.note : current.note,
  };
  return updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, { upgradeHistory });
}

async function deleteGameCardUpgradeUnlocked(dirHandle, catalog, gameId, groupId, cardId, eventId) {
  const loaded = await loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId);
  if (!loaded.ok) return loaded;
  const upgradeHistory = Array.isArray(loaded.card.upgradeHistory) ? loaded.card.upgradeHistory : [];
  const next = upgradeHistory.filter((event) => String(event.id) !== String(eventId));
  if (next.length === upgradeHistory.length) {
    return fail('upgrade_not_found', new Error('Không tìm thấy mốc nâng cấp cần xóa.'));
  }
  return updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, { upgradeHistory: next });
}

export const createGameCard = withFreshCatalog(createGameCardUnlocked);
export const updateGameCard = withFreshCatalog(updateGameCardUnlocked);
export const deleteGameCard = withFreshCatalog(deleteGameCardUnlocked);
export const updateGroupFieldsTemplate = withFreshCatalog(updateGroupFieldsTemplateUnlocked);
export const attachGameCardImage = withFreshCatalog(attachGameCardImageUnlocked);
export const detachGameCardImage = withFreshCatalog(detachGameCardImageUnlocked);
export const saveGameCardBuild = withFreshCatalog(saveGameCardBuildUnlocked);
export const deleteGameCardBuild = withFreshCatalog(deleteGameCardBuildUnlocked);
export const setGameCardProgress = withFreshCatalog(setGameCardProgressUnlocked);
export const appendGameCardUpgrade = withFreshCatalog(appendGameCardUpgradeUnlocked);
export const updateGameCardUpgrade = withFreshCatalog(updateGameCardUpgradeUnlocked);
export const deleteGameCardUpgrade = withFreshCatalog(deleteGameCardUpgradeUnlocked);

/**
 * Tạo/sửa nguồn tham khảo trên thẻ. kind=link|search. Không fetch ngoài.
 */
async function saveGameCardReferenceSourceUnlocked(dirHandle, catalog, gameId, groupId, cardId, input = {}) {
  const loaded = await loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId);
  if (!loaded.ok) return loaded;
  const sources = Array.isArray(loaded.card.referenceSources) ? [...loaded.card.referenceSources] : [];
  const requestedId = String(input.id || '').trim();
  if (!requestedId) {
    sources.push({
      id: generateGameEntityId('src'),
      label: input.label,
      url: input.url,
      kind: input.kind || 'link',
      note: input.note || '',
      sortOrder: nextSortOrder(sources),
    });
  } else {
    const index = sources.findIndex((item) => String(item.id) === requestedId);
    if (index < 0) return fail('source_not_found', new Error('Không tìm thấy nguồn trên thẻ.'));
    const current = sources[index];
    sources[index] = {
      ...current,
      id: current.id,
      label: hasOwn(input, 'label') ? input.label : current.label,
      url: hasOwn(input, 'url') ? input.url : current.url,
      kind: hasOwn(input, 'kind') ? input.kind : current.kind,
      note: hasOwn(input, 'note') ? input.note : current.note,
      sortOrder: current.sortOrder,
    };
  }
  const updated = await updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, {
    referenceSources: sources,
  });
  if (!updated.ok) return updated;
  const source = (updated.card.referenceSources || []).find(
    (item) => item.id === (requestedId || sources[sources.length - 1].id)
  );
  return { ...updated, source };
}

async function deleteGameCardReferenceSourceUnlocked(dirHandle, catalog, gameId, groupId, cardId, sourceId) {
  const loaded = await loadCardForRecord(dirHandle, catalog, gameId, groupId, cardId);
  if (!loaded.ok) return loaded;
  const sources = Array.isArray(loaded.card.referenceSources) ? loaded.card.referenceSources : [];
  const next = sources.filter((item) => String(item.id) !== String(sourceId));
  if (next.length === sources.length) {
    return fail('source_not_found', new Error('Không tìm thấy nguồn cần xóa trên thẻ.'));
  }
  return updateGameCardUnlocked(dirHandle, catalog, gameId, groupId, cardId, { referenceSources: next });
}

export const saveGameCardReferenceSource = withFreshCatalog(saveGameCardReferenceSourceUnlocked);
export const deleteGameCardReferenceSource = withFreshCatalog(deleteGameCardReferenceSourceUnlocked);

export const GAME_CARD_LAYOUT = Object.freeze({
  packageFile: 'games/<folderName>/game-package.json',
  cardPath: 'groups[].cards[]',
  note: 'Thẻ nhúng trong package G4; không file thẻ riêng, không index.json.',
});
