'use client';
// ═══════════════════════════════════════════════════════════════════════════
// Staff Changes — the shape of the team across the year
// ═══════════════════════════════════════════════════════════════════════════
// People down the left (live from the register), months along the bottom
// (April-anchored, pageable), events in the squares, the capacity line on
// top. Only events + planned people persist; see lib/staff-plan.js.
import { useMemo, useState, useEffect } from 'react';
import { createClient } from '@/utils/supabase/client';
import { canEditPracticeData } from '@/lib/permissions';
import StaffFilter, { staffRoleOptions, usePersistedRoles } from '@/components/ui/StaffFilter';
import { applyTransition } from '@/lib/status-transitions';
import { logEvent, toLocalIso } from '@/lib/data';
import { classifyStaffRole } from '@/lib/site-staffing';
import {
  monthKey, monthLabel, addMonths, aprilStart, monthRange,
  derivePeople, totalsByMonth, per1000ByMonth, planSummary,
  suggestedEventsFromWindDowns, eventTransitionKey, monthEndDate, capacityTimeline, listSizeLookup,
  changeDeltas, signedSessions, sessionsOn, stampFromSessions,
} from '@/lib/staff-plan';
import CapacityChart, { EVENT_TONE, GRID_COLS } from '@/components/workforce/CapacityChart';

const ROLE_FILTER_KEY = 'gpdash-staff-changes-roles';

// Planned people have no initials, so the initials slot carries their role
// instead — which is the only thing that tells a locum apart from a hire.
// Temporary cover reads amber, a permanent appointment reads green: the
// difference matters to a plan in a way the name alone cannot show.
const isTemporaryRole = (role) => /locum|temp|bank|agency/i.test(String(role || ''));
export function roleCode(role) {
  const r = String(role || '').toLowerCase();
  if (/locum/.test(r)) return 'LOC';
  if (/partner/.test(r)) return 'PTR';
  if (/salaried/.test(r)) return 'SAL';
  if (/registrar|trainee|st[1-4]/.test(r)) return 'REG';
  if (/nurse|anp|acp/.test(r)) return 'NUR';
  if (/hca|healthcare assistant|phleb/.test(r)) return 'HCA';
  if (/pharmac/.test(r)) return 'PHA';
  if (/physio/.test(r)) return 'PHY';
  return String(role || 'NEW').replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'NEW';
}

const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  return isNaN(d) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
// One line describing an event, used for the audit trail, the running
// list and the cell tooltip - so all three always say the same thing.
export function eventTitle(e) {
  if (!e) return '';
  // Events recorded before exact dates existed only know their month, so
  // fall back to the month rather than printing "from  to ".
  const monthWord = (mk) => (mk ? `${monthLabel(mk)} ${mk.slice(0, 4)}` : 'an unknown date');
  const from = e.startDate ? fmtDate(e.startDate) : monthWord(e.month);
  const to = e.endDate ? fmtDate(e.endDate) : monthWord(e.toMonth || e.month);
  switch (e.type) {
    case 'join': return e.sessions != null ? `Joins on ${e.sessions} sessions a week from ${from}` : `Joins on their rota sessions from ${from}`;
    case 'leave': return `Leaves ${e.startDate ? 'on ' : 'in '}${e.startDate ? fmtDate(e.endDate || e.startDate) : monthWord(e.month)}`;
    case 'temp_leave': return `${(e.reason || 'away').charAt(0).toUpperCase()}${(e.reason || 'away').slice(1)} from ${from} to ${to}`;
    case 'change': return `Sessions change ${e.fromSessions != null ? `from ${e.fromSessions} ` : ''}to ${e.sessions} a week from ${from}`;
    default: return e.type;
  }
}
const EV_STYLE = EVENT_TONE;

