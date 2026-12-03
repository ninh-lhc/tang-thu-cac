/**
 * Schema thuần vùng Game (v1): validate + normalize catalog/package/group/card.
 * Không DOM/React/FS/localStorage/IndexedDB; không import persistence Truyện.
 * Ai gọi sau này: persistence/UI Game. Test: gameSchema.test.js.
 *
 * Quyết định v1: không có levelStatKeys (stats theo từng level tự do).
 * dynamicData thừa fieldsTemplate → giữ + warning. Khóa lạ → giữ + warning.
 * cardCount/groupCount không thuộc hợp đồng chuẩn; nếu có thì giữ + warning cache.
 * G14 giữ dataVersion 1. builds / progress / upgradeHistory là khóa cộng thêm trên thẻ.
 * levels[].stats là bảng tham chiếu theo cấp. upgradeHistory trên thẻ là mốc người dùng ghi, không sinh từ levels.
 * G15: accountProfile trên package — hồ sơ tài khoản/căn cứ; không lẫn với upgradeHistory của thẻ.
 * G16: referenceSources trên package và thẻ — link/mẫu tìm kiếm thủ công; không fetch API ngoài trong schema.
 * Không có số lượng tài nguyên, chi phí tài nguyên hay đồng hồ xây dựng.
 */

import { validateSafeHttpUrl, validateSearchUrlTemplate } from './gameExternalLookup.js';

export const GAME_CATALOG_SCHEMA_KIND = 'ttc-game-catalog';
export const GAME_PACKAGE_SCHEMA_KIND = 'ttc-game-package';
export const GAME_DATA_VERSION = 1;

/** Tập valueType hợp lệ trên fieldsTemplate. */
export const GAME_FIELD_VALUE_TYPES = Object.freeze(['string', 'number', 'boolean']);
export const GAME_REFERENCE_SOURCE_KINDS = Object.freeze(['link', 'search']);

const GAME_FIELD_VALUE_TYPE_SET = new Set(GAME_FIELD_VALUE_TYPES);
const GAME_REFERENCE_SOURCE_KIND_SET = new Set(GAME_REFERENCE_SOURCE_KINDS);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function freezeResult(result) {
  return result;
}

function err(path, code, message) {
  return { path, code, message };
}

function warn(path, code, message) {
  return { path, code, message };
}

function pushUniqueId(seen, id, path, errors, label) {
  if (!id) {
    errors.push(err(path, 'missing_id', `${label} thiếu id ổn định.`));
    return;
  }
  if (seen.has(id)) {
    errors.push(err(path, 'duplicate_id', `${label} trùng id «${id}».`));
    return;
  }
  seen.add(id);
}

function asTrimmedString(value, fallback = '') {
  if (typeof value === 'string') return value.trim();
  if (value == null) return fallback;
  return String(value).trim();
}

function asFiniteNumber(value, fallback) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function isAllowedDynamicScalar(value) {
  const t = typeof value;
  return value === null || t === 'string' || t === 'number' || t === 'boolean';
}

/**
 * Nhận diện payload Truyện / backup Truyện để từ chối (không chuyển đổi).
 * @returns {{ rejected: boolean, reason?: string }}
 */
export function detectRejectedStoryPayload(raw) {
  if (!isPlainObject(raw)) return { rejected: false };
  const kind = typeof raw.schemaKind === 'string' ? raw.schemaKind.trim() : '';
  if (kind === GAME_CATALOG_SCHEMA_KIND || kind === GAME_PACKAGE_SCHEMA_KIND) {
    return { rejected: false };
  }
  if (kind && (kind.startsWith('ttc-story') || kind.includes('novel') || kind === 'tangthu-index')) {
    return { rejected: true, reason: `schemaKind «${kind}» thuộc dữ liệu Truyện/không phải Game.` };
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'backupVersion') && (raw.novels || raw.metadata)) {
    return { rejected: true, reason: 'Payload giống backup Truyện (backupVersion + metadata/novels).' };
  }
  if (Array.isArray(raw.metadata) && Object.prototype.hasOwnProperty.call(raw, 'config')) {
    return { rejected: true, reason: 'Payload giống index/catalog Truyện (metadata + config).' };
  }
  if (isPlainObject(raw.data) && Array.isArray(raw.tabsConfig)) {
    return { rejected: true, reason: 'Payload giống novel package Truyện (data + tabsConfig).' };
  }
  if (raw.storageLayout === 'sharded' && isPlainObject(raw.data)) {
    return { rejected: true, reason: 'Payload giống novel sharded Truyện (storageLayout sharded).' };
  }
  return { rejected: false };
}

function rejectIfStory(raw, errors) {
  const hit = detectRejectedStoryPayload(raw);
  if (hit.rejected) {
    errors.push(err('', 'story_payload_rejected', hit.reason));
    return true;
  }
  return false;
}

