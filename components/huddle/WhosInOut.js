'use client';
import { useState, useMemo, useRef, useEffect } from 'react';
import { EmptyState } from '@/components/ui';
import { Sq } from '@/components/ui/slate';
import { DAYS, STAFF_GROUPS, matchesStaffMember, toLocalIso, toHuddleDateStr, manualStateFor } from '@/lib/data';
import { getCliniciansForDate, getClinicianLocationsForDate, getClinicianSessionLocations, getSiteColour } from '@/lib/huddle';
import { labelReason } from '@/lib/briefing';
import { canEditPracticeData } from '@/lib/permissions';
import { createClient } from '@/utils/supabase/client';
import { ClinicianDayPanel } from './HuddleShared';
import SidePanel from './SidePanel';
import { Icon, ICONS } from './today/pieces';

// Slot counts for the two sessions, tinted by the site each is worked at.
function SlotChips({ am, pm, amColour, pmColour, amSite, pmSite }) {
  const chip = (n, colour, when, site) => (
    <span title={`${when}: ${n || 0} urgent slot${n === 1 ? '' : 's'}${site ? ` at ${site}` : ''}`}
      style={{ width: 30, height: 19, borderRadius: 5, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: 'var(--g-text-max)', background: `color-mix(in srgb, ${colour} ${n > 0 ? 55 : 22}%, transparent)` }}>
      {n > 0 ? n : '·'}
    </span>
  );
  return (
    <>
      <span className="hidden sm:flex" style={{ flexDirection: 'column', gap: 3 }}>
        {chip(am, amColour, 'Morning', amSite)}
        {chip(pm, pmColour, 'Afternoon', pmSite)}
      </span>
      <span className="sl-d sm:hidden" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
        <b style={{ color: 'var(--g-text-hi)' }}>{am || 0}</b> am · <b style={{ color: 'var(--g-text-hi)' }}>{pm || 0}</b> pm
      </span>
    </>
  );
}

// One person who is in: who they are (opens all their slots for the day)
// and their urgent slots morning and afternoon (opens the urgent ones).
function PersonCard({ name, sub, initials, colour, chips, onOpen, onOpenUrgent, onHide, onMarkOffToday }) {
  const hasActions = !!onMarkOffToday || !!onHide;
  const fade = hasActions ? 'transition-opacity group-hover:opacity-0 group-focus-within:opacity-0' : '';
  return (
    <div className="sl-in sl-r relative group" style={{ padding: '7px 12px', gap: 12 }}>
      <button type="button" onClick={onOpen} disabled={!onOpen} title={onOpen ? `Open ${name}'s slots for the day` : undefined}
        className="sl-r text-left" style={{ flex: 1, minWidth: 0, gap: 12, background: 'none', border: 0, padding: 0, color: 'inherit', cursor: onOpen ? 'pointer' : 'default' }}>
        <Sq colour={colour}>{initials || '?'}</Sq>
        <span style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
          <span className="truncate" style={{ display: 'block', fontWeight: 600, fontSize: 15, color: 'var(--g-text-max)' }}>{name}</span>
          <span className="sl-d truncate" style={{ display: 'block', fontSize: 13 }}>{sub}</span>
        </span>
      </button>
      {chips && (
        <button type="button" onClick={onOpenUrgent} disabled={!onOpenUrgent} aria-label={`${name}: ${chips.am || 0} urgent slots in the morning, ${chips.pm || 0} in the afternoon. Open the breakdown.`}
          className={fade} style={{ background: 'none', border: 0, padding: 0, flex: 'none', cursor: onOpenUrgent ? 'pointer' : 'default' }}>
          <SlotChips {...chips} />
        </button>
      )}
      {hasActions && (
        /* Focus-within as well as hover: hover alone does not exist on a
           phone and cannot be reached by keyboard. */
        <div className="absolute z-10 flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity" style={{ top: '50%', right: 8, transform: 'translateY(-50%)' }}>
          {onMarkOffToday && (
            <button type="button" onClick={onMarkOffToday} title={`Mark ${name} off today`} aria-label={`Mark ${name} off today`}
              className="sl-btn sl-btn-sm" style={{ color: 'var(--sl-tight-fg)' }}>Off today</button>
          )}
          {onHide && (
            <button type="button" onClick={onHide} title={`Hide ${name} from Who's In`} aria-label={`Hide ${name} from Who's In`}
              className="sl-btn sl-btn-sm" style={{ padding: 0, width: 34 }}>✕</button>
          )}
        </div>
      )}
    </div>
  );
}

