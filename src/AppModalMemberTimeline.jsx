// Điều phối hồ sơ con, timeline và form mốc dùng chung với thẻ cha.
// Ghi chép có Ban đầu / Hiện tại; đích ghi là hồ sơ đang mở, kể cả khi xem thẻ cha khác.
// Mỗi lần lưu/hoàn tác chỉ thay một member trong shard chứa hồ sơ.
import React, { useMemo, useState } from 'react';
import { AppModalEntityMemberProfile } from './AppModalEntityMemberProfile.jsx';
import { AppEntityTimelinePanel } from './AppEntityTimelinePanel.jsx';
import { ModalConfirm, ModalMilestone } from './MasterComponents.jsx';
import { generateId, safeString, toDisplayTitleCase } from './MasterUtils.jsx';
import { milestoneHasAppliedRename, MILESTONE_RENAME_LOCKED_MESSAGE } from './lib/entityRename.js';
import { memberTimelineFields, memberAliasAccess, promoteMemberMilestone, readMemberTimelineProfile } from './lib/memberTimeline.js';
import { readMemberKind } from './lib/entityMemberKind.js';
import { saveTimelineMilestone } from './lib/timelineMilestone.js';
import { awaitNovelUpdateSync } from './lib/patchNovelData.js';

export function AppModalMemberTimeline({
  profile, novelId, activeNovelDataRef, updateActiveNovelData, setLightboxSrc, editorProps, ...profileProps
}) {
  const [showTimeline, setShowTimeline] = useState(Boolean(profile.initialMilestoneId));
  const [notesMode, setNotesMode] = useState('original');
  const [selectedId, setSelectedId] = useState(profile.initialMilestoneId || null);
  const [editing, setEditing] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const { member, lonId, nhoId, entityId, memberId, fieldLabels } = profile;
  const { showToast } = editorProps;
  const timelineProfile = useMemo(() => readMemberTimelineProfile(member), [member]);
  if (!timelineProfile.hasTimelineCurrentView && notesMode === 'current') setNotesMode('original');
  const activeNotesMode = timelineProfile.hasTimelineCurrentView ? notesMode : 'original';
  const viewingCurrent = activeNotesMode === 'current';
  const shownProfile = viewingCurrent
    ? timelineProfile
    : {
        role: safeString(member.role),
        status: safeString(member.status),
        alias: safeString(member.alias),
        avatar: safeString(member.avatar),
        notes: safeString(member.info),
      };
  const tabConfig = {
    label: profile.panelTitle,
    autoListOutlineFieldId: '__off__',
    fieldsTemplate: Object.entries(memberTimelineFields).map(([id, key]) => ({ id, label: fieldLabels[key] })),
  };

  function commit(change, message, withUndo = true) {
    const novel = activeNovelDataRef.current;
    if (!novel || novel.id !== novelId) return false;
    let before, after, error;
    const outcome = updateActiveNovelData({
      lonId, nhoId, entityId,
      updater(parent) {
        const index = parent.members?.findIndex((row) => row?.id === memberId) ?? -1;
        if (index < 0) return parent;
        before = parent.members[index];
        const result = change(before, novel);
        error = result.error;
        if (error) return parent;
        after = result.member;
        const members = parent.members.slice();
        members[index] = after;
        return { ...parent, members };
      },
    });
    if (!after || outcome === false) {
      showToast(error || 'Không tìm thấy thẻ con để lưu.', 'warning');
      return false;
    }
    void awaitNovelUpdateSync(outcome).then(({ ok }) => {
      if (!ok) {
        showToast('Đã cập nhật trong ứng dụng nhưng chưa ghi được thay đổi xuống đĩa.', 'warning');
        return;
      }
      showToast(message, 'success', withUndo ? {
        undoLabel: 'Hoàn tác',
        onUndo: () => commit((current) => current === after
          ? { member: before }
          : { error: 'Thẻ con đã thay đổi sau lần lưu này.' }, 'Đã hoàn tác thay đổi.', false),
      } : null);
    });
    return true;
  }

  function save(form, snapshot) {
    const id = form.id || generateId('ms');
    const accepted = commit((current, novel) => {
      const next = { ...current };
      const result = saveTimelineMilestone(next, form, snapshot, {
        novel, dest: { entityId, memberId }, id,
        nextName: toDisplayTitleCase(form.nextEntityName), aliasAccess: memberAliasAccess,
      });
      return result.error ? result : { member: next };
    }, 'Đã lưu mốc của thẻ con.');
    if (accepted) setSelectedId(id);
    return accepted;
  }

  function openCurrentMilestone() {
    if (!timelineProfile.latestMilestone) return;
    setEditing(timelineProfile.latestMilestone);
    setEditorOpen(true);
  }

  function replace(next, message) {
    const ids = new Set(next.map((ms) => ms.id));
    const accepted = commit((current) => {
      if (current.milestones !== member.milestones) return { error: 'Dòng thời gian đã thay đổi. Hãy chọn lại mốc.' };
      if (current.milestones?.some((ms) => !ids.has(ms.id) && milestoneHasAppliedRename(current, ms))) {
        return { error: MILESTONE_RENAME_LOCKED_MESSAGE };
      }
      const updated = { ...current, milestones: next };
      if (updated.profileBaseline && !ids.has(updated.profileBaseline.milestoneId)) delete updated.profileBaseline;
      return { member: updated };
    }, message);
    if (accepted && !ids.has(selectedId)) setSelectedId(null);
  }

  if (editorOpen || confirm) {
    return (
      <div onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation();
          setEditorOpen(false);
          setConfirm(null);
        }
      }}>
        {editorOpen ? (
          <ModalMilestone {...editorProps}
            isOpen onClose={() => setEditorOpen(false)} onSave={save} initialData={editing}
            lockChapterAfterRename={milestoneHasAppliedRename(member, editing)}
            tabConfig={tabConfig} snapshotFields={tabConfig.fieldsTemplate} parentLabel={profile.panelTitle}
            parentTabId={readMemberKind(member) === 'person' ? 'nhan-vat' : undefined}
            entityMap={profileProps.entityMap} dirHandle={profileProps.currentContextDirHandle}
          />
        ) : <ModalConfirm isOpen {...confirm} onClose={() => setConfirm(null)} />}
      </div>
    );
  }

  return (
    <AppModalEntityMemberProfile {...profileProps} profile={profile}
      onSaveNotes={(info, original) => commit(current =>
        safeString(current.info) === original
          ? { member: { ...current, info, updatedAt: Date.now() } }
          : { error: 'Ghi chép đã thay đổi. Hãy sao chép bản nháp trước khi mở lại.' },
      'Đã lưu ghi chép thẻ con.')}
      showTimeline={showTimeline} setShowTimeline={setShowTimeline}
      notesMode={activeNotesMode} onChangeNotesMode={setNotesMode}
      canViewTimelineCurrent={timelineProfile.hasTimelineCurrentView}
      timelineCurrentLabel={timelineProfile.label}
      onEditCurrentMilestone={openCurrentMilestone}
      shownProfile={shownProfile}
      onOpenAvatar={setLightboxSrc}>
      {showTimeline && (
        <AppEntityTimelinePanel
          collectionSubTab="timeline" selectedEntity={member} wikiContextEntityId={entityId}
          selectedMilestoneId={selectedId} setSelectedMilestoneId={setSelectedId}
          currentTabConfig={tabConfig} entityMap={profileProps.entityMap}
          globalLinkRegex={profileProps.linkRegex} onNavigate={profileProps.onNavigate}
          currentContextDirHandle={profileProps.currentContextDirHandle} setLightboxSrc={setLightboxSrc}
          getFieldValue={(field, row) => row[memberTimelineFields[field]]}
          setEditingMilestoneData={setEditing} setIsMilestoneModalOpen={setEditorOpen}
          handleReplaceMilestones={replace}
          handleDeleteMilestone={(id) => setConfirm({
            title: 'Xóa mốc thời gian', message: 'Xóa mốc đã chọn khỏi dòng thời gian của thẻ con?',
            onConfirm: () => replace(member.milestones.filter((ms) => ms.id !== id), 'Đã xóa mốc của thẻ con.'),
          })}
          handlePromoteMilestoneToBaseline={(id) => setConfirm({
            title: 'Đặt làm ghi chép ban đầu',
            message: 'Dùng nội dung và hồ sơ của mốc này làm Ban đầu cho thẻ con? Ghi chép ban đầu gốc được lưu ở chương 0 nếu có.',
            onConfirm: () => {
              const accepted = commit((current) => promoteMemberMilestone(current, id, generateId), 'Đã cập nhật ghi chép ban đầu của thẻ con.');
              if (accepted) {
                setShowTimeline(false);
                setNotesMode('original');
              }
            },
          })}
        />
      )}
    </AppModalEntityMemberProfile>
  );
}
