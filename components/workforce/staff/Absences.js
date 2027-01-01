'use client';
// Changes and absences on ONE list. They were two panels doing the same
// job: Recorded changes (joins, leavers, long leave, session changes) and
// Absences (everything the board counts someone away for). A leaver or a
// long leave showed in both. This is the Recorded changes layout - a row
// each, running now first, then to come, then past - carrying the detail
// and the actions the Absences cards had.
//
// Leave synced from TeamNet is shown but not changed here: the sync
// rewrites its own rows, so an edit would be undone by the next one.
import { useMemo, useRef, useState } from 'react';
import { Panel, Chip, Seg } from '@/components/ui/slate';
import { absenceGroups, absenceDateProblem, isLongAbsence, ABSENCE_KINDS } from '@/lib/absences';
import { EVENT_TONE } from '@/components/workforce/CapacityChart';
import { eventTitle, fmtDate } from './labels';

const TYPE_WORD = { join: 'Joins', leave: 'Leaves', temp_leave: 'Away', change: 'Sessions' };
const field = { minHeight: 40, padding: '0 8px', borderRadius: 8, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-max)' };
const link = { fontSize: 13, minHeight: 24, flex: 'none' };
const danger = { ...link, color: 'var(--sl-short-fg)' };

const span = (from, to) => (from === to ? fmtDate(from) : `${fmtDate(from)} to ${fmtDate(to)}`);
const Chevron = ({ open }) => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ transform: open ? 'rotate(90deg)' : 'none' }}><path d="M6 3.5 10.5 8 6 12.5" /></svg>
);

