import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppGameLookupPanel } from './AppGameLookupPanel.jsx';
import * as lookup from './lib/gameExternalLookup.js';

afterEach(() => cleanup());

describe('AppGameLookupPanel', () => {
  it('saves a link source and opens an external search with only the typed query', async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(lookup, 'openExternalSafeUrl').mockReturnValue({ ok: true, url: 'https://x' });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    function Harness() {
      const [sources, setSources] = useState([]);
      return (
        <AppGameLookupPanel
          sources={sources}
          busy={false}
          suggestedQuery="Dragon"
          testIdPrefix="game-pkg-lookup"
          onSaveSource={async (source) => {
            const next = [
              ...sources,
              { id: 'src_1', label: source.label, url: source.url, kind: source.kind, note: source.note || '' },
            ];
            setSources(next);
            return { ok: true, source: next[0] };
          }}
          onDeleteSource={async () => ({ ok: true })}
        />
      );
    }

    render(<Harness />);
    expect(screen.getByTestId('game-pkg-lookup-sources-empty')).toBeTruthy();
    await user.click(screen.getByTestId('game-pkg-lookup-source-create-link'));
    await user.clear(screen.getByTestId('game-pkg-lookup-source-label'));
    await user.type(screen.getByTestId('game-pkg-lookup-source-label'), 'Wiki');
    await user.clear(screen.getByTestId('game-pkg-lookup-source-url'));
    await user.type(screen.getByTestId('game-pkg-lookup-source-url'), 'https://clashofclans.fandom.com/wiki/Home');
    await user.click(screen.getByTestId('game-pkg-lookup-source-save'));
    expect(screen.getByTestId('game-pkg-lookup-source-src_1').textContent).toContain('Wiki');

    await user.click(screen.getByTestId('game-pkg-lookup-lookup-use-suggested'));
    expect(screen.getByTestId('game-pkg-lookup-lookup-query').value).toBe('Dragon');
    await user.click(screen.getByTestId('game-pkg-lookup-lookup-open'));
    expect(openSpy).toHaveBeenCalled();
    const openedUrl = openSpy.mock.calls[0][0];
    expect(openedUrl).toContain(encodeURIComponent('Dragon'));
    expect(openedUrl).not.toContain('notes');
  });

  it('blocks saving a javascript url from the form', async () => {
    const user = userEvent.setup();
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const onSaveSource = vi.fn(async () => ({ ok: true }));
    render(
      <AppGameLookupPanel
        sources={[]}
        busy={false}
        testIdPrefix="game-pkg-lookup"
        onSaveSource={onSaveSource}
        onDeleteSource={async () => ({ ok: true })}
      />
    );
    await user.click(screen.getByTestId('game-pkg-lookup-source-create-link'));
    await user.type(screen.getByTestId('game-pkg-lookup-source-label'), 'X');
    await user.clear(screen.getByTestId('game-pkg-lookup-source-url'));
    await user.type(screen.getByTestId('game-pkg-lookup-source-url'), 'javascript:alert(1)');
    await user.click(screen.getByTestId('game-pkg-lookup-source-save'));
    expect(alertSpy).toHaveBeenCalled();
    expect(onSaveSource).not.toHaveBeenCalled();
  });
});
