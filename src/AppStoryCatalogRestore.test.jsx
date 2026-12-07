// Kiểm tra thư viện sau khi mở lại App bằng handle đã lưu, kể cả bước ghi lại index.
// Thư mục và file chỉ tồn tại trong bộ nhớ của test.
// Theo dõi cả hai bản index để phát hiện việc âm thầm xóa truyện sau khi đã tìm thấy.
import React, { StrictMode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App.jsx';
import { clearPersistedDirectoryHandle, loadPersistedDirectoryHandle } from './lib/directoryHandleStore.js';
import { readNovelCatalog } from './lib/recoverNovelCatalog.js';

vi.mock('./lib/directoryHandleStore.js', async (load) => ({
  ...await load(),
  loadPersistedDirectoryHandle: vi.fn(),
  clearPersistedDirectoryHandle: vi.fn(),
}));

function jsonFile(value) {
  let text = JSON.stringify(value);
  return {
    kind: 'file',
    getFile: async () => ({ text: async () => text }),
    createWritable: async () => ({
      write: async (next) => { text = next; },
      close: async () => {},
    }),
    json: () => JSON.parse(text),
  };
}

function directory(children, name = 'Library') {
  function get(name, kind) {
    const child = children[name];
    if (child?.kind !== kind) throw new DOMException(name, 'NotFoundError');
    return child;
  }
  return {
    name, kind: 'directory',
    entries: () => Object.entries(children),
    getDirectoryHandle: async (key) => get(key, 'directory'),
    getFileHandle: async (key, options = {}) => {
      if (options.create && !children[key]) children[key] = jsonFile(null);
      return get(key, 'file');
    },
    queryPermission: async () => 'granted',
  };
}

const story = { id: 'n1', title: 'Truyện đã lưu', data: {} };
const entry = { id: story.id, title: story.title, rating: 5 };

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it.each(['renamed', 'NotAllowedError', 'NotReadableError'])(
  'keeps the story visible and in both catalogs after reopening (%s)', async (scenario) => {
    const manifest = jsonFile(story);
    const metadata = scenario === 'renamed' ? [] : [entry];
    if (scenario !== 'renamed') {
      manifest.getFile = async () => { throw new DOMException('Unavailable', scenario); };
    }
    const files = {
      'index.json': jsonFile({ metadata, novelStats: { n1: {} } }),
      'New folder': directory({ 'story-PC.json': manifest }),
    };
    const root = directory(files);
    const picker = vi.fn();
    vi.stubGlobal('showDirectoryPicker', picker);
    vi.mocked(loadPersistedDirectoryHandle).mockResolvedValue(root);
    const view = render(<StrictMode><App /></StrictMode>);
    await waitFor(() => {
      const expected = scenario === 'renamed' ? { id: story.id, title: story.title, folderName: 'New folder' } : entry;
      expect(files['index.backup.json']?.json()?.metadata).toEqual([expect.objectContaining(expected)]);
    });
    expect(screen.getAllByText(entry.title).length).toBeGreaterThan(0);
    expect(files['index.json'].json().metadata).toEqual(files['index.backup.json'].json().metadata);
    expect(manifest.json()).toEqual(story);
    view.unmount();
    render(<StrictMode><App /></StrictMode>);
    await waitFor(() => expect(screen.getAllByText(entry.title).length).toBeGreaterThan(0));
    expect(picker).not.toHaveBeenCalled();
  },
);

it('reconciles moved and legacy stories by ID, retaining statistics only for surviving entries', async () => {
  const deleted = { id: 'deleted', title: 'Đã xóa' };
  const legacy = { id: 'old', title: 'Cũ', data: {} };
  const root = directory({
    'index.json': jsonFile({ metadata: [{ ...entry, folderName: 'Previous' }, deleted], novelStats: { n1: {}, deleted: {} } }),
    'Previous': directory({}),
    'Moved': directory({ 'renamed.json': jsonFile(story) }),
    novels: directory({ 'old.json': jsonFile(legacy) }),
  });
  const { snapshot } = await readNovelCatalog(root);
  expect(snapshot.metadata).toEqual([
    { ...entry, folderName: 'Moved' }, expect.objectContaining({ id: 'old' }),
  ]);
  expect(snapshot.novelStats).toEqual({ n1: {} });
});

it('preserves an indexed folder whose manifest is still syncing', async () => {
  const root = directory({
    'index.json': jsonFile({ metadata: [entry] }),
    [story.title]: directory({ data: directory({}) }),
  });
  expect((await readNovelCatalog(root)).snapshot.metadata).toEqual([entry]);
});

it('blocks a remembered folder containing both catalogs without rewriting Story data', async () => {
  const index = { metadata: [entry] };
  const files = {
    'index.json': jsonFile(index),
    'game-catalog.json': jsonFile({ schemaKind: 'ttc-game-catalog', games: [] }),
    'Moved': directory({ 'renamed.json': jsonFile(story) }),
  };
  vi.mocked(loadPersistedDirectoryHandle).mockResolvedValue(directory(files));
  render(<StrictMode><App /></StrictMode>);
  expect(await screen.findByText(/thư mục này có danh mục Game/i)).toBeTruthy();
  expect(screen.queryAllByText(story.title)).toHaveLength(0);
  expect(files['index.json'].json()).toEqual(index);
  expect(files['index.backup.json']).toBeUndefined();
});

it('remembers a temporarily denied folder and reopens it with read permission alone', async () => {
  const files = {
    'index.json': jsonFile({ metadata: [entry], novelStats: { n1: {} } }),
    'Moved': directory({ 'copy-PC.json': jsonFile(story) }),
  };
  const root = directory(files);
  let read = 'denied';
  root.queryPermission = vi.fn(async ({ mode }) => mode === 'read' ? read : 'denied');
  root.requestPermission = vi.fn(async () => 'denied');
  const picker = vi.fn();
  vi.stubGlobal('showDirectoryPicker', picker);
  vi.mocked(loadPersistedDirectoryHandle).mockResolvedValue(root);
  const first = render(<App />);
  await waitFor(() => expect(root.queryPermission).toHaveBeenCalledWith({ mode: 'read' }));
  first.unmount();
  expect(clearPersistedDirectoryHandle).not.toHaveBeenCalled();
  read = 'granted';
  render(<App />);
  await waitFor(() => expect(screen.getAllByText(entry.title).length).toBeGreaterThan(0));
  expect(files['index.backup.json']).toBeUndefined();
  expect(picker).not.toHaveBeenCalled();
});

it('requests access to the remembered Truyện folder without reopening the picker', async () => {
  const root = directory({
    'index.json': jsonFile({ metadata: [entry] }),
    [story.title]: directory({ 'story.json': jsonFile(story) }),
  }, 'OneDrive - Truyện');
  root.queryPermission = vi.fn(async () => 'prompt');
  root.requestPermission = vi.fn(async () => {
    root.queryPermission.mockResolvedValue('granted');
    return 'granted';
  });
  const picker = vi.fn();
  vi.stubGlobal('showDirectoryPicker', picker);
  vi.mocked(loadPersistedDirectoryHandle).mockResolvedValue(root);

  render(<StrictMode><App /></StrictMode>);
  const grant = await screen.findByRole('button', { name: 'Cho phép truy cập lại' });
  expect(screen.getByText('Cần cấp quyền cho thư mục Truyện «OneDrive - Truyện».')).toBeTruthy();
  expect(root.requestPermission).not.toHaveBeenCalled();
  grant.focus();
  await userEvent.setup().keyboard('{Enter}');
  await waitFor(() => expect(screen.getAllByText(entry.title).length).toBeGreaterThan(0));
  expect(root.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
  expect(picker).not.toHaveBeenCalled();
});

it('does not initialize an empty catalog after a failed scan with no usable index', async () => {
  const root = directory({});
  root.entries = () => { throw new DOMException('Offline', 'NotReadableError'); };
  await expect(readNovelCatalog(root)).rejects.toMatchObject({ name: 'NotReadableError' });
});

it('does not use a stale backup as the writable catalog when the primary index is offline', async () => {
  const root = directory({
    'index.json': { kind: 'file', getFile: async () => { throw new DOMException('Offline', 'NotReadableError'); } },
    'index.backup.json': jsonFile({ metadata: [] }),
  });
  await expect(readNovelCatalog(root)).rejects.toMatchObject({ name: 'NotReadableError' });
});
