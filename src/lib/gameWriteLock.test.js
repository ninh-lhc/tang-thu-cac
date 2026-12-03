import { describe, expect, it } from 'vitest';
import { withGameWriteLock } from './gameWriteLock.js';

describe('gameWriteLock', () => {
  it('runs overlapping Game writes one at a time', async () => {
    let active = 0;
    let maxActive = 0;
    const task = () =>
      withGameWriteLock(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => {
          setTimeout(resolve, 15);
        });
        active -= 1;
      });

    await Promise.all([task(), task(), task()]);
    expect(maxActive).toBe(1);
    expect(active).toBe(0);
  });

  it('continues the queue after a write fails', async () => {
    const first = withGameWriteLock(async () => {
      throw new Error('disk full');
    });
    const second = withGameWriteLock(async () => 'kept');
    await expect(first).rejects.toThrow('disk full');
    await expect(second).resolves.toBe('kept');
  });
});
