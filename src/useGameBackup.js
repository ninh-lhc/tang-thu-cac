/**
 * Export/import backup Game trên thư mục đã kết nối.
 * Không ghi khi chưa xác nhận ghi đè. Không dùng persistence Truyện.
 */

import { useCallback, useState } from 'react';
import {
  GAME_BACKUP_FILE_NAME,
  exportGameBackup,
  restoreGameBackup,
  validateGameBackup,
} from './lib/gameBackup.js';
import { deleteGameOrphanImages, planGameOrphanImages } from './lib/gameOrphanImages.js';

function downloadBackup(backup) {
  const blob = new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = GAME_BACKUP_FILE_NAME;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function useGameBackup({ getDirHandle, status, replaceCatalog, closeGame }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(null);
  const [orphanPreview, setOrphanPreview] = useState(null);

  const exportBackup = useCallback(async () => {
    if (status !== 'connected') {
      setMessage('Cần kết nối catalog Game trước khi xuất backup.');
      return { ok: false, reason: 'not_connected' };
    }
    const handle = getDirHandle?.();
    setBusy(true);
    setMessage('');
    try {
      const result = await exportGameBackup(handle);
      if (!result.ok) {
        setMessage(result.error?.message || 'Xuất backup thất bại.');
        return result;
      }
      downloadBackup(result.backup);
      setMessage(`Đã tải ${GAME_BACKUP_FILE_NAME}.`);
      return result;
    } finally {
      setBusy(false);
    }
  }, [getDirHandle, status]);

  const finishRestore = useCallback(
    (result) => {
      if (!result.ok) {
        if (result.dataCommitted && result.catalog) {
          replaceCatalog?.(result.catalog);
          closeGame?.();
          setPending(null);
        }
        setMessage(result.error?.message || 'Khôi phục thất bại.');
        return result;
      }
      replaceCatalog?.(result.catalog);
      closeGame?.();
      setPending(null);
      setMessage(
        `Đã khôi phục ${result.summary?.gameCount || 0} game và ${result.summary?.imageCount || 0} ảnh.`
      );
      return result;
    },
    [closeGame, replaceCatalog]
  );

  const importBackupText = useCallback(
    async (text) => {
      if (status !== 'connected') {
        setMessage('Cần kết nối thư mục Game trước khi khôi phục.');
        return { ok: false, reason: 'not_connected' };
      }
      const validated = validateGameBackup(text);
      if (!validated.ok) {
        setPending(null);
        setMessage(validated.error?.message || 'Backup không hợp lệ.');
        return validated;
      }
      const handle = getDirHandle?.();
      setBusy(true);
      try {
        const result = await restoreGameBackup(handle, validated.backup, { confirmOverwrite: false });
        if (!result.ok && result.reason === 'overwrite_not_confirmed') {
          setPending({ backup: validated.backup, summary: result.summary });
          setMessage(result.error.message);
          return result;
        }
        return finishRestore(result);
      } finally {
        setBusy(false);
      }
    },
    [finishRestore, getDirHandle, status]
  );

  const confirmOverwrite = useCallback(async () => {
    if (!pending?.backup) return { ok: false, reason: 'nothing_pending' };
    const handle = getDirHandle?.();
    setBusy(true);
    try {
      const result = await restoreGameBackup(handle, pending.backup, { confirmOverwrite: true });
      return finishRestore(result);
    } finally {
      setBusy(false);
    }
  }, [finishRestore, getDirHandle, pending]);

  const cancelOverwrite = useCallback(() => {
    setPending(null);
    setMessage('Đã hủy ghi đè. Dữ liệu Game hiện tại được giữ nguyên.');
  }, []);

  const previewOrphanImages = useCallback(async () => {
    if (status !== 'connected') {
      setMessage('Cần kết nối catalog Game trước khi kiểm tra ảnh.');
      return { ok: false, reason: 'not_connected' };
    }
    setBusy(true);
    try {
      const result = await planGameOrphanImages(getDirHandle?.());
      if (!result.ok) {
        setOrphanPreview(null);
        setMessage(result.error?.message || 'Không lập được danh sách ảnh mồ côi.');
        return result;
      }
      setOrphanPreview(result);
      setMessage(
        result.orphans.length
          ? `Có ${result.orphans.length} ảnh không được thẻ dùng (${result.totalBytes} byte). Chưa xóa.`
          : 'Không có ảnh mồ côi trong các package đã đọc.'
      );
      return result;
    } finally {
      setBusy(false);
    }
  }, [getDirHandle, status]);

  const confirmDeleteOrphans = useCallback(async () => {
    if (!orphanPreview?.orphans?.length) return { ok: false, reason: 'nothing_to_delete' };
    setBusy(true);
    try {
      const result = await deleteGameOrphanImages(getDirHandle?.(), { confirm: true });
      if (!result.ok) {
        setMessage(result.error?.message || 'Xóa ảnh chưa hoàn tất.');
        return result;
      }
      setOrphanPreview(null);
      setMessage(`Đã xóa ${result.deleted.length} ảnh không còn được dùng.`);
      return result;
    } finally {
      setBusy(false);
    }
  }, [getDirHandle, orphanPreview]);

  return {
    busy,
    message,
    pending,
    orphanPreview,
    exportBackup,
    importBackupText,
    confirmOverwrite,
    cancelOverwrite,
    previewOrphanImages,
    confirmDeleteOrphans,
  };
}
