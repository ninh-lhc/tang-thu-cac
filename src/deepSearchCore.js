/**
 * Logic tìm kiếm thư viện dùng chung cho Worker và fallback main thread.
 * Gom chuẩn hóa query và metadata hit vào một chỗ để giảm lệch behavior.
 * Giữ file này thuần để test nhanh và tái sử dụng ở nhiều luồng.
 */
import { normalizeSearchText } from './lib/normalizeSearchText.js';

function normalizeSearchQuery(query) {
  return normalizeSearchText(query);
}

function includesNormalized(text, normalizedQuery) {
  return normalizeSearchText(text).includes(normalizedQuery);
}

function appendMetadataHits(novelsMetadata, q, res) {
  (novelsMetadata || []).forEach((novel) => {
    if (
      includesNormalized(novel.title, q) ||
      includesNormalized(novel.author, q) ||
      includesNormalized(novel.review, q) ||
      novel.tags?.some((tag) => includesNormalized(tag, q))
    ) {
      res.push({
        novelId: novel.id,
        novelTitle: novel.title,
        location: 'Thông tin truyện',
        snippet: novel.review || novel.title,
      });
    }
  });
}

function* timelineOwners(entity) {
  yield entity;
  for (const member of entity.members || []) {
    if (member?.id) yield member;
  }
}

function* milestoneSearchRows(novel, lonId, nhoId, entity) {
  for (const owner of timelineOwners(entity)) {
    for (const ms of owner.milestones || []) {
      const snippet = [ms.title, ms.event].filter(Boolean).join('\n').trim();
      if (!snippet) continue;
      const member = owner !== entity;
      yield {
        haystack: normalizeSearchText(snippet),
        result: {
          novelId: novel.id, novelTitle: novel.title, tabLonId: lonId, tabNhoId: nhoId,
          entityId: entity.id, ...(member && { memberId: owner.id, milestoneId: ms.id }),
          location: 'Sự kiện Ch.' + ms.chapter + ' — ' + (member ? entity.name + ' › ' : '') + owner.name,
          snippet,
        },
      };
    }
  }
}

// Giữ riêng từng thẻ trùng tên, kể cả khi cùng nằm trong một tab.
export function searchCardNames(novel, query) {
  const q = normalizeSearchQuery(query);
  if (!q) return [];
  const results = [];
  for (const [tabLonId, section] of Object.entries(novel?.data || {})) {
    if (!section || typeof section !== 'object') continue;
    const parent = novel.tabsConfig?.find(t => t.id === tabLonId);
    for (const [tabNhoId, tab] of Object.entries(section)) {
      if (!Array.isArray(tab?.entities)) continue;
      const child = parent?.subTabs?.find(t => t.id === tabNhoId);
      const location = [parent?.label || tabLonId, child?.label || tabNhoId].join(' › ');
      for (const card of tab.entities) {
        if (card?.id && includesNormalized(card.name, q)) {
          results.push({ novelId: novel.id, novelTitle: novel.title, tabLonId, tabNhoId,
            entityId: card.id, location, snippet: card.name });
        }
      }
    }
  }
  return results;
}

