'use client';
// The dialogs Staff changes opens: add or remove a change in one month,
// plan a new starter, edit or link a planned person, and pick who a new
// change is for.
import { useId, useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { useDialog, Labelled } from '@/components/team/parts';
import { monthKey, monthLabel, addMonths, monthEndDate } from '@/lib/staff-plan';
import { roleCode, isTemporaryRole, eventTitle } from './labels';

const FIELD = {
  background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)',
  borderRadius: 10, minHeight: 44, padding: '0 12px', fontSize: 14, boxSizing: 'border-box', fontFamily: 'inherit',
};
const NOTE = { fontSize: 13, lineHeight: 1.45, margin: 0 };

// One dialog shell: a dimmed page and a panel. Focus stays inside, Escape
// and a click outside close it, and focus goes back to what opened it.
function Modal({ title, kicker, onClose, onSubmit, width = 440, children }) {
  const ref = useDialog(onClose);
  const titleId = useId();
  const Tag = onSubmit ? 'form' : 'div';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(2,6,23,0.62)', padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <Tag ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="sl-panel sl-page"
        onSubmit={onSubmit ? (e) => { e.preventDefault(); onSubmit(); } : undefined}
        style={{ width, maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--g-panel)' }}>
        <div>
          {kicker && <div className="sl-k" style={{ marginBottom: 4 }}>{kicker}</div>}
          <h2 id={titleId} className="sl-title">{title}</h2>
        </div>
        {children}
      </Tag>
    </div>
  );
}

// The sessions goal: a number of sessions a week, in force from a date.
// A new goal never overwrites the old one - each is kept with the date it
// started, so past months stay measured against the goal of their time.
export function GoalDialog({ goals, levelOn, today, fmtDate, onSave, onRemove, onClose }) {
  const current = goals.length ? goals.filter((g) => g.from <= today).pop() || goals[0] : null;
  const [sessions, setSessions] = useState(current ? String(current.sessions) : '');
  const [from, setFrom] = useState(today);
  const [note, setNote] = useState('');
  const [asOn, setAsOn] = useState('');
  const n = Number(sessions);
  const dated = /^\d{4}-\d{2}-\d{2}$/.test(from);
  const ok = dated && sessions !== '' && Number.isFinite(n) && n > 0;
  const replaces = goals.find((g) => g.from === from);
  const onDate = /^\d{4}-\d{2}-\d{2}$/.test(asOn) ? levelOn(asOn) : null;
  return (
    <Modal title={goals.length ? 'Change the sessions goal' : 'Set a sessions goal'} onClose={onClose} width={480}
      onSubmit={() => { if (ok) onSave({ from, sessions: n, note: note.trim() }); }}>
      <p className="sl-d" style={NOTE}>The number of clinician sessions a week you want to be at.{goals.length ? ' The goals before this one are kept: each month is measured against the goal in force at the time.' : ''}</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Labelled label="Sessions a week">
          <input type="number" min="0" step="0.5" value={sessions} onChange={(e) => setSessions(e.target.value)} style={{ ...FIELD, width: '100%' }} />
        </Labelled>
        <Labelled label="From">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ ...FIELD, width: '100%' }} />
        </Labelled>
      </div>
      <Labelled label="Why (optional)">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="List size has grown" autoComplete="off" style={{ ...FIELD, width: '100%' }} />
      </Labelled>
      <p className="sl-d" style={NOTE}>
        {replaces ? `This corrects the goal of ${replaces.sessions} already set from ${fmtDate(from)}.`
          : current && dated ? `The goal of ${current.sessions} stays on record for the time before ${fmtDate(from)}.` : ' '}
      </p>
      <details>
        <summary className="sl-link" style={{ fontSize: 13, cursor: 'pointer' }}>Work it out from a date</summary>
        <div className="sl-r" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <input type="date" aria-label="What we had on" value={asOn} onChange={(e) => setAsOn(e.target.value)} style={FIELD} />
          <span className="sl-d" style={{ fontSize: 13 }}>{onDate != null ? `${onDate} sessions a week on that day` : 'Choose a day to see what you had then'}</span>
          {onDate != null && onDate > 0 && <button type="button" className="sl-btn sl-btn-sm" onClick={() => setSessions(String(onDate))}>Use {onDate}</button>}
        </div>
      </details>
      {goals.length > 0 && (
        <div>
          <div className="sl-k" style={{ marginBottom: 4 }}>Goal history</div>
          {goals.slice().reverse().map((g) => (
            <div key={g.from} className="sl-sb" style={{ padding: '6px 0', borderTop: '1px solid var(--sl-line)', gap: 10 }}>
              <span style={{ fontSize: 13.5, minWidth: 0 }}>
                <b className="sl-m" style={{ color: 'var(--g-text-max)' }}>{g.sessions}</b>
                <span className="sl-d"> from {fmtDate(g.from)}{g === current ? ', in force now' : ''}{g.note ? ` · ${g.note}` : ''}{g.by ? ` · set by ${g.by}` : ''}</span>
              </span>
              <button type="button" className="sl-link" style={{ color: 'var(--sl-short-fg)', flex: 'none' }} onClick={() => onRemove(g)}>Remove</button>
            </div>
          ))}
        </div>
      )}
      <div className="sl-r" style={{ gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="sl-btn" onClick={onClose}>Cancel</button>
        <button type="submit" className="sl-btn sl-btn-primary" disabled={!ok}>{replaces ? 'Save correction' : goals.length ? 'Save new goal' : 'Save goal'}</button>
      </div>
    </Modal>
  );
}

