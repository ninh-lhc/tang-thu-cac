// Ánh xạ hồ sơ con sang snapshot timeline, và dựng trạng thái Hiện tại như thẻ cha.
// Cửa sổ hồ sơ con dùng khi lưu mốc, đặt Ban đầu, hoặc xem ghi chép theo mốc mới nhất.
// Không ghi ngược vào member; bí danh cũ vẫn được giữ khi snapshot đổi tên gọi.
import { safeString } from '../MasterUtils.jsx';
import { buildTimelineCurrentNotesText, buildTimelineCurrentProfileView } from '../appCollectionTimelineProfile.js';
import { promoteMilestoneToBaseline } from './promoteMilestoneToBaseline.js';
import { mergeAliasText } from './entityNameIdentity.js';
import { reconcileRetiredWikiAliases, splitWikiAliasNames } from './retiredWikiAliases.js';

export const memberTimelineFields = { f_title: 'role', f_status: 'status', f_alias: 'alias' };

export const memberAliasAccess = {
  read: (member) => member.alias || '',
  write: (member, value) => { member.alias = value; },
};

/** Chiếu role/status/alias/avatar của thẻ con sang dynamicData mà timeline thẻ cha đang đọc. */
export function projectMemberForTimeline(member) {
  if (!member || typeof member !== 'object') return member || null;
  return {
    ...member,
    title: safeString(member.role),
    status: safeString(member.status),
    avatar: safeString(member.avatar),
    dynamicData: {
      f_title: safeString(member.role),
      f_status: safeString(member.status),
      f_alias: safeString(member.alias),
    },
  };
}

export function formatMemberTimelineLabel(milestone) {
  if (!milestone) return '';
  const chapter = safeString(milestone.chapter).trim();
  const title = safeString(milestone.title).trim();
  if (chapter && title) return `Chương ${chapter} · ${title}`;
  if (chapter) return `Chương ${chapter}`;
  return title;
}

/** Trạng thái mới nhất của thẻ con: hồ sơ chồng từ snapshot và ghi chép lấy từ mốc cuối. */
export function readMemberTimelineProfile(member) {
  const projected = projectMemberForTimeline(member);
  const view = buildTimelineCurrentProfileView(projected);
  const entity = view.entity || projected || {};
  const dyn = entity.dynamicData && typeof entity.dynamicData === 'object' ? entity.dynamicData : {};
  return {
    hasTimelineCurrentView: view.hasTimelineCurrentView,
    hasSnapshotOverlay: view.hasSnapshotOverlay,
    latestMilestone: view.latestMilestone,
    label: formatMemberTimelineLabel(view.latestMilestone),
    name: safeString(entity.name),
    role: safeString(dyn.f_title || entity.title || entity.role),
    status: safeString(dyn.f_status || entity.status),
    alias: safeString(dyn.f_alias || entity.alias),
    avatar: safeString(entity.avatar),
    notes: view.hasTimelineCurrentView
      ? buildTimelineCurrentNotesText(projected)
      : safeString(member?.info),
  };
}

export function promoteMemberMilestone(member, id, generateId) {
  const dynamicData = Object.fromEntries(Object.entries(memberTimelineFields).map(([field, key]) => [field, member[key] || '']));
  const next = { ...member, dynamicData };
  const result = promoteMilestoneToBaseline(next, id, { generateId });
  if (!result.changed) return { error: 'Không thể đặt mốc này làm ghi chép ban đầu.' };
  for (const [field, key] of Object.entries(memberTimelineFields)) next[key] = dynamicData[field];
  if (next.alias !== member.alias) {
    const previousAliases = new Set(splitWikiAliasNames(member.alias));
    for (const row of member.renameHistory || []) {
      if (previousAliases.has(row.oldName)) next.alias = mergeAliasText(next.alias, row.oldName);
    }
    next.wikiRetiredAliases = reconcileRetiredWikiAliases(member.alias, next.alias, member.wikiRetiredAliases);
  }
  delete next.dynamicData;
  delete next.rawText;
  return { member: next };
}