function collectUnknownKeys(raw, knownKeys, path, warnings) {
  if (!isPlainObject(raw)) return {};
  const extras = {};
  for (const key of Object.keys(raw)) {
    if (knownKeys.has(key)) continue;
    extras[key] = cloneJson(raw[key]);
    const cacheHint =
      key === 'cardCount' || key === 'groupCount'
        ? ' Cache đếm không có thẩm quyền; có thể tính lại từ package.'
        : '';
    warnings.push(
      warn(
        path ? `${path}.${key}` : key,
        key === 'cardCount' || key === 'groupCount' ? 'non_authoritative_count_cache' : 'unknown_key_preserved',
        `Giữ khóa không thuộc hợp đồng chuẩn «${key}».${cacheHint}`
      )
    );
  }
  return extras;
}

function normalizeStringList(rawList, path, errors, warnings, { allowEmpty = true } = {}) {
  if (rawList == null) return [];
  if (!Array.isArray(rawList)) {
    errors.push(err(path, 'invalid_type', `${path} phải là mảng chuỗi.`));
    return [];
  }
  const out = [];
  rawList.forEach((item, index) => {
    if (typeof item !== 'string') {
      warnings.push(
        warn(`${path}[${index}]`, 'coerced_skipped', `Bỏ phần tử không phải chuỗi tại ${path}[${index}].`)
      );
      return;
    }
    const trimmed = item.trim();
    if (!trimmed && !allowEmpty) return;
    if (trimmed) out.push(trimmed);
  });
  return out;
}

function normalizeFieldsTemplate(rawFields, path, errors, warnings) {
  if (rawFields == null) return [];
  if (!Array.isArray(rawFields)) {
    errors.push(err(path, 'invalid_type', `${path} phải là mảng.`));
    return [];
  }
  const seen = new Set();
  const out = [];
  rawFields.forEach((field, index) => {
    const fieldPath = `${path}[${index}]`;
    if (!isPlainObject(field)) {
      errors.push(err(fieldPath, 'invalid_type', `Phần tử fieldsTemplate phải là object.`));
      return;
    }
    const id = asTrimmedString(field.id);
    pushUniqueId(seen, id, `${fieldPath}.id`, errors, 'Field');
    const label = asTrimmedString(field.label, id);
    let valueType = asTrimmedString(field.valueType, 'string');
    if (!GAME_FIELD_VALUE_TYPE_SET.has(valueType)) {
      errors.push(
        err(
          `${fieldPath}.valueType`,
          'invalid_value_type',
          `valueType «${valueType}» không hợp lệ; chỉ nhận: ${GAME_FIELD_VALUE_TYPES.join(', ')}.`
        )
      );
      valueType = 'string';
    }
    const known = new Set(['id', 'label', 'valueType']);
    const extras = collectUnknownKeys(field, known, fieldPath, warnings);
    out.push({ id, label: label || id, valueType, ...extras });
  });
  return out;
}

function normalizeStatsObject(rawStats, path, errors, warnings, noun = 'Stat') {
  if (rawStats == null) return {};
  if (!isPlainObject(rawStats)) {
    errors.push(err(path, 'invalid_type', `${path} phải là object.`));
    return {};
  }
  const out = {};
  for (const [key, value] of Object.entries(rawStats)) {
    const statKey = asTrimmedString(key);
    if (!statKey) {
      warnings.push(warn(path, 'empty_stat_key_skipped', `Bỏ khóa rỗng tại ${path}.`));
      continue;
    }
    if (!isAllowedDynamicScalar(value)) {
      errors.push(
        err(`${path}.${statKey}`, 'invalid_stat_value', `${noun} «${statKey}» chỉ nhận string|number|boolean|null.`)
      );
      continue;
    }
    out[statKey] = value;
  }
  return out;
}

function readText(value, path, errors, label, { required = false, requiredCode = 'missing_text' } = {}) {
  if (value == null) {
    if (required) errors.push(err(path, requiredCode, `${label} là bắt buộc.`));
    return '';
  }
  if (typeof value !== 'string') {
    errors.push(err(path, 'invalid_type', `${label} phải là chuỗi.`));
    return '';
  }
  const trimmed = value.trim();
  if (!trimmed && required) errors.push(err(path, requiredCode, `${label} là bắt buộc.`));
  return trimmed;
}

function normalizeBuilds(rawBuilds, path, errors, warnings) {
  if (rawBuilds == null) return [];
  if (!Array.isArray(rawBuilds)) {
    errors.push(err(path, 'invalid_type', `${path} phải là mảng.`));
    return [];
  }
  const seen = new Set();
  const out = [];
  rawBuilds.forEach((build, index) => {
    const buildPath = `${path}[${index}]`;
    if (!isPlainObject(build)) {
      errors.push(err(buildPath, 'invalid_type', 'Build phải là object.'));
      return;
    }
    const id = asTrimmedString(build.id);
    pushUniqueId(seen, id, `${buildPath}.id`, errors, 'Build');
    const name = readText(build.name, `${buildPath}.name`, errors, 'Tên build', {
      required: true,
      requiredCode: 'missing_name',
    });
    const description = readText(build.description, `${buildPath}.description`, errors, 'Mô tả build');
    const sortOrder = asFiniteNumber(build.sortOrder, (index + 1) * 10);
    const entries = normalizeStatsObject(build.entries, `${buildPath}.entries`, errors, warnings, 'Mục cấu hình');
    const known = new Set(['id', 'name', 'description', 'sortOrder', 'entries']);
    const extras = collectUnknownKeys(build, known, buildPath, warnings);
    out.push({ id, name, description, sortOrder, entries, ...extras });
  });
  return out;
}

