'use client';
// ═══════════════════════════════════════════════════════════════════════════
// Staff Changes — the shape of the team across the year
// ═══════════════════════════════════════════════════════════════════════════
// People down the left (live from the register), months across, a change
// in the square of the month it happens. It opens on the six months from
// now beside a bar for each month; the year view (April-anchored, pageable)
// puts the day-by-day capacity line on top of the same columns. Only events
// + planned people persist; see lib/staff-plan.js.
import { staffHeadline } from '@/lib/headline';
import { useMemo, useState, useEffect, useRef } from 'react';
import { createClient } from '@/utils/supabase/client';
import { canEditPracticeData } from '@/lib/permissions';
import StaffFilter, { staffRoleOptions, usePersistedRoles } from '@/components/ui/StaffFilter';
import { PageTop, Panel, Chip, Seg, useShell } from '@/components/ui/slate';
import { confirmDialog } from '@/components/ui';
import { applyTransition, coverReplaced, dropReplacedEvents } from '@/lib/status-transitions';
import { logEvent, toLocalIso } from '@/lib/data';
import { classifyStaffRole, isClinicianRole } from '@/lib/site-staffing';
import {
  monthKey, monthLabel, addMonths, aprilStart, monthRange,
  derivePeople, totalsByMonth, per1000ByMonth, planSummary,
  suggestedEventsFromWindDowns, eventTransitionKey, monthEndDate, capacityTimeline, listSizeLookup,
  changeDeltas, signedSessions, sessionsOn, stampFromSessions, goalHistory, goalOn, withGoal,
  rolesEver, longLeaveFromAbsences, reconcileRegister,
} from '@/lib/staff-plan';
import CapacityChart, { EVENT_TONE, GRID_COLS, LineLegend } from '@/components/workforce/CapacityChart';
import { ADD_PERSON_FLAG } from '@/components/team/people-view';
import { roleCode, isTemporaryRole, eventTitle, fmtDate } from './staff/labels';
import Absences from './staff/Absences';
import { absenceDateProblem, absenceLabel, isTeamnetAbsence, isCoverAbsence, isLongAbsence } from '@/lib/absences';
import { GoalDialog, CellEditor, PlannedPersonEditor, AddPersonDialog, PickPersonDialog } from './staff/Editors';

export { roleCode, eventTitle };

const ROLE_FILTER_KEY = 'gpdash-staff-changes-roles';
const HALF_COLS = 'minmax(190px, 2.1fr) repeat(6, minmax(0, 1fr))';
const cap = (w) => `${String(w).charAt(0).toUpperCase()}${String(w).slice(1)}`;
const dayOf = (iso) => Number(String(iso || '').slice(8, 10)) || '';
const Chevron = ({ dir = 'right', open = false }) => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
    style={{ flex: 'none', transform: open ? 'rotate(90deg)' : dir === 'left' ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}><path d="M9 6l6 6-6 6" /></svg>
);

