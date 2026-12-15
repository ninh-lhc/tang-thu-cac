// Đi từ hồ sơ wiki qua form timeline thật, kiểm tra lại đích wiki sau khi lưu.
// Dùng cùng patch theo shard như App để kiểm tra cách ly giữa các hồ sơ.
// Kiểm tra mốc cũ, thao tác bị từ chối và ghi chép Ban đầu.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AppModalMemberTimeline } from './AppModalMemberTimeline.jsx';
import { patchNovelData } from './lib/patchNovelData.js';
import { findEntityMemberInNovel } from './lib/entityMembers.js';
import { buildEntityLinkMap } from './lib/buildEntityLinkMap.js';
import { buildEntityNameLookup, resolveEntityLookup } from './lib/entityWikiLookup.js';

afterEach(cleanup);

function openMember(memberPatch = {}, milestoneId) {
  const sibling = { id: 'sibling', name: 'Kim Long', alias: 'Long Vương' };
  const parent = {
    id: 'parent', name: 'Thanh Sơn', milestones: [{ id: 'parent-ms', chapter: 4 }],
    members: [{ id: 'child', name: 'Tiểu Bạch', info: 'Gặp [[Tiểu Bạch]].', ...memberPatch }, sibling],
  };
  const ref = { current: { id: 'novel', data: { a: { b: { entities: [parent] } } } } };
  const dest = { lonId: 'a', nhoId: 'b', entityId: parent.id, memberId: 'child' };
  if (milestoneId) dest.milestoneId = milestoneId;
  const showToast = vi.fn();
  const onNavigate = vi.fn();
  let view;
  function screen() {
    return <AppModalMemberTimeline profile={findEntityMemberInNovel(ref.current, dest)}
      novelId="novel" activeNovelDataRef={ref} entityMap={buildEntityLinkMap(ref.current)} onNavigate={onNavigate}
      editorProps={{ showToast, defaultChapterWhenNew: '12' }}
      updateActiveNovelData={(patch) => {
        ref.current = patchNovelData(ref.current, patch);
        view.rerender(screen());
        return true;
      }} />;
  }
  view = render(screen());
  const click = (name) => fireEvent.click(view.getByRole('button', { name }));
  const change = (element, value) => fireEvent.change(element, { target: { value } });
  const eventField = () => view.getByTestId('modal-milestone-root').querySelector('#milestone-event-editor');
  const member = () => findEntityMemberInNovel(ref.current, dest).member;
  if (!milestoneId) click('Dòng thời gian');
  return { view, click, change, eventField, member, ref, dest, showToast, onNavigate, parent, sibling };
}

