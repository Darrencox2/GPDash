'use client';
// The set-up for Week review: which slot types mean a ward round, the
// homes and who usually does them, and which other slot types to list as
// activities.
import { useState, useMemo } from 'react';
import { resolveWeekReviewConfig, suggestWardRoundTypes, suggestActivityTypes } from '@/lib/week-review';
import { Panel } from '@/components/ui/slate';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const meta = { fontSize: 12, color: 'var(--g-text-mid)' };

export default function SetupPanel({ hs, huddleData, clinicians, onSave, onClose }) {
  const resolved = useMemo(() => resolveWeekReviewConfig(hs, huddleData), [hs, huddleData]);
  const [draft, setDraft] = useState(() => ({
    wardRoundTypes: resolved.wardRoundTypes,
    activityTypes: resolved.activityTypes,
    wardRounds: resolved.wardRounds.length ? resolved.wardRounds : [],
  }));
  const allTypes = useMemo(() => (huddleData?.allSlotTypes || []).slice().sort((a, b) => a.localeCompare(b)), [huddleData]);
  const [filter, setFilter] = useState('');
  const shown = allTypes.filter((t) => !filter || t.toLowerCase().includes(filter.toLowerCase()));
  const gpNames = useMemo(() => (clinicians || []).filter((c) => c.status !== 'left').map((c) => c.name).sort(), [clinicians]);

  const toggle = (key, t) => setDraft((d) => ({ ...d, [key]: d[key].includes(t) ? d[key].filter((x) => x !== t) : [...d[key], t] }));
  const setRound = (i, patch) => setDraft((d) => ({ ...d, wardRounds: d.wardRounds.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));
  const addRound = () => setDraft((d) => ({ ...d, wardRounds: [...d.wardRounds, { id: `wr-${Date.now()}`, name: '', days: [], session: 'any', usual: [] }] }));
  const removeRound = (i) => setDraft((d) => ({ ...d, wardRounds: d.wardRounds.filter((_, k) => k !== i) }));
  const save = () => {
    onSave({
      wardRoundTypes: draft.wardRoundTypes,
      activityTypes: draft.activityTypes,
      wardRounds: draft.wardRounds.filter((r) => r.name.trim()).map((r) => ({ ...r, name: r.name.trim(), usual: r.usual.filter(Boolean) })),
    });
    onClose();
  };
  const suggestedWard = suggestWardRoundTypes(huddleData);
  const suggestedAct = suggestActivityTypes(huddleData);
  const inputStyle = { background: 'var(--g-panel)', border: '1px solid var(--sl-btn-bd)', borderRadius: 8, color: 'var(--g-text-hi)', fontSize: 13, padding: '6px 9px', minWidth: 0 };

  return (
    <Panel title="Set up week review" sub="ward rounds and activity slot types" pad="14px 16px 16px" style={{ borderColor: 'var(--accent-2)' }}
      right={<><button type="button" className="sl-btn sl-btn-sm" onClick={onClose}>Cancel</button><button type="button" className="sl-btn sl-btn-sm sl-btn-primary" onClick={save}>Save</button></>}>
      <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))' }}>
        <div className="sl-in" style={{ padding: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--g-text-max)' }}>Ward rounds</div>
          <div style={{ ...meta, marginBottom: 8 }}>Each home, the days it happens, and who usually does it. The EMIS slot does not say which home, so the usual GP is how a holder is matched to one.</div>
          <div className="flex flex-col gap-2">
            {draft.wardRounds.map((r, i) => (
              <div key={r.id} style={{ background: 'var(--g-panel)', border: '1px solid var(--sl-line)', borderRadius: 10, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="flex gap-2">
                  <input value={r.name} onChange={(e) => setRound(i, { name: e.target.value })} placeholder="Home name, e.g. Winscombe Hall" style={{ ...inputStyle, flex: 1 }} />
                  <select value={r.session} onChange={(e) => setRound(i, { session: e.target.value })} style={inputStyle}>
                    <option value="any">AM or PM</option><option value="am">AM</option><option value="pm">PM</option>
                  </select>
                  <button onClick={() => removeRound(i)} title="Remove" style={{ ...inputStyle, cursor: 'pointer', color: 'var(--sl-short-fg)' }} aria-label="Remove this ward round">✕</button>
                </div>
                <div className="flex gap-1 flex-wrap">
                  {WEEKDAYS.map((d) => {
                    const on = r.days.includes(d);
                    return (
                      <button key={d} onClick={() => setRound(i, { days: on ? r.days.filter((x) => x !== d) : [...r.days, d].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b)) })}
                        style={{ ...inputStyle, cursor: 'pointer', fontWeight: 600, background: on ? 'var(--accent-soft)' : inputStyle.background, color: on ? 'var(--accent-text)' : 'var(--g-text-mid)' }}>{d.slice(0, 3)}</button>
                    );
                  })}
                </div>
                <div>
                  <div style={meta}>Usually done by</div>
                  <div className="flex gap-1 flex-wrap mt-1">
                    {r.usual.map((u, k) => (
                      <span key={k} className="text-[12px] rounded-md px-2 py-1 flex items-center gap-1" style={{ background: 'var(--g-panel)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }}>
                        {u}<button onClick={() => setRound(i, { usual: r.usual.filter((_, j) => j !== k) })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--g-text-mid)', padding: 0 }} aria-label={`Remove ${u}`}>✕</button>
                      </span>
                    ))}
                    <select value="" onChange={(e) => { if (e.target.value && !r.usual.includes(e.target.value)) setRound(i, { usual: [...r.usual, e.target.value] }); }} style={inputStyle}>
                      <option value="">add a GP…</option>
                      {gpNames.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                </div>
              </div>
            ))}
            <button type="button" className="sl-btn sl-btn-sm" onClick={addRound}>Add a ward round</button>
          </div>
        </div>

        <div className="sl-in" style={{ padding: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--g-text-max)' }}>Slot types</div>
          <div style={{ ...meta, marginBottom: 8 }}>Tick the slot types that mean a ward round (W) or another activity worth listing (A). Suggestions from the export are pre-ticked.</div>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter slot types…" style={{ ...inputStyle, width: '100%', marginBottom: 6 }} />
          <div style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
            {shown.map((t) => {
              const w = draft.wardRoundTypes.includes(t);
              const a = draft.activityTypes.includes(t);
              const hint = suggestedWard.includes(t) ? 'W?' : suggestedAct.includes(t) ? 'A?' : '';
              return (
                <div key={t} className="flex items-center gap-2" style={{ fontSize: 13, minHeight: 28, color: w || a ? 'var(--g-text-hi)' : 'var(--g-text-mid)' }}>
                  <label className="flex items-center gap-1" title="Ward round"><input type="checkbox" checked={w} onChange={() => toggle('wardRoundTypes', t)} /> W</label>
                  <label className="flex items-center gap-1" title="Other activity"><input type="checkbox" checked={a} onChange={() => toggle('activityTypes', t)} /> A</label>
                  <span className="truncate" style={{ flex: 1 }}>{t}</span>
                  {hint && <span style={{ ...meta, flex: 'none' }}>{hint}</span>}
                </div>
              );
            })}
            {shown.length === 0 && <div style={meta}>No slot types match.</div>}
          </div>
        </div>
      </div>
    </Panel>
  );
}
