/**
 * CRUD metadata Game + nhóm (G4) và hồ sơ tài khoản/căn cứ (G15).
 * Mỗi lần ghi đọc lại catalog trên đĩa trong khóa chung, để snapshot cũ không làm rơi game.
 * accountProfile và referenceSources nằm trên package; không đụng builds/progress/upgradeHistory của thẻ.
 * Không đụng persistence/catalog Truyện.
 * Ai gọi: useGameLibrary.js. Test: gameLibraryOps.test.js.
 */

import { writeGameCatalog } from './gameCatalogStorage.js';
import { withFreshCatalog } from './gameWriteLock.js';
import { allocateUniqueGameFolderName } from './gameFolderName.js';
import { generateGameEntityId } from './gameId.js';
import {
  GAME_DATA_VERSION,
  GAME_PACKAGE_SCHEMA_KIND,
  normalizeGameAccountProfile,
  normalizeGameGroup,
  normalizeGamePackage,
} from './gameSchema.js';
import {
  GAME_PACKAGE_FILE_NAME,
  GAME_PACKAGES_DIR_NAME,
  buildEmptyGamePackage,
  countCardsInGamePackage,
  readGamePackage,
  removeVerifiedEmptyGamePackage,
  writeGamePackage,
} from './gamePackageStorage.js';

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

async function collectDiskFolderNames(dirHandle) {
  const names = new Set();
  try {
    const gamesRoot = await dirHandle.getDirectoryHandle(GAME_PACKAGES_DIR_NAME, { create: false });
    if (gamesRoot && typeof gamesRoot.values === 'function') {
      for await (const entry of gamesRoot.values()) {
        if (entry?.kind === 'directory' && entry.name) names.add(String(entry.name));
      }
    }
  } catch {
    // games/ chưa tồn tại — bình thường khi tạo game đầu.
  }
  return names;
}

function findCatalogGame(catalog, gameId) {
  return (catalog.games || []).find((game) => String(game.id) === String(gameId)) || null;
}

function sortGroups(groups) {
  return [...(groups || [])].sort((a, b) => {
    const order = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    if (order !== 0) return order;
    return String(a.label || '').localeCompare(String(b.label || ''), 'vi');
  });
}

/**
 * Tạo game mới: ghi package hợp lệ trước, rồi cập nhật catalog.
 * Nếu catalog thất bại → không báo thành công (có thể còn package mồ côi trên đĩa).
 */
async function createGameUnlocked(dirHandle, catalog, { title, blurb = '' } = {}) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;

  const trimmedTitle = String(title || '').trim();
  if (!trimmedTitle) {
    return { ok: false, reason: 'invalid_title', error: new Error('Tên game không được để trống.') };
  }

  const id = generateGameEntityId('game');
  const diskNames = await collectDiskFolderNames(dirHandle);
  const catalogNames = (catalog.games || []).map((game) => game.folderName).filter(Boolean);
  const folderName = allocateUniqueGameFolderName(trimmedTitle, [...diskNames, ...catalogNames]);
  const updatedAt = nowIso();

  const pkg = buildEmptyGamePackage({
    id,
    title: trimmedTitle,
    blurb: String(blurb || '').trim(),
    folderName,
  });
  pkg.updatedAt = updatedAt;

  const written = await writeGamePackage(dirHandle, folderName, pkg);
  if (!written.ok) {
    return {
      ok: false,
      reason: written.reason || 'package_write_failed',
      error: written.error || new Error('Ghi package Game thất bại.'),
      errors: written.errors,
    };
  }

  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: [
      ...(catalog.games || []),
      {
        id,
        title: trimmedTitle,
        folderName,
        blurb: String(blurb || '').trim(),
        cover: '',
        updatedAt,
      },
    ],
  };

  const catalogWrite = await writeGameCatalog(dirHandle, nextCatalog);
  if (!catalogWrite.ok) {
    return {
      ok: false,
      reason: catalogWrite.reason || 'catalog_write_failed',
      error:
        catalogWrite.error ||
        new Error(
          `Đã ghi package «${folderName}/${GAME_PACKAGE_FILE_NAME}» nhưng cập nhật catalog thất bại. Không báo thành công.`
        ),
      errors: catalogWrite.errors,
      orphanPackage: { folderName, id },
    };
  }

  return {
    ok: true,
    catalog: catalogWrite.catalog,
    pkg: written.pkg,
    game: catalogWrite.catalog.games.find((game) => game.id === id),
  };
}

