// Kiểm tra khung giao diện vùng Game, kết nối và CRUD metadata (G4).
// Vitest. Mock hooks để không đụng IndexedDB/FS thật.

import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SAMPLE_GAMES } from './appGameSampleData.js';

const connectGameDirectory = vi.fn(async () => ({ ok: true }));
const createNewGame = vi.fn(async () => ({
  ok: true,
  catalog: {
    schemaKind: 'ttc-game-catalog',
    dataVersion: 1,
    games: [{ id: 'game_live', title: 'Kho Thật', blurb: 'Từ catalog', folderName: 'kho-that' }],
  },
  game: { id: 'game_live', title: 'Kho Thật', folderName: 'kho-that' },
}));
const openGame = vi.fn(async () => ({
  ok: true,
  pkg: {
    id: 'game_live',
    title: 'Kho Thật',
    blurb: 'Từ catalog',
    folderName: 'kho-that',
    groups: [{ id: 'grp_1', label: 'Nhóm A', sortOrder: 0 }],
  },
}));
const replaceCatalog = vi.fn();

let mockStatus = 'disconnected';
let mockCatalog = null;
let mockOpenGameId = null;
let mockOpenPackage = null;
let mockGroups = [];

vi.mock('./useGameDirectory.js', () => ({
  useGameDirectory: () => ({
    status: mockStatus,
    busy: false,
    catalog: mockCatalog,
    rootLabel: mockStatus === 'connected' ? 'GameRoot' : '',
    message: mockStatus === 'connected' ? 'Đã kết nối.' : 'Chưa kết nối thư mục dữ liệu Game.',
    getDirHandle: () => (mockStatus === 'connected' ? { name: 'GameRoot' } : null),
    replaceCatalog,
    connectGameDirectory,
    requestGameAccessAgain: vi.fn(),
    initializeMissingCatalog: vi.fn(),
    disconnectGameDirectory: vi.fn(),
  }),
}));

vi.mock('./useGameLibrary.js', () => ({
  useGameLibrary: () => ({
    canWrite: mockStatus === 'connected' && Boolean(mockCatalog),
    busy: false,
    message: '',
    openGameId: mockOpenGameId,
    openPackage: mockOpenPackage,
    groups: mockGroups,
    openGame,
    closeGame: vi.fn(),
    createNewGame,
    editGame: vi.fn(),
    removeGame: vi.fn(),
    addGroup: vi.fn(),
    editGroupLabel: vi.fn(),
    moveGroups: vi.fn(),
    removeGroup: vi.fn(),
    addCard: vi.fn(),
    editCard: vi.fn(),
    removeCard: vi.fn(),
    attachCardImage: vi.fn(),
    detachCardImage: vi.fn(),
    resolveImage: vi.fn(),
    saveFieldsTemplate: vi.fn(),
    saveBuild: vi.fn(),
    removeBuild: vi.fn(),
    saveProgress: vi.fn(),
    appendUpgrade: vi.fn(),
    editUpgrade: vi.fn(),
    removeUpgrade: vi.fn(),
    saveAccountBasics: vi.fn(),
    saveAccountRequirement: vi.fn(),
    removeAccountRequirement: vi.fn(),
    appendAccountUpgrade: vi.fn(),
    editAccountUpgrade: vi.fn(),
    removeAccountUpgrade: vi.fn(),
    saveReferenceSource: vi.fn(),
    removeReferenceSource: vi.fn(),
    saveCardReferenceSource: vi.fn(),
    removeCardReferenceSource: vi.fn(),
  }),
}));

import { AppGameWorkspace } from './AppGameWorkspace.jsx';

beforeEach(() => {
  mockStatus = 'disconnected';
  mockCatalog = null;
  mockOpenGameId = null;
  mockOpenPackage = null;
  mockGroups = [];
});

afterEach(() => {
  cleanup();
  connectGameDirectory.mockClear();
  createNewGame.mockClear();
  openGame.mockClear();
});

const source = readFileSync(path.resolve('src/AppGameWorkspace.jsx'), 'utf8');
const sampleSource = readFileSync(path.resolve('src/appGameSampleData.js'), 'utf8');
const cssSource = readFileSync(path.resolve('src/AppGameWorkspace.css'), 'utf8');

