import { describe, expect, it, vi } from 'vitest';
import {
  GAME_BUILTIN_LOOKUP_PROVIDERS,
  GAME_LOOKUP_QUERY_TOKEN,
  buildExternalSearchUrl,
  listGameLookupProviders,
  openExternalSafeUrl,
  validateSafeHttpUrl,
  validateSearchUrlTemplate,
} from './gameExternalLookup.js';

describe('gameExternalLookup', () => {
  it('accepts http(s) and rejects dangerous protocols', () => {
    expect(validateSafeHttpUrl('https://clashofclans.fandom.com/wiki/Dragon').ok).toBe(true);
    expect(validateSafeHttpUrl('http://example.com/a').ok).toBe(true);
    expect(validateSafeHttpUrl('javascript:alert(1)').reason).toBe('unsafe_protocol');
    expect(validateSafeHttpUrl('data:text/html,hi').reason).toBe('unsafe_protocol');
    expect(validateSafeHttpUrl('file:///etc/passwd').reason).toBe('unsafe_protocol');
    expect(validateSafeHttpUrl('/relative').ok).toBe(false);
    expect(validateSafeHttpUrl('').reason).toBe('missing_url');
  });

  it('requires {query} in search templates and encodes only the typed query', () => {
    expect(validateSearchUrlTemplate('https://example.com/search').reason).toBe('missing_query_token');
    const template = validateSearchUrlTemplate(
      `https://clashofclans.fandom.com/wiki/Special:Search?query=${GAME_LOOKUP_QUERY_TOKEN}&scope=internal`
    );
    expect(template.ok).toBe(true);
    const built = buildExternalSearchUrl(template.urlTemplate, ' Archer Tower ');
    expect(built.ok).toBe(true);
    expect(built.url).toContain(encodeURIComponent('Archer Tower'));
    expect(built.url).not.toContain('notes');
    expect(built.query).toBe('Archer Tower');
    expect(buildExternalSearchUrl(template.urlTemplate, '  ').reason).toBe('empty_query');
  });

  it('does not accept a card object as the query argument semantics', () => {
    const template = GAME_BUILTIN_LOOKUP_PROVIDERS[0].urlTemplate;
    const sneaky = buildExternalSearchUrl(template, { notes: 'bí mật', name: 'Dragon' });
    expect(sneaky.ok).toBe(false);
    expect(sneaky.reason).toBe('empty_query');
  });

  it('lists builtin providers plus saved search sources', () => {
    const listed = listGameLookupProviders([
      { id: 'src_1', label: 'Wiki riêng', kind: 'search', url: `https://wiki.example/q=${GAME_LOOKUP_QUERY_TOKEN}` },
      { id: 'src_2', label: 'Link thường', kind: 'link', url: 'https://example.com' },
      { id: 'src_bad', label: 'Xấu', kind: 'search', url: 'javascript:{query}' },
    ]);
    expect(listed.some((item) => item.id === 'builtin_coc_fandom')).toBe(true);
    expect(listed.some((item) => item.id === 'src_1')).toBe(true);
    expect(listed.some((item) => item.id === 'src_2')).toBe(false);
    expect(listed.some((item) => item.id === 'src_bad')).toBe(false);
  });

  it('opens only validated urls with noopener', () => {
    const open = vi.fn(() => ({ opener: {} }));
    const ok = openExternalSafeUrl('https://example.com/a', { open });
    expect(ok.ok).toBe(true);
    expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');
    expect(openExternalSafeUrl('javascript:alert(1)', { open }).ok).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
