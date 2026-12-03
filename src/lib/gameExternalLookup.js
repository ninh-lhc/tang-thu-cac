/**
 * Tra cứu ngoài vùng Game (G16): validate URL, dựng URL tìm kiếm, mở tab an toàn.
 * Không fetch/API, không scrape, không nhúng HTML nguồn ngoài.
 * Ai gọi: schema, UI Game. Test: gameExternalLookup.test.js.
 */

export const GAME_LOOKUP_QUERY_TOKEN = '{query}';

/** Nguồn tìm kiếm gợi ý — chỉ mở trang web, không gọi API trong app. */
export const GAME_BUILTIN_LOOKUP_PROVIDERS = Object.freeze([
  Object.freeze({
    id: 'builtin_coc_fandom',
    label: 'Clash of Clans Wiki (Fandom)',
    urlTemplate: `https://clashofclans.fandom.com/wiki/Special:Search?query=${GAME_LOOKUP_QUERY_TOKEN}&scope=internal`,
  }),
  Object.freeze({
    id: 'builtin_boombeach_fandom',
    label: 'Boom Beach Wiki (Fandom)',
    urlTemplate: `https://boombeach.fandom.com/wiki/Special:Search?query=${GAME_LOOKUP_QUERY_TOKEN}&scope=internal`,
  }),
  Object.freeze({
    id: 'builtin_duckduckgo',
    label: 'DuckDuckGo (web)',
    urlTemplate: `https://duckduckgo.com/?q=${GAME_LOOKUP_QUERY_TOKEN}`,
  }),
]);

const DANGEROUS_PROTOCOLS = new Set([
  'javascript:',
  'data:',
  'file:',
  'vbscript:',
  'blob:',
  'about:',
]);

function fail(reason, message) {
  return { ok: false, reason, error: new Error(message) };
}

/**
 * Chỉ chấp nhận http/https tuyệt đối. Từ chối giao thức nguy hiểm và URL tương đối.
 * @param {unknown} raw
 * @returns {{ ok: true, url: string } | { ok: false, reason: string, error: Error }}
 */
export function validateSafeHttpUrl(raw) {
  if (raw == null || typeof raw !== 'string') {
    return fail('invalid_url', 'URL phải là chuỗi.');
  }
  const trimmed = raw.trim();
  if (!trimmed) return fail('missing_url', 'URL không được để trống.');
  const lower = trimmed.toLowerCase();
  for (const protocol of DANGEROUS_PROTOCOLS) {
    if (lower.startsWith(protocol)) {
      return fail('unsafe_protocol', `Giao thức «${protocol.replace(':', '')}» không được phép.`);
    }
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return fail('invalid_url', 'URL không hợp lệ.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return fail('unsafe_protocol', `Chỉ chấp nhận http hoặc https (nhận «${parsed.protocol}»).`);
  }
  if (!parsed.hostname) return fail('invalid_url', 'URL thiếu hostname.');
  return { ok: true, url: parsed.toString() };
}

/**
 * Kiểm tra mẫu tìm kiếm: phải là http(s) và chứa đúng một token {query}.
 */
export function validateSearchUrlTemplate(raw) {
  if (raw == null || typeof raw !== 'string') {
    return fail('invalid_url', 'Mẫu URL tìm kiếm phải là chuỗi.');
  }
  const trimmed = raw.trim();
  if (!trimmed.includes(GAME_LOOKUP_QUERY_TOKEN)) {
    return fail('missing_query_token', `Mẫu tìm kiếm phải chứa ${GAME_LOOKUP_QUERY_TOKEN}.`);
  }
  const placeholder = '__TTC_QUERY_PLACEHOLDER__';
  const probe = trimmed.split(GAME_LOOKUP_QUERY_TOKEN).join(placeholder);
  const validated = validateSafeHttpUrl(probe);
  if (!validated.ok) return validated;
  // Khôi phục token trong chuỗi đã chuẩn hóa hostname/protocol.
  const restored = validated.url.split(placeholder).join(GAME_LOOKUP_QUERY_TOKEN);
  if (!restored.includes(GAME_LOOKUP_QUERY_TOKEN)) {
    return fail('missing_query_token', `Mẫu tìm kiếm phải chứa ${GAME_LOOKUP_QUERY_TOKEN}.`);
  }
  return { ok: true, urlTemplate: restored };
}

/**
 * Dựng URL tìm kiếm chỉ từ mẫu + chuỗi truy vấn người dùng nhập.
 * Không nhận object thẻ/ghi chú để tránh lộ dữ liệu riêng tư.
 * @param {string} urlTemplate
 * @param {string} query
 */
export function buildExternalSearchUrl(urlTemplate, query) {
  const templateResult = validateSearchUrlTemplate(urlTemplate);
  if (!templateResult.ok) return templateResult;
  const text = typeof query === 'string' ? query.trim() : '';
  if (!text) return fail('empty_query', 'Nhập từ khóa trước khi mở tra cứu.');
  const encoded = encodeURIComponent(text);
  const url = templateResult.urlTemplate.split(GAME_LOOKUP_QUERY_TOKEN).join(encoded);
  const validated = validateSafeHttpUrl(url);
  if (!validated.ok) return validated;
  return { ok: true, url: validated.url, query: text };
}

/**
 * Danh sách nguồn để chọn tra cứu: builtin + nguồn kind=search đã lưu.
 * @param {Array<{ id?: string, label?: string, url?: string, kind?: string }>} [savedSources]
 */
export function listGameLookupProviders(savedSources = []) {
  const out = GAME_BUILTIN_LOOKUP_PROVIDERS.map((item) => ({
    id: item.id,
    label: item.label,
    urlTemplate: item.urlTemplate,
    builtin: true,
  }));
  for (const source of savedSources || []) {
    if (!source || source.kind !== 'search') continue;
    const checked = validateSearchUrlTemplate(source.url);
    if (!checked.ok) continue;
    out.push({
      id: String(source.id || ''),
      label: String(source.label || checked.urlTemplate),
      urlTemplate: checked.urlTemplate,
      builtin: false,
    });
  }
  return out;
}

/**
 * Mở URL ngoài. Trả về kết quả để test; không tự gọi nếu URL không an toàn.
 * @param {string} url
 * @param {{ open?: Function }} [options]
 */
export function openExternalSafeUrl(url, options = {}) {
  const validated = validateSafeHttpUrl(url);
  if (!validated.ok) return validated;
  const open =
    typeof options.open === 'function'
      ? options.open
      : typeof window !== 'undefined' && typeof window.open === 'function'
        ? window.open.bind(window)
        : null;
  if (!open) return fail('no_window_open', 'Không mở được cửa sổ trình duyệt.');
  const handle = open(validated.url, '_blank', 'noopener,noreferrer');
  if (handle && typeof handle === 'object' && 'opener' in handle) {
    try {
      handle.opener = null;
    } catch {
      // Một số trình duyệt khóa gán opener.
    }
  }
  return { ok: true, url: validated.url };
}
