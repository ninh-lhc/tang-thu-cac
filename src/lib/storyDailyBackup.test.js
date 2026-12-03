// Kiểm tra lịch và vòng đời bản sao của thư viện trình duyệt.
// Kho trong bộ nhớ cho phép mô phỏng lỗi ghi và đổi thư viện giữa chừng.
import { beforeEach, expect, it, vi } from 'vitest';
import { listDailyBackups, readDailyBackup, saveDailyBackup } from './storyDailyBackup.js';
import { writeBrowserRecord } from './browserLibraryStore.js';

const records = vi.hoisted(() => new Map());
vi.mock('./browserLibraryStore.js', () => ({
  listBrowserBackupKeys: async () => [...records.keys()],
  readBrowserRecord: async key => ({ value: records.get(key) }),
  writeBrowserRecord: vi.fn(async (key, value) => records.set(key, value)),
  deleteBrowserRecord: async key => records.delete(key),
}));

const root = 'LOCAL_STORAGE';
const payload = { metadata: [{ id: 'n' }], novels: { n: { id: 'n' } } };
const build = vi.fn(async () => payload);
const save = day => saveDailyBackup(root, build, () => true, new Date(2026, 10, day));
beforeEach(() => { records.clear(); vi.clearAllMocks(); });

it('saves once per local day and retains three readable snapshots', async () => {
  records.set('unrelated', {});
  for (const day of [1, 1, 2, 3, 4]) await save(day);
  const names = await listDailyBackups(root);
  expect(build).toHaveBeenCalledTimes(4);
  expect(names.map(name => name.slice(10, 20))).toEqual(['2026-11-04', '2026-11-03', '2026-11-02']);
  expect(await readDailyBackup(root, names[0])).toEqual(payload);
  expect(records.has('unrelated')).toBe(true);
});

it('retains previous days when storage is full and retries later', async () => {
  for (const day of [1, 2, 3]) await save(day);
  const before = await listDailyBackups(root);
  writeBrowserRecord.mockRejectedValueOnce(new Error('quota'));
  await expect(save(4)).rejects.toThrow('quota');
  expect(await listDailyBackups(root)).toEqual(before);
  expect((await save(4))[0]).toContain('2026-11-04');
});

it('skips a snapshot if the active library changes during the read', async () => {
  let active = true;
  await saveDailyBackup(root, async () => { active = false; return payload; }, () => active);
  expect(records.size).toBe(0);
});
