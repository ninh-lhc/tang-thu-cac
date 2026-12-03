/**
 * Hook CRUD Game: game, nhóm, thẻ, ảnh và hồ sơ G14 trên thẻ.
 * Chỉ ghi khi có dirHandle + catalog hợp lệ.
 * Ai dùng: AppGameWorkspace.jsx.
 */

import { useCallback, useState } from 'react';
import {
  appendGameCardUpgrade,
  attachGameCardImage,
  createGameCard,
  deleteGameCard,
  deleteGameCardBuild,
  deleteGameCardReferenceSource,
  deleteGameCardUpgrade,
  detachGameCardImage,
  saveGameCardBuild,
  saveGameCardReferenceSource,
  setGameCardProgress,
  updateGameCard,
  updateGameCardUpgrade,
  updateGroupFieldsTemplate,
} from './lib/gameCardOps.js';
import { readGameImage } from './lib/gameImageStorage.js';
import {
  appendGameAccountUpgrade,
  createGame,
  createGroup,
  deleteGame,
  deleteGameAccountRequirement,
  deleteGameAccountUpgrade,
  deleteGameReferenceSource,
  deleteGroup,
  loadGamePackageForCatalogEntry,
  renameGroup,
  reorderGroups,
  saveGameAccountRequirement,
  saveGameReferenceSource,
  setGameAccountBasics,
  updateGameAccountUpgrade,
  updateGameMetadata,
} from './lib/gameLibraryOps.js';

function sortGroups(groups) {
  return [...(groups || [])].sort((a, b) => {
    const order = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    if (order !== 0) return order;
    return String(a.label || '').localeCompare(String(b.label || ''), 'vi');
  });
}

/**
 * @param {{
 *   getDirHandle: () => any,
 *   catalog: object|null,
 *   status: string,
 *   replaceCatalog: (catalog: object|null) => void,
 * }} deps
 */
