// Nguồn tham khảo và tra cứu ngoài (G16).
// Chỉ mở trang web khi người dùng xác nhận. Không fetch/API, không nhúng HTML ngoài.
// AppGameWorkspace / AppGameCardPanel truyền callback lưu nguồn.

import React, { useMemo, useState } from 'react';
import {
  buildExternalSearchUrl,
  listGameLookupProviders,
  openExternalSafeUrl,
  validateSafeHttpUrl,
  validateSearchUrlTemplate,
} from './lib/gameExternalLookup.js';

function emptySourceDraft(kind = 'link') {
  return {
    id: '',
    label: '',
    url: kind === 'search' ? 'https://example.com/search?q={query}' : 'https://',
    kind,
    note: '',
  };
}

function SourceManager({
  title,
  emptyHint,
  sources,
  busy,
  onSave,
  onDelete,
  testIdPrefix,
}) {
  const [draft, setDraft] = useState(null);
  const list = Array.isArray(sources) ? sources : [];

  return (
    <section className="game-workspace__record" data-testid={`${testIdPrefix}-sources`}>
      <h4>{title}</h4>
      {list.length === 0 ? (
        <p className="game-workspace__hint" data-testid={`${testIdPrefix}-sources-empty`}>
          {emptyHint}
        </p>
      ) : (
        <ul data-testid={`${testIdPrefix}-source-list`}>
          {list.map((source) => (
            <li key={source.id} data-testid={`${testIdPrefix}-source-${source.id}`}>
              <strong>{source.label}</strong>
              <span className="game-workspace__hint"> · {source.kind === 'search' ? 'mẫu tìm kiếm' : 'link'}</span>
              {source.note ? <p>{source.note}</p> : null}
              <div>{source.url}</div>
              {source.kind === 'link' ? (
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`${testIdPrefix}-source-open-${source.id}`}
                  onClick={() => {
                    const result = openExternalSafeUrl(source.url);
                    if (!result.ok) window.alert(result.error?.message || 'Không mở được link.');
                  }}
                >
                  Mở nguồn
                </button>
              ) : null}
              <button
                type="button"
                className="game-workspace__mini-btn"
                data-testid={`${testIdPrefix}-source-edit-${source.id}`}
                onClick={() =>
                  setDraft({
                    id: source.id,
                    label: source.label || '',
                    url: source.url || '',
                    kind: source.kind || 'link',
                    note: source.note || '',
                  })
                }
              >
                Sửa nguồn
              </button>
              <button
                type="button"
                className="game-workspace__mini-btn"
                data-testid={`${testIdPrefix}-source-delete-${source.id}`}
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Xóa nguồn «${source.label}»?`)) void onDelete?.(source.id);
                }}
              >
                Xóa nguồn
              </button>
            </li>
          ))}
        </ul>
      )}

      {draft ? (
        <div data-testid={`${testIdPrefix}-source-form`}>
          <label className="game-workspace__field">
            <span>Nhãn</span>
            <input
              value={draft.label}
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
              data-testid={`${testIdPrefix}-source-label`}
            />
          </label>
          <label className="game-workspace__field">
            <span>Loại</span>
            <select
              value={draft.kind}
              onChange={(event) => setDraft({ ...draft, kind: event.target.value })}
              data-testid={`${testIdPrefix}-source-kind`}
            >
              <option value="link">Link cố định</option>
              <option value="search">Mẫu tìm kiếm (có {'{query}'})</option>
            </select>
          </label>
          <label className="game-workspace__field">
            <span>URL</span>
            <input
              value={draft.url}
              onChange={(event) => setDraft({ ...draft, url: event.target.value })}
              data-testid={`${testIdPrefix}-source-url`}
              placeholder={draft.kind === 'search' ? 'https://…?q={query}' : 'https://…'}
            />
          </label>
          <label className="game-workspace__field">
            <span>Ghi chú</span>
            <textarea
              rows={2}
              value={draft.note}
              onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              data-testid={`${testIdPrefix}-source-note`}
            />
          </label>
          <button
            type="button"
            className="game-workspace__connect"
            data-testid={`${testIdPrefix}-source-save`}
            disabled={busy || !draft.label.trim() || !draft.url.trim()}
            onClick={async () => {
              const checked =
                draft.kind === 'search' ? validateSearchUrlTemplate(draft.url) : validateSafeHttpUrl(draft.url);
              if (!checked.ok) {
                window.alert(checked.error?.message || 'URL không hợp lệ.');
                return;
              }
              const result = await onSave?.({
                id: draft.id || undefined,
                label: draft.label,
                url: draft.kind === 'search' ? checked.urlTemplate : checked.url,
                kind: draft.kind,
                note: draft.note,
              });
              if (result?.ok) setDraft(null);
            }}
          >
            Lưu nguồn
          </button>
          <button type="button" className="game-workspace__mini-btn" onClick={() => setDraft(null)}>
            Hủy
          </button>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="game-workspace__mini-btn"
            data-testid={`${testIdPrefix}-source-create-link`}
            onClick={() => setDraft(emptySourceDraft('link'))}
          >
            Thêm link nguồn
          </button>
          <button
            type="button"
            className="game-workspace__mini-btn"
            data-testid={`${testIdPrefix}-source-create-search`}
            onClick={() => setDraft(emptySourceDraft('search'))}
          >
            Thêm mẫu tìm kiếm
          </button>
        </div>
      )}
    </section>
  );
}

function LookupForm({ sources, suggestedQuery, testIdPrefix }) {
  const providers = useMemo(() => listGameLookupProviders(sources), [sources]);
  const [providerId, setProviderId] = useState(providers[0]?.id || '');
  const [query, setQuery] = useState('');
  const active = providers.find((item) => item.id === providerId) || providers[0] || null;

  return (
    <section className="game-workspace__record" data-testid={`${testIdPrefix}-lookup`}>
      <h4>Tra cứu ngoài</h4>
      <p className="game-workspace__hint">
        App chỉ mở trang tìm kiếm trong tab mới. Không tải kết quả wiki vào kho và không gửi ghi chú/build/lịch
        sử — chỉ chuỗi bạn gõ vào ô dưới.
      </p>
      <label className="game-workspace__field">
        <span>Nguồn tìm kiếm</span>
        <select
          value={active?.id || ''}
          onChange={(event) => setProviderId(event.target.value)}
          data-testid={`${testIdPrefix}-lookup-provider`}
        >
          {providers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
              {item.builtin ? '' : ' (đã lưu)'}
            </option>
          ))}
        </select>
      </label>
      <label className="game-workspace__field">
        <span>Từ khóa</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          data-testid={`${testIdPrefix}-lookup-query`}
          placeholder="Ví dụ: Archer Tower"
        />
      </label>
      {suggestedQuery ? (
        <button
          type="button"
          className="game-workspace__mini-btn"
          data-testid={`${testIdPrefix}-lookup-use-suggested`}
          onClick={() => setQuery(String(suggestedQuery))}
        >
          Điền «{suggestedQuery}»
        </button>
      ) : null}
      <button
        type="button"
        className="game-workspace__connect"
        data-testid={`${testIdPrefix}-lookup-open`}
        disabled={!active || !query.trim()}
        onClick={() => {
          const built = buildExternalSearchUrl(active.urlTemplate, query);
          if (!built.ok) {
            window.alert(built.error?.message || 'Không tạo được URL tìm kiếm.');
            return;
          }
          if (
            !window.confirm(
              `Mở trang tìm kiếm ngoài với từ khóa «${built.query}»?\n${built.url}\n\nKhông gửi dữ liệu Game khác.`
            )
          ) {
            return;
          }
          const opened = openExternalSafeUrl(built.url);
          if (!opened.ok) window.alert(opened.error?.message || 'Không mở được trang.');
        }}
      >
        Mở trang tìm kiếm
      </button>
    </section>
  );
}

export function AppGameLookupPanel({
  sources,
  busy,
  onSaveSource,
  onDeleteSource,
  suggestedQuery = '',
  heading = 'Nguồn và tra cứu',
  testIdPrefix = 'game-lookup',
}) {
  return (
    <section className="game-workspace__account" data-testid={testIdPrefix} aria-label={heading}>
      <h2 className="game-workspace__panel-title">{heading}</h2>
      <SourceManager
        title="Nguồn đã lưu"
        emptyHint="Chưa có nguồn. Thêm link wiki/hướng dẫn hoặc mẫu tìm kiếm có {query}. Không tự nhập nội dung ngoài vào kho."
        sources={sources}
        busy={busy}
        onSave={onSaveSource}
        onDelete={onDeleteSource}
        testIdPrefix={testIdPrefix}
      />
      <LookupForm sources={sources} suggestedQuery={suggestedQuery} testIdPrefix={testIdPrefix} />
    </section>
  );
}