export default function Absences({ changes, absences, events, suggestions, people, nameOf, today, canEdit, onAdd, onChangeDates, onDelete, onRemoveEvent, onAcceptSuggestion, monthLabel, navigate }) {
  const [show, setShow] = useState('main');
  const [openUpcoming, setOpenUpcoming] = useState(false);
  const [openPast, setOpenPast] = useState(false);
  const [edit, setEdit] = useState(null);      // { key, a, start, end }
  const [adding, setAdding] = useState(null);  // { who, kind, start, end }

  // When a row is removed the ones below move up, and the next Remove lands
  // under a cursor that has not moved. A second quick click then took out a
  // different person's record (Nicola's leaving date went this way, four
  // seconds after Laura's). So removing rests for a moment after each one.
  const restUntil = useRef(0);
  const [resting, setResting] = useState(false);
  const guarded = async (fn) => {
    if (Date.now() < restUntil.current) return;
    const done = await fn();
    if (done === false) return;
    restUntil.current = Date.now() + 2000;
    setResting(true);
    setTimeout(() => setResting(false), 2000);
  };

  const rows = useMemo(() => {
    const groups = absenceGroups({ absences, events, suggestions, nameOf, today, canEdit });
    const coverOf = new Map();
    const out = [];
    for (const g of groups) {
      for (const it of g.items) {
        if (it.kind === 'event') { coverOf.set(it.ev.id, it.cover); continue; }
        out.push({
          key: `${g.ref}|${it.key}`, kind: it.kind, it, ref: g.ref, name: g.name, from: it.from,
          state: it.state === 'now' ? 'active' : 'upcoming',
          main: it.kind === 'suggest' || it.origin === 'cover' || isLongAbsence(it.from, it.to),
        });
      }
    }
    for (const c of changes || []) {
      out.push({ key: `e|${c.ev.id}`, kind: 'event', ev: c.ev, cover: coverOf.get(c.ev.id) || null, ref: c.ev.personRef, name: nameOf(c.ev.personRef), from: c.from, state: c.state, main: true });
    }
    return out;
    // nameOf is rebuilt every render; the lists it reads are what matter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changes, absences, events, suggestions, today, canEdit, people]);

  const shown = rows.filter((r) => show === 'all' || r.main);
  const hidden = rows.length - rows.filter((r) => r.main).length;
  const by = (state, dir = 1) => shown.filter((r) => r.state === state).sort((x, y) => dir * String(x.from).localeCompare(String(y.from)) || String(x.name).localeCompare(String(y.name)));
  const active = by('active'), upcoming = by('upcoming'), past = by('past', -1);

  const editProblem = edit ? absenceDateProblem(absences, edit.a.clinicianId, edit.start, edit.end, { except: edit.a }) : '';
  const addProblem = adding ? (!adding.who ? 'Choose a person.' : absenceDateProblem(absences, adding.who, adding.start, adding.end)) : '';

  const renderRow = (r) => {
    if (r.kind === 'event') {
      const onBoard = r.ev.absenceId || r.ev.absenceStart;
      const detail = [
        r.cover ? `Buddy cover runs ${span(r.cover.startDate, r.cover.endDate)}` : onBoard ? 'Sent to Buddy cover' : '',
        r.ev.note, r.ev.by ? `Added by ${r.ev.by}` : '',
      ].filter(Boolean).join(' · ');
      return (
        <div key={r.key} className="sl-row" style={{ padding: '10px 20px', alignItems: 'flex-start' }}>
          <Chip tone={EVENT_TONE[r.ev.type]?.tone || 'mute'} style={{ minWidth: 76, justifyContent: 'center', flex: 'none' }}>{TYPE_WORD[r.ev.type] || r.ev.type}</Chip>
          <div style={{ flex: 1, minWidth: 0, lineHeight: 1.45 }}>
            <b style={{ color: 'var(--g-text-max)', marginRight: 10 }}>{r.name}</b>
            <span>{eventTitle(r.ev)}</span>
            {detail && <div className="sl-d" style={{ fontSize: 13 }}>{detail}</div>}
          </div>
          {canEdit && <button type="button" className="sl-link" style={danger} aria-label={`Remove this change: ${r.name}, ${eventTitle(r.ev)}`}
            title={onBoard ? 'Removes the change, and the cover it set up on Buddy cover' : 'Removes the change'} disabled={resting} onClick={() => guarded(() => onRemoveEvent(r.ev.id))}>Remove</button>}
        </div>
      );
    }
    const it = r.it;
    if (r.kind === 'suggest') {
      return (
        <div key={r.key} className="sl-row" style={{ padding: '10px 20px', alignItems: 'flex-start' }}>
          <Chip tone="mute" style={{ minWidth: 76, justifyContent: 'center', flex: 'none' }}>{it.sg.type === 'leave' ? 'Leaves' : 'Away'}</Chip>
          <div style={{ flex: 1, minWidth: 0, lineHeight: 1.45 }}>
            <b style={{ color: 'var(--g-text-max)', marginRight: 10 }}>{r.name}</b>
            <span>{it.sg.type === 'leave' ? `Leaves in ${monthLabel(it.sg.month)}` : `Away ${monthLabel(it.sg.month)} to ${monthLabel(it.sg.toMonth)}`}</span>
            <div className="sl-d" style={{ fontSize: 13 }}>Set on Buddy cover, not yet a change here</div>
          </div>
          <button type="button" className="sl-link" style={link} title="Record it as a change, so the sessions and the chart follow" onClick={() => onAcceptSuggestion(it.sg)}>Add as a change</button>
        </div>
      );
    }
    const editing = edit?.key === r.key;
    const leaver = it.origin === 'cover' && /wind[ -]?down|leaving/i.test(it.a.reason || '');
    const source = it.origin === 'teamnet' ? 'From TeamNet. Change it in TeamNet' : it.origin === 'cover' ? 'Set on Buddy cover' : 'Added here';
    return (
      <div key={r.key} className="sl-row" style={{ padding: '10px 20px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <Chip tone={leaver ? 'short' : 'tight'} style={{ minWidth: 76, justifyContent: 'center', flex: 'none' }}>{leaver ? 'Leaves' : 'Away'}</Chip>
        <div style={{ flex: 1, minWidth: 0, lineHeight: 1.45 }}>
          <b style={{ color: 'var(--g-text-max)', marginRight: 10 }}>{r.name}</b>
          <span>{it.label}{it.session ? ` (${it.session.toUpperCase()} only)` : ''}, {span(it.from, it.to)}</span>
          <div className="sl-d" style={{ fontSize: 13 }}>{source}</div>
          {it.sg && canEdit && <button type="button" className="sl-link" style={link} title="Record it as a change, so the sessions and the chart follow" onClick={() => onAcceptSuggestion(it.sg)}>Add as a change</button>}
        </div>
        {canEdit && it.editable && !editing && (
          <span className="sl-r" style={{ gap: 14, flex: 'none' }}>
            <button type="button" className="sl-link" style={link} aria-label={`Change dates: ${r.name}, ${it.label}, ${span(it.from, it.to)}`} onClick={() => setEdit({ key: r.key, a: it.a, start: it.from, end: it.to })}>Change dates</button>
            <button type="button" className="sl-link" style={danger} aria-label={`Delete this absence: ${r.name}, ${it.label}, ${span(it.from, it.to)}`} title="Deletes this absence, so Buddy cover stops counting them as away on these dates" disabled={resting} onClick={() => guarded(() => onDelete(it.a))}>Delete</button>
          </span>
        )}
        {editing && (
          <form onSubmit={(e) => { e.preventDefault(); if (editProblem) return; onChangeDates(it.a, edit.start, edit.end); setEdit(null); }}
            className="sl-r" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: '1 1 100%', paddingLeft: 88 }}>
            {[['start', 'From'], ['end', 'To']].map(([k, label]) => (
              <label key={k} style={{ display: 'block' }}>
                <span className="sl-d" style={{ display: 'block', fontSize: 12, marginBottom: 2 }}>{label}</span>
                <input type="date" value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} aria-label={`${r.name}: ${label.toLowerCase()} date`} style={field} />
              </label>
            ))}
            <button type="submit" className="sl-btn sl-btn-sm" disabled={!!editProblem}>Save</button>
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => setEdit(null)}>Cancel</button>
            {editProblem && <span role="alert" style={{ flex: '1 1 100%', fontSize: 13, color: 'var(--sl-short-fg)' }}>{editProblem}</span>}
          </form>
        )}
      </div>
    );
  };

  const fold = (label, n, open, toggle) => (
    <button type="button" onClick={toggle} aria-expanded={open} className="sl-d"
      style={{ width: '100%', textAlign: 'left', padding: '0 20px', minHeight: 44, display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, background: 'none', border: 0, borderTop: '1px solid var(--sl-line)', cursor: 'pointer' }}>
      <Chevron open={open} />
      {label} <span className="sl-m">{n}</span>
    </button>
  );

  return (
    <Panel title="Changes and absences" sub={`${active.length} now, ${upcoming.length} to come`}
      right={<span className="sl-r" style={{ gap: 10, flexWrap: 'wrap' }}>
        <Seg small label="Show" value={show} onChange={setShow} options={[{ id: 'main', label: 'Changes and long absences' }, { id: 'all', label: 'Everything' }]} />
        {canEdit && !adding && <button type="button" className="sl-btn sl-btn-sm" onClick={() => setAdding({ who: '', kind: ABSENCE_KINDS[0].id, start: today, end: today })}>Add an absence</button>}
      </span>}>
      {adding && (
        <form onSubmit={(e) => { e.preventDefault(); if (addProblem) return; onAdd(adding); if (!isLongAbsence(adding.start, adding.end)) setShow('all'); if (adding.start > today) setOpenUpcoming(true); setAdding(null); }}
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
              : 'This marks them as away on Buddy cover. For a leaver, or leave that should also take their sessions out of the chart, use Add a change at the top of the page.'}
          </span>
        </form>
      )}

      {shown.length === 0 ? (
        <div className="sl-d" style={{ padding: '20px', fontSize: 14 }}>
          Nothing recorded yet. {canEdit ? 'Use Add a change for a join, a leaver, long leave or a change to sessions, or Add an absence for leave.' : ''}
        </div>
      ) : (
        <div>
          <div className="sl-k" style={{ padding: '12px 20px 4px', color: 'var(--sl-tight-fg)' }}>Active now</div>
          {active.length > 0 ? active.map(renderRow) : <div className="sl-d" style={{ padding: '4px 20px 12px', fontSize: 14 }}>Nothing running today.</div>}
          {upcoming.length > 0 && fold('Upcoming', upcoming.length, openUpcoming, () => setOpenUpcoming((v) => !v))}
          {openUpcoming && upcoming.map(renderRow)}
          {past.length > 0 && fold('Past', past.length, openPast, () => setOpenPast((v) => !v))}
          {openPast && past.map(renderRow)}
        </div>
      )}
      <div className="sl-d" style={{ padding: '12px 20px', borderTop: '1px solid var(--sl-line)', fontSize: 13, lineHeight: 1.5 }}>
        {show === 'main' && hidden > 0 ? <>{hidden} shorter {hidden === 1 ? 'absence is' : 'absences are'} not shown, such as holidays and training: <button type="button" className="sl-link" onClick={() => setShow('all')}>show everything</button>. </> : null}
        <button type="button" className="sl-link" onClick={() => navigate?.('buddy-cover')}>Buddy cover</button>, Today and the briefing all read absences from this list. Leave from TeamNet is changed in TeamNet. Marking someone in or away for a single day is still done on Buddy cover.
      </div>
    </Panel>
  );
}
