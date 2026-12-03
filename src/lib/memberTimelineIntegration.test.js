// Kiểm tra dữ liệu timeline qua các đường đọc dùng bởi thư viện và giao diện hồ sơ.
// Hai thẻ con cố ý dùng cùng tên và nội dung để kiểm tra đích điều hướng.
// Dùng cả dữ liệu không có timeline để bao phủ các hồ sơ cũ.
import { expect, it } from 'vitest';
import { buildNovelSearchIndex, countEntitiesInNovel, dedupeDeepSearchResults, searchNovelData, searchNovelIndex } from '../deepSearchCore.js';
import { findEntityMemberInNovel, mergeEntityMemberUpdate } from './entityMembers.js';
import { readMilestoneIdentity } from './timelineMilestone.js';
import { buildEntityLinkMap } from './buildEntityLinkMap.js';
import { buildEntityNameLookup, resolveEntityLookup } from './entityWikiLookup.js';

it('counts and opens each matching child milestone in both search paths', () => {
  const members = ['a', 'b'].map((id) => ({ id, name: 'Đệ tử', milestones: [{ id: 'ms', chapter: 12, event: 'Đột phá' }] }));
  const novel = { id: 'n', tabsConfig: [{ id: 'lon', subTabs: [{ id: 'sub', viewType: 'collection-track' }] }],
    data: { lon: { sub: { entities: [{ id: 'cha', members, milestones: [{}] }, { id: 'legacy' }] } } } };
  expect(countEntitiesInNovel(novel)).toMatchObject({ entities: 2, milestones: 3, byTab: [{ milestones: 3 }] });
  const direct = [], indexed = [];
  searchNovelData(novel, 'dot pha', direct);
  searchNovelIndex(buildNovelSearchIndex(novel), 'dot pha', indexed);
  expect(indexed).toEqual(direct);
  expect(dedupeDeepSearchResults([...indexed, ...direct])).toHaveLength(2);
  indexed.forEach((hit, index) => {
    const profile = findEntityMemberInNovel(novel, { ...hit, lonId: hit.tabLonId, nhoId: hit.tabNhoId });
    expect(profile.member).toBe(members[index]);
    expect(profile.initialMilestoneId).toBe('ms');
  });
});

it('keeps both wiki destinations after a direct rename and retires explicitly removed aliases', () => {
  const member = mergeEntityMemberUpdate({ id: 'm', name: 'Tiểu Bạch', alias: 'Biệt Danh' }, { name: 'Bạch Hổ', alias: '' });
  const novel = { data: { lon: { sub: { entities: [{ id: 'cha', members: [member] }] } } } };
  const lookup = buildEntityNameLookup(buildEntityLinkMap(novel));
  for (const name of ['Tiểu Bạch', 'Bạch Hổ']) expect(resolveEntityLookup(lookup, name)?.dest?.memberId).toBe('m');
  expect(member.wikiRetiredAliases).toContain('Biệt Danh');
});

it('uses the period name and the most recent preceding portrait', () => {
  const entity = { name: 'Bạch Hổ', avatar: 'gốc', renameHistory: [{ chapter: 50, oldName: 'Tiểu Bạch', newName: 'Bạch Hổ' }] };
  const rows = [{ chapter: 1 }, { chapter: 10, snapshot: { avatar: 'ảnh cũ' } }, { chapter: 20 }, { chapter: 50 }];
  expect(readMilestoneIdentity(entity, rows, 0)).toEqual({ name: 'Tiểu Bạch', avatar: 'gốc' });
  expect(readMilestoneIdentity(entity, rows, 2)).toEqual({ name: 'Tiểu Bạch', avatar: 'ảnh cũ' });
  expect(readMilestoneIdentity(entity, rows, 3)).toEqual({ name: 'Bạch Hổ', avatar: 'ảnh cũ' });
});
