/**
 * Central shell state for App.jsx.
 * Owns the big pile of top-level UI state, localStorage-backed settings,
 * and the refs that other hooks need to share.
 * Keeps App.jsx focused on orchestration instead of state wiring.
 */
import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { INITIAL_TABS_CONFIG, MOCK_METADATA } from './MasterEngines.js';
import { migrateIndex } from './dataMigration.js';
import { safeString } from './MasterUtils.jsx';
import {
  readLocalBooleanSafe,
  readLocalJsonWithBackup,
  readLocalStringSafe,
  writeLocalJsonWithBackup,
  writeLocalStringSafe,
} from './storageSafe.js';
import {
  loadPersistedDirectoryHandle,
  queryPersistedDirectoryReadPermission,
} from './lib/directoryHandleStore.js';
import {
  mergeBundledGenreTabsTemplatesInto,
  mergeGenreTabsTemplatesFromLocalStorage,
} from './lib/genreTabsTemplateStore.js';
import { readNovelCatalog } from './lib/recoverNovelCatalog.js';
import { hydrateTabsAutoSyncConfigs } from './lib/tabAutoSyncFieldMap.js';
import { useToast } from './useToast.js';

function readLocalString(key, fallback = '') {
  return readLocalStringSafe(key, fallback);
}

function readLocalBoolean(key, fallback = false) {
  return readLocalBooleanSafe(key, fallback);
}

function readGeminiApiKeys() {
  const { value: parsed } = readLocalJsonWithBackup('tangthu_apikeys', 'tangthu_apikeys_backup', []);
  if (Array.isArray(parsed) && parsed.length > 0) return parsed;

  const legacyKey = readLocalString('tangthu_apikey', '');
  return legacyKey ? [legacyKey] : [];
}

