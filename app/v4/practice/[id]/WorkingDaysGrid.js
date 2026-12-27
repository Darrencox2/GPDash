'use client';

// Working days: the usual week for each person, as a dialog.
//
// Storage: working_patterns, one row a person with effective_to = null.
// The row's `pattern` is { mon: { am: 'in', pm: 'off', eve: 'half' }, ... }
// on three-letter lowercase day keys, Monday to Friday. A session is in,
// half or off; a half still counts as working for presence and cover, and
// exists so the weekly count can match a contract (5.5 sessions).
//
// Each person's row saves a moment after its last change. Closing writes
// anything still waiting first.

import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { confirmDialog } from '@/components/ui';
import { createClient } from '@/utils/supabase/client';
import { normalizeWorkingPattern } from '@/lib/v4-data';
import { useDialog, FIELD, SaveNote, plural } from '@/components/team/parts';

const DAYS = [
  { key: 'mon', label: 'Mon', long: 'Monday' },
  { key: 'tue', label: 'Tue', long: 'Tuesday' },
  { key: 'wed', label: 'Wed', long: 'Wednesday' },
  { key: 'thu', label: 'Thu', long: 'Thursday' },
  { key: 'fri', label: 'Fri', long: 'Friday' },
];

// Order clinicians the same way the table does: by ROLES array order,
// then by name. Kept inline (rather than importing from QuickSetupTable)
// so this component stays self-contained.
const ROLE_ORDER = [
  'GP Partner', 'Associate Partner', 'Salaried GP', 'GP Registrar', 'Locum',
  'ANP', 'Paramedic Practitioner', 'Pharmacist', 'Physiotherapist',
  'Practice Nurse', 'Nurse Associate', 'HCA',
  'Medical Student', 'Admin',
];

function classifyStaff(role) {
  const r = String(role || '').toLowerCase();
  if (/hca|healthcare assistant|phleb/.test(r)) return 'hca';
  if (/nurse|matron|anp|acp/.test(r)) return 'nursing';
  if (/gp|doctor|registrar/.test(r)) return 'gp';
  return 'other';
}

function sessionsFromPattern(pattern) {
  let n = 0;
  for (const d of DAYS) {
    const row = pattern[d.key] || {};
    for (const k of ['am', 'pm', 'eve']) {
      if (row[k] === 'in') n += 1;
      else if (row[k] === 'half') n += 0.5;
    }
  }
  return n;
}

