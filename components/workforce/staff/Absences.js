'use client';
// Every absence the site holds, a card for each person, and the one place
// to change them. Leave synced from TeamNet is shown but not changed here:
// the sync rewrites its own rows, so an edit would be undone by the next one.
import { useMemo, useState } from 'react';
import { Panel, Chip, Seg } from '@/components/ui/slate';
import { absenceGroups, absenceDateProblem, ABSENCE_KINDS } from '@/lib/absences';
import { eventTitle, fmtDate } from './labels';

const cap = (w) => `${String(w).charAt(0).toUpperCase()}${String(w).slice(1)}`;
const FOLD = 3;
const field = { minHeight: 40, padding: '0 8px', borderRadius: 8, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-max)' };
const link = { fontSize: 13, minHeight: 24 };
const span = (from, to) => (from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`);

export default function Absences({ absences, events, suggestions, people, nameOf, today, canEdit, onAdd, onChangeDates, onDelete, onRemoveEvent, onAcceptSuggestion, monthLabel, navigate }) {
  const [show, setShow] = useState('long');
  const [open, setOpen] = useState({});        // person -> every line shown
  const [edit, setEdit] = useState(null);      // { key, start, end }
  const [adding, setAdding] = useState(null);  // { who, kind, start, end }

  const groups = useMemo(
    () => absenceGroups({ absences, events, suggestions, nameOf, today, canEdit }),
    // nameOf is rebuilt every render; the lists it reads are what matter
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [absences, events, suggestions, today, canEdit, people]
  );
  const shown = groups.filter((g) => (show === 'now' ? g.awayNow : show === 'long' ? g.long : true));
  const lines = groups.reduce((n, g) => n + g.items.length, 0);

  const editProblem = edit ? absenceDateProblem(absences, edit.a.clinicianId, edit.start, edit.end, { except: edit.a }) : '';
  const addProblem = adding ? (!adding.who ? 'Choose a person.' : absenceDateProblem(absences, adding.who, adding.start, adding.end)) : '';

  const lineTitle = (it) => (it.kind === 'absence' ? `${it.label}${it.session ? ` (${it.session.toUpperCase()} only)` : ''}`
    : it.kind === 'event' ? cap(eventTitle(it.ev))
    : it.sg.type === 'leave' ? `Leaves in ${monthLabel(it.sg.month)}` : `Away ${monthLabel(it.sg.month)} to ${monthLabel(it.sg.toMonth)}`);
  const lineWhen = (it) => (it.kind === 'absence' ? span(it.from, it.to)
    : it.kind === 'event' && it.cover ? `Buddy cover runs ${span(it.cover.startDate, it.cover.endDate)}`
    : '');
  const lineFrom = (it) => (it.kind === 'event' ? 'Recorded as a change on this page'
    : it.kind === 'suggest' ? 'Set on Buddy cover, not yet a change here'
    : it.origin === 'teamnet' ? 'From TeamNet. Change it in TeamNet'
    : it.origin === 'cover' ? 'Set on Buddy cover'
    : 'Added in GPDash');

  return (
    <Panel title="Absences" sub={`${lines} current or to come, ${groups.length} ${groups.length === 1 ? 'person' : 'people'}`}
      right={<span className="sl-r" style={{ gap: 10, flexWrap: 'wrap' }}>
        <Seg small label="Show" value={show} onChange={setShow} options={[{ id: 'long', label: 'Long absences and leavers' }, { id: 'now', label: 'Away now' }, { id: 'all', label: 'Everyone' }]} />
        {canEdit && !adding && <button type="button" className="sl-btn sl-btn-sm" onClick={() => setAdding({ who: '', kind: ABSENCE_KINDS[0].id, start: today, end: today })}>Add an absence</button>}
      </span>}>
      {adding && (
        <form onSubmit={(e) => { e.preventDefault(); if (addProblem) return; onAdd(adding); setAdding(null); if (show === 'now' && adding.start > today) setShow('all'); else if (show === 'long') setShow('all'); }}
          className="sl-r" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', padding: '14px 20px', borderBottom: '1px solid var(--sl-line)' }}>
          <label style={{ display: 'block' }}>
            <span className="sl-d" style={{ display: 'block', fontSize: 12, marginBottom: 2 }}>Who</span>
            <select value={adding.who} onChange={(e) => setAdding({ ...adding, who: e.target.value })} style={{ ...field, minWidth: 180 }}>
              <option value="">Choose a person</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label style={{ display: 'block' }}>
            <span className="sl-d" style={{ display: 'block', fontSize: 12, marginBottom: 2 }}>What</span>
            <select value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value })} style={field}>
              {ABSENCE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </label>
          {[['start', 'From'], ['end', 'To']].map(([k, label]) => (
            <label key={k} style={{ display: 'block' }}>
              <span className="sl-d" style={{ display: 'block', fontSize: 12, marginBottom: 2 }}>{label}</span>
              <input type="date" value={adding[k]} style={field}
                onChange={(e) => setAdding({ ...adding, [k]: e.target.value, ...(k === 'start' && adding.end < e.target.value ? { end: e.target.value } : {}) })} />
            </label>
          ))}
          <button type="submit" className="sl-btn sl-btn-sm sl-btn-primary" disabled={!!addProblem}>Add</button>
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => setAdding(null)}>Cancel</button>
          <span className="sl-d" style={{ flex: '1 1 100%', fontSize: 13 }}>
            {adding.who && addProblem ? <span role="alert" style={{ color: 'var(--sl-short-fg)' }}>{addProblem}</span>
              : 'For someone leaving, or away for weeks at a time, use Add a change at the top of the page instead: it adjusts the sessions as well.'}
          </span>
        </form>
      )}

      <div style={{ padding: '14px 20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 10, alignItems: 'start' }}>
        {shown.map((g) => {
          const all = open[g.ref] || g.items.length <= FOLD + 1;
          const items = all ? g.items : g.items.slice(0, FOLD);
          return (
            <div key={g.ref} className="sl-in" style={{ padding: '10px 12px', lineHeight: 1.4 }}>
              <div className="sl-sb" style={{ gap: 8 }}>
                <b style={{ color: 'var(--g-text-max)', minWidth: 0 }}>{g.name}</b>
                {g.awayNow && <Chip tone="tight" style={{ flex: 'none', fontSize: 12 }}>Away now</Chip>}
              </div>
              {items.map((it) => {
                const key = `${g.ref}|${it.key}`;
                const editing = edit?.key === key;
                return (
                  <div key={it.key} style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--sl-line)' }}>
                    <span style={{ display: 'block', color: 'var(--g-text-hi)' }}>
                      {lineTitle(it)}{lineWhen(it) && <span className="sl-d">{it.kind === 'absence' ? ' · ' : '. '}{lineWhen(it)}</span>}
                    </span>
                    <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{lineFrom(it)}.</span>
                    {editing ? (
                      <form onSubmit={(e) => { e.preventDefault(); if (editProblem) return; onChangeDates(it.a, edit.start, edit.end); setEdit(null); }}
                        className="sl-r" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'flex-end' }}>
                        {[['start', 'From'], ['end', 'To']].map(([k, label]) => (
                          <label key={k} style={{ display: 'block' }}>
                            <span className="sl-d" style={{ display: 'block', fontSize: 12, marginBottom: 2 }}>{label}</span>
                            <input type="date" value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} aria-label={`${g.name}: ${label.toLowerCase()} date`} style={field} />
                          </label>
                        ))}
                        <button type="submit" className="sl-btn sl-btn-sm" disabled={!!editProblem}>Save</button>
                        <button type="button" className="sl-btn sl-btn-sm" onClick={() => setEdit(null)}>Cancel</button>
                        {editProblem && <span role="alert" style={{ flex: '1 1 100%', fontSize: 13, color: 'var(--sl-short-fg)' }}>{editProblem}</span>}
                      </form>
                    ) : canEdit && (it.editable || it.kind !== 'absence' || it.sg) && (
                      <div className="sl-r" style={{ gap: 14, flexWrap: 'wrap', marginTop: 4 }}>
                        {it.kind === 'absence' && it.editable && <button type="button" className="sl-link" style={link} aria-label={`Change dates: ${g.name}, ${it.label}, ${span(it.from, it.to)}`} onClick={() => setEdit({ key, a: it.a, start: it.from, end: it.to })}>Change dates</button>}
                        {it.sg && <button type="button" className="sl-link" style={link} title="Record it as a change here as well, so the sessions and the chart follow" onClick={() => onAcceptSuggestion(it.sg)}>Add as a change</button>}
                        {it.kind === 'absence' && it.editable && <button type="button" className="sl-link" style={{ ...link, color: 'var(--sl-short-fg)' }} aria-label={`Delete this absence: ${g.name}, ${it.label}, ${span(it.from, it.to)}`} onClick={() => onDelete(it.a)}>Delete this absence</button>}
                        {it.kind === 'event' && <button type="button" className="sl-link" style={{ ...link, color: 'var(--sl-short-fg)' }} aria-label={`Remove this change: ${g.name}, ${eventTitle(it.ev)}`} title="Removes the change from Staff changes, and the cover it set up on Buddy cover" onClick={() => onRemoveEvent(it.ev.id)}>Remove this change</button>}
                      </div>
                    )}
                  </div>
                );
              })}
              {g.items.length > FOLD + 1 && (
                <button type="button" className="sl-link" aria-expanded={!!open[g.ref]} style={{ ...link, marginTop: 8 }} onClick={() => setOpen({ ...open, [g.ref]: !open[g.ref] })}>
                  {open[g.ref] ? 'Show fewer' : `Show ${g.items.length - FOLD} more`}
                </button>
              )}
            </div>
          );
        })}
        {shown.length === 0 && (
          <span className="sl-d" style={{ fontSize: 14, padding: '6px 0' }}>{groups.length === 0 ? 'No absences recorded from today onwards.' : 'Nobody matches that view.'}</span>
        )}
      </div>
      <div className="sl-d" style={{ padding: '12px 20px', borderTop: '1px solid var(--sl-line)', fontSize: 13, lineHeight: 1.5 }}>
        Every absence GPDash knows about, from today onwards. Someone who has left comes off the list eight weeks after their leaving date. <button type="button" className="sl-link" onClick={() => navigate?.('buddy-cover')}>Buddy cover</button>, Today and the briefing all read from this list. Leave from TeamNet is changed in TeamNet and arrives here at the next sync. Marking someone in or away for a single day is still done on Buddy cover.
      </div>
    </Panel>
  );
}