// Who is the new change for? Then the change itself, in the month dialog.
export function PickPersonDialog({ people, onPick, onNewPerson, onClose }) {
  const [id, setId] = useState('');
  return (
    <Modal title="Add a change" onClose={onClose} onSubmit={() => { const p = people.find((x) => x.id === id); if (p) onPick(p); }}>
      <Labelled label="Who is it for?">
        <select autoFocus value={id} onChange={(e) => setId(e.target.value)} style={{ ...FIELD, width: '100%' }}>
          <option value="">Choose a person</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.kind === 'planned' ? ' (planned)' : ` · ${p.sessions} a week`}</option>)}
        </select>
      </Labelled>
      <p className="sl-d" style={NOTE}>Next you choose what changes and from which date: a join, a leaver, temporary leave or a change to their sessions.</p>
      <div className="sl-sb" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="sl-link" onClick={onNewPerson}>Someone new? Plan a new starter</button>
        <span className="sl-r" style={{ gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={!id}>Next</button>
        </span>
      </div>
    </Modal>
  );
}

// A form, not loose inputs: pressing Enter after typing a name did nothing
// at all, which read as the button being broken. `onBack` is there when
// the dialog was opened from People, and goes back to it.
// A real list to choose from. This was a text box with suggestions, which
// only offers the suggestions that match what is already typed - and it
// opened holding "Salaried GP", so that was the only one ever offered.
// A role that is not on the list can still be typed, behind "Another role".
function RoleField({ value, onChange, roleOptions }) {
  const ids = roleOptions.map((o) => o.id);
  const [other, setOther] = useState(() => !!value && !ids.includes(value));
  return (
    <>
      <Labelled label="Role">
        <select value={other ? '__other' : value} style={{ ...FIELD, width: '100%' }}
          onChange={(e) => { if (e.target.value === '__other') { setOther(true); onChange(''); } else { setOther(false); onChange(e.target.value); } }}>
          {!other && !ids.includes(value) && <option value={value}>{value || 'Choose a role'}</option>}
          {ids.map((id) => <option key={id} value={id}>{id}</option>)}
          <option value="__other">Another role</option>
        </select>
      </Labelled>
      {other && (
        <Labelled label="Name of the role">
          <input autoFocus value={value} onChange={(e) => onChange(e.target.value)} placeholder="Locum GP" autoComplete="off" style={{ ...FIELD, width: '100%' }} />
        </Labelled>
      )}
    </>
  );
}

