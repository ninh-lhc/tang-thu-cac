/**
 * Test hook CRUD Game library — mock ops + directory deps.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useGameLibrary } from './useGameLibrary.js';

vi.mock('./lib/gameLibraryOps.js', () => ({
  createGame: vi.fn(async () => ({
    ok: true,
    catalog: { schemaKind: 'ttc-game-catalog', games: [{ id: 'g1', title: 'A', folderName: 'a' }] },
    pkg: { id: 'g1', title: 'A', folderName: 'a', groups: [] },
    game: { id: 'g1', title: 'A', folderName: 'a' },
  })),
  updateGameMetadata: vi.fn(),
  deleteGame: vi.fn(),
  loadGamePackageForCatalogEntry: vi.fn(),
  createGroup: vi.fn(),
  renameGroup: vi.fn(),
  reorderGroups: vi.fn(),
  deleteGroup: vi.fn(),
}));

import { createGame } from './lib/gameLibraryOps.js';

afterEach(() => cleanup());

function Probe({ catalog, status }) {
  const dirRef = { current: { name: 'root' } };
  const [cat, setCat] = React.useState(catalog);
  const api = useGameLibrary({
    getDirHandle: () => dirRef.current,
    catalog: cat,
    status,
    replaceCatalog: setCat,
  });
  return (
    <div>
      <div data-testid="can-write">{String(api.canWrite)}</div>
      <div data-testid="message">{api.message}</div>
      <div data-testid="games">{cat?.games?.length ?? 0}</div>
      <button
        type="button"
        onClick={() => {
          void api.createNewGame({ title: 'A' });
        }}
      >
        create
      </button>
    </div>
  );
}

describe('useGameLibrary', () => {
  it('does not import Story persistence', () => {
    const source = readFileSync(path.resolve('src/useGameLibrary.js'), 'utf8');
    expect(source).not.toMatch(/directoryHandleStore|useAppPersistence|tangthu_|index\.json/);
  });

  it('refuses writes when catalog is not connected', async () => {
    const user = userEvent.setup();
    render(<Probe catalog={null} status="disconnected" />);
    expect(screen.getByTestId('can-write').textContent).toBe('false');
    await user.click(screen.getByRole('button', { name: 'create' }));
    await waitFor(() => expect(screen.getByTestId('message').textContent).toMatch(/kết nối/i));
    expect(createGame).not.toHaveBeenCalled();
  });

  it('creates a game when connected and replaces catalog', async () => {
    const user = userEvent.setup();
    render(
      <Probe
        catalog={{ schemaKind: 'ttc-game-catalog', games: [] }}
        status="connected"
      />
    );
    expect(screen.getByTestId('can-write').textContent).toBe('true');
    await user.click(screen.getByRole('button', { name: 'create' }));
    await waitFor(() => expect(createGame).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('games').textContent).toBe('1'));
  });
});
