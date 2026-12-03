import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { attachGameCardImage, createGameCard, detachGameCardImage } from './gameCardOps.js';
import { buildEmptyGameCatalog, writeGameCatalog } from './gameCatalogStorage.js';
import { GAME_IMAGE_MAX_BYTES, GAME_IMAGE_REF_PREFIX, readGameImage } from './gameImageStorage.js';
import { createGame, createGroup } from './gameLibraryOps.js';
import { createNestedMemoryDirectory } from './gameNestedFsMock.js';
import { GAME_PACKAGE_FILE_NAME, readGamePackage } from './gamePackageStorage.js';

function imageFile({ name = 'lan.png', type = 'image/png', bytes = new Uint8Array([137, 80, 78, 71, 1]) } = {}) {
  return {
    name,
    type,
    size: bytes.byteLength,
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
}

async function readyCard() {
  const root = createNestedMemoryDirectory();
  const seeded = await writeGameCatalog(root, buildEmptyGameCatalog());
  const created = await createGame(root, seeded.catalog, { title: 'Arena' });
  const grouped = await createGroup(root, created.catalog, created.game.id, { label: 'Nhân vật' });
  const card = await createGameCard(root, grouped.catalog, created.game.id, grouped.group.id, {
    name: 'Lan',
    levels: [{ id: 'lvl_keep', label: 'Cấp 1', stats: { atk: 1 } }],
  });
  return { root, catalog: card.catalog, game: created.game, group: grouped.group, card: card.card };
}

function packageCards(root, folderName) {
  const text = root.dirs.get('games').dirs.get(folderName).files.get(GAME_PACKAGE_FILE_NAME);
  return JSON.parse(text).groups[0].cards;
}

describe('game images', () => {
  it('does not use Story image storage', () => {
    const source = [
      readFileSync(path.resolve('src/lib/gameImageStorage.js'), 'utf8'),
      readFileSync(path.resolve('src/lib/gameCardOps.js'), 'utf8'),
    ].join('\n');
    expect(source).not.toMatch(/local_image:|useAppImageWorkflow|MasterUtils|directoryHandleStore|tangthu_|localStorage/);
    expect(source).not.toMatch(/['"]index\.json['"]/);
  });

  it('writes a valid image into the game package images directory and references game_image:', async () => {
    const { root, catalog, game, group, card } = await readyCard();
    const bytes = new Uint8Array([137, 80, 78, 71, 9]);
    const attached = await attachGameCardImage(root, catalog, game.id, group.id, card.id, imageFile({ bytes }), {
      role: 'avatar',
    });
    expect(attached.ok).toBe(true);
    expect(attached.ref.startsWith(GAME_IMAGE_REF_PREFIX)).toBe(true);
    expect(attached.ref.includes('local_image:')).toBe(false);
    expect(attached.card.id).toBe(card.id);
    expect(attached.card.levels[0].id).toBe('lvl_keep');

    const imagesDir = root.dirs.get('games').dirs.get(game.folderName).dirs.get('images');
    const fileName = attached.ref.slice(GAME_IMAGE_REF_PREFIX.length);
    expect(imagesDir.files.has(fileName)).toBe(true);
    expect(fileName).not.toBe('lan.png');

    const reloaded = await readGamePackage(root, game.folderName);
    const saved = reloaded.pkg.groups[0].cards[0];
    expect(saved.avatar).toBe(attached.ref);
    const image = await readGameImage(root, game.folderName, saved.avatar);
    expect(image.ok).toBe(true);
    expect(Array.from(image.bytes)).toEqual(Array.from(bytes));
    expect(root.files.has('index.json')).toBe(false);
  });

  it('keeps the previous image reference when the package write fails', async () => {
    const { root, catalog, game, group, card } = await readyCard();
    const first = await attachGameCardImage(
      root,
      catalog,
      game.id,
      group.id,
      card.id,
      imageFile({ bytes: new Uint8Array([1, 2, 3, 4]) }),
      { role: 'avatar' }
    );
    const folder = root.dirs.get('games').dirs.get(game.folderName);
    const original = folder.getFileHandle.bind(folder);
    folder.getFileHandle = async (name, options) => {
      const handle = await original(name, options);
      if (name === GAME_PACKAGE_FILE_NAME) {
        return {
          ...handle,
          async createWritable() {
            throw new Error('package boom');
          },
        };
      }
      return handle;
    };
    const second = await attachGameCardImage(
      root,
      first.catalog,
      game.id,
      group.id,
      card.id,
      imageFile({ name: 'next.png', bytes: new Uint8Array([9, 9, 9, 9]) }),
      { role: 'avatar' }
    );
    expect(second.ok).toBe(false);
    expect(second.orphanImage).toBeTruthy();
    expect(packageCards(root, game.folderName)[0].avatar).toBe(first.ref);
    const imagesDir = folder.dirs.get('images');
    expect(imagesDir.files.has(second.orphanImage.slice(GAME_IMAGE_REF_PREFIX.length))).toBe(true);
  });

  it('updates the package when an image is removed and leaves the file in place', async () => {
    const { root, catalog, game, group, card } = await readyCard();
    const attached = await attachGameCardImage(root, catalog, game.id, group.id, card.id, imageFile(), {
      role: 'avatar',
    });
    const extra = await attachGameCardImage(root, attached.catalog, game.id, group.id, card.id, imageFile({ name: 'more.png' }), {
      role: 'extra',
    });
    const removed = await detachGameCardImage(root, extra.catalog, game.id, group.id, card.id, {
      role: 'extra',
      ref: extra.ref,
    });
    expect(removed.ok).toBe(true);
    const saved = packageCards(root, game.folderName)[0];
    expect(saved.avatar).toBe(attached.ref);
    expect(saved.images).not.toContain(extra.ref);
    const imagesDir = root.dirs.get('games').dirs.get(game.folderName).dirs.get('images');
    expect(imagesDir.removed).toEqual([]);
    expect(imagesDir.files.has(extra.ref.slice(GAME_IMAGE_REF_PREFIX.length))).toBe(true);
  });

  it('rejects empty, unsupported and oversized files before writing', async () => {
    const { root, catalog, game, group, card } = await readyCard();
    const empty = await attachGameCardImage(root, catalog, game.id, group.id, card.id, imageFile({ bytes: new Uint8Array() }));
    expect(empty.ok).toBe(false);
    expect(empty.reason).toBe('empty_file');

    const badMime = await attachGameCardImage(
      root,
      catalog,
      game.id,
      group.id,
      card.id,
      imageFile({ name: 'note.txt', type: 'text/plain', bytes: new Uint8Array([1]) })
    );
    expect(badMime.ok).toBe(false);
    expect(badMime.reason).toBe('unsupported_mime');

    const huge = {
      name: 'big.png',
      type: 'image/png',
      size: GAME_IMAGE_MAX_BYTES + 1,
      async arrayBuffer() {
        throw new Error('should not read');
      },
    };
    const tooBig = await attachGameCardImage(root, catalog, game.id, group.id, card.id, huge);
    expect(tooBig.ok).toBe(false);
    expect(tooBig.reason).toBe('file_too_large');
    expect(root.dirs.get('games').dirs.get(game.folderName).dirs.has('images')).toBe(false);
    expect(packageCards(root, game.folderName)[0].avatar).toBe('');
  });

  it('does not report success when image write or directory access fails', async () => {
    const missing = await attachGameCardImage(null, { schemaKind: 'ttc-game-catalog', games: [] }, 'g', 'grp', 'c', imageFile());
    expect(missing.ok).toBe(false);
    expect(missing.reason).toBe('no_directory');

    const { root, catalog, game, group, card } = await readyCard();
    const folder = root.dirs.get('games').dirs.get(game.folderName);
    const original = folder.getDirectoryHandle.bind(folder);
    folder.getDirectoryHandle = async (name, options) => {
      const dir = await original(name, options);
      if (name === 'images') {
        const originalFile = dir.getFileHandle.bind(dir);
        dir.getFileHandle = async (fileName, fileOptions) => {
          const handle = await originalFile(fileName, fileOptions);
          return {
            ...handle,
            async createWritable() {
              throw new Error('no permission');
            },
          };
        };
      }
      return dir;
    };
    const failed = await attachGameCardImage(root, catalog, game.id, group.id, card.id, imageFile());
    expect(failed.ok).toBe(false);
    expect(failed.reason).toBe('write_failed');
    expect(packageCards(root, game.folderName)[0].avatar).toBe('');
  });
});
