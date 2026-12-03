// Lưu một mốc và áp đổi tên cho cả thẻ thật lẫn hồ sơ con.
// Caller cung cấp bản hồ sơ có thể sửa và cách đọc/ghi bí danh theo loại thẻ.
// Kiểm tra toàn bộ điều kiện trước khi thay đổi lịch sử hoặc tên.
import {
  applyEntityRename, entityNamesEquivalentForRename, formatEntityRenameCollisionMessage,
  milestoneHasAppliedRename, MILESTONE_RENAME_LOCKED_MESSAGE, validateEntityRename,
  validateMilestoneChapterEdit, validateTimelineRenameChapter,
} from './entityRename.js';

export function readMilestoneIdentity(entity, chronological, index) {
  const milestone = chronological[index];
  const history = (entity.renameHistory || []).filter((row) => Number.isFinite(row.chapter))
    .sort((a, b) => a.chapter - b.chapter);
  const name = history.findLast((row) => row.chapter <= milestone.chapter)?.newName
    || history[0]?.oldName || entity.name;
  const avatar = chronological.slice(0, index + 1).findLast((row) => row.snapshot?.avatar)?.snapshot.avatar
    || entity.avatar;
  return { name, avatar };
}

export function saveTimelineMilestone(entity, form, snapshot, { novel, dest, id, nextName, aliasAccess }) {
  const milestones = entity.milestones || [];
  const existing = form.id ? milestones.find((row) => row.id === form.id) : null;
  if (form.id && !existing) return { error: 'Mốc này không còn trong dòng thời gian.' };
  const chapter = Number.parseInt(form.chapter, 10);
  if (!Number.isFinite(chapter) || chapter < 0) return { error: 'Hãy nhập chương từ 0 trở lên.' };
  const chapterCheck = validateMilestoneChapterEdit(entity, existing, chapter);
  if (!chapterCheck.ok) return { error: chapterCheck.message };
  const locked = milestoneHasAppliedRename(entity, existing);
  const nextEntityName = String(form.nextEntityName || '').trim();
  if (locked && nextEntityName !== existing.nextEntityName) return { error: MILESTONE_RENAME_LOCKED_MESSAGE };
  // Sửa nội dung một mốc cũ không áp lại tên của mốc đó lên hồ sơ hiện tại.
  const rename = !locked && nextName && !entityNamesEquivalentForRename(entity.name, nextName);
  if (rename) {
    const validation = validateEntityRename(novel, dest, nextName);
    if (!validation.ok) return { error: validation.message || formatEntityRenameCollisionMessage(nextName, validation.collision) };
    const order = validateTimelineRenameChapter(entity, chapter, { excludeTimelineEventId: form.id });
    if (!order.ok) return { error: order.message };
  }
  const row = { ...existing, id, chapter, title: String(form.title || '').trim(), nextEntityName, event: form.event, snapshot };
  entity.milestones = (existing ? milestones.map((ms) => ms.id === id ? row : ms) : [...milestones, row])
    .sort((a, b) => a.chapter - b.chapter);
  const renamed = rename && applyEntityRename(entity, {
    newName: nextName, timelineEventId: id, chapter, reason: 'timeline', aliasAccess,
  });
  return { id, renamed };
}
