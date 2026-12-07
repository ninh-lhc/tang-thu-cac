/**
 * Kiểm tra luồng chọn thư mục lưu truyện.
 * Mô phỏng File System Access API để kiểm tra phục hồi danh mục.
 */
// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAppDirectoryBackup } from './useAppDirectoryBackup.js';
import { savePersistedDirectoryHandle } from './lib/directoryHandleStore.js';

vi.mock('./lib/directoryHandleStore.js', () => ({
  clearPersistedDirectoryHandle: vi.fn(),
  savePersistedDirectoryHandle: vi.fn(),
}));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup(files, overrides = {}) {
  function entries(children) {
    return Object.entries(children).map(([name, value]) => [
      name,
      typeof value === 'string'
        ? { kind: 'file', getFile: async () => ({ text: async () => value }) }
        : { kind: 'directory', entries: () => entries(value) },
    ]);
  }
  const folder = {
    entries: () => entries(files),
    async getFileHandle(name) {
      if (!Object.hasOwn(files, name)) throw new DOMException('', 'NotFoundError');
      return { getFile: async () => ({ text: async () => files[name] }) };
    },
  };
  vi.stubGlobal('showDirectoryPicker', async () => folder);
  const props = {
    novelStatsByIdRef: { current: {} },
    genreTabsTemplatesRef: { current: {} },
    resolveSafeTabsConfig: (config) => config,
    setActiveNovelData: vi.fn(),
    setActiveNovelDirHandle: vi.fn(),
    setDirHandle: vi.fn(),
    setGenreTabsTemplates: vi.fn(),
    setGlobalTabsConfig: vi.fn(),
    setNovelStatsById: vi.fn(),
    setNovelsMetadata: vi.fn(),
    showToast: vi.fn(),
    syncIndex: vi.fn(),
    ...overrides,
  };
  const { result } = renderHook(() => useAppDirectoryBackup(props));
  return { props, folder, connect: () => act(() => result.current.handleConnectFolder()),
    backupNow: () => act(() => result.current.handleExportBackup()),
    importFile: payload => act(() => result.current.handleImportBackup({
      target: { files: [new File([JSON.stringify(payload)], 'backup.json')] },
    })),
  };
}

it('nạp truyện từ danh mục dự phòng khi index chính bị hỏng', async () => {
  const { props, folder, connect } = setup({
    'index.json': '{',
    'index.backup.json': JSON.stringify({ metadata: [{ id: 'n1', title: 'Truyện cũ' }] }),
  });
  await connect();
  expect(props.setNovelsMetadata).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'n1', title: 'Truyện cũ' }),
  ]);
  expect(savePersistedDirectoryHandle).toHaveBeenCalledWith(folder);
});

it.each(['game-catalog.json', 'game-catalog.backup.json'])(
  'từ chối thư mục có %s trước khi kết nối hay ghi danh mục Truyện', async (fileName) => {
    const { props, connect } = setup({ [fileName]: '{}' });
    vi.mocked(savePersistedDirectoryHandle).mockClear();
    await connect();
    expect(props.showToast).toHaveBeenCalledWith(expect.stringContaining('danh mục Game'), 'error');
    expect(props.setDirHandle).not.toHaveBeenCalled();
    expect(props.syncIndex).not.toHaveBeenCalled();
    expect(savePersistedDirectoryHandle).not.toHaveBeenCalled();
  },
);

it('dựng lại danh mục rỗng từ file truyện trong thư mục con', async () => {
  const novel = { id: 'n1', title: 'Truyện cũ', storageLayout: 'sharded' };
  const { props, folder, connect } = setup({
    'index.json': JSON.stringify({ metadata: [] }),
    'index.backup.json': JSON.stringify({ metadata: [] }),
    'Tên thư mục': {
      'Tên thư mục.backup-PC.json': JSON.stringify({ ...novel, title: 'Bản cũ' }),
      'Tên thư mục.json': JSON.stringify(novel),
    },
    'Calibre Library': { 'metadata.json': JSON.stringify({ id: 'foreign', title: 'Other' }) },
  });
  await connect();
  expect(props.setNovelsMetadata).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'n1', title: 'Truyện cũ', folderName: 'Tên thư mục' }),
  ]);
  expect(props.setDirHandle).toHaveBeenCalledWith(folder);
});

