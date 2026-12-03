/**
 * Nhật ký rollback cho restore Game, đặt trong thư mục Game.
 * Copy từng byte trước khi ghi đè. Không dùng rename/move, không đụng Truyện.
 * Ai gọi: gameBackup.js. Không tự chạy khi chỉ mở cổng chọn vùng.
 */

export const GAME_RESTORE_JOURNAL_DIR = '_ttc_game_restore_journal';
export const GAME_RESTORE_JOURNAL_FILE = 'journal.json';
export const GAME_RESTORE_JOURNAL_KIND = 'ttc-game-restore-journal';

const IDLE_STATES = new Set(['preparing', 'prepared', 'rolled_back', 'committed']);
const BLOCKING_STATES = new Set(['promoting', 'rolling_back', 'rollback_failed']);

function fail(reason, message, extra = {}) {
  return { ok: false, reason, error: new Error(message), ...extra };
}

function isNotFound(error) {
  const name = String(error?.name || '');
  const message = String(error?.message || '').toLowerCase();
  return name === 'NotFoundError' || message.includes('missing') || message.includes('not found');
}

function assertSegment(name) {
  const segment = String(name || '').trim();
  if (!segment || segment === '.' || segment === '..' || /[\\/]/.test(segment) || segment.includes('..')) {
    return null;
  }
  if (/[\\/:*?"<>|]/.test(segment) || [...segment].some((ch) => ch.charCodeAt(0) < 32)) return null;
  return segment;
}

function sameBytes(left, right) {
  if (!ArrayBuffer.isView(left) || !ArrayBuffer.isView(right) || left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function entryLabel(entry) {
  return (entry?.segments || []).join('/');
}

async function walkDirectories(dirHandle, segments, { create = false, stopBeforeLast = false } = {}) {
  const limit = stopBeforeLast ? segments.length - 1 : segments.length;
  let current = dirHandle;
  for (let index = 0; index < limit; index += 1) {
    const segment = assertSegment(segments[index]);
    if (!segment) throw new Error('Đường dẫn nhật ký không an toàn.');
    current = await current.getDirectoryHandle(segment, { create });
  }
  return current;
}

async function readFileBytes(dirHandle, fileName) {
  const handle = await dirHandle.getFileHandle(fileName);
  const file = await handle.getFile();
  return new Uint8Array(await file.arrayBuffer());
}

async function writeFileBytes(dirHandle, fileName, bytes) {
  const handle = await dirHandle.getFileHandle(fileName, { create: true });
  if (typeof handle.createWritable !== 'function') throw new Error('Không ghi được file nhật ký.');
  const writable = await handle.createWritable();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await writable.write(copy);
  await writable.close();
}

export async function readPathBytes(dirHandle, segments) {
  const parent = await walkDirectories(dirHandle, segments, { create: false, stopBeforeLast: true });
  const fileName = assertSegment(segments[segments.length - 1]);
  if (!fileName) throw new Error('Tên file rollback không an toàn.');
  return readFileBytes(parent, fileName);
}

async function directoryExists(dirHandle, segments) {
  try {
    await walkDirectories(dirHandle, segments, { create: false });
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

async function getJournalDir(dirHandle, { create = false } = {}) {
  return dirHandle.getDirectoryHandle(GAME_RESTORE_JOURNAL_DIR, { create });
}

async function removeJournalDir(dirHandle) {
  try {
    await dirHandle.removeEntry(GAME_RESTORE_JOURNAL_DIR, { recursive: true });
    return { ok: true };
  } catch (error) {
    if (isNotFound(error)) return { ok: true };
    return fail(
      'journal_cleanup_failed',
      error instanceof Error ? error.message : 'Không xóa được nhật ký restore.'
    );
  }
}

function journalBytes(journal) {
  return new TextEncoder().encode(`${JSON.stringify(journal)}\n`);
}

async function writeJournal(dirHandle, journal) {
  try {
    const journalDir = await getJournalDir(dirHandle, { create: true });
    const bytes = journalBytes(journal);
    await writeFileBytes(journalDir, GAME_RESTORE_JOURNAL_FILE, bytes);
    const read = await readFileBytes(journalDir, GAME_RESTORE_JOURNAL_FILE);
    if (!sameBytes(read, bytes)) {
      return fail('journal_verify_failed', 'Nhật ký restore đọc lại không khớp bản vừa ghi.');
    }
    return { ok: true, journal };
  } catch (error) {
    return fail('journal_write_failed', error instanceof Error ? error.message : 'Không ghi được nhật ký restore.');
  }
}

async function readJournal(dirHandle) {
  let journalDir;
  try {
    journalDir = await getJournalDir(dirHandle, { create: false });
  } catch (error) {
    if (isNotFound(error)) return { ok: true, missing: true };
    return fail('journal_unreadable', error instanceof Error ? error.message : 'Không mở được nhật ký restore.');
  }
  try {
    const bytes = await readFileBytes(journalDir, GAME_RESTORE_JOURNAL_FILE);
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || parsed.schemaKind !== GAME_RESTORE_JOURNAL_KIND || !Array.isArray(parsed.entries)) {
      return fail('journal_unreadable', 'Nhật ký restore không đúng cấu trúc. Chưa ghi đè thêm dữ liệu Game.');
    }
    if (!IDLE_STATES.has(parsed.state) && !BLOCKING_STATES.has(parsed.state)) {
      return fail('journal_unreadable', `Trạng thái nhật ký «${parsed.state || ''}» không được nhận.`);
    }
    return { ok: true, missing: false, journal: parsed, blocking: BLOCKING_STATES.has(parsed.state) };
  } catch (error) {
    if (isNotFound(error)) return { ok: true, missing: true, incomplete: true };
    return fail(
      'journal_unreadable',
      'Nhật ký restore không đọc được. Chưa bắt đầu lần ghi đè mới.'
    );
  }
}

export async function inspectRestoreJournal(dirHandle) {
  return readJournal(dirHandle);
}

export async function discardIdleRestoreJournal(dirHandle) {
  const current = await readJournal(dirHandle);
  if (!current.ok) return current;
  if (current.blocking) {
    return fail(
      'restore_blocked_journal',
      `Nhật ký restore đang ở «${current.journal.state}». Chưa ghi backup mới. Cần xác nhận khôi phục nhật ký trước.`,
      { journalState: current.journal.state }
    );
  }
  if (current.missing && !current.incomplete) return { ok: true, discarded: false };
  return removeJournalDir(dirHandle);
}

export async function prepareRestoreJournal(dirHandle, descriptors) {
  const blocking = await readJournal(dirHandle);
  if (!blocking.ok) return blocking;
  if (blocking.blocking) {
    return fail('restore_blocked_journal', 'Đang có nhật ký restore chưa xong. Chưa ghi đè dữ liệu Game.');
  }
  const entries = [];
  for (const descriptor of descriptors) {
    const segments = Array.isArray(descriptor?.segments) ? descriptor.segments : [];
    if (segments.length === 0 || segments.some((segment) => !assertSegment(segment))) {
      return fail('unsafe_path', 'Mục rollback có đường dẫn không an toàn.');
    }
    if (descriptor.type === 'dir') {
      const existed = await directoryExists(dirHandle, segments);
      entries.push({ type: 'dir', segments, existed });
      continue;
    }
    if (descriptor.type !== 'file') {
      return fail('invalid_journal', 'Mục rollback không phải file hoặc thư mục.');
    }
    try {
      const bytes = await readPathBytes(dirHandle, segments);
      entries.push({
        type: 'file',
        segments,
        existed: true,
        snapshot: `snapshots/${entries.length}.bin`,
        bytes,
      });
    } catch (error) {
      if (!isNotFound(error)) {
        return fail('snapshot_failed', error instanceof Error ? error.message : 'Không đọc được file cần sao lưu.');
      }
      entries.push({ type: 'file', segments, existed: false });
    }
  }

  const stored = entries.map((entry) => {
    const copy = { ...entry };
    delete copy.bytes;
    return copy;
  });
  const preparing = await writeJournal(dirHandle, {
    schemaKind: GAME_RESTORE_JOURNAL_KIND,
    dataVersion: 1,
    state: 'preparing',
    entries: stored,
  });
  if (!preparing.ok) return fail('snapshot_failed', preparing.error.message);

  try {
    const journalDir = await getJournalDir(dirHandle, { create: false });
    for (const entry of entries) {
      if (!entry.bytes) continue;
      const snapshotParts = entry.snapshot.split('/');
      const snapshotDir = await walkDirectories(journalDir, snapshotParts, { create: true, stopBeforeLast: true });
      await writeFileBytes(snapshotDir, snapshotParts[snapshotParts.length - 1], entry.bytes);
      const read = await readFileBytes(snapshotDir, snapshotParts[snapshotParts.length - 1]);
      if (!sameBytes(read, entry.bytes)) {
        return fail('snapshot_failed', `Bản sao «${entryLabel(entry)}» đọc lại không khớp.`);
      }
    }
  } catch (error) {
    return fail('snapshot_failed', error instanceof Error ? error.message : 'Không ghi được bản sao rollback.');
  }

  return writeJournal(dirHandle, {
    schemaKind: GAME_RESTORE_JOURNAL_KIND,
    dataVersion: 1,
    state: 'prepared',
    entries: stored,
  });
}

export async function beginRestorePromotion(dirHandle) {
  const current = await readJournal(dirHandle);
  if (!current.ok) return current;
  if (current.missing || current.journal.state !== 'prepared') {
    return fail('journal_state', 'Chưa có bản sao đã xác minh. Chưa ghi đè dữ liệu Game.');
  }
  for (const entry of current.journal.entries) {
    if (entry.type === 'file' && entry.existed) {
      try {
        await readPathBytes(await getJournalDir(dirHandle), entry.snapshot.split('/'));
      } catch {
        return fail('snapshot_failed', `Thiếu bản sao «${entryLabel(entry)}». Chưa ghi đè dữ liệu Game.`);
      }
    }
  }
  return writeJournal(dirHandle, { ...current.journal, state: 'promoting' });
}

async function restoreEntry(dirHandle, journalDir, entry) {
  if (entry.type === 'dir') {
    if (entry.existed) return { ok: true };
    let parent = dirHandle;
    if (entry.segments.length > 1) {
      try {
        parent = await walkDirectories(dirHandle, entry.segments, { create: false, stopBeforeLast: true });
      } catch (error) {
        if (isNotFound(error)) return { ok: true };
        throw error;
      }
    }
    const name = entry.segments[entry.segments.length - 1];
    try {
      await parent.removeEntry(name, { recursive: false });
    } catch (error) {
      if (isNotFound(error)) return { ok: true };
      throw error;
    }
    return { ok: true };
  }

  let parent = dirHandle;
  if (entry.segments.length > 1) {
    try {
      parent = await walkDirectories(dirHandle, entry.segments, { create: false, stopBeforeLast: true });
    } catch (error) {
      if (!entry.existed && isNotFound(error)) return { ok: true };
      throw error;
    }
  }
  const fileName = entry.segments[entry.segments.length - 1];
  if (!entry.existed) {
    try {
      await parent.removeEntry(fileName, { recursive: false });
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    try {
      await parent.getFileHandle(fileName);
      throw new Error(`File mới «${entryLabel(entry)}» vẫn còn sau rollback.`);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    return { ok: true };
  }

  const snapshot = await readPathBytes(journalDir, entry.snapshot.split('/'));
  await writeFileBytes(parent, fileName, snapshot);
  const live = await readFileBytes(parent, fileName);
  if (!sameBytes(live, snapshot)) {
    throw new Error(`File «${entryLabel(entry)}» đọc lại không khớp bản sao.`);
  }
  return { ok: true };
}

export async function rollbackRestoreJournal(dirHandle) {
  const current = await readJournal(dirHandle);
  if (!current.ok) return current;
  if (current.missing) return fail('nothing_to_rollback', 'Không có nhật ký restore để khôi phục.');
  if (IDLE_STATES.has(current.journal.state)) {
    return { ok: true, idle: true, state: current.journal.state };
  }

  const rolling = await writeJournal(dirHandle, { ...current.journal, state: 'rolling_back' });
  const journalDir = await getJournalDir(dirHandle, { create: false });
  const unrestored = [];
  const entries = [...current.journal.entries].reverse();
  for (const entry of entries) {
    try {
      await restoreEntry(dirHandle, journalDir, entry);
    } catch (error) {
      unrestored.push({
        path: entryLabel(entry),
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const finished = {
    ...current.journal,
    state: unrestored.length > 0 ? 'rollback_failed' : 'rolled_back',
    unrestored,
  };
  const marked = await writeJournal(dirHandle, finished);
  if (unrestored.length > 0 || !marked.ok || !rolling.ok) {
    return fail(
      'rollback_failed',
      unrestored.length > 0
        ? `Rollback chưa xong: ${unrestored.map((item) => item.path).join(', ')}. Nhật ký được giữ lại.`
        : 'Đã khôi phục file nhưng không ghi được trạng thái nhật ký. Nhật ký được giữ lại.',
      { unrestored, journalKept: true }
    );
  }
  return { ok: true, rolledBack: true, journalKept: true, state: 'rolled_back' };
}

export async function commitRestoreJournal(dirHandle) {
  const current = await readJournal(dirHandle);
  if (!current.ok) return current;
  if (current.missing || current.journal.state !== 'promoting') {
    return fail('journal_state', 'Chỉ xóa nhật ký sau khi promote đã được đánh dấu xong.');
  }
  const committed = await writeJournal(dirHandle, { ...current.journal, state: 'committed' });
  if (!committed.ok) return { ...committed, dataCommitted: false };
  const removed = await removeJournalDir(dirHandle);
  if (!removed.ok) return { ...removed, dataCommitted: true };
  return { ok: true, journalRemoved: true };
}