// Someone who is away: why, and who is covering them if cover is worked out.
function AwayCard({ name, dot, detail, onHide }) {
  return (
    <div className="sl-in relative group" style={{ flex: '1 1 150px', padding: '8px 12px', lineHeight: 1.3, minWidth: 0 }}>
      <span className="sl-r" style={{ gap: 7 }}>
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: dot, flex: 'none' }} />
        <span className="truncate" style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{name}</span>
      </span>
      <span className="sl-d" style={{ fontSize: 13 }}>{detail}</span>
      {onHide && (
        <button type="button" onClick={onHide} title={`Hide ${name} from Who's In`} aria-label={`Hide ${name} from Who's In`}
          className="sl-btn sl-btn-sm absolute opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity" style={{ top: 6, right: 6, padding: 0, width: 28, minHeight: 28 }}>✕</button>
      )}
    </div>
  );
}

// `urgent` is the day's urgent capacity (getHuddleCapacity with the urgent
// filter) and `urgentOverrides` that filter; with them each person carries
// their urgent slots for the morning and the afternoon.
export default function WhosInOut({ data, saveData, huddleData, onNavigate, viewingDate: viewingDateProp, urgent = null, urgentOverrides = null }) {
  const canEdit = canEditPracticeData(data);
  const sites = useMemo(() => data?.roomAllocation?.sites || [], [data?.roomAllocation?.sites]);
  const siteCol = (name) => getSiteColour(name, sites);
  const [showSettings, setShowSettings] = useState(false);
  const [showAbsent, setShowAbsent] = useState(false);
  // Clicking a present person opens their slot breakdown in a SidePanel.
  // Stores the person object (the team-register entry) so we can look up
  // their CSV name via matchesStaffMember on each cap.am.byClinician row.
  const [selectedPerson, setSelectedPerson] = useState(null);
  // "Off today" quick action — when set, opens a small modal asking
  // for an absence reason. Confirming inserts a single-day row into
  // the absences table so the buddy allocator picks them up as
  // absent on the next regen (and the rest of the dashboard reflects
  // the change). Stored as the person object so we can show their
  // name in the modal.
  const [offTodayCandidate, setOffTodayCandidate] = useState(null);
  const ensureArray = (val) => { if (!val) return []; if (Array.isArray(val)) return val; return Object.values(val); };
  const allClinicians = ensureArray(data?.clinicians);

  // The dashboard's data.clinicians is loaded once via SSR and doesn't
  // auto-refresh when the user edits show_whos_in elsewhere (e.g. in
  // QuickSetupTable on the practice page). To stop this widget showing
  // people whose Who's-In has just been turned off, fetch a fresh
  // {id → show_whos_in} map straight from the DB on mount and use it
  // to override the (possibly stale) c.showWhosIn values from `data`.
  const supabaseRef = useRef(null);
  if (!supabaseRef.current && typeof window !== 'undefined') {
    supabaseRef.current = createClient();
  }
  const [freshShowMap, setFreshShowMap] = useState(null);
  useEffect(() => {
    const sb = supabaseRef.current;
    const practiceId = data?._v4?.practiceId;
    if (!sb || !practiceId) return;
    let cancelled = false;
    sb.from('clinicians')
      .select('id, show_whos_in')
      .eq('practice_id', practiceId)
      .then(({ data: rows, error }) => {
        if (cancelled || error || !rows) return;
        const map = {};
        for (const r of rows) map[r.id] = r.show_whos_in !== false;
        setFreshShowMap(map);
      });
    return () => { cancelled = true; };
  }, [data?._v4?.practiceId]);

  const isShowWhosIn = (c) => {
    // Prefer the fresh DB value when we have one; fall back to the
    // dashboard's local state if the fetch hasn't completed yet.
    if (freshShowMap && Object.prototype.hasOwnProperty.call(freshShowMap, c.id)) {
      return freshShowMap[c.id];
    }
    return c.showWhosIn !== false;
  };

  // Stable per viewingDateProp. A bare `new Date()` fallback was a new object
  // every render, so isViewingToday and the memos keyed on vd never memoised.
  const vd = useMemo(() => viewingDateProp || new Date(), [viewingDateProp]);
  const dayIndex = vd.getDay();
  const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayIndex];
  const dateKey = toLocalIso(vd);
  const isViewingToday = useMemo(() => { const n = new Date(); n.setHours(0,0,0,0); const v = new Date(vd); v.setHours(0,0,0,0); return v.getTime() === n.getTime(); }, [vd]);

  // Only show people who are visible, not left, not administrative
  const visibleStaff = allClinicians.filter(c => isShowWhosIn(c) && c.status !== 'left' && c.status !== 'administrative');
  const unconfirmedCount = allClinicians.filter(c => !c.confirmed).length;

  // ── Data sources (all hooks MUST be above any early return) ─────

  // 1. CSV: who has slots on viewed date specifically
  const viewingDateStr = toHuddleDateStr(vd);
  const todayCsvClinicians = useMemo(() => {
    if (!huddleData) return [];
    const displayDate = huddleData.dates?.includes(viewingDateStr) ? viewingDateStr : null;
    if (!displayDate) return [];
    return getCliniciansForDate(huddleData, displayDate);
  }, [huddleData, viewingDateStr]);

  const csvPresentIds = useMemo(() => {
    if (todayCsvClinicians.length === 0) return new Set();
    const matched = new Set();
    allClinicians.forEach(c => {
      if (todayCsvClinicians.some(csvName => matchesStaffMember(csvName, c))) matched.add(c.id);
    });
    return matched;
  }, [allClinicians, todayCsvClinicians]);

  const hasCSV = todayCsvClinicians.length > 0;

  // Location data for this date
  const csvLocationMap = useMemo(() => {
    if (!huddleData) return {};
    const displayDate = huddleData.dates?.includes(viewingDateStr) ? viewingDateStr : null;
    if (!displayDate) return {};
    return getClinicianLocationsForDate(huddleData, displayDate);
  }, [huddleData, viewingDateStr]);

  const csvSessionLocMap = useMemo(() => {
    if (!huddleData) return {};
    const displayDate = huddleData.dates?.includes(viewingDateStr) ? viewingDateStr : null;
    if (!displayDate) return {};
    return getClinicianSessionLocations(huddleData, displayDate);
  }, [huddleData, viewingDateStr]);

  // 2. Planned absences: who is on leave today?
  const absenceMap = useMemo(() => {
    const map = {};
    ensureArray(data.plannedAbsences).forEach(a => {
      if (dateKey >= a.startDate && dateKey <= a.endDate) {
        map[a.clinicianId] = a.reason || 'Leave';
      }
    });
    return map;
  }, [data.plannedAbsences, dateKey]);
  // Absences entered by hand in GPDash (and leaving / long-term periods).
  // These are a person telling us otherwise, so they win over EMIS; only
  // TeamNet leave gives way to an EMIS session. Same rule as Buddy cover.
  const handAway = useMemo(() => {
    const ids = new Set();
    ensureArray(data.plannedAbsences).forEach(a => {
      if (dateKey >= a.startDate && dateKey <= a.endDate && a.source !== 'teamnet' && a.session !== 'am' && a.session !== 'pm') ids.add(a.clinicianId);
    });
    return ids;
  }, [data.plannedAbsences, dateKey]);


  // 4. Rota (fallback when no CSV)
  const rotaScheduled = ensureArray(data.weeklyRota?.[dayName]);

  // ── Categorise (mutually exclusive with early returns) ────────────
  const categories = useMemo(() => {
    const inPractice = [];
    const leaveAbsent = [];
    const dayOff = [];

    visibleStaff.forEach(person => {
      if (person.longTermAbsent || person.status === 'longTermAbsent') {
        leaveAbsent.push({ person, reason: 'Long-term absent' });
        return;
      }
      // 1. A manual change for this person wins.
      const manual = manualStateFor(data, dateKey, dayName, person.id);
      if (manual === 'absent') { leaveAbsent.push({ person, reason: absenceMap[person.id] || 'Absent' }); return; }
      if (manual === 'present') { inPractice.push({ person }); return; }
      if (manual === 'dayoff') { dayOff.push({ person }); return; }
      if (handAway.has(person.id)) {
        leaveAbsent.push({ person, reason: absenceMap[person.id] || 'Absent' });
        return;
      }
      // 2. EMIS leads: a session today means in, even if TeamNet has leave.
      if (hasCSV && csvPresentIds.has(person.id)) {
        inPractice.push({ person });
        return;
      }
      if (absenceMap[person.id]) {
        leaveAbsent.push({ person, reason: absenceMap[person.id] });
        return;
      }
      if (!hasCSV && person.buddyCover && rotaScheduled.includes(person.id)) {
        inPractice.push({ person });
        return;
      }
      dayOff.push({ person });
    });

    return { inPractice, leaveAbsent, dayOff };
  }, [visibleStaff, csvPresentIds, absenceMap, handAway, data, dateKey, dayName, hasCSV, rotaScheduled]);

  // Map person IDs to their CSV location
  const personLocationMap = useMemo(() => {
    const map = {};
    allClinicians.forEach(person => {
      Object.entries(csvLocationMap).forEach(([csvName, loc]) => {
        if (matchesStaffMember(csvName, person)) map[person.id] = loc;
      });
    });
    return map;
  }, [allClinicians, csvLocationMap]);

  const personSessionLocMap = useMemo(() => {
    const map = {};
    allClinicians.forEach(person => {
      Object.entries(csvSessionLocMap).forEach(([csvName, locs]) => {
        if (matchesStaffMember(csvName, person)) map[person.id] = locs;
      });
    });
    return map;
  }, [allClinicians, csvSessionLocMap]);
  // ── How the people who are in are laid out: by site ────────────────
  // Site order comes from data.roomAllocation.sites (the order admins set
  // in Room Settings). Sites only the CSV knows sort after those, by name;
  // people with no site recorded come last. A clinician split across two
  // sites is listed under their morning site.
  const siteOrder = useMemo(() => {
    const map = {};
    sites.forEach((s, i) => { map[s.name] = i; });
    return map;
  }, [sites]);
  const GROUP_RANK = { gp: 0, nursing: 1 };
  const fullName = (p) => (p.title ? `${p.title} ${p.name}` : p.name);
  const slotsOf = (row) => (row ? (row.available || 0) + (row.embargoed || 0) + (row.booked || 0) : 0);
  const urgentRow = (session, person) => (urgent?.[session]?.byClinician || []).find((r) => matchesStaffMember(r.name, person));

  const inCards = categories.inPractice.map(({ person }) => {
    const locs = personSessionLocMap[person.id] || {};
    const fallback = personLocationMap[person.id] || null;
    const amSite = locs.am || fallback, pmSite = locs.pm || fallback;
    const amRow = urgentRow('am', person), pmRow = urgentRow('pm', person);
    return { person, amSite, pmSite, site: amSite || pmSite || null, am: slotsOf(amRow), pm: slotsOf(pmRow), csvUrgent: amRow?.name || pmRow?.name || null };
  });
  const siteRank = (name) => (name ? (siteOrder[name] ?? 100) : 999);
  const siteNames = [...new Set(inCards.map((c) => c.site))].sort((a, b) => siteRank(a) - siteRank(b) || (a || '').localeCompare(b || ''));
  // Urgent slots by the site they are offered at, session by session, so a
  // split day counts its morning at one site and its afternoon at the other.
  const urgentBySite = {};
  ['am', 'pm'].forEach((s) => (urgent?.[s]?.byClinician || []).forEach((r) => { const k = r.location || ''; urgentBySite[k] = (urgentBySite[k] || 0) + slotsOf(r); }));
  const siteGroups = siteNames.map((site) => ({
    site,
    colour: site ? siteCol(site) : null,
    urgent: urgentBySite[site || ''] || 0,
    members: inCards.filter((c) => c.site === site).sort((a, b) =>
      (GROUP_RANK[a.person.group] ?? 2) - (GROUP_RANK[b.person.group] ?? 2) || (b.am + b.pm) - (a.am + a.pm) || (a.person.name || '').localeCompare(b.person.name || '')),
  }));
  // Urgent slots held by a name that is not on the list above: someone
  // hidden from this card, or an EMIS name no clinician record matches.
  const strays = {};
  ['am', 'pm'].forEach((s) => (urgent?.[s]?.byClinician || []).forEach((r) => {
    if (slotsOf(r) === 0 || categories.inPractice.some(({ person }) => matchesStaffMember(r.name, person))) return;
    const known = allClinicians.find((c) => matchesStaffMember(r.name, c));
    const e = strays[r.name] || (strays[r.name] = { csvName: r.name, known, am: 0, pm: 0, amSite: null, pmSite: null });
    e[s] = slotsOf(r); e[`${s}Site`] = r.location || null;
  }));
  const strayList = Object.values(strays).sort((a, b) => (b.am + b.pm) - (a.am + a.pm));

  // Who covers someone who is away, once cover has been worked out for the day.
  const coverEntry = data?.allocationHistory?.[dateKey] || null;
  const awayDetail = (person, reason) => {
    const coverId = coverEntry?.allocations?.[person.id] ?? coverEntry?.dayOffAllocations?.[person.id];
    const coverer = coverId != null ? allClinicians.find((c) => String(c.id) === String(coverId)) : null;
    const cover = coverer ? `${fullName(coverer)} covers` : !person.buddyCover ? 'no cover needed' : coverEntry ? 'no cover set' : null;
    return [reason, cover].filter(Boolean).join(' · ');
  };
  const awayCount = categories.leaveAbsent.length + categories.dayOff.length;

  // ── NOW safe to early return ───────────────────────────────────────
  if (!DAYS.includes(dayName) || allClinicians.length === 0) return null;

  // Drag-drop manual overrides have been removed — clinicians' status
  // (Present / Absent / Day Off) is driven by the rota + CSV. Clicking a
  // present clinician opens their slot breakdown instead.

  // hide/show person: write show_whos_in directly to the clinicians
  // table via the user's authenticated supabase session. The bulk save
  // path (saveData → /api/v4/data) no longer handles clinician field
  // updates — only inserts — to prevent stale state from overwriting
  // recent toggles. The saveData call below stays so the local
  // dashboard state updates optimistically; the direct supabase write
  // is the actual DB persistence. The freshShowMap also gets updated
  // optimistically so visibleStaff / hiddenPeople reflect the change
  // immediately even though they read from the map, not local state.

  const hidePerson = (id) => {
    if (!canEdit) return;
    const updated = allClinicians.map(c => c.id === id ? { ...c, showWhosIn: false } : c);
    saveData({ ...data, clinicians: updated }, false);
    setFreshShowMap(prev => ({ ...(prev || {}), [id]: false }));
    const sb = supabaseRef.current;
    if (sb) {
      sb.from('clinicians').update({ show_whos_in: false }).eq('id', id).then(({ error }) => {
        if (error) console.error('hidePerson DB write failed', error);
      });
    }
  };

  const showPerson = (id) => {
    if (!canEdit) return;
    const updated = allClinicians.map(c => c.id === id ? { ...c, showWhosIn: true } : c);
    saveData({ ...data, clinicians: updated }, false);
    setFreshShowMap(prev => ({ ...(prev || {}), [id]: true }));
    const sb = supabaseRef.current;
    if (sb) {
      sb.from('clinicians').update({ show_whos_in: true }).eq('id', id).then(({ error }) => {
        if (error) console.error('showPerson DB write failed', error);
      });
    }
  };

  const hiddenPeople = allClinicians.filter(c => !isShowWhosIn(c) && c.status !== 'left' && c.status !== 'administrative');

  // Persist a single-day absence for the candidate clinician. Reason
  // comes from the modal's dropdown; notes are optional and stored
  // free-text (no health data per the absences table convention).
  // Writes directly via the supabase client — same RLS-gated path the
  // rest of v4 uses. After a successful write we refresh the page so
  // the buddy allocator + Who's In widget pick the new absence up;
  // optimistic local update would be nicer but the absence-driven
  // recalc lives in a server-rendered tree above this component.
  const markOffToday = async (personId, reason, notes) => {
    const sb = supabaseRef.current;
    if (!sb) return { error: 'No supabase client' };
    const today = toLocalIso(new Date());
    const { error } = await sb.from('absences').insert({
      clinician_id: personId,
      start_date: today,
      end_date: today,
      reason,
      notes: notes || null,
    });
    if (error) return { error: error.message };
    // Trigger a server re-render so the absence flows back into data
    // (planned absences, who's-in classification, buddy regeneration
    // if the dashboard auto-regens on absence changes).
    // Someone in buddy cover going off changes who covers whom, so land on
    // Buddy cover, where that is checked and adjusted. Anyone else: stay.
    if (typeof window !== 'undefined') {
      const person = ensureArray(data.clinicians).find((c) => c.id === personId);
      const slug = data?._v4?.practiceSlug;
      if (person?.buddyCover && slug) window.location.assign(`/p/${slug}?section=buddy-cover`);
      else window.location.reload();
    }
    return { ok: true };
  };
  const cog = (
    <button type="button" onClick={() => setShowSettings(true)} title="Who's in settings" aria-label="Who's in settings"
      className="sl-btn sl-btn-sm" style={{ padding: 0, width: 34 }}><Icon d={ICONS.cog} size={16} /></button>
  );

  return (
    <section className="sl-panel" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="sl-head">
        <span className="sl-r" style={{ alignItems: 'baseline', flexWrap: 'wrap', gap: '0 10px' }}>
          <h2 className="sl-title">{isViewingToday ? "Who's in today" : `Who's in, ${vd.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`}</h2>
          <span className="sl-d">{categories.inPractice.length} in · {awayCount} away</span>
        </span>
        <span className="sl-r">
          {urgent && <span className="sl-d hidden sm:inline" style={{ fontSize: 12 }}>top chip am, bottom chip pm</span>}
          {cog}
        </span>
      </div>

      <div style={{ padding: '12px 18px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Unconfirmed staff from an upload. A real link: Team, People is
            a different route. */}
        {unconfirmedCount > 0 && (
          <div className="sl-r" style={{ padding: '8px 12px', borderRadius: 10, background: 'var(--sl-tight-soft)', color: 'var(--sl-tight-fg)' }}>
            <span aria-hidden="true" className="animate-pulse" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--sl-tight)', flex: 'none' }} />
            <span style={{ flex: 1 }}>{unconfirmedCount} unconfirmed from CSV</span>
            {data?._v4?.practiceSlug && <a href={`/p/${data._v4.practiceSlug}?section=team-people`} className="sl-link" style={{ color: 'inherit', fontWeight: 600 }}>Review</a>}
          </div>
        )}

        {categories.inPractice.length === 0 && <p className="sl-d" style={{ margin: 0 }}>Nobody is recorded as in{hasCSV ? '' : ': there is no EMIS data for this date and nobody is on the rota'}.</p>}

        {siteGroups.map((g) => (
          <div key={g.site || 'none'} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="sl-sb">
              <span className="sl-r" style={{ gap: 8 }}>
                <span aria-hidden="true" style={{ width: 4, height: 16, borderRadius: 2, background: g.colour || 'var(--g-text-mid)' }} />
                <span className="sl-k" style={g.colour ? { color: `color-mix(in srgb, ${g.colour} 70%, var(--g-text-max))` } : undefined}>{g.site || (hasCSV ? 'Site not recorded' : 'On the rota')}</span>
                <span className="sl-d" style={{ fontSize: 12 }}>{g.members.length}</span>
              </span>
              {urgent && g.site && <span className="sl-d" style={{ fontSize: 12 }}>{g.urgent} urgent slot{g.urgent === 1 ? '' : 's'}</span>}
            </div>
            <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))', gap: 8 }}>
              {g.members.map((m) => (
                <PersonCard key={m.person.id} name={fullName(m.person)} sub={m.person.role || 'Staff'} initials={m.person.initials} colour={g.colour}
                  chips={urgent ? { am: m.am, pm: m.pm, amSite: m.amSite, pmSite: m.pmSite, amColour: siteCol(m.amSite), pmColour: siteCol(m.pmSite) } : null}
                  onOpen={() => setSelectedPerson({ person: m.person, accent: g.colour || '#64748b' })}
                  onOpenUrgent={m.csvUrgent ? () => setSelectedPerson({ person: m.person, accent: g.colour || '#64748b', csvName: m.csvUrgent, urgentOnly: true }) : null}
                  onHide={canEdit ? () => hidePerson(m.person.id) : null}
                  onMarkOffToday={canEdit ? () => setOffTodayCandidate(m.person) : null} />
              ))}
            </div>
          </div>
        ))}

        {strayList.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="sl-sb">
              <span className="sl-r" style={{ gap: 8 }}>
                <span aria-hidden="true" style={{ width: 4, height: 16, borderRadius: 2, background: 'var(--g-text-mid)' }} />
                <span className="sl-k">Urgent slots, not on this list</span>
              </span>
            </div>
            <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(240px, 100%), 1fr))', gap: 8 }}>
              {strayList.map((s) => (
                <PersonCard key={s.csvName} name={s.known ? fullName(s.known) : s.csvName} sub={s.known ? (s.known.role || 'Hidden from this card') : 'EMIS name, no clinician record'}
                  initials={s.known?.initials || (s.csvName || '').split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2)}
                  chips={{ am: s.am, pm: s.pm, amSite: s.amSite, pmSite: s.pmSite, amColour: siteCol(s.amSite), pmColour: siteCol(s.pmSite) }}
                  onOpen={() => setSelectedPerson({ person: s.known || { name: s.csvName }, accent: '#64748b', csvName: s.csvName, urgentOnly: true })}
                  onOpenUrgent={() => setSelectedPerson({ person: s.known || { name: s.csvName }, accent: '#64748b', csvName: s.csvName, urgentOnly: true })} />
              ))}
            </div>
          </div>
        )}

        {/* Away: absences always, days off behind their count. */}
        {awayCount > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 10, borderTop: '1px solid var(--sl-line)' }}>
            <div className="sl-sb">
              <span className="sl-k">Away, with buddy cover</span>
              {onNavigate && <button type="button" className="sl-link" onClick={() => onNavigate('buddy-cover')}>Buddy cover</button>}
            </div>
            {categories.leaveAbsent.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {categories.leaveAbsent.map((e) => (
                  <AwayCard key={e.person.id} name={fullName(e.person)} dot="var(--sl-short)" detail={awayDetail(e.person, labelReason(e.reason))} onHide={canEdit ? () => hidePerson(e.person.id) : null} />
                ))}
              </div>
            )}
            {categories.dayOff.length > 0 && (
              <>
                <button type="button" onClick={() => setShowAbsent(!showAbsent)} aria-expanded={showAbsent} className="sl-r sl-d text-left" style={{ gap: 7, background: 'none', border: 0, padding: 0, minHeight: 28, cursor: 'pointer', fontSize: 13 }}>
                  <span aria-hidden="true" className={`transition-transform ${showAbsent ? 'rotate-90' : ''}`} style={{ fontSize: 10 }}>▶</span>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--sl-tight)' }} />
                  {categories.dayOff.length} on a day off
                </button>
                {showAbsent && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {categories.dayOff.map((e) => (
                      <AwayCard key={e.person.id} name={fullName(e.person)} dot="var(--sl-tight)" detail={awayDetail(e.person, 'Day off')} onHide={canEdit ? () => hidePerson(e.person.id) : null} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Settings — unified right-side panel */}
      <SidePanel
        open={showSettings}
        onClose={() => setShowSettings(false)}
        title="Who's In settings"
        subtitle="Hide / show people on this card"
        accent="#06b6d4"
        width="md"
      >
        {hiddenPeople.length > 0 && (
          <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-2">Hidden — click to restore</div>
            <div className="space-y-1">
              {hiddenPeople.map(c => (
                <button key={c.id} onClick={() => showPerson(c.id)}
                  className="w-full text-left px-3 py-1.5 rounded-lg text-sm text-slate-400 hover:text-emerald-400 transition-colors flex items-center justify-between" style={{background:"var(--surface-2)",border:"1px solid var(--border)"}}>
                  <span>{c.name}</span><span className="text-sm text-slate-400">restore</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {Object.entries(STAFF_GROUPS).map(([groupKey, groupInfo]) => {
          const groupPeople = allClinicians.filter(c => c.group === groupKey && c.status !== 'left' && c.status !== 'administrative');
          if (groupPeople.length === 0) return null;
          return (
            <div key={groupKey} className="px-4 py-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
              <div className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-2">{groupInfo.label}</div>
              <div className="space-y-1">
                {groupPeople.map(c => (
                  <button key={c.id} onClick={() => isShowWhosIn(c) ? hidePerson(c.id) : showPerson(c.id)}
                    className="w-full text-left px-3 py-1.5 rounded-lg text-sm transition-colors flex items-center justify-between" style={{background: isShowWhosIn(c) ? 'rgba(16,185,129,0.15)' : 'rgba(255,255,255,0.04)', border: isShowWhosIn(c) ? '1px solid rgba(16,185,129,0.2)' : '1px solid var(--border)', color: isShowWhosIn(c) ? 'var(--c-green-2)' : 'var(--meta)'}}>
                    <span>{c.name}</span><span className="text-sm opacity-60">{c.role}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </SidePanel>

      {/* Slot breakdown. From a person's name it is everything they have
          that day; from their chips it is the urgent slots only, matching
          the counts just clicked. */}
      {selectedPerson && (() => {
        const csvName = selectedPerson.csvName || todayCsvClinicians.find(n => matchesStaffMember(n, selectedPerson.person));
        if (!csvName) return (
          <SidePanel open={true} onClose={() => setSelectedPerson(null)} title={selectedPerson.person.name} accent={selectedPerson.accent}>
            <EmptyState compact title="No slot data" description="No CSV slot data found for this person on this date." />
          </SidePanel>
        );
        return (
          <ClinicianDayPanel
            clinicianName={csvName}
            dateStr={viewingDateStr}
            huddleData={huddleData}
            huddleSettings={data?.huddleSettings}
            overrides={selectedPerson.urgentOnly ? (urgentOverrides || null) : null}
            teamClinicians={allClinicians}
            onClose={() => setSelectedPerson(null)}
            accent={selectedPerson.accent}
          />
        );
      })()}

      {offTodayCandidate && (
        <OffTodayModal
          person={offTodayCandidate}
          onClose={() => setOffTodayCandidate(null)}
          onConfirm={(reason, notes) => markOffToday(offTodayCandidate.id, reason, notes)}
        />
      )}
    </section>
  );
}


// Quick "off today" modal — single-day absence for a clinician the
// user just learned isn't coming in. Reason is a controlled enum
// (matches absences.reason type); notes are optional and free-text.
// On confirm we insert the absence and reload so the rest of the
// dashboard picks up the change.
function OffTodayModal({ person, onClose, onConfirm }) {
  const [reason, setReason] = useState('unwell');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const REASONS = [
    { value: 'unwell', label: 'Unwell' },
    { value: 'annual_leave', label: 'Annual leave' },
    { value: 'training', label: 'Training' },
    { value: 'study_leave', label: 'Study leave' },
    { value: 'parental_leave', label: 'Parental leave' },
    { value: 'compassionate', label: 'Compassionate' },
    { value: 'other', label: 'Other' },
  ];

  const handle = async () => {
    setBusy(true);
    setErr('');
    const res = await onConfirm(reason, notes.trim() || null);
    if (res?.error) {
      setErr(res.error);
      setBusy(false);
    }
    // On success the parent reloads — no need to clean up here.
  };

  return (
    <div
      onClick={busy ? undefined : onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 100,
        background: 'rgba(0,0,0,0.6)',
        backdropFilter: 'blur(2px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--surface-solid)',
          border: '1px solid var(--border-2)',
          borderRadius: 'var(--r-lg)',
          padding: 24,
          maxWidth: 420,
          width: '100%',
          boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{ fontFamily: "var(--font-heading)", fontSize: 18, fontWeight: 600, color: 'var(--text-1)', marginBottom: 4 }}>
          Mark off today
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 16 }}>
          {person.title ? `${person.title} ` : ''}{person.name} won&apos;t be in today.
          {person.buddyCover ? ' This is saved as an absence, and you are taken to Buddy cover to check who picks up their results.' : ' This is saved as an absence for today.'}
        </div>

        <label style={{ display: 'block', fontSize: 11, color: 'var(--meta)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Reason</label>
        <select
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
          style={{
            width: '100%', padding: '8px 10px', marginBottom: 14,
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--r-sm)',
            color: 'var(--text-1)',
            fontSize: 14,
          }}
        >
          {REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>

        <label style={{ display: 'block', fontSize: 11, color: 'var(--meta)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Notes (optional)</label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={busy}
          rows={2}
          placeholder="e.g. covering urgent home visit instead"
          style={{
            width: '100%', padding: '8px 10px', marginBottom: 16,
            background: 'var(--surface-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--r-sm)',
            color: 'var(--text-1)',
            fontSize: 14,
            resize: 'vertical',
            fontFamily: 'inherit',
          }}
        />

        {err && (
          <div style={{ fontSize: 12, color: 'var(--c-red)', marginBottom: 12 }}>
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            style={{
              padding: '8px 14px',
              background: 'transparent',
              border: '1px solid var(--border-2)',
              borderRadius: 'var(--r-sm)',
              color: 'var(--text-3)',
              fontSize: 13,
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handle}
            disabled={busy}
            style={{
              padding: '8px 14px',
              background: busy ? 'rgba(245, 158, 11, 0.3)' : '#f59e0b',
              border: 'none',
              borderRadius: 'var(--r-sm)',
              color: 'var(--g-text-max)',
              fontSize: 13,
              fontWeight: 500,
              cursor: busy ? 'wait' : 'pointer',
            }}
          >
            {busy ? 'Saving…' : 'Mark off today'}
          </button>
        </div>
      </div>
    </div>
  );
}