export function searchNovelData(novel, q, res) {
  const normalizedQuery = normalizeSearchQuery(q);
  if (!normalizedQuery || !novel?.data) return;
  Object.keys(novel.data).forEach((lonId) => {
    const lonData = novel.data[lonId];
    if (typeof lonData !== 'object' || !lonData) return;
    Object.keys(lonData).forEach((nhoId) => {
      const nhoData = lonData[nhoId];
      if (typeof nhoData === 'string' && includesNormalized(nhoData, normalizedQuery)) {
        res.push({
          novelId: novel.id,
          tabLonId: lonId,
          tabNhoId: nhoId,
          novelTitle: novel.title,
          location: 'Nội dung',
          snippet: nhoData,
        });
      } else if (nhoData && typeof nhoData === 'object') {
        if (includesNormalized(nhoData.overview, normalizedQuery))
          res.push({
            novelId: novel.id,
            tabLonId: lonId,
            tabNhoId: nhoId,
            novelTitle: novel.title,
            location: 'Tổng quan mục',
            snippet: nhoData.overview,
          });
        if (Array.isArray(nhoData.entities)) {
          nhoData.entities.forEach((ent) => {
            const hit =
              includesNormalized(ent.name, normalizedQuery) ||
              includesNormalized(ent.info, normalizedQuery) ||
              (ent.dynamicData &&
                Object.values(ent.dynamicData).some(
                  (v) => typeof v === 'string' && includesNormalized(v, normalizedQuery)
                ));
            if (hit)
              res.push({
                novelId: novel.id,
                tabLonId: lonId,
                tabNhoId: nhoId,
                entityId: ent.id,
                novelTitle: novel.title,
                location: `Hồ sơ: ${ent.name}`,
                snippet: ent.info || ent.name,
              });
            for (const row of milestoneSearchRows(novel, lonId, nhoId, ent)) {
              if (row.haystack.includes(normalizedQuery)) res.push(row.result);
            }
          });
        }
        Object.keys(nhoData).forEach((key) => {
          if (
            key !== 'overview' &&
            key !== 'entities' &&
            typeof nhoData[key] === 'string' &&
            includesNormalized(nhoData[key], normalizedQuery)
          )
            res.push({
              novelId: novel.id,
              tabLonId: lonId,
              tabNhoId: nhoId,
              tabConId: key,
              novelTitle: novel.title,
              location: 'Chi tiết mục',
              snippet: nhoData[key],
            });
        });
      }
    });
  });
}

/** Dựng chỉ mục tìm kiếm cho một truyện (dùng lại giữa nhiều query). */
export function buildNovelSearchIndex(novel) {
  const rows = [];
  if (!novel?.data) return rows;
  Object.keys(novel.data).forEach((lonId) => {
    const lonData = novel.data[lonId];
    if (typeof lonData !== 'object' || !lonData) return;
    Object.keys(lonData).forEach((nhoId) => {
      const nhoData = lonData[nhoId];
      if (typeof nhoData === 'string') {
        rows.push({
          haystack: normalizeSearchText(nhoData),
          result: {
            novelId: novel.id,
            tabLonId: lonId,
            tabNhoId: nhoId,
            novelTitle: novel.title,
            location: 'Nội dung',
            snippet: nhoData,
          },
        });
        return;
      }
      if (!nhoData || typeof nhoData !== 'object') return;
      if (typeof nhoData.overview === 'string') {
        rows.push({
          haystack: normalizeSearchText(nhoData.overview),
          result: {
            novelId: novel.id,
            tabLonId: lonId,
            tabNhoId: nhoId,
            novelTitle: novel.title,
            location: 'Tổng quan mục',
            snippet: nhoData.overview,
          },
        });
      }
      const entities = Array.isArray(nhoData.entities) ? nhoData.entities : [];
      entities.forEach((ent) => {
        const chunks = [ent.name, ent.info];
        if (ent.dynamicData && typeof ent.dynamicData === 'object') {
          Object.values(ent.dynamicData).forEach((v) => {
            if (typeof v === 'string') chunks.push(v);
          });
        }
        const entityText = normalizeSearchText(chunks.filter((x) => typeof x === 'string').join('\n'));
        rows.push({
          haystack: entityText,
          result: {
            novelId: novel.id,
            tabLonId: lonId,
            tabNhoId: nhoId,
            entityId: ent.id,
            novelTitle: novel.title,
            location: `Hồ sơ: ${ent.name}`,
            snippet: ent.info || ent.name,
          },
        });
        for (const row of milestoneSearchRows(novel, lonId, nhoId, ent)) rows.push(row);
      });
      Object.keys(nhoData).forEach((key) => {
        const v = nhoData[key];
        if (key === 'overview' || key === 'entities' || typeof v !== 'string') return;
        rows.push({
          haystack: normalizeSearchText(v),
          result: {
            novelId: novel.id,
            tabLonId: lonId,
            tabNhoId: nhoId,
            tabConId: key,
            novelTitle: novel.title,
            location: 'Chi tiết mục',
            snippet: v,
          },
        });
      });
    });
  });
  return rows;
}

