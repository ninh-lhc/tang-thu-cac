import { describe, expect, it, vi } from 'vitest';
import { moveBrowserOnlyNovelsIntoFolder } from './browserLibraryToFolder.js';

function memoryFolder() {
  const files = new Map();
  return {
    files,
    async getDirectoryHandle(name) {
      if (name !== 'images') throw new Error(name);
      return {
        async getFileHandle(fileName) {
          return {
            async createWritable() {
              let data = null;
              return {
                write: async (blob) => { data = blob; },
                close: async () => { files.set(fileName, data); },
                abort: async () => {},
              };
            },
          };
        },
      };
    },
  };
}

const imageId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

describe('moveBrowserOnlyNovelsIntoFolder', () => {
  it('copies a browser-only novel and its image into the folder', async () => {
    const folder = memoryFolder();
    const records = new Map([
      ['tangthu_index', { metadata: [{ id: 'n1', title: 'Trong trình duyệt', cover: `local_image:idb/${imageId}` }] }],
      ['tangthu_novel_n1', { id: 'n1', title: 'Trong trình duyệt', info: `![a](local_image:idb/${imageId})` }],
    ]);
    const written = [];
    const result = await moveBrowserOnlyNovelsIntoFolder(folder, [], {
      readRecord: async (key) => ({ value: records.get(key) }),
      readImage: async () => new Blob(['png'], { type: 'image/png' }),
      writeNovel: async (novel) => { written.push(novel); return { ok: true }; },
      deleteRecord: async (key) => { records.delete(key); },
      writeRecord: async (key, value) => { records.set(key, value); },
    });

    expect(result.imported).toBe(1);
    expect(result.metadata[0].cover).toBe(`local_image:${imageId}.png`);
    expect(written[0].info).toBe(`![a](local_image:${imageId}.png)`);
    expect(folder.files.has(`${imageId}.png`)).toBe(true);
    expect(records.has('tangthu_novel_n1')).toBe(false);
    expect(records.get('tangthu_index').metadata).toEqual([]);
  });

  it('keeps a novel that is already in the folder', async () => {
    const writeNovel = vi.fn();
    const result = await moveBrowserOnlyNovelsIntoFolder(memoryFolder(), [{ id: 'n1' }], {
      readRecord: async () => ({ value: { metadata: [{ id: 'n1', title: 'Đã có' }] } }),
      readImage: async () => { throw new Error('no image'); },
      writeNovel,
      deleteRecord: async () => {},
      writeRecord: async () => {},
    });
    expect(result.imported).toBe(0);
    expect(writeNovel).not.toHaveBeenCalled();
  });

  it('leaves the browser record in place when the folder write fails', async () => {
    const records = new Map([
      ['tangthu_index', { metadata: [{ id: 'n1', title: 'Kẹt' }] }],
      ['tangthu_novel_n1', { id: 'n1', title: 'Kẹt' }],
    ]);
    const result = await moveBrowserOnlyNovelsIntoFolder(memoryFolder(), [], {
      readRecord: async (key) => ({ value: records.get(key) }),
      readImage: async () => new Blob(),
      writeNovel: async () => ({ ok: false }),
      deleteRecord: async (key) => { records.delete(key); },
      writeRecord: async () => { throw new Error('should not rewrite index'); },
    });
    expect(result.failed).toBe(1);
    expect(records.has('tangthu_novel_n1')).toBe(true);
  });
});