describe('timeline của hồ sơ con', () => {
  it('opens the requested event directly from a library search destination', () => {
    const { view } = openMember({ milestones: [
      { id: 'early', chapter: 2, title: 'Mốc cần tìm', event: 'Đã chọn đúng mốc.' },
      { id: 'latest', chapter: 12, title: 'Mốc mới nhất', event: 'Sự kiện khác.' },
    ] }, 'early');
    expect(view.getByRole('heading', { name: 'Mốc cần tìm' })).toBeTruthy();
  });
  it('keeps a rejected draft, preserves both wiki names and selects the saved milestone', () => {
    const { click, change, view, eventField, member, ref, dest, showToast, onNavigate, parent, sibling } = openMember();
    click('Thêm mốc');
    change(eventField(), 'Đột phá');
    const rename = view.getByPlaceholderText('VD: Tháp Phượng Hoàng');
    change(rename, sibling.alias);
    click('Lưu');
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('Kim Long'), 'warning');
    expect(member().milestones).toBeUndefined();
    expect(eventField().value).toBe('Đột phá');
    change(rename, 'Bạch Hổ');
    click('Lưu');
    expect(member()).toMatchObject({
      id: 'child', name: 'Bạch Hổ', alias: 'Tiểu Bạch', info: 'Gặp [[Tiểu Bạch]].',
      milestones: [{ chapter: 12, event: 'Đột phá' }],
    });
    const saved = JSON.parse(JSON.stringify(ref.current));
    const lookup = buildEntityNameLookup(buildEntityLinkMap(saved));
    for (const name of ['Tiểu Bạch', 'Bạch Hổ']) {
      expect(resolveEntityLookup(lookup, name)?.dest).toEqual(dest);
    }
    expect(findEntityMemberInNovel(ref.current, dest).parentEntity.milestones).toBe(parent.milestones);
    expect(findEntityMemberInNovel(ref.current, dest).parentEntity.members[1]).toBe(sibling);
    fireEvent.click(view.getByTitle('Xóa mốc thời gian này'));
    click('Xác nhận');
    expect(member().milestones).toHaveLength(1);
    click('Ghi chép');
    fireEvent.click(view.getByRole('button', { name: 'Tiểu Bạch' }));
    expect(onNavigate).toHaveBeenCalledWith(dest);
  });

  it('edits, promotes and deletes a regular milestone while archiving the original notes', () => {
    const { click, change, view, eventField, member } = openMember();
    click('Thêm mốc');
    change(eventField(), 'Nội dung mới');
    click('Lưu');
    fireEvent.click(view.getByTitle('Sửa lại nội dung'));
    change(eventField(), 'Gặp lại đồng môn.');
    click('Lưu cập nhật');
    expect(member().milestones[0].event).toBe('Gặp lại đồng môn.');
    click('Đặt làm Ban đầu');
    click('Xác nhận');
    expect(member().info).toContain('Gặp lại đồng môn.');
    expect(member().milestones[0]).toMatchObject({ chapter: 0, event: 'Gặp [[Tiểu Bạch]].' });
    click('Dòng thời gian');
    fireEvent.click(view.getByTitle('Xóa mốc thời gian này'));
    click('Xác nhận');
    expect(member().milestones).toHaveLength(1);
    expect(member().profileBaseline).toBeUndefined();
  });

  it('hides Hiện tại until the child has a milestone', () => {
    const { click, view } = openMember();
    click('Ghi chép');
    expect(view.queryByRole('button', { name: 'Hiện tại' })).toBeNull();
  });

  it('edits only the opened child and renders level four headings after saving', () => {
    const { click, view, change, member, ref, sibling } = openMember({ kind: 'trial' });
    click('Ghi chép');
    click('Sửa ghi chép');
    const editor = view.getByLabelText('Ghi chép ban đầu');
    expect(editor.value).toBe('Gặp [[Tiểu Bạch]].');
    change(editor, '#### Điều kiện\nGặp [[Kim Long]].');
    fireEvent.keyDown(editor, { key: 's', ctrlKey: true });
    expect(view.getByRole('heading', { level: 4, name: 'Điều kiện' })).toBeTruthy();
    expect(member()).toMatchObject({ kind: 'trial', info: '#### Điều kiện\nGặp [[Kim Long]].' });
    const parent = ref.current.data.a.b.entities[0];
    expect(parent.info).toBeUndefined();
    expect(parent.members[1]).toEqual(sibling);
  });

  it('shows the latest milestone on Ghi chép and opens that milestone to edit', () => {
    const { click, view, eventField } = openMember({
      role: 'Đệ tử',
      status: 'Nhập môn',
      alias: 'Bạch',
      milestones: [{
        id: 'ms-1',
        chapter: 20,
        title: 'Đột phá',
        event: 'Phá cảnh.',
        snapshot: {
          avatar: 'https://example.com/a.png',
          dynamicData: { f_title: 'Trưởng lão', f_status: 'Kim đan', f_alias: 'Bạch tiên' },
        },
      }],
    });
    click('Ghi chép');
    expect(view.getByText('Đệ tử')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Hiện tại' }).hasAttribute('disabled')).toBe(false);
    click('Hiện tại');
    expect(view.getByText('Trưởng lão')).toBeTruthy();
    expect(view.getByText('Kim đan')).toBeTruthy();
    expect(view.getByText('Bạch tiên')).toBeTruthy();
    expect(view.getByText('Phá cảnh.')).toBeTruthy();
    expect(view.getByText('Chương 20 · Đột phá')).toBeTruthy();
    click('Sửa timeline');
    expect(eventField().value).toBe('Phá cảnh.');
  });
});