export default function WorkingDaysGrid({ practiceId, clinicians, initialPatterns, onClose }) {
  const [staffFilter, setStaffFilter] = useState('buddy');
  const supabase = createClient();
  const [patterns, setPatterns] = useState(() => {
    // Seed from the server-rendered initialPatterns so the modal isn't
    // visibly empty for the half-second the refetch takes. Refetch
    // immediately on mount to get any saves the user made earlier in
    // this session — initialPatterns is captured at page load and
    // would otherwise be stale every time the modal reopens.
    // normalizeWorkingPattern handles legacy long-key shapes from the
    // old mutation-1 bug.
    const out = {};
    for (const c of clinicians) {
      const existing = initialPatterns[c.id];
      out[c.id] = {
        rowId: existing?.id,
        pattern: normalizeWorkingPattern(existing?.pattern),
      };
    }
    return out;
  });
  const [savingIds, setSavingIds] = useState(new Set());
  const [errors, setErrors] = useState({}); // clinicianId → error message
  const saveTimers = useRef({}); // clinicianId → timeout
  const pending = useRef({});    // clinicianId → the pattern waiting on that timeout
  const [closing, setClosing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [everSaved, setEverSaved] = useState(false);
  // Auto-generate state — separate from per-row saving since it touches
  // potentially every clinician at once and has its own progress arc.
  const [generating, setGenerating] = useState(false);
  const [generateStatus, setGenerateStatus] = useState(null);
  const [refreshing, setRefreshing] = useState(true);

  // Refresh-on-mount: re-fetch current working_patterns from the DB so
  // the modal always shows what's actually saved. Without this, closing
  // and reopening within the same session would re-mount with stale
  // initialPatterns (server-rendered at page load, doesn't reflect
  // edits made earlier in the same session). Saves persist fine — the
  // grid just couldn't see them on its second open.
  useEffect(() => {
    let cancelled = false;
    const ids = clinicians.map(c => c.id);
    if (ids.length === 0) { setRefreshing(false); return; }
    (async () => {
      try {
        const { data, error } = await supabase
          .from('working_patterns')
          .select('id, clinician_id, pattern')
          .in('clinician_id', ids)
          .is('effective_to', null);
        if (cancelled) return;
        if (error) {
          // Keep what loaded with the page; it can still be edited and saved.
          setLoadError(error.message || 'the request failed');
          return;
        }
        const fresh = {};
        for (const c of clinicians) {
          const row = (data || []).find(r => r.clinician_id === c.id);
          fresh[c.id] = {
            rowId: row?.id,
            pattern: normalizeWorkingPattern(row?.pattern),
          };
        }
        setPatterns(fresh);
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // mount only — clinicians prop is stable for the modal's lifetime

  // Sort clinicians: by ROLES order, then by name. Skip "left" status.
  const ordered = useMemo(() => {
    const roleIdx = Object.fromEntries(ROLE_ORDER.map((r, i) => [r, i]));
    return clinicians
      .filter(c => c.status !== 'left')
      .filter(c => {
        if (staffFilter === 'all') return true;
        if (staffFilter === 'buddy') return !!(c.buddy_cover ?? c.buddyCover);
        return classifyStaff(c.role) === staffFilter;
      })
      .slice()
      .sort((a, b) => {
        const ar = roleIdx[a.role] ?? 999;
        const br = roleIdx[b.role] ?? 999;
        if (ar !== br) return ar - br;
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [clinicians, staffFilter]);

  // Persist a single clinician's pattern. Upsert: if row exists update,
  // otherwise insert with effective_from = today.
  // Resolves true when the row was written, false when it was not (the
  // reason is then shown beside the person's name).
  const saveClinician = useCallback(async (clinicianId, payload) => {
    delete pending.current[clinicianId];
    setSavingIds(prev => new Set([...prev, clinicianId]));
    setErrors(prev => { const n = { ...prev }; delete n[clinicianId]; return n; });
    try {
      if (payload.rowId) {
        const { error } = await supabase
          .from('working_patterns')
          .update({ pattern: payload.pattern })
          .eq('id', payload.rowId);
        if (error) throw error;
      } else {
        const today = new Date().toISOString().slice(0, 10);
        const { data, error } = await supabase
          .from('working_patterns')
          .insert({
            clinician_id: clinicianId,
            effective_from: today,
            effective_to: null,
            pattern: payload.pattern,
          })
          .select('id')
          .single();
        if (error) throw error;
        // Remember the new row id so subsequent saves UPDATE not INSERT
        setPatterns(prev => ({
          ...prev,
          [clinicianId]: { ...prev[clinicianId], rowId: data.id },
        }));
      }
      setEverSaved(true);
      return true;
    } catch (e) {
      setErrors(prev => ({ ...prev, [clinicianId]: e.message || 'the save failed' }));
      return false;
    } finally {
      setSavingIds(prev => { const n = new Set(prev); n.delete(clinicianId); return n; });
    }
  }, [supabase]);

  const toggle = (clinicianId, dayKey, session) => {
    setPatterns(prev => {
      const cur = prev[clinicianId] || { pattern: {} };
      const curDay = cur.pattern[dayKey] || {};
      // Three-state cycle: off -> in -> half -> off. A half session still
      // counts as working for presence and cover (any-session rule); it
      // exists so session COUNTS can match contracts (e.g. 5.5 sessions).
      const curVal = curDay[session] === 'in' ? 'in' : curDay[session] === 'half' ? 'half' : 'off';
      const nextVal = curVal === 'off' ? 'in' : curVal === 'in' ? 'half' : 'off';
      const nextPattern = {
        ...cur.pattern,
        [dayKey]: { ...curDay, [session]: nextVal },
      };
      const next = { ...cur, pattern: nextPattern };
      // Debounce save: 600ms after the last click on this clinician
      if (saveTimers.current[clinicianId]) clearTimeout(saveTimers.current[clinicianId]);
      pending.current[clinicianId] = next;
      saveTimers.current[clinicianId] = setTimeout(() => {
        saveClinician(clinicianId, next);
      }, 600);
      return { ...prev, [clinicianId]: next };
    });
  };

  // Bulk row actions: "weekdays" (all on), "clear" (all off)
  const setRow = (clinicianId, fill) => {
    setPatterns(prev => {
      const cur = prev[clinicianId] || { pattern: {} };
      const nextPattern = {};
      for (const d of DAYS) {
        nextPattern[d.key] = { am: fill ? 'in' : 'off', pm: fill ? 'in' : 'off', eve: fill ? (cur.pattern?.[d.key]?.eve || 'off') : 'off' };
      }
      const next = { ...cur, pattern: nextPattern };
      if (saveTimers.current[clinicianId]) clearTimeout(saveTimers.current[clinicianId]);
      pending.current[clinicianId] = next;
      saveTimers.current[clinicianId] = setTimeout(() => {
        saveClinician(clinicianId, next);
      }, 200);
      return { ...prev, [clinicianId]: next };
    });
  };

  // Fill in from the stored EMIS report: works out each person's usual
  // week from their appointments and writes it for the people with nothing
  // set (or for everyone, when asked to replace). Says how many were set,
  // how many had no appointments to go on, and how many could not be saved.
  const generateFromCsv = async ({ overwrite = false } = {}) => {
    setGenerating(true);
    setGenerateStatus(null);
    try {
      const { data: csvRow, error: csvError } = await supabase
        .from('huddle_csv_data')
        .select('data')
        .eq('practice_id', practiceId)
        .maybeSingle();
      if (csvError) throw csvError;
      const parsed = csvRow?.data;
      if (!parsed?.dates?.length) {
        setGenerateStatus({ ok: false, text: 'There is no EMIS report to read yet. Upload one on Today first.' });
        setGenerating(false);
        return;
      }
      const { inferAmPmPatterns } = await import('@/lib/auto-rota');
      // Filter target list: skip 'left' and (unless overwrite) skip
      // clinicians who already have a pattern with at least one 'in'.
      const targets = clinicians
        .filter(c => c.status !== 'left')
        .filter(c => {
          if (overwrite) return true;
          const existing = patterns[c.id]?.pattern || {};
          const anyOn = DAYS.some(d => existing[d.key]?.am === 'in' || existing[d.key]?.pm === 'in');
          return !anyOn;
        });
      if (targets.length === 0) {
        setGenerateStatus({ ok: false, text: 'Everyone already has working days set. Use Replace everyone\u2019s to set them all again from the report.' });
        setGenerating(false);
        return;
      }
      const { patterns: inferred, ambiguityWarnings } = inferAmPmPatterns({
        huddleData: parsed,
        clinicians: targets,
        includeOnlyBuddyCover: false,
      });

      // Apply each inferred pattern via saveClinician (handles insert vs update)
      let succeeded = 0;
      let notSaved = 0;
      for (const p of inferred) {
        const cur = patterns[p.clinicianId] || { pattern: {} };
        const payload = { ...cur, pattern: p.pattern };
        // A failed save names itself beside the person and is not counted.
        if (await saveClinician(p.clinicianId, payload)) {
          setPatterns(prev => ({
            ...prev,
            [p.clinicianId]: { ...prev[p.clinicianId], pattern: p.pattern },
          }));
          succeeded++;
        } else {
          notSaved++;
        }
      }
      const skipped = targets.length - inferred.length;
      const parts = [];
      if (succeeded > 0) parts.push(`Working days set for ${plural(succeeded, 'person', 'people')}.`);
      if (notSaved > 0) parts.push(`${plural(notSaved, 'person', 'people')} could not be saved; the reason is beside each name.`);
      if (skipped > 0) parts.push(`${plural(skipped, 'person', 'people')} had no appointments in the report to go on.`);
      if (ambiguityWarnings?.length > 0) parts.push(`${plural(ambiguityWarnings.length, 'set of initials matches', 'sets of initials match')} more than one person; check those by hand.`);
      setGenerateStatus({ ok: succeeded > 0 && notSaved === 0, text: parts.join(' ') || 'Nothing in the report to set working days from.' });
    } catch (e) {
      setGenerateStatus({ ok: false, text: `Could not fill in from the EMIS report: ${e.message || e}` });
    } finally {
      setGenerating(false);
    }
  };

  // Closing writes anything still waiting on its timer first, so whoever
  // opened the grid reads the saved patterns, not the ones before.
  const close = async () => {
    if (closing) return;
    const waiting = Object.keys(pending.current);
    if (waiting.length) {
      setClosing(true);
      await Promise.all(waiting.map((id) => {
        clearTimeout(saveTimers.current[id]);
        const payload = pending.current[id];
        delete pending.current[id];
        return saveClinician(id, payload);
      }));
    }
    onClose();
  };
  const dialogRef = useDialog(close);

  const failed = Object.keys(errors).length;
  const busy = savingIds.size > 0 || closing;

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.62)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 'min(40px, 3vw)', overflowY: 'auto' }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="wdg-title" tabIndex={-1} className="sl-panel sl-page wdg"
        style={{ maxWidth: 1000, width: '100%', background: 'var(--g-panel)' }}>
        <style>{WDG_CSS}</style>
        <div className="sl-head" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            <h2 id="wdg-title" className="sl-title" style={{ fontSize: 20 }}>Working days</h2>
            <p className="sl-d" style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.45, maxWidth: '64ch' }}>
              The usual week for each person: morning, afternoon and evening. Choose a square to step it through working, half a session and off. Saves as you go.
            </p>
          </div>
          <div className="sl-r" style={{ gap: 8, flexWrap: 'wrap' }}>
            <label className="sl-r" style={{ gap: 8, fontSize: 13 }}>
              <span className="sl-d">Show</span>
              <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} style={{ ...FIELD, width: 'auto' }}>
                <option value="buddy">People in buddy cover</option>
                <option value="all">Everyone</option>
                <option value="gp">GPs</option>
                <option value="nursing">Nursing</option>
                <option value="hca">HCAs</option>
                <option value="other">Other roles</option>
              </select>
            </label>
            <button type="button" className="sl-btn" onClick={close} disabled={closing}>Close</button>
          </div>
        </div>

        <div style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loadError && (
            <div role="alert" className="sl-in" style={{ padding: '10px 12px', borderColor: 'var(--sl-tight)', color: 'var(--sl-tight-fg)', lineHeight: 1.45 }}>
              Could not check for the latest working days: {loadError}. These are the ones loaded with the page.
            </div>
          )}

          <div className="sl-in sl-r" style={{ padding: '10px 12px', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 260px', minWidth: 0, lineHeight: 1.45 }}>
              <b style={{ color: 'var(--g-text-max)' }}>Fill in from the EMIS report</b>
              <div className="sl-d" style={{ fontSize: 13 }}>
                Reads the last 12 weeks of appointments. A morning or afternoon is set as working when the person had appointments in it in at least half of those weeks.
              </div>
            </div>
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => generateFromCsv({ overwrite: false })} disabled={generating}
              title="Only people with no working days set are filled in">
              {generating ? 'Working…' : 'Fill in the blanks'}
            </button>
            <button type="button" className="sl-btn sl-btn-sm" disabled={generating}
              onClick={async () => {
                if (!(await confirmDialog({
                  title: 'Replace everyone\u2019s working days?',
                  message: 'Every person\u2019s working days are set again from the EMIS report. Anything set by hand here is lost.',
                  confirmLabel: 'Replace', danger: true,
                }))) return;
                generateFromCsv({ overwrite: true });
              }}>
              Replace everyone&rsquo;s
            </button>
          </div>
          {generateStatus && (
            <div role="status" className="sl-in" style={{ padding: '8px 12px', lineHeight: 1.45, borderColor: generateStatus.ok ? 'var(--sl-ok)' : 'var(--sl-tight)', color: generateStatus.ok ? 'var(--sl-ok-fg)' : 'var(--sl-tight-fg)' }}>
              {generateStatus.text}
            </div>
          )}

          <div className="sl-in" style={{ overflowX: 'auto', background: 'transparent', position: 'relative' }} aria-busy={refreshing}>
            <table className="sl-table" style={{ minWidth: 900 }}>
              <thead>
                <tr>
                  <th scope="col" rowSpan={2} className="wdg-pin" style={{ paddingLeft: 12, minWidth: 190, verticalAlign: 'bottom' }}>Person</th>
                  {DAYS.map(d => <th key={d.key} scope="colgroup" colSpan={3} style={{ textAlign: 'center', borderBottom: 0, paddingBottom: 2 }}>{d.label}</th>)}
                  <th scope="col" rowSpan={2} style={{ textAlign: 'center', verticalAlign: 'bottom' }}>Sessions</th>
                  <th scope="col" rowSpan={2} style={{ textAlign: 'center', verticalAlign: 'bottom', paddingRight: 12 }}>Whole week</th>
                </tr>
                <tr>
                  {DAYS.flatMap(d => SESSIONS.map(([k, short, long]) => (
                    <th key={`${d.key}${k}`} scope="col" className="wdg-s" style={{ textAlign: 'center', paddingTop: 0, letterSpacing: 0, textTransform: 'none' }}>
                      <abbr title={`${d.long} ${long}`} style={{ textDecoration: 'none' }}>{short}</abbr>
                    </th>
                  )))}
                </tr>
              </thead>
              <tbody>
                {ordered.length === 0 && (
                  <tr>
                    <td colSpan={18} className="sl-d" style={{ padding: '32px 16px', textAlign: 'center' }}>
                      {staffFilter === 'buddy'
                        ? 'Nobody is in buddy cover yet. Choose Everyone above, or switch people into buddy cover in Edit the team.'
                        : staffFilter === 'all' ? 'Nobody on the team yet.' : 'Nobody on the team has a role in this group.'}
                    </td>
                  </tr>
                )}
                {ordered.map((c) => {
                  const data = patterns[c.id] || { pattern: {} };
                  const sessions = sessionsFromPattern(data.pattern);
                  const err = errors[c.id];
                  return (
                    <tr key={c.id}>
                      <th scope="row" className="wdg-pin" style={{ paddingLeft: 12 }}>
                        <span style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{c.name}</span>
                        <span className="sl-d" style={{ display: 'block', fontSize: 12 }}>{c.role || 'No role set'}{c.initials ? ` · ${c.initials}` : ''}</span>
                        {err && <span role="alert" style={{ display: 'block', fontSize: 12, color: 'var(--sl-short-fg)' }}>Not saved: {err}</span>}
                      </th>
                      {DAYS.flatMap(d => SESSIONS.map(([k, , long], si) => {
                        const v = (data.pattern[d.key] || {})[k];
                        return (
                          <td key={`${d.key}${k}`} className={si === 0 ? 'wdg-c wdg-first' : 'wdg-c'}>
                            <SessionToggle value={v === 'in' ? 'in' : v === 'half' ? 'half' : 'off'} disabled={refreshing || closing}
                              onClick={() => toggle(c.id, d.key, k)} label={`${c.name}, ${d.long} ${long}`} />
                          </td>
                        );
                      }))}
                      <td style={{ textAlign: 'center' }}>
                        <span className="sl-m" style={{ fontWeight: 700, color: sessions === 0 ? 'var(--g-text-mid)' : 'var(--g-text-max)' }}>{sessions}</span>
                        {savingIds.has(c.id) && <span className="sl-d" style={{ display: 'block', fontSize: 12 }}>Saving…</span>}
                      </td>
                      <td style={{ textAlign: 'center', paddingRight: 12, whiteSpace: 'nowrap' }}>
                        <button type="button" className="sl-btn sl-btn-sm" disabled={refreshing || closing} onClick={() => setRow(c.id, true)} aria-label={`Set ${c.name} to every morning and afternoon`}>All</button>{' '}
                        <button type="button" className="sl-btn sl-btn-sm" disabled={refreshing || closing} onClick={() => setRow(c.id, false)} aria-label={`Clear the week for ${c.name}`}>Clear</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="sl-sb" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div style={{ flex: '1 1 320px', minWidth: 0 }}>
              <div className="sl-r sl-d" style={{ gap: 14, flexWrap: 'wrap', fontSize: 13 }} aria-hidden="true">
                <span className="sl-r" style={{ gap: 6 }}><span className="wdg-t" data-v="in" style={{ width: 18, height: 18 }} />Working</span>
                <span className="sl-r" style={{ gap: 6 }}><span className="wdg-t" data-v="half" style={{ width: 18, height: 18, fontSize: 12 }}>½</span>Half a session</span>
                <span className="sl-r" style={{ gap: 6 }}><span className="wdg-t" data-v="off" style={{ width: 18, height: 18 }} />Off</span>
              </div>
              <p className="sl-d" style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.5, maxWidth: '70ch' }}>
                This is the usual week. Leave, sickness and swapped sessions are recorded day by day elsewhere and do not change it. Weekends are not included.
              </p>
            </div>
            <span className="sl-r" style={{ gap: 12, flexWrap: 'wrap' }}>
              <SaveNote state={failed ? 'error' : busy ? 'saving' : everSaved ? 'saved' : 'idle'}
                error={`${plural(failed, 'person was', 'people were')} not saved. The reason is beside each name.`} />
              <button type="button" className="sl-btn sl-btn-primary" onClick={close} disabled={closing}>{closing ? 'Saving…' : 'Done'}</button>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

const SESSIONS = [['am', 'AM', 'morning'], ['pm', 'PM', 'afternoon'], ['eve', 'Eve', 'evening']];
const WDG_CSS = `
.wdg .sl-table th, .wdg .sl-table td { padding: 6px 2px; }
.wdg .sl-table thead th.wdg-s { font-size: 12px; font-weight: 500; }
.wdg .wdg-first { padding-left: 10px; border-left: 1px solid var(--sl-line); }
.wdg .wdg-c { text-align: center; }
.wdg .wdg-pin { position: sticky; left: 0; z-index: 1; background: var(--g-panel); text-align: left; }
@media (max-width: 560px) { .wdg .wdg-pin { min-width: 128px !important; max-width: 128px; overflow-wrap: anywhere; } }
.wdg tbody tr:hover > * { background-color: var(--sl-hover); }
.wdg tbody tr:hover > .wdg-pin { background-image: linear-gradient(var(--sl-hover), var(--sl-hover)); background-color: var(--g-panel); }
.wdg-t { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; border-radius: 7px; box-sizing: border-box; font-size: 13px; font-weight: 700; line-height: 1; flex: none; font-family: inherit; }
button.wdg-t { cursor: pointer; }
button.wdg-t:disabled { cursor: progress; opacity: 0.6; }
.wdg-t[data-v="off"] { background: transparent; border: 1.5px solid var(--sl-btn-bd); color: transparent; }
.wdg-t[data-v="in"] { background: var(--sl-ok); border: 1.5px solid var(--sl-ok); color: var(--sl-tile-ink); }
.wdg-t[data-v="half"] { background: var(--sl-ok-soft); border: 1.5px solid var(--sl-ok); color: var(--sl-ok-fg); }
button.wdg-t[data-v="off"]:hover { border-color: var(--g-text-mid); }
@media (max-width: 719px) { .wdg .wdg-pin { position: static; } }
@media (pointer: coarse) { button.wdg-t { width: 40px; height: 40px; } }
`;

// One session in the week. Three states, stepped through by a click:
// off, working, half. The half shows as a word-sized mark, not just a tint.
const STATE_WORD = { in: 'working', half: 'half a session', off: 'off' };
function SessionToggle({ value, onClick, label, disabled }) {
  return (
    <button type="button" className="wdg-t" data-v={value} onClick={onClick} disabled={disabled}
      aria-pressed={value === 'in' ? 'true' : value === 'half' ? 'mixed' : 'false'}
      aria-label={`${label}: ${STATE_WORD[value]}`}
      title={`${label}: ${STATE_WORD[value]}`}>
      {value === 'half' ? '½' : ''}
    </button>
  );
}
