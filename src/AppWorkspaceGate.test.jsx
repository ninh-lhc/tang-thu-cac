// Kiểm tra cổng chọn vùng: App Truyện chỉ mount sau khi bấm Truyện.
// Vitest import file này. App.jsx được mock để không chạy persistence.

import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppWorkspaceGate } from './AppWorkspaceGate.jsx';

vi.mock('./App.jsx', () => ({
  default: function MockStoryApp() {
    return <div data-testid="story-app">App Truyện</div>;
  },
}));

afterEach(() => cleanup());

const gateSource = readFileSync(path.resolve('src/AppWorkspaceGate.jsx'), 'utf8');

describe('AppWorkspaceGate', () => {
  it('does not import story persistence from the gate module', () => {
    const importLines = gateSource
      .split('\n')
      .filter((line) => /^\s*import\b/.test(line) || /import\(/.test(line));
    const joined = importLines.join('\n');
    expect(joined).toMatch(/import\('\.\/App\.jsx'\)/);
    expect(joined).not.toMatch(
      /useAppPersistence|useAppShellState|directoryHandleStore|showDirectoryPicker|useAppDirectoryBackup|novelDiskLayout|storageSafe/
    );
    expect(gateSource).not.toMatch(/localStorage|indexedDB|sessionStorage|showDirectoryPicker/);
  });

  it('shows Truyện and Game choices before App is mounted', () => {
    render(<AppWorkspaceGate />);
    expect(screen.getByRole('button', { name: 'Vào vùng Truyện' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Vào vùng Game' })).toBeTruthy();
    expect(screen.queryByTestId('story-app')).toBeNull();
  });

  it('mounts App only after choosing Truyện', async () => {
    const user = userEvent.setup();
    render(<AppWorkspaceGate />);
    expect(screen.queryByTestId('story-app')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Vào vùng Truyện' }));
    expect(await screen.findByTestId('story-app')).toBeTruthy();
  });

  it('shows the Game workspace without mounting App, then returns to the chooser', async () => {
    const user = userEvent.setup();
    render(<AppWorkspaceGate />);
    await user.click(screen.getByRole('button', { name: 'Vào vùng Game' }));
    expect(screen.getByTestId('game-workspace')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Bách khoa Game' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Quay lại chọn vùng' })).toBeTruthy();
    expect(screen.queryByTestId('story-app')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Quay lại chọn vùng' }));
    expect(screen.getByRole('button', { name: 'Vào vùng Truyện' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Vào vùng Game' })).toBeTruthy();
    expect(screen.queryByTestId('story-app')).toBeNull();
  });
});
