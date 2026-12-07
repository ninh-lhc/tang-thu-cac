/**
 * Hook kết nối thư mục gốc Game + đọc/khởi tạo catalog (G3).
 * Picker chỉ chạy từ thao tác nút. Không auto-ghi khi khôi phục handle.
 * Không import persistence/handle store Truyện.
 * Ai dùng: AppGameWorkspace.jsx.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearGameDirectoryHandle,
  loadGameDirectoryHandle,
  saveGameDirectoryHandle,
} from './lib/gameDirectoryHandleStore.js';
import {
  GAME_CATALOG_FILE_NAME,
  initializeEmptyGameCatalog,
  inspectGameRoot,
  readGameCatalog,
  STORY_ROOT_REJECTED_MESSAGE,
} from './lib/gameCatalogStorage.js';

/** @typedef {'booting'|'disconnected'|'connected'|'catalog_missing'|'needs_permission'|'unsupported'|'error'} GameDirectoryStatus */

function defaultShowDirectoryPicker() {
  if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
    const error = new Error('Trình duyệt không hỗ trợ chọn thư mục (File System Access API).');
    error.code = 'unsupported';
    throw error;
  }
  return window.showDirectoryPicker({ id: 'ttc-game', mode: 'readwrite' });
}

async function queryWritePermission(handle) {
  if (!handle || typeof handle.queryPermission !== 'function') {
    return 'granted';
  }
  try {
    return await handle.queryPermission({ mode: 'readwrite' });
  } catch {
    return 'prompt';
  }
}

async function requestWritePermission(handle) {
  if (!handle || typeof handle.requestPermission !== 'function') {
    return 'granted';
  }
  return handle.requestPermission({ mode: 'readwrite' });
}

function formatCatalogErrors(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return '';
  return errors
    .slice(0, 3)
    .map((item) => item.message || item.code || String(item))
    .join(' ');
}

