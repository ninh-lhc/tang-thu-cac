// Hồ sơ tài khoản/căn cứ của game đang mở (G15).
// Không đọc/ghi file. AppGameWorkspace truyền callback từ useGameLibrary.
// Không đụng builds / progress / upgradeHistory trên thẻ.

import React, { useState } from 'react';

function parseScalarMap(text) {
  const stats = {};
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes('=')) continue;
    const eq = trimmed.indexOf('=');
    const key = trimmed.slice(0, eq).trim();
    const raw = trimmed.slice(eq + 1).trim();
    if (!key) continue;
    if (raw === 'true' || raw === 'false') stats[key] = raw === 'true';
    else if (raw !== '' && Number.isFinite(Number(raw))) stats[key] = Number(raw);
    else stats[key] = raw;
  }
  return stats;
}

function formatScalarMap(map) {
  return Object.entries(map || {})
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
}

function toDatetimeLocalValue(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromDatetimeLocalValue(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return date.toISOString();
}

function displayTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '—';
  return date.toLocaleString('vi');
}

function emptyRequirementDraft() {
  return { id: '', label: '', note: '', met: false };
}

function emptyUpgradeDraft() {
  return {
    id: '',
    at: toDatetimeLocalValue(new Date().toISOString()),
    fromLabel: '',
    toLabel: '',
    requirementsNote: '',
    changesText: '',
    note: '',
  };
}

function BasicsForm({ profile, busy, onSave }) {
  const [text, setText] = useState(formatScalarMap(profile?.basics));
  const empty = Object.keys(profile?.basics || {}).length === 0;

  return (
    <section className="game-workspace__record" data-testid="game-account-basics">
      <h4>Thông tin cơ bản</h4>
      {empty ? (
        <p className="game-workspace__hint" data-testid="game-account-basics-empty">
          Chưa có hồ sơ. Mỗi dòng là khóa=giá trị, ví dụ tag=ClanABC hoặc cấp nhà chính=12. Không bắt buộc
          đủ mọi ô.
        </p>
      ) : null}
      <label className="game-workspace__field">
        <span>Trường hồ sơ (khóa=giá trị)</span>
        <textarea
          rows={4}
          value={text}
          onChange={(event) => setText(event.target.value)}
          data-testid="game-account-basics-input"
          placeholder={'playerTag=#ABC\ntownHall=12\nbaseName=Đảo chính'}
        />
      </label>
      <button
        type="button"
        className="game-workspace__connect"
        data-testid="game-account-basics-save"
        disabled={busy || typeof onSave !== 'function'}
        onClick={() => void onSave?.(parseScalarMap(text))}
      >
        Lưu hồ sơ cơ bản
      </button>
    </section>
  );
}

