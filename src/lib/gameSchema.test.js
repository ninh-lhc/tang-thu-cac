/**
 * Unit test schema Game v1 — validate/normalize thuần.
 */
import { describe, expect, it } from 'vitest';
import {
  GAME_CATALOG_SCHEMA_KIND,
  GAME_DATA_VERSION,
  GAME_PACKAGE_SCHEMA_KIND,
  cloneGameJson,
  detectRejectedStoryPayload,
  normalizeGameAccountProfile,
  normalizeGameCard,
  normalizeGameCatalog,
  normalizeGameGroup,
  normalizeGamePackage,
  validateGameCatalog,
  validateGamePackage,
} from './gameSchema.js';

function validCatalog(overrides = {}) {
  return {
    schemaKind: GAME_CATALOG_SCHEMA_KIND,
    dataVersion: GAME_DATA_VERSION,
    updatedAt: '2026-11-15T00:00:00.000Z',
    games: [
      {
        id: 'g_arena',
        title: 'Đấu Trường Ảo',
        folderName: 'dau-truong-ao',
        blurb: 'Mẫu',
        cover: '',
        updatedAt: '2026-11-15T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

function validPackage(overrides = {}) {
  return {
    schemaKind: GAME_PACKAGE_SCHEMA_KIND,
    dataVersion: GAME_DATA_VERSION,
    id: 'g_arena',
    title: 'Đấu Trường Ảo',
    folderName: 'dau-truong-ao',
    blurb: '',
    cover: '',
    wikiExactMatchOnly: false,
    updatedAt: '2026-11-15T00:00:00.000Z',
    groups: [
      {
        id: 'grp_heroes',
        label: 'Nhân vật',
        sortOrder: 10,
        fieldsTemplate: [
          { id: 'f_rarity', label: 'Phẩm chất', valueType: 'string' },
          { id: 'f_cost', label: 'Cost', valueType: 'number' },
        ],
        cards: [
          {
            id: 'card_lan',
            groupId: 'grp_heroes',
            name: 'Lan Hỏa',
            avatar: 'game_image:lan.webp',
            images: [],
            tags: ['hoa'],
            aliases: ['Lan'],
            notes: 'Đồng đội [[Thủy Văn]].',
            dynamicData: { f_rarity: 'SSR', f_cost: 5 },
            levels: [
              { id: 'lv1', label: 'Cấp 1', sortOrder: 1, stats: { atk: 72, hp: 890 } },
              { id: 'lvmax', label: 'Max', sortOrder: 99, stats: { atk: 120, hp: 1400, skillCd: 8 } },
            ],
            updatedAt: '2026-11-15T00:00:00.000Z',
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('gameSchema detectRejectedStoryPayload', () => {
  it('rejects story index-shaped and novel-shaped payloads', () => {
    expect(detectRejectedStoryPayload({ metadata: [], config: [] }).rejected).toBe(true);
    expect(
      detectRejectedStoryPayload({ backupVersion: 2, metadata: [], novels: {} }).rejected
    ).toBe(true);
    expect(detectRejectedStoryPayload({ id: 'n1', data: {}, tabsConfig: [] }).rejected).toBe(true);
    expect(detectRejectedStoryPayload({ storageLayout: 'sharded', data: {} }).rejected).toBe(true);
  });

  it('does not reject valid game schema kinds', () => {
    expect(detectRejectedStoryPayload(validCatalog()).rejected).toBe(false);
    expect(detectRejectedStoryPayload(validPackage()).rejected).toBe(false);
  });
});

describe('gameSchema catalog', () => {
  it('accepts a valid catalog', () => {
    const input = validCatalog();
    const snapshot = cloneGameJson(input);
    const result = normalizeGameCatalog(input);
    expect(result.ok).toBe(true);
    expect(result.value.schemaKind).toBe(GAME_CATALOG_SCHEMA_KIND);
    expect(result.value.games).toHaveLength(1);
    expect(result.value.games[0].id).toBe('g_arena');
    expect(validateGameCatalog(input).ok).toBe(true);
    expect(JSON.stringify(input)).toBe(JSON.stringify(snapshot));
  });

  it('rejects wrong schemaKind and story payloads', () => {
    const wrongKind = normalizeGameCatalog({
      schemaKind: 'ttc-story-catalog',
      dataVersion: 1,
      games: [],
    });
    expect(wrongKind.ok).toBe(false);
    expect(wrongKind.errors.some((e) => e.code === 'invalid_schema_kind' || e.code === 'story_payload_rejected')).toBe(
      true
    );

    const storyIndex = normalizeGameCatalog({ metadata: [{ id: 'n1' }], config: [] });
    expect(storyIndex.ok).toBe(false);
    expect(storyIndex.errors.some((e) => e.code === 'story_payload_rejected')).toBe(true);
  });

  it('rejects missing or duplicate game ids', () => {
    const missing = normalizeGameCatalog(
      validCatalog({
        games: [{ title: 'Không id', folderName: 'x' }],
      })
    );
    expect(missing.ok).toBe(false);
    expect(missing.errors.some((e) => e.code === 'missing_id')).toBe(true);

    const dup = normalizeGameCatalog(
      validCatalog({
        games: [
          { id: 'g1', title: 'A', folderName: 'a' },
          { id: 'g1', title: 'B', folderName: 'b' },
        ],
      })
    );
    expect(dup.ok).toBe(false);
    expect(dup.errors.some((e) => e.code === 'duplicate_id')).toBe(true);
  });

  it('preserves unknown keys and non-authoritative count caches with warnings', () => {
    const input = validCatalog({
      games: [
        {
          id: 'g_arena',
          title: 'Đấu Trường Ảo',
          folderName: 'dau-truong-ao',
          cardCount: 8,
          groupCount: 5,
          customFlag: true,
        },
      ],
      experimentalRoot: 1,
    });
    const snapshot = cloneGameJson(input);
    const result = normalizeGameCatalog(input);
    expect(result.ok).toBe(true);
    expect(result.value.games[0].cardCount).toBe(8);
    expect(result.value.games[0].groupCount).toBe(5);
    expect(result.value.games[0].customFlag).toBe(true);
    expect(result.value.experimentalRoot).toBe(1);
    expect(result.warnings.some((w) => w.code === 'non_authoritative_count_cache')).toBe(true);
    expect(result.warnings.some((w) => w.code === 'unknown_key_preserved')).toBe(true);
    expect(JSON.stringify(input)).toBe(JSON.stringify(snapshot));
  });

  it('defaults missing dataVersion without dropping games', () => {
    const input = validCatalog();
    delete input.dataVersion;
    const result = normalizeGameCatalog(input);
    expect(result.ok).toBe(true);
    expect(result.value.dataVersion).toBe(GAME_DATA_VERSION);
    expect(result.warnings.some((w) => w.code === 'default_data_version')).toBe(true);
    expect(result.value.games[0].id).toBe('g_arena');
  });
});

describe('gameSchema package / group / card', () => {
  it('accepts a valid package with uneven level stats', () => {
    const input = validPackage();
    const snapshot = cloneGameJson(input);
    const result = normalizeGamePackage(input);
    expect(result.ok).toBe(true);
    expect(result.value.id).toBe('g_arena');
    const card = result.value.groups[0].cards[0];
    expect(card.levels[0].stats).toEqual({ atk: 72, hp: 890 });
    expect(card.levels[1].stats).toEqual({ atk: 120, hp: 1400, skillCd: 8 });
    expect(card.notes).toContain('[[Thủy Văn]]');
    expect(card.aliases).toEqual(['Lan']);
    expect(validateGamePackage(input).ok).toBe(true);
    expect(JSON.stringify(input)).toBe(JSON.stringify(snapshot));
  });

  it('rejects wrong schemaKind and story novel payloads', () => {
    expect(
      normalizeGamePackage({
        schemaKind: GAME_CATALOG_SCHEMA_KIND,
        dataVersion: 1,
        id: 'g1',
        groups: [],
      }).ok
    ).toBe(false);

    const novel = normalizeGamePackage({
      id: 'n1',
      title: 'Truyện',
      data: { lon: {} },
      tabsConfig: [],
    });
    expect(novel.ok).toBe(false);
    expect(novel.errors.some((e) => e.code === 'story_payload_rejected')).toBe(true);
  });

  it('rejects duplicate group ids and duplicate card ids in package scope', () => {
    const dupGroups = normalizeGamePackage(
      validPackage({
        groups: [
          { id: 'grp_a', label: 'A', sortOrder: 1, fieldsTemplate: [] },
          { id: 'grp_a', label: 'B', sortOrder: 2, fieldsTemplate: [] },
        ],
      })
    );
    expect(dupGroups.ok).toBe(false);
    expect(dupGroups.errors.some((e) => e.code === 'duplicate_id')).toBe(true);

    const dupCards = normalizeGamePackage(
      validPackage({
        groups: [
          {
            id: 'grp_a',
            label: 'A',
            sortOrder: 1,
            fieldsTemplate: [],
            cards: [
              { id: 'card_x', groupId: 'grp_a', name: 'Một', dynamicData: {}, levels: [] },
              { id: 'card_x', groupId: 'grp_a', name: 'Hai', dynamicData: {}, levels: [] },
            ],
          },
        ],
      })
    );
    expect(dupCards.ok).toBe(false);
    expect(dupCards.errors.some((e) => e.code === 'duplicate_id')).toBe(true);
  });

  it('keeps dynamicData keys missing from fieldsTemplate with a warning', () => {
    const result = normalizeGameCard(
      {
        id: 'card_1',
        groupId: 'grp_heroes',
        name: 'Lan',
        dynamicData: { f_rarity: 'SSR', f_legacy: 'giữ lại' },
        levels: [],
      },
      {
        fieldsTemplate: [{ id: 'f_rarity', label: 'Phẩm', valueType: 'string' }],
      }
    );
    expect(result.ok).toBe(true);
    expect(result.value.dynamicData.f_legacy).toBe('giữ lại');
    expect(result.warnings.some((w) => w.code === 'dynamic_field_not_in_template')).toBe(true);
  });

  it('rejects invalid dynamicData value types without inventing coercion', () => {
    const result = normalizeGameCard(
      {
        id: 'card_1',
        groupId: 'grp_heroes',
        name: 'Lan',
        dynamicData: { f_rarity: { nested: true } },
        levels: [],
      },
      { fieldsTemplate: [{ id: 'f_rarity', label: 'Phẩm', valueType: 'string' }] }
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === 'invalid_dynamic_value')).toBe(true);
  });

  it('rejects invalid fieldsTemplate valueType', () => {
    const result = normalizeGameGroup({
      id: 'grp_a',
      label: 'A',
      sortOrder: 1,
      fieldsTemplate: [{ id: 'f_x', label: 'X', valueType: 'markdown' }],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === 'invalid_value_type')).toBe(true);
  });

  it('preserves levelStatKeys as unknown v1 key with warning and does not require it', () => {
    const result = normalizeGameGroup({
      id: 'grp_a',
      label: 'A',
      sortOrder: 1,
      fieldsTemplate: [],
      levelStatKeys: ['atk', 'hp'],
    });
    expect(result.ok).toBe(true);
    expect(result.value.levelStatKeys).toEqual(['atk', 'hp']);
    expect(result.warnings.some((w) => w.code === 'level_stat_keys_not_in_v1')).toBe(true);
  });

  it('does not mutate nested input objects during normalize', () => {
    const input = validPackage();
    const snapshot = cloneGameJson(input);
    normalizeGamePackage(input);
    normalizeGameCatalog(validCatalog());
    expect(input).toEqual(snapshot);
  });

  it('reads a v1 package that has no build, progress or upgrade history', () => {
    const input = validPackage();
    const snapshot = cloneGameJson(input);
    const result = normalizeGamePackage(input);
    expect(result.ok).toBe(true);
    expect(result.value.dataVersion).toBe(GAME_DATA_VERSION);
    const card = result.value.groups[0].cards[0];
    expect(card.levels).toHaveLength(2);
    expect(card.levels[0].stats).toEqual({ atk: 72, hp: 890 });
    expect(card.builds).toEqual([]);
    expect(card.progress).toEqual({ current: '', target: '', note: '' });
    expect(card.upgradeHistory).toEqual([]);
    expect(card.referenceSources).toEqual([]);
    expect(result.value.accountProfile).toEqual({
      basics: {},
      nextRequirements: [],
      upgradeHistory: [],
    });
    expect(result.value.referenceSources).toEqual([]);
    expect(JSON.stringify(input)).toBe(JSON.stringify(snapshot));
  });

  it('accepts package and card referenceSources and rejects unsafe urls', () => {
    const input = validPackage();
    input.referenceSources = [
      {
        id: 'src_game',
        label: 'CoC Wiki',
        url: 'https://clashofclans.fandom.com/wiki/Home',
        kind: 'link',
        note: 'trang chính',
        custom: true,
      },
      {
        id: 'src_search',
        label: 'Tìm CoC',
        url: 'https://clashofclans.fandom.com/wiki/Special:Search?query={query}',
        kind: 'search',
      },
    ];
    input.groups[0].cards[0].referenceSources = [
      {
        id: 'src_card',
        label: 'Trang Dragon',
        url: 'https://clashofclans.fandom.com/wiki/Dragon',
        kind: 'link',
      },
    ];
    const snapshot = cloneGameJson(input);
    const result = normalizeGamePackage(input);
    expect(result.ok).toBe(true);
    expect(result.value.referenceSources).toHaveLength(2);
    expect(result.value.referenceSources[0].custom).toBe(true);
    expect(result.value.groups[0].cards[0].referenceSources[0].label).toBe('Trang Dragon');
    expect(result.warnings.some((warning) => warning.code === 'unknown_key_preserved')).toBe(true);
    expect(JSON.stringify(input)).toBe(JSON.stringify(snapshot));

    const bad = normalizeGamePackage(
      validPackage({
        referenceSources: [{ id: 'x', label: 'X', url: 'javascript:alert(1)', kind: 'link' }],
      })
    );
    expect(bad.ok).toBe(false);
    expect(bad.errors.some((error) => error.code === 'unsafe_protocol')).toBe(true);

    const missingToken = normalizeGameCard({
      id: 'card_1',
      groupId: 'grp_heroes',
      name: 'Lan',
      referenceSources: [{ id: 's', label: 'S', url: 'https://example.com/search', kind: 'search' }],
    });
    expect(missingToken.ok).toBe(false);
    expect(missingToken.errors.some((error) => error.code === 'missing_query_token')).toBe(true);
  });

  it('accepts accountProfile on the package without touching card upgradeHistory', () => {
    const input = validPackage();
    input.accountProfile = {
      basics: { playerTag: '#ABC', townHall: 12, active: true },
      nextRequirements: [{ id: 'req_1', label: 'Mở tường 11', note: 'ưu tiên', met: false, custom: 'x' }],
      upgradeHistory: [
        {
          id: 'aup_1',
          at: '2026-10-01T00:00:00.000Z',
          fromLabel: '11',
          toLabel: '12',
          requirementsNote: 'đủ lab',
          changes: { builderHut: 1 },
          note: 'nâng nhà chính',
        },
      ],
    };
    input.groups[0].cards[0].upgradeHistory = [
      { id: 'upg_card', at: '2026-09-01T00:00:00.000Z', note: 'của thẻ' },
    ];
    const snapshot = cloneGameJson(input);
    const result = normalizeGamePackage(input);
    expect(result.ok).toBe(true);
    expect(result.value.dataVersion).toBe(GAME_DATA_VERSION);
    expect(result.value.accountProfile.basics).toEqual({ playerTag: '#ABC', townHall: 12, active: true });
    expect(result.value.accountProfile.nextRequirements[0].label).toBe('Mở tường 11');
    expect(result.value.accountProfile.nextRequirements[0].custom).toBe('x');
    expect(result.value.accountProfile.upgradeHistory[0].changes).toEqual({ builderHut: 1 });
    expect(result.value.groups[0].cards[0].upgradeHistory[0].note).toBe('của thẻ');
    expect(result.warnings.some((warning) => warning.code === 'unknown_key_preserved')).toBe(true);
    expect(JSON.stringify(input)).toBe(JSON.stringify(snapshot));
  });

  it('rejects invalid accountProfile shapes while keeping card history separate', () => {
    const nested = normalizeGamePackage(
      validPackage({
        accountProfile: { basics: { army: { a: 1 } } },
      })
    );
    expect(nested.ok).toBe(false);
    expect(nested.errors.some((error) => error.code === 'invalid_stat_value')).toBe(true);

    const unlabeled = normalizeGameAccountProfile({
      nextRequirements: [{ id: 'req_1', note: 'thiếu nhãn' }],
    });
    expect(unlabeled.ok).toBe(false);
    expect(unlabeled.errors.some((error) => error.code === 'missing_label')).toBe(true);

    const timeless = normalizeGameAccountProfile({
      upgradeHistory: [{ id: 'aup_1', note: 'quên ngày' }],
    });
    expect(timeless.ok).toBe(false);
    expect(timeless.errors.some((error) => error.code === 'missing_time')).toBe(true);

    const notObject = normalizeGameAccountProfile(['sai']);
    expect(notObject.ok).toBe(false);
    expect(notObject.errors.some((error) => error.code === 'invalid_type')).toBe(true);
  });

  it('accepts builds, partial progress and recorded upgrades without copying levels', () => {
    const input = validPackage();
    input.groups[0].cards[0].builds = [
      {
        id: 'bld_war',
        name: 'Đánh clan',
        description: 'Rồng và sét',
        entries: { troop: 'Rồng', spellCount: 2, air: true },
        customSlot: 'queen',
      },
    ];
    input.groups[0].cards[0].progress = { current: 'Nhà chính 12', note: 'chưa chốt mục tiêu' };
    input.groups[0].cards[0].upgradeHistory = [
      {
        id: 'upg_1',
        at: '2026-11-01T08:00:00.000Z',
        fromLabel: '11',
        toLabel: '12',
        statChanges: { dps: 40 },
        note: 'nâng cung',
      },
    ];
    const snapshot = cloneGameJson(input);
    const result = normalizeGameCard(input.groups[0].cards[0], {
      fieldsTemplate: input.groups[0].fieldsTemplate,
      defaultGroupId: 'grp_heroes',
    });
    expect(result.ok).toBe(true);
    expect(result.value.builds[0].entries).toEqual({ troop: 'Rồng', spellCount: 2, air: true });
    expect(result.value.builds[0].customSlot).toBe('queen');
    expect(result.value.progress).toMatchObject({ current: 'Nhà chính 12', target: '', note: 'chưa chốt mục tiêu' });
    expect(result.value.upgradeHistory).toHaveLength(1);
    expect(result.value.upgradeHistory[0].statChanges).toEqual({ dps: 40 });
    expect(result.value.levels[1].stats.skillCd).toBe(8);
    expect(result.warnings.some((warning) => warning.code === 'unknown_key_preserved')).toBe(true);
    expect(JSON.stringify(input)).toBe(JSON.stringify(snapshot));
  });

  it('rejects a nameless build, a non-object progress, a timeless upgrade and nested entry values', () => {
    const nameless = normalizeGameCard({
      id: 'card_1',
      groupId: 'grp_heroes',
      name: 'Lan',
      builds: [{ id: 'bld_1', entries: {} }],
    });
    expect(nameless.ok).toBe(false);
    expect(nameless.errors.some((error) => error.code === 'missing_name')).toBe(true);

    const badProgress = normalizeGameCard({
      id: 'card_1',
      groupId: 'grp_heroes',
      name: 'Lan',
      progress: ['Nhà chính 12'],
    });
    expect(badProgress.ok).toBe(false);
    expect(badProgress.errors.some((error) => error.code === 'invalid_type')).toBe(true);

    const numericProgress = normalizeGameCard({
      id: 'card_1',
      groupId: 'grp_heroes',
      name: 'Lan',
      progress: { current: 12 },
    });
    expect(numericProgress.ok).toBe(false);
    expect(numericProgress.errors.some((error) => error.path === '.progress.current')).toBe(true);

    const timeless = normalizeGameCard({
      id: 'card_1',
      groupId: 'grp_heroes',
      name: 'Lan',
      upgradeHistory: [{ id: 'upg_1', note: 'quên ngày' }],
    });
    expect(timeless.ok).toBe(false);
    expect(timeless.errors.some((error) => error.code === 'missing_time')).toBe(true);

    const nested = normalizeGameCard({
      id: 'card_1',
      groupId: 'grp_heroes',
      name: 'Lan',
      builds: [{ id: 'bld_1', name: 'War', entries: { army: { troop: 'Rồng' } } }],
    });
    expect(nested.ok).toBe(false);
    expect(nested.errors.some((error) => error.code === 'invalid_stat_value')).toBe(true);

    const duplicate = normalizeGameCard({
      id: 'card_1',
      groupId: 'grp_heroes',
      name: 'Lan',
      builds: [
        { id: 'bld_1', name: 'A' },
        { id: 'bld_1', name: 'B' },
      ],
    });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.errors.some((error) => error.code === 'duplicate_id')).toBe(true);
  });

  it('matches expectedGameId when provided', () => {
    const mismatch = normalizeGamePackage(validPackage(), { expectedGameId: 'g_other' });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors.some((e) => e.code === 'catalog_id_mismatch')).toBe(true);
  });
});