it('bổ sung truyện đã lưu khi danh mục chính vẫn còn dữ liệu cũ', async () => {
  const existing = { id: 'n1', title: 'Truyện cũ', rating: 5 };
  const saved = { id: 'n2', title: 'Truyện vừa lưu', storageLayout: 'sharded' };
  const deleted = { id: 'n3', title: 'Truyện đã xóa' };
  const { props, connect } = setup({
    'index.json': JSON.stringify({ metadata: [existing] }),
    'index.backup.json': JSON.stringify({ metadata: [existing, deleted] }),
    'Truyện cũ': { 'Truyện cũ.json': JSON.stringify(existing) },
    'Truyện vừa lưu': { 'Truyện vừa lưu.json': JSON.stringify(saved) },
  });
  await connect();
  expect(props.setNovelsMetadata).toHaveBeenCalledWith([
    expect.objectContaining(existing),
    expect.objectContaining({ id: saved.id, title: saved.title, folderName: saved.title }),
  ]);
});

it('báo lỗi khi danh mục hỏng và không có bản phục hồi', async () => {
  const { props, connect } = setup({ 'index.json': '{}' });
  await connect();
  expect(props.showToast).toHaveBeenCalledWith(expect.any(String), 'error');
  expect(props.setDirHandle).not.toHaveBeenCalled();
  expect(props.syncIndex).not.toHaveBeenCalled();
});

it('giữ danh mục hiện tại khi ghi truyện bị lỗi giữa chừng', async () => {
  const syncNovel = vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
  const { props, importFile } = setup({}, { dirHandle: {}, syncNovel });
  const metadata = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
  await importFile({ metadata, config: [], novels: { a: metadata[0], b: metadata[1] } });
  await vi.waitFor(() => expect(props.showToast).toHaveBeenCalledWith(expect.any(String), 'error'));
  expect(syncNovel).toHaveBeenCalledTimes(2);
  expect(props.syncIndex).not.toHaveBeenCalled();
});

it('từ chối bản sao thiếu nội dung trước khi ghi', async () => {
  const syncNovel = vi.fn();
  const { props, importFile } = setup({}, { dirHandle: {}, syncNovel });
  await importFile({ metadata: [{ id: 'a' }], config: [], novels: {} });
  await vi.waitFor(() => expect(props.showToast).toHaveBeenCalledWith(expect.any(String), 'error'));
  expect(syncNovel).not.toHaveBeenCalled();
  expect(props.syncIndex).not.toHaveBeenCalled();
});

it('tự ghi bản sao vào thư mục sau khi chờ đồng bộ xong', async () => {
  const timeouts = vi.spyOn(globalThis, 'setTimeout');
  const intervals = vi.spyOn(globalThis, 'setInterval');
  let diskReady = false;
  let contents = '';
  const file = {
    kind: 'file',
    getFile: async () => new Blob([contents]),
    createWritable: async () => ({
      write: async value => { contents = value; },
      close: async () => {},
    }),
  };
  const files = new Map();
  const directory = {
    entries: () => files.entries(),
    getFileHandle: async name => { files.set(name, file); return file; },
  };
  const dirHandle = { getDirectoryHandle: vi.fn(async () => directory) };
  const meta = { id: 'a', title: 'A' };
  const loadNovelData = vi.fn(async () => ({ novel: diskReady ? meta : null }));
  const { backupNow } = setup({}, {
    dirHandle, novelsMetadata: [meta], globalTabsConfig: [], loadNovelData,
    awaitNovelDiskIdle: async () => { diskReady = true; },
  });
  const firstCheck = timeouts.mock.calls.find(([, delay]) => delay === 5000)[0];
  await act(firstCheck);
  expect(dirHandle.getDirectoryHandle).toHaveBeenCalledWith('backup', { create: true });
  expect(JSON.parse(contents).novels.a).toEqual(meta);
  const nextCheck = intervals.mock.calls.find(([, delay]) => delay === 5 * 60 * 1000)[0];
  await act(nextCheck);
  expect(loadNovelData).toHaveBeenCalledTimes(1);
  await backupNow();
  expect(dirHandle.getDirectoryHandle).toHaveBeenLastCalledWith('backup', { create: true });
  expect([...files.keys()]).toEqual([expect.stringMatching(/^TTC-daily-/), expect.stringMatching(/^TangThuCac_Backup_/)]);
});
