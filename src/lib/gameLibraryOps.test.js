import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAME_CATALOG_FILE_NAME, buildEmptyGameCatalog, readGameCatalog, writeGameCatalog } from './gameCatalogStorage.js';
import { createNestedMemoryDirectory } from './gameNestedFsMock.js';
import {
  GAME_LIBRARY_LAYOUT,
  appendGameAccountUpgrade,
  createGame,
  createGroup,
  deleteGame,
  deleteGameAccountRequirement,
  deleteGameAccountUpgrade,
  deleteGameReferenceSource,
  deleteGroup,
  renameGroup,
  reorderGroups,
  saveGameAccountRequirement,
  saveGameReferenceSource,
  setGameAccountBasics,
  updateGameAccountUpgrade,
  updateGameMetadata,
} from './gameLibraryOps.js';
import { createGameCard, saveGameCardReferenceSource } from './gameCardOps.js';
import { GAME_PACKAGE_FILE_NAME, GAME_PACKAGES_DIR_NAME, readGamePackage } from './gamePackageStorage.js';

async function seededRoot() {
  const root = createNestedMemoryDirectory();
  const catalog = buildEmptyGameCatalog();
  const written = await writeGameCatalog(root, catalog);
  expect(written.ok).toBe(true);
  return { root, catalog: written.catalog };
}

