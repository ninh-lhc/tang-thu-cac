import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppGameCardPanel } from './AppGameCardPanel.jsx';

afterEach(() => cleanup());

function Harness({ failSave = false }) {
  const [message, setMessage] = useState('');
  const [group, setGroup] = useState({
    id: 'grp_1',
    label: 'Nhân vật',
    fieldsTemplate: [{ id: 'f_cost', label: 'Cost', valueType: 'number' }],
    cards: [
      {
        id: 'card_1',
        groupId: 'grp_1',
        name: 'Lan',
        notes: '[[Thủy Văn]]',
        tags: ['hoa'],
        dynamicData: { f_cost: 5, f_old: 'giữ' },
        levels: [{ id: 'lvl_1', label: 'Cấp 1', stats: { atk: 1 } }],
      },
    ],
  });

  return (
    <div>
      <p data-testid="game-connection-message">{message}</p>
      <AppGameCardPanel
        group={group}
        busy={false}
        onCreate={async (payload) => {
          if (failSave) {
            setMessage('Không ghi được thẻ.');
            return { ok: false, error: new Error('Không ghi được thẻ.') };
          }
          const card = {
            id: 'card_new',
            name: payload.name,
            notes: payload.notes,
            tags: [],
            dynamicData: payload.dynamicData,
            levels: payload.levels,
          };
          setGroup({ ...group, cards: [...group.cards, card] });
          setMessage('');
          return { ok: true, card };
        }}
        onUpdate={async (cardId, payload) => {
          setGroup({
            ...group,
            cards: group.cards.map((card) =>
              card.id === cardId ? { ...card, name: payload.name, notes: payload.notes, levels: payload.levels } : card
            ),
          });
          return { ok: true, card: { id: cardId } };
        }}
        onDelete={async (cardId) => {
          setGroup({ ...group, cards: group.cards.filter((card) => card.id !== cardId) });
          return { ok: true };
        }}
        onSaveFields={async (fieldsTemplate) => {
          setGroup({ ...group, fieldsTemplate });
          return { ok: true };
        }}
        onAttachImage={async () => {
          setMessage('Không ghi được ảnh.');
          return { ok: false, error: new Error('Không ghi được ảnh.') };
        }}
        onDetachImage={async () => ({ ok: true })}
        resolveImage={async () => ({ ok: true, url: 'blob:game-image' })}
      />
    </div>
  );
}