function normalizeProgress(rawProgress, path, errors, warnings) {
  if (rawProgress == null) return { current: '', target: '', note: '' };
  if (!isPlainObject(rawProgress)) {
    errors.push(err(path, 'invalid_type', `${path} phải là object.`));
    return { current: '', target: '', note: '' };
  }
  const current = readText(rawProgress.current, `${path}.current`, errors, 'Tiến trình hiện tại');
  const target = readText(rawProgress.target, `${path}.target`, errors, 'Mục tiêu tiến trình');
  const note = readText(rawProgress.note, `${path}.note`, errors, 'Ghi chú tiến trình');
  const known = new Set(['current', 'target', 'note']);
  const extras = collectUnknownKeys(rawProgress, known, path, warnings);
  return { current, target, note, ...extras };
}

function normalizeUpgradeHistory(rawHistory, path, errors, warnings) {
  if (rawHistory == null) return [];
  if (!Array.isArray(rawHistory)) {
    errors.push(err(path, 'invalid_type', `${path} phải là mảng.`));
    return [];
  }
  const seen = new Set();
  const out = [];
  rawHistory.forEach((event, index) => {
    const eventPath = `${path}[${index}]`;
    if (!isPlainObject(event)) {
      errors.push(err(eventPath, 'invalid_type', 'Mốc nâng cấp phải là object.'));
      return;
    }
    const id = asTrimmedString(event.id);
    pushUniqueId(seen, id, `${eventPath}.id`, errors, 'Mốc nâng cấp');
    const at = readText(event.at, `${eventPath}.at`, errors, 'Thời điểm nâng cấp', {
      required: true,
      requiredCode: 'missing_time',
    });
    const fromLabel = readText(event.fromLabel, `${eventPath}.fromLabel`, errors, 'Mức trước');
    const toLabel = readText(event.toLabel, `${eventPath}.toLabel`, errors, 'Mức sau');
    const note = readText(event.note, `${eventPath}.note`, errors, 'Ghi chú nâng cấp');
    const statChanges = normalizeStatsObject(
      event.statChanges,
      `${eventPath}.statChanges`,
      errors,
      warnings,
      'Thay đổi chỉ số'
    );
    const known = new Set(['id', 'at', 'fromLabel', 'toLabel', 'statChanges', 'note']);
    const extras = collectUnknownKeys(event, known, eventPath, warnings);
    out.push({ id, at, fromLabel, toLabel, statChanges, note, ...extras });
  });
  return out;
}

function emptyAccountProfile() {
  return { basics: {}, nextRequirements: [], upgradeHistory: [] };
}

function normalizeReferenceSources(rawSources, path, errors, warnings) {
  if (rawSources == null) return [];
  if (!Array.isArray(rawSources)) {
    errors.push(err(path, 'invalid_type', `${path} phải là mảng.`));
    return [];
  }
  const seen = new Set();
  const out = [];
  rawSources.forEach((source, index) => {
    const sourcePath = `${path}[${index}]`;
    if (!isPlainObject(source)) {
      errors.push(err(sourcePath, 'invalid_type', 'Nguồn tham khảo phải là object.'));
      return;
    }
    const id = asTrimmedString(source.id);
    pushUniqueId(seen, id, `${sourcePath}.id`, errors, 'Nguồn');
    const label = readText(source.label, `${sourcePath}.label`, errors, 'Nhãn nguồn', {
      required: true,
      requiredCode: 'missing_label',
    });
    let kind = asTrimmedString(source.kind, 'link');
    if (!GAME_REFERENCE_SOURCE_KIND_SET.has(kind)) {
      errors.push(
        err(
          `${sourcePath}.kind`,
          'invalid_reference_kind',
          `kind «${kind}» không hợp lệ; chỉ nhận: ${GAME_REFERENCE_SOURCE_KINDS.join(', ')}.`
        )
      );
      kind = 'link';
    }
    const rawUrl = source.url;
    let url = '';
    if (kind === 'search') {
      const checked = validateSearchUrlTemplate(rawUrl);
      if (!checked.ok) {
        errors.push(
          err(
            `${sourcePath}.url`,
            checked.reason || 'invalid_url',
            checked.error?.message || 'Mẫu URL tìm kiếm không hợp lệ.'
          )
        );
      } else {
        url = checked.urlTemplate;
      }
    } else {
      const checked = validateSafeHttpUrl(rawUrl);
      if (!checked.ok) {
        errors.push(
          err(
            `${sourcePath}.url`,
            checked.reason || 'invalid_url',
            checked.error?.message || 'URL nguồn không hợp lệ.'
          )
        );
      } else {
        url = checked.url;
      }
    }
    const sortOrder = asFiniteNumber(source.sortOrder, (index + 1) * 10);
    const note = readText(source.note, `${sourcePath}.note`, errors, 'Ghi chú nguồn');
    const known = new Set(['id', 'label', 'url', 'kind', 'sortOrder', 'note']);
    const extras = collectUnknownKeys(source, known, sourcePath, warnings);
    out.push({ id, label, url, kind, sortOrder, note, ...extras });
  });
  return out;
}

