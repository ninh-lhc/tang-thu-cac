/**
 * Test hook kết nối thư mục Game — mock picker + FS + handle store.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GAME_CATALOG_SCHEMA_KIND, GAME_DATA_VERSION } from './lib/gameSchema.js';
import {
  GAME_CATALOG_FILE_NAME,
  STORY_INDEX_FILE_NAME,
} from './lib/gameCatalogStorage.js';
import { useGameDirectory } from './useGameDirectory.js';

afterEach(() => cleanup());

function createMemoryDirectory(initialFiles = {}) {
  const files = new Map(Object.entries(initialFiles));
  const writes = [];
  return {
    kind: 'directory',
    name: 'GameRootMock',
    files,
    writes,
    queryPermission: vi.fn(async () => 'granted'),
    requestPermission: vi.fn(async () => 'granted'),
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
        async getFile() {
          return { async text() { return files.get(name) ?? ''; } };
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

function HookProbe(props) {
  const api = useGameDirectory(props.options);
  return (
    <div>
      <div data-testid="status">{api.status}</div>
      <div data-testid="message">{api.message}</div>
      <div data-testid="root">{api.rootLabel}</div>
      <div data-testid="games-count">{api.catalog?.games?.length ?? 'none'}</div>
      <button type="button" onClick={() => void api.connectGameDirectory()}>
        connect
      </button>
      <button type="button" onClick={() => void api.requestGameAccessAgain()}>
        permission
      </button>
      <button type="button" onClick={() => void api.initializeMissingCatalog()}>
        init-catalog
      </button>
    </div>
  );
}

describe('useGameDirectory', () => {
  it('does not import Story persistence modules', () => {
    const source = readFileSync(path.resolve('src/useGameDirectory.js'), 'utf8');
    expect(source).not.toMatch(/directoryHandleStore|useAppPersistence|useAppDirectoryBackup|tangthu_/);
    expect(source).not.toMatch(/from ['"].*\/App\.jsx['"]/);
  });

  it('does not open picker or write files on boot without a saved handle', async () => {
    const showDirectoryPicker = vi.fn();
    const loadGameDirectoryHandle = vi.fn(async () => ({ ok: true, handle: null }));
    render(
      <HookProbe
        options={{
          showDirectoryPicker,
          loadGameDirectoryHandle,
          saveGameDirectoryHandle: vi.fn(),
          clearGameDirectoryHandle: vi.fn(),
        }}
      />
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('disconnected'));
    expect(showDirectoryPicker).not.toHaveBeenCalled();
  });

  it('opens picker only after the connect button and creates game-catalog.json', async () => {
    const user = userEvent.setup();
    const dir = createMemoryDirectory();
    const showDirectoryPicker = vi.fn(async () => dir);
    const saveGameDirectoryHandle = vi.fn(async () => ({ ok: true }));
    render(
      <HookProbe
        options={{
          showDirectoryPicker,
          loadGameDirectoryHandle: async () => ({ ok: true, handle: null }),
          saveGameDirectoryHandle,
          clearGameDirectoryHandle: vi.fn(),
        }}
      />
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('disconnected'));
    expect(showDirectoryPicker).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'connect' }));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('connected'));
    expect(showDirectoryPicker).toHaveBeenCalledTimes(1);
    expect(dir.files.has(GAME_CATALOG_FILE_NAME)).toBe(true);
    expect(dir.files.has(STORY_INDEX_FILE_NAME)).toBe(false);
    expect(dir.writes).toEqual([GAME_CATALOG_FILE_NAME]);
    expect(saveGameDirectoryHandle).toHaveBeenCalledWith(dir);
    const saved = JSON.parse(dir.files.get(GAME_CATALOG_FILE_NAME));
    expect(saved.schemaKind).toBe(GAME_CATALOG_SCHEMA_KIND);
    expect(saved.dataVersion).toBe(GAME_DATA_VERSION);
    expect(saved.games).toEqual([]);
  });

  it.each([
    [STORY_INDEX_FILE_NAME, '{}'],
    ['db.json', JSON.stringify({ novels: [] })],
  ])('rejects story roots with %s without writing or saving the handle', async (fileName, payload) => {
    const user = userEvent.setup();
    const dir = createMemoryDirectory({ [fileName]: payload });
    const saveGameDirectoryHandle = vi.fn(async () => ({ ok: true }));
    render(
      <HookProbe
        options={{
          showDirectoryPicker: async () => dir,
          loadGameDirectoryHandle: async () => ({ ok: true, handle: null }),
          saveGameDirectoryHandle,
          clearGameDirectoryHandle: vi.fn(),
        }}
      />
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('disconnected'));
    await user.click(screen.getByRole('button', { name: 'connect' }));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'));
    expect(dir.writes).toEqual([]);
    expect(dir.files.has(GAME_CATALOG_FILE_NAME)).toBe(false);
    expect(saveGameDirectoryHandle).not.toHaveBeenCalled();
    expect(screen.getByTestId('message').textContent).toMatch(/Truyện|index\.json/i);
  });

  it.each(['granted', 'prompt'])(
    'blocks a remembered Game folder containing a Story index with permission %s', async (permission) => {
      const dir = createMemoryDirectory({
        'index.backup.json': '{}',
        [GAME_CATALOG_FILE_NAME]: JSON.stringify({
          schemaKind: GAME_CATALOG_SCHEMA_KIND,
          dataVersion: GAME_DATA_VERSION,
          games: [],
        }),
      });
      dir.queryPermission.mockResolvedValue(permission);
      render(<HookProbe options={{ loadGameDirectoryHandle: async () => ({ ok: true, handle: dir }) }} />);

      if (permission === 'prompt') {
        await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('needs_permission'));
        await userEvent.setup().click(screen.getByRole('button', { name: 'permission' }));
      }
      await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'));
      expect(screen.getByTestId('message').textContent).toContain('danh mục Truyện');
      expect(screen.getByTestId('games-count').textContent).toBe('none');
      expect(dir.writes).toEqual([]);
    },
  );

  it('reads a valid existing catalog and rejects corrupt catalog without overwrite', async () => {
    const user = userEvent.setup();
    const validDir = createMemoryDirectory({
      [GAME_CATALOG_FILE_NAME]: JSON.stringify({
        schemaKind: GAME_CATALOG_SCHEMA_KIND,
        dataVersion: GAME_DATA_VERSION,
        games: [{ id: 'g1', title: 'A', folderName: 'a' }],
      }),
    });
    const saveGameDirectoryHandle = vi.fn(async () => ({ ok: true }));
    const { unmount } = render(
      <HookProbe
        options={{
          showDirectoryPicker: async () => validDir,
          loadGameDirectoryHandle: async () => ({ ok: true, handle: null }),
          saveGameDirectoryHandle,
          clearGameDirectoryHandle: vi.fn(),
        }}
      />
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('disconnected'));
    await user.click(screen.getByRole('button', { name: 'connect' }));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('connected'));
    expect(screen.getByTestId('games-count').textContent).toBe('1');
    expect(validDir.writes).toEqual([]);
    unmount();

    const badDir = createMemoryDirectory({ [GAME_CATALOG_FILE_NAME]: '{bad' });
    const saveBad = vi.fn(async () => ({ ok: true }));
    render(
      <HookProbe
        options={{
          showDirectoryPicker: async () => badDir,
          loadGameDirectoryHandle: async () => ({ ok: true, handle: null }),
          saveGameDirectoryHandle: saveBad,
          clearGameDirectoryHandle: vi.fn(),
        }}
      />
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('disconnected'));
    await user.click(screen.getByRole('button', { name: 'connect' }));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('error'));
    expect(badDir.writes).toEqual([]);
    expect(saveBad).not.toHaveBeenCalled();
  });

  it('does not write when permission is denied', async () => {
    const user = userEvent.setup();
    const dir = createMemoryDirectory();
    dir.requestPermission = vi.fn(async () => 'denied');
    const saveGameDirectoryHandle = vi.fn(async () => ({ ok: true }));
    render(
      <HookProbe
        options={{
          showDirectoryPicker: async () => dir,
          loadGameDirectoryHandle: async () => ({ ok: true, handle: null }),
          saveGameDirectoryHandle,
          clearGameDirectoryHandle: vi.fn(),
        }}
      />
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('disconnected'));
    await user.click(screen.getByRole('button', { name: 'connect' }));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('needs_permission'));
    expect(dir.writes).toEqual([]);
    expect(saveGameDirectoryHandle).not.toHaveBeenCalled();
  });

  it('restored handle with prompt permission does not write until user grants access', async () => {
    const handle = createMemoryDirectory({
      [GAME_CATALOG_FILE_NAME]: JSON.stringify({
        schemaKind: GAME_CATALOG_SCHEMA_KIND,
        dataVersion: GAME_DATA_VERSION,
        games: [],
      }),
    });
    handle.queryPermission = vi.fn(async () => 'prompt');
    handle.requestPermission = vi.fn(async () => 'granted');
    const showDirectoryPicker = vi.fn();
    render(
      <HookProbe
        options={{
          showDirectoryPicker,
          loadGameDirectoryHandle: async () => ({ ok: true, handle }),
          saveGameDirectoryHandle: vi.fn(),
          clearGameDirectoryHandle: vi.fn(),
        }}
      />
    );
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('needs_permission'));
    expect(showDirectoryPicker).not.toHaveBeenCalled();
    expect(handle.writes).toEqual([]);

    await userEvent.setup().click(screen.getByRole('button', { name: 'permission' }));
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('connected'));
    expect(handle.writes).toEqual([]);
  });
});
