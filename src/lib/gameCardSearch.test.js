import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterGameCards } from './gameCardSearch.js';

function card(overrides) {
  return {
    id: 'card_lan',
    groupId: 'grp_heroes',
    name: 'Lan Hỏa',
    aliases: ['Hỏa Lan'],
    tags: ['hoa'],
    notes: 'Đồng đội Thủy Văn',
    dynamicData: { f_rarity: 'SSR', f_cost: 5 },
    levels: [{ id: 'lv1', label: 'Cấp 1', stats: { atk: 72, hp: 890 } }],
    avatar: '',
    images: [],
    ...overrides,
  };
}

describe('gameCardSearch', () => {
  it('does not import storage or Story modules', () => {
    const source = readFileSync(path.resolve('src/lib/gameCardSearch.js'), 'utf8');
    expect(source).not.toMatch(/gameCardOps|gameImageStorage|wikiLinkMatcher|useAppPersistence|localStorage/);
  });

  it('matches name and alias without case or edge whitespace, and keeps diacritics', () => {
    const cards = [card(), card({ id: 'card_thuy', name: 'Thủy Văn', aliases: [], tags: [] })];
    expect(filterGameCards(cards, { query: '  lan hỏa ' }).map((item) => item.id)).toEqual(['card_lan']);
    expect(filterGameCards(cards, { query: 'HỎA LAN' }).map((item) => item.id)).toEqual(['card_lan']);
    expect(filterGameCards(cards, { query: 'thuy' })).toEqual([]);
  });

  it('matches tag, dynamicData values, notes, level labels and stat values', () => {
    const cards = [card()];
    expect(filterGameCards(cards, { query: 'hoa' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: 'ssr' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: 'f_rarity' })).toEqual([]);
    expect(filterGameCards(cards, { query: 'thủy văn' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: 'cấp 1' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: '890' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: 'atk' })).toEqual([]);
  });

  it('filters group, tag and image with AND, and ignores other games', () => {
    const current = [
      card({ id: 'a', avatar: 'game_image:a.png' }),
      card({ id: 'b', groupId: 'grp_items', tags: ['vat'], name: 'Kiếm', aliases: [], notes: '', dynamicData: {}, levels: [] }),
    ];
    const otherGame = [card({ id: 'other', name: 'Lan Hỏa' })];
    expect(filterGameCards(current, { groupId: 'grp_heroes', tag: 'Hoa', image: 'with' }).map((item) => item.id)).toEqual(['a']);
    expect(filterGameCards(current, { query: 'lan', groupId: 'grp_items' })).toEqual([]);
    expect(filterGameCards(current, { image: 'without' }).map((item) => item.id)).toEqual(['b']);
    expect(filterGameCards(otherGame, { query: 'lan' }).map((item) => item.id)).toEqual(['other']);
    expect(filterGameCards(current, { query: 'lan' }).map((item) => item.id)).toEqual(['a']);
  });

  it('matches build, progress and upgrade text without searching level stat keys', () => {
    const cards = [
      card({
        builds: [{ id: 'bld_1', name: 'Đánh clan', description: 'bay', entries: { troop: 'Rồng' } }],
        progress: { current: 'nhà chính 12', target: '', note: '' },
        upgradeHistory: [{ id: 'upg_1', fromLabel: '11', toLabel: '12', note: 'nâng cung', statChanges: { dps: 4 } }],
      }),
    ];
    expect(filterGameCards(cards, { query: 'đánh clan' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: 'rồng' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: 'nhà chính' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: 'nâng cung' })).toHaveLength(1);
    expect(filterGameCards(cards, { query: 'atk' })).toEqual([]);
    expect(filterGameCards([card()], { query: '890' })).toHaveLength(1);
  });

  it('returns every card for an empty query and an empty list when nothing matches', () => {
    const cards = [card(), card({ id: 'b', name: 'Kiếm' })];
    expect(filterGameCards(cards, { query: '   ' })).toHaveLength(2);
    expect(filterGameCards(cards, { query: 'không có' })).toEqual([]);
  });

  it('does not mutate cards or nested fields', () => {
    const tags = ['hoa'];
    const cards = [card({ tags })];
    const snapshot = JSON.stringify(cards);
    filterGameCards(cards, { query: 'lan', tag: 'hoa', image: 'without' });
    expect(JSON.stringify(cards)).toBe(snapshot);
    expect(cards[0].tags).toBe(tags);
  });
});