function normalizeAccountRequirements(rawList, path, errors, warnings) {
  if (rawList == null) return [];
  if (!Array.isArray(rawList)) {
    errors.push(err(path, 'invalid_type', `${path} phải là mảng.`));
    return [];
  }
  const seen = new Set();
  const out = [];
  rawList.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;
    if (!isPlainObject(item)) {
      errors.push(err(itemPath, 'invalid_type', 'Điều kiện nâng cấp phải là object.'));
      return;
    }
    const id = asTrimmedString(item.id);
    pushUniqueId(seen, id, `${itemPath}.id`, errors, 'Điều kiện');
    const label = readText(item.label, `${itemPath}.label`, errors, 'Nhãn điều kiện', {
      required: true,
      requiredCode: 'missing_label',
    });
    const note = readText(item.note, `${itemPath}.note`, errors, 'Ghi chú điều kiện');
    let met = false;
    if (item.met != null) {
      if (typeof item.met !== 'boolean') {
        errors.push(err(`${itemPath}.met`, 'invalid_type', 'met phải là boolean nếu có.'));
      } else {
        met = item.met;
      }
    }
    const sortOrder = asFiniteNumber(item.sortOrder, (index + 1) * 10);
    const known = new Set(['id', 'label', 'note', 'met', 'sortOrder']);
    const extras = collectUnknownKeys(item, known, itemPath, warnings);
    out.push({ id, label, note, met, sortOrder, ...extras });
  });
  return out;
}

function normalizeAccountUpgradeHistory(rawHistory, path, errors, warnings) {
  if (rawHistory == null) return [];
  if (!Array.isArray(rawHistory)) {
    errors.push(err(path, 'invalid_type', `${path} phải là mảng.`));
    return [];
  }
  const seen = new Set();
  const out = [];
  rawHistory.forEach((event, index) => {
    const eventPath = `${path}[${index}]`;
    if (!isPlainObject(event)) {
      errors.push(err(eventPath, 'invalid_type', 'Mốc nâng cấp căn cứ phải là object.'));
      return;
    }
    const id = asTrimmedString(event.id);
    pushUniqueId(seen, id, `${eventPath}.id`, errors, 'Mốc căn cứ');
    const at = readText(event.at, `${eventPath}.at`, errors, 'Thời điểm nâng cấp căn cứ', {
      required: true,
      requiredCode: 'missing_time',
    });
    const fromLabel = readText(event.fromLabel, `${eventPath}.fromLabel`, errors, 'Mốc trước');
    const toLabel = readText(event.toLabel, `${eventPath}.toLabel`, errors, 'Mốc sau');
    const requirementsNote = readText(
      event.requirementsNote,
      `${eventPath}.requirementsNote`,
      errors,
      'Điều kiện liên quan'
    );
    const note = readText(event.note, `${eventPath}.note`, errors, 'Ghi chú mốc căn cứ');
    const changes = normalizeStatsObject(
      event.changes,
      `${eventPath}.changes`,
      errors,
      warnings,
      'Thay đổi sau nâng cấp'
    );
    const known = new Set(['id', 'at', 'fromLabel', 'toLabel', 'requirementsNote', 'changes', 'note']);
    const extras = collectUnknownKeys(event, known, eventPath, warnings);
    out.push({ id, at, fromLabel, toLabel, requirementsNote, changes, note, ...extras });
  });
  return out;
}

/**
 * Hồ sơ tài khoản/căn cứ trên package. Không liên quan upgradeHistory của thẻ.
 */
export function normalizeGameAccountProfile(raw, path = 'accountProfile') {
  const errors = [];
  const warnings = [];
  const value = normalizeAccountProfileInternal(raw, path, errors, warnings);
  if (errors.length > 0) {
    return freezeResult({ ok: false, value: null, errors, warnings });
  }
  return freezeResult({ ok: true, value, errors, warnings });
}

function normalizeAccountProfileInternal(raw, path, errors, warnings) {
  if (raw == null) return emptyAccountProfile();
  if (!isPlainObject(raw)) {
    errors.push(err(path, 'invalid_type', `${path} phải là object.`));
    return emptyAccountProfile();
  }
  const basics = normalizeStatsObject(raw.basics, `${path}.basics`, errors, warnings, 'Trường hồ sơ');
  const nextRequirements = normalizeAccountRequirements(
    raw.nextRequirements,
    `${path}.nextRequirements`,
    errors,
    warnings
  );
  const upgradeHistory = normalizeAccountUpgradeHistory(
    raw.upgradeHistory,
    `${path}.upgradeHistory`,
    errors,
    warnings
  );
  const known = new Set(['basics', 'nextRequirements', 'upgradeHistory']);
  const extras = collectUnknownKeys(raw, known, path, warnings);
  return { basics, nextRequirements, upgradeHistory, ...extras };
}