/**
 * Đổi title/blurb hiển thị — giữ nguyên id và folderName.
 */
async function updateGameMetadataUnlocked(dirHandle, catalog, gameId, { title, blurb } = {}) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;

  const entry = findCatalogGame(catalog, gameId);
  if (!entry) {
    return { ok: false, reason: 'game_not_found', error: new Error('Không tìm thấy game trong catalog.') };
  }

  const nextTitle = title != null ? String(title).trim() : entry.title;
  if (!nextTitle) {
    return { ok: false, reason: 'invalid_title', error: new Error('Tên game không được để trống.') };
  }
  const nextBlurb = blurb != null ? String(blurb).trim() : entry.blurb || '';
  const updatedAt = nowIso();

  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.reason || 'package_read_failed',
      error: read.error || new Error('Không đọc được package để sửa metadata.'),
      errors: read.errors,
    };
  }
  if (String(read.pkg.id) !== String(entry.id)) {
    return {
      ok: false,
      reason: 'package_id_mismatch',
      error: new Error('Package trên đĩa không khớp id catalog; từ chối sửa.'),
    };
  }

  const nextPkg = {
    ...read.pkg,
    title: nextTitle,
    blurb: nextBlurb,
    folderName: entry.folderName,
    id: entry.id,
    updatedAt,
  };
  const written = await writeGamePackage(dirHandle, entry.folderName, nextPkg);
  if (!written.ok) {
    return {
      ok: false,
      reason: written.reason || 'package_write_failed',
      error: written.error || new Error('Ghi package thất bại.'),
      errors: written.errors,
    };
  }

  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).map((game) =>
      String(game.id) === String(gameId)
        ? {
            ...game,
            title: nextTitle,
            blurb: nextBlurb,
            folderName: entry.folderName,
            id: entry.id,
            updatedAt,
          }
        : game
    ),
  };
  const catalogWrite = await writeGameCatalog(dirHandle, nextCatalog);
  if (!catalogWrite.ok) {
    return {
      ok: false,
      reason: catalogWrite.reason || 'catalog_write_failed',
      error:
        catalogWrite.error ||
        new Error('Đã ghi package nhưng cập nhật catalog thất bại. Không báo thành công.'),
      errors: catalogWrite.errors,
    };
  }

  return { ok: true, catalog: catalogWrite.catalog, pkg: written.pkg };
}

/**
 * Xóa game chỉ khi package xác minh được và không còn thẻ.
 * Không xóa đệ quy thư mục chưa xác minh là package Game.
 */