export function useAppShellState() {
  const [novelsMetadata, setNovelsMetadata] = useState(MOCK_METADATA);
  const [activeNovelData, setActiveNovelData] = useState(null);
  const [globalTabsConfig, setGlobalTabsConfig] = useState(() => hydrateTabsAutoSyncConfigs(INITIAL_TABS_CONFIG).tabsConfig);

  const [menu1Visible, setMenu1Visible] = useState(false);
  const [activeTabLon, setActiveTabLon] = useState('tong-quan');
  const [activeTabNho, setActiveTabNho] = useState(null);
  const [activeTabCon, setActiveTabCon] = useState(null);

  const [selectedEntityId, setSelectedEntityId] = useState(null);
  const entityAdvancedRef = useRef(null);
  const ENTITY_PAGE_SIZE = 12;

  const [collectionSubTab, setCollectionSubTab] = useState('list');
  const [navHistory, setNavHistory] = useState([]);

  const [selectedMilestoneId, setSelectedMilestoneId] = useState(null);
  const [editingMilestoneData, setEditingMilestoneData] = useState(null);

  const [selectedDescriptionId, setSelectedDescriptionId] = useState(null);
  const [editingDescriptionData, setEditingDescriptionData] = useState(null);
  const [isDescriptionModalOpen, setIsDescriptionModalOpen] = useState(false);

  const [isEntityEditing, setIsEntityEditing] = useState(false);
  const [isSplitPreview, setIsSplitPreview] = useState(false);
  const [recentlyMergedFields, setRecentlyMergedFields] = useState(new Set());
  const [livePreviewText, setLivePreviewText] = useState('');
  const [debouncedMarkdownPreview, setDebouncedMarkdownPreview] = useState('');
  const [isExtractingAI, setIsExtractingAI] = useState(false);
  const [isGeneratingReview, setIsGeneratingReview] = useState(false);

  const [isEditingMode, setIsEditingMode] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isManageTabsOpen, setIsManageTabsOpen] = useState(false);
  const [isDeepSearchOpen, setIsDeepSearchOpen] = useState(false);
  const [isInNovelSearchOpen, setIsInNovelSearchOpen] = useState(false);
  const [xrefDraft, setXrefDraft] = useState({ from: '', to: '', note: '' });
  const [neoXrefSectionOpen, setNeoXrefSectionOpen] = useState(false);
  const [overviewNeoOpen, setOverviewNeoOpen] = useState(false);
  const [xrefAiPanel, setXrefAiPanel] = useState(null);

  const [overviewHubOpen, setOverviewHubOpen] = useState(false);
  const [overviewHubTab, setOverviewHubTab] = useState('create');
  const [hubCreatePath, setHubCreatePath] = useState('');
  const [hubCreateInput, setHubCreateInput] = useState('');
  const [hubCreatePreview, setHubCreatePreview] = useState(null);
  const [hubCreateBusy, setHubCreateBusy] = useState(false);
  const [hubUpdateChapter, setHubUpdateChapter] = useState('');
  const [hubUpdateText, setHubUpdateText] = useState('');
  const [hubUpdatePanel, setHubUpdatePanel] = useState(null);

  const [isEntityModalOpen, setIsEntityModalOpen] = useState(false);
  const [editingEntityData, setEditingEntityData] = useState(null);
  const [isMilestoneModalOpen, setIsMilestoneModalOpen] = useState(false);
  const [isAutoSyncGuideOpen, setIsAutoSyncGuideOpen] = useState(false);
  const [isEntityNotesGuideOpen, setIsEntityNotesGuideOpen] = useState(false);
  const [quickCreateData, setQuickCreateData] = useState(null);

  const [confirmDialog, setConfirmDialog] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null,
  });

  const [overviewForm, setOverviewForm] = useState(null);

  const [wikiExactMatchOnly, setWikiExactMatchOnly] = useState(() => readLocalBoolean('tangthu_wiki_exact', false));
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [commandPaletteQuery, setCommandPaletteQuery] = useState('');
  const deferredCommandPaletteQuery = useDeferredValue(commandPaletteQuery);
  const [overviewStatsOpen, setOverviewStatsOpen] = useState(false);
  const commandPaletteOpenRef = useRef(false);

  const [dirHandle, setDirHandle] = useState(null);
  const [activeNovelDirHandle, setActiveNovelDirHandle] = useState(null);
  const [isDirectoryConnectionBootstrapping, setIsDirectoryConnectionBootstrapping] = useState(true);

  const { toastMessage, setToastMessage, toastTimerRef, showToast } = useToast();

  const [lightboxSrc, setLightboxSrc] = useState(null);
  const [editingTab, setEditingTab] = useState(null);

  const [geminiApiKeys, setGeminiApiKeys] = useState(() => readGeminiApiKeys());
  const handleSaveApiKeys = useCallback((keys) => {
    const filtered = keys.map((k) => k.trim()).filter(Boolean);
    setGeminiApiKeys(filtered);
    writeLocalJsonWithBackup('tangthu_apikeys', 'tangthu_apikeys_backup', filtered);
    if (filtered.length > 0) writeLocalStringSafe('tangthu_apikey', filtered[0]);
  }, []);
  const [aiMode, setAiMode] = useState(() => {
    const saved = readLocalString('tangthu_ai_mode', 'standard');
    return saved === 'quick' ? 'quick' : 'standard';
  });
  const [performanceMode, setPerformanceMode] = useState(() => readLocalBoolean('tangthu_perf_mode', false));
  const [autoLinkToastEnabled, setAutoLinkToastEnabled] = useState(() => {
    const saved = readLocalString('tangthu_autolink_toast', '1');
    return saved !== '0';
  });

  const [novelStatsById, setNovelStatsById] = useState({});
  const [genreTabsTemplates, setGenreTabsTemplates] = useState({});
  const [isStatsBackfilling, setIsStatsBackfilling] = useState(false);
  const novelStatsByIdRef = useRef({});
  const genreTabsTemplatesRef = useRef(genreTabsTemplates);
  const novelsMetadataRef = useRef(novelsMetadata);
  const globalTabsConfigRef = useRef(globalTabsConfig);
  const dirHandleRef = useRef(dirHandle);
  const activeNovelDataRef = useRef(activeNovelData);
  const deepSearchIndexByNovelIdRef = useRef(new Map());
  const deepSearchWorkerRef = useRef(null);
  const deepSearchWorkerReqIdRef = useRef(0);
  const lazyTabLoadInFlightRef = useRef(new Set());
  const lazyFullHydrateInFlightRef = useRef(new Set());
  const confirmDeleteEntityRef = useRef(null);
  const directoryRestoreAttemptedRef = useRef(false);

  useEffect(() => {
    commandPaletteOpenRef.current = isCommandPaletteOpen;
    novelsMetadataRef.current = novelsMetadata;
    globalTabsConfigRef.current = globalTabsConfig;
    dirHandleRef.current = dirHandle;
    activeNovelDataRef.current = activeNovelData;
    novelStatsByIdRef.current = novelStatsById;
    genreTabsTemplatesRef.current = genreTabsTemplates;
  }, [
    activeNovelData,
    dirHandle,
    globalTabsConfig,
    isCommandPaletteOpen,
    novelStatsById,
    genreTabsTemplates,
    novelsMetadata,
  ]);

  useEffect(() => {
    if (directoryRestoreAttemptedRef.current) return;
    directoryRestoreAttemptedRef.current = true;
    if (dirHandle) {
      setIsDirectoryConnectionBootstrapping(false);
      return;
    }

    let cancelled = false;
    let finished = false;
    const forceStopOverlayTimer = setTimeout(() => {
      if (!cancelled) {
        setIsDirectoryConnectionBootstrapping(false);
      }
    }, 5000);

    const withTimeout = async (promise, timeoutMs = 2500) =>
      Promise.race([
        promise,
        new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
      ]);

    const applySnapshot = (snapshot, cacheFolderSnapshot = true) => {
      if (!snapshot || typeof snapshot !== 'object') return false;
      try {
        const parsed = migrateIndex(snapshot);
        const nextMetadata = Array.isArray(parsed.metadata) ? parsed.metadata : [];
        const nextConfig = Array.isArray(parsed.config) && parsed.config.length > 0
          ? parsed.config
          : hydrateTabsAutoSyncConfigs(INITIAL_TABS_CONFIG).tabsConfig;
        const nextStats =
          parsed.novelStats && typeof parsed.novelStats === 'object' ? parsed.novelStats : {};
        const rawGenreTabs =
          parsed.genreTabsTemplates && typeof parsed.genreTabsTemplates === 'object'
            ? parsed.genreTabsTemplates
            : {};
        const lsMerged = mergeGenreTabsTemplatesFromLocalStorage(rawGenreTabs);
        const { next: nextGenreTemplates } = mergeBundledGenreTabsTemplatesInto(lsMerged.next);
        setNovelsMetadata(nextMetadata);
        setGlobalTabsConfig(nextConfig);
        setNovelStatsById(nextStats);
        setGenreTabsTemplates(nextGenreTemplates);
        setActiveNovelData(null);
        setActiveNovelDirHandle(null);
        novelsMetadataRef.current = nextMetadata;
        globalTabsConfigRef.current = nextConfig;
        novelStatsByIdRef.current = nextStats;
        genreTabsTemplatesRef.current = nextGenreTemplates;
        if (!cacheFolderSnapshot) return true;
        try {
          localStorage.setItem(
            'tangthu_index_shadow',
            JSON.stringify({
              metadata: nextMetadata,
              config: nextConfig,
              novelStats: nextStats,
              genreTabsTemplates: nextGenreTemplates,
            })
          );
        } catch {
          /* best-effort — cùng shape với useAppPersistence.persistIndexShadow */
        }
        return true;
      } catch {
        return false;
      }
    };

    const loadSnapshotFromHandle = async (handle) => {
      const { snapshot } = await readNovelCatalog(handle);
      return !cancelled && applySnapshot(snapshot);
    };

    /** Đọc index từ đĩa; timeout chỉ “mềm” — luôn chờ promise gốc xong để không ghi đè bằng tangthu_index_shadow cũ khi đĩa chậm. */
    const INDEX_SNAPSHOT_SOFT_DEADLINE_MS = 4000;
    const awaitIndexSnapshotFromHandle = async (handle) => {
      const snapshotPromise = loadSnapshotFromHandle(handle);
      const quick = await withTimeout(snapshotPromise, INDEX_SNAPSHOT_SOFT_DEADLINE_MS);
      if (quick !== null) return quick;
      return await snapshotPromise;
    };

    const loadShadowSnapshot = () => {
      try {
        const raw = localStorage.getItem('tangthu_index_shadow');
        if (!raw) return false;
        return applySnapshot(JSON.parse(raw));
      } catch {
        return false;
      }
    };

    const browserLibraryPending = readLocalString('tangthu_storage_mode', '') === 'browser';
    const restoreConnection = async (handle) => {
      const hydrated = await awaitIndexSnapshotFromHandle(handle);
      if (!hydrated || cancelled) return false;
      setDirHandle(handle);
      const label = safeString(handle.name || '').trim();
      showToast(label ? `Đã kết nối lại thư mục Truyện «${label}».` : 'Đã kết nối lại thư mục Truyện.');
      return true;
    };

    const offerDirectoryPermission = (handle) => {
      const label = safeString(handle.name || '').trim();
      showToast(
        label ? `Cần cấp quyền cho thư mục Truyện «${label}».` : 'Cần cấp quyền cho thư mục Truyện đã lưu.',
        'warning',
        {
          actionLabel: 'Cho phép truy cập lại',
          durationMs: 0,
          onAction: async () => {
            if (cancelled) return;
            try {
              const permission = await handle.requestPermission({ mode: 'readwrite' });
              if (cancelled) return;
              if (permission !== 'granted') {
                offerDirectoryPermission(handle);
                return;
              }
              if (!await restoreConnection(handle) && !cancelled) {
                showToast('Không tìm thấy danh mục Truyện trong thư mục đã lưu.', 'error');
              }
            } catch (error) {
              if (!cancelled) showToast(
                error?.code === 'game_root_rejected' ? error.message : 'Không thể mở lại thư mục Truyện đã lưu.',
                'error'
              );
            }
          },
        }
      );
    };

    const run = async () => {
      try {
        const handleLoadPromise = loadPersistedDirectoryHandle();
        const storedHandle = await withTimeout(handleLoadPromise, 2500) ?? await handleLoadPromise;
        if (cancelled) return;

        if (storedHandle) {
          const permissionPromise = queryPersistedDirectoryReadPermission(storedHandle);
          const permission = await withTimeout(permissionPromise, 1500) ?? await permissionPromise;
          if (cancelled) return;
          if (permission === 'granted' && await restoreConnection(storedHandle)) return;
          if (cancelled) return;
          if (permission !== 'granted' && typeof storedHandle.requestPermission === 'function') {
            loadShadowSnapshot();
            offerDirectoryPermission(storedHandle);
            return;
          }
        }

        if (!cancelled) {
          loadShadowSnapshot();
          if (browserLibraryPending) {
            showToast('Truyện đang nằm trong trình duyệt. Kết nối một thư mục để chuyển chúng sang máy.', 'warning');
          }
        }
      } catch (error) {
        if (error?.code !== 'game_root_rejected') {
          console.warn('[TTC] Failed to restore directory connection:', error);
        }
        if (!cancelled) {
          loadShadowSnapshot();
          if (error?.code === 'game_root_rejected') showToast(error.message, 'warning');
        }
      } finally {
        clearTimeout(forceStopOverlayTimer);
        if (!cancelled) {
          finished = true;
          setIsDirectoryConnectionBootstrapping(false);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (!finished) directoryRestoreAttemptedRef.current = false;
      clearTimeout(forceStopOverlayTimer);
    };
  }, [
    dirHandle,
    globalTabsConfigRef,
    novelStatsByIdRef,
    genreTabsTemplatesRef,
    novelsMetadataRef,
    showToast,
    setDirHandle,
    setGlobalTabsConfig,
    setNovelStatsById,
    setNovelsMetadata,
  ]);

  useEffect(() => {
    writeLocalStringSafe('tangthu_wiki_exact', wikiExactMatchOnly ? '1' : '0');
  }, [wikiExactMatchOnly]);

  useEffect(() => {
    writeLocalStringSafe('tangthu_ai_mode', aiMode);
  }, [aiMode]);

  useEffect(() => {
    writeLocalStringSafe('tangthu_perf_mode', performanceMode ? '1' : '0');
  }, [performanceMode]);

  useEffect(() => {
    writeLocalStringSafe('tangthu_autolink_toast', autoLinkToastEnabled ? '1' : '0');
  }, [autoLinkToastEnabled]);

  useEffect(() => {
    if (activeNovelData) {
      setOverviewForm({
        status: activeNovelData.status,
        chaptersRead: activeNovelData.chaptersRead,
        chaptersTotal: activeNovelData.chaptersTotal,
        rating: activeNovelData.rating,
        review: activeNovelData.review,
        ratingOpinion: safeString(activeNovelData.ratingOpinion),
      });
    }
  }, [activeNovelData]);

  useEffect(() => {
    if (!Array.isArray(novelsMetadata)) return;
    const keep = new Set(novelsMetadata.map((n) => n.id));
    const idx = deepSearchIndexByNovelIdRef.current;
    for (const k of idx.keys()) {
      if (!keep.has(k)) idx.delete(k);
    }
  }, [novelsMetadata]);

  useEffect(() => {
    return () => {
      if (deepSearchWorkerRef.current) {
        try {
          deepSearchWorkerRef.current.terminate();
        } catch {
          void 0;
        }
        deepSearchWorkerRef.current = null;
      }
    };
  }, []);

  return {
    novelsMetadata,
    setNovelsMetadata,
    activeNovelData,
    setActiveNovelData,
    globalTabsConfig,
    setGlobalTabsConfig,
    menu1Visible,
    setMenu1Visible,
    activeTabLon,
    setActiveTabLon,
    activeTabNho,
    setActiveTabNho,
    activeTabCon,
    setActiveTabCon,
    selectedEntityId,
    setSelectedEntityId,
    entityAdvancedRef,
    ENTITY_PAGE_SIZE,
    collectionSubTab,
    setCollectionSubTab,
    navHistory,
    setNavHistory,
    selectedMilestoneId,
    setSelectedMilestoneId,
    editingMilestoneData,
    setEditingMilestoneData,
    selectedDescriptionId,
    setSelectedDescriptionId,
    editingDescriptionData,
    setEditingDescriptionData,
    isDescriptionModalOpen,
    setIsDescriptionModalOpen,
    isEntityEditing,
    setIsEntityEditing,
    isSplitPreview,
    setIsSplitPreview,
    recentlyMergedFields,
    setRecentlyMergedFields,
    livePreviewText,
    setLivePreviewText,
    debouncedMarkdownPreview,
    setDebouncedMarkdownPreview,
    isExtractingAI,
    setIsExtractingAI,
    isGeneratingReview,
    setIsGeneratingReview,
    isEditingMode,
    setIsEditingMode,
    isSettingsOpen,
    setIsSettingsOpen,
    isManageTabsOpen,
    setIsManageTabsOpen,
    isDeepSearchOpen,
    setIsDeepSearchOpen,
    isInNovelSearchOpen,
    setIsInNovelSearchOpen,
    xrefDraft,
    setXrefDraft,
    neoXrefSectionOpen,
    setNeoXrefSectionOpen,
    overviewNeoOpen,
    setOverviewNeoOpen,
    xrefAiPanel,
    setXrefAiPanel,
    overviewHubOpen,
    setOverviewHubOpen,
    overviewHubTab,
    setOverviewHubTab,
    hubCreatePath,
    setHubCreatePath,
    hubCreateInput,
    setHubCreateInput,
    hubCreatePreview,
    setHubCreatePreview,
    hubCreateBusy,
    setHubCreateBusy,
    hubUpdateChapter,
    setHubUpdateChapter,
    hubUpdateText,
    setHubUpdateText,
    hubUpdatePanel,
    setHubUpdatePanel,
    isEntityModalOpen,
    setIsEntityModalOpen,
    editingEntityData,
    setEditingEntityData,
    isMilestoneModalOpen,
    setIsMilestoneModalOpen,
    isAutoSyncGuideOpen,
    setIsAutoSyncGuideOpen,
    isEntityNotesGuideOpen,
    setIsEntityNotesGuideOpen,
    quickCreateData,
    setQuickCreateData,
    confirmDialog,
    setConfirmDialog,
    overviewForm,
    setOverviewForm,
    wikiExactMatchOnly,
    setWikiExactMatchOnly,
    isCommandPaletteOpen,
    setIsCommandPaletteOpen,
    commandPaletteQuery,
    setCommandPaletteQuery,
    deferredCommandPaletteQuery,
    overviewStatsOpen,
    setOverviewStatsOpen,
    commandPaletteOpenRef,
    dirHandle,
    setDirHandle,
    activeNovelDirHandle,
    setActiveNovelDirHandle,
    isDirectoryConnectionBootstrapping,
    toastMessage,
    setToastMessage,
    toastTimerRef,
    showToast,
    lightboxSrc,
    setLightboxSrc,
    editingTab,
    setEditingTab,
    geminiApiKeys,
    setGeminiApiKeys,
    handleSaveApiKeys,
    aiMode,
    setAiMode,
    performanceMode,
    setPerformanceMode,
    autoLinkToastEnabled,
    setAutoLinkToastEnabled,
    novelStatsById,
    genreTabsTemplates,
    setGenreTabsTemplates,
    setNovelStatsById,
    isStatsBackfilling,
    setIsStatsBackfilling,
    novelStatsByIdRef,
    genreTabsTemplatesRef,
    novelsMetadataRef,
    globalTabsConfigRef,
    dirHandleRef,
    activeNovelDataRef,
    deepSearchIndexByNovelIdRef,
    deepSearchWorkerRef,
    deepSearchWorkerReqIdRef,
    lazyTabLoadInFlightRef,
    lazyFullHydrateInFlightRef,
    confirmDeleteEntityRef,
  };
}