function normalizeLevels(rawLevels, path, errors, warnings) {
  if (rawLevels == null) return [];
  if (!Array.isArray(rawLevels)) {
    errors.push(err(path, 'invalid_type', `${path} phải là mảng.`));
    return [];
  }
  const seen = new Set();
  const out = [];
  rawLevels.forEach((level, index) => {
    const levelPath = `${path}[${index}]`;
    if (!isPlainObject(level)) {
      errors.push(err(levelPath, 'invalid_type', `Level phải là object.`));
      return;
    }
    const id = asTrimmedString(level.id);
    pushUniqueId(seen, id, `${levelPath}.id`, errors, 'Level');
    const label = asTrimmedString(level.label, id);
    const sortOrder = asFiniteNumber(level.sortOrder, (index + 1) * 10);
    const stats = normalizeStatsObject(level.stats, `${levelPath}.stats`, errors, warnings);
    const known = new Set(['id', 'label', 'sortOrder', 'stats']);
    const extras = collectUnknownKeys(level, known, levelPath, warnings);
    out.push({ id, label: label || id, sortOrder, stats, ...extras });
  });
  return out;
}

function normalizeDynamicData(rawData, fieldsTemplate, path, errors, warnings) {
  if (rawData == null) return {};
  if (!isPlainObject(rawData)) {
    errors.push(err(path, 'invalid_type', `${path} phải là object.`));
    return {};
  }
  const knownFieldIds = new Set((fieldsTemplate || []).map((f) => f.id));
  const out = {};
  for (const [key, value] of Object.entries(rawData)) {
    const fieldId = asTrimmedString(key);
    if (!fieldId) {
      warnings.push(warn(path, 'empty_dynamic_key_skipped', `Bỏ khóa dynamicData rỗng.`));
      continue;
    }
    if (!isAllowedDynamicScalar(value)) {
      errors.push(
        err(
          `${path}.${fieldId}`,
          'invalid_dynamic_value',
          `dynamicData.«${fieldId}» chỉ nhận string|number|boolean|null; không suy diễn kiểu.`
        )
      );
      continue;
    }
    if (!knownFieldIds.has(fieldId)) {
      warnings.push(
        warn(
          `${path}.${fieldId}`,
          'dynamic_field_not_in_template',
          `Giữ dynamicData.«${fieldId}» dù không có trong fieldsTemplate hiện tại.`
        )
      );
    }
    out[fieldId] = value;
  }
  return out;
}

/**
 * @returns {{ ok: boolean, errors: Array<{path:string,code:string,message:string}> }}
 */
export function validateGameCatalog(raw) {
  const { ok, errors } = normalizeGameCatalog(raw);
  return { ok, errors };
}

/**
 * Chuẩn hóa catalog Game. Không mutate input.
 * @returns {{ ok: boolean, value: object|null, errors: array, warnings: array }}
 */
export function normalizeGameCatalog(raw) {
  const errors = [];
  const warnings = [];
  if (raw == null || !isPlainObject(raw)) {
    return freezeResult({
      ok: false,
      value: null,
      errors: [err('', 'invalid_type', 'Catalog Game phải là object.')],
      warnings,
    });
  }
  if (rejectIfStory(raw, errors)) {
    return freezeResult({ ok: false, value: null, errors, warnings });
  }

  const schemaKind = asTrimmedString(raw.schemaKind);
  if (schemaKind !== GAME_CATALOG_SCHEMA_KIND) {
    errors.push(
      err(
        'schemaKind',
        'invalid_schema_kind',
        `schemaKind phải là «${GAME_CATALOG_SCHEMA_KIND}» (nhận «${schemaKind || '(trống)'}»).`
      )
    );
  }

  let dataVersion = raw.dataVersion;
  if (dataVersion == null) {
    dataVersion = GAME_DATA_VERSION;
    warnings.push(warn('dataVersion', 'default_data_version', `Gán dataVersion mặc định ${GAME_DATA_VERSION}.`));
  } else if (!Number.isInteger(dataVersion) || dataVersion < 1) {
    errors.push(err('dataVersion', 'invalid_data_version', 'dataVersion phải là số nguyên >= 1.'));
  } else if (dataVersion !== GAME_DATA_VERSION) {
    errors.push(
      err(
        'dataVersion',
        'unsupported_data_version',
        `dataVersion ${dataVersion} chưa được hỗ trợ (v1 chỉ nhận ${GAME_DATA_VERSION}).`
      )
    );
  }

  if (raw.games != null && !Array.isArray(raw.games)) {
    errors.push(err('games', 'invalid_type', 'games phải là mảng.'));
  }
  const gamesIn = Array.isArray(raw.games) ? raw.games : [];
  const seenGameIds = new Set();
  const games = [];
  gamesIn.forEach((game, index) => {
    const gamePath = `games[${index}]`;
    if (!isPlainObject(game)) {
      errors.push(err(gamePath, 'invalid_type', 'Phần tử games phải là object.'));
      return;
    }
    const id = asTrimmedString(game.id);
    pushUniqueId(seenGameIds, id, `${gamePath}.id`, errors, 'Game');
    const title = asTrimmedString(game.title);
    const folderName = asTrimmedString(game.folderName);
    const blurb = asTrimmedString(game.blurb);
    const cover = asTrimmedString(game.cover);
    const updatedAt = asTrimmedString(game.updatedAt);
    const known = new Set(['id', 'title', 'folderName', 'blurb', 'cover', 'updatedAt']);
    const extras = collectUnknownKeys(game, known, gamePath, warnings);
    games.push({
      id,
      title,
      folderName,
      blurb,
      cover,
      updatedAt,
      ...extras,
    });
  });

  const knownRoot = new Set(['schemaKind', 'dataVersion', 'games', 'updatedAt']);
  const rootExtras = collectUnknownKeys(raw, knownRoot, '', warnings);
  const updatedAt = asTrimmedString(raw.updatedAt);

  if (errors.length > 0) {
    return freezeResult({ ok: false, value: null, errors, warnings });
  }

  return freezeResult({
    ok: true,
    value: {
      schemaKind: GAME_CATALOG_SCHEMA_KIND,
      dataVersion: GAME_DATA_VERSION,
      updatedAt,
      games,
      ...rootExtras,
    },
    errors,
    warnings,
  });
}

