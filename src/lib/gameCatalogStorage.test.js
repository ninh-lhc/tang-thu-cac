/**
 * Test đọc/ghi game-catalog.json trên mock File System Access API.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GAME_CATALOG_SCHEMA_KIND,
  GAME_DATA_VERSION,
} from './gameSchema.js';
import {
  GAME_CATALOG_BACKUP_FILE_NAME,
  GAME_CATALOG_FILE_NAME,
  STORY_INDEX_BACKUP_FILE_NAME,
  STORY_INDEX_FILE_NAME,
  buildEmptyGameCatalog,
  initializeEmptyGameCatalog,
  inspectGameRoot,
  readGameCatalog,
  writeGameCatalog,
} from './gameCatalogStorage.js';

function createMemoryDirectory(initialFiles = {}) {
  /** @type {Map<string, string>} */
  const files = new Map(Object.entries(initialFiles));
  const writes = [];

  return {
    kind: 'directory',
    name: 'GameRootMock',
    files,
    writes,
    async getFileHandle(name, options = {}) {
      if (!files.has(name)) {
        if (!options.create) {
          const error = new Error(`missing file ${name}`);
          error.name = 'NotFoundError';
          throw error;
        }
        files.set(name, '');
      }
      return {
        kind: 'file',
        name,
        async getFile() {
          return {
            async text() {
              return files.get(name) ?? '';
            },
          };
        },
        async createWritable() {
          let buffer = '';
          return {
            async write(chunk) {
              buffer += typeof chunk === 'string' ? chunk : String(chunk);
            },
            async close() {
              files.set(name, buffer);
              writes.push(name);
            },
          };
        },
      };
    },
  };
}

describe('gameCatalogStorage', () => {
  it('does not import Story persistence modules', () => {
    const source = readFileSync(path.resolve('src/lib/gameCatalogStorage.js'), 'utf8');
    expect(source).not.toMatch(/directoryHandleStore|useAppPersistence|tangthu_|last_root_directory/);
    expect(source).not.toMatch(/['"]index\.json['"].*create:\s*true/);
  });

  it('detects a Game backup without a primary catalog', async () => {
    const dir = createMemoryDirectory({ [GAME_CATALOG_BACKUP_FILE_NAME]: '{}' });
    expect(await inspectGameRoot(dir)).toMatchObject({
      ok: true, looksLikeStoryRoot: false, hasCatalog: false, hasCatalogBackup: true,
    });
    expect(dir.writes).toEqual([]);
  });

  it('inspects story roots without writing', async () => {
    const dir = createMemoryDirectory({
      [STORY_INDEX_FILE_NAME]: JSON.stringify({ metadata: [], config: [] }),
    });
    const inspected = await inspectGameRoot(dir);
    expect(inspected.ok).toBe(true);
    expect(inspected.looksLikeStoryRoot).toBe(true);
    expect(dir.writes).toEqual([]);

    const withBackup = createMemoryDirectory({
      [STORY_INDEX_BACKUP_FILE_NAME]: '{}',
    });
    expect((await inspectGameRoot(withBackup)).looksLikeStoryRoot).toBe(true);
  });

  it('creates an empty game-catalog.json and never writes index.json', async () => {
    const dir = createMemoryDirectory();
    const result = await initializeEmptyGameCatalog(dir);
    expect(result.ok).toBe(true);
    expect(result.catalog.schemaKind).toBe(GAME_CATALOG_SCHEMA_KIND);
    expect(result.catalog.dataVersion).toBe(GAME_DATA_VERSION);
    expect(result.catalog.games).toEqual([]);
    expect(dir.files.has(GAME_CATALOG_FILE_NAME)).toBe(true);
    expect(dir.files.has(STORY_INDEX_FILE_NAME)).toBe(false);
    expect(dir.files.has(STORY_INDEX_BACKUP_FILE_NAME)).toBe(false);
    expect(dir.writes).toEqual([GAME_CATALOG_FILE_NAME]);
  });

  it('refuses to initialize when story index files are present', async () => {
    const dir = createMemoryDirectory({
      [STORY_INDEX_FILE_NAME]: '{}',
    });
    const result = await initializeEmptyGameCatalog(dir);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('story_root_rejected');
    expect(dir.writes).toEqual([]);
    expect(dir.files.has(GAME_CATALOG_FILE_NAME)).toBe(false);
  });

  it('reads a valid catalog', async () => {
    const catalog = buildEmptyGameCatalog({
      games: [{ id: 'g1', title: 'A', folderName: 'a' }],
    });
    const dir = createMemoryDirectory({
      [GAME_CATALOG_FILE_NAME]: JSON.stringify(catalog),
    });
    const result = await readGameCatalog(dir);
    expect(result.ok).toBe(true);
    expect(result.catalog.games[0].id).toBe('g1');
    expect(dir.writes).toEqual([]);
  });

  it('rejects broken json, wrong schema, and story payloads without overwrite', async () => {
    const broken = createMemoryDirectory({ [GAME_CATALOG_FILE_NAME]: '{not-json' });
    expect((await readGameCatalog(broken)).reason).toBe('invalid_json');
    expect(broken.writes).toEqual([]);

    const wrongKind = createMemoryDirectory({
      [GAME_CATALOG_FILE_NAME]: JSON.stringify({ schemaKind: 'nope', dataVersion: 1, games: [] }),
    });
    expect((await readGameCatalog(wrongKind)).reason).toBe('invalid_catalog');
    expect(wrongKind.writes).toEqual([]);

    const story = createMemoryDirectory({
      [GAME_CATALOG_FILE_NAME]: JSON.stringify({ metadata: [], config: [] }),
    });
    expect((await readGameCatalog(story)).reason).toBe('story_payload_rejected');
    expect(story.writes).toEqual([]);
  });

  it('surfaces write failures instead of reporting success', async () => {
    const dir = createMemoryDirectory();
    dir.getFileHandle = async () => ({
      async createWritable() {
        throw new Error('disk locked');
      },
    });
    const result = await writeGameCatalog(dir, buildEmptyGameCatalog());
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('write_failed');
  });
});