export default function StaffChanges({ data, saveData }) {
  const canEdit = canEditPracticeData(data);
  const todayMk = monthKey(new Date());
  // The rota figure on each row is TODAY's; the walks need to know where
  // today falls to tell a change that has happened from one still to come.
  const today = toLocalIso(new Date());
  const [viewStart, setViewStart] = useState(() => aprilStart());
  const [per1000, setPer1000] = useState(false);
  const [chartView, setChartView] = useState('level');
  const [editor, setEditor] = useState(null);          // { personRef, month }
  const [addOpen, setAddOpen] = useState(false);
  const [plannedEdit, setPlannedEdit] = useState(null);   // { id, name, role }
  const [showUpcoming, setShowUpcoming] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [justAdded, setJustAdded] = useState(null);
  const [newPerson, setNewPerson] = useState({ name: '', role: 'Salaried GP' });
  const [listSizeByMonth, setListSizeByMonth] = useState(null);

  const plan = data?.staffPlan || { plannedPeople: [], events: [] };
  const months = useMemo(() => monthRange(viewStart, 13), [viewStart]);

  // NHS-published monthly list sizes for the per-1,000 view (sparse; the
  // engine carries the nearest earlier value forward).
  useEffect(() => {
    const ods = data?._v4?.practiceOds;
    if (!ods) return;
    let dead = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data: rows } = await supabase.from('nhs_oc_baseline')
          .select('month, list_size').eq('ods_code', ods).not('list_size', 'is', null);
        if (!dead && rows) setListSizeByMonth(Object.fromEntries(rows.map(r => [monthKey(r.month), r.list_size])));
      } catch { /* per-1000 falls back to the registered size */ }
    })();
    return () => { dead = true; };
  }, [data?._v4?.practiceOds]);

  const realPeople = useMemo(() => derivePeople(data), [data]);
  const allPeople = useMemo(() => {
    const planned = (plan.plannedPeople || []).map(p => ({ ...p, kind: 'planned', sessions: 0, group: p.group || 'gp', role: p.role || 'Planned' }));
    return [...realPeople, ...planned];
  }, [realPeople, plan.plannedPeople]);

  // Role options, each showing how many sessions a week it carries — the
  // number is what makes a role worth ticking or leaving out.
  // The shared filter builds these; the sessions-per-role hint is what
  // makes a role worth ticking or leaving out here.
  const roleOptions = useMemo(
    () => staffRoleOptions(allPeople, { sessionsOf: (p) => p.sessions }),
    [allPeople]
  );

  // Roles are the real job titles from the register, not the four coarse
  // groups - "GPs and ANPs" is one tick each, which grouping could not do.
  // Remembered per screen by the shared hook; empty means everyone, which
  // is also where a stored role that has since left the register lands.
  const roleIds = useMemo(() => roleOptions.map(o => o.id), [roleOptions]);
  const [roles, setRolesPersisted] = usePersistedRoles(ROLE_FILTER_KEY, { available: roleIds });

  const people = useMemo(
    () => (roles.length === 0 ? allPeople : allPeople.filter(p => roles.includes(p.role || 'Unspecified'))),
    [allPeople, roles]
  );

  const { perPerson, totals } = useMemo(() => totalsByMonth(people, plan.events, months, { today }), [people, plan.events, months, today]);
  const perK = useMemo(() => per1000ByMonth(totals, months, listSizeByMonth, data?._v4?.practiceListSize), [totals, months, listSizeByMonth, data?._v4?.practiceListSize]);
  const summary = useMemo(() => planSummary(totals, months, todayMk), [totals, months, todayMk]);
  // The chart walks the same events by DATE rather than by month, so a leave
  // starting on the 28th only drops the line on the 28th.
  const timeline = useMemo(() => capacityTimeline(people, plan.events, months, { today }), [people, plan.events, months, today]);
  // Signed change per event, so a square can say "+2" rather than "6".
  const deltas = useMemo(() => changeDeltas(people, plan.events, { today }), [people, plan.events, today]);
  // The published sizes are sparse; the nearest earlier one carries forward,
  // and the registered size is the final fallback.
  const listSizeAt = useMemo(
    () => listSizeLookup(listSizeByMonth, data?._v4?.practiceListSize),
    [listSizeByMonth, data?._v4?.practiceListSize]
  );
  const suggestions = useMemo(() => suggestedEventsFromWindDowns(realPeople, plan.events), [realPeople, plan.events]);

  const whoAmI = data?._v4?.linkedClinicianName || data?._v4?.userEmail || 'someone';
  // Fall back to the raw register: wind-downs are precisely about people
  // who are inactive or sessionless, whom derivePeople excludes.
  const nameOfRef = (ref) => allPeople.find(p => p.id === ref)?.name
    || (Array.isArray(data?.clinicians) ? data.clinicians : Object.values(data?.clinicians || {})).find(c => c.id === ref)?.name
    || ref;
  // Every write of the plan backfills the "from" on future changes that
  // lack one (recorded before it existed), so the step they describe
  // survives the rota catching up with them.
  const withFrom = (events) => stampFromSessions(allPeople, events, today);
  const savePlan = (next, auditLine = null) => {
    let payload = { ...data, staffPlan: { ...next, events: withFrom(next.events || []), savedAt: new Date().toISOString() } };
    if (auditLine) payload = logEvent(payload, 'staff', auditLine);
    saveData(payload);
  };

  const addEvent = (ev, opts = {}) => {
    // Dates are the real record; the month is only where the square sits.
    const startDate = ev.startDate || `${ev.month}-01`;
    const endDate = ev.endDate || (ev.type === 'temp_leave' ? monthEndDate(ev.toMonth || ev.month) : monthEndDate(ev.month));
    const event = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...ev, startDate,
      ...(ev.type === 'temp_leave' || ev.type === 'leave' ? { endDate } : {}),
      by: whoAmI, at: new Date().toISOString(),
    };
    let payload = { ...data, staffPlan: { ...plan, events: withFrom([...(plan.events || []), event]), savedAt: new Date().toISOString() } };

    // Real person going away or leaving? Route through the same transition
    // the buddy board uses, so wind-down + absence + audit stay in step.
    const tKey = eventTransitionKey(event);
    const isReal = realPeople.some(p => p.id === event.personRef);
    if (tKey && isReal && !opts.skipSync) {
      try {
        const before = (payload.plannedAbsences || []).length;
        // temp leave carries its own end date. A LEAVE does not: its
        // endDate is the last working day, and passing that as untilDate
        // made applyTransition fall back to one week of cover - Harry,
        // Nicola and Hayden all got 7-day wind-downs instead of the
        // 8-week results run. Leave it to the transition's own default.
        payload = applyTransition(payload, event.personRef, tKey, {
          ...(event.type === 'temp_leave' ? { untilDate: endDate } : {}),
          startDate, by: whoAmI,
        });
        // Remember which absence this event created so removing the event
        // can take it back out of the buddy board again.
        const created = (payload.plannedAbsences || [])[before];
        if (created) {
          // The id here is client-side; the database assigns its own on
          // insert, so an id alone never survives a reload. The span does:
          // one person cannot have two wind-downs starting the same day.
          event.absenceId = created.id;
          event.absenceStart = created.startDate;
          payload.staffPlan = { ...payload.staffPlan, events: payload.staffPlan.events.map(e => e.id === event.id ? event : e) };
        }
      } catch { /* the plan event still records even if the sync cannot */ }
    }
    payload = logEvent(payload, 'staff', `${eventTitle(event)} for ${nameOfRef(event.personRef)} added in staff changes by ${whoAmI}`);
    saveData(payload);
    setEditor(null);
  };

  // Removing has to undo everything the event switched on, or the buddy
  // board keeps covering someone whose leave was deleted here.
  const removeEvent = (id) => {
    const ev = (plan.events || []).find(e => e.id === id);
    if (!ev) return;
    let payload = { ...data, staffPlan: { ...plan, events: withFrom((plan.events || []).filter(e => e.id !== id)), savedAt: new Date().toISOString() } };
    // The absence must not merely share the start day - it must look like
    // the cover this event created, or a holiday booked from the same date
    // would be deleted alongside it.
    const looksLikeCover = (a) => a.source === 'winddown'
      || String(a.id || '').startsWith('winddown-')
      || /long term absence|wind.?down/i.test(a.reason || '');
    const linked = (a) => a.id === ev.absenceId
      || (ev.absenceStart && a.clinicianId === ev.personRef && a.startDate === ev.absenceStart && looksLikeCover(a));
    if (ev.absenceId || ev.absenceStart) {
      payload.plannedAbsences = (payload.plannedAbsences || []).filter(a => !linked(a));
    }
    // Clear the wind-down marker only if it is the one this event set -
    // never stamp on a marker somebody set by hand on the buddy board.
    if ((ev.absenceId || ev.absenceStart) && (ev.type === 'leave' || ev.type === 'temp_leave')) {
      const clins = Array.isArray(payload.clinicians) ? payload.clinicians : Object.values(payload.clinicians || {});
      payload.clinicians = clins.map(c => {
        if (c.id !== ev.personRef || !c.windDown) return c;
        // Start date only: the transition may have chosen its own end date
        // (a leave gets the 8-week default), and one person cannot have two
        // wind-downs starting the same day.
        const sameSpan = c.windDown.startDate === (ev.absenceStart || ev.startDate);
        if (!sameSpan) return c;
        // Explicit null - a dropped key reads to the save route as "this
        // save knows nothing about the marker", which leaves it standing.
        return { ...c, windDown: null };
      });
    }
    payload = logEvent(payload, 'staff', `${eventTitle(ev)} for ${nameOfRef(ev.personRef)} removed in staff changes by ${whoAmI}${ev.absenceId ? ' - buddy cover updated' : ''}`);
    saveData(payload);
  };

  const addPlannedPerson = () => {
    const name = newPerson.name.trim();
    if (!name) return;
    const id = `plan-${Date.now()}`;
    const role = newPerson.role.trim() || 'Planned';
    // If a role filter is on and the new person would not match it, they
    // would be added and instantly hidden - which reads exactly like
    // nothing happening. Widen the filter to include them.
    if (roles.length > 0 && !roles.includes(role)) setRolesPersisted([...roles, role]);
    savePlan(
      { ...plan, plannedPeople: [...(plan.plannedPeople || []), { id, name, role, group: classifyStaffRole(role) }] },
      `${name} (${role}) added as a planned person in staff changes by ${whoAmI}`
    );
    setAddOpen(false); setNewPerson({ name: '', role: 'Salaried GP' });
    // Planned people join the bottom of a long grid, well below the fold,
    // so adding one looked like nothing happening at all. Take the eye
    // there and hold it for a moment.
    setJustAdded(id);
    setTimeout(() => {
      document.getElementById(`sc-row-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    setTimeout(() => setJustAdded(null), 2600);
  };
  const savePlannedPerson = ({ id, name, role }) => {
    const clean = name.trim();
    if (!clean) return;
    const r = role.trim() || 'Planned';
    const was = (plan.plannedPeople || []).find(p => p.id === id);
    savePlan(
      { ...plan, plannedPeople: (plan.plannedPeople || []).map(p => p.id === id ? { ...p, name: clean, role: r, group: classifyStaffRole(r) } : p) },
      `${was?.name || clean} edited in staff changes by ${whoAmI}${was && was.name !== clean ? ` - now ${clean}` : ''}${was && was.role !== r ? ` - role now ${r}` : ''}`
    );
    setPlannedEdit(null);
  };
  // When a planned person actually starts they appear in the register with
  // their own working pattern. Left alone that is TWO rows for one person
  // and their sessions counted twice, so linking moves the planned events
  // onto the real clinician and retires the placeholder.
  const linkPlannedPerson = (plannedId, clinicianId) => {
    const was = (plan.plannedPeople || []).find(p => p.id === plannedId);
    const real = realPeople.find(p => p.id === clinicianId);
    if (!was || !real) return;
    const today = toLocalIso(new Date());
    let joinPulledBack = false;
    savePlan({
      ...plan,
      plannedPeople: (plan.plannedPeople || []).filter(p => p.id !== plannedId),
      events: (plan.events || []).map(e => {
        if (e.personRef !== plannedId) return e;
        // Drop the plan's GUESSED session count from the join: the real
        // clinician's rota is the truth from here on, and a join without a
        // number reads as "starts on this date at their rota sessions".
        // And someone being linked is on EMIS with bookable sessions NOW,
        // so a join date still in the future would zero their capacity
        // until a day that has already effectively happened.
        if (e.type === 'join') {
          const { sessions, ...rest } = e;
          const start = rest.startDate || `${rest.month}-01`;
          if (start > today) { joinPulledBack = true; return { ...rest, personRef: clinicianId, startDate: today, month: today.slice(0, 7) }; }
          return { ...rest, personRef: clinicianId };
        }
        return { ...e, personRef: clinicianId };
      }),
    }, `Planned ${was.name} linked to ${real.name} in staff changes by ${whoAmI} - their planned changes now belong to the real clinician${joinPulledBack ? ' - join date pulled back to today since they are already working' : ''}`);
    setPlannedEdit(null);
  };
  const removePlannedPerson = (id) => savePlan({
    ...plan,
    plannedPeople: (plan.plannedPeople || []).filter(p => p.id !== id),
    events: (plan.events || []).filter(e => e.personRef !== id),
  }, `${nameOfRef(id)} removed from staff changes by ${whoAmI}`);

  // Newest first, each labelled by where it sits relative to today.
  const runningChanges = useMemo(() => {
    const today = toLocalIso(new Date());
    const absList = Array.isArray(data?.plannedAbsences) ? data.plannedAbsences : [];
    return (plan.events || [])
      .map(ev => {
        const from = ev.startDate || `${ev.month}-01`;
        let to = ev.endDate || (ev.type === 'temp_leave' ? monthEndDate(ev.toMonth || ev.month) : from);
        // A leave's endDate is the last working day, but its results cover
        // runs about eight weeks longer. While the board is still covering
        // them the change is ACTIVE - otherwise a leaver mid wind-down
        // dropped into the Past fold and vanished from first sight.
        if (ev.type === 'leave' && ev.absenceStart) {
          const cover = absList.find(a => a.clinicianId === ev.personRef && a.startDate === ev.absenceStart);
          if (cover && cover.endDate > to) to = cover.endDate;
        }
        const state = today < from ? 'upcoming' : (today <= to ? 'active' : 'past');
        return { ev, state, from };
      })
      .sort((a, b) => (b.ev.at || b.from).localeCompare(a.ev.at || a.from));
  }, [plan.events, data?.plannedAbsences]);

  // Long-term absences that exist on the buddy board but have no event
  // here: the ones recorded on the board itself, or before Staff changes
  // existed. Without them this list claims to be every change and is not —
  // which is how eight active long-term absences went unnoticed. They get
  // the same row, marked as coming from the board.
  const boardAbsences = useMemo(() => {
    const today = toLocalIso(new Date());
    const claimed = new Set((plan.events || [])
      .filter(e => e.absenceStart || e.absenceId)
      .map(e => `${e.personRef}|${e.absenceStart || e.startDate || `${e.month}-01`}`));
    const seen = new Set();
    return (Array.isArray(data?.plannedAbsences) ? data.plannedAbsences : [])
      .filter(a => /long term absence|wind[ -]?down/i.test(a.reason || ''))
      .filter(a => a.endDate >= today)
      .filter(a => !claimed.has(`${a.clinicianId}|${a.startDate}`))
      .filter(a => {                       // duplicate rows collapse to one
        const k = `${a.clinicianId}|${a.startDate}|${a.endDate}`;
        if (seen.has(k)) return false;
        seen.add(k); return true;
      })
      .map(a => ({ a, state: today < a.startDate ? 'upcoming' : 'active' }))
      .sort((x, y) => x.a.startDate.localeCompare(y.a.startDate));
  }, [data?.plannedAbsences, plan.events]);

  // Removing one here takes the cover off the board and clears any marker
  // that goes with it, the same as removing an event does.
  const removeBoardAbsence = (a) => {
    const clins = Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians || {});
    let payload = {
      ...data,
      plannedAbsences: (data.plannedAbsences || []).filter(x => !(x.clinicianId === a.clinicianId && x.startDate === a.startDate && x.endDate === a.endDate)),
      clinicians: clins.map(c => (c.id === a.clinicianId && c.windDown && c.windDown.startDate === a.startDate)
        ? { ...c, windDown: null } : c),
    };
    payload = logEvent(payload, 'staff', `${a.reason || 'Long absence'} from ${fmtDate(a.startDate)} to ${fmtDate(a.endDate)} for ${nameOfRef(a.clinicianId)} removed from the buddy board in staff changes by ${whoAmI}`);
    saveData(payload);
  };

  const cellEvents = (personRef, mk) => (plan.events || []).filter(e => e.personRef === personRef && (e.month === mk || (e.type === 'temp_leave' && mk > e.month && mk <= (e.toMonth || e.month))));

  // The square shows the MOVE. A join still names the level it starts at
  // (starting on 6 is a fact about the person, not a change to them), but a
  // sessions change reads "+2" — the absolute was being read as a workload.
  const chipText = (e) => {
    if (e.type === 'join') return `▶ ${e.sessions ?? ''}`;
    if (e.type === 'leave') return '■ leaves';
    if (e.type === 'temp_leave') return `⏸ ${e.reason || 'away'}`;
    const d = deltas[e.id];
    return Number.isFinite(d) ? signedSessions(d) : `${e.sessions}`;
  };

  const S = { chip: (t) => ({
    fontFamily: 'var(--font-mono)', fontSize: 10, fontWeight: 700, padding: '1px 4px', borderRadius: 5,
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%',
    background: EV_STYLE[t].bg, border: `1px solid ${EV_STYLE[t].bd}`, color: EV_STYLE[t].fg,
  }) };

  return (
    <div>
      <h1 className="sr-only">Staff changes</h1>
      <div className="flex items-center gap-3 flex-wrap mb-3">
        <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: 20, fontWeight: 600, color: 'var(--g-text-hi)', margin: 0 }}>Staff changes</h2>
        <StaffFilter label="Roles" options={roleOptions} selected={roles} onChange={setRolesPersisted}
          allLabel="Everyone" width={230} hintLabel="people · sess/wk" />
        {roles.length > 0 && (
          <span className="text-xs" style={{ color: 'var(--meta)' }}>
            {people.length} of {allPeople.length} people
          </span>
        )}
        <button onClick={() => setPer1000(v => !v)} aria-pressed={per1000}
          className="px-2.5 py-1 rounded-md text-xs font-semibold ml-auto"
          style={{ background: per1000 ? 'var(--accent-soft)' : 'var(--g-tile)', color: per1000 ? 'var(--accent-text)' : 'var(--meta)', border: `1px solid ${per1000 ? 'var(--accent)' : 'var(--g-border-2)'}` }}
          title="Divide the line by the practice list size — NHS-published monthly sizes where known, the registered size otherwise">
          per 1,000 patients
        </button>
      </div>

      {/* wind-down suggestions */}
      {canEdit && suggestions.length > 0 && (
        <div className="mb-3 rounded-lg px-3 py-2 flex items-center gap-3 flex-wrap" style={{ border: '1px solid rgba(245,158,11,0.35)', background: 'rgba(245,158,11,0.06)' }}>
          <span className="text-xs" style={{ color: 'var(--c-amber)' }}>Already recorded on the buddy board:</span>
          {suggestions.map((sg, i) => (
            <button key={i} onClick={() => addEvent(sg, { skipSync: true })}
              className="text-xs px-2 py-1 rounded-md" style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)' }}>
              {sg.personName}: {sg.type === 'leave' ? `leaves ${monthLabel(sg.month)}` : `away ${monthLabel(sg.month)}–${monthLabel(sg.toMonth)}`} · <span style={{ color: 'var(--link)' }}>add</span>
            </button>
          ))}
        </div>
      )}

      {/* headline numbers; the chart itself sits on the grid's columns below */}
      <div className="rounded-xl p-4 mb-3" style={{ background: 'var(--g-panel-2)', border: '1px solid var(--g-border)' }}>
        <div className="flex gap-2.5 flex-wrap">
          {[
            ['Now', per1000 ? perK[todayMk] : summary.now, 'var(--g-text-hi)'],
            [`End of view`, per1000 ? perK[months[months.length - 1]] : summary.end, summary.endDelta < 0 ? 'var(--c-red)' : 'var(--ev-join)', summary.endDelta !== 0 ? `${summary.endDelta > 0 ? '+' : ''}${per1000 ? '' : summary.endDelta}` : ''],
            [`Low point · ${monthLabel(summary.lowMk)}`, per1000 ? perK[summary.lowMk] : summary.low, 'var(--ev-away)'],
            ['Planned changes', (plan.events || []).length, 'var(--g-text-hi)', '', false],
          ].map(([label, val, col, extra, showUnit = true], i) => (
            <div key={i} className="rounded-lg px-3 py-1.5" style={{ background: 'var(--g-tile-2)', border: '1px solid var(--g-border)' }}>
              <div className="text-[11px] uppercase" style={{ color: 'var(--meta)', letterSpacing: '0.06em' }}>{label}</div>
              <div className="font-mono-data text-lg font-bold" style={{ color: col }}>{val ?? '—'}{extra ? <span className="text-xs"> {extra}</span> : null}{showUnit && <span className="text-[11px] font-normal" style={{ color: 'var(--meta)' }}> {per1000 ? '/1k' : '/wk'}</span>}</div>
            </div>
          ))}
        </div>
      </div>

      {/* timeline grid */}
      <div className="rounded-xl overflow-hidden" style={{ background: 'var(--g-panel-2)', border: '1px solid var(--g-border)' }}>
        <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: '1px solid var(--g-tile)' }}>
          <button aria-label="Previous year" onClick={() => setViewStart(addMonths(viewStart, -12))} className="inline-flex items-center justify-center rounded-md" style={{ width: 28, height: 28, border: '1px solid var(--g-border-2)', color: 'var(--g-text-mid)' }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button>
          <span className="text-sm font-semibold" style={{ color: 'var(--g-text-hi)' }}>{monthLabel(viewStart)} {viewStart.slice(0, 4)} – {monthLabel(addMonths(viewStart, 12))} {addMonths(viewStart, 12).slice(0, 4)}</span>
          <button aria-label="Next year" onClick={() => setViewStart(addMonths(viewStart, 12))} className="inline-flex items-center justify-center rounded-md" style={{ width: 28, height: 28, border: '1px solid var(--g-border-2)', color: 'var(--g-text-mid)' }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg></button>
          {viewStart !== aprilStart() && (
            <button onClick={() => setViewStart(aprilStart())} className="text-xs font-medium" style={{ color: 'var(--link)' }}>This year</button>
          )}
          <span className="ml-auto text-[11px]" style={{ color: 'var(--meta)' }}>
            <span style={S.chip('join')}>joins</span> <span style={S.chip('leave')}>leaves</span> <span style={S.chip('temp_leave')}>away</span> <span style={S.chip('change')}>±sessions</span>
            {canEdit ? ' · click a square' : ' · view only'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <div style={{ minWidth: 1000 }}>
            {/* Inside the same scroll box and on the same column track as the
                grid, so a step in the line sits over the square that caused
                it and the two scroll together. */}
            <CapacityChart months={months} todayMk={todayMk} timeline={timeline}
              per1000={per1000} listSizeAt={listSizeAt} view={chartView} onViewChange={setChartView} />
            <div style={{ display: 'grid', gridTemplateColumns: GRID_COLS }}>
              <div className="px-3 py-1.5 label-caps" style={{ color: 'var(--meta)' }}>Staff · sess/wk</div>
              {months.map(mk => (
                <div key={mk} className="text-center py-1.5 label-caps" style={{ borderLeft: '1px solid var(--g-border)', color: mk === todayMk ? 'var(--ev-join)' : 'var(--meta)' }}>{monthLabel(mk)}</div>
              ))}
            </div>
            {people.map(p => {
              const gone = perPerson[p.id]?.[months[months.length - 1]] === 0 && (plan.events || []).some(e => e.personRef === p.id && e.type === 'leave');
              return (
                <div key={p.id} id={`sc-row-${p.id}`}
                  style={{ display: 'grid', gridTemplateColumns: GRID_COLS,
                    borderTop: p.kind === 'planned' ? '1px dashed var(--g-border-2)' : '1px solid var(--g-border)',
                    background: justAdded === p.id ? 'rgba(52,211,153,0.16)' : undefined,
                    transition: 'background 0.6s ease' }}>
                  <div className="px-3 py-1 flex items-baseline gap-2 min-w-0">
                    {p.kind === 'planned' ? (
                      <span className="text-[10px] font-bold px-1 rounded" title={p.role}
                        style={{
                          fontFamily: 'var(--font-mono)',
                          color: isTemporaryRole(p.role) ? 'var(--ev-away)' : 'var(--ev-join)',
                          border: `1px solid ${isTemporaryRole(p.role) ? 'rgba(245,158,11,0.45)' : 'rgba(52,211,153,0.4)'}`,
                        }}>{roleCode(p.role)}</span>
                    ) : (
                      <span className="text-[11px] font-bold" style={{ fontFamily: 'var(--font-mono)', color: 'var(--g-text-hi)' }}>{p.initials}</span>
                    )}
                    {p.kind === 'planned' && canEdit ? (
                      <button onClick={() => setPlannedEdit({ id: p.id, name: p.name, role: p.role || '' })}
                        title={`${p.name} — ${p.role || 'no role'}. Edit, or link them to a clinician once they start`}
                        className="text-xs truncate text-left" style={{ color: 'var(--g-text-hi)', fontStyle: 'italic', textDecoration: 'underline', textDecorationStyle: 'dotted', textUnderlineOffset: 3 }}>
                        {p.name}
                      </button>
                    ) : (
                      <span className="text-xs truncate" style={{ color: 'var(--g-text-hi)', fontStyle: p.kind === 'planned' ? 'italic' : 'normal' }}>{p.name}</span>
                    )}
                    <span className="ml-auto text-[11px]" title={p.kind === 'planned' ? undefined : `${p.sessions} sessions a week on the rota today`}
                      style={{ fontFamily: 'var(--font-mono)', color: 'var(--meta)' }}>{p.kind === 'planned' ? '—' : p.sessions}</span>
                  </div>
                  {months.map(mk => {
                    const evs = cellEvents(p.id, mk);
                    const inSpan = evs.some(e => e.type === 'temp_leave' && e.month !== mk);
                    const starts = evs.filter(e => e.month === mk);
                    return (
                      <button key={mk} disabled={!canEdit}
                        onClick={() => canEdit && setEditor({ personRef: p.id, month: mk, personName: p.name, isPlanned: p.kind === 'planned' })}
                        aria-label={`${p.name}, ${monthLabel(mk)} ${mk.slice(0, 4)}`}
                        className="min-h-[26px] flex items-center justify-center px-0.5 overflow-hidden"
                        title={starts.map(e => eventTitle(e)).join(' · ') || undefined}
                        style={{ borderLeft: '1px solid var(--g-border)', background: mk === todayMk ? 'rgba(52,211,153,0.05)' : 'transparent', cursor: canEdit ? 'pointer' : 'default', opacity: gone && perPerson[p.id]?.[mk] === 0 && !starts.length ? 0.4 : 1 }}>
                        {starts.map(e => (
                          <span key={e.id} style={S.chip(e.type)} title={`${eventTitle(e)}${e.note ? ` — ${e.note}` : ''}${canEdit ? ' — click cell to edit' : ''}`}>
                            {chipText(e)}
                          </span>
                        ))}
                        {inSpan && !starts.length && <span style={{ display: 'block', width: '100%', height: 4, background: 'rgba(245,158,11,0.35)', borderTop: '1px solid rgba(245,158,11,0.55)', borderBottom: '1px solid rgba(245,158,11,0.55)' }} />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {canEdit && (
              <div style={{ display: 'grid', gridTemplateColumns: GRID_COLS, borderTop: '1px solid var(--g-border)' }}>
                <div className="px-3 py-1.5">
                  <button onClick={() => setAddOpen(true)} className="text-xs" style={{ color: 'var(--link)' }}>＋ Add person…</button>
                </div>
                {months.map(mk => <div key={mk} style={{ borderLeft: '1px solid var(--g-border)' }} />)}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: GRID_COLS, borderTop: '2px solid var(--g-border-2)', background: 'rgba(99,102,241,0.05)' }}>
              <div className="px-3 py-1.5 text-xs font-bold" style={{ color: 'var(--g-text-hi)' }}>TOTAL {per1000 ? '/1k patients' : '/ week'}</div>
              {months.map(mk => (
                <div key={mk} className="text-center py-1.5 text-[11px] font-bold" style={{ borderLeft: '1px solid var(--g-border)', fontFamily: 'var(--font-mono)', color: 'var(--g-text-hi)' }}>
                  {per1000 ? (perK[mk] ?? '—') : totals[mk]}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Running changes ────────────────────────────────────────────
          Every change on one list, newest first, so there is one place to
          answer "what has been recorded, by whom, and is it still to
          come". Removing here undoes the buddy-board side too. */}
      <div className="rounded-xl mt-3" style={{ background: 'var(--g-panel-2)', border: '1px solid var(--g-border)' }}>
        <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: '1px solid var(--g-tile)' }}>
          <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: 14, fontWeight: 600, color: 'var(--g-text-hi)', margin: 0 }}>Running changes</h3>
          <span className="text-[11px]" style={{ color: 'var(--meta)' }}>
            {runningChanges.length} recorded{boardAbsences.length > 0 ? ` · ${boardAbsences.length} from the buddy board` : ''}
          </span>
          <span className="ml-auto text-[11px]" style={{ color: 'var(--meta)' }}>Leave and temporary leave also drive buddy cover</span>
        </div>
        {(() => {
          // One list, three shelves. What needs attention today is on the
          // counter; what has happened and what is yet to come are a click
          // away, so twenty past joins do not bury the one live absence.
          const renderRow = (row) => row.kind === 'board' ? (
            <div key={row.key} className="flex items-center gap-3 px-4 py-2" style={{ borderTop: '1px solid var(--g-border)' }}>
              <span style={S.chip('temp_leave')}>away</span>
              <span className="text-sm font-semibold" style={{ color: 'var(--g-text-hi)', minWidth: 150 }}>{nameOfRef(row.a.clinicianId)}</span>
              <span className="text-sm flex-1 min-w-0" style={{ color: 'var(--g-text-hi)' }}>
                {row.a.reason || 'Long absence'} from {fmtDate(row.a.startDate)} to {fmtDate(row.a.endDate)}
              </span>
              <span className="text-[11px]" title="Recorded on the buddy board rather than here" style={{ color: 'var(--link)' }}>buddy</span>
              <span className="text-[11px] hidden lg:inline" style={{ color: 'var(--meta)', minWidth: 120 }}>from the board</span>
              {canEdit && (
                <button onClick={() => removeBoardAbsence(row.a)} className="text-xs shrink-0" style={{ color: 'var(--c-red)' }}>remove</button>
              )}
            </div>
          ) : (
            <div key={row.key} className="flex items-center gap-3 px-4 py-2" style={{ borderTop: '1px solid var(--g-border)' }}>
              <span style={S.chip(row.ev.type)}>{row.ev.type === 'temp_leave' ? 'away' : row.ev.type === 'change' ? '±sess' : row.ev.type}</span>
              <span className="text-sm font-semibold" style={{ color: 'var(--g-text-hi)', minWidth: 150 }}>{nameOfRef(row.ev.personRef)}</span>
              <span className="text-sm flex-1 min-w-0" style={{ color: 'var(--g-text-hi)' }}>{eventTitle(row.ev)}</span>
              {(row.ev.absenceId || row.ev.absenceStart) && <span className="text-[11px]" title="Pushed to the buddy board" style={{ color: 'var(--link)' }}>buddy</span>}
              <span className="text-[11px] hidden lg:inline" style={{ color: 'var(--meta)', minWidth: 120 }}>
                {row.ev.by ? `by ${row.ev.by}` : ''}
              </span>
              {canEdit && (
                <button onClick={() => removeEvent(row.ev.id)} className="text-xs shrink-0" style={{ color: 'var(--c-red)' }}>remove</button>
              )}
            </div>
          );

          const rows = [
            ...boardAbsences.map(({ a, state }) => ({ key: `b|${a.clinicianId}|${a.startDate}`, kind: 'board', state, from: a.startDate, a })),
            ...runningChanges.map(({ ev, state, from }) => ({ key: `e|${ev.id}`, kind: 'event', state, from, ev })),
          ];
          if (rows.length === 0) {
            return (
              <div className="px-4 py-5 text-sm text-center" style={{ color: 'var(--meta)' }}>
                Nothing recorded yet. Click a square in the grid above to add a join, a leave, temporary leave or a session change.
              </div>
            );
          }
          const active = rows.filter(r => r.state === 'active').sort((x, y) => x.from.localeCompare(y.from));
          const upcoming = rows.filter(r => r.state === 'upcoming').sort((x, y) => x.from.localeCompare(y.from));
          const past = rows.filter(r => r.state === 'past').sort((x, y) => y.from.localeCompare(x.from));
          const shelfHead = (label, colour) => (
            <div className="px-4 pt-2.5 pb-1 label-caps" style={{ color: colour }}>{label}</div>
          );
          const foldButton = (label, n, open, toggle) => (
            <button onClick={toggle} aria-expanded={open}
              className="w-full text-left px-4 py-2 text-xs flex items-center gap-2"
              style={{ color: 'var(--meta)', borderTop: '1px solid var(--g-border)' }}>
              <span style={{ display: 'inline-block', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>▶</span>
              {label} <span className="font-mono-data" style={{ color: 'var(--meta)' }}>{n}</span>
            </button>
          );
          return (
            <div>
              {shelfHead('Active now', 'var(--ev-away)')}
              {active.length > 0
                ? active.map(renderRow)
                : <div className="px-4 pb-2 text-sm" style={{ color: 'var(--meta)' }}>Nothing running today.</div>}
              {upcoming.length > 0 && foldButton('Upcoming', upcoming.length, showUpcoming, () => setShowUpcoming(v => !v))}
              {showUpcoming && upcoming.map(renderRow)}
              {past.length > 0 && foldButton('Past', past.length, showPast, () => setShowPast(v => !v))}
              {showPast && past.map(renderRow)}
            </div>
          );
        })()}
      </div>

      {/* cell editor */}
      {editor && (
        <CellEditor editor={editor} onClose={() => setEditor(null)} onAdd={addEvent} onRemove={removeEvent}
          existing={cellEvents(editor.personRef, editor.month).filter(e => e.month === editor.month)} months={months} today={today}
          sessionsBefore={(date) => {
            // What a change on this date would change FROM. Only a real
            // person has a level to change from; a planned one starts at 0.
            const p = allPeople.find(x => x.id === editor.personRef);
            return p && p.kind === 'real' ? sessionsOn(p, plan.events, date, { today }) : null;
          }} />
      )}
      {/* edit a planned person, or retire them into the real clinician */}
      {plannedEdit && (
        <PlannedPersonEditor edit={plannedEdit} onChange={setPlannedEdit} roleOptions={roleOptions}
          candidates={realPeople} onSave={savePlannedPerson} onLink={linkPlannedPerson}
          onRemove={() => { removePlannedPerson(plannedEdit.id); setPlannedEdit(null); }}
          onClose={() => setPlannedEdit(null)} />
      )}
      {/* add person */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={() => setAddOpen(false)}>
          <form className="rounded-xl p-4 w-80" style={{ background: 'var(--g-surface-2)', border: '1px solid var(--g-border-2)' }}
            onClick={e => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); addPlannedPerson(); }}>
            {/* A form, not loose inputs: pressing Enter after typing a name
                did nothing at all, which read as the button being broken. */}
            <div className="text-sm font-semibold mb-2" style={{ color: 'var(--g-text-hi)' }}>Add a planned person</div>
            <input autoFocus value={newPerson.name} onChange={e => setNewPerson(p => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Dr Locum, New salaried GP?" className="w-full rounded-md px-2.5 py-1.5 text-sm mb-2"
              style={{ background: 'var(--g-field)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)' }} />
            <input value={newPerson.role} list="staff-changes-roles" onChange={e => setNewPerson(p => ({ ...p, role: e.target.value }))}
              placeholder="Role" className="w-full rounded-md px-2.5 py-1.5 text-sm mb-3"
              style={{ background: 'var(--g-field)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)' }} />
            <datalist id="staff-changes-roles">
              {roleOptions.map(o => <option key={o.id} value={o.id} />)}
            </datalist>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setAddOpen(false)} className="px-3 py-1.5 rounded-lg text-sm" style={{ color: 'var(--meta)' }}>Cancel</button>
              <button type="submit" disabled={!newPerson.name.trim()}
                className="px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-40"
                style={{ background: 'var(--accent)', color: '#fff' }}>Add</button>
            </div>
            <p className="text-[11px] mt-2" style={{ color: 'var(--meta)' }}>Planned people are drawn italic. Give them a join event to add their sessions.</p>
          </form>
        </div>
      )}
    </div>
  );
}

function PlannedPersonEditor({ edit, onChange, roleOptions, candidates, onSave, onLink, onRemove, onClose }) {
  const [linkTo, setLinkTo] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={onClose}>
      <form className="rounded-xl p-4 w-96" style={{ background: 'var(--g-surface-2)', border: '1px solid var(--g-border-2)' }}
        onClick={e => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSave(edit); }}>
        <div className="text-sm font-semibold mb-2" style={{ color: 'var(--g-text-hi)' }}>Planned person</div>
        <input autoFocus value={edit.name} onChange={e => onChange({ ...edit, name: e.target.value })}
          placeholder="Name" className="w-full rounded-md px-2.5 py-1.5 text-sm mb-2"
          style={{ background: 'var(--g-field)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)' }} />
        <input value={edit.role} list="staff-changes-roles-edit" onChange={e => onChange({ ...edit, role: e.target.value })}
          placeholder="Role — Locum, Salaried GP…" className="w-full rounded-md px-2.5 py-1.5 text-sm mb-1"
          style={{ background: 'var(--g-field)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)' }} />
        <datalist id="staff-changes-roles-edit">
          {roleOptions.map(o => <option key={o.id} value={o.id} />)}
        </datalist>
        <p className="text-[11px] mb-3" style={{ color: 'var(--meta)' }}>
          The role shows on the row as {roleCode(edit.role)}, in {isTemporaryRole(edit.role) ? 'amber for temporary cover' : 'green for a permanent appointment'}.
        </p>

        <div className="rounded-lg p-2.5 mb-3" style={{ background: 'var(--g-tile-2)', border: '1px solid var(--g-border)' }}>
          <div className="text-xs font-semibold mb-1" style={{ color: 'var(--g-text-hi)' }}>Have they started?</div>
          <p className="text-[11px] mb-2" style={{ color: 'var(--meta)' }}>
            Once they are on EMIS with their own sessions they are in the register twice — here as a plan, and there for real. Linking hands their planned changes to the real clinician and removes this row, so nobody is counted twice.
          </p>
          <div className="flex gap-2">
            <select value={linkTo} onChange={e => setLinkTo(e.target.value)}
              className="flex-1 rounded-md px-2 py-1.5 text-sm min-w-0"
              style={{ background: 'var(--g-field)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)' }}>
              <option value="">This person is now…</option>
              {candidates.map(c => <option key={c.id} value={c.id}>{c.name} · {c.sessions}/wk</option>)}
            </select>
            <button type="button" disabled={!linkTo} onClick={() => onLink(edit.id, linkTo)}
              className="px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-40 shrink-0"
              style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)', color: 'var(--link)' }}>Link</button>
          </div>
        </div>

        <div className="flex gap-2 items-center">
          <button type="button" onClick={onRemove} className="text-xs" style={{ color: 'var(--c-red)' }}>Remove person</button>
          <button type="button" onClick={onClose} className="ml-auto px-3 py-1.5 rounded-lg text-sm" style={{ color: 'var(--meta)' }}>Cancel</button>
          <button type="submit" disabled={!edit.name.trim()}
            className="px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-40"
            style={{ background: 'var(--accent)', color: '#fff' }}>Save</button>
        </div>
      </form>
    </div>
  );
}

function CellEditor({ editor, onClose, onAdd, onRemove, existing, today, sessionsBefore }) {
  const [mode, setMode] = useState(null);
  const [reason, setReason] = useState('maternity');
  // Exact dates, not just the month. The buddy board covers people day by
  // day, so "October" is not enough to know who needs cover on the 3rd.
  const firstOfMonth = `${editor.month}-01`;
  const [startDate, setStartDate] = useState(firstOfMonth);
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
  const dateInput = {
    background: 'var(--g-field)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)',
    borderRadius: 6, padding: '4px 8px', fontSize: 13, colorScheme: 'dark',
  };
  const endsBeforeStart = endDate && startDate && endDate < startDate;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={onClose}>
      <div className="rounded-xl p-4 w-[420px]" style={{ background: 'var(--g-surface-2)', border: '1px solid var(--g-border-2)' }} onClick={e => e.stopPropagation()}>
        <div className="text-[11px] mb-2" style={{ fontFamily: 'var(--font-mono)', color: 'var(--meta)' }}>{editor.personName.toUpperCase()} · {pretty.toUpperCase()}</div>

        {existing.length > 0 && (
          <div className="mb-3">
            {existing.map(e => (
              <div key={e.id} className="flex items-start gap-2 text-sm py-1" style={{ color: 'var(--g-text-hi)' }}>
                <span className="flex-1">
                  {eventTitle(e)}
                  {e.by && <span className="block text-[11px]" style={{ color: 'var(--meta)' }}>added by {e.by}</span>}
                </span>
                <button onClick={() => { onRemove(e.id); onClose(); }} className="text-xs shrink-0" style={{ color: 'var(--c-red)' }}>remove</button>
              </div>
            ))}
          </div>
        )}

        {!mode && (
          <div className="flex flex-col gap-1.5">
            {[
              ['join', '▶ Joins', 'sets sessions from a date'],
              ['leave', '■ Leaves', 'last working day'],
              ['temp_leave', '⏸ Temporary leave', 'maternity, sickness, sabbatical'],
              ['change', '± Change sessions', 'new weekly total from a date'],
            ].map(([m, label, hint]) => (
              <button key={m} onClick={() => setMode(m)}
                className="text-left px-3 py-2 rounded-lg text-sm"
                style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)' }}>
                {label} <span style={{ color: 'var(--meta)' }}>— {hint}</span>
              </button>
            ))}
          </div>
        )}

        {mode && (
          <div className="flex flex-col gap-2.5">
            {(mode === 'join' || mode === 'change') && (
              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-sm" style={{ color: 'var(--g-text-hi)' }}>{mode === 'join' ? 'Joins on' : (suggestedFrom != null ? 'From' : 'New total')}</label>
                {mode === 'change' && suggestedFrom != null && (
                  <>
                    <input type="number" min="0" max="12" step="0.5" value={fromSessions} aria-label="Sessions a week before the change"
                      onChange={e => setFromTyped(parseFloat(e.target.value) || 0)}
                      className="w-16 text-center" style={dateInput} />
                    <span className="text-sm" style={{ color: 'var(--meta)' }}>to</span>
                  </>
                )}
                <input type="number" min="0.5" max="12" step="0.5" value={sessions} aria-label={mode === 'join' ? 'Sessions a week' : 'Sessions a week after the change'}
                  onChange={e => setSessions(parseFloat(e.target.value) || 0)}
                  className="w-16 text-center" style={dateInput} />
                <span className="text-sm" style={{ color: 'var(--meta)' }}>sessions/wk from</span>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={dateInput} />
              </div>
            )}

            {mode === 'leave' && (
              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-sm" style={{ color: 'var(--g-text-hi)' }}>Last working day</label>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={dateInput} />
              </div>
            )}

            {mode === 'temp_leave' && (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <select value={reason} onChange={e => setReason(e.target.value)} style={dateInput}>
                    {['maternity', 'paternity', 'sickness', 'sabbatical', 'other'].map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <span className="text-sm" style={{ color: 'var(--meta)' }}>from</span>
                  <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={dateInput} />
                  <span className="text-sm" style={{ color: 'var(--meta)' }}>to</span>
                  <input type="date" value={endDate} min={startDate} onChange={e => setEndDate(e.target.value)} style={dateInput} />
                </div>
                {endsBeforeStart && <div className="text-xs" style={{ color: 'var(--c-red)' }}>The end date is before the start date.</div>}
              </>
            )}

            <p className="text-[11px]" style={{ color: 'var(--meta)' }}>
              {mode === 'leave' || mode === 'temp_leave'
                ? 'These exact dates are pushed to the buddy board, so cover is arranged for the right days.'
                : mode === 'change' && inThePast && suggestedFrom != null
                  ? 'This date has passed, so the rota already shows the new number. Check the from figure: it is what draws the step on the chart and in the months before.'
                  : 'Sessions step from this date; the graph and totals follow.'}
            </p>

            <div className="flex gap-2 justify-end">
              <button onClick={() => setMode(null)} className="px-3 py-1.5 rounded-lg text-sm" style={{ color: 'var(--meta)' }}>Back</button>
              <button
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
                }}
                className="px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-40"
                style={{ background: 'var(--accent)', color: '#fff' }}>Add</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
