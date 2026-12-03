// Kiểm tra chiếu hồ sơ con sang snapshot và trạng thái Hiện tại lấy từ mốc mới nhất.
import { describe, expect, it } from 'vitest';
import { readMemberTimelineProfile } from './memberTimeline.js';

describe('readMemberTimelineProfile', () => {
  it('overlays the latest snapshots onto the child profile without mutating it', () => {
    const member = {
      id: 'child',
      name: 'Tiểu Bạch',
      role: 'Đệ tử',
      status: 'Nhập môn',
      alias: 'Bạch',
      avatar: 'goc.png',
      info: 'Ghi chép gốc',
      milestones: [
        {
          id: 'ms-1',
          chapter: 12,
          title: 'Nhập thanh',
          snapshot: { avatar: 'moi.png', dynamicData: { f_status: 'Luyện khí' } },
        },
        {
          id: 'ms-2',
          chapter: 27,
          title: 'Lên trưởng lão',
          event: 'Nhận chức.',
          snapshot: { dynamicData: { f_title: 'Trưởng lão', f_alias: 'Bạch tiên' } },
        },
      ],
    };

    const out = readMemberTimelineProfile(member);

    expect(out.hasTimelineCurrentView).toBe(true);
    expect(out.hasSnapshotOverlay).toBe(true);
    expect(out.latestMilestone?.id).toBe('ms-2');
    expect(out.label).toBe('Chương 27 · Lên trưởng lão');
    expect(out.role).toBe('Trưởng lão');
    expect(out.status).toBe('Luyện khí');
    expect(out.alias).toBe('Bạch tiên');
    expect(out.avatar).toBe('moi.png');
    expect(out.notes).toContain('Nhận chức.');
    expect(member.role).toBe('Đệ tử');
    expect(member.avatar).toBe('goc.png');
    expect(member.alias).toBe('Bạch');
  });

  it('keeps the original notes when the child has no milestone', () => {
    const out = readMemberTimelineProfile({ id: 'child', info: 'Ghi chép gốc', role: 'Đệ tử' });

    expect(out.hasTimelineCurrentView).toBe(false);
    expect(out.notes).toBe('Ghi chép gốc');
    expect(out.role).toBe('Đệ tử');
    expect(out.label).toBe('');
  });
});