export function useGameLibrary(deps) {
  const { getDirHandle, catalog, status, replaceCatalog } = deps;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [openGameId, setOpenGameId] = useState(null);
  const [openPackage, setOpenPackage] = useState(null);

  const canWrite = status === 'connected' && Boolean(catalog) && Array.isArray(catalog?.games);

  const refreshOpenPackage = useCallback(
    async (gameId) => {
      const handle = getDirHandle?.();
      if (!handle || !catalog || !gameId) {
        setOpenPackage(null);
        return { ok: false, reason: 'not_ready' };
      }
      const loaded = await loadGamePackageForCatalogEntry(handle, catalog, gameId);
      if (!loaded.ok) {
        setOpenPackage(null);
        setMessage(loaded.error?.message || 'Không mở được package game.');
        return loaded;
      }
      setOpenPackage(loaded.pkg);
      setOpenGameId(gameId);
      return loaded;
    },
    [catalog, getDirHandle]
  );

  const openGame = useCallback(
    async (gameId) => {
      if (!canWrite) {
        setMessage('Cần kết nối catalog Game hợp lệ trước khi mở game.');
        return { ok: false, reason: 'not_connected' };
      }
      setBusy(true);
      try {
        const result = await refreshOpenPackage(gameId);
        if (result.ok) setMessage('');
        return result;
      } finally {
        setBusy(false);
      }
    },
    [canWrite, refreshOpenPackage]
  );

  const closeGame = useCallback(() => {
    setOpenGameId(null);
    setOpenPackage(null);
  }, []);

  const runWrite = useCallback(
    async (operation, successMessage) => {
      if (!canWrite) {
        const fail = { ok: false, reason: 'not_connected', error: new Error('Chưa kết nối catalog Game hợp lệ.') };
        setMessage(fail.error.message);
        return fail;
      }
      const handle = getDirHandle?.();
      if (!handle) {
        const fail = { ok: false, reason: 'no_directory', error: new Error('Chưa có thư mục Game để ghi.') };
        setMessage(fail.error.message);
        return fail;
      }
      setBusy(true);
      setMessage('');
      try {
        const result = await operation(handle, catalog);
        if (!result.ok) {
          setMessage(result.error?.message || 'Thao tác Game thất bại.');
          return result;
        }
        if (result.catalog) replaceCatalog(result.catalog);
        if (result.pkg && openGameId && String(result.pkg.id) === String(openGameId)) {
          setOpenPackage(result.pkg);
        }
        if (successMessage) setMessage(successMessage);
        return result;
      } finally {
        setBusy(false);
      }
    },
    [canWrite, catalog, getDirHandle, openGameId, replaceCatalog]
  );

  const createNewGame = useCallback(
    (fields) =>
      runWrite(
        (handle, currentCatalog) => createGame(handle, currentCatalog, fields),
        'Đã tạo game mới.'
      ),
    [runWrite]
  );

  const editGame = useCallback(
    (gameId, fields) =>
      runWrite(
        (handle, currentCatalog) => updateGameMetadata(handle, currentCatalog, gameId, fields),
        'Đã cập nhật thông tin game.'
      ),
    [runWrite]
  );

  const removeGame = useCallback(
    (gameId) =>
      runWrite(async (handle, currentCatalog) => {
        const result = await deleteGame(handle, currentCatalog, gameId);
        if (result.ok && String(openGameId) === String(gameId)) {
          setOpenGameId(null);
          setOpenPackage(null);
        }
        return result;
      }, 'Đã xóa game.'),
    [openGameId, runWrite]
  );

  const addGroup = useCallback(
    (gameId, fields) =>
      runWrite(
        (handle, currentCatalog) => createGroup(handle, currentCatalog, gameId, fields),
        'Đã thêm nhóm dữ liệu.'
      ),
    [runWrite]
  );

  const editGroupLabel = useCallback(
    (gameId, groupId, fields) =>
      runWrite(
        (handle, currentCatalog) => renameGroup(handle, currentCatalog, gameId, groupId, fields),
        'Đã đổi tên nhóm.'
      ),
    [runWrite]
  );

  const moveGroups = useCallback(
    (gameId, orderedGroupIds) =>
      runWrite(
        (handle, currentCatalog) => reorderGroups(handle, currentCatalog, gameId, orderedGroupIds),
        'Đã sắp xếp nhóm.'
      ),
    [runWrite]
  );

  const removeGroup = useCallback(
    (gameId, groupId) =>
      runWrite(
        (handle, currentCatalog) => deleteGroup(handle, currentCatalog, gameId, groupId),
        'Đã xóa nhóm.'
      ),
    [runWrite]
  );

  const addCard = useCallback(
    (gameId, groupId, fields) =>
      runWrite(
        (handle, currentCatalog) => createGameCard(handle, currentCatalog, gameId, groupId, fields),
        'Đã tạo thẻ.'
      ),
    [runWrite]
  );

  const editCard = useCallback(
    (gameId, groupId, cardId, fields) =>
      runWrite(
        (handle, currentCatalog) => updateGameCard(handle, currentCatalog, gameId, groupId, cardId, fields),
        'Đã cập nhật thẻ.'
      ),
    [runWrite]
  );

  const removeCard = useCallback(
    (gameId, groupId, cardId) =>
      runWrite(
        (handle, currentCatalog) => deleteGameCard(handle, currentCatalog, gameId, groupId, cardId),
        'Đã xóa thẻ.'
      ),
    [runWrite]
  );

  const attachCardImage = useCallback(
    (gameId, groupId, cardId, file, role = 'avatar') =>
      runWrite(
        (handle, currentCatalog) =>
          attachGameCardImage(handle, currentCatalog, gameId, groupId, cardId, file, { role }),
        role === 'extra' ? 'Đã thêm ảnh bổ sung.' : 'Đã gắn ảnh đại diện.'
      ),
    [runWrite]
  );

  const detachCardImage = useCallback(
    (gameId, groupId, cardId, options = {}) =>
      runWrite(
        (handle, currentCatalog) =>
          detachGameCardImage(handle, currentCatalog, gameId, groupId, cardId, options),
        'Đã gỡ ảnh khỏi thẻ.'
      ),
    [runWrite]
  );

  const resolveImage = useCallback(
    async (ref) => {
      const handle = getDirHandle?.();
      const folderName = openPackage?.folderName;
      if (!handle || !folderName) {
        return { ok: false, reason: 'no_directory', error: new Error('Chưa mở package Game để đọc ảnh.') };
      }
      const read = await readGameImage(handle, folderName, ref);
      if (!read.ok) return read;
      const blob = new Blob([read.bytes], { type: read.mime || 'application/octet-stream' });
      return { ok: true, url: URL.createObjectURL(blob) };
    },
    [getDirHandle, openPackage]
  );

  const saveBuild = useCallback(
    (gameId, groupId, cardId, build) =>
      runWrite(
        (handle, currentCatalog) => saveGameCardBuild(handle, currentCatalog, gameId, groupId, cardId, build),
        build?.id ? 'Đã cập nhật cấu hình.' : 'Đã thêm cấu hình.'
      ),
    [runWrite]
  );

  const removeBuild = useCallback(
    (gameId, groupId, cardId, buildId) =>
      runWrite(
        (handle, currentCatalog) => deleteGameCardBuild(handle, currentCatalog, gameId, groupId, cardId, buildId),
        'Đã xóa cấu hình.'
      ),
    [runWrite]
  );

  const saveProgress = useCallback(
    (gameId, groupId, cardId, patch) =>
      runWrite(
        (handle, currentCatalog) => setGameCardProgress(handle, currentCatalog, gameId, groupId, cardId, patch),
        'Đã cập nhật tiến trình.'
      ),
    [runWrite]
  );

  const appendUpgrade = useCallback(
    (gameId, groupId, cardId, event) =>
      runWrite(
        (handle, currentCatalog) => appendGameCardUpgrade(handle, currentCatalog, gameId, groupId, cardId, event),
        'Đã ghi mốc nâng cấp.'
      ),
    [runWrite]
  );

  const editUpgrade = useCallback(
    (gameId, groupId, cardId, eventId, event) =>
      runWrite(
        (handle, currentCatalog) =>
          updateGameCardUpgrade(handle, currentCatalog, gameId, groupId, cardId, eventId, event),
        'Đã sửa mốc nâng cấp.'
      ),
    [runWrite]
  );

  const removeUpgrade = useCallback(
    (gameId, groupId, cardId, eventId) =>
      runWrite(
        (handle, currentCatalog) =>
          deleteGameCardUpgrade(handle, currentCatalog, gameId, groupId, cardId, eventId),
        'Đã xóa mốc nâng cấp.'
      ),
    [runWrite]
  );

  const saveFieldsTemplate = useCallback(
    (gameId, groupId, fieldsTemplate) =>
      runWrite(
        (handle, currentCatalog) =>
          updateGroupFieldsTemplate(handle, currentCatalog, gameId, groupId, fieldsTemplate),
        'Đã cập nhật trường của nhóm.'
      ),
    [runWrite]
  );

  const saveAccountBasics = useCallback(
    (gameId, basics) =>
      runWrite(
        (handle, currentCatalog) => setGameAccountBasics(handle, currentCatalog, gameId, basics),
        'Đã lưu hồ sơ căn cứ.'
      ),
    [runWrite]
  );

  const saveAccountRequirement = useCallback(
    (gameId, requirement) =>
      runWrite(
        (handle, currentCatalog) =>
          saveGameAccountRequirement(handle, currentCatalog, gameId, requirement),
        requirement?.id ? 'Đã cập nhật điều kiện nâng cấp.' : 'Đã thêm điều kiện nâng cấp.'
      ),
    [runWrite]
  );

  const removeAccountRequirement = useCallback(
    (gameId, requirementId) =>
      runWrite(
        (handle, currentCatalog) =>
          deleteGameAccountRequirement(handle, currentCatalog, gameId, requirementId),
        'Đã xóa điều kiện nâng cấp.'
      ),
    [runWrite]
  );

  const appendAccountUpgrade = useCallback(
    (gameId, event) =>
      runWrite(
        (handle, currentCatalog) => appendGameAccountUpgrade(handle, currentCatalog, gameId, event),
        'Đã ghi mốc nâng cấp căn cứ.'
      ),
    [runWrite]
  );

  const editAccountUpgrade = useCallback(
    (gameId, eventId, event) =>
      runWrite(
        (handle, currentCatalog) =>
          updateGameAccountUpgrade(handle, currentCatalog, gameId, eventId, event),
        'Đã sửa mốc nâng cấp căn cứ.'
      ),
    [runWrite]
  );

  const removeAccountUpgrade = useCallback(
    (gameId, eventId) =>
      runWrite(
        (handle, currentCatalog) =>
          deleteGameAccountUpgrade(handle, currentCatalog, gameId, eventId),
        'Đã xóa mốc nâng cấp căn cứ.'
      ),
    [runWrite]
  );

  const saveReferenceSource = useCallback(
    (gameId, source) =>
      runWrite(
        (handle, currentCatalog) => saveGameReferenceSource(handle, currentCatalog, gameId, source),
        source?.id ? 'Đã cập nhật nguồn của game.' : 'Đã thêm nguồn của game.'
      ),
    [runWrite]
  );

  const removeReferenceSource = useCallback(
    (gameId, sourceId) =>
      runWrite(
        (handle, currentCatalog) => deleteGameReferenceSource(handle, currentCatalog, gameId, sourceId),
        'Đã xóa nguồn của game.'
      ),
    [runWrite]
  );

  const saveCardReferenceSource = useCallback(
    (gameId, groupId, cardId, source) =>
      runWrite(
        (handle, currentCatalog) =>
          saveGameCardReferenceSource(handle, currentCatalog, gameId, groupId, cardId, source),
        source?.id ? 'Đã cập nhật nguồn của thẻ.' : 'Đã thêm nguồn của thẻ.'
      ),
    [runWrite]
  );

  const removeCardReferenceSource = useCallback(
    (gameId, groupId, cardId, sourceId) =>
      runWrite(
        (handle, currentCatalog) =>
          deleteGameCardReferenceSource(handle, currentCatalog, gameId, groupId, cardId, sourceId),
        'Đã xóa nguồn của thẻ.'
      ),
    [runWrite]
  );

  const groups = openPackage ? sortGroups(openPackage.groups) : [];

  return {
    canWrite,
    busy,
    message,
    openGameId,
    openPackage,
    groups,
    openGame,
    closeGame,
    createNewGame,
    editGame,
    removeGame,
    addGroup,
    editGroupLabel,
    moveGroups,
    removeGroup,
    addCard,
    editCard,
    removeCard,
    attachCardImage,
    detachCardImage,
    resolveImage,
    saveFieldsTemplate,
    saveBuild,
    removeBuild,
    saveProgress,
    appendUpgrade,
    editUpgrade,
    removeUpgrade,
    saveAccountBasics,
    saveAccountRequirement,
    removeAccountRequirement,
    appendAccountUpgrade,
    editAccountUpgrade,
    removeAccountUpgrade,
    saveReferenceSource,
    removeReferenceSource,
    saveCardReferenceSource,
    removeCardReferenceSource,
  };
}