export function AddPersonDialog({ person, onChange, roleOptions, onAdd, onClose, onBack }) {
  return (
    <Modal title="Plan a new starter" onClose={onClose} onSubmit={onAdd} width={440}>
      <p className="sl-d" style={NOTE}>
        For someone who is due to join and is not on EMIS yet. Clinicians already on EMIS arrive on People by themselves with the next report upload.
      </p>
      <Labelled label="Name">
        <input autoFocus value={person.name} onChange={(e) => onChange({ ...person, name: e.target.value })}
          placeholder="Dr Patel, or New salaried GP" autoComplete="off" style={{ ...FIELD, width: '100%' }} />
      </Labelled>
      <RoleField value={person.role} onChange={(role) => onChange({ ...person, role })} roleOptions={roleOptions} />
      <p className="sl-d" style={NOTE}>Next you choose the date they start and their sessions a week. A planned person is drawn in italics until they are on EMIS, when they can be linked to their real entry from their row.</p>
      <div className="sl-sb" style={{ flexWrap: 'wrap' }}>
        {onBack ? <button type="button" className="sl-link" onClick={onBack}>Back to People</button> : <span />}
        <span className="sl-r" style={{ gap: 8 }}>
          <button type="button" className="sl-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={!person.name.trim()}>Add and set a start date</button>
        </span>
      </div>
    </Modal>
  );
}

export function PlannedPersonEditor({ edit, onChange, roleOptions, candidates, onSave, onLink, onRemove, onClose }) {
  const [linkTo, setLinkTo] = useState('');
  return (
    <Modal title="Planned person" onClose={onClose} onSubmit={() => onSave(edit)} width={460}>
      <Labelled label="Name">
        <input autoFocus value={edit.name} onChange={(e) => onChange({ ...edit, name: e.target.value })} autoComplete="off" style={{ ...FIELD, width: '100%' }} />
      </Labelled>
      <RoleField value={edit.role} onChange={(role) => onChange({ ...edit, role })} roleOptions={roleOptions} />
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
            <option value="">This person is now</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.sessions} a week</option>)}
          </select>
          <button type="button" className="sl-btn" disabled={!linkTo} onClick={() => onLink(edit.id, linkTo)}>Link</button>
        </div>
      </div>

      <div className="sl-sb" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="sl-link" style={{ color: 'var(--sl-short-fg)' }}
          onClick={async () => {
            if (await confirmDialog({
              title: `Remove ${edit.name || 'this planned person'}?`,
              message: 'They and every change planned for them are taken out of Staff changes. This cannot be undone.',
              confirmLabel: 'Remove', danger: true,
            })) onRemove();
          }}>Remove this person</button>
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
  const [mode, setMode] = useState(editor.mode || null);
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
              <button type="button" className="sl-link" style={{ color: 'var(--sl-short-fg)' }} aria-label={`Remove: ${eventTitle(e)}`}
                onClick={async () => { if (await onRemove(e.id)) onClose(); }}>Remove</button>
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
              <span>{mode === 'join' ? 'Joins on' : (suggestedFrom != null ? 'From' : 'New total')}</span>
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
                  {['maternity', 'paternity', 'sickness', 'sabbatical', 'other'].map((r) => <option key={r} value={r}>{r.charAt(0).toUpperCase()}{r.slice(1)}</option>)}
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
              ? (editor.isPlanned ? 'A planned person is not on Buddy cover yet, so these dates only move the sessions here.' : 'These exact dates are sent to Buddy cover, so cover is arranged for the right days.')
              : mode === 'change' && inThePast && suggestedFrom != null
                ? 'This date has passed, so the rota already shows the new number. Check the from figure: it is what draws the step on the chart and in the months before.'
                : 'Their sessions count from this date. The totals and the chart follow.'}
          </p>

          <div className="sl-r" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="sl-btn" onClick={() => setMode(null)}>Back</button>
            {editor.mode && <button type="button" className="sl-btn" onClick={onClose}>Not now</button>}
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
