'use client';
// The dialogs Staff changes opens: add or remove a change in one month,
// add a planned person, edit or link one, and pick who a new change is for.
import { useEffect, useState } from 'react';
import { monthKey, monthLabel, addMonths, monthEndDate } from '@/lib/staff-plan';
import { roleCode, isTemporaryRole, eventTitle } from './labels';

const FIELD = {
  background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)',
  borderRadius: 10, minHeight: 44, padding: '0 12px', fontSize: 14, boxSizing: 'border-box', fontFamily: 'inherit',
};
const NOTE = { fontSize: 13, lineHeight: 1.45, margin: 0 };

// One dialog shell: a dimmed page, a panel, Escape and a click outside close it.
function Modal({ title, kicker, onClose, onSubmit, width = 440, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const Tag = onSubmit ? 'form' : 'div';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)', padding: 12 }} onClick={onClose}>
      <Tag role="dialog" aria-modal="true" aria-label={title} className="sl-panel" onClick={(e) => e.stopPropagation()}
        onSubmit={onSubmit ? (e) => { e.preventDefault(); onSubmit(); } : undefined}
        style={{ width, maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          {kicker && <div className="sl-k" style={{ marginBottom: 4 }}>{kicker}</div>}
          <h2 className="sl-title">{title}</h2>
        </div>
        {children}
      </Tag>
    </div>
  );
}

// Who is the new change for? Then the change itself, in the month dialog.
export function PickPersonDialog({ people, onPick, onNewPerson, onClose }) {
  const [id, setId] = useState('');
  return (
    <Modal title="Add a change" onClose={onClose} onSubmit={() => { const p = people.find((x) => x.id === id); if (p) onPick(p); }}>
      <label className="sl-d" style={{ fontSize: 13 }} htmlFor="sc-pick-person">Who is it for?</label>
      <select id="sc-pick-person" autoFocus value={id} onChange={(e) => setId(e.target.value)} style={{ ...FIELD, width: '100%' }}>
        <option value="">Choose a person…</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.kind === 'planned' ? ' (planned)' : ` · ${p.sessions} a week`}</option>)}
      </select>
      <p className="sl-d" style={NOTE}>Next you choose what changes and from which date: a join, a leaver, temporary leave or a change to their sessions.</p>
      <div className="sl-sb" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="sl-link" onClick={onNewPerson}>Someone new: add a planned person</button>
        <span className="sl-r" style={{ gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={!id}>Next</button>
        </span>
      </div>
    </Modal>
  );
}