async function deleteGameUnlocked(dirHandle, catalog, gameId) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;

  const entry = findCatalogGame(catalog, gameId);
  if (!entry) {
    return { ok: false, reason: 'game_not_found', error: new Error('Không tìm thấy game trong catalog.') };
  }
  if (!entry.folderName) {
    return {
      ok: false,
      reason: 'missing_folder_name',
      error: new Error('Game thiếu folderName; từ chối xóa để tránh thao tác sai thư mục.'),
    };
  }

  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) {
    return {
      ok: false,
      reason: 'delete_deferred_unverified',
      error: new Error(
        'Chưa xác minh được package Game hợp lệ trên đĩa; hoãn xóa game (không xóa đệ quy thư mục chưa xác minh).'
      ),
      errors: read.errors,
    };
  }
  if (String(read.pkg.id) !== String(entry.id)) {
    return {
      ok: false,
      reason: 'package_id_mismatch',
      error: new Error('Package không khớp id catalog; từ chối xóa.'),
    };
  }
  if (countCardsInGamePackage(read.pkg) > 0) {
    return {
      ok: false,
      reason: 'package_not_empty',
      error: new Error('Game còn thẻ/dữ liệu; từ chối xóa trong bước này.'),
    };
  }

  // Catalog trước để không còn tham chiếu tới package sắp xóa.
  const updatedAt = nowIso();
  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).filter((game) => String(game.id) !== String(gameId)),
  };
  const catalogWrite = await writeGameCatalog(dirHandle, nextCatalog);
  if (!catalogWrite.ok) {
    return {
      ok: false,
      reason: catalogWrite.reason || 'catalog_write_failed',
      error: catalogWrite.error || new Error('Không cập nhật được catalog trước khi xóa package.'),
      errors: catalogWrite.errors,
    };
  }

  const removed = await removeVerifiedEmptyGamePackage(dirHandle, {
    folderName: entry.folderName,
    gameId: entry.id,
  });
  if (!removed.ok) {
    return {
      ok: false,
      reason: removed.reason || 'package_remove_failed',
      error:
        removed.error ||
        new Error(
          'Đã gỡ game khỏi catalog nhưng không xóa được thư mục package. Không còn tham chiếu catalog hỏng.'
        ),
      catalog: catalogWrite.catalog,
      partial: true,
    };
  }

  return { ok: true, catalog: catalogWrite.catalog };
}

export async function loadGamePackageForCatalogEntry(dirHandle, catalog, gameId) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) {
    return { ok: false, reason: 'game_not_found', error: new Error('Không tìm thấy game trong catalog.') };
  }
  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) return read;
  if (String(read.pkg.id) !== String(entry.id)) {
    return {
      ok: false,
      reason: 'package_id_mismatch',
      error: new Error('Package id không khớp catalog.'),
    };
  }
  return { ok: true, pkg: read.pkg, entry, groups: sortGroups(read.pkg.groups) };
}

/**
 * Thêm nhóm dữ liệu; id ổn định; sortOrder = max + 1.
 */
async function createGroupUnlocked(dirHandle, catalog, gameId, { label } = {}) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) {
    return { ok: false, reason: 'game_not_found', error: new Error('Không tìm thấy game trong catalog.') };
  }
  const trimmedLabel = String(label || '').trim();
  if (!trimmedLabel) {
    return { ok: false, reason: 'invalid_label', error: new Error('Tên nhóm không được để trống.') };
  }

  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.reason || 'package_read_failed',
      error: read.error || new Error('Không đọc được package.'),
      errors: read.errors,
    };
  }

  const groups = Array.isArray(read.pkg.groups) ? [...read.pkg.groups] : [];
  const maxOrder = groups.reduce((max, group) => Math.max(max, Number(group.sortOrder) || 0), -1);
  const groupId = generateGameEntityId('grp');
  const groupNorm = normalizeGameGroup({
    id: groupId,
    label: trimmedLabel,
    sortOrder: maxOrder + 1,
    fieldsTemplate: [],
  });
  if (!groupNorm.ok || !groupNorm.value) {
    return { ok: false, reason: 'invalid_group', errors: groupNorm.errors };
  }

  const updatedAt = nowIso();
  const nextPkg = {
    ...read.pkg,
    updatedAt,
    groups: [...groups, groupNorm.value],
  };
  const written = await writeGamePackage(dirHandle, entry.folderName, nextPkg);
  if (!written.ok) {
    return {
      ok: false,
      reason: written.reason || 'package_write_failed',
      error: written.error || new Error('Ghi package thất bại.'),
      errors: written.errors,
    };
  }

  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).map((game) =>
      String(game.id) === String(gameId) ? { ...game, updatedAt } : game
    ),
  };
  const catalogWrite = await writeGameCatalog(dirHandle, nextCatalog);
  if (!catalogWrite.ok) {
    return {
      ok: false,
      reason: catalogWrite.reason || 'catalog_write_failed',
      error:
        catalogWrite.error ||
        new Error('Đã ghi nhóm vào package nhưng cập nhật catalog thất bại. Không báo thành công.'),
      errors: catalogWrite.errors,
    };
  }

  return {
    ok: true,
    catalog: catalogWrite.catalog,
    pkg: written.pkg,
    group: groupNorm.value,
  };
}