/**
 * @returns {{ ok: boolean, errors: array }}
 */
export function validateGamePackage(raw, options = {}) {
  const { ok, errors } = normalizeGamePackage(raw, options);
  return { ok, errors };
}

/**
 * Chuẩn hóa package một game (manifest + groups; cards tùy chọn nhúng để kiểm thử).
 * Không mutate input. Không tạo đường dẫn từ folderName.
 * @param {{ fieldsTemplateByGroupId?: Record<string, array> }} [options]
 */
export function normalizeGamePackage(raw, options = {}) {
  const errors = [];
  const warnings = [];
  if (raw == null || !isPlainObject(raw)) {
    return freezeResult({
      ok: false,
      value: null,
      errors: [err('', 'invalid_type', 'Game package phải là object.')],
      warnings,
    });
  }
  if (rejectIfStory(raw, errors)) {
    return freezeResult({ ok: false, value: null, errors, warnings });
  }

  const schemaKind = asTrimmedString(raw.schemaKind);
  if (schemaKind !== GAME_PACKAGE_SCHEMA_KIND) {
    errors.push(
      err(
        'schemaKind',
        'invalid_schema_kind',
        `schemaKind phải là «${GAME_PACKAGE_SCHEMA_KIND}» (nhận «${schemaKind || '(trống)'}»).`
      )
    );
  }

  const id = asTrimmedString(raw.id);
  if (!id) errors.push(err('id', 'missing_id', 'Game package thiếu id ổn định.'));

  let dataVersion = raw.dataVersion;
  if (dataVersion == null) {
    dataVersion = GAME_DATA_VERSION;
    warnings.push(warn('dataVersion', 'default_data_version', `Gán dataVersion mặc định ${GAME_DATA_VERSION}.`));
  } else if (!Number.isInteger(dataVersion) || dataVersion < 1) {
    errors.push(err('dataVersion', 'invalid_data_version', 'dataVersion phải là số nguyên >= 1.'));
  } else if (dataVersion !== GAME_DATA_VERSION) {
    errors.push(
      err(
        'dataVersion',
        'unsupported_data_version',
        `dataVersion ${dataVersion} chưa được hỗ trợ (v1 chỉ nhận ${GAME_DATA_VERSION}).`
      )
    );
  }

  const title = asTrimmedString(raw.title);
  const blurb = asTrimmedString(raw.blurb);
  const cover = asTrimmedString(raw.cover);
  const folderName = asTrimmedString(raw.folderName);
  const updatedAt = asTrimmedString(raw.updatedAt);
  const wikiExactMatchOnly = Boolean(raw.wikiExactMatchOnly);

  if (raw.groups != null && !Array.isArray(raw.groups)) {
    errors.push(err('groups', 'invalid_type', 'groups phải là mảng.'));
  }
  const groupsIn = Array.isArray(raw.groups) ? raw.groups : [];
  const seenGroupIds = new Set();
  const seenCardIds = new Set();
  const groups = [];

  groupsIn.forEach((group, index) => {
    const groupPath = `groups[${index}]`;
    const normalizedGroup = normalizeGameGroupInternal(group, groupPath, errors, warnings, {
      seenGroupIds,
      seenCardIds,
      fieldsTemplateOverride: null,
    });
    if (normalizedGroup) groups.push(normalizedGroup);
  });

  const accountProfile = normalizeAccountProfileInternal(
    raw.accountProfile,
    'accountProfile',
    errors,
    warnings
  );
  const referenceSources = normalizeReferenceSources(
    raw.referenceSources,
    'referenceSources',
    errors,
    warnings
  );

  const knownRoot = new Set([
    'schemaKind',
    'dataVersion',
    'id',
    'title',
    'blurb',
    'cover',
    'folderName',
    'storageLayout',
    'groups',
    'wikiExactMatchOnly',
    'updatedAt',
    'accountProfile',
    'referenceSources',
  ]);
  const rootExtras = collectUnknownKeys(raw, knownRoot, '', warnings);

  // storageLayout là gợi ý persistence sau này; G1 chỉ giữ chuỗi nếu có.
  let storageLayout = raw.storageLayout;
  if (storageLayout != null && typeof storageLayout !== 'string') {
    errors.push(err('storageLayout', 'invalid_type', 'storageLayout phải là chuỗi nếu có.'));
    storageLayout = undefined;
  } else if (typeof storageLayout === 'string') {
    storageLayout = storageLayout.trim();
  }

  if (errors.length > 0) {
    return freezeResult({ ok: false, value: null, errors, warnings });
  }

  const value = {
    schemaKind: GAME_PACKAGE_SCHEMA_KIND,
    dataVersion: GAME_DATA_VERSION,
    id,
    title,
    blurb,
    cover,
    folderName,
    wikiExactMatchOnly,
    updatedAt,
    accountProfile,
    referenceSources,
    groups,
    ...rootExtras,
  };
  if (storageLayout) value.storageLayout = storageLayout;

  // options reserved for future expectedCatalogGameId checks
  if (options && options.expectedGameId && options.expectedGameId !== id) {
    return freezeResult({
      ok: false,
      value: null,
      errors: [
        err(
          'id',
          'catalog_id_mismatch',
          `Package id «${id}» không khớp catalog id «${options.expectedGameId}».`
        ),
      ],
      warnings,
    });
  }

  return freezeResult({ ok: true, value, errors, warnings });
}

