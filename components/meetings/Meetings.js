'use client';

import { useState, useEffect, useCallback, useMemo, useId } from 'react';
import { createClient } from '@/utils/supabase/client';
import { isLeadership } from '@/lib/permissions';
import { useToast, Skeleton } from '@/components/ui';
import { PageTop, Panel, Stat, StatRow, Seg, Chip, DateBlock } from '@/components/ui/slate';
import MeetingDetail from './MeetingDetail';
import MeetingSchedules from './MeetingSchedules';
import MeetingUpload from './MeetingUpload';
import ActionRegister from './ActionRegister';
import { MEETING_TYPES, typeLabel, field, Label, ErrorNote, Empty, MeetingStyles } from './kit';
import {
  localIso, fmt, fmtShort, clock, plural, splitMeetings, meetingChip, meetingLine,
  dueChip, openActionsByUrgency, buildHeadline, buildStats,
} from './overview';

const VIEWS = [
  { id: 'meetings', label: 'Meetings' },
  { id: 'actions', label: 'Actions' },
  { id: 'schedules', label: 'Schedules' },
  { id: 'import', label: 'Import' },
];
const LIST_LIMIT = 6;      // rows of each kind (upcoming, past) before "show all"
const REGISTER_LIMIT = 8;  // actions shown beside the list

