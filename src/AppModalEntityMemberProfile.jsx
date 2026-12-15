// Hồ sơ con mở từ cây thẻ hoặc liên kết wiki, với Ghi chép và Dòng thời gian.
// Ghi chép có Ban đầu / Hiện tại giống thẻ cha; timeline do AppModalMemberTimeline gắn vào.
// Nhãn hồ sơ lấy từ cấu hình của thẻ cha hoặc tab chứa thẻ.

import React from 'react';
import { Edit3, ExternalLink, Save, Shield, X } from 'lucide-react';
import { AsyncLocalImage, safeString } from './MasterUtils.jsx';
import { FALLBACK_IMG } from './MasterEngines.js';
import { DEFAULT_MEMBER_FIELD_LABELS } from './lib/entityMembers.js';
import { readMemberKind, resolveMemberKindDef } from './lib/entityMemberKind.js';
import { MemberKindIcon } from './lib/entityMemberKindIcons.jsx';
import { renderEntityNotesMarkdown } from './lib/renderEntityNotesMarkdown.jsx';
import { readWikiLinkOptOuts } from './lib/wikiLinkOptOut.js';
import { useFocusTrap } from './lib/useFocusTrap.js';

export function AppModalEntityMemberProfile({
  profile,
  onClose,
  onOpenParentEntity,
  currentContextDirHandle,
  entityMap,
  linkRegex,
  onNavigate,
  showTimeline,
  setShowTimeline,
  notesMode = 'original',
  onChangeNotesMode,
  canViewTimelineCurrent = false,
  timelineCurrentLabel = '',
  onEditCurrentMilestone,
  onSaveNotes,
  shownProfile = null,
  onOpenAvatar,
  children,
}) {
  const isOpen = Boolean(profile?.member);
  const trapRef = useFocusTrap(isOpen);
  const [draft, setDraft] = React.useState(null);
  const dirty = draft && draft.text !== draft.original;
  const cancelEdit = React.useCallback(() => {
    if (!dirty || window.confirm('Bỏ thay đổi chưa lưu trong ghi chép thẻ con?')) setDraft(null);
  }, [dirty]);
  const dismiss = draft ? cancelEdit : onClose;
  function saveNotes() {
    if (dirty && onSaveNotes(draft.text, draft.original)) setDraft(null);
  }
  const memberNotes = safeString(shownProfile?.notes != null ? shownProfile.notes : profile?.member?.info);
  const memberNotesHaveManyImages = (memberNotes.match(/local_image:/g) || []).length > 8;
  const memberNotesKey = `${profile?.memberId || profile?.member?.id || ''}:${notesMode}:${memberNotes}`;
  const [paintedMemberNotesKey, setPaintedMemberNotesKey] = React.useState('');
  React.useEffect(() => {
    if (!isOpen || !memberNotesHaveManyImages || paintedMemberNotesKey === memberNotesKey) return undefined;
    const frame = requestAnimationFrame(() => setPaintedMemberNotesKey(memberNotesKey));
    return () => cancelAnimationFrame(frame);
  }, [isOpen, memberNotesHaveManyImages, memberNotesKey, paintedMemberNotesKey]);
  const holdMemberNotes = isOpen && memberNotesHaveManyImages && paintedMemberNotesKey !== memberNotesKey;
  React.useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') dismiss?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, dismiss]);

  if (!isOpen) return null;

  const { member, parentEntity } = profile;
  const fieldLabels = profile.fieldLabels || DEFAULT_MEMBER_FIELD_LABELS;
  const panelTitle = safeString(profile.panelTitle).trim() || 'Thẻ con';
  const memberName = safeString(member.name).trim() || `${panelTitle} chưa đặt tên`;
  const viewingCurrent = notesMode === 'current' && canViewTimelineCurrent;
  const shown = shownProfile || member;
  const alias = safeString(shown.alias).trim();
  const role = safeString(shown.role).trim();
  const status = safeString(shown.status).trim();
  const avatar = safeString(shown.avatar).trim();
  const notes = safeString(shown.notes != null ? shown.notes : shown.info);
  const milestoneCount = Array.isArray(member.milestones) ? member.milestones.length : 0;
  const kindDef = resolveMemberKindDef(readMemberKind(member));
  const parentName = safeString(parentEntity?.name || profile.parentLabel).trim();
  const scopeLabel = [profile.lonLabel, profile.tabLabel].map(safeString).filter(Boolean).join(' › ');

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal-float)] flex items-center justify-center bg-slate-950/80 p-3 sm:p-5 backdrop-blur-sm animate-fade-fast"
      role="dialog"
      aria-modal="true"
      aria-label={`Hồ sơ ${panelTitle.toLowerCase()} ${memberName}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss?.();
      }}
      onKeyDown={event => {
        if (draft && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          event.stopPropagation();
          saveNotes();
        }
      }}
    >
      <div
        ref={trapRef}
        className="flex h-[min(94vh,920px)] w-full max-w-[min(96vw,72rem)] flex-col overflow-hidden rounded-2xl border border-violet-700/40 bg-slate-950 shadow-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-800 bg-slate-900/70 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            {avatar ? (
              <button
                type="button"
                onClick={() => onOpenAvatar?.(avatar)}
                className="tt-kbd-focus mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-violet-600/45 bg-violet-950/35 text-violet-200"
                title="Nhấp để xem ảnh đầy đủ"
              >
                {avatar.startsWith('local_image:') ? (
                  <AsyncLocalImage
                    thumbnail
                    filename={avatar.replace('local_image:', '')}
                    alt=""
                    dirHandle={currentContextDirHandle}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src={avatar}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={(event) => {
                      event.target.onerror = null;
                      event.target.src = FALLBACK_IMG;
                    }}
                  />
                )}
              </button>
            ) : (
              <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-violet-600/45 bg-violet-950/35 text-violet-200">
                <MemberKindIcon kind={member?.kind} size={20} />
              </span>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="break-words text-xl font-heading font-bold leading-tight text-slate-100 sm:text-2xl">{memberName}</h2>
                <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest ${kindDef.chip}`}>
                  {kindDef.label}
                </span>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm font-serif text-slate-400">
                <Shield size={13} className="text-slate-500" />
                {parentName ? <span>Thuộc {parentName}</span> : null}
                {scopeLabel ? <span className="text-slate-400">· {scopeLabel}</span> : null}
              </p>
              {(role || status) && (
                <div className="mt-2 flex flex-wrap gap-2 text-sm text-cyan-200">
                  {role && (
                    <span className="rounded-md border border-cyan-800/40 bg-cyan-950/25 px-2 py-0.5 font-serif">
                      <span className="mr-1 font-sans text-[10px] font-bold uppercase tracking-widest text-cyan-400/80">{fieldLabels.role}:</span>
                      {role}
                    </span>
                  )}
                  {status && (
                    <span className="rounded-md border border-cyan-800/40 bg-cyan-950/25 px-2 py-0.5 font-serif">
                      <span className="mr-1 font-sans text-[10px] font-bold uppercase tracking-widest text-cyan-400/80">{fieldLabels.status}:</span>
                      {status}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="tt-kbd-focus rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-800 hover:text-slate-100"
            aria-label={`Đóng hồ sơ ${panelTitle.toLowerCase()}`}
          >
            <X size={18} />
          </button>
        </div>

        {draft ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-5 sm:px-6">
            <label htmlFor="member-notes-edit" className="font-bold text-violet-200">Ghi chép ban đầu</label>
            <textarea id="member-notes-edit" autoFocus value={draft.text}
              onChange={e => setDraft({ ...draft, text: e.target.value })}
              className="tt-kbd-focus min-h-0 flex-1 resize-none rounded-xl border border-slate-700 bg-slate-900/60 p-5 font-serif text-base leading-7 text-slate-100 focus:border-violet-400" />
            <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
              <span className="mr-auto text-slate-400">Markdown · [[Tên thẻ]] · Ctrl+S để lưu</span>
              <button type="button" className="tt-kbd-focus rounded-lg border border-slate-700 px-4 py-2 text-slate-200" onClick={cancelEdit}>Hủy</button>
              <button type="button" disabled={!dirty} onClick={saveNotes}
                className="tt-kbd-focus flex items-center gap-2 rounded-lg bg-violet-700 px-4 py-2 font-bold text-white hover:bg-violet-600 disabled:opacity-50">
                <Save size={16} /> Lưu ghi chép
              </button>
            </div>
          </div>
        ) : <>
        <div className="flex gap-2 border-b border-slate-800 px-5 py-2">
          {[[false, 'Ghi chép'], [true, 'Dòng thời gian']].map(([timeline, label]) => (
            <button key={label} type="button" aria-pressed={showTimeline === timeline}
              onClick={() => setShowTimeline(timeline)}
              className={`tt-kbd-focus inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-bold ${showTimeline === timeline ? 'bg-violet-950 text-violet-200' : 'text-slate-400 hover:text-slate-100'}`}>
              {label}
              {timeline && milestoneCount > 0 && (
                <span aria-hidden="true" className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${showTimeline ? 'bg-violet-400 text-slate-950' : 'bg-slate-700 text-slate-300'}`}>
                  {milestoneCount}
                </span>
              )}
            </button>
          ))}
        </div>
        {showTimeline ? (
          <div className="min-h-0 flex-1 p-4">{children}</div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-6 custom-scrollbar">
            {canViewTimelineCurrent && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 rounded-[40px] border border-slate-700 bg-slate-950/60 p-1">
                <button
                  type="button"
                  aria-pressed={!viewingCurrent}
                  onClick={() => onChangeNotesMode?.('original')}
                  className={`tt-kbd-focus rounded-[32px] px-3 py-1.5 text-[11px] font-bold transition-colors ${
                    !viewingCurrent
                      ? 'bg-slate-200 text-slate-950 shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  Ban đầu
                </button>
                <button
                  type="button"
                  aria-pressed={viewingCurrent}
                  disabled={!canViewTimelineCurrent}
                  onClick={() => onChangeNotesMode?.('current')}
                  title={
                    canViewTimelineCurrent && timelineCurrentLabel
                      ? `Lấy trạng thái mới nhất từ dòng thời gian: ${timelineCurrentLabel}`
                      : 'Dòng thời gian chưa có mốc nào để dựng trạng thái hiện tại'
                  }
                  className={`tt-kbd-focus rounded-[32px] px-3 py-1.5 text-[11px] font-bold transition-colors ${
                    viewingCurrent
                      ? 'bg-amber-500 text-slate-950 shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800'
                  } disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  Hiện tại
                </button>
              </div>
              {viewingCurrent && timelineCurrentLabel && (
                <span className="rounded-full border border-amber-700/40 bg-amber-950/25 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-amber-200">
                  {timelineCurrentLabel}
                </span>
              )}
              {viewingCurrent && (
                <button
                  type="button"
                  onClick={onEditCurrentMilestone}
                  className="tt-kbd-focus inline-flex items-center gap-2 rounded-[40px] border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-bold text-slate-300 hover:bg-slate-700"
                >
                  <Edit3 size={14} /> Sửa timeline
                </button>
              )}
            </div>}
            {alias && (
              <div className="mb-5 rounded-lg border border-indigo-800/50 bg-indigo-950/20 px-3 py-2 sm:px-4">
                <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-indigo-300">{fieldLabels.alias}</div>
                <div className="font-serif text-sm leading-relaxed text-indigo-100">{alias}</div>
              </div>
            )}
            <div className="mx-auto max-w-[88ch] break-words py-2">
              {holdMemberNotes ? (
              <p className="py-16 text-center font-serif text-sm italic text-slate-500">Đang mở ghi chép…</p>
            ) : notes.trim()
                ? (
                  <div className="font-serif prose prose-invert max-w-none min-h-[200px] animate-fade-in">
                    {renderEntityNotesMarkdown(
                      notes,
                      currentContextDirHandle,
                      entityMap,
                      linkRegex,
                      onNavigate,
                      parentEntity?.id || null,
                      readWikiLinkOptOuts(member),
                      { onOpenLocalImage: onOpenAvatar }
                    )}
                  </div>
                )
                : (
                  <p className="py-16 text-center font-serif text-sm italic text-slate-500">
                    Chưa có ghi chú chi tiết cho thẻ con này.
                  </p>
                )}
            </div>
          </div>
        )}

        <div className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-slate-800 bg-slate-900/70 px-5 py-3 sm:px-6">
          <button
            type="button"
            onClick={onOpenParentEntity}
            className="tt-kbd-focus flex h-10 items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-4 text-sm font-bold text-slate-300 transition-colors hover:border-violet-500/60 hover:text-violet-200"
          >
            <ExternalLink size={15} /> Mở thẻ cha
          </button>
          <button
            type="button"
            onClick={onClose}
            className="tt-kbd-focus h-10 rounded-lg px-4 text-sm font-bold text-slate-300 hover:bg-slate-800"
          >
            Đóng
          </button>
          {!showTimeline && onSaveNotes && (
            <button type="button" onClick={() => {
              const original = safeString(member.info);
              setDraft({ original, text: original });
            }} className="tt-kbd-focus flex h-10 items-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-bold text-white hover:bg-violet-600">
              <Edit3 size={15} /> {viewingCurrent ? 'Sửa ghi chép ban đầu' : 'Sửa ghi chép'}
            </button>
          )}
        </div>
        </>}
      </div>
    </div>
  );
}