function normalizeGameGroupInternal(group, groupPath, errors, warnings, ctx) {
  if (!isPlainObject(group)) {
    errors.push(err(groupPath, 'invalid_type', 'Group phải là object.'));
    return null;
  }
  const id = asTrimmedString(group.id);
  pushUniqueId(ctx.seenGroupIds, id, `${groupPath}.id`, errors, 'Group');
  const label = asTrimmedString(group.label, id);
  const sortOrder = asFiniteNumber(group.sortOrder, 0);
  const fieldsTemplate = normalizeFieldsTemplate(
    group.fieldsTemplate,
    `${groupPath}.fieldsTemplate`,
    errors,
    warnings
  );

  let cards;
  if (group.cards != null) {
    if (!Array.isArray(group.cards)) {
      errors.push(err(`${groupPath}.cards`, 'invalid_type', 'cards phải là mảng nếu có.'));
    } else {
      cards = [];
      group.cards.forEach((card, cardIndex) => {
        const cardPath = `${groupPath}.cards[${cardIndex}]`;
        const normalizedCard = normalizeGameCardInternal(card, cardPath, errors, warnings, {
          seenCardIds: ctx.seenCardIds,
          defaultGroupId: id,
          fieldsTemplate,
        });
        if (normalizedCard) cards.push(normalizedCard);
      });
    }
  }

  // levelStatKeys cố ý không thuộc hợp đồng v1 — nếu có thì giữ như khóa lạ + warning riêng.
  const known = new Set(['id', 'label', 'sortOrder', 'fieldsTemplate', 'cards', 'defaultLevelIds']);
  const extras = collectUnknownKeys(group, known, groupPath, warnings);
  if (Object.prototype.hasOwnProperty.call(group, 'levelStatKeys')) {
    warnings.push(
      warn(
        `${groupPath}.levelStatKeys`,
        'level_stat_keys_not_in_v1',
        'levelStatKeys không thuộc schema Game v1; stats nằm trên từng level. Khóa được giữ nguyên nếu có.'
      )
    );
  }

  let defaultLevelIds;
  if (group.defaultLevelIds != null) {
    defaultLevelIds = normalizeStringList(
      group.defaultLevelIds,
      `${groupPath}.defaultLevelIds`,
      errors,
      warnings
    );
  }

  const out = {
    id,
    label: label || id,
    sortOrder,
    fieldsTemplate,
    ...extras,
  };
  if (defaultLevelIds) out.defaultLevelIds = defaultLevelIds;
  if (cards) out.cards = cards;
  return out;
}

/**
 * Normalize một group đơn lẻ (không cần package).
 */
export function normalizeGameGroup(raw) {
  const errors = [];
  const warnings = [];
  if (raw == null || !isPlainObject(raw)) {
    return freezeResult({
      ok: false,
      value: null,
      errors: [err('', 'invalid_type', 'Group phải là object.')],
      warnings,
    });
  }
  const value = normalizeGameGroupInternal(raw, '', errors, warnings, {
    seenGroupIds: new Set(),
    seenCardIds: new Set(),
  });
  if (errors.length > 0 || !value) {
    return freezeResult({ ok: false, value: null, errors, warnings });
  }
  return freezeResult({ ok: true, value, errors, warnings });
}

export function validateGameGroup(raw) {
  const { ok, errors } = normalizeGameGroup(raw);
  return { ok, errors };
}

