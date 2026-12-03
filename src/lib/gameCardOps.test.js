import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAME_CATALOG_FILE_NAME, buildEmptyGameCatalog, writeGameCatalog } from './gameCatalogStorage.js';
import {
  GAME_CARD_LAYOUT,
  appendGameCardUpgrade,
  createGameCard,
  deleteGameCard,
  deleteGameCardBuild,
  deleteGameCardReferenceSource,
  deleteGameCardUpgrade,
  saveGameCardBuild,
  saveGameCardReferenceSource,
  setGameCardProgress,
  updateGameCard,
  updateGameCardUpgrade,
  updateGroupFieldsTemplate,
} from './gameCardOps.js';
import { createGame, createGroup } from './gameLibraryOps.js';
import { createNestedMemoryDirectory } from './gameNestedFsMock.js';
import { GAME_PACKAGE_FILE_NAME, GAME_PACKAGES_DIR_NAME, readGamePackage } from './gamePackageStorage.js';

async function readyGame() {
  const root = createNestedMemoryDirectory();
  const seeded = await writeGameCatalog(root, buildEmptyGameCatalog());
  const created = await createGame(root, seeded.catalog, { title: 'Arena' });
  const grouped = await createGroup(root, created.catalog, created.game.id, { label: 'Nhân vật' });
  return { root, catalog: grouped.catalog, game: created.game, group: grouped.group };
}

function packageText(root, folderName) {
  return root.dirs.get(GAME_PACKAGES_DIR_NAME).dirs.get(folderName).files.get(GAME_PACKAGE_FILE_NAME);
}

