// Bộ sưu tập + chi tiết thẻ Game.
// G17: màn collection ưu tiên duyệt thẻ; tính năng nâng cao chỉ trong chi tiết.
// Không đọc/ghi file. AppGameWorkspace truyền callback từ useGameLibrary.

import React, { useEffect, useState } from 'react';
import { AppGameLookupPanel } from './AppGameLookupPanel.jsx';
import { filterGameCards } from './lib/gameCardSearch.js';
import { segmentGameWikiNotes } from './lib/gameWikiLinks.js';

function emptyDraft(group) {
  return {
    mode: 'create',
    cardId: null,
    name: '',
    notes: '',
    tags: '',
    dynamicData: {},
    levels: [],
    fieldsTemplate: group?.fieldsTemplate || [],
  };
}

function draftFromCard(card, group) {
  return {
    mode: 'edit',
    cardId: card.id,
    name: card.name || '',
    notes: card.notes || '',
    tags: (card.tags || []).join(', '),
    dynamicData: { ...(card.dynamicData || {}) },
    levels: (card.levels || []).map((level) => ({
      id: level.id,
      label: level.label || '',
      statsText: Object.entries(level.stats || {})
        .map(([key, value]) => `${key}=${value}`)
        .join('\n'),
    })),
    fieldsTemplate: group?.fieldsTemplate || [],
  };
}

function parseStatsText(text) {
  const stats = {};
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes('=')) continue;
    const eq = trimmed.indexOf('=');
    const key = trimmed.slice(0, eq).trim();
    const raw = trimmed.slice(eq + 1).trim();
    if (!key) continue;
    if (raw === 'true' || raw === 'false') stats[key] = raw === 'true';
    else if (raw !== '' && Number.isFinite(Number(raw))) stats[key] = Number(raw);
    else stats[key] = raw;
  }
  return stats;
}

function GameImagePreview({ imageRef, resolveImage, alt }) {
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!imageRef || !String(imageRef).startsWith('game_image:') || typeof resolveImage !== 'function') {
      return undefined;
    }
    let cancelled = false;
    let objectUrl = '';
    void resolveImage(imageRef).then((result) => {
      if (cancelled) {
        if (result?.url) URL.revokeObjectURL(result.url);
        return;
      }
      if (result?.ok && result.url) {
        objectUrl = result.url;
        setUrl(result.url);
      }
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageRef, resolveImage]);

  if (!imageRef) return null;
  if (!url) return <span data-testid="game-image-ref">{imageRef}</span>;
  return <img src={url} alt={alt || ''} data-testid="game-image-preview" />;
}

function GameWikiNotes({ notes, cards, onOpen }) {
  const parts = segmentGameWikiNotes(notes || '', cards);
  if (!notes) return <p>Không có ghi chú</p>;
  return (
    <div data-testid="game-card-notes-view">
      {parts.map((part, index) => {
        if (part.type !== 'link') return <span key={index}>{part.text}</span>;
        return (
          <button
            key={index}
            type="button"
            className="game-workspace__mini-btn"
            data-testid={`game-wiki-link-${part.cardId}`}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onOpen(part.cardId);
            }}
          >
            {part.label}
          </button>
        );
      })}
    </div>
  );
}

function leftoverDynamic(dynamicData, fieldsTemplate) {
  const known = new Set((fieldsTemplate || []).map((field) => field.id));
  return Object.entries(dynamicData || {}).filter(([key]) => !known.has(key));
}