describe('AppGameWorkspace', () => {
  it('keeps Game UI free of story persistence APIs', () => {
    const combined = `${source}\n${sampleSource}`;
    expect(combined).not.toMatch(
      /useAppPersistence|useAppShellState|directoryHandleStore|useAppDirectoryBackup|localStorage|indexedDB|sessionStorage/
    );
    expect(source).not.toMatch(/from ['"]\.\/App\.jsx['"]|from ['"]\.\/useAppPersistence|from ['"]\.\/useAppShellState|from ['"]\.\/useAppDirectoryBackup/);
    expect(source).not.toMatch(/showDirectoryPicker/);
    expect(cssSource).toMatch(/\.game-workspace/);
    expect(cssSource).toMatch(/--game-/);
    expect(cssSource).not.toMatch(/var\(--tt-/);
  });

  it('shows connection panel and sample illustration when disconnected', () => {
    render(<AppGameWorkspace onBack={vi.fn()} />);
    expect(screen.getByTestId('game-workspace')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Bách khoa Game' })).toBeTruthy();
    expect(screen.getByTestId('game-connection-panel')).toBeTruthy();
    expect(screen.getByTestId('game-connect-button')).toBeTruthy();
    expect(screen.getAllByText(/mẫu tĩnh/i).length).toBeGreaterThan(0);
    expect(screen.getByTestId(`game-sample-card-${SAMPLE_GAMES[0].id}`)).toBeTruthy();
    expect(screen.queryByTestId('game-create-button')).toBeNull();
  });

  it('calls connect only when the user clicks the connect button', async () => {
    const user = userEvent.setup();
    render(<AppGameWorkspace onBack={vi.fn()} />);
    expect(connectGameDirectory).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('game-connect-button'));
    expect(connectGameDirectory).toHaveBeenCalledTimes(1);
  });

  it('calls onBack when returning to the zone chooser', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    render(<AppGameWorkspace onBack={onBack} />);
    await user.click(screen.getByRole('button', { name: 'Quay lại chọn vùng' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('opens sample illustration without mounting story hooks', async () => {
    const user = userEvent.setup();
    render(<AppGameWorkspace onBack={vi.fn()} />);
    await user.click(screen.getByTestId(`game-sample-card-${SAMPLE_GAMES[0].id}`));
    expect(screen.getByRole('heading', { name: SAMPLE_GAMES[0].name })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Nhóm nội dung' })).toBeTruthy();
    expect(screen.getAllByTestId('game-entity-card').length).toBeGreaterThan(0);
  });

  it('shows empty catalog library and create controls when connected', () => {
    mockStatus = 'connected';
    mockCatalog = { schemaKind: 'ttc-game-catalog', dataVersion: 1, games: [] };
    render(<AppGameWorkspace onBack={vi.fn()} />);
    expect(screen.getByTestId('game-empty-library')).toBeTruthy();
    expect(screen.getByTestId('game-create-button')).toBeTruthy();
    expect(screen.queryByTestId(`game-sample-card-${SAMPLE_GAMES[0].id}`)).toBeNull();
  });

  it('opens create modal and submits createNewGame only when connected', async () => {
    mockStatus = 'connected';
    mockCatalog = { schemaKind: 'ttc-game-catalog', dataVersion: 1, games: [] };
    const user = userEvent.setup();
    render(<AppGameWorkspace onBack={vi.fn()} />);
    await user.click(screen.getByTestId('game-create-button'));
    expect(screen.getByTestId('game-form-modal')).toBeTruthy();
    await user.type(screen.getByTestId('game-form-title-input'), 'Kho Mới');
    await user.click(screen.getByTestId('game-form-submit'));
    expect(createNewGame).toHaveBeenCalledWith({ title: 'Kho Mới', blurb: '' });
  });

  it('shows collection layout and keeps account/sources behind secondary actions', async () => {
    const user = userEvent.setup();
    mockStatus = 'connected';
    mockCatalog = {
      schemaKind: 'ttc-game-catalog',
      dataVersion: 1,
      games: [{ id: 'game_live', title: 'Kho Thật', blurb: 'Từ catalog', folderName: 'kho-that' }],
    };
    mockOpenGameId = 'game_live';
    mockGroups = [
      {
        id: 'grp_1',
        label: 'Nhân vật',
        sortOrder: 0,
        cards: [{ id: 'card_1', groupId: 'grp_1', name: 'Lan', tags: ['hoa'], dynamicData: {}, levels: [] }],
      },
      { id: 'grp_2', label: 'Công trình', sortOrder: 1, cards: [] },
    ];
    mockOpenPackage = {
      id: 'game_live',
      title: 'Kho Thật',
      blurb: 'Từ catalog',
      folderName: 'kho-that',
      groups: mockGroups,
      accountProfile: { basics: {}, nextRequirements: [], upgradeHistory: [] },
      referenceSources: [],
    };
    render(<AppGameWorkspace onBack={vi.fn()} />);
    expect(screen.getByTestId('game-collection-layout')).toBeTruthy();
    expect(screen.getByTestId('game-groups-nav')).toBeTruthy();
    expect(screen.getByTestId('game-group-grp_1').textContent).toContain('1');
    expect(screen.getByTestId('game-group-grp_2').textContent).toContain('0');
    expect(screen.getByTestId('game-card-open-card_1')).toBeTruthy();
    expect(screen.queryByTestId('game-account-panel')).toBeNull();
    expect(screen.queryByTestId('game-pkg-lookup')).toBeNull();
    expect(screen.queryByTestId(`game-sample-card-${SAMPLE_GAMES[0].id}`)).toBeNull();

    await user.click(screen.getByTestId('game-group-grp_2'));
    expect(screen.queryByTestId('game-card-open-card_1')).toBeNull();
    expect(screen.getByTestId('game-empty-group')).toBeTruthy();

    await user.click(screen.getByTestId('game-group-grp_1'));
    await user.click(screen.getByTestId('game-card-open-card_1'));
    expect(screen.getByTestId('game-card-detail')).toBeTruthy();
    expect(screen.queryByTestId('game-card-list')).toBeNull();
    await user.click(screen.getByTestId('game-card-detail-close'));
    expect(screen.getByTestId('game-card-list')).toBeTruthy();

    await user.click(screen.getByTestId('game-open-account'));
    expect(screen.getByTestId('game-account-panel')).toBeTruthy();
    await user.click(screen.getByTestId('game-open-sources'));
    expect(screen.queryByTestId('game-account-panel')).toBeNull();
    expect(screen.getByTestId('game-pkg-lookup')).toBeTruthy();
  });
});