export function useGameDirectory(options = {}) {
  const showDirectoryPicker = options.showDirectoryPicker || defaultShowDirectoryPicker;
  const loadHandle = options.loadGameDirectoryHandle || loadGameDirectoryHandle;
  const saveHandle = options.saveGameDirectoryHandle || saveGameDirectoryHandle;
  const clearHandle = options.clearGameDirectoryHandle || clearGameDirectoryHandle;
  const skipBoot = Boolean(options.skipBoot);

  const [status, setStatus] = useState(/** @type {GameDirectoryStatus} */ (skipBoot ? 'disconnected' : 'booting'));
  const [catalog, setCatalog] = useState(null);
  const [rootLabel, setRootLabel] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const dirHandleRef = useRef(null);
  const bootGenerationRef = useRef(0);

  const setErrorState = useCallback((text, nextStatus = 'error') => {
    setStatus(nextStatus);
    setMessage(text);
  }, []);

  const applyCatalogRead = useCallback(async (handle) => {
    const readResult = await readGameCatalog(handle);
    if (readResult.reason === 'story_root_rejected' && dirHandleRef.current === handle) {
      dirHandleRef.current = null;
      setRootLabel('');
    }
    if (readResult.ok) {
      setCatalog(readResult.catalog);
      setStatus('connected');
      setMessage(
        readResult.catalog.games?.length
          ? `Đã đọc ${GAME_CATALOG_FILE_NAME} (${readResult.catalog.games.length} game).`
          : `Đã kết nối. Catalog Game hiện chưa có game.`
      );
      return { ok: true };
    }

    if (readResult.reason === 'catalog_missing') {
      setCatalog(null);
      setStatus('catalog_missing');
      setMessage(
        `Thư mục đã kết nối nhưng chưa có ${GAME_CATALOG_FILE_NAME}. Bấm «Khởi tạo catalog rỗng» nếu đây đúng là thư mục Game.`
      );
      return { ok: false, reason: 'catalog_missing' };
    }

    if (readResult.reason === 'story_payload_rejected' || readResult.reason === 'invalid_catalog' || readResult.reason === 'invalid_json') {
      setCatalog(null);
      setStatus('error');
      setMessage(
        `Không đọc được ${GAME_CATALOG_FILE_NAME}: ${
          formatCatalogErrors(readResult.errors) || readResult.error?.message || readResult.reason
        }. Không ghi đè file.`
      );
      return { ok: false, reason: readResult.reason };
    }

    setCatalog(null);
    setStatus('error');
    setMessage(readResult.error?.message || 'Lỗi đọc catalog Game.');
    return { ok: false, reason: readResult.reason || 'read_failed' };
  }, []);

  useEffect(() => {
    if (skipBoot) return undefined;
    const generation = ++bootGenerationRef.current;
    let cancelled = false;

    const boot = async () => {
      setStatus('booting');
      setMessage('Đang kiểm tra kết nối thư mục Game…');
      const loaded = await loadHandle();
      if (cancelled || generation !== bootGenerationRef.current) return;

      if (!loaded.ok) {
        setErrorState(loaded.error?.message || 'Không đọc được handle thư mục Game đã lưu.', 'disconnected');
        return;
      }
      if (!loaded.handle) {
        dirHandleRef.current = null;
        setRootLabel('');
        setCatalog(null);
        setStatus('disconnected');
        setMessage('Chưa kết nối thư mục dữ liệu Game.');
        return;
      }

      dirHandleRef.current = loaded.handle;
      setRootLabel(String(loaded.handle.name || '').trim());

      const permission = await queryWritePermission(loaded.handle);
      if (cancelled || generation !== bootGenerationRef.current) return;
      if (permission === 'denied') {
        setStatus('needs_permission');
        setMessage('Trình duyệt từ chối quyền ghi thư mục Game. Bấm «Cho phép truy cập lại».');
        return;
      }
      if (permission === 'prompt') {
        setStatus('needs_permission');
        setMessage('Cần cấp quyền truy cập thư mục Game đã lưu. Bấm «Cho phép truy cập lại».');
        return;
      }

      await applyCatalogRead(loaded.handle);
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, [applyCatalogRead, loadHandle, setErrorState, skipBoot]);

  const connectGameDirectory = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      let picked;
      try {
        picked = await showDirectoryPicker();
      } catch (error) {
        if (error?.code === 'unsupported' || error?.name === 'UnsupportedError') {
          setStatus('unsupported');
          setMessage(error.message || 'Trình duyệt không hỗ trợ chọn thư mục.');
          return { ok: false, reason: 'unsupported' };
        }
        if (error?.name === 'AbortError') {
          setMessage('Đã hủy chọn thư mục.');
          return { ok: false, reason: 'aborted' };
        }
        setErrorState(error?.message || 'Không mở được hộp chọn thư mục.');
        return { ok: false, reason: 'picker_failed' };
      }

      const permission = await requestWritePermission(picked);
      if (permission !== 'granted') {
        setStatus('needs_permission');
        setMessage('Chưa được cấp quyền ghi thư mục Game. Không lưu kết nối và không ghi file.');
        return { ok: false, reason: 'permission_denied' };
      }

      const inspected = await inspectGameRoot(picked);
      if (!inspected.ok) {
        setErrorState(inspected.error?.message || 'Không kiểm tra được thư mục.');
        return { ok: false, reason: inspected.reason };
      }
      if (inspected.looksLikeStoryRoot) {
        setErrorState(STORY_ROOT_REJECTED_MESSAGE);
        return { ok: false, reason: 'story_root_rejected' };
      }

      if (inspected.hasCatalog) {
        const readResult = await applyCatalogRead(picked);
        if (!readResult.ok) {
          return readResult;
        }
      } else {
        const created = await initializeEmptyGameCatalog(picked);
        if (!created.ok) {
          setErrorState(
            created.error?.message || formatCatalogErrors(created.errors) || 'Không tạo được catalog Game.',
            'error'
          );
          return { ok: false, reason: created.reason || 'write_failed' };
        }
        setCatalog(created.catalog);
        setStatus('connected');
        setMessage(`Đã tạo ${GAME_CATALOG_FILE_NAME} rỗng trong thư mục Game.`);
      }

      const saved = await saveHandle(picked);
      if (!saved.ok) {
        setErrorState(
          saved.error?.message || 'Đã xử lý catalog nhưng không lưu được handle thư mục Game.',
          'error'
        );
        return { ok: false, reason: saved.reason || 'save_handle_failed' };
      }

      dirHandleRef.current = picked;
      setRootLabel(String(picked.name || '').trim());
      return { ok: true };
    } finally {
      setBusy(false);
    }
  }, [applyCatalogRead, saveHandle, setErrorState, showDirectoryPicker]);

  const requestGameAccessAgain = useCallback(async () => {
    const handle = dirHandleRef.current;
    if (!handle) {
      setStatus('disconnected');
      setMessage('Chưa có thư mục Game đã lưu. Hãy kết nối thư mục.');
      return { ok: false, reason: 'no_handle' };
    }
    setBusy(true);
    try {
      const permission = await requestWritePermission(handle);
      if (permission !== 'granted') {
        setStatus('needs_permission');
        setMessage('Vẫn chưa có quyền truy cập thư mục Game. Không ghi file.');
        return { ok: false, reason: 'permission_denied' };
      }
      return await applyCatalogRead(handle);
    } finally {
      setBusy(false);
    }
  }, [applyCatalogRead]);

  const initializeMissingCatalog = useCallback(async () => {
    const handle = dirHandleRef.current;
    if (!handle) {
      setErrorState('Chưa có thư mục Game để khởi tạo catalog.');
      return { ok: false, reason: 'no_handle' };
    }
    setBusy(true);
    try {
      const permission = await requestWritePermission(handle);
      if (permission !== 'granted') {
        setStatus('needs_permission');
        setMessage('Cần quyền ghi trước khi tạo catalog. Không ghi file.');
        return { ok: false, reason: 'permission_denied' };
      }
      const created = await initializeEmptyGameCatalog(handle);
      if (!created.ok) {
        setErrorState(created.error?.message || 'Không tạo được catalog Game.');
        return { ok: false, reason: created.reason || 'write_failed' };
      }
      setCatalog(created.catalog);
      setStatus('connected');
      setMessage(`Đã tạo ${GAME_CATALOG_FILE_NAME} rỗng.`);
      return { ok: true };
    } finally {
      setBusy(false);
    }
  }, [setErrorState]);

  const disconnectGameDirectory = useCallback(async () => {
    setBusy(true);
    try {
      const cleared = await clearHandle();
      dirHandleRef.current = null;
      setCatalog(null);
      setRootLabel('');
      if (!cleared.ok) {
        setErrorState(cleared.error?.message || 'Không xóa được handle đã lưu.', 'disconnected');
        return { ok: false, reason: cleared.reason };
      }
      setStatus('disconnected');
      setMessage('Đã ngắt kết nối thư mục Game trên trình duyệt này.');
      return { ok: true };
    } finally {
      setBusy(false);
    }
  }, [clearHandle, setErrorState]);

  /** Getter — tránh stale `dirHandle` khi React re-render. */
  const getDirHandle = useCallback(() => dirHandleRef.current, []);

  /** Cập nhật catalog sau CRUD G4 (đã ghi đĩa bởi gameLibraryOps). */
  const replaceCatalog = useCallback((nextCatalog) => {
    setCatalog(nextCatalog || null);
  }, []);

  return {
    status,
    busy,
    catalog,
    rootLabel,
    message,
    dirHandle: dirHandleRef.current,
    getDirHandle,
    replaceCatalog,
    connectGameDirectory,
    requestGameAccessAgain,
    initializeMissingCatalog,
    disconnectGameDirectory,
  };
}
