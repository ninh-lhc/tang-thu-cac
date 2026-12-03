// Khung giao diện vùng Game (bách khoa thẻ bài).
// G17: trong game ưu tiên bộ sưu tập theo mục; hồ sơ/nguồn game ở panel phụ.
// SAMPLE_* chỉ minh họa khi chưa kết nối; không ghi vào catalog người dùng.

import React, { useMemo, useState } from 'react';
import { ArrowLeft, FolderOpen, Layers, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { AppGameAccountPanel } from './AppGameAccountPanel.jsx';
import { AppGameCardPanel } from './AppGameCardPanel.jsx';
import { AppGameLookupPanel } from './AppGameLookupPanel.jsx';
import { SAMPLE_GAMES } from './appGameSampleData.js';
import { useGameBackup } from './useGameBackup.js';
import { useGameDirectory } from './useGameDirectory.js';
import { useGameLibrary } from './useGameLibrary.js';
import './AppGameWorkspace.css';

function GameArt({ variant }) {
  if (variant === 'empty') {
    return <div className="game-workspace__game-art game-workspace__game-art--empty">Chưa có ảnh</div>;
  }
  const extra = variant === 'alt' ? ' game-workspace__game-art--alt' : '';
  return <div className={`game-workspace__game-art${extra}`} aria-hidden="true" />;
}

function EntityCard({ card, groupLabel }) {
  return (
    <article className="game-workspace__entity-card" data-testid="game-entity-card">
      <div className="game-workspace__entity-art" aria-hidden="true" />
      <div className="game-workspace__entity-body">
        <span className="game-workspace__chip">{groupLabel}</span>
        <h3 className="game-workspace__entity-name">{card.name}</h3>
        <ul className="game-workspace__stats">
          {(card.stats || []).map((stat) => (
            <li key={stat} className="game-workspace__stat">
              {stat}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

function GameFormModal({ title, initial, onClose, onSubmit, busy }) {
  const [name, setName] = useState(initial?.title || initial?.name || '');
  const [blurb, setBlurb] = useState(initial?.blurb || '');
  return (
    <div className="game-workspace__modal-backdrop" role="presentation" data-testid="game-form-modal">
      <div
        className="game-workspace__modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-form-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="game-form-title" className="game-workspace__panel-title">
          {title}
        </h2>
        <label className="game-workspace__field">
          <span>Tên game</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            data-testid="game-form-title-input"
            autoFocus
          />
        </label>
        <label className="game-workspace__field">
          <span>Mô tả</span>
          <textarea
            value={blurb}
            onChange={(event) => setBlurb(event.target.value)}
            rows={3}
            data-testid="game-form-blurb-input"
          />
        </label>
        <div className="game-workspace__modal-actions">
          <button type="button" className="game-workspace__connect game-workspace__connect--secondary" onClick={onClose} disabled={busy}>
            Hủy
          </button>
          <button
            type="button"
            className="game-workspace__connect"
            disabled={busy || !name.trim()}
            data-testid="game-form-submit"
            onClick={() => {
              void onSubmit({ title: name.trim(), blurb: blurb.trim() });
            }}
          >
            Lưu
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppGameWorkspace({ onBack }) {
  const [selectedSampleId, setSelectedSampleId] = useState(null);
  const [activeGroupId, setActiveGroupId] = useState(null);
  const [searchDraft, setSearchDraft] = useState('');
  const [filterDraft, setFilterDraft] = useState('all');
  const [gameModal, setGameModal] = useState(null);
  const [groupLabelDraft, setGroupLabelDraft] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [gameSidePanel, setGameSidePanel] = useState(null);

  const directory = useGameDirectory();
  const {
    status,
    busy: dirBusy,
    catalog,
    rootLabel,
    message: dirMessage,
    getDirHandle,
    replaceCatalog,
    connectGameDirectory,
    requestGameAccessAgain,
    initializeMissingCatalog,
    disconnectGameDirectory,
  } = directory;

  const library = useGameLibrary({
    getDirHandle,
    catalog,
    status,
    replaceCatalog,
  });

  const {
    canWrite,
    busy: libBusy,
    message: libMessage,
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
  } = library;

  const backup = useGameBackup({
    getDirHandle,
    status,
    replaceCatalog,
    closeGame,
  });
  const busy = dirBusy || libBusy || backup.busy;
  const selectedSample = useMemo(
    () => SAMPLE_GAMES.find((game) => game.id === selectedSampleId) || null,
    [selectedSampleId]
  );

  const filteredCatalogGames = useMemo(() => {
    const catalogGames = catalog?.games || [];
    const q = searchDraft.trim().toLowerCase();
    if (!q) return catalogGames;
    return catalogGames.filter((game) => String(game.title || '').toLowerCase().includes(q));
  }, [catalog, searchDraft]);

  const connectionLabel = (() => {
    if (status === 'booting') return 'Đang kiểm tra kết nối…';
    if (status === 'connected') return rootLabel ? `Đã kết nối: ${rootLabel}` : 'Đã kết nối thư mục Game';
    if (status === 'catalog_missing') return rootLabel ? `Thiếu catalog — ${rootLabel}` : 'Thiếu catalog Game';
    if (status === 'needs_permission') return 'Cần cấp quyền thư mục Game';
    if (status === 'unsupported') return 'Trình duyệt không hỗ trợ chọn thư mục';
    if (status === 'error') return 'Lỗi kết nối / catalog Game';
    return 'Chưa kết nối thư mục dữ liệu Game';
  })();

  const activeGroup = useMemo(() => {
    if (openPackage) {
      return groups.find((group) => group.id === activeGroupId) || groups[0] || null;
    }
    if (!selectedSample) return null;
    const sampleGroups = selectedSample.groups || [];
    return sampleGroups.find((group) => group.id === activeGroupId) || sampleGroups[0] || null;
  }, [openPackage, groups, activeGroupId, selectedSample]);

  const handleSelectSample = (gameId) => {
    setSelectedSampleId(gameId);
    const game = SAMPLE_GAMES.find((item) => item.id === gameId);
    setActiveGroupId(game?.groups?.[0]?.id || null);
    setSearchDraft('');
    setFilterDraft('all');
  };

  const handleOpenCatalogGame = async (gameId) => {
    setSelectedSampleId(null);
    const result = await openGame(gameId);
    if (result.ok) {
      const sorted = [...(result.pkg.groups || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
      setActiveGroupId(sorted[0]?.id || null);
    }
  };

  const moveGroup = async (groupId, direction) => {
    if (!openGameId || !groups.length) return;
    const ids = groups.map((group) => group.id);
    const index = ids.indexOf(groupId);
    const swapWith = index + direction;
    if (index < 0 || swapWith < 0 || swapWith >= ids.length) return;
    const next = [...ids];
    [next[index], next[swapWith]] = [next[swapWith], next[index]];
    await moveGroups(openGameId, next);
  };

  const statusMessage = backup.message || libMessage || dirMessage;

  return (
    <div className="game-workspace" data-testid="game-workspace">
      <header className="game-workspace__header">
        <div className="game-workspace__brand">
          <div className="game-workspace__brand-mark" aria-hidden="true">
            <Layers size={18} />
          </div>
          <div>
            <h1 className="game-workspace__title">Bách khoa Game</h1>
            <p className="game-workspace__subtitle">{connectionLabel}</p>
          </div>
        </div>
        <button type="button" className="game-workspace__back" onClick={onBack}>
          <span className="game-workspace__back-inner">
            <ArrowLeft size={14} aria-hidden="true" />
            Quay lại chọn vùng
          </span>
        </button>
      </header>

      <section className="game-workspace__connection" data-testid="game-connection-panel" aria-label="Kết nối thư mục Game">
        <div className="game-workspace__connection-copy">
          <p className="game-workspace__connection-status" data-testid="game-connection-status">
            {connectionLabel}
          </p>
          {statusMessage ? (
            <p className="game-workspace__connection-message" data-testid="game-connection-message">
              {statusMessage}
            </p>
          ) : null}
          {status === 'connected' && catalog ? (
            <p className="game-workspace__connection-meta">
              Catalog: {catalog.games?.length || 0} game · schema {catalog.schemaKind}
            </p>
          ) : null}
        </div>
        <div className="game-workspace__connection-actions">
          {(status === 'disconnected' || status === 'error' || status === 'unsupported' || status === 'booting') && (
            <button
              type="button"
              className="game-workspace__connect"
              onClick={() => {
                void connectGameDirectory();
              }}
              disabled={busy || status === 'booting' || status === 'unsupported'}
              data-testid="game-connect-button"
            >
              <FolderOpen size={14} aria-hidden="true" />
              Kết nối thư mục Game
            </button>
          )}
          {status === 'needs_permission' && (
            <button
              type="button"
              className="game-workspace__connect"
              onClick={() => {
                void requestGameAccessAgain();
              }}
              disabled={busy}
              data-testid="game-permission-button"
            >
              Cho phép truy cập lại
            </button>
          )}
          {status === 'catalog_missing' && (
            <button
              type="button"
              className="game-workspace__connect"
              onClick={() => {
                void initializeMissingCatalog();
              }}
              disabled={busy}
              data-testid="game-init-catalog-button"
            >
              Khởi tạo catalog rỗng
            </button>
          )}
          {status === 'connected' && (
            <>
              <button
                type="button"
                className="game-workspace__connect game-workspace__connect--secondary"
                data-testid="game-export-backup"
                disabled={busy}
                onClick={() => {
                  void backup.exportBackup();
                }}
              >
                Xuất backup
              </button>
              <label className="game-workspace__connect game-workspace__connect--secondary">
                Nhập backup
                <input
                  type="file"
                  accept="application/json,.json"
                  data-testid="game-import-backup"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    void file.text().then((text) => backup.importBackupText(text));
                  }}
                />
              </label>
              <button
                type="button"
                className="game-workspace__connect game-workspace__connect--secondary"
                data-testid="game-orphan-preview"
                disabled={busy}
                onClick={() => {
                  void backup.previewOrphanImages();
                }}
              >
                Xem ảnh không dùng
              </button>
              {backup.orphanPreview?.orphans?.length ? (
                <span data-testid="game-orphan-confirm">
                  {backup.orphanPreview.orphans.length} ảnh, {backup.orphanPreview.totalBytes} byte.
                  <button type="button" data-testid="game-orphan-delete" disabled={busy} onClick={() => void backup.confirmDeleteOrphans()}>
                    Xác nhận xóa ảnh mồ côi
                  </button>
                </span>
              ) : null}
              {backup.pending ? (
                <span data-testid="game-restore-confirm">
                  Sẽ thay catalog ({backup.pending.summary?.gameCount || 0} game,{' '}
                  {backup.pending.summary?.imageCount || 0} ảnh).
                  <button type="button" data-testid="game-restore-confirm-button" disabled={busy} onClick={() => void backup.confirmOverwrite()}>
                    Xác nhận ghi đè
                  </button>
                  <button type="button" data-testid="game-restore-cancel" disabled={busy} onClick={backup.cancelOverwrite}>
                    Giữ dữ liệu hiện tại
                  </button>
                </span>
              ) : null}
            </>
          )}
          {(status === 'connected' || status === 'catalog_missing' || status === 'needs_permission') && (
            <>
              <button
                type="button"
                className="game-workspace__connect game-workspace__connect--secondary"
                onClick={() => {
                  void connectGameDirectory();
                }}
                disabled={busy}
              >
                Chọn thư mục khác
              </button>
              <button
                type="button"
                className="game-workspace__connect game-workspace__connect--secondary"
                onClick={() => {
                  closeGame();
                  void disconnectGameDirectory();
                }}
                disabled={busy}
              >
                Ngắt kết nối
              </button>
            </>
          )}
        </div>
      </section>

      {canWrite ? (
        <div className="game-workspace__banner" role="note">
          Đang làm việc trên catalog đã kết nối. Đổi tên hiển thị không đổi id/folderName. Thẻ lưu trong package của game.
        </div>
      ) : (
        <div className="game-workspace__banner" role="note">
          Kết nối thư mục Game để tạo/sửa kho thật. Phần mẫu tĩnh bên dưới (nếu hiện) chỉ minh họa UI và không được lưu.
        </div>
      )}

      <div className="game-workspace__body">
        {canWrite && openPackage ? (
          <>
            <div className="game-workspace__toolbar">
              <button
                type="button"
                className="game-workspace__back"
                onClick={() => {
                  closeGame();
                  setActiveGroupId(null);
                  setGameSidePanel(null);
                }}
              >
                ← Danh sách kho
              </button>
              <div>
                <h2 className="game-workspace__game-name game-workspace__game-name--inline">{openPackage.title}</h2>
                <p className="game-workspace__game-meta">{openPackage.blurb || 'Chưa có mô tả'}</p>
              </div>
              <div className="game-workspace__toolbar-actions">
                <button
                  type="button"
                  className={`game-workspace__icon-btn${gameSidePanel === 'account' ? ' is-active' : ''}`}
                  data-testid="game-open-account"
                  aria-pressed={gameSidePanel === 'account'}
                  onClick={() => setGameSidePanel((current) => (current === 'account' ? null : 'account'))}
                >
                  Hồ sơ căn cứ
                </button>
                <button
                  type="button"
                  className={`game-workspace__icon-btn${gameSidePanel === 'sources' ? ' is-active' : ''}`}
                  data-testid="game-open-sources"
                  aria-pressed={gameSidePanel === 'sources'}
                  onClick={() => setGameSidePanel((current) => (current === 'sources' ? null : 'sources'))}
                >
                  Nguồn game
                </button>
                <button
                  type="button"
                  className="game-workspace__icon-btn"
                  data-testid="game-edit-open"
                  onClick={() =>
                    setGameModal({
                      mode: 'edit',
                      gameId: openGameId,
                      title: openPackage.title,
                      blurb: openPackage.blurb || '',
                    })
                  }
                >
                  <Pencil size={14} /> Sửa game
                </button>
                <button
                  type="button"
                  className="game-workspace__icon-btn game-workspace__icon-btn--danger"
                  data-testid="game-delete-open"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Xóa game «${openPackage.title}»? Chỉ cho phép khi package không còn thẻ. Thao tác không thể hoàn tác dễ dàng.`
                      )
                    ) {
                      void removeGame(openGameId);
                    }
                  }}
                >
                  <Trash2 size={14} /> Xóa game
                </button>
              </div>
            </div>

            {gameSidePanel === 'account' ? (
              <AppGameAccountPanel
                profile={openPackage.accountProfile}
                busy={busy}
                onSaveBasics={(basics) => saveAccountBasics(openGameId, basics)}
                onSaveRequirement={(requirement) => saveAccountRequirement(openGameId, requirement)}
                onDeleteRequirement={(requirementId) => removeAccountRequirement(openGameId, requirementId)}
                onAppendUpgrade={(event) => appendAccountUpgrade(openGameId, event)}
                onUpdateUpgrade={(eventId, event) => editAccountUpgrade(openGameId, eventId, event)}
                onDeleteUpgrade={(eventId) => removeAccountUpgrade(openGameId, eventId)}
              />
            ) : null}

            {gameSidePanel === 'sources' ? (
              <AppGameLookupPanel
                heading="Nguồn và tra cứu (game)"
                testIdPrefix="game-pkg-lookup"
                sources={openPackage.referenceSources || []}
                busy={busy}
                suggestedQuery={openPackage.title || ''}
                onSaveSource={(source) => saveReferenceSource(openGameId, source)}
                onDeleteSource={(sourceId) => removeReferenceSource(openGameId, sourceId)}
              />
            ) : null}

            <div className="game-workspace__layout" data-testid="game-collection-layout">
              <nav className="game-workspace__groups" aria-label="Mục bộ sưu tập" data-testid="game-groups-nav">
                <p className="game-workspace__hint">Chọn mục để duyệt thẻ. Chi tiết và tính năng nâng cao mở khi bấm thẻ.</p>
                {groups.length === 0 ? (
                  <div className="game-workspace__empty" data-testid="game-empty-groups">
                    <h2>Chưa có mục</h2>
                    <p>Thêm một mục bên dưới rồi tạo thẻ trong mục đó.</p>
                  </div>
                ) : null}
                {groups.map((group, index) => {
                  const isActive = activeGroup?.id === group.id;
                  return (
                    <div key={group.id} className="game-workspace__group-row">
                      <button
                        type="button"
                        className={`game-workspace__group-btn${isActive ? ' is-active' : ''}`}
                        onClick={() => setActiveGroupId(group.id)}
                        data-testid={`game-group-${group.id}`}
                        aria-current={isActive ? 'page' : undefined}
                      >
                        <span>{group.label}</span>
                        <span className="game-workspace__group-count">
                          {Array.isArray(group.cards) ? group.cards.length : 0}
                        </span>
                      </button>
                      <div className="game-workspace__group-controls">
                        <button
                          type="button"
                          className="game-workspace__mini-btn"
                          disabled={busy || index === 0}
                          aria-label="Đưa nhóm lên"
                          onClick={() => void moveGroup(group.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="game-workspace__mini-btn"
                          disabled={busy || index === groups.length - 1}
                          aria-label="Đưa nhóm xuống"
                          onClick={() => void moveGroup(group.id, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="game-workspace__mini-btn"
                          aria-label="Đổi tên nhóm"
                          onClick={() => {
                            setRenamingGroupId(group.id);
                            setRenameDraft(group.label);
                          }}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="game-workspace__mini-btn"
                          aria-label="Xóa nhóm"
                          data-testid={`game-delete-group-${group.id}`}
                          onClick={() => {
                            const cardCount = Array.isArray(group.cards) ? group.cards.length : 0;
                            if (cardCount > 0) {
                              window.alert(
                                `Nhóm «${group.label}» còn ${cardCount} thẻ. Từ chối xóa an toàn (chưa hỗ trợ xóa đệ quy dữ liệu).`
                              );
                              return;
                            }
                            if (window.confirm(`Xóa nhóm trống «${group.label}»?`)) {
                              void removeGroup(openGameId, group.id);
                            }
                          }}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}

                <div className="game-workspace__add-group">
                  <input
                    className="game-workspace__search"
                    placeholder="Tên nhóm mới…"
                    value={groupLabelDraft}
                    onChange={(event) => setGroupLabelDraft(event.target.value)}
                    data-testid="game-new-group-input"
                  />
                  <button
                    type="button"
                    className="game-workspace__connect"
                    disabled={busy || !groupLabelDraft.trim()}
                    data-testid="game-add-group-button"
                    onClick={async () => {
                      const result = await addGroup(openGameId, { label: groupLabelDraft.trim() });
                      if (result.ok) {
                        setGroupLabelDraft('');
                        if (result.group?.id) setActiveGroupId(result.group.id);
                      }
                    }}
                  >
                    <Plus size={14} /> Thêm nhóm
                  </button>
                </div>

                {renamingGroupId ? (
                  <div className="game-workspace__rename-group" data-testid="game-rename-group">
                    <input
                      className="game-workspace__search"
                      value={renameDraft}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      data-testid="game-rename-group-input"
                    />
                    <button
                      type="button"
                      className="game-workspace__connect"
                      disabled={busy || !renameDraft.trim()}
                      data-testid="game-rename-group-submit"
                      onClick={async () => {
                        const result = await editGroupLabel(openGameId, renamingGroupId, {
                          label: renameDraft.trim(),
                        });
                        if (result.ok) {
                          setRenamingGroupId(null);
                          setRenameDraft('');
                        }
                      }}
                    >
                      Lưu tên
                    </button>
                    <button
                      type="button"
                      className="game-workspace__connect game-workspace__connect--secondary"
                      onClick={() => {
                        setRenamingGroupId(null);
                        setRenameDraft('');
                      }}
                    >
                      Hủy
                    </button>
                  </div>
                ) : null}
              </nav>

              <AppGameCardPanel
                key={activeGroup?.id || 'no-group'}
                group={activeGroup}
                busy={busy}
                onCreate={(payload) => addCard(openGameId, activeGroup.id, payload)}
                onUpdate={(cardId, payload) => editCard(openGameId, activeGroup.id, cardId, payload)}
                onDelete={(cardId) => removeCard(openGameId, activeGroup.id, cardId)}
                onSaveFields={(fieldsTemplate) => saveFieldsTemplate(openGameId, activeGroup.id, fieldsTemplate)}
                onAttachImage={(cardId, file, role) => attachCardImage(openGameId, activeGroup.id, cardId, file, role)}
                onDetachImage={(cardId, options) => detachCardImage(openGameId, activeGroup.id, cardId, options)}
                onSaveBuild={(cardId, build) => saveBuild(openGameId, activeGroup.id, cardId, build)}
                onDeleteBuild={(cardId, buildId) => removeBuild(openGameId, activeGroup.id, cardId, buildId)}
                onSaveProgress={(cardId, patch) => saveProgress(openGameId, activeGroup.id, cardId, patch)}
                onAppendUpgrade={(cardId, event) => appendUpgrade(openGameId, activeGroup.id, cardId, event)}
                onUpdateUpgrade={(cardId, eventId, event) =>
                  editUpgrade(openGameId, activeGroup.id, cardId, eventId, event)
                }
                onDeleteUpgrade={(cardId, eventId) => removeUpgrade(openGameId, activeGroup.id, cardId, eventId)}
                onSaveReferenceSource={(cardId, source) =>
                  saveCardReferenceSource(openGameId, activeGroup.id, cardId, source)
                }
                onDeleteReferenceSource={(cardId, sourceId) =>
                  removeCardReferenceSource(openGameId, activeGroup.id, cardId, sourceId)
                }
                resolveImage={resolveImage}
                groups={groups}
                gameCards={groups.flatMap((item) => item.cards || [])}
                onOpenLinkedCard={(cardId) => {
                  const owner = groups.find((item) => (item.cards || []).some((card) => card.id === cardId));
                  if (owner) setActiveGroupId(owner.id);
                }}
              />
            </div>
          </>
        ) : canWrite ? (
          <>
            <div className="game-workspace__toolbar">
              <label className="sr-only" htmlFor="game-library-search">
                Tìm game
              </label>
              <div className="game-workspace__search-wrap">
                <Search size={14} aria-hidden="true" className="game-workspace__search-icon" />
                <input
                  id="game-library-search"
                  className="game-workspace__search game-workspace__search--with-icon"
                  placeholder="Tìm theo tên game…"
                  value={searchDraft}
                  onChange={(event) => setSearchDraft(event.target.value)}
                />
              </div>
              <button
                type="button"
                className="game-workspace__connect"
                data-testid="game-create-button"
                disabled={busy}
                onClick={() => setGameModal({ mode: 'create', title: '', blurb: '' })}
              >
                <Plus size={14} /> Tạo game
              </button>
            </div>

            <section aria-label="Kho game đã lưu">
              <h2 className="game-workspace__panel-title">Kho game đã lưu</h2>
              {filteredCatalogGames.length === 0 ? (
                <div className="game-workspace__empty" data-testid="game-empty-library">
                  <h2>Chưa có game</h2>
                  <p>Bấm «Tạo game» để thêm kho mới vào catalog đã kết nối. Không dùng dữ liệu mẫu tĩnh.</p>
                </div>
              ) : (
                <div className="game-workspace__game-grid">
                  {filteredCatalogGames.map((game) => (
                    <div key={game.id} className="game-workspace__game-card-wrap">
                      <button
                        type="button"
                        className="game-workspace__game-card"
                        onClick={() => {
                          void handleOpenCatalogGame(game.id);
                        }}
                        data-testid={`game-library-card-${game.id}`}
                      >
                        <GameArt variant="default" />
                        <h3 className="game-workspace__game-name">{game.title}</h3>
                        <p className="game-workspace__game-meta">{game.blurb || 'Chưa có mô tả'}</p>
                      </button>
                      <div className="game-workspace__game-card-actions">
                        <button
                          type="button"
                          className="game-workspace__mini-btn"
                          data-testid={`game-edit-${game.id}`}
                          onClick={() =>
                            setGameModal({
                              mode: 'edit',
                              gameId: game.id,
                              title: game.title,
                              blurb: game.blurb || '',
                            })
                          }
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          className="game-workspace__mini-btn"
                          data-testid={`game-delete-${game.id}`}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Xóa game «${game.title}»? Chỉ khi package trống thẻ và đã xác minh.`
                              )
                            ) {
                              void removeGame(game.id);
                            }
                          }}
                        >
                          Xóa
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : !selectedSample ? (
          <>
            <div className="game-workspace__empty" data-testid="game-empty-library">
              <h2>Chưa kết nối kho game</h2>
              <p>Hãy kết nối thư mục Game ở panel trên để tạo và quản lý game thật. CRUD chỉ hoạt động khi catalog đã đọc hợp lệ.</p>
            </div>

            <section aria-label="Kho game mẫu minh họa" className="game-workspace__sample-section">
              <h2 className="game-workspace__panel-title">Minh họa UI (mẫu tĩnh)</h2>
              <p className="game-workspace__hint">
                Không ghi vào thư mục người dùng. Chỉ xem bố cục khi chưa kết nối.
              </p>
              <div className="game-workspace__game-grid">
                {SAMPLE_GAMES.map((game) => (
                  <button
                    key={game.id}
                    type="button"
                    className="game-workspace__game-card"
                    onClick={() => handleSelectSample(game.id)}
                    data-testid={`game-sample-card-${game.id}`}
                  >
                    <GameArt variant={game.art} />
                    <h3 className="game-workspace__game-name">{game.name}</h3>
                    <p className="game-workspace__game-meta">{game.blurb}</p>
                  </button>
                ))}
              </div>
            </section>
          </>
        ) : (
          <>
            <div className="game-workspace__toolbar">
              <button
                type="button"
                className="game-workspace__back"
                onClick={() => {
                  setSelectedSampleId(null);
                  setActiveGroupId(null);
                }}
              >
                ← Danh sách mẫu
              </button>
              <div>
                <h2 className="game-workspace__game-name game-workspace__game-name--inline">
                  {selectedSample.name}
                </h2>
                <p className="game-workspace__game-meta">{selectedSample.blurb}</p>
              </div>
            </div>

            <div className="game-workspace__toolbar">
              <input
                className="game-workspace__search"
                placeholder="Tìm thẻ trong kho (chỉ giao diện)…"
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                aria-label="Tìm thẻ minh họa"
              />
              <select
                className="game-workspace__filter"
                value={filterDraft}
                onChange={(event) => setFilterDraft(event.target.value)}
                aria-label="Lọc thẻ minh họa"
              >
                <option value="all">Mọi cấp (mẫu)</option>
                <option value="high">Cấp cao (mẫu)</option>
                <option value="low">Cấp thấp (mẫu)</option>
              </select>
            </div>

            <div className="game-workspace__layout">
              <nav className="game-workspace__groups" aria-label="Nhóm nội dung">
                {(selectedSample.groups || []).map((group) => {
                  const isActive = activeGroup?.id === group.id;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      className={`game-workspace__group-btn${isActive ? ' is-active' : ''}`}
                      onClick={() => setActiveGroupId(group.id)}
                    >
                      <span>{group.label}</span>
                      <span className="game-workspace__group-count">{group.cards?.length || 0}</span>
                    </button>
                  );
                })}
              </nav>

              <section aria-label="Bộ sưu tập thẻ">
                <h2 className="game-workspace__panel-title">{activeGroup?.label || 'Nhóm'}</h2>
                {!activeGroup || !activeGroup.cards?.length ? (
                  <div className="game-workspace__empty" data-testid="game-empty-group">
                    <h2>Nhóm chưa có thẻ</h2>
                    <p>Đây là dữ liệu mẫu tĩnh; không lưu vào catalog.</p>
                  </div>
                ) : (
                  <div className="game-workspace__card-grid">
                    {activeGroup.cards.map((card) => (
                      <EntityCard key={card.id} card={card} groupLabel={activeGroup.label} />
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </div>

      {gameModal ? (
        <GameFormModal
          title={gameModal.mode === 'create' ? 'Tạo game mới' : 'Sửa thông tin game'}
          initial={gameModal}
          busy={busy}
          onClose={() => setGameModal(null)}
          onSubmit={async (fields) => {
            if (gameModal.mode === 'create') {
              const result = await createNewGame(fields);
              if (result.ok) setGameModal(null);
              return;
            }
            const result = await editGame(gameModal.gameId, fields);
            if (result.ok) setGameModal(null);
          }}
        />
      ) : null}
    </div>
  );
}