export function AppGameAccountPanel({
  profile,
  busy,
  onSaveBasics,
  onSaveRequirement,
  onDeleteRequirement,
  onAppendUpgrade,
  onUpdateUpgrade,
  onDeleteUpgrade,
}) {
  const account = profile || { basics: {}, nextRequirements: [], upgradeHistory: [] };
  const basicsKey = `${JSON.stringify(account.basics || {})}`;
  const [requirementDraft, setRequirementDraft] = useState(null);
  const [upgradeDraft, setUpgradeDraft] = useState(null);
  const requirements = Array.isArray(account.nextRequirements) ? account.nextRequirements : [];
  const history = Array.isArray(account.upgradeHistory) ? account.upgradeHistory : [];
  const recordsBusy = busy || typeof onSaveBasics !== 'function';

  return (
    <section className="game-workspace__account" data-testid="game-account-panel" aria-label="Hồ sơ tài khoản căn cứ">
      <h2 className="game-workspace__panel-title">Hồ sơ tài khoản / căn cứ</h2>
      <p className="game-workspace__hint">
        Thuộc game đang mở. Không ghi tài nguyên hay đồng hồ xây dựng. Lịch sử dưới đây là của căn cứ, không
        phải lịch sử trên từng thẻ.
      </p>

      <BasicsForm key={basicsKey} profile={account} busy={busy} onSave={onSaveBasics} />

      <section className="game-workspace__record" data-testid="game-account-requirements">
        <h4>Điều kiện nâng cấp kế tiếp</h4>
        {requirements.length === 0 ? (
          <p className="game-workspace__hint" data-testid="game-account-requirements-empty">
            Chưa có điều kiện. Thêm mốc cần đạt trước lần nâng kế tiếp; có thể bỏ trống nếu game không dùng.
          </p>
        ) : (
          <ul data-testid="game-account-requirement-list">
            {requirements.map((item) => (
              <li key={item.id} data-testid={`game-account-requirement-${item.id}`}>
                <strong>{item.label}</strong>
                {item.met ? ' · đã đạt' : ' · chưa đạt'}
                {item.note ? <p>{item.note}</p> : null}
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`game-account-requirement-edit-${item.id}`}
                  onClick={() =>
                    setRequirementDraft({
                      id: item.id,
                      label: item.label || '',
                      note: item.note || '',
                      met: Boolean(item.met),
                    })
                  }
                >
                  Sửa điều kiện
                </button>
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`game-account-requirement-delete-${item.id}`}
                  disabled={recordsBusy}
                  onClick={() => {
                    if (window.confirm(`Xóa điều kiện «${item.label}»?`)) {
                      void onDeleteRequirement?.(item.id);
                    }
                  }}
                >
                  Xóa điều kiện
                </button>
              </li>
            ))}
          </ul>
        )}
        {requirementDraft ? (
          <div data-testid="game-account-requirement-form">
            <label className="game-workspace__field">
              <span>Nhãn điều kiện</span>
              <input
                value={requirementDraft.label}
                onChange={(event) => setRequirementDraft({ ...requirementDraft, label: event.target.value })}
                data-testid="game-account-requirement-label"
              />
            </label>
            <label className="game-workspace__field">
              <span>Ghi chú</span>
              <textarea
                rows={2}
                value={requirementDraft.note}
                onChange={(event) => setRequirementDraft({ ...requirementDraft, note: event.target.value })}
                data-testid="game-account-requirement-note"
              />
            </label>
            <label className="game-workspace__field">
              <span>
                <input
                  type="checkbox"
                  checked={Boolean(requirementDraft.met)}
                  onChange={(event) => setRequirementDraft({ ...requirementDraft, met: event.target.checked })}
                  data-testid="game-account-requirement-met"
                />{' '}
                Đã đạt
              </span>
            </label>
            <button
              type="button"
              className="game-workspace__connect"
              data-testid="game-account-requirement-save"
              disabled={recordsBusy || !requirementDraft.label.trim()}
              onClick={async () => {
                const result = await onSaveRequirement?.(requirementDraft);
                if (result?.ok) setRequirementDraft(null);
              }}
            >
              Lưu điều kiện
            </button>
            <button type="button" className="game-workspace__mini-btn" onClick={() => setRequirementDraft(null)}>
              Hủy
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="game-workspace__mini-btn"
            data-testid="game-account-requirement-create"
            onClick={() => setRequirementDraft(emptyRequirementDraft())}
          >
            Thêm điều kiện
          </button>
        )}
      </section>

      <section className="game-workspace__record" data-testid="game-account-upgrades">
        <h4>Lịch sử nâng cấp căn cứ</h4>
        {history.length === 0 ? (
          <p className="game-workspace__hint" data-testid="game-account-upgrades-empty">
            Chưa có mốc tổng thể. Chỉ ghi khi bạn thực sự nâng cấp tài khoản/căn cứ; không tự lấy từ level thẻ.
          </p>
        ) : (
          <ul data-testid="game-account-upgrade-list">
            {history.map((event) => (
              <li key={event.id} data-testid={`game-account-upgrade-${event.id}`}>
                <div>
                  {displayTime(event.at)}
                  {event.fromLabel || event.toLabel ? ` · ${event.fromLabel || '—'} → ${event.toLabel || '—'}` : ''}
                </div>
                {event.requirementsNote ? <p>Điều kiện: {event.requirementsNote}</p> : null}
                {event.note ? <p>{event.note}</p> : null}
                {Object.keys(event.changes || {}).length > 0 ? (
                  <div>{formatScalarMap(event.changes)}</div>
                ) : null}
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`game-account-upgrade-edit-${event.id}`}
                  onClick={() =>
                    setUpgradeDraft({
                      id: event.id,
                      at: toDatetimeLocalValue(event.at) || String(event.at || ''),
                      fromLabel: event.fromLabel || '',
                      toLabel: event.toLabel || '',
                      requirementsNote: event.requirementsNote || '',
                      changesText: formatScalarMap(event.changes),
                      note: event.note || '',
                    })
                  }
                >
                  Sửa mốc căn cứ
                </button>
                <button
                  type="button"
                  className="game-workspace__mini-btn"
                  data-testid={`game-account-upgrade-delete-${event.id}`}
                  disabled={recordsBusy}
                  onClick={() => {
                    if (window.confirm('Xóa mốc nâng cấp căn cứ này?')) void onDeleteUpgrade?.(event.id);
                  }}
                >
                  Xóa mốc căn cứ
                </button>
              </li>
            ))}
          </ul>
        )}
        {upgradeDraft ? (
          <div data-testid="game-account-upgrade-form">
            <label className="game-workspace__field">
              <span>Thời điểm</span>
              <input
                type="datetime-local"
                value={upgradeDraft.at}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, at: event.target.value })}
                data-testid="game-account-upgrade-at"
              />
            </label>
            <label className="game-workspace__field">
              <span>Mốc trước</span>
              <input
                value={upgradeDraft.fromLabel}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, fromLabel: event.target.value })}
                data-testid="game-account-upgrade-from"
              />
            </label>
            <label className="game-workspace__field">
              <span>Mốc sau</span>
              <input
                value={upgradeDraft.toLabel}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, toLabel: event.target.value })}
                data-testid="game-account-upgrade-to"
              />
            </label>
            <label className="game-workspace__field">
              <span>Điều kiện liên quan</span>
              <textarea
                rows={2}
                value={upgradeDraft.requirementsNote}
                onChange={(event) =>
                  setUpgradeDraft({ ...upgradeDraft, requirementsNote: event.target.value })
                }
                data-testid="game-account-upgrade-requirements"
              />
            </label>
            <label className="game-workspace__field">
              <span>Thay đổi sau nâng cấp (khóa=giá trị)</span>
              <textarea
                rows={2}
                value={upgradeDraft.changesText}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, changesText: event.target.value })}
                data-testid="game-account-upgrade-changes"
              />
            </label>
            <label className="game-workspace__field">
              <span>Ghi chú</span>
              <textarea
                rows={2}
                value={upgradeDraft.note}
                onChange={(event) => setUpgradeDraft({ ...upgradeDraft, note: event.target.value })}
                data-testid="game-account-upgrade-note"
              />
            </label>
            <button
              type="button"
              className="game-workspace__connect"
              data-testid="game-account-upgrade-save"
              disabled={recordsBusy || !String(upgradeDraft.at || '').trim()}
              onClick={async () => {
                const payload = {
                  at: fromDatetimeLocalValue(upgradeDraft.at),
                  fromLabel: upgradeDraft.fromLabel,
                  toLabel: upgradeDraft.toLabel,
                  requirementsNote: upgradeDraft.requirementsNote,
                  changes: parseScalarMap(upgradeDraft.changesText),
                  note: upgradeDraft.note,
                };
                const result = upgradeDraft.id
                  ? await onUpdateUpgrade?.(upgradeDraft.id, payload)
                  : await onAppendUpgrade?.(payload);
                if (result?.ok) setUpgradeDraft(null);
              }}
            >
              Lưu mốc căn cứ
            </button>
            <button type="button" className="game-workspace__mini-btn" onClick={() => setUpgradeDraft(null)}>
              Hủy
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="game-workspace__mini-btn"
            data-testid="game-account-upgrade-create"
            onClick={() => setUpgradeDraft(emptyUpgradeDraft())}
          >
            Thêm mốc căn cứ
          </button>
        )}
      </section>
    </section>
  );
}
