// Kiểm tra form tạo thẻ con trong khu cấu trúc hồ sơ.
// Đi qua giao diện và bước chuẩn hóa trước khi lưu.
// Chạy bằng Vitest cùng các kiểm thử hồ sơ con.
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AppEntityMembersPanel } from './AppEntityMembersPanel.jsx';
import { normalizeEntityMemberInput } from './lib/entityMembers.js';

afterEach(cleanup);

it('creates a trial with its own initial notes in one submission', () => {
  const save = vi.fn();
  const view = render(<AppEntityMembersPanel embedded scopeKey="trial-test"
    selectedEntity={{ id: 'parent', name: 'Thiên Kiếp' }} onSaveMember={save} />);
  fireEvent.click(view.getByRole('button', { name: 'Mới' }));
  fireEvent.change(view.getByRole('combobox', { name: 'Loại thẻ con' }), { target: { value: 'trial' } });
  fireEvent.change(view.getByLabelText('Tên'), { target: { value: 'Thử luyện' } });
  fireEvent.change(view.getByLabelText('Ghi chép ban đầu'), { target: { value: 'Gặp [[Diệp Lạc]]' } });
  fireEvent.click(view.getByRole('button', { name: 'Lưu thẻ con' }));
  expect(normalizeEntityMemberInput(save.mock.calls[0][0], { generateId: () => 'child' }))
    .toMatchObject({ name: 'Thử luyện', kind: 'trial', info: 'Gặp [[Diệp Lạc]]' });
});