function formatScalarMap(map) {
  return Object.entries(map || {})
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

function toDatetimeLocalValue(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromDatetimeLocalValue(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return date.toISOString();
}

function displayTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '—';
  return date.toLocaleString('vi');
}

function emptyBuildDraft() {
  return { id: '', name: '', description: '', entriesText: '' };
}

function emptyUpgradeDraft() {
  return {
    id: '',
    at: toDatetimeLocalValue(new Date().toISOString()),
    fromLabel: '',
    toLabel: '',
    statsText: '',
    note: '',
  };
}

function ProgressForm({ card, busy, onSave }) {
  const [current, setCurrent] = useState(card.progress?.current || '');
  const [target, setTarget] = useState(card.progress?.target || '');
  const [progressNote, setProgressNote] = useState(card.progress?.note || '');
  const progressEmpty =
    !String(card.progress?.current || '').trim() &&
    !String(card.progress?.target || '').trim() &&
    !String(card.progress?.note || '').trim();

  return (
    <section className="game-workspace__record" data-testid="game-card-progress">
      <h4>Tiến trình</h4>
      {progressEmpty ? (
        <p className="game-workspace__hint" data-testid="game-progress-empty">
          Chưa ghi tiến trình. Điền trạng thái hiện tại hoặc mục tiêu; ô còn lại có thể để trống.
        </p>
      ) : null}
      <label className="game-workspace__field">
        <span>Hiện tại</span>
        <input
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          data-testid="game-progress-current"
          placeholder="Ví dụ: nhà chính 12, hoặc đang tối ưu farm"
        />
      </label>
      <label className="game-workspace__field">
        <span>Mục tiêu</span>
        <input
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          data-testid="game-progress-target"
          placeholder="Không bắt buộc"
        />
      </label>
      <label className="game-workspace__field">
        <span>Ghi chú tiến trình</span>
        <textarea
          rows={2}
          value={progressNote}
          onChange={(event) => setProgressNote(event.target.value)}
          data-testid="game-progress-note"
        />
      </label>
      <button
        type="button"
        className="game-workspace__connect"
        data-testid="game-progress-save"
        disabled={busy || typeof onSave !== 'function'}
        onClick={() => void onSave?.(card.id, { current, target, note: progressNote })}
      >
        Lưu tiến trình
      </button>
    </section>
  );
}

function GameCardRecords({
  card,
  busy,
  onSaveProgress,
  onSaveBuild,
  onDeleteBuild,
  onAppendUpgrade,
  onUpdateUpgrade,
  onDeleteUpgrade,
}) {
  const progressKey = `${card.id}|${card.progress?.current || ''}|${card.progress?.target || ''}|${card.progress?.note || ''}`;
  const [buildDraft, setBuildDraft] = useState(null);
  const [upgradeDraft, setUpgradeDraft] = useState(null);

  const builds = Array.isArray(card.builds) ? card.builds : [];
  const history = Array.isArray(card.upgradeHistory) ? card.upgradeHistory : [];
  const recordsBusy = busy || typeof onSaveProgress !== 'function';

  return (
    <div data-testid="game-card-records">
      <ProgressForm key={progressKey} card={card} busy={busy} onSave={onSaveProgress} />

      <section className="game-workspace__record" data-testid="game-card-builds">
        <h4>Build / cấu hình</h4>
        {builds.length === 0 ? (
          <p className="game-workspace__hint" data-testid="game-build-empty">
            Chưa có cấu hình. Thêm một build có tên; mỗi dòng nội dung là khóa=giá trị tùy game.
          </p>
        ) : (
          <ul data-testid="game-build-list">
            {builds.map((build) => (
              <li key={build.id} data-testid={`game-build-${build.id}`}>
                <strong>{build.name}</strong>
                {build.description ? <p>{build.description}</p> : null}
                <ul>
                  {Object.entries(build.entries || {}).map(([key, value]) => (
                    <li key={key}>
                      {key}: {String(value)}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`game-build-edit-${build.id}`}
                  onClick={() =>
                    setBuildDraft({
                      id: build.id,
                      name: build.name || '',
                      description: build.description || '',
                      entriesText: formatScalarMap(build.entries),
                    })
                  }
                >
                  Sửa cấu hình
                </button>
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`game-build-delete-${build.id}`}
                  disabled={recordsBusy}
                  onClick={() => {
                    if (window.confirm(`Xóa cấu hình «${build.name}»?`)) void onDeleteBuild?.(card.id, build.id);
                  }}
                >
                  Xóa cấu hình
                </button>
              </li>
            ))}
          </ul>
        )}
        {buildDraft ? (
          <div data-testid="game-build-form">
            <label className="game-workspace__field">
              <span>Tên cấu hình</span>
              <input
                value={buildDraft.name}
                onChange={(event) => setBuildDraft({ ...buildDraft, name: event.target.value })}
                data-testid="game-build-name"
              />
            </label>
            <label className="game-workspace__field">
              <span>Mô tả</span>
              <textarea
                rows={2}
                value={buildDraft.description}
                onChange={(event) => setBuildDraft({ ...buildDraft, description: event.target.value })}
                data-testid="game-build-description"
              />
            </label>
            <label className="game-workspace__field">
              <span>Nội dung (khóa=giá trị)</span>
              <textarea
                rows={3}
                value={buildDraft.entriesText}
                onChange={(event) => setBuildDraft({ ...buildDraft, entriesText: event.target.value })}
                data-testid="game-build-entries"
                placeholder={'troop=Rồng\nspell=Sét'}
              />
            </label>
            <button
              type="button"
              className="game-workspace__connect"
              data-testid="game-build-save"
              disabled={recordsBusy || !buildDraft.name.trim()}
              onClick={async () => {
                const result = await onSaveBuild?.(card.id, {
                  id: buildDraft.id || undefined,
                  name: buildDraft.name,
                  description: buildDraft.description,
                  entries: parseStatsText(buildDraft.entriesText),
                });
                if (result?.ok) setBuildDraft(null);
              }}
            >
              Lưu cấu hình
            </button>
            <button type="button" className="game-workspace__mini-btn" onClick={() => setBuildDraft(null)}>
              Hủy
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="game-workspace__mini-btn"
            data-testid="game-build-create"
            onClick={() => setBuildDraft(emptyBuildDraft())}
          >
            Thêm cấu hình
          </button>
        )}
      </section>

      <section className="game-workspace__record" data-testid="game-card-upgrades">
        <h4>Lịch sử nâng cấp</h4>
        <p className="game-workspace__hint">
          Mốc do bạn ghi lại. Bảng level phía trên là số liệu tham chiếu, không tự thành lịch sử.
        </p>
        {history.length === 0 ? (
          <p className="game-workspace__hint" data-testid="game-upgrade-empty">
            Chưa có mốc nâng cấp. Thêm một dòng khi bạn thực sự nâng thẻ này.
          </p>
        ) : (
          <ul data-testid="game-upgrade-list">
            {history.map((event) => (
              <li key={event.id} data-testid={`game-upgrade-${event.id}`}>
                <div>
                  {displayTime(event.at)}
                  {event.fromLabel || event.toLabel ? ` · ${event.fromLabel || '—'} → ${event.toLabel || '—'}` : ''}
                </div>
                {event.note ? <p>{event.note}</p> : null}
                {Object.keys(event.statChanges || {}).length > 0 ? (
                  <div>{formatScalarMap(event.statChanges)}</div>
                ) : null}
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`game-upgrade-edit-${event.id}`}
                  onClick={() =>
                    setUpgradeDraft({
                      id: event.id,
                      at: toDatetimeLocalValue(event.at) || String(event.at || ''),
                      fromLabel: event.fromLabel || '',
                      toLabel: event.toLabel || '',
                      statsText: formatScalarMap(event.statChanges),
                      note: event.note || '',
                    })
                  }
                >
                  Sửa mốc
                </button>
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`game-upgrade-delete-${event.id}`}
                  disabled={recordsBusy}
                  onClick={() => {
                    if (window.confirm('Xóa mốc nâng cấp này?')) void onDeleteUpgrade?.(card.id, event.id);
                  }}
                >
                  Xóa mốc
                </button>
              </li>
            ))}
          </ul>
        )}
        {upgradeDraft ? (
          <div data-testid="game-upgrade-form">
            <label className="game-workspace__field">
              <span>Thời điểm</span>
              <input
                type="datetime-local"
                value={upgradeDraft.at}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, at: event.target.value })}
                data-testid="game-upgrade-at"
              />
            </label>
            <label className="game-workspace__field">
              <span>Mức trước</span>
              <input
                value={upgradeDraft.fromLabel}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, fromLabel: event.target.value })}
                data-testid="game-upgrade-from"
              />
            </label>
            <label className="game-workspace__field">
              <span>Mức sau</span>
              <input
                value={upgradeDraft.toLabel}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, toLabel: event.target.value })}
                data-testid="game-upgrade-to"
              />
            </label>
            <label className="game-workspace__field">
              <span>Thay đổi chỉ số (khóa=giá trị)</span>
              <textarea
                rows={2}
                value={upgradeDraft.statsText}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, statsText: event.target.value })}
                data-testid="game-upgrade-stats"
              />
            </label>
            <label className="game-workspace__field">
              <span>Ghi chú mốc</span>
              <textarea
                rows={2}
                value={upgradeDraft.note}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, note: event.target.value })}
                data-testid="game-upgrade-note"
              />
            </label>
            <button
              type="button"
              className="game-workspace__connect"
              data-testid="game-upgrade-save"
              disabled={recordsBusy || !String(upgradeDraft.at || '').trim()}
              onClick={async () => {
                const payload = {
                  at: fromDatetimeLocalValue(upgradeDraft.at),
                  fromLabel: upgradeDraft.fromLabel,
                  toLabel: upgradeDraft.toLabel,
                  statChanges: parseStatsText(upgradeDraft.statsText),
                  note: upgradeDraft.note,
                };
                const result = upgradeDraft.id
                  ? await onUpdateUpgrade?.(card.id, upgradeDraft.id, payload)
                  : await onAppendUpgrade?.(card.id, payload);
                if (result?.ok) setUpgradeDraft(null);
              }}
            >
              Lưu mốc
            </button>
            <button type="button" className="game-workspace__mini-btn" onClick={() => setUpgradeDraft(null)}>
              Hủy
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="game-workspace__mini-btn"
            data-testid="game-upgrade-create"
            onClick={() => setUpgradeDraft(emptyUpgradeDraft())}
          >
            Thêm mốc nâng cấp
          </button>
        )}
      </section>
    </div>
  );
}

