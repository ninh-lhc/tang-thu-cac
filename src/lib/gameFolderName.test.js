import { describe, expect, it } from 'vitest';
import { allocateUniqueGameFolderName, sanitizeGameFolderSegment } from './gameFolderName.js';

describe('gameFolderName', () => {
  it('sanitizes dangerous path characters into a single segment', () => {
    expect(sanitizeGameFolderSegment('../Evil\\Name:"x"')).not.toMatch(/[\\/:*?"<>|]/);
    expect(sanitizeGameFolderSegment('../Evil\\Name:"x"')).not.toContain('..');
    expect(sanitizeGameFolderSegment('')).toBe('game');
    expect(sanitizeGameFolderSegment('CON')).toBe('con-game');
  });

  it('allocates unique folder names on collision without using display title as id', () => {
    const first = allocateUniqueGameFolderName('Arena', []);
    const second = allocateUniqueGameFolderName('Arena', [first]);
    expect(first).toBe('arena');
    expect(second).not.toBe(first);
    expect(second.startsWith('arena')).toBe(true);
  });
});