export default function Meetings({ data }) {
  const supabase = createClient();
  const toast = useToast();
  const practiceId = data?._v4?.practiceId || null;
  const allowed = isLeadership(data);

  const [meetings, setMeetings] = useState(null); // null = loading
  const [actions, setActions] = useState(null);   // null = loading
  const [itemCounts, setItemCounts] = useState({}); // meeting id -> confirmed agenda items
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);     // viewing a single meeting
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState('meetings');     // 'meetings' | 'actions' | 'schedules' | 'import'
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    if (!practiceId || !allowed) return;
    setError('');
    try {
      const [mRes, aRes] = await Promise.all([
        supabase.from('meetings').select('*').eq('practice_id', practiceId).order('meeting_date', { ascending: false }),
        supabase.from('meeting_actions').select('*').eq('practice_id', practiceId),
      ]);
      if (mRes.error) throw mRes.error;
      const rows = mRes.data || [];
      setMeetings(rows);
      if (aRes.error) { setActions([]); setError(`the action register failed (${aRes.error.message || 'the request failed'})`); }
      else setActions(aRes.data || []);

      // Agenda sizes, for the meetings still to be held: that is what tells
      // "Agenda ready" from "Agenda due".
      const live = rows.filter((m) => m.status === 'scheduled' || m.status === 'in_progress').map((m) => m.id);
      if (live.length) {
        const iRes = await supabase.from('agenda_items').select('meeting_id, item_status').in('meeting_id', live);
        if (iRes.error) throw new Error(`the agendas failed (${iRes.error.message || 'the request failed'})`);
        const counts = {};
        (iRes.data || []).forEach((it) => { if (it.item_status !== 'proposed') counts[it.meeting_id] = (counts[it.meeting_id] || 0) + 1; });
        setItemCounts(counts);
      } else setItemCounts({});
    } catch (e) {
      setError(e?.message || 'the request failed');
      setMeetings((m) => m || []);
      setActions((a) => a || []);
    }
  }, [practiceId, allowed, supabase]);

  useEffect(() => { load(); }, [load]);

  const today = localIso();
  const stats = useMemo(() => buildStats(meetings, actions, today), [meetings, actions, today]);
  const { upcoming, past } = useMemo(() => splitMeetings(meetings || [], today), [meetings, today]);
  const register = useMemo(() => openActionsByUrgency(actions || []), [actions]);
  const actionCounts = useMemo(() => {
    const c = {};
    (actions || []).forEach((a) => { if (a.meeting_id) c[a.meeting_id] = (c[a.meeting_id] || 0) + 1; });
    return c;
  }, [actions]);
  const meetingById = useMemo(() => Object.fromEntries((meetings || []).map((m) => [m.id, m])), [meetings]);

  // Guard: should never render for non-leadership (nav hides it + RLS blocks
  // data), but fail safe with a clear message rather than an empty screen.
  if (!allowed) {
    return (
      <div>
        <PageTop headline="Meetings." sub="Leadership only" />
        <Panel>
          <Empty title="Leadership only">Meetings, agendas and the action register are open to the practice owner, partners and practice managers. Ask one of them if you need something from a meeting.</Empty>
        </Panel>
      </div>
    );
  }

  if (openId) {
    return (
      <MeetingDetail
        meetingId={openId}
        data={data}
        onBack={() => { setOpenId(null); load(); }}
      />
    );
  }

  // Leaving a view that edits actions or meetings: refresh the overview.
  const changeTab = (id) => { setTab(id); if (id === 'meetings') load(); };
  const startNew = () => { setTab('meetings'); setCreating(true); };

  const hidden = Math.max(0, upcoming.length - LIST_LIMIT) + Math.max(0, past.length - LIST_LIMIT);
  const shown = showAll || !hidden ? [...upcoming, ...past] : [...upcoming.slice(0, LIST_LIMIT), ...past.slice(0, LIST_LIMIT)];
  const next = stats.next;

  return (
    <div className="mt-scope">
      <MeetingStyles />
      <PageTop
        headline={error && !meetings?.length ? 'Meetings.' : buildHeadline(meetings, actions, today)}
        sub="Leadership only"
        actions={<>
          <Seg options={VIEWS} value={tab} onChange={changeTab} label="Meetings views" />
          <button type="button" className={`sl-btn ${creating && tab === 'meetings' ? '' : 'sl-btn-primary'}`} onClick={startNew}>New meeting</button>
        </>}
      />

      {error && tab === 'meetings' && <ErrorNote style={{ marginBottom: 14 }}>Meetings could not be loaded: {error}</ErrorNote>}

      {tab === 'actions' && <ActionRegister data={data} />}
      {tab === 'schedules' && <MeetingSchedules data={data} onChanged={() => { load(); setTab('meetings'); }} />}
      {tab === 'import' && <MeetingUpload data={data} onFiled={() => { load(); }} />}

      {tab === 'meetings' && (
        <div className="sl-grid">
          <StatRow min={150}>
            <Stat
              label="Next meeting"
              value={meetings === null ? '–' : next ? fmt(next.meeting_date, { weekday: 'short', day: 'numeric', month: 'short' }) : 'None'}
              sub={meetings === null ? 'Loading' : next ? [next.title, clock(next.start_time)].filter(Boolean).join(', ') : 'Nothing scheduled'}
              onClick={next ? () => setOpenId(next.id) : undefined}
              title={next ? 'Open this meeting' : undefined}
            />
            <Stat
              label="Open actions"
              value={actions === null ? '–' : stats.open}
              sub={actions === null ? 'Loading' : stats.open ? (stats.openMeetings ? `across ${plural(stats.openMeetings, 'meeting')}` : 'not linked to a meeting') : 'nothing outstanding'}
              onClick={() => changeTab('actions')}
              title="Open the action register"
            />
            <Stat
              label="Overdue"
              value={actions === null ? '–' : stats.overdue}
              tone={stats.overdue > 0 ? 'short' : null}
              sub={actions === null ? 'Loading' : stats.overdue ? `oldest by ${plural(stats.oldestDays, 'day')}` : 'none past their date'}
              onClick={() => changeTab('actions')}
              title="Open the action register"
            />
            <Stat
              label="Closed this month"
              value={actions === null ? '–' : stats.closedThisMonth}
              sub={actions === null ? 'Loading' : `${stats.raisedThisMonth} raised this month`}
            />
          </StatRow>

          {creating && (
            <NewMeetingForm
              practiceId={practiceId}
              userId={data?._v4?.userId}
              onCancel={() => setCreating(false)}
              onCreated={(id) => { setCreating(false); load(); setOpenId(id); toast('Meeting created', 'success'); }}
            />
          )}

          <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)', alignItems: 'start' }}>
            <Panel title="Meetings" right="Upcoming first">
              <div style={{ padding: '6px 20px 10px' }}>
                {meetings === null && (
                  <div className="flex flex-col gap-2.5" style={{ padding: '8px 0' }}>
                    {[0, 1, 2].map((i) => <Skeleton key={i} variant="card" style={{ height: 52 }} />)}
                  </div>
                )}
                {meetings && meetings.length === 0 && (
                  <Empty title={error ? "Nothing to show" : "No meetings yet"}>
                    {error ? 'Nothing could be loaded. The reason is shown above.' : 'Create your first meeting to start building an agenda, or set up a schedule to generate the dates for a recurring one.'}
                    {!error && !creating && (
                      <div style={{ marginTop: 14 }}>
                        <button type="button" className="sl-btn" onClick={startNew}>New meeting</button>
                      </div>
                    )}
                  </Empty>
                )}
                {shown.map((m, i) => {
                  const chip = meetingChip(m, itemCounts[m.id] || 0, today);
                  const line = meetingLine(m, { itemCount: itemCounts[m.id] || 0, actionCount: actionCounts[m.id] || 0, type: typeLabel(m.meeting_type) }, today);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setOpenId(m.id)}
                      className="sl-sb w-full text-left mt-rowbtn"
                      style={{ minHeight: 44, padding: '8px 0', background: 'none', border: 0, borderTop: i ? '1px solid var(--sl-line)' : 0, cursor: 'pointer', color: 'inherit', font: 'inherit' }}
                    >
                      <span className="sl-r min-w-0" style={{ gap: 14 }}>
                        <DateBlock day={fmt(m.meeting_date, { day: 'numeric' })} month={fmt(m.meeting_date, { month: 'short' })} />
                        <span className="min-w-0" style={{ lineHeight: 1.35 }}>
                          <b className="block" style={{ fontWeight: 600, color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{m.title}</b>
                          <span className="sl-d block" style={{ fontSize: 13 }}>{line}</span>
                        </span>
                      </span>
                      <Chip tone={chip.tone} style={{ flex: 'none' }}>{chip.label}</Chip>
                    </button>
                  );
                })}
                {(hidden > 0 || showAll) && (
                  <div style={{ borderTop: '1px solid var(--sl-line)', padding: '10px 0 2px' }}>
                    <button type="button" className="sl-link" style={{ minHeight: 32 }} onClick={() => setShowAll((v) => !v)}>
                      {showAll ? 'Show fewer' : `Show all ${meetings.length} meetings`}
                    </button>
                  </div>
                )}
              </div>
            </Panel>

            <Panel title="Action register" right={<button type="button" className="sl-link" style={{ minHeight: 32 }} onClick={() => changeTab('actions')}>All actions</button>}>
              <div style={{ padding: '6px 20px 10px' }}>
                {actions === null && (
                  <div className="flex flex-col gap-2.5" style={{ padding: '8px 0' }}>
                    {[0, 1, 2].map((i) => <Skeleton key={i} variant="card" style={{ height: 44 }} />)}
                  </div>
                )}
                {actions && register.length === 0 && (
                  <Empty title="No open actions">Actions raised against agenda items in a meeting appear here.</Empty>
                )}
                {register.slice(0, REGISTER_LIMIT).map((a, i) => {
                  const chip = dueChip(a, today);
                  const mtg = a.meeting_id ? meetingById[a.meeting_id] : null;
                  const who = [a.assignee_name || 'Unassigned', mtg?.meeting_date ? `from ${fmtShort(mtg.meeting_date)}` : null].filter(Boolean).join(', ');
                  const Tag = mtg ? 'button' : 'div';
                  return (
                    <Tag
                      key={a.id}
                      {...(mtg ? { type: 'button', onClick: () => setOpenId(mtg.id), title: `Open ${mtg.title}` } : {})}
                      className={`sl-sb w-full text-left ${mtg ? 'mt-rowbtn' : ''}`}
                      style={{ minHeight: 44, padding: '8px 0', background: 'none', border: 0, borderTop: i ? '1px solid var(--sl-line)' : 0, cursor: mtg ? 'pointer' : undefined, color: 'inherit', font: 'inherit' }}
                    >
                      <span className="min-w-0" style={{ lineHeight: 1.35, flex: 1 }}>
                        <b className="block" style={{ fontWeight: 600, color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{a.description}</b>
                        <span className="sl-d block" style={{ fontSize: 13 }}>{who}{a.status === 'in_progress' ? ', in progress' : ''}</span>
                      </span>
                      <Chip tone={chip.tone} style={{ flex: 'none' }}>{chip.label}</Chip>
                    </Tag>
                  );
                })}
                {register.length > REGISTER_LIMIT && (
                  <div style={{ borderTop: '1px solid var(--sl-line)', padding: '10px 0 2px' }}>
                    <button type="button" className="sl-link" style={{ minHeight: 32 }} onClick={() => changeTab('actions')}>
                      {register.length - REGISTER_LIMIT} more open in the register
                    </button>
                  </div>
                )}
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

function NewMeetingForm({ practiceId, userId, onCancel, onCreated }) {
  const supabase = createClient();
  const today = localIso();
  const id = useId();
  const [title, setTitle] = useState('');
  const [type, setType] = useState('partners');
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [bad, setBad] = useState(null); // which field the message is about

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) { setBad('title'); setErr('Give the meeting a title.'); return; }
    if (!date) { setBad('date'); setErr('Choose the date of the meeting.'); return; }
    setBusy(true); setErr(''); setBad(null);
    try {
      const { data: row, error } = await supabase
        .from('meetings')
        .insert({
          practice_id: practiceId,
          title: title.trim(),
          meeting_type: type,
          meeting_date: date,
          created_by: userId || null,
        })
        .select('id')
        .single();
      if (error) throw error;
      onCreated(row.id);
    } catch (e2) {
      setErr(`The meeting could not be created: ${e2?.message || 'the request failed'}`);
      setBusy(false);
    }
  };

  return (
    <Panel title="New meeting">
      <form onSubmit={submit} noValidate style={{ padding: '14px 20px 18px' }}>
        <ErrorNote style={{ marginBottom: 12 }}>{err}</ErrorNote>
        <div className="flex gap-3 flex-wrap">
          <div style={{ flex: '2 1 260px' }}>
            <Label htmlFor={`${id}-title`}>Title</Label>
            <input id={`${id}-title`} style={field} value={title} onChange={(e) => { setTitle(e.target.value); if (bad === 'title') { setBad(null); setErr(''); } }} aria-invalid={bad === 'title'} placeholder="For example: Monthly partners meeting" autoFocus />
          </div>
          <div style={{ flex: '1 1 180px' }}>
            <Label htmlFor={`${id}-type`}>Type</Label>
            <select id={`${id}-type`} style={{ ...field, cursor: 'pointer' }} value={type} onChange={(e) => setType(e.target.value)}>
              {MEETING_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
          <div style={{ flex: '1 1 180px' }}>
            <Label htmlFor={`${id}-date`}>Date</Label>
            <input id={`${id}-date`} style={field} type="date" value={date} onChange={(e) => { setDate(e.target.value); if (bad === 'date') { setBad(null); setErr(''); } }} aria-invalid={bad === 'date'} />
          </div>
        </div>
        <div className="flex gap-2.5 mt-4 justify-end flex-wrap">
          <button type="button" className="sl-btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={busy} style={{ cursor: busy ? 'wait' : undefined }}>
            {busy ? 'Creating…' : 'Create meeting'}
          </button>
        </div>
      </form>
    </Panel>
  );
}
