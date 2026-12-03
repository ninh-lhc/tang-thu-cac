// ==========================================
// useAppDirectoryBackup.js
// Purpose: own folder connect, backup export, and backup import handlers.
// Imported by: App.jsx.
// Notes: keeps file-system side effects and import progress out of the main shell.
// ==========================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { listDailyBackups, readDailyBackup, saveDailyBackup, writeFolderBackup } from './lib/storyDailyBackup.js';
import { migrateIndex, migrateBackup, migrateNovel } from './dataMigration.js';
import { clearPersistedDirectoryHandle, savePersistedDirectoryHandle } from './lib/directoryHandleStore.js';
import { writeLocalStringSafe } from './storageSafe.js';
import { importBrowserImages, portableBrowserSnapshot, readBrowserRecord } from './lib/browserLibraryStore.js';
import { readNovelCatalog } from './lib/recoverNovelCatalog.js';
import {
  mergeBundledGenreTabsTemplatesInto,
  mergeGenreTabsTemplatesFromLocalStorage,
} from './lib/genreTabsTemplateStore.js';

async function readFolderJson(dirHandle, filename) {
  const fileHandle = await dirHandle.getFileHandle(filename);
  const file = await fileHandle.getFile();
  return JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
}

function downloadJsonFile(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function useAppDirectoryBackup({
  dirHandle,
  globalTabsConfig,
  novelsMetadata,
  novelStatsById,
  syncIndex,
  syncNovel,
  loadNovelData,
  awaitNovelDiskIdle,
  resolveSafeTabsConfig,
  setDirHandle,
  setActiveNovelData,
  setActiveNovelDirHandle,
  setNovelsMetadata,
  setGlobalTabsConfig,
  setNovelStatsById,
  setGenreTabsTemplates,
  genreTabsTemplatesRef,
  novelsMetadataRef,
  novelStatsByIdRef,
  showToast,
}) {
  const [showConnectReminder, setShowConnectReminder] = useState(false);
  const [importProgress, setImportProgress] = useState(null);

  const dismissConnectReminder = useCallback(() => {
    setShowConnectReminder(false);
  }, []);

  const handleConnectFolder = useCallback(async (storageMode) => {
    if (storageMode === 'browser' || window.self !== window.top || typeof window.showDirectoryPicker !== 'function') {
      try {
        const { value } = await readBrowserRecord('tangthu_index');
        const index = migrateIndex(value || { metadata: [], config: [] });
        const config = resolveSafeTabsConfig(index.config);
        if (!value) {
          const saved = await syncIndex([], config, 'LOCAL_STORAGE', {});
          if (!saved?.ok) return;
        }
        await clearPersistedDirectoryHandle();
        writeLocalStringSafe('tangthu_storage_mode', 'browser');
        setActiveNovelData(null);
        setActiveNovelDirHandle(null);
        setNovelsMetadata(index.metadata);
        novelsMetadataRef.current = index.metadata;
        setGlobalTabsConfig(config);
        const { next: templates } = mergeBundledGenreTabsTemplatesInto(
          mergeGenreTabsTemplatesFromLocalStorage(index.genreTabsTemplates).next
        );
        genreTabsTemplatesRef.current = templates;
        setGenreTabsTemplates(templates);
        novelStatsByIdRef.current = index.novelStats || {};
        setNovelStatsById(novelStatsByIdRef.current);
        setDirHandle('LOCAL_STORAGE');
        setShowConnectReminder(true);
        showToast('Đã kết nối thư viện IndexedDB trong trình duyệt.');
      } catch {
        showToast('Không thể mở thư viện IndexedDB trong trình duyệt.', 'error');
      }
      return;
    }

    try {
      const pickedDirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
      const { snapshot, readError } = await readNovelCatalog(pickedDirHandle);

      if (!snapshot) {
        let legacyRead = false;
        try {
          const parsedOld = await readFolderJson(pickedDirHandle, 'db.json');
          legacyRead = true;

          if (Array.isArray(parsedOld?.novels)) {
            showToast('Dang migrate cau truc thu muc...');
            const newMeta = parsedOld.novels.map((novel) => ({
              id: novel.id,
              title: novel.title,
              author: novel.author,
              genres: novel.genres || (novel.genre ? [novel.genre] : []),
              theme: novel.theme || 'theme-tien-hiep',
              status: novel.status,
              rating: novel.rating,
              tags: novel.tags || [],
              chaptersRead: novel.chaptersRead,
              chaptersTotal: novel.chaptersTotal,
              cover: novel.cover,
              review: novel.review,
            }));
            const novelsDir = await pickedDirHandle.getDirectoryHandle('novels', {
              create: true,
            });

            for (const novel of parsedOld.novels) {
              const migrated = migrateNovel(novel);
              const novelFileHandle = await novelsDir.getFileHandle(`${novel.id}.json`, {
                create: true,
              });
              const writer = await novelFileHandle.createWritable();
              await writer.write(JSON.stringify(migrated, null, 2));
              await writer.close();
            }

            const indexHandle = await pickedDirHandle.getFileHandle('index.json', {
              create: true,
            });
            const indexWriter = await indexHandle.createWritable();
            const safeConfig = resolveSafeTabsConfig(parsedOld.config);
            await indexWriter.write(
              JSON.stringify({ metadata: newMeta, config: safeConfig, novelStats: {} }, null, 2)
            );
            await indexWriter.close();

            setNovelsMetadata(newMeta);
            novelStatsByIdRef.current = {};
            setNovelStatsById({});
            setGlobalTabsConfig(safeConfig);
            setDirHandle(pickedDirHandle);
            await savePersistedDirectoryHandle(pickedDirHandle);
        writeLocalStringSafe('tangthu_storage_mode', 'folder');
            setShowConnectReminder(true);
            setActiveNovelData(null);
            setActiveNovelDirHandle(null);
            showToast('Migrate thanh cong! Cau truc moi da san sang.');
            return;
          }
          throw new Error('Invalid legacy catalog');
        } catch (error) {
          if (legacyRead || readError || error?.name !== 'NotFoundError') {
            showToast('Không đọc được danh mục truyện trong thư mục đã chọn.', 'error');
            return;
          }
        }
      }

      try {
        const index = migrateIndex(snapshot ?? {});
        const localTemplates = mergeGenreTabsTemplatesFromLocalStorage(index.genreTabsTemplates);
        const { next: templates } = mergeBundledGenreTabsTemplatesInto(localTemplates.next);
        genreTabsTemplatesRef.current = templates;
        setGenreTabsTemplates(templates);
        if (index.metadata) setNovelsMetadata(index.metadata);
        const safeConfig = resolveSafeTabsConfig(index.config);
        setGlobalTabsConfig(safeConfig);
        const stats = index.novelStats && typeof index.novelStats === 'object' ? index.novelStats : {};

        if (index.novelStats && typeof index.novelStats === 'object') {
          novelStatsByIdRef.current = index.novelStats;
          setNovelStatsById(index.novelStats);
        } else {
          setNovelStatsById({});
          novelStatsByIdRef.current = {};
        }

        if (!Array.isArray(index.config) || index.config.length === 0) {
          void syncIndex(index.metadata || [], safeConfig, pickedDirHandle, stats);
        }

        setDirHandle(pickedDirHandle);
        await savePersistedDirectoryHandle(pickedDirHandle);
        writeLocalStringSafe('tangthu_storage_mode', 'folder');
        setShowConnectReminder(true);
        setActiveNovelData(null);
        setActiveNovelDirHandle(null);
        showToast('Da tai menh ban (index) thanh cong!');
      } catch {
        showToast('Loi: file index.json bi hong cau truc.', 'error');
      }
    } catch (error) {
      if (error?.name !== 'AbortError') {
        showToast('Không thể kết nối thư mục lưu truyện.', 'error');
      }
    }
  }, [
    genreTabsTemplatesRef,
    novelsMetadataRef,
    novelStatsByIdRef,
    resolveSafeTabsConfig,
    setActiveNovelData,
    setActiveNovelDirHandle,
    setDirHandle,
    setGenreTabsTemplates,
    setGlobalTabsConfig,
    setNovelStatsById,
    setNovelsMetadata,
    showToast,
    syncIndex,
  ]);

  const buildSnapshot = useCallback(async () => {
    await awaitNovelDiskIdle?.();
    const allData = {
      backupVersion: 2,
      exportedAt: new Date().toISOString(),
      config: globalTabsConfig,
      metadata: novelsMetadata,
      novelStats: { ...novelStatsById },
      novels: Object.create(null),
      genreTabsTemplates: { ...genreTabsTemplatesRef.current },
    };

    for (const meta of novelsMetadata) {
      const loaded = await loadNovelData(meta, dirHandle);
      if (!loaded?.novel || loaded.novel.__partialData || loaded.integrityStatus === 'torn' || String(loaded.novel.id) !== String(meta.id)) {
        throw new Error('Không đọc được đầy đủ dữ liệu truyện để sao lưu.');
      }
      allData.novels[meta.id] = loaded.novel;
    }

    return portableBrowserSnapshot(allData);
  }, [awaitNovelDiskIdle, dirHandle, genreTabsTemplatesRef, globalTabsConfig, loadNovelData, novelStatsById, novelsMetadata]);

  const latestBuild = useRef(buildSnapshot);
  useEffect(() => { latestBuild.current = buildSnapshot; }, [buildSnapshot]);
  const [history, setHistory] = useState(null);
  const hasStories = Boolean(novelsMetadata?.length);
  const importing = importProgress !== null;
  useEffect(() => {
    if (!dirHandle || importing) return;
    let active = true;
    let running = false;
    async function refresh() {
      if (!active || running) return;
      running = true;
      try {
        const update = async () => {
          if (!active) return;
          const build = latestBuild.current;
          const names = hasStories
            ? await saveDailyBackup(dirHandle, build, () => active && build === latestBuild.current)
            : await listDailyBackups(dirHandle);
          if (active) setHistory({ root: dirHandle, names });
        };
        if (navigator.locks?.request) await navigator.locks.request('ttc-daily-backup', update);
        else await update();
      } catch {
        if (active) setHistory(previous => ({
          root: dirHandle, names: previous?.root === dirHandle ? previous.names : [],
          error: 'Chưa hoàn tất sao lưu. Kiểm tra dung lượng và quyền truy cập. Ứng dụng sẽ tự thử lại.',
        }));
      } finally {
        running = false;
      }
    }
    const first = setTimeout(refresh, 5000);
    const timer = setInterval(refresh, 5 * 60 * 1000);
    return () => { active = false; clearTimeout(first); clearInterval(timer); };
  }, [dirHandle, hasStories, importing]);

  const dailyBackup = {
    names: history?.root === dirHandle ? history?.names : [],
    error: history?.root === dirHandle && history?.error,
    async download(name) {
      try {
        const payload = await readDailyBackup(dirHandle, name);
        if (!payload) throw new Error();
        downloadJsonFile(name, payload);
      } catch {
        showToast('Không đọc được bản sao đã chọn.', 'error');
      }
    },
  };

  const handleExportBackup = useCallback(async () => {
    try {
      const payload = await buildSnapshot();
      const filename = `TangThuCac_Backup_${payload.exportedAt.replace(/:/g, '-')}.json`;
      if (dirHandle && dirHandle !== 'LOCAL_STORAGE') {
        await writeFolderBackup(dirHandle, filename, payload);
        showToast(`Đã lưu bản sao vào backup/${filename}`);
      } else {
        downloadJsonFile(filename, payload);
        showToast('Đã xuất bản sao thư viện.');
      }
    } catch {
      showToast('Loi khi xuat backup!', 'error');
    }
  }, [buildSnapshot, dirHandle, showToast]);

  const handleExportIndexOnly = useCallback(async () => {
    try {
      downloadJsonFile(`TangThuCac_Index_${new Date().toISOString().slice(0, 10)}.json`, await portableBrowserSnapshot({
        backupVersion: 2,
        indexOnly: true,
        genreTabsTemplates: { ...genreTabsTemplatesRef.current },
        exportedAt: new Date().toISOString(),
        config: globalTabsConfig,
        metadata: novelsMetadata,
        novelStats: { ...novelStatsById },
      }));
      showToast('Da xuat file index.');
    } catch {
      showToast('Loi xuat index!', 'error');
    }
  }, [genreTabsTemplatesRef, globalTabsConfig, novelStatsById, novelsMetadata, showToast]);

  const handleImportBackup = useCallback((event) => {
    const file = event.target.files[0];
    if (!file) return;

    setImportProgress({ stage: 'Dang doc file...', current: 0, total: 1 });
    const reader = new FileReader();

    reader.onload = async (loadEvent) => {
      try {
        setImportProgress({ stage: 'Dang chuan hoa du lieu...', current: 0, total: 1 });
        const parsed = JSON.parse(loadEvent.target.result);
        if (!Array.isArray(parsed?.metadata) || !Array.isArray(parsed.config) ||
            parsed.metadata.some(meta => !meta?.id)) {
          setImportProgress(null);
          showToast('File khong dung cau truc Tang Thu Cac.', 'error');
          return;
        }
        const ids = new Set(parsed.metadata.map(meta => String(meta.id)));
        if (ids.size !== parsed.metadata.length) throw new Error('Trùng mã truyện.');
        const indexOnly = parsed.indexOnly === true ||
          (parsed.backupVersion == null && !Object.hasOwn(parsed, 'novels'));
        if (!indexOnly && (!parsed.novels || typeof parsed.novels !== 'object' ||
            Array.isArray(parsed.novels) || Object.keys(parsed.novels).length !== ids.size ||
            [...ids].some(id => !Object.hasOwn(parsed.novels, id) || String(parsed.novels[id]?.id) !== id))) {
          throw new Error('Bản sao thiếu dữ liệu truyện.');
        }
        let backup = migrateBackup(parsed);
        if (indexOnly) backup.novels = {};

        if (!dirHandle || dirHandle === 'LOCAL_STORAGE') {
          backup = await importBrowserImages(backup);
        }
        const safeConfig = resolveSafeTabsConfig(backup.config);
        const stats = backup.novelStats && typeof backup.novelStats === 'object' ? backup.novelStats : {};

        const novelEntries =
          backup.novels && typeof backup.novels === 'object' ? Object.entries(backup.novels) : [];
        for (let i = 0; i < novelEntries.length; i += 1) {
          setImportProgress({
            stage: `Dang ghi truyen ${i + 1}/${novelEntries.length}...`,
            current: i + 1,
            total: novelEntries.length,
          });
          const novelResult = await syncNovel(novelEntries[i][1], dirHandle, {
            immediate: true,
            forceBackup: true,
            fullWrite: true,
          });
          if (!novelResult?.ok) {
            setImportProgress(null);
            showToast(
              `Khôi phục thất bại ở truyện ${i + 1}/${novelEntries.length}. Dữ liệu trên đĩa chưa hoàn chỉnh, chưa áp dụng import vào app.`,
              'error'
            );
            return;
          }
        }

        setImportProgress({ stage: 'Đang ghi danh mục...', current: 0, total: 1 });
        const indexResult = await syncIndex(backup.metadata, safeConfig, dirHandle, stats, backup.genreTabsTemplates);
        if (!indexResult?.ok) {
          setImportProgress(null);
          showToast('Khôi phục thất bại: không ghi được danh mục.', 'error');
          return;
        }
        setGlobalTabsConfig(safeConfig);
        setNovelsMetadata(backup.metadata);
        if (backup.genreTabsTemplates) {
          genreTabsTemplatesRef.current = backup.genreTabsTemplates;
          setGenreTabsTemplates(backup.genreTabsTemplates);
        }
        novelsMetadataRef.current = backup.metadata;
        novelStatsByIdRef.current = stats;
        setNovelStatsById(stats);

        setImportProgress(null);
        showToast('Khoi phuc thanh cong! Tai lai trang...');
        setTimeout(() => window.location.reload(), 1200);
      } catch {
        setImportProgress(null);
        showToast('Loi doc file backup!', 'error');
      }
    };

    reader.onerror = () => {
      setImportProgress(null);
      showToast('Loi doc file!', 'error');
    };

    reader.readAsText(file);
    event.target.value = '';
  }, [
    dirHandle,
    novelStatsByIdRef,
    setGenreTabsTemplates,
    genreTabsTemplatesRef,
    novelsMetadataRef,
    resolveSafeTabsConfig,
    setGlobalTabsConfig,
    setNovelStatsById,
    setNovelsMetadata,
    showToast,
    syncIndex,
    syncNovel,
  ]);

  return {
    dailyBackup,
    showConnectReminder,
    dismissConnectReminder,
    importProgress,
    handleConnectFolder,
    handleExportBackup,
    handleExportIndexOnly,
    handleImportBackup,
  };
}