/** Tìm trong chỉ mục đã dựng sẵn của một truyện. */
export function searchNovelIndex(rows, q, res) {
  const normalizedQuery = normalizeSearchQuery(q);
  if (!Array.isArray(rows) || !normalizedQuery) return;
  for (const row of rows) {
    if (row?.haystack?.includes(normalizedQuery)) {
      res.push(row.result);
    }
  }
}

export function searchNovelPayloads(payloadsByNovel, q) {
  const normalizedQuery = normalizeSearchQuery(q);
  const results = [];
  const cachedRowsByNovel = {};
  if (!payloadsByNovel || !normalizedQuery) {
    return { results, cachedRowsByNovel };
  }
  Object.entries(payloadsByNovel).forEach(([novelId, payload]) => {
    if (!payload || typeof payload !== 'object') return;
    const novel = payload.novel;
    if (!novel || typeof novel !== 'object') return;
    const rows = buildNovelSearchIndex(novel);
    cachedRowsByNovel[novelId] = rows;
    searchNovelIndex(rows, normalizedQuery, results);
  });
  return { results: dedupeDeepSearchResults(results), cachedRowsByNovel };
}

export function runDeepSearch({ novelsMetadata, allNovelsCache, activeNovelData, query }) {
  const q = normalizeSearchQuery(query);
  if (!q) return [];
  const res = [];
  appendMetadataHits(novelsMetadata, q, res);
  const searchedIds = new Set();
  Object.values(allNovelsCache || {}).forEach((nd) => {
    searchedIds.add(nd.id);
    searchNovelData(nd, q, res);
  });
  if (activeNovelData && !searchedIds.has(activeNovelData.id))
    searchNovelData(activeNovelData, q, res);
  return dedupeDeepSearchResults(res);
}

function safeStr(v) {
  return (v != null && String(v).trim()) || '';
}

/** Chỉ đếm từ các mục collection-track trong tabsConfig — tránh trùng khi data có cả 'default' và nho.id. Trả về byTab để hiển thị thống kê theo mục. */
export function countEntitiesInNovel(novelData) {
  let entities = 0;
  let milestones = 0;
  const byTab = [];
  if (!novelData?.data) return { entities: 0, milestones: 0, byTab: [] };
  const tabsConfig = novelData.tabsConfig || [];
  tabsConfig.forEach((lon) => {
    if (lon.id === 'tong-quan') return;
    (lon.subTabs || []).forEach((nho) => {
      if (nho.viewType !== 'collection-track') return;
      const tabData = novelData.data?.[lon.id]?.[nho.id];
      const ents = tabData?.entities || [];
      let msHere = 0;
      ents.forEach((e) => {
        for (const owner of timelineOwners(e)) msHere += owner.milestones?.length || 0;
      });
      entities += ents.length;
      milestones += msHere;
      if (ents.length > 0 || msHere > 0) {
        byTab.push({
          key: `${lon.id}|${nho.id}`,
          label: `${safeStr(lon.label)} › ${safeStr(nho.label)}`,
          entities: ents.length,
          milestones: msHere,
        });
      }
    });
  });
  return { entities, milestones, byTab, includesMemberMilestones: true };
}

export function dedupeDeepSearchResults(res) {
  const seen = new Set();
  return res
    .filter((r) => {
      const key = r.memberId ? JSON.stringify([r.novelId, r.tabLonId, r.tabNhoId, r.entityId, r.memberId, r.milestoneId]) : `${r.novelId}__${r.location}__${(r.snippet || '').substring(0, 30)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 80);
}

/** Kết quả trùng metadata (tiêu đề/tác giả/...) trước khi đọc từng file */
export function metadataSearchHits(novelsMetadata, q) {
  const ql = normalizeSearchQuery(q);
  if (!ql) return [];
  const res = [];
  appendMetadataHits(novelsMetadata, ql, res);
  return res;
}