/** Đổi label nhóm — giữ nguyên group id. */
async function renameGroupUnlocked(dirHandle, catalog, gameId, groupId, { label } = {}) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) {
    return { ok: false, reason: 'game_not_found', error: new Error('Không tìm thấy game trong catalog.') };
  }
  const trimmedLabel = String(label || '').trim();
  if (!trimmedLabel) {
    return { ok: false, reason: 'invalid_label', error: new Error('Tên nhóm không được để trống.') };
  }

  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.reason || 'package_read_failed',
      error: read.error || new Error('Không đọc được package.'),
      errors: read.errors,
    };
  }

  const groups = Array.isArray(read.pkg.groups) ? [...read.pkg.groups] : [];
  const index = groups.findIndex((group) => String(group.id) === String(groupId));
  if (index < 0) {
    return { ok: false, reason: 'group_not_found', error: new Error('Không tìm thấy nhóm.') };
  }
  const previousId = groups[index].id;
  groups[index] = { ...groups[index], label: trimmedLabel, id: previousId };

  const updatedAt = nowIso();
  const written = await writeGamePackage(dirHandle, entry.folderName, {
    ...read.pkg,
    updatedAt,
    groups,
  });
  if (!written.ok) {
    return {
      ok: false,
      reason: written.reason || 'package_write_failed',
      error: written.error || new Error('Ghi package thất bại.'),
      errors: written.errors,
    };
  }

  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).map((game) =>
      String(game.id) === String(gameId) ? { ...game, updatedAt } : game
    ),
  };
  const catalogWrite = await writeGameCatalog(dirHandle, nextCatalog);
  if (!catalogWrite.ok) {
    return {
      ok: false,
      reason: catalogWrite.reason || 'catalog_write_failed',
      error: catalogWrite.error || new Error('Cập nhật catalog thất bại sau khi đổi tên nhóm.'),
      errors: catalogWrite.errors,
    };
  }

  return { ok: true, catalog: catalogWrite.catalog, pkg: written.pkg };
}

/**
 * Sắp xếp nhóm theo mảng groupIds (thứ tự mới).
 * Chỉ đổi sortOrder; giữ nguyên id.
 */
async function reorderGroupsUnlocked(dirHandle, catalog, gameId, orderedGroupIds) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) {
    return { ok: false, reason: 'game_not_found', error: new Error('Không tìm thấy game trong catalog.') };
  }
  if (!Array.isArray(orderedGroupIds) || orderedGroupIds.length === 0) {
    return { ok: false, reason: 'invalid_order', error: new Error('Danh sách thứ tự nhóm không hợp lệ.') };
  }

  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) {
    return {
      ok: false,
      reason: read.reason || 'package_read_failed',
      error: read.error || new Error('Không đọc được package.'),
      errors: read.errors,
    };
  }

  const byId = new Map((read.pkg.groups || []).map((group) => [String(group.id), group]));
  if (orderedGroupIds.length !== byId.size) {
    return {
      ok: false,
      reason: 'order_mismatch',
      error: new Error('Danh sách sắp xếp không khớp số nhóm hiện có.'),
    };
  }
  const nextGroups = [];
  for (let i = 0; i < orderedGroupIds.length; i += 1) {
    const id = String(orderedGroupIds[i]);
    const group = byId.get(id);
    if (!group) {
      return { ok: false, reason: 'group_not_found', error: new Error(`Thiếu nhóm «${id}» khi sắp xếp.`) };
    }
    nextGroups.push({ ...group, id: group.id, sortOrder: i });
    byId.delete(id);
  }
  if (byId.size > 0) {
    return { ok: false, reason: 'order_incomplete', error: new Error('Thứ tự mới bỏ sót nhóm.') };
  }

  const updatedAt = nowIso();
  const written = await writeGamePackage(dirHandle, entry.folderName, {
    ...read.pkg,
    updatedAt,
    groups: nextGroups,
  });
  if (!written.ok) {
    return {
      ok: false,
      reason: written.reason || 'package_write_failed',
      error: written.error || new Error('Ghi package thất bại.'),
      errors: written.errors,
    };
  }

  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).map((game) =>
      String(game.id) === String(gameId) ? { ...game, updatedAt } : game
    ),
  };
  const catalogWrite = await writeGameCatalog(dirHandle, nextCatalog);
  if (!catalogWrite.ok) {
    return {
      ok: false,
      reason: catalogWrite.reason || 'catalog_write_failed',
      error: catalogWrite.error || new Error('Cập nhật catalog thất bại sau khi sắp xếp nhóm.'),
      errors: catalogWrite.errors,
    };
  }

  return { ok: true, catalog: catalogWrite.catalog, pkg: written.pkg };
}