describe('gameCardOps', () => {
  it('embeds cards in the game package and avoids Story files', () => {
    const source = readFileSync(path.resolve('src/lib/gameCardOps.js'), 'utf8');
    expect(source).not.toMatch(/['"]index\.json['"]|useAppPersistence|directoryHandleStore|tangthu_|localStorage/);
    expect(GAME_CARD_LAYOUT.cardPath).toBe('groups[].cards[]');
    expect(GAME_CARD_LAYOUT.packageFile).toContain('game-package.json');
  });

  it('creates a card in the open group and reads it back from disk', async () => {
    const { root, catalog, game, group } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, {
      name: 'Lan Hỏa',
      notes: 'Đồng đội [[Thủy Văn]].',
      tags: ['hoa', 'lửa'],
      dynamicData: {},
      levels: [{ label: 'Cấp 1', stats: { atk: 10, hp: 100 } }],
    });
    expect(created.ok).toBe(true);
    const reloaded = await readGamePackage(root, game.folderName);
    const cards = reloaded.pkg.groups.find((item) => item.id === group.id).cards;
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe(created.card.id);
    expect(cards[0].groupId).toBe(group.id);
    expect(cards[0].notes).toContain('[[Thủy Văn]]');
    expect(root.files.has('index.json')).toBe(false);
  });

  it('keeps card id and level id when editing', async () => {
    const { root, catalog, game, group } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, {
      name: 'Lan',
      levels: [{ id: 'lvl_keep', label: 'Cấp 1', stats: { atk: 1 } }],
    });
    const updated = await updateGameCard(root, created.catalog, game.id, group.id, created.card.id, {
      name: 'Lan Hỏa',
      notes: 'sửa',
      levels: [{ id: 'lvl_keep', label: 'Cấp 2', stats: { atk: 2, hp: 9 } }],
    });
    expect(updated.ok).toBe(true);
    expect(updated.card.id).toBe(created.card.id);
    expect(updated.card.levels[0].id).toBe('lvl_keep');
    expect(updated.card.levels[0].label).toBe('Cấp 2');
  });

  it('deletes only the targeted card', async () => {
    const { root, catalog, game, group } = await readyGame();
    const first = await createGameCard(root, catalog, game.id, group.id, { name: 'A' });
    const second = await createGameCard(root, first.catalog, game.id, group.id, { name: 'B' });
    const removed = await deleteGameCard(root, second.catalog, game.id, group.id, first.card.id);
    expect(removed.ok).toBe(true);
    const cards = (await readGamePackage(root, game.folderName)).pkg.groups[0].cards;
    expect(cards.map((card) => card.name)).toEqual(['B']);
  });

  it('keeps dynamicData keys that are no longer in fieldsTemplate', async () => {
    const { root, catalog, game, group } = await readyGame();
    const withField = await updateGroupFieldsTemplate(root, catalog, game.id, group.id, [
      { id: 'f_cost', label: 'Cost', valueType: 'number' },
      { id: 'f_old', label: 'Cũ', valueType: 'string' },
    ]);
    const created = await createGameCard(root, withField.catalog, game.id, group.id, {
      name: 'Lan',
      dynamicData: { f_cost: 5, f_old: 'giữ' },
    });
    const trimmed = await updateGroupFieldsTemplate(root, created.catalog, game.id, group.id, [
      { id: 'f_cost', label: 'Cost', valueType: 'number' },
    ]);
    expect(trimmed.ok).toBe(true);
    const card = trimmed.pkg.groups[0].cards[0];
    expect(card.dynamicData.f_old).toBe('giữ');
    expect(card.dynamicData.f_cost).toBe(5);
    expect(trimmed.pkg.groups[0].fieldsTemplate.map((field) => field.id)).toEqual(['f_cost']);
  });

  it('stores uneven stats per level', async () => {
    const { root, catalog, game, group } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, {
      name: 'Lan',
      levels: [
        { id: 'lv1', label: '1', stats: { atk: 72, hp: 890 } },
        { id: 'lvmax', label: 'Max', stats: { atk: 120, hp: 1400, skillCd: 8 } },
      ],
    });
    expect(created.ok).toBe(true);
    const levels = (await readGamePackage(root, game.folderName)).pkg.groups[0].cards[0].levels;
    expect(levels[0].stats).toEqual({ atk: 72, hp: 890 });
    expect(levels[1].stats).toEqual({ atk: 120, hp: 1400, skillCd: 8 });
  });

  it('does not report success or overwrite a valid package when validation or write fails', async () => {
    const { root, catalog, game, group } = await readyGame();
    const before = packageText(root, game.folderName);
    const invalid = await createGameCard(root, catalog, game.id, group.id, { name: '   ' });
    expect(invalid.ok).toBe(false);
    expect(packageText(root, game.folderName)).toBe(before);

    const folder = root.dirs.get(GAME_PACKAGES_DIR_NAME).dirs.get(game.folderName);
    const originalGetFileHandle = folder.getFileHandle.bind(folder);
    folder.getFileHandle = async (name, options) => {
      const handle = await originalGetFileHandle(name, options);
      return {
        ...handle,
        async createWritable() {
          throw new Error('disk full');
        },
      };
    };
    const failedWrite = await createGameCard(root, catalog, game.id, group.id, { name: 'Lan' });
    expect(failedWrite.ok).toBe(false);
    expect(packageText(root, game.folderName)).toBe(before);

    folder.files.set(GAME_PACKAGE_FILE_NAME, '{');
    const corrupt = await createGameCard(root, catalog, game.id, group.id, { name: 'Lan' });
    expect(corrupt.ok).toBe(false);
    expect(folder.files.get(GAME_PACKAGE_FILE_NAME)).toBe('{');
    expect(root.files.has(GAME_CATALOG_FILE_NAME)).toBe(true);
  });

  it('keeps both cards when two creates share one stale catalog snapshot', async () => {
    const { root, catalog, game, group } = await readyGame();
    const [first, second] = await Promise.all([
      createGameCard(root, catalog, game.id, group.id, { name: 'Alpha' }),
      createGameCard(root, catalog, game.id, group.id, { name: 'Beta' }),
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    const pkg = await readGamePackage(root, game.folderName);
    expect(pkg.pkg.groups[0].cards.map((card) => card.name).sort()).toEqual(['Alpha', 'Beta']);
  });

  it('stores builds, partial progress and upgrade events without rewriting levels', async () => {
    const { root, catalog, game, group } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, {
      name: 'Cung thủ',
      levels: [{ id: 'lv1', label: 'Cấp 1', stats: { dps: 20 } }],
    });
    const beforeLevels = (await readGamePackage(root, game.folderName)).pkg.groups[0].cards[0].levels;
    const built = await saveGameCardBuild(root, created.catalog, game.id, group.id, created.card.id, {
      name: 'Đánh clan',
      description: 'bay',
      entries: { troop: 'Rồng', count: 8 },
    });
    expect(built.ok).toBe(true);
    const progressed = await setGameCardProgress(root, built.catalog, game.id, group.id, created.card.id, {
      current: 'cấp 5',
    });
    expect(progressed.ok).toBe(true);
    expect(progressed.card.progress.target).toBe('');
    const targeted = await setGameCardProgress(root, progressed.catalog, game.id, group.id, created.card.id, {
      target: 'cấp 9',
    });
    expect(targeted.card.progress).toMatchObject({ current: 'cấp 5', target: 'cấp 9' });
    const recorded = await appendGameCardUpgrade(root, targeted.catalog, game.id, group.id, created.card.id, {
      at: '2026-11-02T00:00:00.000Z',
      fromLabel: '4',
      toLabel: '5',
      statChanges: { dps: 6 },
      note: 'vừa nâng',
    });
    expect(recorded.ok).toBe(true);
    const renamed = await updateGameCard(root, recorded.catalog, game.id, group.id, created.card.id, {
      name: 'Cung thủ đêm',
    });
    const card = (await readGamePackage(root, game.folderName)).pkg.groups[0].cards[0];
    expect(renamed.ok).toBe(true);
    expect(card.name).toBe('Cung thủ đêm');
    expect(card.levels).toEqual(beforeLevels);
    expect(card.builds).toHaveLength(1);
    expect(card.builds[0].name).toBe('Đánh clan');
    expect(card.builds[0].entries).toEqual({ troop: 'Rồng', count: 8 });
    expect(card.upgradeHistory).toHaveLength(1);
    expect(card.upgradeHistory[0].note).toBe('vừa nâng');
    expect(card.upgradeHistory[0].id).toBe(recorded.event.id);

    const edited = await saveGameCardBuild(root, renamed.catalog, game.id, group.id, created.card.id, {
      id: card.builds[0].id,
      description: 'đã sửa',
    });
    expect(edited.card.builds[0].name).toBe('Đánh clan');
    expect(edited.card.builds[0].description).toBe('đã sửa');
    const revised = await updateGameCardUpgrade(
      root,
      edited.catalog,
      game.id,
      group.id,
      created.card.id,
      recorded.event.id,
      { note: 'sửa ghi chú' }
    );
    expect(revised.card.upgradeHistory[0].toLabel).toBe('5');
    expect(revised.card.upgradeHistory[0].note).toBe('sửa ghi chú');
    const removedBuild = await deleteGameCardBuild(
      root,
      revised.catalog,
      game.id,
      group.id,
      created.card.id,
      card.builds[0].id
    );
    expect(removedBuild.card.builds).toEqual([]);
    expect(removedBuild.card.upgradeHistory).toHaveLength(1);
    const removedEvent = await deleteGameCardUpgrade(
      root,
      removedBuild.catalog,
      game.id,
      group.id,
      created.card.id,
      recorded.event.id
    );
    expect(removedEvent.card.upgradeHistory).toEqual([]);
    expect(removedEvent.card.levels[0].id).toBe('lv1');
  });

  it('does not write when a build or upgrade event is invalid', async () => {
    const { root, catalog, game, group } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, { name: 'Lan' });
    const before = packageText(root, game.folderName);
    const nameless = await saveGameCardBuild(root, created.catalog, game.id, group.id, created.card.id, {
      name: '   ',
    });
    expect(nameless.ok).toBe(false);
    const timeless = await appendGameCardUpgrade(root, created.catalog, game.id, group.id, created.card.id, {
      note: 'quên ngày',
    });
    expect(timeless.ok).toBe(false);
    const missing = await deleteGameCardUpgrade(root, created.catalog, game.id, group.id, created.card.id, 'nope');
    expect(missing.ok).toBe(false);
    expect(missing.reason).toBe('upgrade_not_found');
    expect(packageText(root, game.folderName)).toBe(before);
  });

  it('keeps both upgrade events when two appends share one stale catalog', async () => {
    const { root, catalog, game, group } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, {
      name: 'Lan',
      levels: [{ id: 'lv1', label: '1', stats: { hp: 1 } }],
    });
    const [first, second] = await Promise.all([
      appendGameCardUpgrade(root, created.catalog, game.id, group.id, created.card.id, {
        at: '2026-11-01T00:00:00.000Z',
        note: 'lần một',
      }),
      appendGameCardUpgrade(root, created.catalog, game.id, group.id, created.card.id, {
        at: '2026-11-03T00:00:00.000Z',
        note: 'lần hai',
      }),
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    const card = (await readGamePackage(root, game.folderName)).pkg.groups[0].cards[0];
    expect(card.upgradeHistory.map((event) => event.note).sort()).toEqual(['lần hai', 'lần một']);
    expect(card.levels).toEqual([{ id: 'lv1', label: '1', sortOrder: 0, stats: { hp: 1 } }]);
  });

  it('keeps a build inside its own game', async () => {
    const { root, catalog, game, group } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, { name: 'Cung' });
    const saved = await saveGameCardBuild(root, created.catalog, game.id, group.id, created.card.id, {
      name: 'Farm',
      entries: { focus: 'vàng' },
    });
    const otherGame = await createGame(root, saved.catalog, { title: 'Bãi biển' });
    const otherGroup = await createGroup(root, otherGame.catalog, otherGame.game.id, { label: 'Công trình' });
    const otherCard = await createGameCard(root, otherGroup.catalog, otherGame.game.id, otherGroup.group.id, {
      name: 'Trụ súng',
    });
    const arena = await readGamePackage(root, game.folderName);
    const beach = await readGamePackage(root, otherGame.game.folderName);
    expect(arena.pkg.groups[0].cards[0].builds.map((build) => build.name)).toEqual(['Farm']);
    expect(beach.pkg.groups[0].cards[0].builds).toEqual([]);
    expect(otherCard.card.id).not.toBe(created.card.id);
  });

  it('stores card reference sources without changing levels or upgrade history', async () => {
    const { root, catalog, game, group } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, {
      name: 'Dragon',
      levels: [{ id: 'lv1', label: '1', stats: { dps: 1 } }],
      upgradeHistory: [{ id: 'upg_1', at: '2026-01-01T00:00:00.000Z', note: 'cũ' }],
    });
    const saved = await saveGameCardReferenceSource(root, created.catalog, game.id, group.id, created.card.id, {
      label: 'Wiki Dragon',
      url: 'https://clashofclans.fandom.com/wiki/Dragon',
      kind: 'link',
    });
    expect(saved.ok).toBe(true);
    const card = (await readGamePackage(root, game.folderName)).pkg.groups[0].cards[0];
    expect(card.referenceSources[0].label).toBe('Wiki Dragon');
    expect(card.levels[0].id).toBe('lv1');
    expect(card.upgradeHistory[0].note).toBe('cũ');
    const removed = await deleteGameCardReferenceSource(
      root,
      saved.catalog,
      game.id,
      group.id,
      created.card.id,
      saved.source.id
    );
    expect(removed.card.referenceSources).toEqual([]);
    expect(removed.card.upgradeHistory[0].id).toBe('upg_1');
  });

  it('refuses to write without a connected directory', async () => {
    const result = await createGameCard(null, { schemaKind: 'ttc-game-catalog', games: [] }, 'g', 'grp', {
      name: 'X',
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('no_directory');
  });
});