describe('gameLibraryOps', () => {
  it('documents layout and never references Story index.json paths', () => {
    const source = readFileSync(path.resolve('src/lib/gameLibraryOps.js'), 'utf8');
    expect(source).not.toMatch(/['"]index\.json['"]|useAppPersistence|directoryHandleStore|tangthu_/);
    expect(GAME_LIBRARY_LAYOUT.catalogFile).toBe(GAME_CATALOG_FILE_NAME);
    expect(GAME_LIBRARY_LAYOUT.packagePathPattern).toBe(
      `${GAME_PACKAGES_DIR_NAME}/<folderName>/${GAME_PACKAGE_FILE_NAME}`
    );
    expect(GAME_LIBRARY_LAYOUT.packagePathPattern).not.toContain('index.json');
  });

  it('creates a game in catalog and a valid package on disk', async () => {
    const { root, catalog } = await seededRoot();
    const result = await createGame(root, catalog, { title: 'Đấu Trường', blurb: 'Mô tả' });
    expect(result.ok).toBe(true);
    expect(result.game.id).toBeTruthy();
    expect(result.game.folderName).toBeTruthy();
    expect(result.game.id).not.toBe(result.game.folderName);
    expect(result.catalog.games).toHaveLength(1);

    const pkgRead = await readGamePackage(root, result.game.folderName);
    expect(pkgRead.ok).toBe(true);
    expect(pkgRead.pkg.schemaKind).toBe('ttc-game-package');
    expect(pkgRead.pkg.title).toBe('Đấu Trường');
    expect(root.files.has('index.json')).toBe(false);
  });

  it('keeps separate id/folderName when display titles collide', async () => {
    const { root, catalog } = await seededRoot();
    const first = await createGame(root, catalog, { title: 'Arena' });
    const second = await createGame(root, first.catalog, { title: 'Arena' });
    expect(second.ok).toBe(true);
    expect(second.game.id).not.toBe(first.game.id);
    expect(second.game.folderName).not.toBe(first.game.folderName);
  });

  it('updates title without changing id or folderName', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'Cũ', blurb: 'a' });
    const updated = await updateGameMetadata(root, created.catalog, created.game.id, {
      title: 'Mới',
      blurb: 'b',
    });
    expect(updated.ok).toBe(true);
    const entry = updated.catalog.games[0];
    expect(entry.id).toBe(created.game.id);
    expect(entry.folderName).toBe(created.game.folderName);
    expect(entry.title).toBe('Mới');
    expect(updated.pkg.folderName).toBe(created.game.folderName);
    expect(updated.pkg.id).toBe(created.game.id);
  });

  it('creates groups with stable ids; rename/reorder keep ids', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'G' });
    const g1 = await createGroup(root, created.catalog, created.game.id, { label: 'Nhân vật' });
    const g2 = await createGroup(root, g1.catalog, created.game.id, { label: 'Vật phẩm' });
    expect(g1.group.id).toBeTruthy();
    expect(g2.group.id).not.toBe(g1.group.id);

    const renamed = await renameGroup(root, g2.catalog, created.game.id, g1.group.id, {
      label: 'Heroes',
    });
    expect(renamed.ok).toBe(true);
    const renamedGroup = renamed.pkg.groups.find((group) => group.id === g1.group.id);
    expect(renamedGroup.label).toBe('Heroes');
    expect(renamedGroup.id).toBe(g1.group.id);

    const reordered = await reorderGroups(root, renamed.catalog, created.game.id, [
      g2.group.id,
      g1.group.id,
    ]);
    expect(reordered.ok).toBe(true);
    expect(reordered.pkg.groups.find((group) => group.id === g2.group.id).sortOrder).toBe(0);
    expect(reordered.pkg.groups.find((group) => group.id === g1.group.id).sortOrder).toBe(1);
    expect(reordered.pkg.groups.find((group) => group.id === g1.group.id).id).toBe(g1.group.id);
  });

  it('does not report success or leave catalog pointing at missing package when catalog write fails', async () => {
    const { root, catalog } = await seededRoot();
    const originalGetFileHandle = root.getFileHandle.bind(root);
    root.getFileHandle = async (name, options) => {
      const handle = await originalGetFileHandle(name, options);
      if (name === GAME_CATALOG_FILE_NAME) {
        return {
          ...handle,
          async createWritable() {
            throw new Error('catalog write boom');
          },
        };
      }
      return handle;
    };

    const result = await createGame(root, catalog, { title: 'Fail Catalog' });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('write_failed');
    expect(result.orphanPackage?.folderName).toBeTruthy();
    // Catalog trên đĩa vẫn rỗng games (seed); không thêm tham chiếu hỏng.
    const catalogText = root.files.get(GAME_CATALOG_FILE_NAME);
    const parsed = JSON.parse(catalogText);
    expect(parsed.games || []).toHaveLength(0);
    // Package có thể đã ghi (mồ côi) — không được báo thành công.
    const gamesDir = root.dirs.get(GAME_PACKAGES_DIR_NAME);
    expect(gamesDir?.dirs.has(result.orphanPackage.folderName)).toBe(true);
  });

  it('refuses to write without connected catalog/directory', async () => {
    const noDir = await createGame(null, buildEmptyGameCatalog(), { title: 'X' });
    expect(noDir.ok).toBe(false);
    expect(noDir.reason).toBe('no_directory');

    const root = createNestedMemoryDirectory();
    const noCatalog = await createGame(root, null, { title: 'X' });
    expect(noCatalog.ok).toBe(false);
    expect(noCatalog.reason).toBe('no_catalog');
  });

  it('blocks deleting a group that still has cards', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'G' });
    const withGroup = await createGroup(root, created.catalog, created.game.id, { label: 'A' });
    const folderName = created.game.folderName;
    const pkgRead = await readGamePackage(root, folderName);
    const poisoned = {
      ...pkgRead.pkg,
      groups: pkgRead.pkg.groups.map((group) =>
        group.id === withGroup.group.id
          ? {
              ...group,
              cards: [
                {
                  id: 'card_1',
                  name: 'X',
                  groupId: group.id,
                  tags: [],
                  aliases: [],
                  images: [],
                  notes: '',
                  dynamicData: {},
                  levels: [],
                },
              ],
            }
          : group
      ),
    };
    const gamesDir = root.dirs.get(GAME_PACKAGES_DIR_NAME);
    const folder = gamesDir.dirs.get(folderName);
    folder.files.set(GAME_PACKAGE_FILE_NAME, `${JSON.stringify(poisoned, null, 2)}\n`);

    const deleted = await deleteGroup(root, withGroup.catalog, created.game.id, withGroup.group.id);
    expect(deleted.ok).toBe(false);
    expect(deleted.reason).toBe('group_not_empty');
  });

  it('deletes empty verified games and refuses unverified recursive deletes', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'Xóa được' });
    const removed = await deleteGame(root, created.catalog, created.game.id);
    expect(removed.ok).toBe(true);
    expect(removed.catalog.games).toHaveLength(0);

    const danglingCatalog = {
      ...removed.catalog,
      games: [
        {
          id: 'missing_game',
          title: 'Ghost',
          folderName: 'ghost-folder',
          blurb: '',
          cover: '',
          updatedAt: '',
        },
      ],
    };
    const persisted = await writeGameCatalog(root, danglingCatalog);
    expect(persisted.ok).toBe(true);
    const deferred = await deleteGame(root, persisted.catalog, 'missing_game');
    expect(deferred.ok).toBe(false);
    expect(deferred.reason).toBe('delete_deferred_unverified');
    expect(root.dirs.get(GAME_PACKAGES_DIR_NAME).dirs.has('ghost-folder')).toBe(false);
    const live = await readGameCatalog(root);
    expect(live.catalog.games.map((game) => game.id)).toEqual(['missing_game']);
  });

  it('keeps both games when two creates share one stale catalog snapshot', async () => {
    const { root, catalog } = await seededRoot();
    const [first, second] = await Promise.all([
      createGame(root, catalog, { title: 'Alpha' }),
      createGame(root, catalog, { title: 'Beta' }),
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    const live = await readGameCatalog(root);
    expect(live.ok).toBe(true);
    expect(live.catalog.games.map((game) => game.title).sort()).toEqual(['Alpha', 'Beta']);
  });

  it('stores account profile without rewriting card records', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'Arena' });
    const grouped = await createGroup(root, created.catalog, created.game.id, { label: 'Nhân vật' });
    const carded = await createGameCard(root, grouped.catalog, created.game.id, grouped.group.id, {
      name: 'Cung',
      levels: [{ id: 'lv1', label: '1', stats: { dps: 3 } }],
      upgradeHistory: [{ id: 'upg_card', at: '2026-01-01T00:00:00.000Z', note: 'của thẻ' }],
    });
    const basics = await setGameAccountBasics(root, carded.catalog, created.game.id, {
      playerTag: '#XYZ',
      townHall: 10,
    });
    expect(basics.ok).toBe(true);
    const req = await saveGameAccountRequirement(root, basics.catalog, created.game.id, {
      label: 'Mở tường 10',
      note: 'ưu tiên',
    });
    expect(req.ok).toBe(true);
    const upgraded = await appendGameAccountUpgrade(root, req.catalog, created.game.id, {
      at: '2026-11-01T00:00:00.000Z',
      fromLabel: '9',
      toLabel: '10',
      requirementsNote: 'đủ lab',
      changes: { builderHut: 1 },
      note: 'nâng nhà chính',
    });
    expect(upgraded.ok).toBe(true);
    const pkg = await readGamePackage(root, created.game.folderName);
    expect(pkg.pkg.accountProfile.basics).toEqual({ playerTag: '#XYZ', townHall: 10 });
    expect(pkg.pkg.accountProfile.nextRequirements[0].label).toBe('Mở tường 10');
    expect(pkg.pkg.accountProfile.upgradeHistory[0].note).toBe('nâng nhà chính');
    const card = pkg.pkg.groups[0].cards[0];
    expect(card.upgradeHistory[0].note).toBe('của thẻ');
    expect(card.levels[0].stats).toEqual({ dps: 3 });
    expect(card.builds || []).toEqual([]);

    const renamedReq = await saveGameAccountRequirement(root, upgraded.catalog, created.game.id, {
      id: req.requirement.id,
      label: 'Mở tường 11',
    });
    expect(renamedReq.accountProfile.nextRequirements[0].note).toBe('ưu tiên');
    const revised = await updateGameAccountUpgrade(
      root,
      renamedReq.catalog,
      created.game.id,
      upgraded.event.id,
      { note: 'đã sửa' }
    );
    expect(revised.accountProfile.upgradeHistory[0].toLabel).toBe('10');
    expect(revised.accountProfile.upgradeHistory[0].note).toBe('đã sửa');
    const removedReq = await deleteGameAccountRequirement(
      root,
      revised.catalog,
      created.game.id,
      req.requirement.id
    );
    expect(removedReq.accountProfile.nextRequirements).toEqual([]);
    const removedEvent = await deleteGameAccountUpgrade(
      root,
      removedReq.catalog,
      created.game.id,
      upgraded.event.id
    );
    expect(removedEvent.accountProfile.upgradeHistory).toEqual([]);
    expect(removedEvent.pkg.groups[0].cards[0].upgradeHistory[0].id).toBe('upg_card');
  });

  it('keeps both account upgrades when two appends share one stale catalog', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'Arena' });
    const [first, second] = await Promise.all([
      appendGameAccountUpgrade(root, created.catalog, created.game.id, {
        at: '2026-11-01T00:00:00.000Z',
        note: 'lần một',
      }),
      appendGameAccountUpgrade(root, created.catalog, created.game.id, {
        at: '2026-11-02T00:00:00.000Z',
        note: 'lần hai',
      }),
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    const pkg = await readGamePackage(root, created.game.folderName);
    expect(pkg.pkg.accountProfile.upgradeHistory.map((event) => event.note).sort()).toEqual([
      'lần hai',
      'lần một',
    ]);
  });

  it('keeps account profile inside its own game', async () => {
    const { root, catalog } = await seededRoot();
    const first = await createGame(root, catalog, { title: 'Arena' });
    const saved = await setGameAccountBasics(root, first.catalog, first.game.id, { base: 'A' });
    const second = await createGame(root, saved.catalog, { title: 'Beach' });
    const arena = await readGamePackage(root, first.game.folderName);
    const beach = await readGamePackage(root, second.game.folderName);
    expect(arena.pkg.accountProfile.basics).toEqual({ base: 'A' });
    expect(beach.pkg.accountProfile.basics).toEqual({});
  });

  it('stores game and card reference sources without mixing them', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'Arena' });
    const grouped = await createGroup(root, created.catalog, created.game.id, { label: 'Nhân vật' });
    const carded = await createGameCard(root, grouped.catalog, created.game.id, grouped.group.id, {
      name: 'Dragon',
    });
    const gameSource = await saveGameReferenceSource(root, carded.catalog, created.game.id, {
      label: 'CoC Wiki',
      url: 'https://clashofclans.fandom.com/wiki/Home',
      kind: 'link',
    });
    expect(gameSource.ok).toBe(true);
    const cardSource = await saveGameCardReferenceSource(
      root,
      gameSource.catalog,
      created.game.id,
      grouped.group.id,
      carded.card.id,
      {
        label: 'Dragon page',
        url: 'https://clashofclans.fandom.com/wiki/Dragon',
        kind: 'link',
      }
    );
    expect(cardSource.ok).toBe(true);
    const other = await createGame(root, cardSource.catalog, { title: 'Beach' });
    const arena = await readGamePackage(root, created.game.folderName);
    const beach = await readGamePackage(root, other.game.folderName);
    expect(arena.pkg.referenceSources.map((item) => item.label)).toEqual(['CoC Wiki']);
    expect(arena.pkg.groups[0].cards[0].referenceSources.map((item) => item.label)).toEqual(['Dragon page']);
    expect(beach.pkg.referenceSources).toEqual([]);

    const removed = await deleteGameReferenceSource(
      root,
      other.catalog,
      created.game.id,
      gameSource.source.id
    );
    expect(removed.pkg.referenceSources).toEqual([]);
    expect(removed.pkg.groups[0].cards[0].referenceSources).toHaveLength(1);
  });

  it('refuses unsafe game reference urls without rewriting the package', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'Arena' });
    const before = root.dirs.get(GAME_PACKAGES_DIR_NAME).dirs.get(created.game.folderName).files.get(
      GAME_PACKAGE_FILE_NAME
    );
    const bad = await saveGameReferenceSource(root, created.catalog, created.game.id, {
      label: 'X',
      url: 'javascript:alert(1)',
      kind: 'link',
    });
    expect(bad.ok).toBe(false);
    expect(
      root.dirs.get(GAME_PACKAGES_DIR_NAME).dirs.get(created.game.folderName).files.get(GAME_PACKAGE_FILE_NAME)
    ).toBe(before);
  });

  it('does not write when account profile validation fails', async () => {
    const { root, catalog } = await seededRoot();
    const created = await createGame(root, catalog, { title: 'Arena' });
    const before = root.dirs.get(GAME_PACKAGES_DIR_NAME).dirs.get(created.game.folderName).files.get(
      GAME_PACKAGE_FILE_NAME
    );
    const badBasics = await setGameAccountBasics(root, created.catalog, created.game.id, {
      nested: { a: 1 },
    });
    expect(badBasics.ok).toBe(false);
    const unlabeled = await saveGameAccountRequirement(root, created.catalog, created.game.id, {
      label: '   ',
    });
    expect(unlabeled.ok).toBe(false);
    const timeless = await appendGameAccountUpgrade(root, created.catalog, created.game.id, {
      note: 'quên ngày',
    });
    expect(timeless.ok).toBe(false);
    expect(
      root.dirs.get(GAME_PACKAGES_DIR_NAME).dirs.get(created.game.folderName).files.get(GAME_PACKAGE_FILE_NAME)
    ).toBe(before);
  });

  it('does not auto-touch sample data modules', () => {
    const source = readFileSync(path.resolve('src/lib/gameLibraryOps.js'), 'utf8');
    expect(source).not.toMatch(/SAMPLE_GAMES|appGameSampleData/);
  });
});
