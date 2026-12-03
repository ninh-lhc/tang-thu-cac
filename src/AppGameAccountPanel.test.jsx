import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppGameAccountPanel } from './AppGameAccountPanel.jsx';

afterEach(() => cleanup());

describe('AppGameAccountPanel', () => {
  it('saves basics, a requirement and an account upgrade from empty states', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [profile, setProfile] = useState({
        basics: {},
        nextRequirements: [],
        upgradeHistory: [],
      });
      return (
        <AppGameAccountPanel
          profile={profile}
          busy={false}
          onSaveBasics={async (basics) => {
            const next = { ...profile, basics };
            setProfile(next);
            return { ok: true, accountProfile: next };
          }}
          onSaveRequirement={async (requirement) => {
            const next = {
              ...profile,
              nextRequirements: [
                ...profile.nextRequirements,
                {
                  id: 'req_1',
                  label: requirement.label,
                  note: requirement.note || '',
                  met: Boolean(requirement.met),
                },
              ],
            };
            setProfile(next);
            return { ok: true, accountProfile: next };
          }}
          onDeleteRequirement={async () => ({ ok: true })}
          onAppendUpgrade={async (event) => {
            const next = {
              ...profile,
              upgradeHistory: [{ id: 'aup_1', ...event }],
            };
            setProfile(next);
            return { ok: true, accountProfile: next };
          }}
          onUpdateUpgrade={async () => ({ ok: true })}
          onDeleteUpgrade={async () => ({ ok: true })}
        />
      );
    }

    render(<Harness />);
    expect(screen.getByTestId('game-account-basics-empty')).toBeTruthy();
    expect(screen.getByTestId('game-account-requirements-empty')).toBeTruthy();
    expect(screen.getByTestId('game-account-upgrades-empty')).toBeTruthy();

    await user.type(screen.getByTestId('game-account-basics-input'), 'townHall=12');
    await user.click(screen.getByTestId('game-account-basics-save'));
    expect(screen.queryByTestId('game-account-basics-empty')).toBeNull();
    expect(screen.getByTestId('game-account-basics-input').value).toContain('townHall=12');

    await user.click(screen.getByTestId('game-account-requirement-create'));
    await user.type(screen.getByTestId('game-account-requirement-label'), 'Mở tường 12');
    await user.click(screen.getByTestId('game-account-requirement-save'));
    expect(screen.getByTestId('game-account-requirement-req_1').textContent).toContain('Mở tường 12');

    await user.click(screen.getByTestId('game-account-upgrade-create'));
    await user.type(screen.getByTestId('game-account-upgrade-from'), '11');
    await user.type(screen.getByTestId('game-account-upgrade-to'), '12');
    await user.type(screen.getByTestId('game-account-upgrade-note'), 'nâng căn cứ');
    await user.click(screen.getByTestId('game-account-upgrade-save'));
    expect(screen.getByTestId('game-account-upgrade-aup_1').textContent).toContain('11 → 12');
    expect(screen.getByTestId('game-account-upgrade-aup_1').textContent).toContain('nâng căn cứ');
  });

  it('asks before deleting a requirement', async () => {
    const user = userEvent.setup();
    const onDeleteRequirement = vi.fn(async () => ({ ok: true }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(
      <AppGameAccountPanel
        profile={{
          basics: {},
          nextRequirements: [{ id: 'req_1', label: 'Lab 10', note: '', met: false }],
          upgradeHistory: [],
        }}
        busy={false}
        onSaveBasics={async () => ({ ok: true })}
        onSaveRequirement={async () => ({ ok: true })}
        onDeleteRequirement={onDeleteRequirement}
        onAppendUpgrade={async () => ({ ok: true })}
        onUpdateUpgrade={async () => ({ ok: true })}
        onDeleteUpgrade={async () => ({ ok: true })}
      />
    );
    await user.click(screen.getByTestId('game-account-requirement-delete-req_1'));
    expect(onDeleteRequirement).toHaveBeenCalledWith('req_1');
  });
});
