// ==========================================
// AppEntityMembersPanel.jsx
// Purpose: manage child profiles (thẻ con) as a folder-like tree inside one entity.
// Imported by AppCollectionSection; persistence via App.jsx callbacks.
// Notes: parentId + sortOrder; unlock to drag branch / reorder; labels editable.
// ==========================================

import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  Link2,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Save,
  Search,
  Settings2,
  Trash2,
  Unlink,
  Users,
  X,
} from 'lucide-react';
import { safeString } from './MasterUtils.jsx';
import {
  DEFAULT_MEMBER_FIELD_LABELS,
  MEMBER_FIELD_KEYS,
  normalizeMemberFieldLabels,
  readEntityMembers,
  resolveMemberFieldLabels,
  resolveMemberPanelTitle,
} from './lib/entityMembers.js';
import {
  DEFAULT_MEMBER_KIND,
  MEMBER_KIND_FILTER_ALL,
  MEMBER_KINDS,
  countMembersByKind,
  filterMembersByKind,
  readMemberKind,
  resolveMemberKindDef,
} from './lib/entityMemberKind.js';
import { MemberKindIcon } from './lib/entityMemberKindIcons.jsx';
import {
  buildMemberForest,
  flattenMemberForest,
  getDirectMemberChildren,
  readMemberParentId,
} from './lib/entityMemberTree.js';
import {
  MEMBER_WIKI_CHIP_CLASS,
  MEMBER_WIKI_ICON_CLASS,
  MEMBER_WIKI_TEXT_CLASS,
  MEMBER_ROLE_CHIP_BASE_CLASS,
  formatMemberRoleLine,
  resolveMemberRankStyle,
} from './lib/entityMemberRankStyle.js';
import { normalizeSearchText } from './lib/normalizeSearchText.js';

const EMPTY_MEMBER_DRAFT = {
  id: null,
  kind: DEFAULT_MEMBER_KIND,
  name: '',
  alias: '',
  role: '',
  status: '',
  info: '',
  parentId: null,
  sortOrder: undefined,
  wikiLinkOptOuts: [],
};

const PANEL_STORAGE_PREFIX = 'tt_entity_members_panel_open';
const DND_TYPE = 'application/x-tt-entity-member-id';

const GUIDE_W = 18;
const MAX_GUIDE_COLS = 10;

// Bảng màu theo cấp — đồng bộ với AppMapEntityTreePanel để hai cây nhìn cùng hệ.
const DEPTH_ACCENTS = [
  { line: 'bg-cyan-400/45', bar: 'bg-cyan-400/70', chip: 'border-cyan-800/50 bg-cyan-950/40 text-cyan-200/90' },
  { line: 'bg-violet-400/45', bar: 'bg-violet-400/70', chip: 'border-violet-800/50 bg-violet-950/40 text-violet-200/90' },
  { line: 'bg-emerald-400/45', bar: 'bg-emerald-400/70', chip: 'border-emerald-800/50 bg-emerald-950/40 text-emerald-200/90' },
  { line: 'bg-amber-400/45', bar: 'bg-amber-400/70', chip: 'border-amber-800/50 bg-amber-950/40 text-amber-200/90' },
  { line: 'bg-rose-400/45', bar: 'bg-rose-400/70', chip: 'border-rose-800/50 bg-rose-950/40 text-rose-200/90' },
  { line: 'bg-sky-400/45', bar: 'bg-sky-400/70', chip: 'border-sky-800/50 bg-sky-950/40 text-sky-200/90' },
];

const accentForDepth = (depth) =>
  DEPTH_ACCENTS[((depth % DEPTH_ACCENTS.length) + DEPTH_ACCENTS.length) % DEPTH_ACCENTS.length];

const FIELD_PLACEHOLDERS = {
  name: 'VD: tên hiển thị',
  alias: 'Tách bằng dấu phẩy / gạch chéo',
  role: 'VD: vai trò, loại, chức vị…',
  status: 'VD: trạng thái, cấp bậc…',
};

function kindFilterBtnClass(active) {
  return active
    ? 'border-violet-500/60 bg-violet-950/45 text-violet-100'
    : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:border-slate-600 hover:text-slate-200';
}

function readPanelOpen(scopeKey, fallback) {
  if (!scopeKey || typeof localStorage === 'undefined') return fallback;
  try {
    const saved = localStorage.getItem(`${PANEL_STORAGE_PREFIX}:${scopeKey}`);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    /* best effort */
  }
  return fallback;
}