export default function StaffChanges({ data, saveData }) {
  const canEdit = canEditPracticeData(data);
  const todayMk = monthKey(new Date());
  // The rota figure on each row is TODAY's; the walks need to know where
  // today falls to tell a change that has happened from one still to come.
  const today = toLocalIso(new Date());
  // Two windows on the same plan: the six months from now (what the page
  // opens on), or the April-to-April year with the day-by-day line above it.
  const [span, setSpan] = useState('year');
  const [viewStart, setViewStart] = useState(() => aprilStart());
  const [rowsMode, setRowsMode] = useState('changes');   // 'changes' | 'all'
  const [pickOpen, setPickOpen] = useState(false);
  const { navigate } = useShell();
  const [per1000, setPer1000] = useState(false);
  // With a goal set, the chart opens measured against it.
  const [chartView, setChartView] = useState(() => (goalHistory(data?.staffPlan).length ? 'goal' : 'level'));
  const [goalOpen, setGoalOpen] = useState(false);
  // Arriving from the Absences button on Buddy cover: go straight to them.
  useEffect(() => {
    try {
      if (sessionStorage.getItem('gpdash-goto-absences') !== '1') return;
      sessionStorage.removeItem('gpdash-goto-absences');
      requestAnimationFrame(() => document.getElementById('absences')?.scrollIntoView({ block: 'start' }));
    } catch { /* private mode */ }
  }, []);
  const [editor, setEditor] = useState(null);          // { personRef, month }
  const [addOpen, setAddOpen] = useState(false);
  const [plannedEdit, setPlannedEdit] = useState(null);   // { id, name, role }
  const [justAdded, setJustAdded] = useState(null);
  const [newPerson, setNewPerson] = useState({ name: '', role: 'Salaried GP' });
  const [fromPeople, setFromPeople] = useState(false);   // arrived by "Plan a new starter" on People
  const [listSizeByMonth, setListSizeByMonth] = useState(null);

  const plan = data?.staffPlan || { plannedPeople: [], events: [] };
  const year = span === 'year';
  const months = useMemo(() => monthRange(viewStart, year ? 13 : 6), [viewStart, year]);
  const homeStart = year ? aprilStart() : todayMk;
  const pageBy = year ? 12 : 6;
  const changeSpan = (next) => { setSpan(next); setViewStart(next === 'year' ? aprilStart() : todayMk); };

  // People sends "Plan a new starter" here: planned people live on this
  // page. The dialog opens on arrival and carries the way back.
  useEffect(() => {
    try {
      if (sessionStorage.getItem(ADD_PERSON_FLAG) !== '1') return;
      sessionStorage.removeItem(ADD_PERSON_FLAG);
      if (canEdit) { setAddOpen(true); setFromPeople(true); }
    } catch { /* no session storage: the dialog is one click away */ }
  }, [canEdit]);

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

  const reconciled = useRef(null);
  // History for edits made elsewhere (see reconcileRegister): a rota, role or
  // status changed in settings is recorded here as a dated change, so the
  // months before it keep the old numbers. Editors only - it is a save.
  useEffect(() => {
    if (!data || !canEdit) return;
    const res = reconcileRegister(data, toLocalIso(new Date()));
    if (!res) return;
    // Once per difference: if a save does not land, do not ask again in a loop.
    const sig = JSON.stringify(res.plan.seen);
    if (reconciled.current === sig) return;
    reconciled.current = sig;
    let payload = { ...data, staffPlan: { ...res.plan, savedAt: new Date().toISOString() } };
    for (const n of res.notes) payload = logEvent(payload, 'staff', `Automatic: ${n}, recorded in staff changes from the register`);
    saveData(payload, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.clinicians, data?.sessionRotaDetail, data?.staffPlan?.seen, canEdit]);

  const realPeople = useMemo(() => derivePeople(data, { withLeavers: true }), [data]);
  const allPeople = useMemo(() => {
    const planned = (plan.plannedPeople || []).map(p => ({ ...p, kind: 'planned', sessions: 0, group: p.group || 'gp', role: p.role || 'Planned' }));
    return [...realPeople, ...planned];
  }, [realPeople, plan.plannedPeople]);

  // Role options, each showing how many sessions a week it carries — the
  // number is what makes a role worth ticking or leaving out.
  // The shared filter builds these; the sessions-per-role hint is what
  // makes a role worth ticking or leaving out here.
  const roleOptions = useMemo(
    () => staffRoleOptions(allPeople, { sessionsOf: (p) => (p.left ? 0 : p.sessions) }),
    [allPeople]
  );

  // Roles are the real job titles from the register, not the four coarse
  // groups - "GPs and ANPs" is one tick each, which grouping could not do.
  // Remembered per screen by the shared hook; empty means everyone, which
  // is also where a stored role that has since left the register lands.
  const roleIds = useMemo(() => roleOptions.map(o => o.id), [roleOptions]);
  const [roles, setRolesPersisted, rolesLoaded] = usePersistedRoles(ROLE_FILTER_KEY, { available: roleIds });
  // Clinicians - GPs and the advanced practitioners who offer appointments
  // like them - is the practice's standard measure, so the page starts on
  // it. Once, per browser: after that the filter is whatever was last chosen.
  // (The key carries a number because the group changed twice on its first
  // evening; a browser that took an earlier default gets the settled one.)
  useEffect(() => {
    if (!rolesLoaded || roleIds.length === 0) return;
    try {
      if (localStorage.getItem('gpdash-staff-changes-clinician-default-4') === '1') return;
      localStorage.setItem('gpdash-staff-changes-clinician-default-4', '1');
    } catch { return; }
    const clinicians = roleIds.filter(isClinicianRole);
    if (clinicians.length > 0 && clinicians.length < roleIds.length) setRolesPersisted(clinicians);
  }, [rolesLoaded, roleIds, setRolesPersisted]);

  const people = useMemo(
    // Anyone who has EVER held one of the roles chosen: a registrar who is
    // now a salaried GP still belongs to the months they were a registrar.
    // The calculation then counts each month by the role held in it.
    () => (roles.length === 0 ? allPeople : allPeople.filter(p => [...rolesEver(p, plan.events)].some(r => roles.includes(r || 'Unspecified')))),
    [allPeople, roles, plan.events]
  );
  const roleMask = roles.length ? roles : null;
  // Long leave that exists only in TeamNet counts as away without anyone
  // recording it twice. It is worked out, never saved.
  const calcEvents = useMemo(
    () => [...(plan.events || []), ...longLeaveFromAbsences(data?.plannedAbsences, plan.events)],
    [plan.events, data?.plannedAbsences]
  );

  const { perPerson, totals } = useMemo(() => totalsByMonth(people, calcEvents, months, { today, roles: roleMask }), [people, calcEvents, months, today, roleMask]);
  const perK = useMemo(() => per1000ByMonth(totals, months, listSizeByMonth, data?._v4?.practiceListSize), [totals, months, listSizeByMonth, data?._v4?.practiceListSize]);
  const summary = useMemo(() => planSummary(totals, months, todayMk), [totals, months, todayMk]);
  // The chart walks the same events by DATE rather than by month, so a leave
  // starting on the 28th only drops the line on the 28th.
  const timeline = useMemo(() => capacityTimeline(people, calcEvents, months, { today, roles: roleMask }), [people, calcEvents, months, today, roleMask]);
  // Signed change per event, so a square can say "+2" rather than "6".
  const deltas = useMemo(() => changeDeltas(people, plan.events, { today }), [people, plan.events, today]);
  // The published sizes are sparse; the nearest earlier one carries forward,
  // and the registered size is the final fallback.
  const listSizeAt = useMemo(
    () => listSizeLookup(listSizeByMonth, data?._v4?.practiceListSize),
    [listSizeByMonth, data?._v4?.practiceListSize]
  );
  // A leave recorded here sets its own wind-down on the board, dated to the
  // end of the results cover, so the suggestion for it lands in a later
  // month than the change and would be offered back. Leave those out.
  const suggestions = useMemo(() => suggestedEventsFromWindDowns(realPeople, plan.events)
    .filter(sg => !(plan.events || []).some(e => e.personRef === sg.personRef && e.type === sg.type && sg.absenceStart && (e.absenceStart || e.startDate) === sg.absenceStart)),
  [realPeople, plan.events]);

  // The goal, in sessions a week for the roles on view. A date goal is
  // worked out from the same people as the chart, so it follows the filter.
  // Read off the chart's own timeline, so a goal date is counted exactly as
  // the line is: someone on long leave that day counts for nothing.
  const levelOn = (date) => {
    const { steps } = capacityTimeline(people, calcEvents, [date.slice(0, 7)], { today, roles: roleMask });
    let at = steps[0];
    for (const st of steps) if (st.date <= date) at = st;
    return Math.round((at?.value ?? 0) * 10) / 10;
  };
  // Goals are plain numbers with the date each came into force, so nothing
  // but a deliberate edit can move one. They count clinician sessions, so
  // they are only drawn when clinicians are what is on view - a goal of 72
  // against everyone, or against GPs alone, would be a false comparison.
  const goals = useMemo(() => goalHistory(data?.staffPlan), [data?.staffPlan]);
  const clinicianRoles = useMemo(() => roleIds.filter(isClinicianRole), [roleIds]);
  const goalFits = roles.length === 0 ? clinicianRoles.length === roleIds.length
    : roles.length === clinicianRoles.length && roles.every(r => clinicianRoles.includes(r));
  const goalAt = useMemo(() => (goals.length && goalFits ? (date) => goalOn(goals, date)?.sessions ?? null : null), [goals, goalFits]);
  const goalNow = goalOn(goals, today);
  const goalLabel = goalNow ? `${goalNow.sessions} sessions a week from ${fmtDate(goalNow.from)}${goalNow.note ? ` (${goalNow.note})` : ''}` : '';

  // Anyone active can be given a change - a locum with no fixed pattern
  // included, who would otherwise never be countable at all.
  const pickable = useMemo(() => {
    const have = new Set(allPeople.map(p => p.id));
    return [...allPeople.filter(p => !p.left), ...derivePeople(data, { everyone: true }).filter(p => !have.has(p.id))];
  }, [allPeople, data]);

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
        const had = new Set((payload.plannedAbsences || []).map(a => a.id));
        const beforeSync = payload;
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
        // By id, not by position: a re-dated status replaces its old cover,
        // so the list does not always grow.
        const created = (payload.plannedAbsences || []).find(a => !had.has(a.id));
        // Cover this change replaced takes its old entry in the plan with
        // it, so the same leave is not listed twice.
        const replaced = coverReplaced(beforeSync, payload);
        if (replaced.length) {
          payload.staffPlan = { ...payload.staffPlan, events: [...dropReplacedEvents(payload.staffPlan.events.filter(e => e.id !== event.id), event.personRef, event.type, replaced), event] };
        }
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
  // Resolves true once it is removed, false when the user thought better.
  const removeEvent = async (id) => {
    const ev = (plan.events || []).find(e => e.id === id);
    if (!ev) return false;
    const onBoard = (ev.absenceId || ev.absenceStart) && (ev.type === 'leave' || ev.type === 'temp_leave');
    if (!(await confirmDialog({
      title: 'Remove this change?',
      message: `${nameOfRef(ev.personRef)}: ${eventTitle(ev)}.\n${onBoard ? 'The cover it set up on Buddy cover is removed with it.' : 'The sessions and the chart go back to how they were without it.'}`,
      confirmLabel: 'Remove', danger: true,
    }))) return false;
    let payload = { ...data, staffPlan: { ...plan, events: withFrom((plan.events || []).filter(e => e.id !== id)), savedAt: new Date().toISOString() } };
    // The absence must not merely share the start day - it must look like
    // the cover this event created, or a holiday booked from the same date
    // would be deleted alongside it.
    const looksLikeCover = (a) => a.source === 'winddown'
      || String(a.id || '').startsWith('winddown-')
      || /long term absence|wind.?down/i.test(a.reason || '');
    const linked = (a) => a.id === ev.absenceId
      || (ev.linked === 'absence' && a.clinicianId === ev.personRef && a.startDate === ev.startDate && !isTeamnetAbsence(a))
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
    return true;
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
    setAddOpen(false); setFromPeople(false); setNewPerson({ name: '', role: 'Salaried GP' });
    setRowsMode('all');
    // Straight on to when they start: a planned person with no join adds
    // nothing to any month.
    setEditor({ personRef: id, month: todayMk, date: today, personName: name, isPlanned: true, mode: 'join' });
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
    // A changed role must not take the person out of view: with a role
    // filter on, a role it does not include hid the row at once, which
    // read as the record having been deleted.
    if (roles.length > 0 && !roles.includes(r)) setRolesPersisted([...roles, r]);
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
      // A change that follows a hand-entered absence is shown as that
      // absence, which has the dates to change - unless the absence has
      // gone, when the change is listed so it can be removed.
      .filter(ev => !(ev.linked === 'absence' && absList.some(a => a.clinicianId === ev.personRef && a.startDate === ev.startDate && !isTeamnetAbsence(a))))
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


  // Removing one here takes the cover off the board and clears any marker
  // that goes with it, the same as removing an event does.
  // The change a long hand-entered absence put on the grid (see addAbsence).
  const follows = (e, a) => e.linked === 'absence' && e.type === 'temp_leave' && e.personRef === a.clinicianId && e.startDate === a.startDate;

  // Holidays and training are not time off the rota in this sense, however
  // long; and a person already recorded as away for those dates needs no
  // second record.
  const followerFor = (who, kind, start, end, events = plan.events || []) => {
    const reason = /matern|parental/i.test(kind) ? 'maternity' : /sick/i.test(kind) ? 'sickness' : /holiday|training/i.test(kind) ? null : 'leave';
    const already = events.some(e => e.personRef === who && e.type === 'temp_leave' && (e.startDate || `${e.month}-01`) <= end && (e.endDate || monthEndDate(e.toMonth || e.month)) >= start);
    if (!reason || !isLongAbsence(start, end) || already) return null;
    return { id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, type: 'temp_leave', month: start.slice(0, 7), toMonth: end.slice(0, 7), startDate: start, endDate: end, reason, personRef: who, absenceStart: start, linked: 'absence', by: whoAmI, at: new Date().toISOString() };
  };

  const removeBoardAbsence = async (a) => {
    if (!(await confirmDialog({
      title: 'Delete this absence?',
      message: `${nameOfRef(a.clinicianId)}: ${absenceLabel(a).toLowerCase()}, ${fmtDate(a.startDate)} to ${fmtDate(a.endDate)}.\nBuddy cover stops counting them as away on these dates. They stay on Buddy cover, and nothing else recorded for them is changed.`,
      confirmLabel: 'Delete absence', danger: true,
    }))) return false;
    const clins = Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians || {});
    let payload = {
      ...data,
      plannedAbsences: (data.plannedAbsences || []).filter(x => !(x.clinicianId === a.clinicianId && x.startDate === a.startDate && x.endDate === a.endDate && !isTeamnetAbsence(x))),
      clinicians: clins.map(c => (c.id === a.clinicianId && c.windDown && c.windDown.startDate === a.startDate && isCoverAbsence(a))
        ? { ...c, windDown: null } : c),
      // The change that kept the chart in step with this absence goes with it.
      staffPlan: { ...plan, events: withFrom((plan.events || []).filter(e => !follows(e, a))), savedAt: new Date().toISOString() },
    };
    payload = logEvent(payload, 'staff', `${absenceLabel(a)} from ${fmtDate(a.startDate)} to ${fmtDate(a.endDate)} for ${nameOfRef(a.clinicianId)} deleted in staff changes by ${whoAmI}`);
    saveData(payload);
    return true;
  };

  // Changing the dates of one moves the cover on the board, and the marker
  // with it when the marker is the one that goes with this absence.
  const changeAbsenceDates = (a, start, end) => {
    if (absenceDateProblem(data.plannedAbsences, a.clinicianId, start, end, { except: a })) return;
    if (start === a.startDate && end === a.endDate) return;
    const same = (x) => x.clinicianId === a.clinicianId && x.startDate === a.startDate && x.endDate === a.endDate && !isTeamnetAbsence(x);
    const clins = Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians || {});
    let payload = {
      ...data,
      plannedAbsences: (data.plannedAbsences || []).map(x => (same(x) ? { ...x, startDate: start, endDate: end } : x)),
      clinicians: clins.map(c => (c.id === a.clinicianId && c.windDown && c.windDown.startDate === a.startDate && c.windDown.endDate === a.endDate)
        ? { ...c, windDown: { ...c.windDown, startDate: start, endDate: end } } : c),
      // Its change on the grid moves with it - or goes, if the new dates
      // are too short to count as a long absence.
      staffPlan: { ...plan, savedAt: new Date().toISOString(), events: withFrom((plan.events || []).flatMap(e => (!follows(e, a) ? [e]
        : isLongAbsence(start, end) ? [{ ...e, startDate: start, endDate: end, month: start.slice(0, 7), toMonth: end.slice(0, 7), absenceStart: start }] : []))) },
    };
    // An absence that has just BECOME long - two weeks of sickness extended
    // to three months - goes on the grid now, as if it had been added long.
    if (!(plan.events || []).some(e => follows(e, a)) && !isCoverAbsence(a)) {
      const ev = followerFor(a.clinicianId, absenceLabel(a), start, end, payload.staffPlan.events);
      if (ev) payload.staffPlan = { ...payload.staffPlan, events: withFrom([...payload.staffPlan.events, ev]) };
    }
    payload = logEvent(payload, 'staff', `${absenceLabel(a)} for ${nameOfRef(a.clinicianId)} changed from ${fmtDate(a.startDate)} to ${fmtDate(a.endDate)}, to ${fmtDate(start)} to ${fmtDate(end)}, in staff changes by ${whoAmI}`);
    saveData(payload);
  };

  const addAbsence = ({ who, kind, start, end }) => {
    if (!who || absenceDateProblem(data.plannedAbsences, who, start, end)) return;
    let payload = { ...data, plannedAbsences: [...(data.plannedAbsences || []), { id: `abs-${Date.now()}`, clinicianId: who, startDate: start, endDate: end, reason: kind }] };
    // A long absence means the person is not working their sessions, so it
    // goes on the grid too. Without this the chart kept counting someone on
    // maternity leave until a second, separate change was recorded by hand.
    // Holidays and training are not that, however long.
    const ev = followerFor(who, kind, start, end);
    if (ev) payload.staffPlan = { ...plan, events: withFrom([...(plan.events || []), ev]), savedAt: new Date().toISOString() };
    payload = logEvent(payload, 'staff', `${kind} for ${nameOfRef(who)}, ${fmtDate(start)} to ${fmtDate(end)}, added in staff changes by ${whoAmI}`);
    saveData(payload);
  };

  // Anyone still on the register can be given an absence, whether or not
  // they have sessions.
  const absencePeople = (Array.isArray(data?.clinicians) ? data.clinicians : Object.values(data?.clinicians || {}))
    .filter(c => c && c.status !== 'left' && c.status !== 'administrative')
    .map(c => ({ id: c.id, name: c.name }))
    .sort((x, y) => String(x.name).localeCompare(String(y.name)));

  const cellEvents = (personRef, mk) => calcEvents.filter(e => e.personRef === personRef && (e.month === mk || (e.type === 'temp_leave' && mk > e.month && mk <= (e.toMonth || e.month))));

  // The square shows the MOVE. A join still names the level it starts at
  // (starting on 6 is a fact about the person, not a change to them), but a
  // sessions change reads "+2" - the absolute was being read as a workload.
  // The six-month view has room for words; the year view keeps them short.
  const chipText = (e, mk) => {
    if (e.type === 'role') return year ? 'Role' : `Now ${e.role || 'no role'}`;
    if (e.type === 'join') return year ? `Joins ${e.sessions ?? ''}`.trim() : (e.sessions != null ? `Starts · ${e.sessions}` : 'Starts');
    if (e.type === 'leave') return year ? 'Leaves' : `Leaves ${dayOf(e.endDate || e.startDate)}`.trim();
    if (e.type === 'temp_leave') {
      const endMk = e.toMonth || e.month;
      if (mk === e.month) return !year && endMk === mk && e.endDate ? `${cap(e.reason || 'away')} to ${dayOf(e.endDate)}` : cap(e.reason || 'away');
      return mk === endMk && e.endDate ? `To ${dayOf(e.endDate)}` : 'Away';
    }
    const d = deltas[e.id];
    if (!Number.isFinite(d)) return year ? `${e.sessions}` : `To ${e.sessions} sessions`;
    return year ? signedSessions(d) : `${signedSessions(d)} a week`;
  };

  const withChange = people.filter(p => p.id === justAdded || months.some(mk => cellEvents(p.id, mk).length > 0));
  const shown = rowsMode === 'all' ? people : withChange;
  const cols = year ? GRID_COLS : HALF_COLS;
  const lastMk = months[months.length - 1];
  const rangeLabel = `${monthLabel(viewStart)} ${viewStart.slice(0, 4)} to ${monthLabel(lastMk)} ${lastMk.slice(0, 4)}`;
  const headline = staffHeadline({
    now: summary.now, end: summary.end, low: summary.low,
    // Paged to a year without today in it, "now" would be a lie.
    nowWord: months.includes(todayMk) ? 'now' : `in ${monthLabel(months[0])} ${months[0].slice(0, 4)}`,
    endLabel: `${monthLabel(lastMk)} ${lastMk.slice(0, 4)}`, lowLabel: `${monthLabel(summary.lowMk)} ${summary.lowMk.slice(0, 4)}`,
  });
  const allGps = people.length > 0 && people.every(p => p.group === 'gp');
  const allClinicians = !allGps && roles.length > 0 && people.length > 0 && people.every(p => isClinicianRole(p.role));
  const measureWord = allGps ? 'GP sessions' : allClinicians ? 'Clinician sessions' : 'Sessions';
  // The goal belongs in the first thing read, not only on the chart.
  const goalGap = goalFits && goalNow && months.includes(todayMk) ? Math.round((summary.now - goalNow.sessions) * 10) / 10 : null;
  const goalLine = goalGap == null ? '' : goalGap === 0 ? `On the goal of ${goalNow.sessions}.` : `${Math.abs(goalGap)} ${goalGap < 0 ? 'below' : 'above'} the goal of ${goalNow.sessions}.`;
  const unit = per1000 ? 'per 1,000 patients' : 'a week';
  const monthValue = (mk) => (per1000 ? perK[mk] : totals[mk]);
  const barMax = Math.max(1, ...months.map(mk => monthValue(mk) || 0));
  const dips = summary.low < Math.max(...months.map(mk => totals[mk] || 0));
  const openEditor = (p, mk, date) => setEditor({ personRef: p.id, month: mk, date, personName: p.name, isPlanned: p.kind === 'planned' });

  // What Buddy cover and this page hand each other.
  const weeksAway = (a) => Math.floor((new Date(`${today}T12:00:00`) - new Date(`${a.startDate}T12:00:00`)) / (7 * 86400000));

  return (
    <div>
      <PageTop
        headline={{ ...headline, title: `Team. ${headline.title}${goalLine ? ` ${goalLine}` : ''}` }}
        sub={`Planned changes, ${rangeLabel}${roles.length > 0 ? ', for the roles chosen' : ''}`}
        actions={canEdit ? <button type="button" className="sl-btn sl-btn-primary" onClick={() => setPickOpen(true)}>Add a change</button> : null}
      />
      <h2 className="sr-only">Staff changes</h2>

      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: year ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(320px, 1fr)', alignItems: 'stretch' }}>
        {/* ── left: the grid, then every change on one list ───────────── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <Panel title="Changes by month"
            sub={rowsMode === 'all'
              ? `${people.length} ${people.length === 1 ? 'person' : 'people'}${roles.length > 0 ? ` of ${allPeople.length}` : ''}`
              : `${withChange.length} ${withChange.length === 1 ? 'person' : 'people'} with a change${roles.length > 0 ? `, of ${people.length} in the roles chosen` : ''}`}
            right={<StaffFilter label="Roles" options={roleOptions} selected={roles} onChange={setRolesPersisted}
              allLabel="Everyone" width={230} hintLabel="people · sessions a week" />}>
            <div className="sl-sb" style={{ padding: '10px 20px', flexWrap: 'wrap', borderBottom: '1px solid var(--sl-line)' }}>
              <span className="sl-r" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="sl-btn sl-btn-sm" aria-label={year ? 'Previous year' : 'Previous six months'} onClick={() => setViewStart(addMonths(viewStart, -pageBy))}><Chevron dir="left" /></button>
                <b style={{ color: 'var(--g-text-max)', fontWeight: 600 }}>{rangeLabel}</b>
                <button type="button" className="sl-btn sl-btn-sm" aria-label={year ? 'Next year' : 'Next six months'} onClick={() => setViewStart(addMonths(viewStart, pageBy))}><Chevron /></button>
                {viewStart !== homeStart && <button type="button" className="sl-link" onClick={() => setViewStart(homeStart)}>{year ? 'This year' : 'From this month'}</button>}
              </span>
              <span className="sl-r" style={{ gap: 8, flexWrap: 'wrap' }}>
                <Seg small label="Months on view" value={span} onChange={changeSpan} options={[{ id: 'half', label: 'Six months' }, { id: 'year', label: 'Year' }]} />
                <Seg small label="Rows" value={rowsMode} onChange={setRowsMode} options={[{ id: 'changes', label: 'With a change' }, { id: 'all', label: 'Everyone' }]} />
              </span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <div style={{ minWidth: year ? 1000 : 600, padding: year ? 0 : '0 20px' }}>
                {/* The day-by-day line, on the same column track as the grid,
                    so a step in the line sits over the square that caused it
                    and the two scroll together. It needs the year's 13 months. */}
                {year && (
                  <CapacityChart legendElsewhere months={months} todayMk={todayMk} timeline={timeline}
                    per1000={per1000} listSizeAt={listSizeAt} view={chartView} onViewChange={setChartView}
                    goalAt={goalAt} goalDates={goals.slice(1).map(g => g.from)} goalLabel={goalLabel} measure={measureWord}
                    goalAction={goals.length && !goalFits
                      ? <button type="button" className="sl-link" style={{ fontSize: 12.5, minHeight: 24, textAlign: 'left' }} title="The goal counts clinician sessions, so it is only shown against clinicians" onClick={() => setRolesPersisted(clinicianRoles)}>Goal {goalNow.sessions}: show clinicians</button>
                      : canEdit ? <button type="button" className="sl-link" style={{ fontSize: 12.5, minHeight: 24 }} onClick={() => setGoalOpen(true)}>{goals.length ? 'Change goal' : 'Set a goal'}</button> : null} />
                )}
                <div style={{ display: 'grid', gridTemplateColumns: cols, borderBottom: '1px solid var(--sl-line)' }}>
                  <div className="sl-k" style={{ position: 'sticky', left: 0, zIndex: 1, background: 'var(--g-panel)', padding: year ? '12px 12px' : '12px 12px 12px 0' }}>Person</div>
                  {months.map(mk => (
                    <div key={mk} className="sl-k" style={{ padding: '12px 4px', textAlign: year ? 'center' : 'left', color: mk === todayMk ? 'var(--g-text-max)' : undefined, fontWeight: mk === todayMk ? 700 : undefined }}
                      title={`${monthLabel(mk)} ${mk.slice(0, 4)}${mk === todayMk ? ', this month' : ''}`}>{monthLabel(mk)}</div>
                  ))}
                </div>
                {shown.map(p => {
                  const gone = perPerson[p.id]?.[lastMk] === 0 && (plan.events || []).some(e => e.personRef === p.id && e.type === 'leave');
                  return (
                    <div key={p.id} id={`sc-row-${p.id}`}
                      style={{ display: 'grid', gridTemplateColumns: cols,
                        borderBottom: p.kind === 'planned' ? '1px dashed var(--sl-edge)' : '1px solid var(--sl-line)',
                        background: justAdded === p.id ? 'var(--sl-ok-soft)' : undefined,
                        transition: 'background 0.6s ease' }}>
                      <div className="sl-r" style={{ position: 'sticky', left: 0, zIndex: 1, background: 'var(--g-panel)', gap: 8, padding: year ? '6px 12px' : '6px 12px 6px 0', minWidth: 0 }}>
                        {p.kind === 'planned' && (
                          <span className="sl-m" title={p.role}
                            style={{ fontSize: 12, fontWeight: 700, padding: '0 4px', borderRadius: 4, flex: 'none',
                              color: isTemporaryRole(p.role) ? 'var(--sl-tight-fg)' : 'var(--sl-ok-fg)',
                              border: `1px solid ${isTemporaryRole(p.role) ? 'var(--sl-tight)' : 'var(--sl-ok)'}` }}>{roleCode(p.role)}</span>
                        )}
                        {p.kind === 'planned' && canEdit ? (
                          <button type="button" onClick={() => setPlannedEdit({ id: p.id, name: p.name, role: p.role || '' })}
                            aria-label={`${p.name}, planned ${p.role || 'person'}: edit or link`}
                            title={`${p.name}, ${p.role || 'no role'}. Edit, or link them to a clinician once they start`}
                            className="truncate" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 600, textAlign: 'left', cursor: 'pointer', color: 'var(--g-text-max)', fontStyle: 'italic', textDecoration: 'underline', textDecorationStyle: 'dotted', textUnderlineOffset: 3 }}>
                            {p.name}
                          </button>
                        ) : (
                          <span className="truncate" title={p.role || undefined} style={{ fontWeight: 600, color: 'var(--g-text-max)', fontStyle: p.kind === 'planned' ? 'italic' : 'normal' }}>{p.name}</span>
                        )}
                        <span className="sl-m sl-d" style={{ marginLeft: 'auto', fontSize: 12, flex: 'none' }} title={p.kind === 'planned' ? undefined : p.left ? `${p.sessions} sessions a week until they left` : `${p.sessions} sessions a week on the rota today`}>{p.kind === 'planned' ? '–' : p.sessions}</span>
                      </div>
                      {months.map(mk => {
                        const evs = cellEvents(p.id, mk);
                        const starts = evs.filter(e => e.month === mk);
                        return (
                          <button key={mk} type="button" disabled={!canEdit}
                            onClick={() => canEdit && openEditor(p, mk)}
                            aria-label={`${p.name}, ${monthLabel(mk)} ${mk.slice(0, 4)}${evs.length ? `: ${evs.map(e => eventTitle(e)).join('; ')}` : ''}`}
                            title={evs.map(e => `${eventTitle(e)}${e.note ? ` (${e.note})` : ''}`).join(' · ') || (canEdit ? `Add a change for ${p.name} in ${monthLabel(mk)}` : undefined)}
                            style={{ minHeight: year ? 38 : 44, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: year ? 'center' : 'flex-start', gap: 3, padding: year ? '3px 2px' : '4px 4px 4px 0', overflow: 'hidden', minWidth: 0,
                              background: mk === todayMk ? 'var(--sl-hover)' : 'transparent', border: 0, borderLeft: year ? '1px solid var(--sl-line)' : 0,
                              cursor: canEdit ? 'pointer' : 'default', opacity: gone && perPerson[p.id]?.[mk] === 0 && !starts.length ? 0.4 : 1 }}>
                            {evs.map(e => (
                              <Chip key={e.id} tone={EVENT_TONE[e.type]?.tone || 'mute'}
                                style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', display: 'inline-block', ...(year ? { fontSize: 12, padding: '1px 5px' } : {}) }}>
                                {chipText(e, mk)}
                              </Chip>
                            ))}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
                {shown.length === 0 && (
                  <div className="sl-d" style={{ padding: '28px 12px', textAlign: 'center', fontSize: 14 }}>
                    {people.length === 0
                      ? 'Nobody on the rota matches the roles chosen.'
                      : `No changes are recorded for these months.${canEdit ? ' Add a change, or show everyone and choose a square.' : ''}`}
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: cols, borderTop: '1px solid var(--sl-edge)' }}>
                  <div style={{ position: 'sticky', left: 0, zIndex: 1, background: 'var(--g-panel)', padding: year ? '10px 12px' : '10px 12px 10px 0', fontWeight: 600, color: 'var(--g-text-max)' }}>Total {unit}</div>
                  {months.map(mk => (
                    <div key={mk} className="sl-m" style={{ padding: '10px 4px', textAlign: year ? 'center' : 'left', fontWeight: 700, color: 'var(--g-text-hi)', borderLeft: year ? '1px solid var(--sl-line)' : 0 }}>
                      {monthValue(mk) ?? '–'}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="sl-sb sl-d" style={{ padding: '10px 20px', borderTop: '1px solid var(--sl-line)', fontSize: 13, flexWrap: 'wrap' }}>
              <span className="sl-r" style={{ gap: 6, flexWrap: 'wrap' }}>
                {year && <LineLegend />}
                <Chip tone="ok">Joins</Chip><Chip tone="short">Leaves</Chip><Chip tone="tight">Away</Chip><Chip tone="over">Sessions</Chip>
                <span>{canEdit ? 'Choose a square to add or remove a change.' : 'View only: changes are made by managers and partners.'}</span>
              </span>
              {canEdit && <button type="button" className="sl-link" onClick={() => setAddOpen(true)}>Plan a new starter</button>}
            </div>
          </Panel>

          {/* Changes and absences on one list: what has been recorded, by
              whom, whether it is still to come, and the way to change it. */}
          <div id="absences" style={{ scrollMarginTop: 80 }}>
            <Absences changes={runningChanges} absences={data?.plannedAbsences || []} events={plan.events || []} suggestions={suggestions}
              people={absencePeople} nameOf={nameOfRef} today={today} canEdit={canEdit} monthLabel={monthLabel} navigate={navigate}
              onAdd={addAbsence} onChangeDates={changeAbsenceDates} onDelete={removeBoardAbsence}
              onRemoveEvent={removeEvent} onAcceptSuggestion={(sg) => addEvent(sg, { skipSync: true })} />
          </div>
        </div>

        {/* ── right: the level by month, and the hand-over with Buddy cover ── */}
        <div className={year ? 'sl-grid sl-stack-md' : undefined}
          style={year ? { gridTemplateColumns: 'minmax(0, 1fr)', alignItems: 'start' } : { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <Panel title={year ? 'Where it ends up' : per1000 ? `${measureWord} per 1,000` : `${measureWord} a week`} sub={`Now ${monthValue(todayMk) ?? (per1000 ? '–' : summary.now)}`}
            right={<span title="Per 1,000 divides the sessions by the practice list size: NHS-published monthly sizes where known, the registered size otherwise">
              <Seg small label="Measure" value={per1000 ? 'k' : 'wk'} onChange={(v) => setPer1000(v === 'k')} options={[{ id: 'wk', label: 'A week' }, { id: 'k', label: 'Per 1,000' }]} />
            </span>}>
            <div style={{ padding: '14px 16px 12px' }}>
              {year ? null : months.every(mk => monthValue(mk) == null) ? (
                <div className="sl-d" style={{ padding: '24px 0', fontSize: 14 }}>Per 1,000 needs a list size and none is recorded for this practice yet.</div>
              ) : (
                <div role="img" aria-label={`${per1000 ? 'Sessions per 1,000 patients' : 'Sessions a week'} by month: ${months.map(mk => `${monthLabel(mk)} ${monthValue(mk) ?? 'unknown'}`).join(', ')}`}
                  style={{ display: 'flex', alignItems: 'flex-end', gap: year ? 4 : 10, height: 188 }}>
                  {months.map(mk => {
                    const v = monthValue(mk);
                    const low = dips && totals[mk] === summary.low;
                    return (
                      <div key={mk} title={`${monthLabel(mk)} ${mk.slice(0, 4)}: ${v ?? 'unknown'} ${unit}`} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontSize: 12, color: low ? 'var(--sl-tight-fg)' : 'var(--g-text-soft)' }}>{v ?? '–'}</span>
                        <span style={{ width: '100%', maxWidth: 46, height: Math.max(3, ((v || 0) / barMax) * 140), borderRadius: '6px 6px 2px 2px', background: low ? 'var(--sl-tight)' : 'var(--accent-2)' }} />
                        <span className="sl-d" style={{ fontSize: 12, color: mk === todayMk ? 'var(--g-text-max)' : undefined, fontWeight: mk === todayMk ? 700 : undefined }}>{monthLabel(mk)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: year ? 0 : 14 }}>
                {[
                  ['End of view', monthValue(lastMk), !per1000 && summary.endDelta !== 0 ? `${summary.endDelta > 0 ? '+' : '−'}${Math.abs(summary.endDelta)} on now` : monthLabel(lastMk), summary.endDelta < 0 ? 'var(--sl-short-fg)' : null],
                  ['Low point', monthValue(summary.lowMk), `${monthLabel(summary.lowMk)} ${summary.lowMk.slice(0, 4)}`, dips ? 'var(--sl-tight-fg)' : null],
                  ['Changes', (plan.events || []).length, 'recorded', null],
                ].map(([label, val, note, colour]) => (
                  <div key={label} className="sl-in" style={{ padding: '8px 10px' }}>
                    <div className="sl-d" style={{ fontSize: 12 }}>{label}</div>
                    <div className="sl-h" style={{ fontSize: 20, fontWeight: 500, lineHeight: 1.2, color: colour || 'var(--g-text-max)' }}>{val ?? '–'}</div>
                    <div className="sl-d" style={{ fontSize: 12 }}>{note}</div>
                  </div>
                ))}
              </div>
              <p className="sl-d" style={{ fontSize: 13, margin: '12px 0 0', lineHeight: 1.45 }}>
                Each month is counted as it stands on its last day, and this month as it stands today.
                {!year && <> The day-by-day line is in the{' '}
                  <button type="button" className="sl-link" onClick={() => changeSpan('year')}>year view</button>.</>}
              </p>
            </div>
          </Panel>

        </div>
      </div>

      {goalOpen && (
        <GoalDialog goals={goals} levelOn={levelOn} today={today} fmtDate={fmtDate}
          onClose={() => setGoalOpen(false)}
          onSave={(g) => {
            const was = goals.find(x => x.from === g.from);
            savePlan({ ...plan, goals: withGoal(goals, { ...g, by: whoAmI, at: new Date().toISOString() }) },
              was ? `Sessions goal from ${fmtDate(g.from)} corrected from ${was.sessions} to ${g.sessions} a week in staff changes by ${whoAmI}`
                : `Sessions goal set to ${g.sessions} a week from ${fmtDate(g.from)}${goalNow ? `, after ${goalNow.sessions}` : ''}, in staff changes by ${whoAmI}`);
            setGoalOpen(false); setChartView('goal');
          }}
          onRemove={async (g) => {
            if (!(await confirmDialog({ title: 'Remove this goal?', message: `${g.sessions} sessions a week from ${fmtDate(g.from)}.\n${goals.length > 1 ? 'The months it covered are measured against the goal before it.' : 'The chart goes back to having no goal.'}`, confirmLabel: 'Remove goal', danger: true }))) return;
            const rest = goals.filter(x => x.from !== g.from);
            savePlan({ ...plan, goals: rest }, `Sessions goal of ${g.sessions} a week from ${fmtDate(g.from)} removed in staff changes by ${whoAmI}`);
            if (!rest.length) { setGoalOpen(false); if (chartView === 'goal') setChartView('level'); }
          }} />
      )}
      {/* choose who a new change is for */}
      {pickOpen && (
        <PickPersonDialog people={pickable} onClose={() => setPickOpen(false)}
          onPick={(p) => { setPickOpen(false); openEditor(p, todayMk, today); }}
          onNewPerson={() => { setPickOpen(false); setFromPeople(false); setAddOpen(true); }} />
      )}
      {/* cell editor */}
      {editor && (
        <CellEditor editor={editor} onClose={() => setEditor(null)} onAdd={addEvent} onRemove={removeEvent}
          existing={cellEvents(editor.personRef, editor.month).filter(e => e.month === editor.month)} today={today}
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
          onRemove={() => { removePlannedPerson(plannedEdit.id); setPlannedEdit(null); }}   // the dialog has already asked
          onClose={() => setPlannedEdit(null)} />
      )}
      {addOpen && (
        <AddPersonDialog person={newPerson} onChange={setNewPerson} roleOptions={roleOptions}
          onAdd={addPlannedPerson} onClose={() => { setAddOpen(false); setFromPeople(false); }}
          onBack={fromPeople ? () => { setAddOpen(false); setFromPeople(false); navigate?.('team-people'); } : undefined} />
      )}
    </div>
  );
}