/**
 * Xóa nhóm. Nếu có thẻ/dữ liệu hoặc không đọc được → từ chối an toàn (không xóa đệ quy).
 */
async function deleteGroupUnlocked(dirHandle, catalog, gameId, groupId) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) {
    return { ok: false, reason: 'game_not_found', error: new Error('Không tìm thấy game trong catalog.') };
  }

  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) {
    return {
      ok: false,
      reason: 'delete_blocked_unreadable',
      error: new Error('Không đọc được package; từ chối xóa nhóm.'),
      errors: read.errors,
    };
  }

  const groups = Array.isArray(read.pkg.groups) ? [...read.pkg.groups] : [];
  const index = groups.findIndex((group) => String(group.id) === String(groupId));
  if (index < 0) {
    return { ok: false, reason: 'group_not_found', error: new Error('Không tìm thấy nhóm.') };
  }
  const target = groups[index];
  if (Array.isArray(target.cards) && target.cards.length > 0) {
    return {
      ok: false,
      reason: 'group_not_empty',
      error: new Error('Nhóm còn thẻ/dữ liệu; từ chối xóa an toàn trong bước này.'),
    };
  }

  groups.splice(index, 1);
  const updatedAt = nowIso();
  const written = await writeGamePackage(dirHandle, entry.folderName, {
    ...read.pkg,
    updatedAt,
    groups,
  });
  if (!written.ok) {
    return {
      ok: false,
      reason: written.reason || 'package_write_failed',
      error: written.error || new Error('Ghi package thất bại.'),
      errors: written.errors,
    };
  }

  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).map((game) =>
      String(game.id) === String(gameId) ? { ...game, updatedAt } : game
    ),
  };
  const catalogWrite = await writeGameCatalog(dirHandle, nextCatalog);
  if (!catalogWrite.ok) {
    return {
      ok: false,
      reason: catalogWrite.reason || 'catalog_write_failed',
      error: catalogWrite.error || new Error('Cập nhật catalog thất bại sau khi xóa nhóm.'),
      errors: catalogWrite.errors,
    };
  }

  return { ok: true, catalog: catalogWrite.catalog, pkg: written.pkg };
}

