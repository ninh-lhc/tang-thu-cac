import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveGameWikiLabel, segmentGameWikiNotes } from './gameWikiLinks.js';

const gameA = [
  { id: 'card_lan', name: 'Lan Hỏa', aliases: ['Hỏa Lan'] },
  { id: 'card_thuy', name: 'Thủy Văn', aliases: ['Van Thuy'] },
];

describe('gameWikiLinks', () => {
  it('does not import Story wiki modules', () => {
    const source = readFileSync(path.resolve('src/lib/gameWikiLinks.js'), 'utf8');
    expect(source).not.toMatch(/wikiLinkMatcher|renderEntityNotesMarkdown|stripWikiBrackets|wikiLinkOptOut|useAppPersistence/);
  });

  it('resolves a card name, an alias, and case differences inside one game', () => {
    expect(resolveGameWikiLabel('Lan Hỏa', gameA)).toEqual({ status: 'resolved', cardId: 'card_lan' });
    expect(resolveGameWikiLabel('Hỏa Lan', gameA)).toEqual({ status: 'resolved', cardId: 'card_lan' });
    expect(resolveGameWikiLabel('thủy văn', gameA)).toEqual({ status: 'resolved', cardId: 'card_thuy' });
    expect(resolveGameWikiLabel('VAN THUY', gameA)).toEqual({ status: 'resolved', cardId: 'card_thuy' });
  });

  it('leaves missing and ambiguous names unresolved', () => {
    expect(resolveGameWikiLabel('Không có', gameA).status).toBe('missing');
    const ambiguous = [
      { id: 'a', name: 'Lan', aliases: [] },
      { id: 'b', name: 'Khác', aliases: ['lan'] },
    ];
    expect(resolveGameWikiLabel('Lan', ambiguous).status).toBe('ambiguous');
  });

  it('does not resolve a card that belongs to another game list', () => {
    const otherGame = [{ id: 'other', name: 'Thủy Văn', aliases: [] }];
    expect(resolveGameWikiLabel('Thủy Văn', gameA).cardId).toBe('card_thuy');
    expect(resolveGameWikiLabel('Thủy Văn', otherGame).cardId).toBe('other');
    expect(resolveGameWikiLabel('Lan Hỏa', otherGame).status).toBe('missing');
  });

  it('segments notes without changing the source string', () => {
    const notes = 'Đồng đội [[Thủy Văn]] và [[Không có]] <script>alert(1)</script>';
    const snapshot = notes;
    const parts = segmentGameWikiNotes(notes, gameA);
    expect(notes).toBe(snapshot);
    expect(parts.filter((part) => part.type === 'link').map((part) => part.cardId)).toEqual(['card_thuy']);
    expect(parts.some((part) => part.type === 'text' && part.text.includes('[[Không có]]'))).toBe(true);
    expect(parts.some((part) => part.type === 'text' && part.text.includes('<script>alert(1)</script>'))).toBe(true);
    expect(notes).toBe('Đồng đội [[Thủy Văn]] và [[Không có]] <script>alert(1)</script>');
  });
});
