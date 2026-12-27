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

  // "Usually done by" is stored as names; a value that is a register id is
  // still shown as the person.
  const nameOf = (u) => (clinicians || []).find((c) => c.id === u)?.name || u;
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
  const inputStyle = { background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', borderRadius: 8, color: 'var(--g-text-hi)', fontSize: 14, padding: '0 10px', minHeight: 36, minWidth: 0, boxSizing: 'border-box' };
  const X = <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12" /></svg>;

  return (
    <Panel title="Set up Week review" sub="ward rounds and activity slot types" pad="14px 16px 16px" style={{ borderColor: 'var(--accent-2)' }} aria-label="Set up Week review"
      right={<><button type="button" className="sl-btn sl-btn-sm" onClick={onClose}>Cancel</button><button type="button" className="sl-btn sl-btn-sm sl-btn-primary" onClick={save}>Save</button></>}>
      <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))' }}>
        <div className="sl-in" style={{ padding: 12 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, color: 'var(--g-text-max)', margin: 0 }}>Ward rounds</h3>
          <div style={{ ...meta, margin: '2px 0 8px', lineHeight: 1.45 }}>Each home, the days it happens, and who usually does it. The EMIS slot does not say which home, so the usual GP is how a holder is matched to one.</div>
          <div className="flex flex-col gap-2">
            {draft.wardRounds.map((r, i) => (
              <div key={r.id} role="group" aria-label={r.name || `Ward round ${i + 1}`} style={{ background: 'var(--g-panel)', border: '1px solid var(--sl-line)', borderRadius: 10, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="flex gap-2">
                  <input value={r.name} onChange={(e) => setRound(i, { name: e.target.value })} aria-label="Home name" placeholder="Home name, for example Winscombe Hall" style={{ ...inputStyle, flex: 1 }} />
                  <select value={r.session} onChange={(e) => setRound(i, { session: e.target.value })} aria-label="Session" style={inputStyle}>
                    <option value="any">AM or PM</option><option value="am">AM</option><option value="pm">PM</option>
                  </select>
                  <button type="button" onClick={() => removeRound(i)} title="Remove this ward round" style={{ ...inputStyle, width: 36, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--sl-short-fg)' }} aria-label={`Remove ${r.name || 'this ward round'}`}>{X}</button>
                </div>
                <div className="flex gap-1 flex-wrap" role="group" aria-label="Days">
                  {WEEKDAYS.map((d) => {
                    const on = r.days.includes(d);
                    return (
                      <button key={d} type="button" aria-pressed={on} aria-label={d} onClick={() => setRound(i, { days: on ? r.days.filter((x) => x !== d) : [...r.days, d].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b)) })}
                        style={{ ...inputStyle, cursor: 'pointer', fontWeight: 600, background: on ? 'var(--accent-soft)' : 'transparent', borderColor: on ? 'var(--accent-2)' : 'var(--sl-btn-bd)', color: on ? 'var(--accent-text)' : 'var(--g-text-mid)' }}>{d.slice(0, 3)}</button>
                    );
                  })}
                </div>
                <div>
                  <div style={meta}>Usually done by</div>
                  <div className="flex gap-1 flex-wrap mt-1">
                    {r.usual.map((u, k) => (
                      <span key={k} className="sl-chip sl-chip-mute" style={{ minHeight: 36, paddingRight: 4 }}>
                        {nameOf(u)}<button type="button" onClick={() => setRound(i, { usual: r.usual.filter((_, j) => j !== k) })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--g-text-mid)', padding: 0, width: 28, height: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} aria-label={`Remove ${nameOf(u)}`}>{X}</button>
                      </span>
                    ))}
                    <select value="" onChange={(e) => { if (e.target.value && !r.usual.includes(e.target.value)) setRound(i, { usual: [...r.usual, e.target.value] }); }} aria-label="Add a clinician who usually does this round" style={inputStyle}>
                      <option value="">Add a clinician…</option>
                      {gpNames.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>
                </div>
              </div>
            ))}
            {draft.wardRounds.length === 0 && <div style={meta}>No homes yet. Add one to check its round is covered each week.</div>}
            <button type="button" className="sl-btn sl-btn-sm" onClick={addRound} style={{ alignSelf: 'flex-start' }}>Add a ward round</button>
          </div>
        </div>

        <div className="sl-in" style={{ padding: 12 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, color: 'var(--g-text-max)', margin: 0 }}>Slot types</h3>
          <div style={{ ...meta, margin: '2px 0 8px', lineHeight: 1.45 }}>Tick the slot types that mean a ward round, or another activity worth listing. Suggestions from the export are ticked to start with and marked.</div>
          <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter slot types" placeholder="Filter slot types" style={{ ...inputStyle, width: '100%', marginBottom: 6 }} />
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table className="sl-table" style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th scope="col" className="sl-k" style={{ textAlign: 'left', padding: '4px 0', position: 'sticky', top: 0, background: 'var(--g-tile)' }}>Slot type</th>
                  <th scope="col" className="sl-k" style={{ width: 96, textAlign: 'center', padding: '4px 0', position: 'sticky', top: 0, background: 'var(--g-tile)' }}>Ward round</th>
                  <th scope="col" className="sl-k" style={{ width: 72, textAlign: 'center', padding: '4px 0', position: 'sticky', top: 0, background: 'var(--g-tile)' }}>Activity</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => {
                  const w = draft.wardRoundTypes.includes(t);
                  const a = draft.activityTypes.includes(t);
                  const hint = suggestedWard.includes(t) ? 'suggested as a ward round' : suggestedAct.includes(t) ? 'suggested as an activity' : '';
                  return (
                    <tr key={t} style={{ color: w || a ? 'var(--g-text-hi)' : 'var(--g-text-mid)' }}>
                      <td style={{ padding: '4px 8px 4px 0' }}>{t}{hint && <span style={{ ...meta, display: 'block' }}>{hint}</span>}</td>
                      <td style={{ textAlign: 'center', padding: 0 }}><label className="inline-flex items-center justify-center" style={{ minWidth: 44, minHeight: 36, cursor: 'pointer' }}><input type="checkbox" checked={w} onChange={() => toggle('wardRoundTypes', t)} aria-label={`${t} is a ward round`} /></label></td>
                      <td style={{ textAlign: 'center', padding: 0 }}><label className="inline-flex items-center justify-center" style={{ minWidth: 44, minHeight: 36, cursor: 'pointer' }}><input type="checkbox" checked={a} onChange={() => toggle('activityTypes', t)} aria-label={`${t} is another activity`} /></label></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {shown.length === 0 && <div style={{ ...meta, padding: '8px 0' }}>{allTypes.length ? 'No slot types match.' : 'No slot types yet: upload an EMIS export on Today first.'}</div>}
          </div>
        </div>
      </div>
    </Panel>
  );
}
