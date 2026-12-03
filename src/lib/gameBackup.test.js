import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GAME_BACKUP_FILE_NAME,
  GAME_BACKUP_SCHEMA_KIND,
  GAME_RESTORE_STAGING_DIR,
  exportGameBackup,
  restoreGameBackup,
  rollbackGameRestoreJournal,
  validateGameBackup,
} from './gameBackup.js';
import {
  appendGameCardUpgrade,
  attachGameCardImage,
  createGameCard,
  saveGameCardBuild,
  saveGameCardReferenceSource,
  setGameCardProgress,
} from './gameCardOps.js';
import {
  appendGameAccountUpgrade,
  saveGameAccountRequirement,
  saveGameReferenceSource,
  setGameAccountBasics,
} from './gameLibraryOps.js';
import { GAME_CATALOG_FILE_NAME, buildEmptyGameCatalog, readGameCatalog, writeGameCatalog } from './gameCatalogStorage.js';
import { GAME_RESTORE_JOURNAL_DIR } from './gameRestoreJournal.js';
import { createGame, createGroup } from './gameLibraryOps.js';
import { createNestedMemoryDirectory } from './gameNestedFsMock.js';
import { GAME_IMAGE_MAX_BYTES, readGameImage } from './gameImageStorage.js';
import { readGamePackage } from './gamePackageStorage.js';