describe('AppGameCardPanel', () => {
  it('opens, edits, and deletes a card', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<Harness />);
    await user.click(screen.getByTestId('game-card-open-card_1'));
    expect(screen.getByTestId('game-card-detail').textContent).toContain('[[Thủy Văn]]');
    await user.click(screen.getByTestId('game-card-edit'));
    const name = screen.getByTestId('game-card-name');
    await user.clear(name);
    await user.type(name, 'Lan Hỏa');
    await user.click(screen.getByTestId('game-card-save'));
    expect(screen.getByTestId('game-card-detail').textContent).toContain('Lan Hỏa');
    await user.click(screen.getByTestId('game-card-detail-close'));
    expect(screen.getByTestId('game-card-open-card_1').textContent).toContain('Lan Hỏa');
    await user.click(screen.getByTestId('game-card-open-card_1'));
    await user.click(screen.getByTestId('game-card-delete'));
    expect(screen.queryByTestId('game-card-open-card_1')).toBeNull();
  });

  it('keeps collection summary free of advanced panels until a card is opened', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByTestId('game-card-list')).toBeTruthy();
    expect(screen.queryByTestId('game-card-detail')).toBeNull();
    expect(screen.queryByTestId('game-card-records')).toBeNull();
    expect(screen.queryByTestId('game-card-lookup')).toBeNull();
    expect(screen.queryByTestId('game-detail-levels')).toBeNull();
    await user.click(screen.getByTestId('game-card-open-card_1'));
    expect(screen.getByTestId('game-card-detail')).toBeTruthy();
    expect(screen.getByTestId('game-card-records')).toBeTruthy();
    expect(screen.getByTestId('game-detail-levels')).toBeTruthy();
    expect(screen.getByTestId('game-card-lookup')).toBeTruthy();
    expect(screen.queryByTestId('game-card-list')).toBeNull();
  });

  it('shows only cards for the selected group by default', () => {
    function TwoGroupHarness() {
      const [group] = useState({
        id: 'grp_1',
        label: 'Nhân vật',
        fieldsTemplate: [],
        cards: [{ id: 'card_1', groupId: 'grp_1', name: 'Lan', tags: [], dynamicData: {}, levels: [] }],
      });
      return (
        <AppGameCardPanel
          group={group}
          groups={[
            group,
            {
              id: 'grp_2',
              label: 'Công trình',
              cards: [{ id: 'card_2', groupId: 'grp_2', name: 'Tháp', tags: [], dynamicData: {}, levels: [] }],
            },
          ]}
          gameCards={[
            { id: 'card_1', groupId: 'grp_1', name: 'Lan', tags: [], dynamicData: {}, levels: [] },
            { id: 'card_2', groupId: 'grp_2', name: 'Tháp', tags: [], dynamicData: {}, levels: [] },
          ]}
          busy={false}
          onCreate={async () => ({ ok: true })}
          onUpdate={async () => ({ ok: true })}
          onDelete={async () => ({ ok: true })}
          onSaveFields={async () => ({ ok: true })}
        />
      );
    }
    render(<TwoGroupHarness />);
    expect(screen.getByTestId('game-card-open-card_1')).toBeTruthy();
    expect(screen.queryByTestId('game-card-open-card_2')).toBeNull();
    expect(screen.getByTestId('game-filter-group').value).toBe('grp_1');
  });

  it('shows a save error and keeps the form when create fails', async () => {
    const user = userEvent.setup();
    render(<Harness failSave />);
    await user.click(screen.getByTestId('game-card-create'));
    await user.type(screen.getByTestId('game-card-name'), 'Mới');
    await user.click(screen.getByTestId('game-card-save'));
    expect(screen.getByTestId('game-connection-message').textContent).toMatch(/Không ghi được/);
    expect(screen.getByTestId('game-card-form')).toBeTruthy();
  });

  it('opens a resolved wiki card and does not execute note markup', async () => {
    const user = userEvent.setup();
    const notes = 'Xem [[Thủy Văn]] <script>alert(1)</script>';
    function WikiHarness() {
      const [group] = useState({
        id: 'grp_1',
        label: 'Nhân vật',
        fieldsTemplate: [],
        cards: [
          { id: 'card_1', groupId: 'grp_1', name: 'Lan', notes, tags: [], dynamicData: {}, levels: [], aliases: [] },
          {
            id: 'card_2',
            groupId: 'grp_1',
            name: 'Thủy Văn',
            notes: 'đích',
            tags: [],
            dynamicData: {},
            levels: [],
            aliases: ['Van'],
          },
        ],
      });
      return (
        <AppGameCardPanel
          group={group}
          gameCards={group.cards}
          busy={false}
          onCreate={async () => ({ ok: true })}
          onUpdate={async () => ({ ok: true })}
          onDelete={async () => ({ ok: true })}
          onSaveFields={async () => ({ ok: true })}
        />
      );
    }
    const { container } = render(<WikiHarness />);
    await user.click(screen.getByTestId('game-card-open-card_1'));
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByTestId('game-card-notes-view').textContent).toContain('<script>alert(1)</script>');
    await user.click(screen.getByTestId('game-wiki-link-card_2'));
    expect(screen.getByTestId('game-card-detail').textContent).toContain('đích');
    await user.click(screen.getByTestId('game-card-detail-close'));
    await user.click(screen.getByTestId('game-card-open-card_1'));
    await user.click(screen.getByTestId('game-card-edit'));
    expect(screen.getByTestId('game-card-notes').value).toBe(notes);
  });

  it('records progress, a build and an upgrade on the open card', async () => {
    const user = userEvent.setup();
    function RecordsHarness() {
      const [group, setGroup] = useState({
        id: 'grp_1',
        label: 'Công trình',
        fieldsTemplate: [],
        cards: [
          {
            id: 'card_1',
            groupId: 'grp_1',
            name: 'Cung',
            notes: '',
            tags: [],
            dynamicData: {},
            levels: [{ id: 'lv1', label: 'Tham chiếu', stats: { dps: 10 } }],
            builds: [],
            progress: { current: '', target: '', note: '' },
            upgradeHistory: [],
          },
        ],
      });
      const replace = (cardId, patch) => {
        const cards = group.cards.map((card) => (card.id === cardId ? { ...card, ...patch } : card));
        setGroup({ ...group, cards });
        return { ok: true, card: cards.find((card) => card.id === cardId) };
      };
      return (
        <AppGameCardPanel
          group={group}
          gameCards={group.cards}
          busy={false}
          onCreate={async () => ({ ok: true })}
          onUpdate={async () => ({ ok: true })}
          onDelete={async () => ({ ok: true })}
          onSaveFields={async () => ({ ok: true })}
          onSaveProgress={async (cardId, patch) => replace(cardId, { progress: patch })}
          onSaveBuild={async (cardId, build) =>
            replace(cardId, {
              builds: [
                ...group.cards[0].builds,
                { id: 'bld_1', name: build.name, description: build.description, entries: build.entries },
              ],
            })
          }
          onDeleteBuild={async () => ({ ok: true })}
          onAppendUpgrade={async (cardId, event) =>
            replace(cardId, {
              upgradeHistory: [{ id: 'upg_1', ...event }],
            })
          }
          onUpdateUpgrade={async () => ({ ok: true })}
          onDeleteUpgrade={async () => ({ ok: true })}
        />
      );
    }
    render(<RecordsHarness />);
    await user.click(screen.getByTestId('game-card-open-card_1'));
    expect(screen.getByTestId('game-progress-empty')).toBeTruthy();
    expect(screen.getByTestId('game-build-empty')).toBeTruthy();
    expect(screen.getByTestId('game-upgrade-empty')).toBeTruthy();
    expect(screen.getByTestId('game-card-detail').textContent).toContain('Tham chiếu');

    await user.type(screen.getByTestId('game-progress-current'), 'cấp 4');
    await user.click(screen.getByTestId('game-progress-save'));
    expect(screen.queryByTestId('game-progress-empty')).toBeNull();
    expect(screen.getByTestId('game-progress-current').value).toBe('cấp 4');

    await user.click(screen.getByTestId('game-build-create'));
    await user.type(screen.getByTestId('game-build-name'), 'War');
    await user.type(screen.getByTestId('game-build-entries'), 'troop=Rồng');
    await user.click(screen.getByTestId('game-build-save'));
    expect(screen.getByTestId('game-build-bld_1').textContent).toContain('War');
    expect(screen.getByTestId('game-build-bld_1').textContent).toContain('Rồng');

    await user.click(screen.getByTestId('game-upgrade-create'));
    await user.type(screen.getByTestId('game-upgrade-from'), '3');
    await user.type(screen.getByTestId('game-upgrade-to'), '4');
    await user.type(screen.getByTestId('game-upgrade-note'), 'xong');
    await user.click(screen.getByTestId('game-upgrade-save'));
    expect(screen.getByTestId('game-upgrade-upg_1').textContent).toContain('3 → 4');
    expect(screen.getByTestId('game-upgrade-upg_1').textContent).toContain('xong');
    expect(screen.getByTestId('game-card-detail').textContent).toContain('Tham chiếu');
  });

  it('filters the list and keeps the query after closing detail', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByTestId('game-card-search'), 'zzz');
    expect(screen.getByTestId('game-search-empty')).toBeTruthy();
    await user.selectOptions(screen.getByTestId('game-filter-image'), 'with');
    await user.click(screen.getByTestId('game-search-clear'));
    expect(screen.getByTestId('game-card-search').value).toBe('');
    expect(screen.getByTestId('game-filter-image').value).toBe('any');
    expect(screen.getByTestId('game-card-open-card_1')).toBeTruthy();
    await user.type(screen.getByTestId('game-card-search'), 'lan');
    await user.selectOptions(screen.getByTestId('game-filter-tag'), 'hoa');
    await user.click(screen.getByTestId('game-card-open-card_1'));
    await user.click(screen.getByTestId('game-card-detail-close'));
    expect(screen.getByTestId('game-card-search').value).toBe('lan');
    expect(screen.getByTestId('game-filter-tag').value).toBe('hoa');
    expect(screen.queryByTestId('game-card-detail')).toBeNull();
  });

  it('shows an image save error from the file input', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByTestId('game-card-open-card_1'));
    const file = new File([Uint8Array.from([1, 2, 3, 4])], 'lan.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('game-avatar-file'), file);
    expect(screen.getByTestId('game-connection-message').textContent).toMatch(/Không ghi được ảnh/);
  });
});