function fail(reason, error, extra = {}) {
  return { ok: false, reason, error, ...extra };
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

function formatSchemaErrors(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return 'Hồ sơ căn cứ không hợp lệ.';
  return errors
    .slice(0, 4)
    .map((item) => item.message || item.code)
    .join(' ');
}

async function loadVerifiedPackageEntry(dirHandle, catalog, gameId) {
  const gate = requireConnected(dirHandle, catalog);
  if (!gate.ok) return gate;
  const entry = findCatalogGame(catalog, gameId);
  if (!entry) return fail('game_not_found', new Error('Không tìm thấy game trong catalog.'));
  const read = await readGamePackage(dirHandle, entry.folderName);
  if (!read.ok) {
    return fail(
      read.reason || 'package_read_failed',
      read.error || new Error('Không đọc được package. Không ghi đè dữ liệu.'),
      { errors: read.errors }
    );
  }
  if (String(read.pkg.id) !== String(entry.id)) {
    return fail('package_id_mismatch', new Error('Package không khớp id catalog; từ chối ghi hồ sơ.'));
  }
  return { ok: true, entry, pkg: read.pkg };
}

async function writeAccountProfile(dirHandle, catalog, gameId, nextProfile) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const probe = normalizeGameAccountProfile(nextProfile);
  if (!probe.ok || !probe.value) {
    return fail('invalid_account_profile', new Error(formatSchemaErrors(probe.errors)), {
      errors: probe.errors,
    });
  }
  const updatedAt = nowIso();
  const written = await writeGamePackage(dirHandle, loaded.entry.folderName, {
    ...loaded.pkg,
    accountProfile: probe.value,
    updatedAt,
  });
  if (!written.ok) {
    return fail(
      written.reason || 'package_write_failed',
      written.error || new Error('Ghi hồ sơ căn cứ thất bại.'),
      { errors: written.errors }
    );
  }
  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).map((game) =>
      String(game.id) === String(gameId) ? { ...game, updatedAt } : game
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
  return { ok: true, catalog: catalogWrite.catalog, pkg: written.pkg, accountProfile: probe.value };
}

function currentAccountProfile(pkg) {
  const profile = pkg?.accountProfile;
  if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
    return {
      basics: { ...(profile.basics || {}) },
      nextRequirements: Array.isArray(profile.nextRequirements) ? [...profile.nextRequirements] : [],
      upgradeHistory: Array.isArray(profile.upgradeHistory) ? [...profile.upgradeHistory] : [],
    };
  }
  return { basics: {}, nextRequirements: [], upgradeHistory: [] };
}

/**
 * Ghi đè map thông tin cơ bản. Không đụng điều kiện, lịch sử căn cứ hay thẻ.
 */
async function setGameAccountBasicsUnlocked(dirHandle, catalog, gameId, basics = {}) {
  if (basics == null || typeof basics !== 'object' || Array.isArray(basics)) {
    return fail('invalid_basics', new Error('Thông tin cơ bản phải là object khóa-giá trị.'));
  }
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const profile = currentAccountProfile(loaded.pkg);
  profile.basics = basics;
  return writeAccountProfile(dirHandle, catalog, gameId, profile);
}

/**
 * Tạo hoặc sửa một điều kiện nâng cấp kế tiếp. Thiếu id là tạo mới.
 */
async function saveGameAccountRequirementUnlocked(dirHandle, catalog, gameId, input = {}) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const profile = currentAccountProfile(loaded.pkg);
  const requirements = [...profile.nextRequirements];
  const requestedId = String(input.id || '').trim();
  if (!requestedId) {
    const maxOrder = requirements.reduce((max, item) => Math.max(max, Number(item?.sortOrder) || 0), 0);
    requirements.push({
      id: generateGameEntityId('req'),
      label: input.label,
      note: input.note || '',
      met: Boolean(input.met),
      sortOrder: maxOrder + 10,
    });
  } else {
    const index = requirements.findIndex((item) => String(item.id) === requestedId);
    if (index < 0) return fail('requirement_not_found', new Error('Không tìm thấy điều kiện cần sửa.'));
    const current = requirements[index];
    requirements[index] = {
      ...current,
      id: current.id,
      label: hasOwn(input, 'label') ? input.label : current.label,
      note: hasOwn(input, 'note') ? input.note : current.note,
      met: hasOwn(input, 'met') ? Boolean(input.met) : current.met,
      sortOrder: current.sortOrder,
    };
  }
  profile.nextRequirements = requirements;
  const written = await writeAccountProfile(dirHandle, catalog, gameId, profile);
  if (!written.ok) return written;
  const requirement = (written.accountProfile.nextRequirements || []).find(
    (item) => item.id === (requestedId || requirements[requirements.length - 1].id)
  );
  return { ...written, requirement };
}

