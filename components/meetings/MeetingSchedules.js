'use client';

import { useState, useEffect, useCallback, useId } from 'react';
import { createClient } from '@/utils/supabase/client';
import { useToast, Skeleton, confirmDialog } from '@/components/ui';
import { Panel } from '@/components/ui/slate';
import { MEETING_TYPES, typeLabel, field, Label, ErrorNote, Empty } from './kit';
import { fmtShort } from './overview';
import { generateOccurrences, missingOccurrences, describeSchedule, DOW_LABELS, NTH_LABELS } from '@/lib/meeting-schedules';

export default function MeetingSchedules({ data, onChanged }) {
  const supabase = createClient();
  const toast = useToast();
  const practiceId = data?._v4?.practiceId || null;
  const userId = data?._v4?.userId || null;

  const [schedules, setSchedules] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [note, setNote] = useState(''); // something worth saying that is not an error

  const load = useCallback(async () => {
    if (!practiceId) return;
    try {
      const { data: rows, error: err } = await supabase
        .from('meeting_schedules')
        .select('*')
        .eq('practice_id', practiceId)
        .order('created_at', { ascending: true });
      if (err) throw err;
      setSchedules(rows || []);
      setError('');
    } catch (e) {
      setError(`Schedules could not be loaded: ${e?.message || 'the request failed'}`);
      setSchedules([]);
    }
  }, [practiceId, supabase]);

  useEffect(() => { load(); }, [load]);

  // Generate the next N occurrences for a schedule, skipping dates that already
  // exist (idempotent). Inserts empty scheduled meetings ready for agendas.
  const generate = async (schedule, count = 12) => {
    setBusyId(schedule.id); setError(''); setNote('');
    try {
      const { data: existing, error: exErr } = await supabase
        .from('meetings')
        .select('meeting_date')
        .eq('practice_id', practiceId)
        .eq('schedule_id', schedule.id);
      if (exErr) throw exErr;
      const have = (existing || []).map((r) => r.meeting_date);
      const toCreate = missingOccurrences(schedule, have, count);
      if (toCreate.length === 0) {
        setNote(`Every date for "${schedule.title}" in the next ${count} occurrences is already in the list of meetings. Nothing was added.`);
        setBusyId(null);
        return;
      }
      const rows = toCreate.map((iso) => ({
        practice_id: practiceId,
        schedule_id: schedule.id,
        title: schedule.title,
        meeting_type: schedule.meeting_type,
        meeting_date: iso,
        start_time: schedule.start_time || null,
        location: schedule.location || null,
        created_by: userId || null,
      }));
      const { error: insErr } = await supabase.from('meetings').insert(rows);
      if (insErr) throw insErr;
      setBusyId(null);
      toast(`${rows.length} meeting${rows.length === 1 ? '' : 's'} added to the calendar`, 'success');
      if (onChanged) onChanged();
    } catch (e) {
      setError(`The meetings could not be created: ${e?.message || 'the request failed'}`);
      setBusyId(null);
    }
  };

  const removeSchedule = async (id) => {
    const s = (schedules || []).find((x) => x.id === id);
    const ok = await confirmDialog({
      title: 'Delete this schedule?',
      message: `"${s?.title || 'This schedule'}" will stop generating dates. Meetings already created from it are kept, with their agendas and minutes. This cannot be undone.`,
      confirmLabel: 'Delete schedule',
      danger: true,
    });
    if (!ok) return;
    setBusyId(id); setNote('');
    try {
      // Deleting a schedule keeps its past meetings (schedule_id -> null).
      const { error } = await supabase.from('meeting_schedules').delete().eq('id', id);
      if (error) throw error;
      toast('Schedule deleted', 'success');
      load();
      setBusyId(null);
    } catch (e) { setError(`The schedule could not be deleted: ${e?.message || 'the request failed'}`); setBusyId(null); }
  };

  return (
    <div className="sl-grid">
      {creating && (
        <ScheduleForm
          practiceId={practiceId}
          userId={userId}
          onCancel={() => setCreating(false)}
          onCreated={() => { setCreating(false); load(); }}
        />
      )}

      <Panel
        title="Schedules"
        sub="Set up a recurring meeting once, then generate its next 12 dates"
        right={!creating && <button type="button" className="sl-btn sl-btn-sm" onClick={() => setCreating(true)}>New schedule</button>}
      >
        <div style={{ padding: '6px 20px 10px' }}>
          <ErrorNote style={{ margin: '8px 0' }}>{error}</ErrorNote>
          {note && <p role="status" className="sl-in sl-d" style={{ margin: '8px 0', padding: '10px 14px', fontSize: 13, color: 'var(--g-text-soft)' }}>{note}</p>}
          {schedules === null && <div className="flex flex-col gap-2.5" style={{ padding: '8px 0' }} aria-label="Loading">{[0, 1].map((i) => <Skeleton key={i} variant="card" style={{ height: 52 }} />)}</div>}
          {schedules && schedules.length === 0 && !creating && (
            <Empty title={error ? 'Nothing to show' : 'No schedules yet'}>{error ? 'The reason is shown above.' : 'Choose New schedule to set up a weekly, fortnightly or monthly meeting and generate its dates.'}</Empty>
          )}
          {schedules && schedules.map((s, i) => {
            const next = generateOccurrences(s, 1)[0];
            return (
              <div key={s.id} className="sl-sb flex-wrap" style={{ padding: '12px 0', minHeight: 44, borderTop: i ? '1px solid var(--sl-line)' : 0 }}>
                <div className="min-w-0" style={{ flex: '1 1 240px', lineHeight: 1.35 }}>
                  <b className="block" style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{s.title}</b>
                  <span className="sl-d block" style={{ fontSize: 13 }}>
                    {typeLabel(s.meeting_type)} · {describeSchedule(s)}{next ? ` · next ${fmtShort(next)}` : ''}
                  </span>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <button type="button" className="sl-btn sl-btn-sm" onClick={() => generate(s, 12)} disabled={busyId === s.id} aria-label={`Generate dates for ${s.title}`} title="Adds the next 12 dates as meetings, skipping any that already exist">
                    {busyId === s.id ? 'Working…' : 'Generate dates'}
                  </button>
                  <button type="button" className="sl-btn sl-btn-sm" onClick={() => removeSchedule(s.id)} disabled={busyId === s.id} aria-label={`Delete the schedule ${s.title}`} style={{ color: 'var(--sl-short-fg)' }}>Delete</button>
                </div>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}

function ScheduleForm({ practiceId, userId, onCancel, onCreated }) {
  const supabase = createClient();
  const [title, setTitle] = useState('');
  const [type, setType] = useState('partners');
  const [cadence, setCadence] = useState('weekly');
  const [dow, setDow] = useState(2); // Tuesday default
  const [dom, setDom] = useState(1);
  const [week, setWeek] = useState(2); // for monthly_nth: 2nd by default
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const id = useId();

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) { setErr('Give the schedule a title.'); return; }
    setBusy(true); setErr('');
    try {
      const row = {
        practice_id: practiceId,
        title: title.trim(),
        meeting_type: type,
        cadence,
        start_time: time || null,
        anchor_date: new Date().toISOString().slice(0, 10),
        created_by: userId || null,
      };
      if (cadence === 'monthly') row.day_of_month = dom;
      else if (cadence === 'monthly_nth') { row.day_of_week = dow; row.week_of_month = week; }
      else row.day_of_week = dow;
      const { error } = await supabase.from('meeting_schedules').insert(row);
      if (error) throw error;
      onCreated();
    } catch (e2) { setErr(`The schedule could not be created: ${e2?.message || 'the request failed'}`); setBusy(false); }
  };

  const half = { flex: '1 1 160px' };
  return (
    <Panel title="New schedule">
      <form onSubmit={submit} noValidate style={{ padding: '14px 20px 18px' }}>
        <ErrorNote style={{ marginBottom: 12 }}>{err}</ErrorNote>
        <div className="flex flex-col gap-3">
          <div>
            <Label htmlFor={`${id}-title`}>Title</Label>
            <input id={`${id}-title`} style={field} value={title} onChange={(e) => { setTitle(e.target.value); setErr(''); }} aria-invalid={!!err && !title.trim()} placeholder="For example: Weekly partners meeting" autoFocus />
          </div>
          <div className="flex gap-3 flex-wrap">
            <div style={half}>
              <Label htmlFor={`${id}-type`}>Type</Label>
              <select id={`${id}-type`} style={{ ...field, cursor: 'pointer' }} value={type} onChange={(e) => setType(e.target.value)}>
                {MEETING_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div style={half}>
              <Label htmlFor={`${id}-cadence`}>How often</Label>
              <select id={`${id}-cadence`} style={{ ...field, cursor: 'pointer' }} value={cadence} onChange={(e) => setCadence(e.target.value)}>
                <option value="weekly">Every week</option>
                <option value="fortnightly">Every two weeks</option>
                <option value="monthly">Every month, on a date</option>
                <option value="monthly_nth">Every month, on a weekday (such as the 2nd Wednesday)</option>
              </select>
            </div>
          </div>
          <div className="flex gap-3 flex-wrap">
            {cadence === 'monthly' ? (
              <div style={half}>
                <Label htmlFor={`${id}-dom`}>Day of the month</Label>
                <select id={`${id}-dom`} style={{ ...field, cursor: 'pointer' }} value={dom} onChange={(e) => setDom(Number(e.target.value))}>
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            ) : cadence === 'monthly_nth' ? (
              <>
                <div style={{ flex: '1 1 130px' }}>
                  <Label htmlFor={`${id}-week`}>Which week</Label>
                  <select id={`${id}-week`} style={{ ...field, cursor: 'pointer' }} value={week} onChange={(e) => setWeek(Number(e.target.value))}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{NTH_LABELS[n].charAt(0).toUpperCase() + NTH_LABELS[n].slice(1)}</option>)}
                  </select>
                </div>
                <div style={{ flex: '1 1 130px' }}>
                  <Label htmlFor={`${id}-dow`}>Day of the week</Label>
                  <select id={`${id}-dow`} style={{ ...field, cursor: 'pointer' }} value={dow} onChange={(e) => setDow(Number(e.target.value))}>
                    {DOW_LABELS.map((d, i) => <option key={i} value={i}>{d}</option>)}
                  </select>
                </div>
              </>
            ) : (
              <div style={half}>
                <Label htmlFor={`${id}-dow`}>Day of the week</Label>
                <select id={`${id}-dow`} style={{ ...field, cursor: 'pointer' }} value={dow} onChange={(e) => setDow(Number(e.target.value))}>
                  {DOW_LABELS.map((d, i) => <option key={i} value={i}>{d}</option>)}
                </select>
              </div>
            )}
            <div style={half}>
              <Label htmlFor={`${id}-time`}>Start time (optional)</Label>
              <input id={`${id}-time`} style={field} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="flex gap-2.5 mt-4 justify-end flex-wrap">
          <button type="button" className="sl-btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create schedule'}</button>
        </div>
      </form>
    </Panel>
  );
}