function writePanelOpen(scopeKey, value) {
  if (!scopeKey || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${PANEL_STORAGE_PREFIX}:${scopeKey}`, value ? '1' : '0');
  } catch {
    /* best effort */
  }
}

function readDraggedId(event) {
  return (
    event.dataTransfer.getData(DND_TYPE) ||
    event.dataTransfer.getData('text/plain') ||
    ''
  ).trim();
}

// Vị trí thả so với 1 hàng: mép trên = chèn cùng cấp phía trước, mép dưới = cùng
// cấp phía sau, giữa = làm con. Cho phép vừa đổi cấp vừa sắp xếp ngang hàng.
function computeDropPosition(event) {
  const rect = event.currentTarget?.getBoundingClientRect?.();
  if (!rect || !rect.height) return 'inside';
  const y = event.clientY - rect.top;
  if (y < rect.height * 0.32) return 'before';
  if (y > rect.height * 0.68) return 'after';
  return 'inside';
}

function toDraft(member) {
  if (!member) return { ...EMPTY_MEMBER_DRAFT };
  return {
    id: member.id || null,
    kind: readMemberKind(member),
    name: safeString(member.name),
    alias: safeString(member.alias),
    role: safeString(member.role),
    status: safeString(member.status),
    info: safeString(member.info),
    parentId: readMemberParentId(member),
    sortOrder: member.sortOrder,
    wikiLinkOptOuts: Array.isArray(member.wikiLinkOptOuts) ? member.wikiLinkOptOuts : [],
  };
}

function memberSearchBlob(member) {
  const kindDef = resolveMemberKindDef(member?.kind);
  return [
    kindDef.label,
    kindDef.shortLabel,
    member?.name,
    member?.alias,
    member?.role,
    member?.status,
    member?.info,
  ].map(safeString).join(' ');
}

function MemberTreeNode({
  member,
  depth,
  isLast = true,
  guides = [],
  members,
  activeId,
  collapsedIds,
  unlockedIds,
  draggedId,
  dropTargetId,
  dropPosition,
  onToggleCollapse,
  onToggleLock,
  onLockNode,
  onOpenMember,
  onEditMember,
  onEditMemberNotes,
  onPromoteMember,
  onDeleteMember,
  onCreateChild,
  onDetachMember,
  onReorderMember,
  onDragStart,
  onDragEnd,
  onDragOverTarget,
  onDropOnTarget,
}) {
  const id = safeString(member?.id);
  const name = safeString(member?.name).trim() || 'Chưa đặt tên';
  const children = useMemo(() => getDirectMemberChildren(members, id), [members, id]);
  const collapsed = collapsedIds.has(id);
  const isUnlocked = unlockedIds.has(id);
  const isActive = safeString(activeId) === id;
  const isDragging = draggedId === id;
  const isDropTarget = dropTargetId === id && draggedId && draggedId !== id;
  const dropPos = isDropTarget ? dropPosition : null;
  const isDropInside = dropPos === 'inside';
  const childCount = children.length;
  const hasParent = Boolean(readMemberParentId(member));
  const kindDef = resolveMemberKindDef(member?.kind);
  const roleLine = formatMemberRoleLine(member);
  const rankStyle = resolveMemberRankStyle({
    role: member?.role,
    status: member?.status,
    depth,
    kind: member?.kind,
  });
  const hasNotes = Boolean(safeString(member?.info).trim());
  const accent = accentForDepth(depth);

  const startCol = Math.max(0, depth - MAX_GUIDE_COLS);
  const extraIndent = startCol * GUIDE_W;
  const guideColumns = [];
  for (let col = startCol; col < depth; col += 1) {
    guideColumns.push(col);
  }
  const childGuides = depth === 0 ? [] : [...guides, !isLast];

  const iconBtn =
    'tt-kbd-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-800/80 hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-30';

  return (
    <div className="select-none">
      <div className="flex items-stretch" style={extraIndent ? { marginLeft: extraIndent } : undefined}>
        {guideColumns.map((col) => {
          const colAccent = accentForDepth(col + 1);
          const isElbow = col === depth - 1;
          if (isElbow) {
            return (
              <div key={col} aria-hidden className="relative w-[18px] shrink-0">
                <span className={`absolute left-1/2 top-0 h-1/2 w-px -translate-x-1/2 ${colAccent.line}`} />
                <span className={`absolute left-1/2 right-0 top-1/2 h-px ${colAccent.line}`} />
                {!isLast && (
                  <span className={`absolute bottom-0 left-1/2 top-1/2 w-px -translate-x-1/2 ${colAccent.line}`} />
                )}
              </div>
            );
          }
          return (
            <div key={col} aria-hidden className="relative w-[18px] shrink-0">
              {guides[col] && (
                <span className={`absolute bottom-0 left-1/2 top-0 w-px -translate-x-1/2 ${colAccent.line}`} />
              )}
            </div>
          );
        })}

      <div
        draggable={isUnlocked}
        aria-level={depth + 1}
        onDragStart={(event) => {
          if (!isUnlocked) {
            event.preventDefault();
            return;
          }
          onDragStart?.(event, id, name);
        }}
        onDragEnd={onDragEnd}
        onDragOver={(event) => onDragOverTarget?.(event, id)}
        onDrop={(event) => onDropOnTarget?.(event, id)}
        onMouseLeave={() => {
          if (!isUnlocked || isDragging || draggedId) return;
          onLockNode?.(id);
        }}
        className={[
          'group relative grid h-10 min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 rounded-lg py-0 pl-2 pr-1.5 transition-colors',
          isUnlocked ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
          isDragging ? 'opacity-35' : '',
          isDropInside
            ? 'bg-cyan-950/40 ring-1 ring-cyan-500/50'
            : isUnlocked
              ? 'bg-amber-950/25 ring-1 ring-amber-500/35'
              : isActive
                ? 'bg-cyan-950/30 ring-1 ring-cyan-600/35'
                : 'hover:bg-slate-900/70',
        ].join(' ')}
      >
        <span
          aria-hidden
          className={`pointer-events-none absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-full ${accent.bar}`}
          title={`Cấp ${depth + 1}`}
        />

        {/* Cột điều khiển cây */}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title={isUnlocked ? 'Đang mở khóa — kéo hoặc ↑↓' : 'Mở khóa để kéo xếp'}
            onClick={(event) => {
              event.stopPropagation();
              onToggleLock?.(id);
            }}
            className={[
              iconBtn,
              isUnlocked
                ? 'text-amber-300 opacity-100'
                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
            ].join(' ')}
            aria-pressed={!isUnlocked}
          >
            {isUnlocked ? <LockOpen size={13} /> : <Lock size={13} />}
          </button>

          <span
            className={[
              'flex h-7 w-4 items-center justify-center',
              isUnlocked ? 'text-amber-400/90' : 'text-slate-700 opacity-0 group-hover:opacity-100',
            ].join(' ')}
            title={isUnlocked ? 'Kéo để đổi cấp' : ''}
          >
            <GripVertical size={13} />
          </span>

          {childCount > 0 ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onToggleCollapse?.(id);
              }}
              className={iconBtn}
              aria-label={collapsed ? 'Mở nhánh' : 'Thu nhánh'}
            >
              {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            </button>
          ) : (
            <span className="flex h-7 w-7 items-center justify-center text-slate-700">
              <span className="h-1 w-1 rounded-full bg-slate-600" />
            </span>
          )}
        </div>

        {/* Danh xưng wiki + meta cùng một dòng */}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onOpenMember?.(member);
          }}
          title={name ? `Wiki [[${name}]] — bấm để mở hồ sơ` : 'Chưa đặt tên'}
          className="tt-kbd-focus flex min-w-0 items-center gap-2 rounded-md px-0.5 py-0.5 text-left"
        >
          <span className={`${MEMBER_WIKI_CHIP_CLASS} min-w-0`}>
            <Link2 size={12} className={MEMBER_WIKI_ICON_CLASS} />
            <span className={MEMBER_WIKI_TEXT_CLASS} title={name ? `[[${name}]]` : undefined}>
              {name || 'Chưa đặt tên'}
            </span>
          </span>
          <span
            className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide ${kindDef.chip}`}
            title={kindDef.label}
          >
            <MemberKindIcon kind={member?.kind} size={10} className="shrink-0 opacity-90" />
            <span className="hidden sm:inline">{kindDef.shortLabel}</span>
          </span>
          {roleLine ? (
            <span
              className={`${MEMBER_ROLE_CHIP_BASE_CLASS} ${rankStyle.chip}`}
              title={`${rankStyle.label}: ${roleLine}`}
            >
              {roleLine}
            </span>
          ) : rankStyle.label !== kindDef.shortLabel && (
            <span
              className={`hidden sm:inline-flex ${MEMBER_ROLE_CHIP_BASE_CLASS} opacity-70 ${rankStyle.chip}`}
              title={`Cấp nhánh (theo cây): ${rankStyle.label}`}
            >
              {rankStyle.label}
            </span>
          )}
          {childCount > 0 ? (
            <span className={`shrink-0 rounded-md border px-1.5 py-px text-[10px] font-bold tabular-nums ${accent.chip}`}>
              {childCount}
            </span>
          ) : null}
        </button>

        {/* Thanh hành động cố định — luôn cùng số nút */}
        <div className="flex items-center justify-end gap-0.5">
          {isUnlocked ? (
            <>
              <button
                type="button"
                title="Đưa lên"
                onClick={(event) => {
                  event.stopPropagation();
                  onReorderMember?.(id, 'up');
                }}
                className={iconBtn}
              >
                <ArrowUp size={13} />
              </button>
              <button
                type="button"
                title="Đưa xuống"
                onClick={(event) => {
                  event.stopPropagation();
                  onReorderMember?.(id, 'down');
                }}
                className={iconBtn}
              >
                <ArrowDown size={13} />
              </button>
            </>
          ) : null}

          <button
            type="button"
            title={`Thêm con của ${name}`}
            onClick={(event) => {
              event.stopPropagation();
              onCreateChild?.(member);
            }}
            className={`${iconBtn} opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
          >
            <Plus size={14} />
          </button>

          <button
            type="button"
            title={hasParent ? (isUnlocked ? 'Gỡ về gốc' : 'Mở khóa để gỡ cha') : 'Đã ở gốc'}
            disabled={!hasParent || !isUnlocked}
            onClick={(event) => {
              event.stopPropagation();
              if (!hasParent || !isUnlocked) return;
              onDetachMember?.(member);
              onLockNode?.(id);
            }}
            className={`${iconBtn} ${hasParent ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100' : 'invisible'}`}
          >
            <Unlink size={13} />
          </button>

          <button
            type="button"
            title="Ghi chép"
            onClick={(event) => {
              event.stopPropagation();
              onEditMemberNotes?.(member);
            }}
            className={`${iconBtn} opacity-0 group-hover:opacity-100 focus-visible:opacity-100 ${
              hasNotes ? 'text-amber-300 opacity-100' : ''
            }`}
          >
            <BookOpen size={13} />
          </button>

          <button
            type="button"
            title="Sửa"
            onClick={(event) => {
              event.stopPropagation();
              onEditMember?.(member);
            }}
            className={`${iconBtn} opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
          >
            <Pencil size={13} />
          </button>

          <button
            type="button"
            title="Chuyển thành thẻ thật"
            onClick={(event) => {
              event.stopPropagation();
              onPromoteMember?.(member);
            }}
            className={`${iconBtn} text-cyan-400/80 opacity-0 hover:text-cyan-200 group-hover:opacity-100 focus-visible:opacity-100`}
          >
            <ArrowUpRight size={13} />
          </button>

          <button
            type="button"
            title="Xóa"
            onClick={(event) => {
              event.stopPropagation();
              onDeleteMember?.(member);
            }}
            className={`${iconBtn} text-rose-400/70 opacity-0 hover:text-rose-200 group-hover:opacity-100 focus-visible:opacity-100`}
          >
            <Trash2 size={13} />
          </button>
        </div>

        {isDropTarget && dropPos === 'before' && (
          <span className="pointer-events-none absolute inset-x-1 top-0 z-[var(--z-local-10)] h-0.5 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.7)]">
            <span className="absolute -left-0.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-cyan-300" />
          </span>
        )}
        {isDropTarget && dropPos === 'after' && (
          <span className="pointer-events-none absolute inset-x-1 bottom-0 z-[var(--z-local-10)] h-0.5 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.7)]">
            <span className="absolute -left-0.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-cyan-300" />
          </span>
        )}
      </div>
      </div>

      {!collapsed && childCount > 0 && (
        <div>
          {children.map((child, index) => (
            <MemberTreeNode
              key={child.id}
              member={child}
              depth={depth + 1}
              isLast={index === children.length - 1}
              guides={childGuides}
              members={members}
              activeId={activeId}
              collapsedIds={collapsedIds}
              unlockedIds={unlockedIds}
              draggedId={draggedId}
              dropTargetId={dropTargetId}
              dropPosition={dropPosition}
              onToggleCollapse={onToggleCollapse}
              onToggleLock={onToggleLock}
              onLockNode={onLockNode}
              onOpenMember={onOpenMember}
              onEditMember={onEditMember}
              onEditMemberNotes={onEditMemberNotes}
              onPromoteMember={onPromoteMember}
              onDeleteMember={onDeleteMember}
              onCreateChild={onCreateChild}
              onDetachMember={onDetachMember}
              onReorderMember={onReorderMember}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              onDragOverTarget={onDragOverTarget}
              onDropOnTarget={onDropOnTarget}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export const AppEntityMembersPanel = memo(function AppEntityMembersPanel({
  selectedEntity,
  tabConfig = null,
  scopeKey,
  onSaveMember,
  onDeleteMember,
  onOpenMember,
  onEditMemberNotes,
  onPromoteMember,
  onSaveMemberFieldMeta,
  onMoveMember,
  onReorderMember,
  /** Khi nằm trong hub cấu trúc: bỏ khung ngoài + header lớn. */
  embedded = false,
  /** Ẩn nút thu panel (hub quản lý). */
  hideCollapse = false,
}) {
  const members = useMemo(() => readEntityMembers(selectedEntity), [selectedEntity]);
  const [kindFilter, setKindFilter] = useState(MEMBER_KIND_FILTER_ALL);
  const selectedMemberEntityId = selectedEntity?.id;
  const kindCounts = useMemo(() => countMembersByKind(members), [members]);
  const membersForView = useMemo(() => {
    const filtered = filterMembersByKind(members, kindFilter);
    return filtered ?? members;
  }, [members, kindFilter]);
  const forest = useMemo(() => buildMemberForest(membersForView), [membersForView]);
  const resolvedLabels = useMemo(
    () => resolveMemberFieldLabels(selectedEntity, tabConfig),
    [selectedEntity, tabConfig]
  );
  const resolvedPanelTitle = useMemo(
    () => resolveMemberPanelTitle(selectedEntity, tabConfig),
    [selectedEntity, tabConfig]
  );

  const [draft, setDraft] = useState(EMPTY_MEMBER_DRAFT);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [isPanelOpen, setIsPanelOpen] = useState(() =>
    embedded ? true : readPanelOpen(scopeKey, members.length > 0)
  );
  const [isLabelEditorOpen, setIsLabelEditorOpen] = useState(false);
  const [labelDraft, setLabelDraft] = useState(() => ({ ...resolvedLabels }));
  const [panelTitleDraft, setPanelTitleDraft] = useState(resolvedPanelTitle);
  const [collapsedIds, setCollapsedIds] = useState(() => new Set());
  const [unlockedIds, setUnlockedIds] = useState(() => new Set());
  const [draggedId, setDraggedId] = useState(null);
  const [dropTargetId, setDropTargetId] = useState(null);
  const [dropPosition, setDropPosition] = useState('inside');
  const [rootDropActive, setRootDropActive] = useState(false);
  const [statusHint, setStatusHint] = useState('');
  const deferredQuery = useDeferredValue(query);
  const hintTimerRef = useRef(0);
  const rootEnterCountRef = useRef(0);

  useEffect(() => () => {
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset bộ lọc loại khi đổi thẻ cha; không chạy lại khi chỉ đổi filter
    setKindFilter(MEMBER_KIND_FILTER_ALL);
  }, [selectedMemberEntityId]);

  const showHint = useCallback((message) => {
    setStatusHint(safeString(message));
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => setStatusHint(''), 2600);
  }, []);

  const searchActive = Boolean(normalizeSearchText(deferredQuery));
  const kindFilterActive = kindFilter !== MEMBER_KIND_FILTER_ALL;
  const filteredFlat = useMemo(() => {
    const q = normalizeSearchText(deferredQuery);
    if (!q) return null;
    return flattenMemberForest(membersForView).filter(({ member }) =>
      normalizeSearchText(memberSearchBlob(member)).includes(q)
    );
  }, [membersForView, deferredQuery]);

  const patchDraft = (patch) => setDraft((prev) => ({ ...prev, ...patch }));
  const closeForm = () => {
    setDraft({ ...EMPTY_MEMBER_DRAFT });
    setIsFormOpen(false);
  };
  const setPanelOpen = (open) => {
    setIsPanelOpen(open);
    writePanelOpen(scopeKey, open);
  };
  const resetLabelDrafts = () => {
    setLabelDraft({ ...resolvedLabels });
    setPanelTitleDraft(resolvedPanelTitle);
  };
  const handleCancelLabelEdit = () => {
    resetLabelDrafts();
    setIsLabelEditorOpen(false);
  };
  const handleToggleLabelEditor = ({ openPanel = false } = {}) => {
    if (openPanel) setPanelOpen(true);
    setIsFormOpen(false);
    if (isLabelEditorOpen) {
      handleCancelLabelEdit();
      return;
    }
    resetLabelDrafts();
    setIsLabelEditorOpen(true);
  };
  const startCreate = (parentMember = null) => {
    setDraft({
      ...EMPTY_MEMBER_DRAFT,
      kind: parentMember ? readMemberKind(parentMember) : DEFAULT_MEMBER_KIND,
      parentId: parentMember?.id || null,
    });
    setIsFormOpen(true);
    handleCancelLabelEdit();
  };
  const startCreateAndOpen = () => {
    setPanelOpen(true);
    startCreate(null);
  };
  const startEdit = (member) => {
    setPanelOpen(true);
    setDraft(toDraft(member));
    setIsFormOpen(true);
    handleCancelLabelEdit();
  };

  const handleSubmit = (event) => {
    event?.preventDefault?.();
    // Basic-profile saves preserve notes by default at the persistence boundary.
    if (onSaveMember?.(draft) !== false) closeForm();
  };

  const handleSaveLabels = (event) => {
    event?.preventDefault?.();
    const nextLabels = normalizeMemberFieldLabels(labelDraft);
    const nextTitle = safeString(panelTitleDraft).trim() || resolvedPanelTitle;
    onSaveMemberFieldMeta?.({
      memberFieldLabels: nextLabels,
      memberPanelTitle: nextTitle,
    });
    setLabelDraft(nextLabels);
    setPanelTitleDraft(nextTitle);
    setIsLabelEditorOpen(false);
  };

  const toggleCollapse = useCallback((id) => {
    const nodeId = safeString(id);
    if (!nodeId) return;
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }, []);

  const lockNode = useCallback((id) => {
    const nodeId = safeString(id);
    if (!nodeId) return;
    setUnlockedIds((prev) => {
      if (!prev.has(nodeId)) return prev;
      const next = new Set(prev);
      next.delete(nodeId);
      return next;
    });
  }, []);

  const toggleLock = useCallback((id) => {
    const nodeId = safeString(id);
    if (!nodeId) return;
    setUnlockedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
        showHint('Đã khóa — thứ tự & nhánh được giữ');
      } else {
        next.add(nodeId);
        showHint('Đã mở khóa — kéo sang cấp khác hoặc dùng ↑↓ đổi thứ tự');
      }
      return next;
    });
  }, [showHint]);

  const clearDrag = useCallback(() => {
    setDraggedId(null);
    setDropTargetId(null);
    setDropPosition('inside');
    setRootDropActive(false);
    rootEnterCountRef.current = 0;
  }, []);

  const onDragStart = useCallback((event, id, name) => {
    event.dataTransfer.setData(DND_TYPE, id);
    event.dataTransfer.setData('text/plain', id);
    event.dataTransfer.effectAllowed = 'move';
    setDraggedId(id);
    showHint(`Đang kéo «${name}» — thả mép trên/dưới để xếp cùng cấp, thả giữa để làm con`);
  }, [showHint]);

  const onDragOverTarget = useCallback((event, id) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (!draggedId || draggedId === id) return;
    const position = computeDropPosition(event);
    setDropTargetId(id);
    setDropPosition((prev) => (prev === position ? prev : position));
  }, [draggedId]);

  // Trả về danh sách anh em (đã sắp) của một parentId từ toàn bộ members thật.
  const siblingsOfParent = useCallback(
    (parentId) =>
      parentId
        ? getDirectMemberChildren(members, parentId)
        : buildMemberForest(members).roots,
    [members]
  );

  const onDropOnTarget = useCallback((event, targetId) => {
    event.preventDefault();
    event.stopPropagation();
    const position = computeDropPosition(event);
    const sourceId = readDraggedId(event) || draggedId;
    clearDrag();
    if (!sourceId || sourceId === targetId) return;

    if (position === 'inside') {
      onMoveMember?.(sourceId, targetId);
      lockNode(sourceId);
      return;
    }

    const target = members.find((item) => safeString(item?.id) === safeString(targetId));
    if (!target) return;
    const destParentId = readMemberParentId(target); // null nếu target ở gốc
    const sibs = siblingsOfParent(destParentId).filter(
      (item) => safeString(item?.id) !== safeString(sourceId)
    );
    const targetIndex = sibs.findIndex((item) => safeString(item?.id) === safeString(targetId));
    let beforeId = null;
    if (position === 'before') {
      beforeId = safeString(targetId);
    } else if (targetIndex >= 0) {
      beforeId = sibs[targetIndex + 1] ? safeString(sibs[targetIndex + 1].id) : null;
    }
    onMoveMember?.(sourceId, destParentId, { beforeId });
    lockNode(sourceId);
  }, [clearDrag, draggedId, lockNode, members, onMoveMember, siblingsOfParent]);

  const onDropToRoot = useCallback((event) => {
    event.preventDefault();
    const sourceId = readDraggedId(event) || draggedId;
    clearDrag();
    if (!sourceId) return;
    onMoveMember?.(sourceId, null);
    lockNode(sourceId);
  }, [clearDrag, draggedId, lockNode, onMoveMember]);

  const draftName = safeString(draft.name).trim();
  const isEditingExisting = Boolean(draft.id);
  const panelTitleId = `entity-members-title-${safeString(selectedEntity?.id) || 'none'}`;
  const labels = isLabelEditorOpen ? normalizeMemberFieldLabels(labelDraft) : resolvedLabels;
  const panelTitle = isLabelEditorOpen
    ? (safeString(panelTitleDraft).trim() || resolvedPanelTitle)
    : resolvedPanelTitle;
  const parentHint = draft.parentId
    ? members.find((item) => safeString(item?.id) === safeString(draft.parentId))
    : null;
  const draftKindDef = resolveMemberKindDef(draft.kind);
  const fieldPlaceholders = {
    ...FIELD_PLACEHOLDERS,
    role: draftKindDef.roleHint,
    status: draftKindDef.statusHint,
  };

  const kindFilterBar = (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => setKindFilter(MEMBER_KIND_FILTER_ALL)}
        className={`tt-kbd-focus rounded-md border px-2 py-1 text-[10px] font-bold uppercase tracking-wide transition-colors ${kindFilterBtnClass(kindFilter === MEMBER_KIND_FILTER_ALL)}`}
      >
        Tất cả
        <span className="ml-1 tabular-nums opacity-75">{members.length}</span>
      </button>
      {MEMBER_KINDS.map((kind) => {
        const count = kindCounts[kind.id] || 0;
        if (count === 0 && kindFilter !== kind.id) return null;
        return (
          <button
            key={kind.id}
            type="button"
            onClick={() => setKindFilter(kind.id)}
            className={`tt-kbd-focus inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-bold uppercase tracking-wide transition-colors ${kindFilterBtnClass(kindFilter === kind.id)}`}
            title={kind.label}
          >
            <MemberKindIcon kind={kind.id} size={11} />
            {kind.label}
            <span className="tabular-nums opacity-75">{count}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <section
      className={
        embedded
          ? 'overflow-hidden'
          : 'mb-8 overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950/35 shadow-inner'
      }
    >
      {!embedded && (
      <div className={`flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between ${isPanelOpen ? 'border-b border-slate-800/90' : ''}`}>
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-violet-700/40 bg-violet-950/30 text-violet-300">
            <Users size={18} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id={panelTitleId} className="text-base font-heading font-bold text-violet-100">{panelTitle}</h3>
              <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                {members.length}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-500 font-serif">
              {safeString(selectedEntity?.name) || 'Thẻ đang chọn'}
              {statusHint ? ` · ${statusHint}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isPanelOpen && (
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Lọc ${panelTitle.toLowerCase()}...`}
                className="tt-kbd-focus h-9 w-52 rounded-lg border border-slate-800 bg-slate-900 pl-9 pr-3 text-[12px] text-slate-200 outline-none focus:border-violet-600/50"
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => handleToggleLabelEditor({ openPanel: true })}
            title="Đổi tiêu đề panel và nhãn 4 trường"
            className={`tt-kbd-focus flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-bold transition-colors ${
              isLabelEditorOpen
                ? 'border-violet-600/55 bg-violet-950/30 text-violet-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-violet-600/50 hover:text-violet-200'
            }`}
          >
            <Settings2 size={14} /> Nhãn
          </button>
          <button
            type="button"
            onClick={startCreateAndOpen}
            className="tt-kbd-focus flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-[12px] font-bold text-slate-300 transition-colors hover:border-violet-600/50 hover:text-violet-200"
          >
            <Plus size={14} /> Mới
          </button>
          {!hideCollapse && (
          <button
            type="button"
            onClick={() => setPanelOpen(!isPanelOpen)}
            aria-expanded={isPanelOpen}
            aria-controls="entity-members-panel-body"
            className="tt-kbd-focus flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-[12px] font-bold text-slate-300 transition-colors hover:border-violet-600/50 hover:text-violet-200"
          >
            {isPanelOpen ? <><EyeOff size={14} /> Ẩn <ChevronUp size={13} /></> : <><Eye size={14} /> Hiện <ChevronDown size={13} /></>}
          </button>
          )}
        </div>
      </div>
      )}

      {embedded && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-0 flex-1">
            <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Lọc ${panelTitle.toLowerCase()}...`}
              className="tt-kbd-focus h-9 w-full max-w-xs rounded-lg border border-slate-800 bg-slate-950/80 pl-9 pr-3 text-[12px] text-slate-200 outline-none focus:border-violet-600/50"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleToggleLabelEditor()}
              className={`tt-kbd-focus flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-bold ${
                isLabelEditorOpen
                  ? 'border-violet-600/55 bg-violet-950/30 text-violet-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-violet-200'
              }`}
            >
              <Settings2 size={14} /> Nhãn
            </button>
            <button
              type="button"
              onClick={startCreateAndOpen}
              className="tt-kbd-focus flex h-9 items-center gap-1.5 rounded-lg border border-violet-800/50 bg-violet-950/35 px-2.5 text-[12px] font-bold text-violet-100 hover:bg-violet-900/40"
            >
              <Plus size={14} /> Mới
            </button>
          </div>
        </div>
      )}

      {!embedded && !isPanelOpen && (
        <div className="border-t border-slate-900/70 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-800 bg-slate-900/25 px-3 py-2.5">
            <div className="min-w-0 text-[12px] font-serif text-slate-400">
              {members.length > 0
                ? forest.roots.slice(0, 3).map((member) => safeString(member?.name)).filter(Boolean).join(' · ')
                : 'Đang thu gọn'}
            </div>
            <button
              type="button"
              onClick={() => setPanelOpen(true)}
              className="tt-kbd-focus flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-[11px] font-bold text-slate-300 hover:border-violet-600/50 hover:text-violet-200"
            >
              <Eye size={13} /> Mở
            </button>
          </div>
        </div>
      )}

      {(embedded || isPanelOpen) && (
        <div
          id="entity-members-panel-body"
          aria-labelledby={panelTitleId}
          className={`grid gap-4 ${embedded ? '' : 'p-4'} ${
            isFormOpen || isLabelEditorOpen
              ? 'lg:grid-cols-[minmax(0,0.9fr)_minmax(360px,1.1fr)]'
              : ''
          }`}
        >
          <div className="overflow-hidden rounded-xl border border-slate-800/80 bg-slate-950/40">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                {searchActive ? 'Kết quả lọc' : kindFilterActive ? 'Cây thẻ con (đã lọc loại)' : 'Cây thẻ con'}
              </span>
              <span className="text-[11px] tabular-nums text-slate-500">
                {searchActive
                  ? `${filteredFlat?.length || 0}/${membersForView.length}`
                  : kindFilterActive
                    ? `${membersForView.length}/${members.length}`
                    : members.length}
              </span>
            </div>

            {!searchActive && (
              <div className="border-b border-slate-800/80 px-3 py-2">
                {kindFilterBar}
              </div>
            )}

            {!searchActive && (
              <div
                onDragEnter={(event) => {
                  event.preventDefault();
                  rootEnterCountRef.current += 1;
                  setRootDropActive(true);
                }}
                onDragLeave={() => {
                  rootEnterCountRef.current = Math.max(0, rootEnterCountRef.current - 1);
                  if (rootEnterCountRef.current === 0) setRootDropActive(false);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                }}
                onDrop={onDropToRoot}
                className={`border-b border-dashed px-3 py-1.5 text-center text-[11px] transition-colors ${
                  rootDropActive
                    ? 'border-cyan-500/50 bg-cyan-950/30 text-cyan-200'
                    : 'border-slate-800/80 text-slate-600'
                }`}
              >
                Thả vào đây để đưa lên gốc
              </div>
            )}

            <div className={`${isFormOpen || isLabelEditorOpen ? 'max-h-[min(420px,55vh)]' : 'max-h-[480px]'} overflow-y-auto py-1 custom-scrollbar`}>
              {searchActive ? (
                filteredFlat?.length ? (
                  <div className="px-1">
                    {filteredFlat.map(({ member, depth }) => {
                      const name = safeString(member.name).trim();
                      const roleLine = [member.role, member.status].map(safeString).filter(Boolean).join(' · ');
                      const kindDef = resolveMemberKindDef(member?.kind);
                      return (
                        <div
                          key={member.id}
                          className="grid h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 hover:bg-slate-900/70"
                          style={{ paddingLeft: `${8 + Math.min(depth, 8) * 14}px` }}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenMember?.(member)}
                            className="tt-kbd-focus flex min-w-0 items-center gap-2 text-left"
                          >
                            <span className={`${MEMBER_WIKI_CHIP_CLASS} min-w-0`}>
                              <Link2 size={12} className={MEMBER_WIKI_ICON_CLASS} />
                              <span className={MEMBER_WIKI_TEXT_CLASS}>{name || 'Chưa đặt tên'}</span>
                            </span>
                            <span
                              className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border px-1 py-0.5 text-[9px] font-bold uppercase ${kindDef.chip}`}
                              title={kindDef.label}
                            >
                              <MemberKindIcon kind={member?.kind} size={10} />
                            </span>
                            {roleLine ? (
                              <span
                                className={`${MEMBER_ROLE_CHIP_BASE_CLASS} ${
                                  resolveMemberRankStyle({
                                    role: member.role,
                                    status: member.status,
                                    depth,
                                    kind: member?.kind,
                                  }).chip
                                }`}
                              >
                                {roleLine}
                              </span>
                            ) : null}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(member)}
                            className="tt-kbd-focus flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-800 hover:text-cyan-200"
                          >
                            <Pencil size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex min-h-[100px] items-center justify-center text-sm font-serif text-slate-500">Không có kết quả.</div>
                )
              ) : forest.roots.length > 0 ? (
                <div>
                  {forest.roots.map((member, index) => (
                    <MemberTreeNode
                      key={member.id}
                      member={member}
                      depth={0}
                      isLast={index === forest.roots.length - 1}
                      guides={[]}
                      members={members}
                      activeId={draft.id}
                      collapsedIds={collapsedIds}
                      unlockedIds={unlockedIds}
                      draggedId={draggedId}
                      dropTargetId={dropTargetId}
                      dropPosition={dropPosition}
                      onToggleCollapse={toggleCollapse}
                      onToggleLock={toggleLock}
                      onLockNode={lockNode}
                      onOpenMember={onOpenMember}
                      onEditMember={startEdit}
                      onEditMemberNotes={onEditMemberNotes}
                      onPromoteMember={onPromoteMember}
                      onDeleteMember={onDeleteMember}
                      onCreateChild={(parent) => {
                        setPanelOpen(true);
                        startCreate(parent);
                      }}
                      onDetachMember={(item) => onMoveMember?.(item.id, null)}
                      onReorderMember={onReorderMember}
                      onDragStart={onDragStart}
                      onDragEnd={clearDrag}
                      onDragOverTarget={onDragOverTarget}
                      onDropOnTarget={onDropOnTarget}
                    />
                  ))}
                </div>
                ) : (
                  <div className="flex min-h-[116px] flex-col items-center justify-center px-4 py-6 text-center">
                    <Users size={22} className="mb-2 text-slate-600" />
                    <p className="text-sm font-serif text-slate-500">
                      {kindFilterActive ? 'Không có thẻ con loại này.' : 'Chưa có thẻ con.'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600">
                      {kindFilterActive
                        ? 'Thử bộ lọc «Tất cả» hoặc thêm thẻ mới.'
                        : 'VD: Nhân vật · Tài sản · Thế lực phụ thuộc'}
                    </p>
                  </div>
                )}
            </div>
          </div>

          {isLabelEditorOpen && (
            <form onSubmit={handleSaveLabels} className="rounded-lg border border-cyan-800/40 bg-slate-900/25 p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-heading font-bold text-slate-100">Nhãn trường thẻ con</h4>
                  <p className="mt-1 text-[12px] font-serif text-slate-500">
                    Đổi tiêu đề panel và tên 4 trường — áp dụng cho thẻ cha đang mở.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCancelLabelEdit}
                  className="tt-kbd-focus flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-bold text-slate-300 hover:text-slate-100"
                >
                  <X size={13} /> Hủy
                </button>
              </div>

              <label className="mb-3 block">
                <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-500">Tiêu đề panel</span>
                <input
                  value={panelTitleDraft}
                  onChange={(e) => setPanelTitleDraft(e.target.value)}
                  placeholder="VD: Thẻ con, Nhân vật, Vật phẩm…"
                  className="tt-kbd-focus h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-slate-100 outline-none focus:border-cyan-600/50"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                {MEMBER_FIELD_KEYS.map((key) => (
                  <label key={key} className="block">
                    <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      Nhãn trường «{key}»
                    </span>
                    <input
                      value={labelDraft[key] || ''}
                      onChange={(e) => setLabelDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                      placeholder={DEFAULT_MEMBER_FIELD_LABELS[key]}
                      className="tt-kbd-focus h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-slate-100 outline-none focus:border-cyan-600/50"
                    />
                  </label>
                ))}
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  className="tt-kbd-focus flex h-10 items-center gap-2 rounded-lg bg-cyan-700 px-4 text-sm font-bold text-white shadow-lg transition-colors hover:bg-cyan-600"
                >
                  <Save size={15} /> Lưu nhãn
                </button>
              </div>
            </form>
          )}

          {isFormOpen && !isLabelEditorOpen && (
            <form onSubmit={handleSubmit} className="min-w-0 rounded-xl border border-slate-700 bg-slate-900/40 p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-heading font-bold text-slate-100">
                    {isEditingExisting ? 'Sửa hồ sơ' : `Thêm ${panelTitle.toLowerCase()}`}
                  </h4>
                  {parentHint && (
                    <p className="mt-1 text-[12px] font-serif text-slate-500">
                      Cha: <span className="text-cyan-200">{safeString(parentHint.name)}</span>
                    </p>
                  )}
                  {draftName && (
                    <span className="mt-1 inline-flex max-w-full items-center gap-1 rounded-md border border-violet-700/40 bg-violet-950/25 px-2 py-0.5 text-[10px] font-bold text-violet-200">
                      <Link2 size={11} className="shrink-0" />
                      <span className="truncate">[[{draftName}]]</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={closeForm}
                  className="tt-kbd-focus flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-bold text-slate-300 hover:text-slate-100"
                >
                  <X size={13} /> Hủy
                </button>
              </div>

              <fieldset className="mb-3">
                <legend className="mb-2 block text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  Loại thẻ con
                </legend>
                <div className={`flex items-center gap-2 rounded-lg border px-3 ${draftKindDef.chip}`}>
                  <MemberKindIcon kind={draftKindDef.id} size={17} />
                  <select aria-label="Loại thẻ con" value={draftKindDef.id}
                    onChange={e => patchDraft({ kind: e.target.value })}
                    className="tt-kbd-focus h-10 min-w-0 flex-1 bg-transparent text-sm font-bold">
                    {MEMBER_KINDS.map(kind => (
                      <option className="bg-slate-900 text-slate-100" key={kind.id} value={kind.id}>{kind.label}</option>
                    ))}
                  </select>
                </div>
              </fieldset>

              <div className="grid gap-3 sm:grid-cols-2">
                {MEMBER_FIELD_KEYS.map((key) => (
                  <label key={key} className={key === 'name' || key === 'alias' ? 'sm:col-span-2' : 'min-w-0'}>
                    <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      {labels[key]}
                    </span>
                    <input
                      value={draft[key] || ''}
                      onChange={(e) => patchDraft({ [key]: e.target.value })}
                      placeholder={fieldPlaceholders[key]}
                      className="tt-kbd-focus h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-sm text-slate-100 outline-none focus:border-cyan-600/50"
                    />
                  </label>
                ))}
              </div>

              {!isEditingExisting ? (
                <label className="mt-4 block text-xs font-bold text-slate-300">
                  Ghi chép ban đầu
                  <textarea rows={4} value={draft.info || ''} onChange={e => patchDraft({ info: e.target.value })}
                    placeholder="Nhập ghi chép, dùng [[Tên thẻ]] để liên kết…"
                    className="tt-kbd-focus mt-2 w-full resize-y rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-sm font-normal leading-relaxed text-slate-100" />
                </label>
              ) : (
              <div className="mt-4 rounded-lg border border-amber-800/35 bg-amber-950/10 p-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-200">
                      <BookOpen size={13} /> Ghi chép chi tiết
                    </div>
                    <p className="mt-1 text-[12px] font-serif text-slate-400">
                      Mở trình soạn thảo đầy đủ cho thẻ con này.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEditMemberNotes?.(draft)}
                    className="tt-kbd-focus flex h-9 items-center gap-1.5 rounded-lg border border-amber-700/45 bg-amber-950/25 px-3 text-[12px] font-bold text-amber-200 transition-colors hover:bg-amber-900/35 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <BookOpen size={14} /> Mở ghi chép
                  </button>
                </div>
              </div>
              )}

              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  className="tt-kbd-focus flex h-10 items-center gap-2 rounded-lg bg-cyan-700 px-4 text-sm font-bold text-white shadow-lg transition-colors hover:bg-cyan-600 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!draftName}
                >
                  <Save size={15} /> {isEditingExisting ? 'Lưu thay đổi' : 'Lưu thẻ con'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
});