async function deleteGameAccountRequirementUnlocked(dirHandle, catalog, gameId, requirementId) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const profile = currentAccountProfile(loaded.pkg);
  const next = profile.nextRequirements.filter((item) => String(item.id) !== String(requirementId));
  if (next.length === profile.nextRequirements.length) {
    return fail('requirement_not_found', new Error('Không tìm thấy điều kiện cần xóa.'));
  }
  profile.nextRequirements = next;
  return writeAccountProfile(dirHandle, catalog, gameId, profile);
}

/**
 * Thêm mốc nâng cấp tổng thể của căn cứ. Không đọc thẻ và không sinh từ giá trị hiện tại.
 */
async function appendGameAccountUpgradeUnlocked(dirHandle, catalog, gameId, input = {}) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const profile = currentAccountProfile(loaded.pkg);
  const event = {
    id: generateGameEntityId('aup'),
    at: input.at,
    fromLabel: input.fromLabel || '',
    toLabel: input.toLabel || '',
    requirementsNote: input.requirementsNote || '',
    changes: input.changes || {},
    note: input.note || '',
  };
  profile.upgradeHistory = [...profile.upgradeHistory, event];
  const written = await writeAccountProfile(dirHandle, catalog, gameId, profile);
  if (!written.ok) return written;
  return {
    ...written,
    event: (written.accountProfile.upgradeHistory || []).find((item) => item.id === event.id),
  };
}

async function updateGameAccountUpgradeUnlocked(dirHandle, catalog, gameId, eventId, input = {}) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const profile = currentAccountProfile(loaded.pkg);
  const history = [...profile.upgradeHistory];
  const index = history.findIndex((event) => String(event.id) === String(eventId));
  if (index < 0) return fail('upgrade_not_found', new Error('Không tìm thấy mốc căn cứ cần sửa.'));
  const current = history[index];
  history[index] = {
    ...current,
    id: current.id,
    at: hasOwn(input, 'at') ? input.at : current.at,
    fromLabel: hasOwn(input, 'fromLabel') ? input.fromLabel : current.fromLabel,
    toLabel: hasOwn(input, 'toLabel') ? input.toLabel : current.toLabel,
    requirementsNote: hasOwn(input, 'requirementsNote')
      ? input.requirementsNote
      : current.requirementsNote,
    changes: hasOwn(input, 'changes') ? input.changes : current.changes,
    note: hasOwn(input, 'note') ? input.note : current.note,
  };
  profile.upgradeHistory = history;
  return writeAccountProfile(dirHandle, catalog, gameId, profile);
}

async function deleteGameAccountUpgradeUnlocked(dirHandle, catalog, gameId, eventId) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const profile = currentAccountProfile(loaded.pkg);
  const next = profile.upgradeHistory.filter((event) => String(event.id) !== String(eventId));
  if (next.length === profile.upgradeHistory.length) {
    return fail('upgrade_not_found', new Error('Không tìm thấy mốc căn cứ cần xóa.'));
  }
  profile.upgradeHistory = next;
  return writeAccountProfile(dirHandle, catalog, gameId, profile);
}

export const createGame = withFreshCatalog(createGameUnlocked);
export const updateGameMetadata = withFreshCatalog(updateGameMetadataUnlocked);
export const deleteGame = withFreshCatalog(deleteGameUnlocked);
export const createGroup = withFreshCatalog(createGroupUnlocked);
export const renameGroup = withFreshCatalog(renameGroupUnlocked);
export const reorderGroups = withFreshCatalog(reorderGroupsUnlocked);
export const deleteGroup = withFreshCatalog(deleteGroupUnlocked);
export const setGameAccountBasics = withFreshCatalog(setGameAccountBasicsUnlocked);
export const saveGameAccountRequirement = withFreshCatalog(saveGameAccountRequirementUnlocked);
export const deleteGameAccountRequirement = withFreshCatalog(deleteGameAccountRequirementUnlocked);
export const appendGameAccountUpgrade = withFreshCatalog(appendGameAccountUpgradeUnlocked);
export const updateGameAccountUpgrade = withFreshCatalog(updateGameAccountUpgradeUnlocked);
export const deleteGameAccountUpgrade = withFreshCatalog(deleteGameAccountUpgradeUnlocked);

