/**
 * Shard key "lonId\\0nhoId" đã sửa kể từ lần sync gần nhất.
 * snapshotDirtyShards + clearDirtyShardKeys sau khi ghi đĩa OK (F-001).
 * consumeDirtyShards giữ cho test / legacy — sync folder không consume trước write.
 */
const dirtyShards = new Map();
const snapshotVersions = new WeakMap();
let revision = 0;

export function markShardDirty(lonId, nhoId) {
  if (lonId == null || nhoId == null) return;
  dirtyShards.set(`${lonId}\x00${nhoId}`, ++revision);
}

/** Snapshot in-flight dirty keys — không xóa active set (edits trong lúc ghi vẫn giữ). */
export function snapshotDirtyShards() {
  const keys = new Set(dirtyShards.keys());
  snapshotVersions.set(keys, new Map(dirtyShards));
  return keys;
}

/** Xóa các key đã flush xuống đĩa thành công. */
export function clearDirtyShardKeys(keys) {
  if (!keys) return;
  const versions = snapshotVersions.get(keys);
  for (const key of keys) {
    if (!versions || versions.get(key) === dirtyShards.get(key)) dirtyShards.delete(key);
  }
}

export function consumeDirtyShards() {
  const snapshot = new Set(dirtyShards.keys());
  dirtyShards.clear();
  return snapshot;
}

/** Đưa lại snapshot dirty sau khi ghi đĩa thất bại — merge vào Set hiện tại, không replace. */
export function restoreDirtyShards(keys) {
  if (!keys) return;
  for (const key of keys) {
    if (key != null && key !== '') dirtyShards.set(key, ++revision);
  }
}

export function isShardDirty(lonId, nhoId) {
  return dirtyShards.has(`${lonId}\x00${nhoId}`);
}

export function hasAnyDirtyShards() {
  return dirtyShards.size > 0;
}

export function markAllShardsDirty(data) {
  if (!data || typeof data !== 'object') return;
  for (const lonId of Object.keys(data)) {
    const inner = data[lonId];
    if (!inner || typeof inner !== 'object') continue;
    for (const nhoId of Object.keys(inner)) {
      markShardDirty(lonId, nhoId);
    }
  }
}