// A form, not loose inputs: pressing Enter after typing a name did nothing
// at all, which read as the button being broken.
export function AddPersonDialog({ person, onChange, roleOptions, onAdd, onClose }) {
  return (
    <Modal title="Add a planned person" onClose={onClose} onSubmit={onAdd} width={400}>
      <input autoFocus value={person.name} onChange={(e) => onChange({ ...person, name: e.target.value })}
        placeholder="e.g. Dr Locum, New salaried GP?" aria-label="Name" style={{ ...FIELD, width: '100%' }} />
      <input value={person.role} list="staff-changes-roles" onChange={(e) => onChange({ ...person, role: e.target.value })}
        placeholder="Role" aria-label="Role" style={{ ...FIELD, width: '100%' }} />
      <datalist id="staff-changes-roles">
        {roleOptions.map((o) => <option key={o.id} value={o.id} />)}
      </datalist>
      <p className="sl-d" style={NOTE}>Planned people are drawn italic. Give them a join to add their sessions. Once they are on EMIS they appear on People, and can be linked from their row here.</p>
      <div className="sl-r" style={{ gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="sl-btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="sl-btn sl-btn-primary" disabled={!person.name.trim()}>Add</button>
      </div>
    </Modal>
  );
}

export function PlannedPersonEditor({ edit, onChange, roleOptions, candidates, onSave, onLink, onRemove, onClose }) {
  const [linkTo, setLinkTo] = useState('');
  return (
    <Modal title="Planned person" onClose={onClose} onSubmit={() => onSave(edit)} width={460}>
      <input autoFocus value={edit.name} onChange={(e) => onChange({ ...edit, name: e.target.value })}
        placeholder="Name" aria-label="Name" style={{ ...FIELD, width: '100%' }} />
      <input value={edit.role} list="staff-changes-roles-edit" onChange={(e) => onChange({ ...edit, role: e.target.value })}
        placeholder="Role: Locum, Salaried GP…" aria-label="Role" style={{ ...FIELD, width: '100%' }} />
      <datalist id="staff-changes-roles-edit">
        {roleOptions.map((o) => <option key={o.id} value={o.id} />)}
      </datalist>
      <p className="sl-d" style={NOTE}>
        The role shows on the row as {roleCode(edit.role)}, in {isTemporaryRole(edit.role) ? 'amber for temporary cover' : 'green for a permanent appointment'}.
      </p>

      <div className="sl-in" style={{ padding: 12 }}>
        <div style={{ fontWeight: 600, color: 'var(--g-text-max)', marginBottom: 4 }}>Have they started?</div>
        <p className="sl-d" style={{ ...NOTE, marginBottom: 10 }}>
          Once they are on EMIS with their own sessions they are in the register twice: here as a plan, and there for real. Linking hands their planned changes to the real clinician and removes this row, so nobody is counted twice.
        </p>
        <div className="sl-r" style={{ gap: 8 }}>
          <select value={linkTo} onChange={(e) => setLinkTo(e.target.value)} aria-label="The clinician this person now is" style={{ ...FIELD, flex: 1, minWidth: 0 }}>
            <option value="">This person is now…</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.sessions}/wk</option>)}
          </select>
          <button type="button" className="sl-btn" disabled={!linkTo} onClick={() => onLink(edit.id, linkTo)}>Link</button>
        </div>
      </div>

      <div className="sl-sb" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="sl-link" style={{ color: 'var(--sl-short-fg)' }} onClick={onRemove}>Remove person</button>
        <span className="sl-r" style={{ gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={!edit.name.trim()}>Save</button>
        </span>
      </div>
    </Modal>
  );
}

const MODES = [
  ['join', 'Joins', 'sets sessions from a date'],
  ['leave', 'Leaves', 'last working day'],
  ['temp_leave', 'Temporary leave', 'maternity, sickness, sabbatical'],
  ['change', 'Change sessions', 'new weekly total from a date'],
];

export function CellEditor({ editor, onClose, onAdd, onRemove, existing, today, sessionsBefore }) {
  const [mode, setMode] = useState(null);
  const [reason, setReason] = useState('maternity');
  // Exact dates, not just the month. The buddy board covers people day by
  // day, so "October" is not enough to know who needs cover on the 3rd.
  const firstOfMonth = `${editor.month}-01`;
  const [startDate, setStartDate] = useState(editor.date || firstOfMonth);
  // A change is "from X to Y". X defaults to what they are on at that date
  // and follows the date until it is typed over: the rota already shows the
  // new number for a change in the past, so the default is only a guess
  // there, and the typed value is what puts the step back on the chart.
  const suggestedFrom = sessionsBefore ? sessionsBefore(startDate) : null;
  const [fromTyped, setFromTyped] = useState(null);
  const fromSessions = fromTyped ?? suggestedFrom;
  const [sessions, setSessions] = useState(() => (sessionsBefore && sessionsBefore(firstOfMonth)) || 4);
  const inThePast = !!today && startDate <= today;
  const [endDate, setEndDate] = useState(monthEndDate(addMonths(editor.month, 2)));
  const base = { personRef: editor.personRef, month: editor.month };
  const pretty = `${monthLabel(editor.month)} ${editor.month.slice(0, 4)}`;
  const endsBeforeStart = endDate && startDate && endDate < startDate;
  const num = { ...FIELD, width: 76, textAlign: 'center' };

  return (
    <Modal title={mode ? MODES.find((m) => m[0] === mode)[1] : 'What changes?'} kicker={`${editor.personName} · ${pretty}`} onClose={onClose}>
      {existing.length > 0 && (
        <div>
          {existing.map((e) => (
            <div key={e.id} className="sl-row" style={{ padding: '8px 0', alignItems: 'flex-start' }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                {eventTitle(e)}
                {e.by && <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>added by {e.by}</span>}
              </span>
              <button type="button" className="sl-link" style={{ color: 'var(--sl-short-fg)' }} onClick={() => { onRemove(e.id); onClose(); }}>Remove</button>
            </div>
          ))}
        </div>
      )}

      {!mode && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {MODES.map(([m, label, hint]) => (
            <button key={m} type="button" onClick={() => setMode(m)} className="sl-in"
              style={{ textAlign: 'left', padding: '0 14px', minHeight: 48, cursor: 'pointer', color: 'var(--g-text-hi)', fontSize: 14 }}>
              <b style={{ color: 'var(--g-text-max)' }}>{label}</b> <span className="sl-d">· {hint}</span>
            </button>
          ))}
          <div className="sl-r" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="sl-btn" onClick={onClose}>Close</button>
          </div>
        </div>
      )}

      {mode && (
        <>
          {(mode === 'join' || mode === 'change') && (
            <div className="sl-r" style={{ gap: 8, flexWrap: 'wrap' }}>
              <label>{mode === 'join' ? 'Joins on' : (suggestedFrom != null ? 'From' : 'New total')}</label>
              {mode === 'change' && suggestedFrom != null && (
                <>
                  <input type="number" min="0" max="12" step="0.5" value={fromSessions} aria-label="Sessions a week before the change"
                    onChange={(e) => setFromTyped(parseFloat(e.target.value) || 0)} style={num} />
                  <span className="sl-d">to</span>
                </>
              )}
              <input type="number" min="0.5" max="12" step="0.5" value={sessions} aria-label={mode === 'join' ? 'Sessions a week' : 'Sessions a week after the change'}
                onChange={(e) => setSessions(parseFloat(e.target.value) || 0)} style={num} />
              <span className="sl-d">sessions a week from</span>
              <input type="date" value={startDate} aria-label="From date" onChange={(e) => setStartDate(e.target.value)} style={FIELD} />
            </div>
          )}

          {mode === 'leave' && (
            <div className="sl-r" style={{ gap: 8, flexWrap: 'wrap' }}>
              <label htmlFor="sc-last-day">Last working day</label>
              <input id="sc-last-day" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={FIELD} />
            </div>
          )}

          {mode === 'temp_leave' && (
            <>
              <div className="sl-r" style={{ gap: 8, flexWrap: 'wrap' }}>
                <select value={reason} aria-label="Reason" onChange={(e) => setReason(e.target.value)} style={FIELD}>
                  {['maternity', 'paternity', 'sickness', 'sabbatical', 'other'].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <span className="sl-d">from</span>
                <input type="date" value={startDate} aria-label="From date" onChange={(e) => setStartDate(e.target.value)} style={FIELD} />
                <span className="sl-d">to</span>
                <input type="date" value={endDate} min={startDate} aria-label="To date" onChange={(e) => setEndDate(e.target.value)} style={FIELD} />
              </div>
              {endsBeforeStart && <div role="alert" style={{ fontSize: 13, color: 'var(--sl-short-fg)' }}>The end date is before the start date.</div>}
            </>
          )}

          <p className="sl-d" style={NOTE}>
            {mode === 'leave' || mode === 'temp_leave'
              ? 'These exact dates are pushed to the buddy board, so cover is arranged for the right days.'
              : mode === 'change' && inThePast && suggestedFrom != null
                ? 'This date has passed, so the rota already shows the new number. Check the from figure: it is what draws the step on the chart and in the months before.'
                : 'Sessions step from this date; the graph and totals follow.'}
          </p>

          <div className="sl-r" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="sl-btn" onClick={() => setMode(null)}>Back</button>
            <button type="button" className="sl-btn sl-btn-primary"
              disabled={mode === 'temp_leave' && endsBeforeStart}
              onClick={() => {
                const month = monthKey(startDate);
                if (mode === 'temp_leave') {
                  onAdd({ ...base, month, toMonth: monthKey(endDate), type: 'temp_leave', reason, startDate, endDate });
                } else if (mode === 'leave') {
                  onAdd({ ...base, month, type: 'leave', startDate, endDate: startDate });
                } else if (mode === 'change') {
                  onAdd({ ...base, month, type: 'change', sessions, startDate, ...(fromSessions != null ? { fromSessions } : {}) });
                } else {
                  onAdd({ ...base, month, type: mode, sessions, startDate });
                }
              }}>Add</button>
          </div>
        </>
      )}
    </Modal>
  );
}