async function writePackageReferenceSources(dirHandle, catalog, gameId, referenceSources) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const probe = normalizeGamePackage({
    ...loaded.pkg,
    referenceSources,
  });
  if (!probe.ok || !probe.value) {
    return fail('invalid_reference_sources', new Error(formatSchemaErrors(probe.errors)), {
      errors: probe.errors,
    });
  }
  const updatedAt = nowIso();
  const written = await writeGamePackage(dirHandle, loaded.entry.folderName, {
    ...probe.value,
    updatedAt,
  });
  if (!written.ok) {
    return fail(
      written.reason || 'package_write_failed',
      written.error || new Error('Ghi nguồn tham khảo thất bại.'),
      { errors: written.errors }
    );
  }
  const nextCatalog = {
    ...catalog,
    updatedAt,
    games: (catalog.games || []).map((game) =>
      String(game.id) === String(gameId) ? { ...game, updatedAt } : game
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
  return {
    ok: true,
    catalog: catalogWrite.catalog,
    pkg: written.pkg,
    referenceSources: written.pkg.referenceSources || [],
  };
}

async function saveGameReferenceSourceUnlocked(dirHandle, catalog, gameId, input = {}) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const sources = Array.isArray(loaded.pkg.referenceSources) ? [...loaded.pkg.referenceSources] : [];
  const requestedId = String(input.id || '').trim();
  if (!requestedId) {
    sources.push({
      id: generateGameEntityId('src'),
      label: input.label,
      url: input.url,
      kind: input.kind || 'link',
      note: input.note || '',
      sortOrder: sources.reduce((max, item) => Math.max(max, Number(item?.sortOrder) || 0), 0) + 10,
    });
  } else {
    const index = sources.findIndex((item) => String(item.id) === requestedId);
    if (index < 0) return fail('source_not_found', new Error('Không tìm thấy nguồn của game.'));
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
  const written = await writePackageReferenceSources(dirHandle, catalog, gameId, sources);
  if (!written.ok) return written;
  const source = (written.referenceSources || []).find(
    (item) => item.id === (requestedId || sources[sources.length - 1].id)
  );
  return { ...written, source };
}

async function deleteGameReferenceSourceUnlocked(dirHandle, catalog, gameId, sourceId) {
  const loaded = await loadVerifiedPackageEntry(dirHandle, catalog, gameId);
  if (!loaded.ok) return loaded;
  const sources = Array.isArray(loaded.pkg.referenceSources) ? loaded.pkg.referenceSources : [];
  const next = sources.filter((item) => String(item.id) !== String(sourceId));
  if (next.length === sources.length) {
    return fail('source_not_found', new Error('Không tìm thấy nguồn cần xóa.'));
  }
  return writePackageReferenceSources(dirHandle, catalog, gameId, next);
}

export const saveGameReferenceSource = withFreshCatalog(saveGameReferenceSourceUnlocked);
export const deleteGameReferenceSource = withFreshCatalog(deleteGameReferenceSourceUnlocked);

export const GAME_LIBRARY_LAYOUT = Object.freeze({
  catalogFile: 'game-catalog.json',
  packagesDir: GAME_PACKAGES_DIR_NAME,
  packageFile: GAME_PACKAGE_FILE_NAME,
  packagePathPattern: `${GAME_PACKAGES_DIR_NAME}/<folderName>/${GAME_PACKAGE_FILE_NAME}`,
  schemaKindPackage: GAME_PACKAGE_SCHEMA_KIND,
  dataVersion: GAME_DATA_VERSION,
});

export function assertNormalizedPackage(pkg) {
  return normalizeGamePackage(pkg);
}
