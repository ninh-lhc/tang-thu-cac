/**
 * Mock File System Access API có thư mục lồng (dùng trong test Game G4).
 * Không dùng OneDrive / thư mục thật.
 */

export function createNestedMemoryDirectory(initial = {}, name = 'GameRootMock') {
  function makeDir(label, seedFiles = {}, seedDirs = {}) {
    /** @type {Map<string, string>} */
    const files = new Map(Object.entries(seedFiles));
    /** @type {Map<string, ReturnType<typeof makeDir>>} */
    const dirs = new Map();
    for (const [key, value] of Object.entries(seedDirs)) {
      dirs.set(key, value);
    }
    const writes = [];
    const removed = [];

    const handle = {
      kind: 'directory',
      name: label,
      files,
      dirs,
      writes,
      removed,
      async getFileHandle(fileName, options = {}) {
        if (!files.has(fileName)) {
          if (!options.create) {
            const error = new Error(`missing file ${fileName}`);
            error.name = 'NotFoundError';
            throw error;
          }
          files.set(fileName, '');
        }
        return {
          kind: 'file',
          name: fileName,
          async getFile() {
            const value = files.get(fileName);
            return {
              get size() {
                if (value instanceof Uint8Array) return value.byteLength;
                return String(value ?? '').length;
              },
              async text() {
                if (value instanceof Uint8Array) return new TextDecoder().decode(value);
                return value ?? '';
              },
              async arrayBuffer() {
                if (value instanceof Uint8Array) {
                  return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
                }
                return new TextEncoder().encode(String(value ?? '')).buffer;
              },
            };
          },
          async createWritable() {
            let buffer = '';
            let binary = null;
            return {
              async write(chunk) {
                let data = chunk;
                if (data && typeof data === 'object' && data.type === 'write' && Object.prototype.hasOwnProperty.call(data, 'data')) {
                  data = data.data;
                }
                if (typeof data === 'string') {
                  buffer += data;
                  binary = null;
                  return;
                }
                if (data instanceof ArrayBuffer) {
                  binary = new Uint8Array(data);
                  buffer = '';
                  return;
                }
                if (ArrayBuffer.isView(data)) {
                  binary = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
                  buffer = '';
                  return;
                }
                buffer += String(data);
              },
              async close() {
                files.set(fileName, binary || buffer);
                writes.push(fileName);
              },
            };
          },
        };
      },
      async getDirectoryHandle(dirName, options = {}) {
        if (!dirs.has(dirName)) {
          if (!options.create) {
            const error = new Error(`missing directory ${dirName}`);
            error.name = 'NotFoundError';
            throw error;
          }
          dirs.set(dirName, makeDir(dirName));
        }
        return dirs.get(dirName);
      },
      async removeEntry(entryName, options = {}) {
        if (files.has(entryName)) {
          files.delete(entryName);
          removed.push(entryName);
          return;
        }
        if (dirs.has(entryName)) {
          if (!options.recursive) {
            const child = dirs.get(entryName);
            if (child.files.size > 0 || child.dirs.size > 0) {
              throw new Error('Directory not empty');
            }
          }
          dirs.delete(entryName);
          removed.push(entryName);
          return;
        }
        const error = new Error(`missing entry ${entryName}`);
        error.name = 'NotFoundError';
        throw error;
      },
      async *values() {
        for (const [fileName] of files) {
          yield { kind: 'file', name: fileName };
        }
        for (const [, dir] of dirs) {
          yield dir;
        }
      },
    };
    return handle;
  }

  return makeDir(name, initial.files || initial, initial.dirs || {});
}
