import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { attachGameCardImage, createGameCard } from './gameCardOps.js';
import { buildEmptyGameCatalog, writeGameCatalog } from './gameCatalogStorage.js';
import { createGame, createGroup } from './gameLibraryOps.js';
import { createNestedMemoryDirectory } from './gameNestedFsMock.js';
import { readGameImage, writeGameImageBytes } from './gameImageStorage.js';
import { GAME_PACKAGE_FILE_NAME } from './gamePackageStorage.js';
import { deleteGameOrphanImages, planGameOrphanImages } from './gameOrphanImages.js';

function imageFile(name, bytes) {
  return {
    name,
    type: 'image/png',
    size: bytes.byteLength,
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
}

async function ready() {
  const root = createNestedMemoryDirectory();
  const seeded = await writeGameCatalog(root, buildEmptyGameCatalog());
  const created = await createGame(root, seeded.catalog, { title: 'Arena' });
  const grouped = await createGroup(root, created.catalog, created.game.id, { label: 'Nhân vật' });
  const card = await createGameCard(root, grouped.catalog, created.game.id, grouped.group.id, { name: 'Lan' });
  const avatar = await attachGameCardImage(
    root,
    card.catalog,
    created.game.id,
    grouped.group.id,
    card.card.id,
    imageFile('lan.png', new Uint8Array([1, 2, 3, 4])),
    { role: 'avatar' }
  );
  const extra = await attachGameCardImage(
    root,
    avatar.catalog,
    created.game.id,
    grouped.group.id,
    card.card.id,
    imageFile('more.png', new Uint8Array([5, 6, 7, 8])),
    { role: 'extra' }
  );
  const orphan = await writeGameImageBytes(root, created.game.folderName, {
    fileName: 'orphan.png',
    mime: 'image/png',
    bytes: new Uint8Array([9, 9, 9, 9]),
  });
  return { root, game: created.game, avatar: avatar.ref, extra: extra.ref, orphan: orphan.fileName, catalog: extra.catalog };
}

describe('gameOrphanImages', () => {
  it('does not touch Story files or delete outside a verified plan', () => {
    const source = readFileSync(path.resolve('src/lib/gameOrphanImages.js'), 'utf8');
    expect(source).not.toMatch(/index\.json|useAppPersistence|directoryHandleStore|localStorage/);
    expect(source).not.toMatch(/recursive:\s*true/);
  });

  it('keeps images referenced by avatar or images and only previews orphans', async () => {
    const { root, game, avatar, extra, orphan } = await ready();
    const plan = await planGameOrphanImages(root);
    expect(plan.ok).toBe(true);
    expect(plan.dryRun).toBe(true);
    expect(plan.orphans.map((item) => item.fileName)).toEqual([orphan]);
    expect(plan.totalBytes).toBe(4);
    const preview = await deleteGameOrphanImages(root, { confirm: false });
    expect(preview.deleted).toEqual([]);
    expect((await readGameImage(root, game.folderName, avatar)).ok).toBe(true);
    expect((await readGameImage(root, game.folderName, extra)).ok).toBe(true);
    expect((await readGameImage(root, game.folderName, `game_image:${orphan}`)).ok).toBe(true);
  });

  it('deletes only the orphan after confirmation', async () => {
    const { root, game, avatar, extra, orphan } = await ready();
    const removed = await deleteGameOrphanImages(root, { confirm: true });
    expect(removed.ok).toBe(true);
    expect(removed.deleted.map((item) => item.fileName)).toEqual([orphan]);
    expect((await readGameImage(root, game.folderName, avatar)).ok).toBe(true);
    expect((await readGameImage(root, game.folderName, extra)).ok).toBe(true);
    expect((await readGameImage(root, game.folderName, `game_image:${orphan}`)).ok).toBe(false);
  });

  it('aborts when a package cannot be read and leaves images in place', async () => {
    const { root, game, orphan } = await ready();
    const folder = root.dirs.get('games').dirs.get(game.folderName);
    folder.files.set(GAME_PACKAGE_FILE_NAME, '{');
    const plan = await planGameOrphanImages(root);
    expect(plan.ok).toBe(false);
    expect(plan.reason).toBe('cleanup_aborted');
    expect(folder.dirs.get('images').files.has(orphan)).toBe(true);
  });

  it('does not delete unsafe names or files outside images/', async () => {
    const { root, game } = await ready();
    const folder = root.dirs.get('games').dirs.get(game.folderName);
    const imagesDir = folder.dirs.get('images');
    imagesDir.files.set('notes.txt', 'khong phai anh');
    folder.files.set('secret.txt', 'ngoai images');
    const removed = await deleteGameOrphanImages(root, { confirm: true });
    expect(removed.ok).toBe(true);
    expect(imagesDir.files.has('notes.txt')).toBe(true);
    expect(folder.files.has('secret.txt')).toBe(true);
    expect(folder.files.has(GAME_PACKAGE_FILE_NAME)).toBe(true);
  });

  it('reports a partial delete without claiming the cleanup finished', async () => {
    const { root, game } = await ready();
    await writeGameImageBytes(root, game.folderName, {
      fileName: 'orphan-b.png',
      mime: 'image/png',
      bytes: new Uint8Array([3, 3, 3]),
    });
    const imagesDir = root.dirs.get('games').dirs.get(game.folderName).dirs.get('images');
    const original = imagesDir.removeEntry.bind(imagesDir);
    let calls = 0;
    imagesDir.removeEntry = async (name, options) => {
      calls += 1;
      if (calls > 1) throw new Error('locked');
      return original(name, options);
    };
    const removed = await deleteGameOrphanImages(root, { confirm: true });
    expect(removed.ok).toBe(false);
    expect(removed.reason).toBe('partial_delete');
    expect(removed.deleted).toHaveLength(1);
    expect(removed.remaining.length).toBeGreaterThan(0);
  });
});