export function AppGameCardPanel({
  group,
  busy,
  onCreate,
  onUpdate,
  onDelete,
  onSaveFields,
  onAttachImage,
  onDetachImage,
  onSaveBuild,
  onDeleteBuild,
  onSaveProgress,
  onAppendUpgrade,
  onUpdateUpgrade,
  onDeleteUpgrade,
  onSaveReferenceSource,
  onDeleteReferenceSource,
  resolveImage,
  gameCards,
  groups,
  onOpenLinkedCard,
}) {
  const [draft, setDraft] = useState(null);
  const [viewCardId, setViewCardId] = useState(null);
  const [fieldId, setFieldId] = useState('');
  const [fieldLabel, setFieldLabel] = useState('');
  const [fieldType, setFieldType] = useState('string');
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState(group?.id || '');
  const [tagFilter, setTagFilter] = useState('');
  const [imageFilter, setImageFilter] = useState('any');
  const [sortBy, setSortBy] = useState('name');

  if (!group) {
    return (
      <div className="game-workspace__empty" data-testid="game-card-panel">
        <h2>Chưa chọn mục</h2>
        <p>Tạo hoặc chọn một mục ở cột trái trước khi thêm thẻ.</p>
      </div>
    );
  }

  const cards = Array.isArray(group.cards) ? group.cards : [];
  const wikiCards = Array.isArray(gameCards) ? gameCards : cards;
  // Card lồng trong group.cards nhưng thiếu groupId (test/legacy) vẫn thuộc mục đang mở.
  const nestedIds = new Set(cards.map((card) => card.id));
  const searchableCards = wikiCards.map((card) => {
    if (!card || card.groupId) return card;
    if (nestedIds.has(card.id)) return { ...card, groupId: group.id };
    return card;
  });
  const effectiveGroupId = groupFilter === '' ? '' : groupFilter || group.id;
  const visibleCards = filterGameCards(searchableCards, {
    query,
    groupId: effectiveGroupId,
    tag: tagFilter,
    image: imageFilter,
  }).slice().sort((a, b) => {
    if (sortBy === 'updated') {
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    }
    return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
  });
  const tagOptions = [...new Set(searchableCards.flatMap((card) => (Array.isArray(card.tags) ? card.tags : [])))]
    .map((tag) => String(tag || '').trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'vi'));
  const groupOptions = Array.isArray(groups) && groups.length ? groups : [group];
  const groupLabelById = new Map(groupOptions.map((item) => [item.id, item.label]));
  const viewing =
    cards.find((card) => card.id === viewCardId) ||
    searchableCards.find((card) => card.id === viewCardId) ||
    wikiCards.find((card) => card.id === viewCardId) ||
    null;
  const leaveDraftIfNeeded = () => {
    if (!draft) return true;
    return window.confirm('Đang sửa thẻ chưa lưu. Rời form và hủy thay đổi?');
  };
  const openLinkedCard = (cardId) => {
    if (!leaveDraftIfNeeded()) return;
    setDraft(null);
    setViewCardId(cardId);
    onOpenLinkedCard?.(cardId);
  };
  const backToCollection = () => {
    if (!leaveDraftIfNeeded()) return;
    setDraft(null);
    setViewCardId(null);
  };
  const template = group.fieldsTemplate || [];

  const submit = async () => {
    if (!draft) return;
    const payload = {
      name: draft.name,
      notes: draft.notes,
      tags: draft.tags,
      dynamicData: draft.dynamicData,
      levels: draft.levels.map((level) => ({
        id: level.id,
        label: level.label,
        stats: parseStatsText(level.statsText),
      })),
    };
    const result =
      draft.mode === 'create'
        ? await onCreate(payload)
        : await onUpdate(draft.cardId, payload);
    if (result?.ok) {
      setDraft(null);
      setViewCardId(result.card?.id || draft.cardId);
    }
  };

  if (draft) {
    return (
      <section aria-label="Form thẻ" data-testid="game-card-panel" className="game-workspace__card-detail-shell">
        <button type="button" className="game-workspace__back" data-testid="game-card-form-back" onClick={backToCollection}>
          ← Về bộ sưu tập
        </button>
        <h2 className="game-workspace__panel-title">{draft.mode === 'create' ? 'Tạo thẻ' : 'Sửa thẻ'}</h2>
        <form
          className="game-workspace__modal game-workspace__modal--inline"
          data-testid="game-card-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="game-workspace__field">
            <span>Tên thẻ</span>
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              data-testid="game-card-name"
            />
          </label>
          <label className="game-workspace__field">
            <span>Ghi chú</span>
            <textarea
              rows={3}
              value={draft.notes}
              onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
              data-testid="game-card-notes"
            />
          </label>
          <label className="game-workspace__field">
            <span>Tags (phẩy)</span>
            <input
              value={draft.tags}
              onChange={(event) => setDraft({ ...draft, tags: event.target.value })}
              data-testid="game-card-tags"
            />
          </label>
          {template.map((field) => (
            <label key={field.id} className="game-workspace__field">
              <span>{field.label}</span>
              {field.valueType === 'boolean' ? (
                <select
                  value={String(draft.dynamicData[field.id] ?? '')}
                  data-testid={`game-card-field-${field.id}`}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      dynamicData: {
                        ...draft.dynamicData,
                        [field.id]: event.target.value === '' ? null : event.target.value === 'true',
                      },
                    })
                  }
                >
                  <option value="">(trống)</option>
                  <option value="true">đúng</option>
                  <option value="false">sai</option>
                </select>
              ) : (
                <input
                  value={draft.dynamicData[field.id] ?? ''}
                  data-testid={`game-card-field-${field.id}`}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      dynamicData: { ...draft.dynamicData, [field.id]: event.target.value },
                    })
                  }
                />
              )}
            </label>
          ))}
          {leftoverDynamic(draft.dynamicData, template).length > 0 ? (
            <p data-testid="game-card-extra-dynamic">
              Giữ dữ liệu ngoài template:{' '}
              {leftoverDynamic(draft.dynamicData, template)
                .map(([key, value]) => `${key}=${String(value)}`)
                .join(', ')}
            </p>
          ) : null}
          <div>
            {draft.levels.map((level, index) => (
              <div key={level.id || index} data-testid={`game-level-${level.id || index}`}>
                <input
                  value={level.label}
                  aria-label="Nhãn level"
                  onChange={(event) => {
                    const levels = draft.levels.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, label: event.target.value } : item
                    );
                    setDraft({ ...draft, levels });
                  }}
                />
                <textarea
                  rows={2}
                  aria-label="Stats level"
                  value={level.statsText}
                  onChange={(event) => {
                    const levels = draft.levels.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, statsText: event.target.value } : item
                    );
                    setDraft({ ...draft, levels });
                  }}
                />
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  disabled={index === 0}
                  onClick={() => {
                    const levels = [...draft.levels];
                    [levels[index - 1], levels[index]] = [levels[index], levels[index - 1]];
                    setDraft({ ...draft, levels });
                  }}
                >
                  Lên
                </button>
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  disabled={index === draft.levels.length - 1}
                  onClick={() => {
                    const levels = [...draft.levels];
                    [levels[index + 1], levels[index]] = [levels[index], levels[index + 1]];
                    setDraft({ ...draft, levels });
                  }}
                >
                  Xuống
                </button>
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  onClick={() =>
                    setDraft({ ...draft, levels: draft.levels.filter((_, itemIndex) => itemIndex !== index) })
                  }
                >
                  Xóa level
                </button>
              </div>
            ))}
            <button
              type="button"
              className="game-workspace__mini-btn"
              data-testid="game-level-add"
              onClick={() =>
                setDraft({
                  ...draft,
                  levels: [...draft.levels, { id: '', label: `Cấp ${draft.levels.length + 1}`, statsText: '' }],
                })
              }
            >
              Thêm level
            </button>
          </div>
          <div className="game-workspace__modal-actions">
            <button
              type="button"
              className="game-workspace__connect game-workspace__connect--secondary"
              onClick={backToCollection}
            >
              Hủy
            </button>
            <button type="submit" className="game-workspace__connect" data-testid="game-card-save" disabled={busy || !draft.name.trim()}>
              Lưu thẻ
            </button>
          </div>
        </form>
      </section>
    );
  }

  if (viewing) {
    return (
      <section aria-label="Chi tiết thẻ" data-testid="game-card-panel" className="game-workspace__card-detail-shell">
        <button
          type="button"
          className="game-workspace__back"
          data-testid="game-card-detail-close"
          onClick={backToCollection}
        >
          ← Về bộ sưu tập
        </button>
        <article data-testid="game-card-detail">
          <div className="game-workspace__detail-header">
            <div>
              <p className="game-workspace__hint">{groupLabelById.get(viewing.groupId) || group.label}</p>
              <h2 className="game-workspace__panel-title">{viewing.name}</h2>
            </div>
            <div className="game-workspace__toolbar-actions">
              <button
                type="button"
                className="game-workspace__mini-btn"
                data-testid="game-card-edit"
                onClick={() => setDraft(draftFromCard(viewing, group))}
              >
                Sửa thẻ
              </button>
              <button
                type="button"
                className="game-workspace__mini-btn"
                data-testid="game-card-delete"
                onClick={() => {
                  if (window.confirm(`Xóa thẻ «${viewing.name}»?`)) {
                    void onDelete(viewing.id);
                    setViewCardId(null);
                  }
                }}
              >
                Xóa thẻ
              </button>
            </div>
          </div>

          <details className="game-workspace__section" open data-testid="game-detail-overview">
            <summary>Tổng quan</summary>
            <div data-testid="game-card-images">
              <GameImagePreview
                key={viewing.avatar || 'no-avatar'}
                imageRef={viewing.avatar}
                resolveImage={resolveImage}
                alt={viewing.name}
              />
              <label>
                Ảnh đại diện
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  data-testid="game-avatar-file"
                  disabled={busy || typeof onAttachImage !== 'function'}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void onAttachImage?.(viewing.id, file, 'avatar');
                  }}
                />
              </label>
              {viewing.avatar ? (
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid="game-avatar-remove"
                  onClick={() => void onDetachImage?.(viewing.id, { role: 'avatar' })}
                >
                  Gỡ ảnh đại diện
                </button>
              ) : null}
              <ul>
                {(viewing.images || []).map((imageRef) => (
                  <li key={imageRef}>
                    <GameImagePreview imageRef={imageRef} resolveImage={resolveImage} alt="" />
                    <button
                      type="button"
                      className="game-workspace__mini-btn"
                      onClick={() => void onDetachImage?.(viewing.id, { role: 'extra', ref: imageRef })}
                    >
                      Gỡ ảnh
                    </button>
                  </li>
                ))}
              </ul>
              <label>
                Ảnh bổ sung
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  data-testid="game-extra-file"
                  disabled={busy || typeof onAttachImage !== 'function'}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void onAttachImage?.(viewing.id, file, 'extra');
                  }}
                />
              </label>
            </div>
            <GameWikiNotes notes={viewing.notes} cards={wikiCards} onOpen={openLinkedCard} />
            <p>Tags: {(viewing.tags || []).join(', ') || '—'}</p>
            {(viewing.aliases || []).length ? <p>Alias: {(viewing.aliases || []).join(', ')}</p> : null}
            <ul>
              {Object.entries(viewing.dynamicData || {}).map(([key, value]) => (
                <li key={key}>
                  {key}: {String(value)}
                </li>
              ))}
            </ul>
          </details>

          <details className="game-workspace__section" data-testid="game-detail-levels">
            <summary>Chỉ số và cấp</summary>
            {(viewing.levels || []).length === 0 ? (
              <p className="game-workspace__hint">Chưa có level. Dùng Sửa thẻ để thêm bảng tham chiếu theo cấp.</p>
            ) : (
              <ul>
                {(viewing.levels || []).map((level) => (
                  <li key={level.id}>
                    {level.label}: {JSON.stringify(level.stats || {})}
                  </li>
                ))}
              </ul>
            )}
          </details>

          <details className="game-workspace__section" open data-testid="game-detail-records">
            <summary>Build, tiến trình và lịch sử nâng cấp</summary>
            <GameCardRecords
              card={viewing}
              busy={busy}
              onSaveProgress={onSaveProgress}
              onSaveBuild={onSaveBuild}
              onDeleteBuild={onDeleteBuild}
              onAppendUpgrade={onAppendUpgrade}
              onUpdateUpgrade={onUpdateUpgrade}
              onDeleteUpgrade={onDeleteUpgrade}
            />
          </details>

          <details className="game-workspace__section" data-testid="game-detail-lookup">
            <summary>Nguồn tham khảo và tra cứu ngoài</summary>
            <AppGameLookupPanel
              heading="Nguồn và tra cứu (thẻ)"
              testIdPrefix="game-card-lookup"
              sources={viewing.referenceSources || []}
              busy={busy}
              suggestedQuery={viewing.name || ''}
              onSaveSource={(source) => onSaveReferenceSource?.(viewing.id, source)}
              onDeleteSource={(sourceId) => onDeleteReferenceSource?.(viewing.id, sourceId)}
            />
          </details>
        </article>
      </section>
    );
  }

  return (
    <section aria-label="Bộ sưu tập thẻ" data-testid="game-card-panel">
      <div className="game-workspace__collection-toolbar">
        <div>
          <h2 className="game-workspace__panel-title">{group.label || 'Mục'}</h2>
          <p className="game-workspace__hint">{cards.length} thẻ trong mục này</p>
        </div>
        <button
          type="button"
          className="game-workspace__connect"
          data-testid="game-card-create"
          disabled={busy}
          onClick={() => {
            setViewCardId(null);
            setDraft(emptyDraft(group));
          }}
        >
          Tạo thẻ
        </button>
      </div>

      <details className="game-workspace__section" data-testid="game-fields-template">
        <summary>Trường của mục (tuỳ chọn)</summary>
        <div className="game-workspace__add-group">
          {template.map((field) => (
            <span key={field.id}>
              {field.label} ({field.valueType})
              <button
                type="button"
                className="game-workspace__mini-btn"
                disabled={busy}
                onClick={() => {
                  void onSaveFields(template.filter((item) => item.id !== field.id));
                }}
              >
                Bỏ {field.label}
              </button>
            </span>
          ))}
          <input
            className="game-workspace__search"
            placeholder="id trường"
            value={fieldId}
            onChange={(event) => setFieldId(event.target.value)}
            data-testid="game-field-id"
          />
          <input
            className="game-workspace__search"
            placeholder="nhãn"
            value={fieldLabel}
            onChange={(event) => setFieldLabel(event.target.value)}
            data-testid="game-field-label"
          />
          <select value={fieldType} onChange={(event) => setFieldType(event.target.value)} data-testid="game-field-type">
            <option value="string">string</option>
            <option value="number">number</option>
            <option value="boolean">boolean</option>
          </select>
          <button
            type="button"
            className="game-workspace__connect"
            disabled={busy || !fieldId.trim()}
            data-testid="game-field-add"
            onClick={async () => {
              const result = await onSaveFields([
                ...template,
                { id: fieldId.trim(), label: fieldLabel.trim() || fieldId.trim(), valueType: fieldType },
              ]);
              if (result?.ok) {
                setFieldId('');
                setFieldLabel('');
              }
            }}
          >
            Thêm trường
          </button>
        </div>
      </details>

      {cards.length === 0 && !query && !tagFilter && imageFilter === 'any' ? (
        <div className="game-workspace__empty" data-testid="game-empty-group">
          <h2>Mục chưa có thẻ</h2>
          <p>Bấm «Tạo thẻ» để thêm thẻ vào mục «{group.label}». Chi tiết và tính năng nâng cao mở sau khi tạo.</p>
        </div>
      ) : (
        <>
          <div className="game-workspace__add-group" data-testid="game-card-filters">
            <input
              className="game-workspace__search"
              placeholder="Tìm trong game này…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              data-testid="game-card-search"
            />
            <select
              value={groupFilter}
              onChange={(event) => setGroupFilter(event.target.value)}
              data-testid="game-filter-group"
              aria-label="Lọc mục"
            >
              <option value="">Mọi mục</option>
              {groupOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <select
              value={tagFilter}
              onChange={(event) => setTagFilter(event.target.value)}
              data-testid="game-filter-tag"
              aria-label="Lọc tag"
            >
              <option value="">Mọi tag</option>
              {tagOptions.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
            <select
              value={imageFilter}
              onChange={(event) => setImageFilter(event.target.value)}
              data-testid="game-filter-image"
              aria-label="Lọc ảnh"
            >
              <option value="any">Mọi ảnh</option>
              <option value="with">Có ảnh</option>
              <option value="without">Không ảnh</option>
            </select>
            <select
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value)}
              data-testid="game-card-sort"
              aria-label="Sắp xếp thẻ"
            >
              <option value="name">Theo tên</option>
              <option value="updated">Mới cập nhật</option>
            </select>
            <button
              type="button"
              className="game-workspace__mini-btn"
              data-testid="game-search-clear"
              onClick={() => {
                setQuery('');
                setGroupFilter(group.id);
                setTagFilter('');
                setImageFilter('any');
                setSortBy('name');
              }}
            >
              Xóa lọc
            </button>
          </div>
          {visibleCards.length === 0 ? (
            <div className="game-workspace__empty" data-testid="game-search-empty">
              <h2>Không có thẻ khớp</h2>
              <p>Thử từ khóa khác hoặc xóa bộ lọc. Dữ liệu game không bị đổi.</p>
            </div>
          ) : (
            <ul className="game-workspace__collection-grid" data-testid="game-card-list">
              {visibleCards.map((card) => {
                const summaryTags = (card.tags || []).slice(0, 3);
                const progressCurrent = card.progress?.current;
                const levelCount = Array.isArray(card.levels) ? card.levels.length : 0;
                return (
                  <li key={card.id}>
                    <button
                      type="button"
                      className="game-workspace__collection-card"
                      data-testid={`game-card-open-${card.id}`}
                      onClick={() => openLinkedCard(card.id)}
                    >
                      <div className="game-workspace__collection-art" aria-hidden={!card.avatar}>
                        {card.avatar ? (
                          <GameImagePreview key={card.avatar} imageRef={card.avatar} resolveImage={resolveImage} alt="" />
                        ) : (
                          <span>Chưa có ảnh</span>
                        )}
                      </div>
                      <div className="game-workspace__collection-body">
                        <span className="game-workspace__chip">
                          {groupLabelById.get(card.groupId) || group.label || 'Mục'}
                        </span>
                        <strong>{card.name}</strong>
                        {summaryTags.length ? (
                          <p className="game-workspace__hint">{summaryTags.join(' · ')}</p>
                        ) : null}
                        <p className="game-workspace__hint">
                          {progressCurrent ? `Tiến trình: ${progressCurrent}` : null}
                          {progressCurrent && levelCount ? ' · ' : null}
                          {levelCount ? `${levelCount} cấp` : null}
                          {!progressCurrent && !levelCount ? 'Chưa có tiến trình/cấp' : null}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
