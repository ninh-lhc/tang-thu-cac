import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAME_PACKAGE_SCHEMA_KIND } from './gameSchema.js';
import { createNestedMemoryDirectory } from './gameNestedFsMock.js';
import {
  GAME_PACKAGE_FILE_NAME,
  GAME_PACKAGES_DIR_NAME,
  buildEmptyGamePackage,
  readGamePackage,
  writeGamePackage,
} from './gamePackageStorage.js';

describe('gamePackageStorage', () => {
  it('keeps package I/O off Story modules and index.json', () => {
    const source = readFileSync(path.resolve('src/lib/gamePackageStorage.js'), 'utf8');
    expect(source).not.toMatch(/directoryHandleStore|useAppPersistence|tangthu_|last_root_directory/);
    expect(source).not.toMatch(/['"]index\.json['"]/);
    expect(source).toContain(GAME_PACKAGES_DIR_NAME);
    expect(source).toContain(GAME_PACKAGE_FILE_NAME);
  });

  it('writes and reads games/<folderName>/game-package.json', async () => {
    const root = createNestedMemoryDirectory();
    const pkg = buildEmptyGamePackage({
      id: 'game_1',
      title: 'Arena',
      folderName: 'arena',
    });
    const written = await writeGamePackage(root, 'arena', pkg);
    expect(written.ok).toBe(true);
    expect(written.pkg.schemaKind).toBe(GAME_PACKAGE_SCHEMA_KIND);

    const gamesDir = root.dirs.get(GAME_PACKAGES_DIR_NAME);
    expect(gamesDir).toBeTruthy();
    const folder = gamesDir.dirs.get('arena');
    expect(folder.files.has(GAME_PACKAGE_FILE_NAME)).toBe(true);
    expect(folder.files.has('index.json')).toBe(false);

    const read = await readGamePackage(root, 'arena');
    expect(read.ok).toBe(true);
    expect(read.pkg.id).toBe('game_1');
    expect(read.pkg.folderName).toBe('arena');
  });

  it('rejects unsafe folder segments', async () => {
    const root = createNestedMemoryDirectory();
    const pkg = buildEmptyGamePackage({ id: 'g', title: 'X', folderName: 'x' });
    const result = await writeGamePackage(root, '../escape', pkg);
    expect(result.ok).toBe(false);
    expect(result.error?.message || '').toMatch(/không hợp lệ|không an toàn/);
  });
});