function normalizeGameCardInternal(card, cardPath, errors, warnings, ctx) {
  if (!isPlainObject(card)) {
    errors.push(err(cardPath, 'invalid_type', 'Card phải là object.'));
    return null;
  }
  const id = asTrimmedString(card.id);
  pushUniqueId(ctx.seenCardIds, id, `${cardPath}.id`, errors, 'Card');

  let groupId = asTrimmedString(card.groupId);
  if (!groupId && ctx.defaultGroupId) {
    groupId = ctx.defaultGroupId;
    warnings.push(
      warn(`${cardPath}.groupId`, 'default_group_id', `Gán groupId mặc định «${groupId}» từ nhóm chứa.`)
    );
  }
  if (!groupId) {
    errors.push(err(`${cardPath}.groupId`, 'missing_group_id', 'Card thiếu groupId.'));
  } else if (ctx.defaultGroupId && groupId !== ctx.defaultGroupId) {
    errors.push(
      err(
        `${cardPath}.groupId`,
        'group_id_mismatch',
        `Card groupId «${groupId}» không khớp nhóm chứa «${ctx.defaultGroupId}».`
      )
    );
  }

  const name = asTrimmedString(card.name);
  if (!name) {
    errors.push(err(`${cardPath}.name`, 'missing_name', 'Card thiếu name.'));
  }

  const avatar = asTrimmedString(card.avatar);
  let notes = '';
  if (card.notes == null) {
    notes = '';
  } else if (typeof card.notes === 'string') {
    notes = card.notes;
  } else {
    errors.push(
      err(`${cardPath}.notes`, 'invalid_type', 'notes phải là chuỗi (có thể chứa cú pháp [[Tên]]).')
    );
  }

  const tags = normalizeStringList(card.tags, `${cardPath}.tags`, errors, warnings);
  const aliases = normalizeStringList(card.aliases, `${cardPath}.aliases`, errors, warnings);
  const images = normalizeStringList(card.images, `${cardPath}.images`, errors, warnings);
  const fieldsTemplate = Array.isArray(ctx.fieldsTemplate) ? ctx.fieldsTemplate : [];
  const dynamicData = normalizeDynamicData(
    card.dynamicData,
    fieldsTemplate,
    `${cardPath}.dynamicData`,
    errors,
    warnings
  );
  const levels = normalizeLevels(card.levels, `${cardPath}.levels`, errors, warnings);
  const builds = normalizeBuilds(card.builds, `${cardPath}.builds`, errors, warnings);
  const progress = normalizeProgress(card.progress, `${cardPath}.progress`, errors, warnings);
  const upgradeHistory = normalizeUpgradeHistory(
    card.upgradeHistory,
    `${cardPath}.upgradeHistory`,
    errors,
    warnings
  );
  const referenceSources = normalizeReferenceSources(
    card.referenceSources,
    `${cardPath}.referenceSources`,
    errors,
    warnings
  );
  const updatedAt = asTrimmedString(card.updatedAt);

  const known = new Set([
    'id',
    'groupId',
    'name',
    'avatar',
    'images',
    'tags',
    'aliases',
    'notes',
    'dynamicData',
    'levels',
    'builds',
    'progress',
    'upgradeHistory',
    'referenceSources',
    'updatedAt',
  ]);
  const extras = collectUnknownKeys(card, known, cardPath, warnings);

  return {
    id,
    groupId,
    name,
    avatar,
    images,
    tags,
    aliases,
    notes,
    dynamicData,
    levels,
    builds,
    progress,
    upgradeHistory,
    referenceSources,
    updatedAt,
    ...extras,
  };
}

/**
 * Normalize một card; truyền fieldsTemplate của nhóm để cảnh báo dynamicData thừa template.
 * @param {object} raw
 * @param {{ fieldsTemplate?: array, defaultGroupId?: string }} [options]
 */
export function normalizeGameCard(raw, options = {}) {
  const errors = [];
  const warnings = [];
  if (raw == null || !isPlainObject(raw)) {
    return freezeResult({
      ok: false,
      value: null,
      errors: [err('', 'invalid_type', 'Card phải là object.')],
      warnings,
    });
  }
  const value = normalizeGameCardInternal(raw, '', errors, warnings, {
    seenCardIds: new Set(),
    defaultGroupId: options.defaultGroupId || null,
    fieldsTemplate: options.fieldsTemplate || [],
  });
  if (errors.length > 0 || !value) {
    return freezeResult({ ok: false, value: null, errors, warnings });
  }
  return freezeResult({ ok: true, value, errors, warnings });
}

export function validateGameCard(raw, options = {}) {
  const { ok, errors } = normalizeGameCard(raw, options);
  return { ok, errors };
}

/** Deep-freeze nhẹ cho test bất biến — không dùng structuredClone lên proxy. */
export function assertInputNotMutated(originalSnapshot, currentInput) {
  return JSON.stringify(originalSnapshot) === JSON.stringify(currentInput);
}

/** Tiện ích test/gọi lại: clone JSON thuần. */
export function cloneGameJson(value) {
  return cloneJson(value);
}