function imageFile(bytes = new Uint8Array([137, 80, 78, 71, 4])) {
  return {
    name: 'lan.png',
    type: 'image/png',
    size: bytes.byteLength,
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
}

async function readyGame() {
  const root = createNestedMemoryDirectory();
  const seeded = await writeGameCatalog(root, buildEmptyGameCatalog());
  const created = await createGame(root, seeded.catalog, { title: 'Arena' });
  const grouped = await createGroup(root, created.catalog, created.game.id, { label: 'Nhân vật' });
  const card = await createGameCard(root, grouped.catalog, created.game.id, grouped.group.id, {
    name: 'Lan',
    levels: [{ id: 'lvl_1', label: 'Cấp 1', stats: { hp: 10 } }],
  });
  const bytes = new Uint8Array([137, 80, 78, 71, 9]);
  const image = await attachGameCardImage(root, card.catalog, created.game.id, grouped.group.id, card.card.id, imageFile(bytes), {
    role: 'avatar',
  });
  return { root, catalog: image.catalog, game: created.game, group: grouped.group, bytes, ref: image.ref };
}

describe('gameBackup', () => {
  it('uses a Game backup name and does not touch Story storage', () => {
    const source = readFileSync(path.resolve('src/lib/gameBackup.js'), 'utf8');
    expect(GAME_BACKUP_FILE_NAME).toBe('ttc-game-backup.json');
    expect(GAME_BACKUP_FILE_NAME).not.toBe('index.json');
    const journalSource = readFileSync(path.resolve('src/lib/gameRestoreJournal.js'), 'utf8');
    expect(source).not.toMatch(/useAppPersistence|directoryHandleStore|tangthu_|localStorage|index\.json/);
    expect(journalSource).not.toMatch(/useAppPersistence|directoryHandleStore|tangthu_|localStorage|index\.json/);
    expect(GAME_BACKUP_SCHEMA_KIND).toBe('ttc-game-backup');
  });

  it('exports catalog, every package and referenced images', async () => {
    const { root, bytes, ref } = await readyGame();
    const exported = await exportGameBackup(root);
    expect(exported.ok).toBe(true);
    expect(exported.backup.catalog.games).toHaveLength(1);
    expect(exported.backup.packages).toHaveLength(1);
    expect(exported.backup.packages[0].id).toBe(exported.backup.catalog.games[0].id);
    expect(exported.backup.images).toHaveLength(1);
    expect(exported.backup.images[0].fileName).toBe(ref.slice('game_image:'.length));
    expect(exported.backup.images[0].base64.length).toBeGreaterThan(0);
    const decoded = Uint8Array.from(atob(exported.backup.images[0].base64), (ch) => ch.charCodeAt(0));
    expect(Array.from(decoded)).toEqual(Array.from(bytes));
  });

  it('fails export when a referenced image cannot be read', async () => {
    const { root, game, ref } = await readyGame();
    const imagesDir = root.dirs.get('games').dirs.get(game.folderName).dirs.get('images');
    imagesDir.files.delete(ref.slice('game_image:'.length));
    const exported = await exportGameBackup(root);
    expect(exported.ok).toBe(false);
    expect(exported.reason).toBe('image_read_failed');
    expect(exported.backup).toBeUndefined();
  });

  it('accepts a valid backup and rejects story, bad json, version and unsafe images', async () => {
    const { root } = await readyGame();
    const exported = await exportGameBackup(root);
    expect(validateGameBackup(exported.backup).ok).toBe(true);

    expect(validateGameBackup('{').reason).toBe('invalid_json');
    expect(validateGameBackup({ backupVersion: 2, metadata: [], novels: {} }).reason).toBe('story_payload_rejected');
    expect(validateGameBackup({ schemaKind: 'ttc-story-catalog', dataVersion: 1, packages: [], images: [] }).ok).toBe(false);
    expect(validateGameBackup({ ...exported.backup, dataVersion: 9 }).reason).toBe('unsupported_data_version');

    const traversal = structuredClone(exported.backup);
    traversal.images[0].fileName = '../evil.png';
    expect(validateGameBackup(traversal).reason).toBe('unsafe_path');

    const mismatch = structuredClone(exported.backup);
    mismatch.packages[0].id = 'other_game';
    expect(validateGameBackup(mismatch).ok).toBe(false);

    const badCard = structuredClone(exported.backup);
    badCard.packages[0].groups[0].cards[0].groupId = 'missing_group';
    expect(validateGameBackup(badCard).ok).toBe(false);

    const badMime = structuredClone(exported.backup);
    badMime.images[0].mime = 'text/plain';
    expect(validateGameBackup(badMime).reason).toBe('unsupported_mime');

    const huge = structuredClone(exported.backup);
    huge.images[0].base64 = btoa('x'.repeat(GAME_IMAGE_MAX_BYTES + 1));
    expect(validateGameBackup(huge).reason).toBe('file_too_large');
  });

  it('restores catalog, package and images into an empty Game directory', async () => {
    const { root, bytes, ref } = await readyGame();
    const exported = await exportGameBackup(root);
    const target = createNestedMemoryDirectory();
    const restored = await restoreGameBackup(target, exported.backup);
    expect(restored.ok).toBe(true);
    const catalog = await readGameCatalog(target);
    expect(catalog.catalog.games).toHaveLength(1);
    const pkg = await readGamePackage(target, catalog.catalog.games[0].folderName);
    expect(pkg.pkg.groups[0].cards[0].avatar).toBe(ref);
    const image = await readGameImage(target, catalog.catalog.games[0].folderName, ref);
    expect(image.ok).toBe(true);
    expect(Array.from(image.bytes)).toEqual(Array.from(bytes));
    expect(target.files.has('index.json')).toBe(false);
    expect(target.dirs.has(GAME_RESTORE_JOURNAL_DIR)).toBe(false);
  });

  it('refuses to overwrite an existing Game directory without confirmation', async () => {
    const { root } = await readyGame();
    const exported = await exportGameBackup(root);
    const before = root.files.get(GAME_CATALOG_FILE_NAME);
    const restored = await restoreGameBackup(root, exported.backup);
    expect(restored.ok).toBe(false);
    expect(restored.reason).toBe('overwrite_not_confirmed');
    expect(root.files.get(GAME_CATALOG_FILE_NAME)).toBe(before);
    expect(root.dirs.has(GAME_RESTORE_STAGING_DIR)).toBe(false);
    expect(root.dirs.has(GAME_RESTORE_JOURNAL_DIR)).toBe(false);
  });

  it('does not replace live data when staging fails', async () => {
    const { root } = await readyGame();
    const exported = await exportGameBackup(root);
    const before = root.files.get(GAME_CATALOG_FILE_NAME);
    const original = root.getDirectoryHandle.bind(root);
    root.getDirectoryHandle = async (name, options) => {
      const dir = await original(name, options);
      if (name === GAME_RESTORE_STAGING_DIR) {
        dir.getFileHandle = async () => {
          throw new Error('staging disk full');
        };
      }
      return dir;
    };
    const restored = await restoreGameBackup(root, exported.backup, { confirmOverwrite: true });
    expect(restored.ok).toBe(false);
    expect(restored.reason).toBe('staging_failed');
    expect(root.files.get(GAME_CATALOG_FILE_NAME)).toBe(before);
    expect(root.dirs.has(GAME_RESTORE_JOURNAL_DIR)).toBe(false);
  });

  it('restores an already validated backup that no longer carries base64', async () => {
    const { root, bytes, ref } = await readyGame();
    const exported = await exportGameBackup(root);
    const validated = validateGameBackup(exported.backup);
    expect(validated.ok).toBe(true);
    expect(validated.backup.images[0].base64).toBeUndefined();
    expect(validated.backup.images[0].bytes).toBeInstanceOf(Uint8Array);

    const empty = createNestedMemoryDirectory();
    const intoEmpty = await restoreGameBackup(empty, validated.backup);
    expect(intoEmpty.ok).toBe(true);
    const emptyImage = await readGameImage(empty, intoEmpty.catalog.games[0].folderName, ref);
    expect(Array.from(emptyImage.bytes)).toEqual(Array.from(bytes));

    const again = await restoreGameBackup(root, validated.backup, { confirmOverwrite: true });
    expect(again.ok).toBe(true);
    const image = await readGameImage(root, again.catalog.games[0].folderName, ref);
    expect(image.ok).toBe(true);
    expect(Array.from(image.bytes)).toEqual(Array.from(bytes));
  });

  function storedText(value) {
    if (value instanceof Uint8Array) return new TextDecoder().decode(value);
    return String(value ?? '');
  }

  function packageText(root, folderName) {
    return storedText(root.dirs.get('games').dirs.get(folderName).files.get('game-package.json'));
  }

  function throwNthPackageWrite(gamesDir, nth, message) {
    const original = gamesDir.getDirectoryHandle.bind(gamesDir);
    const patched = new Set();
    let writes = 0;
    gamesDir.getDirectoryHandle = async (name, options) => {
      const folder = await original(name, options);
      if (!patched.has(name)) {
        patched.add(name);
        const originalFile = folder.getFileHandle.bind(folder);
        folder.getFileHandle = async (fileName, fileOptions) => {
          const handle = await originalFile(fileName, fileOptions);
          if (fileName !== 'game-package.json') return handle;
          const createWritable = handle.createWritable.bind(handle);
          return {
            ...handle,
            async createWritable() {
              writes += 1;
              if (writes === nth) throw new Error(message);
              return createWritable();
            },
          };
        };
      }
      return folder;
    };
  }

  it('does not write when validation fails', async () => {
    const { root } = await readyGame();
    const before = root.files.get(GAME_CATALOG_FILE_NAME);
    const restored = await restoreGameBackup(root, '{', { confirmOverwrite: true });
    expect(restored.ok).toBe(false);
    expect(restored.reason).toBe('invalid_json');
    expect(root.files.get(GAME_CATALOG_FILE_NAME)).toBe(before);
    expect(root.dirs.has(GAME_RESTORE_STAGING_DIR)).toBe(false);
    expect(root.dirs.has(GAME_RESTORE_JOURNAL_DIR)).toBe(false);
  });

  it('keeps active bytes when the first promote write fails', async () => {
    const { root, game, bytes, ref } = await readyGame();
    const exported = await exportGameBackup(root);
    const beforeCatalog = storedText(root.files.get(GAME_CATALOG_FILE_NAME));
    const beforePackage = packageText(root, game.folderName);
    throwNthPackageWrite(root.dirs.get('games'), 1, 'first promote failed');
    const restored = await restoreGameBackup(root, exported.backup, { confirmOverwrite: true });
    expect(restored.ok).toBe(false);
    expect(restored.rolledBack).toBe(true);
    expect(storedText(root.files.get(GAME_CATALOG_FILE_NAME))).toBe(beforeCatalog);
    expect(packageText(root, game.folderName)).toBe(beforePackage);
    const image = await readGameImage(root, game.folderName, ref);
    expect(Array.from(image.bytes)).toEqual(Array.from(bytes));
    expect(root.dirs.has(GAME_RESTORE_JOURNAL_DIR)).toBe(true);
  });

  it('restores the previous package after a later package promote fails', async () => {
    const ready = await readyGame();
    const second = await createGame(ready.root, ready.catalog, { title: 'Beta' });
    const exported = await exportGameBackup(ready.root);
    const backup = structuredClone(exported.backup);
    backup.packages[0].title = 'Đã đổi';
    backup.catalog.games[0].title = 'Đã đổi';
    const beforePackage = packageText(ready.root, ready.game.folderName);
    const beforeSecond = packageText(ready.root, second.game.folderName);
    throwNthPackageWrite(ready.root.dirs.get('games'), 2, 'second package failed');
    const restored = await restoreGameBackup(ready.root, backup, { confirmOverwrite: true });
    expect(restored.ok).toBe(false);
    expect(restored.rolledBack).toBe(true);
    expect(packageText(ready.root, ready.game.folderName)).toBe(beforePackage);
    expect(packageText(ready.root, second.game.folderName)).toBe(beforeSecond);
    expect(beforePackage).not.toContain('Đã đổi');
  });

  it('removes new promote files and restores the previous catalog when catalog promote fails', async () => {
    const { root, game } = await readyGame();
    const exported = await exportGameBackup(root);
    const validated = validateGameBackup(exported.backup);
    const backup = structuredClone(validated.backup);
    backup.images = backup.images.map((image) => ({
      ...image,
      bytes: Uint8Array.from(image.bytes),
    }));
    const extraPackage = structuredClone(backup.packages[0]);
    extraPackage.id = 'game_extra_g12';
    extraPackage.folderName = 'extra-game';
    extraPackage.title = 'Extra';
    extraPackage.groups = [];
    backup.packages.push(extraPackage);
    backup.catalog.games.push({
      id: 'game_extra_g12',
      title: 'Extra',
      folderName: 'extra-game',
      blurb: '',
      cover: '',
      updatedAt: backup.catalog.updatedAt,
    });
    backup.images.push({
      folderName: 'extra-game',
      fileName: 'extra.png',
      mime: 'image/png',
      bytes: new Uint8Array([137, 80, 78, 71, 7]),
    });
    const beforeCatalog = storedText(root.files.get(GAME_CATALOG_FILE_NAME));
    const beforePackage = packageText(root, game.folderName);
    const originalGetFile = root.getFileHandle.bind(root);
    let catalogWrites = 0;
    root.getFileHandle = async (name, options) => {
      const handle = await originalGetFile(name, options);
      if (name !== GAME_CATALOG_FILE_NAME) return handle;
      const createWritable = handle.createWritable.bind(handle);
      return {
        ...handle,
        async createWritable() {
          catalogWrites += 1;
          if (catalogWrites === 1) throw new Error('catalog promote failed');
          return createWritable();
        },
      };
    };
    const restored = await restoreGameBackup(root, backup, { confirmOverwrite: true });
    expect(restored.ok).toBe(false);
    expect(restored.rolledBack).toBe(true);
    expect(storedText(root.files.get(GAME_CATALOG_FILE_NAME))).toBe(beforeCatalog);
    expect(packageText(root, game.folderName)).toBe(beforePackage);
    expect(root.dirs.get('games').dirs.has('extra-game')).toBe(false);
  });

  it('reports rollback_failed and keeps the journal when snapshot restore fails', async () => {
    const { root, game } = await readyGame();
    const exported = await exportGameBackup(root);
    const beforeCatalog = storedText(root.files.get(GAME_CATALOG_FILE_NAME));
    const beforePackage = packageText(root, game.folderName);
    const originalGetFile = root.getFileHandle.bind(root);
    root.getFileHandle = async (name, options) => {
      const handle = await originalGetFile(name, options);
      if (name !== GAME_CATALOG_FILE_NAME) return handle;
      return {
        ...handle,
        async createWritable() {
          throw new Error('catalog writable blocked');
        },
      };
    };
    const restored = await restoreGameBackup(root, exported.backup, { confirmOverwrite: true });
    expect(restored.ok).toBe(false);
    expect(restored.reason).toBe('rollback_failed');
    expect(restored.journalKept).toBe(true);
    expect(restored.unrestored.some((item) => item.path === GAME_CATALOG_FILE_NAME)).toBe(true);
    expect(root.dirs.has(GAME_RESTORE_JOURNAL_DIR)).toBe(true);

    const blocked = await restoreGameBackup(root, exported.backup, { confirmOverwrite: true });
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('restore_blocked_journal');

    const unconfirmed = await rollbackGameRestoreJournal(root, { confirm: false });
    expect(unconfirmed.reason).toBe('confirmation_required');
    expect(storedText(root.dirs.get(GAME_RESTORE_JOURNAL_DIR).files.get('journal.json'))).toContain('rollback_failed');

    root.getFileHandle = originalGetFile;
    const recovered = await rollbackGameRestoreJournal(root, { confirm: true });
    expect(recovered.ok).toBe(true);
    expect(storedText(root.files.get(GAME_CATALOG_FILE_NAME))).toBe(beforeCatalog);
    expect(packageText(root, game.folderName)).toBe(beforePackage);
    expect(root.dirs.has(GAME_RESTORE_JOURNAL_DIR)).toBe(true);
    expect(root.files.has('index.json')).toBe(false);
  });

  it('restores referenceSources on package and cards', async () => {
    const { root, game, group, catalog } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, { name: 'Cung' });
    const gameSource = await saveGameReferenceSource(root, created.catalog, game.id, {
      label: 'Wiki game',
      url: 'https://clashofclans.fandom.com/wiki/Home',
      kind: 'link',
    });
    const cardSource = await saveGameCardReferenceSource(
      root,
      gameSource.catalog,
      game.id,
      group.id,
      created.card.id,
      {
        label: 'Trang thẻ',
        url: 'https://clashofclans.fandom.com/wiki/Archer',
        kind: 'link',
      }
    );
    expect(cardSource.ok).toBe(true);
    const exported = await exportGameBackup(root);
    const target = createNestedMemoryDirectory();
    const restored = await restoreGameBackup(target, exported.backup);
    expect(restored.ok).toBe(true);
    const pkg = await readGamePackage(target, game.folderName);
    expect(pkg.pkg.referenceSources[0].label).toBe('Wiki game');
    expect(pkg.pkg.groups[0].cards.find((card) => card.name === 'Cung').referenceSources[0].label).toBe(
      'Trang thẻ'
    );
  });

  it('restores accountProfile with card records and dataVersion 1', async () => {
    const { root, game, group, catalog } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, {
      name: 'Cung',
      upgradeHistory: [{ id: 'upg_card', at: '2026-01-01T00:00:00.000Z', note: 'của thẻ' }],
    });
    const basics = await setGameAccountBasics(root, created.catalog, game.id, { townHall: 12 });
    const req = await saveGameAccountRequirement(root, basics.catalog, game.id, {
      label: 'Mở tường 12',
    });
    const upgraded = await appendGameAccountUpgrade(root, req.catalog, game.id, {
      at: '2026-11-05T00:00:00.000Z',
      fromLabel: '11',
      toLabel: '12',
      changes: { wallPieces: 50 },
      note: 'nâng căn cứ',
    });
    expect(upgraded.ok).toBe(true);
    const exported = await exportGameBackup(root);
    const target = createNestedMemoryDirectory();
    const restored = await restoreGameBackup(target, exported.backup);
    expect(restored.ok).toBe(true);
    const pkg = await readGamePackage(target, game.folderName);
    expect(pkg.pkg.dataVersion).toBe(1);
    expect(pkg.pkg.accountProfile.basics).toEqual({ townHall: 12 });
    expect(pkg.pkg.accountProfile.nextRequirements[0].label).toBe('Mở tường 12');
    expect(pkg.pkg.accountProfile.upgradeHistory[0].note).toBe('nâng căn cứ');
    expect(pkg.pkg.groups[0].cards.find((card) => card.name === 'Cung').upgradeHistory[0].note).toBe('của thẻ');
  });

  it('restores builds, progress and upgrade history with dataVersion 1', async () => {
    const { root, game, group, catalog } = await readyGame();
    const created = await createGameCard(root, catalog, game.id, group.id, {
      name: 'Cung',
      levels: [{ id: 'lv_ref', label: 'Tham chiếu', stats: { dps: 10 } }],
    });
    const built = await saveGameCardBuild(root, created.catalog, game.id, group.id, created.card.id, {
      name: 'War',
      entries: { troop: 'Rồng' },
    });
    const progressed = await setGameCardProgress(root, built.catalog, game.id, group.id, created.card.id, {
      current: 'cấp 4',
      target: 'cấp 7',
    });
    const recorded = await appendGameCardUpgrade(root, progressed.catalog, game.id, group.id, created.card.id, {
      at: '2026-11-04T00:00:00.000Z',
      fromLabel: '3',
      toLabel: '4',
      note: 'xong lab',
    });
    expect(recorded.ok).toBe(true);
    const exported = await exportGameBackup(root);
    expect(exported.backup.dataVersion).toBe(1);
    const target = createNestedMemoryDirectory();
    const restored = await restoreGameBackup(target, exported.backup);
    expect(restored.ok).toBe(true);
    const pkg = await readGamePackage(target, game.folderName);
    const card = pkg.pkg.groups.flatMap((item) => item.cards || []).find((item) => item.name === 'Cung');
    expect(pkg.pkg.dataVersion).toBe(1);
    expect(card.levels[0]).toMatchObject({ id: 'lv_ref', stats: { dps: 10 } });
    expect(card.builds[0].entries).toEqual({ troop: 'Rồng' });
    expect(card.progress).toMatchObject({ current: 'cấp 4', target: 'cấp 7' });
    expect(card.upgradeHistory[0].note).toBe('xong lab');
    expect(target.files.has('index.json')).toBe(false);
  });

  it('serializes restore with a concurrent game write', async () => {
    const { root } = await readyGame();
    const exported = await exportGameBackup(root);
    const target = createNestedMemoryDirectory();
    const seeded = await writeGameCatalog(target, buildEmptyGameCatalog());
    const [restored, created] = await Promise.all([
      restoreGameBackup(target, exported.backup, { confirmOverwrite: true }),
      createGame(target, seeded.catalog, { title: 'Sau' }),
    ]);
    expect(restored.ok).toBe(true);
    expect(created.ok).toBe(true);
    const live = await readGameCatalog(target);
    expect(live.catalog.games.map((game) => game.title).sort()).toEqual(['Arena', 'Sau']);
    expect(target.files.has('index.json')).toBe(false);
    expect(target.dirs.has(GAME_RESTORE_JOURNAL_DIR)).toBe(false);
  });
});
