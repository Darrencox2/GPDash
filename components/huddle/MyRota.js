'use client';
import { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { getHuddleCapacity, getDutyDoctor, getSiteColour } from '@/lib/huddle';
import { matchesStaffMember, DAYS, getWeekStart, toLocalIso, toHuddleDateStr } from '@/lib/data';
import { predictDemand } from '@/lib/demandPredictor';
import { canEditRotaNote } from '@/lib/permissions';
import { PageTop, Panel, Seg } from '@/components/ui/slate';
import { confirmDialog } from '@/components/ui';
import PersonPicker from './rota/PersonPicker';
import DayDetail from './rota/DayDetail';
import { rotaHeadline, whereLine, detailLine, cornerNote, monthSummary, personName, siteChipStyle } from './rota/helpers';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const fromIso = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
// House style: "Wed 16 Dec", never "Wed, 16 Dec".
const dayLabel = (date) => date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const Chevron = ({ d }) => <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
// How many covering cards show before the rest fold away.
const COVER_SHOWN = 3;

// "am Winscombe" / "pm off", tinted in the colour of the site worked.
// `tight` is for the month grid, where a phone has room for an initial only.
function SessionChip({ s, isIn, loc, colour, tight = false }) {
  const where = isIn ? (loc || 'in') : 'off';
  return (
    <span className={`truncate ${tight ? 'px-1 sm:px-1.5' : 'px-1.5'}`} title={`${s} ${where}`} style={{ maxWidth: '100%', borderRadius: 5, paddingTop: 2, paddingBottom: 2, fontSize: 12, ...siteChipStyle(isIn ? colour : null) }}>
      {s} {tight && isIn && loc ? <><span className="sm:hidden">{loc.charAt(0)}</span><span className="hidden sm:inline">{loc}</span></> : where}
    </span>
  );
}

export default function MyRota({ data, saveData, huddleData, setActiveSection, requestedInitials }) {
  const sites = data?.roomAllocation?.sites || [];
  const siteCol = (name) => getSiteColour(name, sites);
  const clinicians = useMemo(() => {
    if (!data?.clinicians) return [];
    const list = Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians);
    return list.filter(c => c.status !== 'left' && c.status !== 'administrative').sort((a, b) => a.name.localeCompare(b.name));
  }, [data?.clinicians]);

  const [pickedId, setPickedId] = useState(null);
  const [calMonth, setCalMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [isMobile, setIsMobile] = useState(false);
  const [viewPref, setViewPref] = useState(null); // 'month' | 'week' once the user chooses
  const [expandedDay, setExpandedDay] = useState(null); // isoKey of the day shown in full
  const [editingNote, setEditingNote] = useState(null); // isoKey being edited
  const [noteDraft, setNoteDraft] = useState('');
  const [feedOpen, setFeedOpen] = useState(false);
  const [allCovers, setAllCovers] = useState(false);
  const [rowH, setRowH] = useState(null); // month row height, measured to fit the screen
  const scrollToDay = useRef(false);
  const gridRef = useRef(null);
  const feedRef = useRef(null);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  // A phone opens on the week list, a desk on the month; either can switch.
  const view = viewPref || (isMobile ? 'week' : 'month');

  // Whose rota, in order:
  //   1. The person chosen here (the picker, the URL hash #rota-XX, or the
  //      command palette): always wins
  //   2. The clinician linked to the signed-in user's account
  //      (data._v4.linkedClinicianId)
  //   3. First clinician alphabetically: last resort, so the page still
  //      shows something for a user who is not a clinician
  const linkedId = data?._v4?.linkedClinicianId;
  const selected = clinicians.find(c => c.id === pickedId)
    || (linkedId ? clinicians.find(c => c.id === linkedId) : null)
    || clinicians[0] || null;
  const selectedId = selected?.id ?? null;

  // #rota-XX deep link. Read once the clinicians are known; after that the
  // user's own choice stands.
  useEffect(() => {
    if (clinicians.length === 0) return;
    const hash = window.location.hash;
    if (hash.startsWith('#rota-')) {
      const init = hash.slice(6).toUpperCase();
      const m = clinicians.find(c => c.initials === init);
      if (m) setPickedId(m.id);
    }
  }, [clinicians]);

  const select = useCallback((c) => {
    setPickedId(c.id);
    setExpandedDay(null); setEditingNote(null); setNoteDraft('');
    window.location.hash = `rota-${c.initials}`;
  }, []);
  // The ⌘K palette picks a clinician by initials, whether or not this page
  // was already open.
  useEffect(() => {
    if (!requestedInitials?.initials) return;
    const m = clinicians.find(c => c.initials === requestedInitials.initials);
    if (m) select(m);
  }, [requestedInitials, clinicians, select]);

  // Calendar subscription: personal ICS feed for the selected clinician.
  // The endpoint enforces who may fetch the link (self, or owner/admin).
  const [calFeed, setCalFeed] = useState(null); // { url, webcal } | 'loading' | 'denied' | 'error:..'
  const [calCopied, setCalCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  useEffect(() => { setCalFeed(null); setCalCopied(false); setCopyError(false); setFeedOpen(false); setAllCovers(false); }, [selectedId]);
  const fetchCalFeed = async () => {
    const practiceId = data?._v4?.practiceId;
    if (!practiceId || !selected) { setCalFeed('error:no practice'); return; }
    setCalFeed('loading');
    try {
      const res = await fetch(`/api/v4/calendar-token?practice=${encodeURIComponent(practiceId)}&clinician=${encodeURIComponent(selected.id)}`);
      if (res.status === 403) { setCalFeed('denied'); return; }
      if (!res.ok) { setCalFeed(`error:${res.status}`); return; }
      setCalFeed(await res.json());
    } catch { setCalFeed('error:network'); }
  };
  const toggleFeed = () => {
    const next = !feedOpen;
    setFeedOpen(next);
    if (next && (!calFeed || (typeof calFeed === 'string' && calFeed.startsWith('error:')))) fetchCalFeed();
  };
  // The panel opens in the side column, which sits below the rota on a
  // narrow screen: bring it into view so the button visibly did something.
  useEffect(() => {
    if (feedOpen) feedRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [feedOpen]);
  const copyCalFeed = async () => {
    if (!calFeed?.url) return;
    try { await navigator.clipboard.writeText(calFeed.url); setCopyError(false); setCalCopied(true); setTimeout(() => setCalCopied(false), 2500); }
    catch { setCopyError(true); }
  };

  // Permission: can the current user edit rota notes for this clinician?
  // Admins/owners can edit anyone's. Users can only edit their own (i.e.,
  // the clinician linked to their auth user).
  const canEditNotes = canEditRotaNote(data, selectedId);
  const hs = useMemo(() => data?.huddleSettings || {}, [data?.huddleSettings]);
  const dutySlots = hs?.dutyDoctorSlot;
  const hasDuty = dutySlots && (!Array.isArray(dutySlots) || dutySlots.length > 0);
  const todayIso = toLocalIso(new Date());
  // A date is "past" if before today, or if it's today and time is 5pm or later
  const isPastDay = (date) => {
    const d = new Date(date); d.setHours(0,0,0,0);
    const t = new Date(); t.setHours(0,0,0,0);
    if (d.getTime() < t.getTime()) return true;
    if (d.getTime() === t.getTime() && new Date().getHours() >= 17) return true;
    return false;
  };

  // Get day data for a clinician on a specific date
  const getDayData = useCallback((dateObj, dateStr, isoKey) => {
    if (!selected || !huddleData) return null;
    const pred = predictDemand(dateObj, null);
    if (pred?.isBankHoliday) return { isBH: true };
    if (!huddleData.dates?.includes(dateStr)) return null;
    const cap = getHuddleCapacity(huddleData, dateStr, hs);
    if (!cap) return null;
    const am = cap.am?.byClinician?.find(c => matchesStaffMember(c.name, selected));
    const pm = cap.pm?.byClinician?.find(c => matchesStaffMember(c.name, selected));
    const amIn = am && (am.available > 0 || am.embargoed > 0 || am.booked > 0);
    const pmIn = pm && (pm.available > 0 || pm.embargoed > 0 || pm.booked > 0);
    const amDuty = hasDuty ? getDutyDoctor(huddleData, dateStr, 'am', dutySlots, clinicians) : null;
    const pmDuty = hasDuty ? getDutyDoctor(huddleData, dateStr, 'pm', dutySlots, clinicians) : null;
    const absence = (data.plannedAbsences || []).find(a => a.clinicianId === selected.id && isoKey >= a.startDate && isoKey <= a.endDate);
    const alloc = data.allocationHistory?.[isoKey];
    const covers = [];
    if (alloc) {
      // Coerce IDs: numeric → number (v3 legacy), UUID → string (v4)
      const coerceId = (id) => /^\d+$/.test(String(id)) ? parseInt(id) : String(id);
      Object.entries(alloc.allocations || {}).forEach(([aid, bid]) => { if (coerceId(bid) === selected.id) { const c = clinicians.find(cl => coerceId(cl.id) === coerceId(aid)); if (c) covers.push({ ...c, coverType: 'fileAction' }); } });
      Object.entries(alloc.dayOffAllocations || {}).forEach(([did, bid]) => { if (coerceId(bid) === selected.id) { const c = clinicians.find(cl => coerceId(cl.id) === coerceId(did)); if (c) covers.push({ ...c, coverType: 'viewOnly' }); } });
    }
    // The same three counts that decide "in", kept so the page can show them.
    const slots = (x) => x ? { available: x.available || 0, embargoed: x.embargoed || 0, booked: x.booked || 0, total: (x.available || 0) + (x.embargoed || 0) + (x.booked || 0) } : null;
    return { amIn, pmIn, amLoc: am?.location, pmLoc: pm?.location, amDuty: amDuty && matchesStaffMember(amDuty.name, selected), pmDuty: pmDuty && matchesStaffMember(pmDuty.name, selected), absence: absence?.reason, covers, amSlots: slots(am), pmSlots: slots(pm) };
  }, [selected, huddleData, hs, hasDuty, dutySlots, clinicians, data?.plannedAbsences, data?.allocationHistory]);

  const mkDay = useCallback((dt, extra) => {
    const isoKey = toLocalIso(dt), dateStr = toHuddleDateStr(dt);
    return { date: dt, dateStr, isoKey, dayNum: dt.getDate(), dd: getDayData(dt, dateStr, isoKey), ...extra };
  }, [getDayData]);

  // ═══ Per-day detail: who is duty doctor and duty support, per session ═══
  // Mirrors the Today page exactly: uses the urgent slot filter for duty
  // support detection.
  const computeDayDetail = useCallback((date) => {
    if (!selected || !huddleData) return null;
    const urgOv = hs?.savedSlotFilters?.urgent || null;
    const dateStr = toHuddleDateStr(date);
    if (!huddleData.dates?.includes(dateStr)) return null;
    // Full capacity (for the selected clinician's location and presence)
    const fullCap = getHuddleCapacity(huddleData, dateStr, hs);
    // Urgent capacity (for duty doctor/support detection, same as Today)
    const urgentCap = getHuddleCapacity(huddleData, dateStr, hs, urgOv);
    if (!fullCap || !urgentCap) return null;

    const compute = (session) => {
      const fullSession = fullCap[session];
      const me = fullSession?.byClinician?.find(c => matchesStaffMember(c.name, selected));
      const myIn = me && (me.available > 0 || me.embargoed > 0 || me.booked > 0);
      const myLoc = me?.location;

      const urgentSession = urgentCap[session];
      const allClinicians = (urgentSession?.byClinician || [])
        .map(c => {
          const matched = clinicians.find(tc => matchesStaffMember(c.name, tc));
          return { ...c, displayName: matched?.name || c.name, role: matched?.role || '', initials: matched?.initials, title: matched?.title, group: matched?.group, total: (c.available || 0) + (c.embargoed || 0) + (c.booked || 0) };
        })
        .filter(c => c.total > 0);

      // Duty doctor: same call as the Today page (uses dutySlots, not urgOv)
      const dd = hasDuty ? getDutyDoctor(huddleData, dateStr, session, dutySlots, clinicians) : null;
      let dutyDoc = null;
      if (dd) {
        const matchedDD = clinicians.find(c => matchesStaffMember(dd.name, c));
        if (matchedDD) dutyDoc = { name: matchedDD.name, initials: matchedDD.initials, title: matchedDD.title, group: matchedDD.group, location: dd.location };
      }
      // Filter the duty doctor out, then find duty support: exact same logic as Today
      const cliniciansAfterDuty = dutyDoc ? allClinicians.filter(c => !matchesStaffMember(c.name, { name: dutyDoc.name, aliases: [] })) : allClinicians;
      const supportCandidates = cliniciansAfterDuty.filter(c => !c.displayName?.toLowerCase().includes('balson'));
      const sortedSupport = [...supportCandidates].sort((a, b) => b.total - a.total);
      const topSupport = sortedSupport[0] || null;
      const runnerUp = sortedSupport[1] || null;
      const dutySupportClin = topSupport && topSupport.total >= 5 && topSupport.total >= ((runnerUp?.total || 0) + 2) ? topSupport : null;
      let support = null;
      if (dutySupportClin) support = { name: dutySupportClin.displayName, initials: dutySupportClin.initials, title: dutySupportClin.title, group: dutySupportClin.group, location: dutySupportClin.location };

      const isMeDuty = !!(dutyDoc && matchesStaffMember(dutyDoc.name, selected));
      const isMeSupport = !!(support && matchesStaffMember(support.name, selected));
      return { myIn, myLoc, dutyDoc, support, isMeDuty, isMeSupport };
    };

    return { am: compute('am'), pm: compute('pm') };
  }, [selected, huddleData, hs, dutySlots, hasDuty, clinicians]);

  // ═══ Next working day: the sentence the page opens with ═══
  const nextDay = useMemo(() => {
    if (!selected || !huddleData) return null;
    // Scan up to 14 days forward from today
    const today = new Date(); today.setHours(0, 0, 0, 0);
    for (let i = 0; i < 14; i++) {
      const d = new Date(today); d.setDate(d.getDate() + i);
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      const detail = computeDayDetail(d);
      if (!detail || (!detail.am.myIn && !detail.pm.myIn)) continue;
      const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
      return { ...detail, date: d, isToday: i === 0, isTomorrow: d.toDateString() === tomorrow.toDateString() };
    }
    return { noWorkingDay: true };
  }, [selected, huddleData, computeDayDetail]);

  // ═══ Month: Monday-to-Friday rows covering the month shown ═══
  const monthWeeks = useMemo(() => {
    const year = calMonth.getFullYear(), month = calMonth.getMonth();
    const last = new Date(year, month + 1, 0);
    const weeks = [];
    for (let ws = getWeekStart(new Date(year, month, 1)); ws <= last; ws = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + 7)) {
      const row = [];
      for (let d = 0; d < 5; d++) {
        const dt = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + d);
        const inMonth = dt.getMonth() === month;
        row.push(inMonth ? mkDay(dt, { inMonth }) : { date: dt, isoKey: toLocalIso(dt), dayNum: dt.getDate(), inMonth, dd: null });
      }
      if (row.some(x => x.inMonth)) weeks.push(row);
    }
    return weeks;
  }, [calMonth, mkDay]);
  const monthDays = useMemo(() => monthWeeks.flat().filter(d => d.inMonth), [monthWeeks]);

  // Size the month so the whole of it fits the screen: the rows share the
  // height left under the grid's top edge, within sensible limits. Measured
  // after every render (the headline can wrap) and on resize.
  const weekCount = monthWeeks.length;
  const fitMonth = useCallback(() => {
    const el = gridRef.current;
    if (!el) return;
    let top = el.getBoundingClientRect().top;
    for (let p = el.parentElement; p; p = p.parentElement) top += p.scrollTop;
    const zoom = el.currentCSSZoom || 1;
    const room = (window.innerHeight - top) / zoom - 26;
    setRowH(Math.max(84, Math.min(148, Math.floor(room / weekCount))));
  }, [weekCount]);
  useLayoutEffect(() => { if (view === 'month') fitMonth(); });
  useEffect(() => {
    window.addEventListener('resize', fitMonth);
    return () => window.removeEventListener('resize', fitMonth);
  }, [fitMonth]);

  const calLabel = calMonth.toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  const navMonth = (dir) => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + dir, 1));
  const goThisMonth = () => { const d = new Date(); setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1)); };
  const isThisMonth = calMonth.getMonth() === new Date().getMonth() && calMonth.getFullYear() === new Date().getFullYear();

  // ═══ Week view: four weeks from this one ═══
  const fourWeeks = useMemo(() => {
    if (view !== 'week') return [];
    const ws = getWeekStart(new Date());
    return [0, 1, 2, 3].map(w => DAYS.map((_, d) => mkDay(new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + w * 7 + d))));
  }, [view, mkDay]);

  // ═══ "This week" panel: the working week in hand (next week at a weekend) ═══
  const thisWeek = useMemo(() => {
    const now = new Date();
    const weekend = now.getDay() === 0 || now.getDay() === 6;
    const ws = getWeekStart(now);
    if (weekend) ws.setDate(ws.getDate() + 7);
    return { title: weekend ? 'Next week' : 'This week', days: DAYS.map((_, d) => { const day = mkDay(new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + d)); return { ...day, detail: day.dd && !day.dd.isBH ? computeDayDetail(day.date) : null }; }) };
  }, [mkDay, computeDayDetail]);

  // ═══ The day opened in full ═══
  const openDay = useMemo(() => {
    if (!expandedDay) return null;
    const day = mkDay(fromIso(expandedDay));
    return { ...day, detail: day.dd && !day.dd.isBH ? computeDayDetail(day.date) : null };
  }, [expandedDay, mkDay, computeDayDetail]);

  // ═══ Note helpers ═══
  const myNotes = useMemo(() => (selected ? data?.rotaNotes?.[selected.id] || {} : {}), [selected, data?.rotaNotes]);
  const getNote = (isoKey) => myNotes[isoKey] || '';
  const saveNote = async (isoKey, text) => {
    if (!selected || !saveData) return;
    if (!canEditNotes) return;  // user can only edit notes for their own clinician
    if (!text.trim() && getNote(isoKey) && !(await confirmDialog({ title: 'Delete this note?', message: `The note for ${dayLabel(fromIso(isoKey))} will be removed: "${getNote(isoKey)}"`, confirmLabel: 'Delete note', danger: true }))) return;
    const allNotes = data?.rotaNotes || {};
    const mine = { ...(allNotes[selected.id] || {}) };
    if (text.trim()) mine[isoKey] = text.trim();
    else delete mine[isoKey];
    saveData({ ...data, rotaNotes: { ...allNotes, [selected.id]: mine } });
    setEditingNote(null);
    setNoteDraft('');
  };
  const toggleDay = (isoKey) => { setEditingNote(null); setNoteDraft(''); setExpandedDay(expandedDay === isoKey ? null : isoKey); };
  // Open a day from the side panels: bring it into the view on the left.
  const revealDay = (isoKey, edit) => {
    const d = fromIso(isoKey);
    setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    if (view === 'week' && !fourWeeks.flat().some(x => x.isoKey === isoKey)) setViewPref('month');
    setExpandedDay(isoKey);
    if (edit && canEditNotes) { setEditingNote(isoKey); setNoteDraft(getNote(isoKey)); } else { setEditingNote(null); setNoteDraft(''); }
    scrollToDay.current = true;
  };
  useEffect(() => {
    if (!scrollToDay.current || !expandedDay) return;
    scrollToDay.current = false;
    document.querySelector(`[data-rota-day="${expandedDay}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [expandedDay, view, calMonth]);

  // Notes worth listing: today onwards, plus anything in the month shown.
  const monthKey = toLocalIso(calMonth).slice(0, 7);
  const noteList = Object.entries(myNotes)
    .filter(([iso, text]) => text && (iso >= todayIso || iso.startsWith(monthKey)))
    .sort(([a], [b]) => a.localeCompare(b));
  const olderNotes = Object.keys(myNotes).length - noteList.length;

  // Buddy cover held: today onwards, plus the whole of another month when
  // that is the month shown.
  const coverList = (() => {
    const seen = new Set(), out = [];
    [...thisWeek.days, ...monthDays, ...fourWeeks.flat()].forEach((day) => {
      if (seen.has(day.isoKey) || !day.dd?.covers?.length) return;
      seen.add(day.isoKey);
      if (day.isoKey < todayIso && (isThisMonth || !day.isoKey.startsWith(monthKey))) return;
      day.dd.covers.forEach((c) => out.push({ day, c }));
    });
    return out.sort((a, b) => a.day.isoKey.localeCompare(b.day.isoKey));
  })();

  const detailProps = (day) => ({
    day, dd: day.dd, detail: openDay?.isoKey === day.isoKey ? openDay.detail : null, siteCol,
    note: getNote(day.isoKey), canEditNotes, editing: editingNote === day.isoKey, noteDraft, setNoteDraft,
    onEdit: () => { setEditingNote(day.isoKey); setNoteDraft(getNote(day.isoKey)); },
    onSave: (text) => saveNote(day.isoKey, text),
    onCancel: () => { setEditingNote(null); setNoteDraft(''); },
    onClose: () => toggleDay(day.isoKey),
  });

  // ═══ Page top ═══
  const sub = selected
    ? [`${personName(selected)}, ${view === 'month' ? calLabel : 'next four weeks'}`, selected.role, selected.sessions ? `${selected.sessions} ${Number(selected.sessions) === 1 ? 'session' : 'sessions'} a week` : null].filter(Boolean).join(' · ')
    : 'No clinicians to show';
  const actions = (
    <>
      <PersonPicker clinicians={clinicians} selected={selected} onSelect={select} />
      <Seg label="Rota view" options={[{ id: 'month', label: 'Month' }, { id: 'week', label: 'Week' }]} value={view} onChange={setViewPref} />
      <button type="button" className="sl-btn" aria-expanded={feedOpen} aria-controls="rota-calendar-feed" onClick={toggleFeed} disabled={!selected} title="Subscribe to this rota in a calendar app">Calendar feed</button>
    </>
  );

  // ═══ Month panel ═══
  const monthNav = (
    <>
      <span>{monthSummary(monthDays.map(d => d.dd))}</span>
      {!isThisMonth && <button type="button" className="sl-link inline-flex items-center min-h-[44px] md:min-h-[32px]" onClick={goThisMonth}>This month</button>}
      <span className="sl-r" style={{ gap: 4 }}>
        <button type="button" className="sl-btn sl-btn-sm min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px]" style={{ padding: 0 }} aria-label="Previous month" title="Previous month" onClick={() => navMonth(-1)}><Chevron d="M15 18l-6-6 6-6" /></button>
        <button type="button" className="sl-btn sl-btn-sm min-h-[44px] min-w-[44px] md:min-h-[36px] md:min-w-[36px]" style={{ padding: 0 }} aria-label="Next month" title="Next month" onClick={() => navMonth(1)}><Chevron d="M9 18l6-6-6-6" /></button>
      </span>
    </>
  );
  const monthPanel = (
    <Panel title={calLabel} right={monthNav}>
      <div style={{ padding: '10px 12px' }}>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' }}>
          {WEEKDAYS.map(d => <span key={d} className="sl-k px-1.5 sm:px-2" style={{ paddingBottom: 6 }}>{d}</span>)}
        </div>
        <div ref={gridRef} data-rota-grid className="grid" style={{ gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gridAutoRows: `minmax(${rowH ? `${rowH}px` : `clamp(84px, calc((100dvh - 250px) / ${weekCount}), 148px)`}, auto)` }}>
          {monthWeeks.flat().map((day) => {
            if (!day.inMonth) return <div key={day.isoKey} className="p-0.5 sm:p-1"><div className="px-1.5 sm:px-2" style={{ height: '100%', paddingTop: 7, color: 'var(--g-text-faint)', fontWeight: 600 }}>{day.dayNum}</div></div>;
            const dd = day.dd;
            const isToday = day.isoKey === todayIso;
            const isOpen = expandedDay === day.isoKey;
            const corner = cornerNote(dd);
            const note = getNote(day.isoKey);
            const off = dd && !dd.isBH && !dd.amIn && !dd.pmIn;
            return (
              <div key={day.isoKey} className="p-0.5 sm:p-1" style={{ minWidth: 0 }}>
                <button
                  type="button"
                  className="sl-in text-left px-1.5 sm:px-2"
                  onClick={() => toggleDay(day.isoKey)}
                  aria-pressed={isOpen}
                  aria-label={`${dayLabel(day.date)}: ${whereLine(dd)}`}
                  title={dd?.covers?.length ? dd.covers.map(c => `${c.name}: ${c.coverType === 'fileAction' ? 'File and action' : 'View only'}`).join('\n') : undefined}
                  style={{ width: '100%', height: '100%', paddingTop: 7, paddingBottom: 7, display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start', cursor: 'pointer', color: 'var(--g-text-hi)',
                    ...(isPastDay(day.date) ? { background: 'transparent', opacity: 0.82 } : {}),
                    ...(isOpen ? { background: 'color-mix(in srgb, var(--accent-2) 12%, var(--g-tile))' } : {}),
                    ...(isToday ? { borderColor: 'var(--accent-2)', boxShadow: '0 0 0 1px var(--accent-2)' } : isOpen ? { borderColor: 'var(--g-text-mid)' } : {}) }}
                >
                  <span className="sl-sb" style={{ width: '100%', gap: '0 6px', flexWrap: 'wrap' }}>
                    <b style={{ color: 'var(--g-text-max)' }}>{day.dayNum}{isToday && <span className="sr-only"> (today)</span>}</b>
                    {corner && <span className="truncate" style={{ fontSize: 11, color: 'var(--sl-tight-fg)', maxWidth: '100%' }}>{corner}</span>}
                  </span>
                  {dd?.isBH ? (
                    <span style={{ fontSize: 12, color: 'var(--sl-tight-fg)' }}>Bank holiday</span>
                  ) : !dd ? null : off ? (
                    <span className="sl-d" style={{ fontSize: 12, lineHeight: 1.3 }}>{whereLine(dd)}</span>
                  ) : (
                    <>
                      <SessionChip s="am" isIn={dd.amIn} loc={dd.amLoc} colour={dd.amLoc ? siteCol(dd.amLoc) : null} tight />
                      <SessionChip s="pm" isIn={dd.pmIn} loc={dd.pmLoc} colour={dd.pmLoc ? siteCol(dd.pmLoc) : null} tight />
                    </>
                  )}
                  {note && <span className="sl-d truncate" style={{ fontSize: 12, fontStyle: 'italic', maxWidth: '100%', marginTop: 'auto' }}>{note}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      {openDay && <DayDetail {...detailProps(openDay)} />}
    </Panel>
  );

  // ═══ Week panel: four weeks, a row per day ═══
  const weekPanel = (
    <Panel title="Next four weeks" right={<span>{monthSummary(fourWeeks.flat().map(d => d.dd))}</span>}>
      {fourWeeks.map((week, wi) => {
        const allOff = week.every(d => !d.dd || (!d.dd.amIn && !d.dd.pmIn));
        // Say "Off all week" only for the days that will not get a row of their own.
        const plainOff = allOff && week.some(d => !d.dd?.isBH && !d.dd?.absence);
        const wc = week[0].date;
        return (
          <div key={wi} style={{ borderTop: wi > 0 ? '1px solid var(--sl-line)' : undefined }}>
            <div className="sl-sb" style={{ padding: '12px 16px 4px' }}>
              <span className="sl-k">{wi === 0 ? 'This week' : wi === 1 ? 'Next week' : `In ${wi} weeks`}</span>
              <span className="sl-d" style={{ fontSize: 12 }}>Week of {wc.getDate()} {wc.toLocaleString('en-GB', { month: 'short' })}</span>
            </div>
            {plainOff && <div className="sl-d" style={{ padding: '0 16px 6px', fontSize: 13 }}>{week.some(d => d.dd?.isBH || d.dd?.absence) ? 'Off the rest of the week' : 'Off all week'}</div>}
            {week.map((day, di) => {
              const dd = day.dd;
              const isToday = day.isoKey === todayIso;
              const isOpen = expandedDay === day.isoKey;
              const working = dd && !dd.isBH && (dd.amIn || dd.pmIn);
              const corner = cornerNote(dd);
              const note = getNote(day.isoKey);
              if (allOff && !isOpen && !note && !dd?.isBH && !dd?.absence) return null;
              return (
                <div key={day.isoKey} style={{ borderTop: di > 0 && !allOff ? '1px solid var(--sl-line)' : undefined, opacity: isPastDay(day.date) && !isOpen ? 0.8 : 1 }}>
                  <button type="button" onClick={() => toggleDay(day.isoKey)} aria-expanded={isOpen} className="w-full text-left sl-r" style={{ minHeight: 48, padding: '6px 16px', gap: 10, flexWrap: 'wrap', background: isOpen ? 'var(--sl-mute-soft)' : 'transparent', border: 0, cursor: 'pointer', color: 'var(--g-text-hi)' }}>
                    <span style={{ flex: '0 0 68px', fontWeight: 600, color: isToday ? 'var(--accent-2)' : working ? 'var(--g-text-max)' : 'var(--g-text-mid)' }}>
                      {WEEKDAYS[di]} {day.dayNum}
                      {isToday && <span style={{ display: 'block', fontSize: 11, fontWeight: 600 }}>Today</span>}
                    </span>
                    <span className="sl-r" style={{ flex: '1 1 160px', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                      {working ? (
                        <>
                          <SessionChip s="am" isIn={dd.amIn} loc={dd.amLoc} colour={dd.amLoc ? siteCol(dd.amLoc) : null} />
                          <SessionChip s="pm" isIn={dd.pmIn} loc={dd.pmLoc} colour={dd.pmLoc ? siteCol(dd.pmLoc) : null} />
                        </>
                      ) : (
                        <span className="sl-d" style={{ fontSize: 13, color: dd?.isBH ? 'var(--sl-tight-fg)' : undefined }}>{whereLine(dd)}</span>
                      )}
                      {note && <span className="sl-d truncate" style={{ fontSize: 12, fontStyle: 'italic', flex: '1 1 100%' }}>{note}</span>}
                    </span>
                    {corner && <span style={{ fontSize: 12, color: 'var(--sl-tight-fg)' }}>{corner}</span>}
                  </button>
                  {isOpen && openDay && <DayDetail {...detailProps(openDay)} />}
                </div>
              );
            })}
          </div>
        );
      })}
    </Panel>
  );

  // ═══ Side panels ═══
  const feedError = typeof calFeed === 'string' && calFeed.startsWith('error:') ? calFeed.slice(6) : null;
  const feedPanel = feedOpen && (
    <Panel ref={feedRef} id="rota-calendar-feed" aria-label="Calendar feed" title="Calendar feed" right={<button type="button" className="sl-link inline-flex items-center min-h-[44px] md:min-h-[32px]" onClick={() => setFeedOpen(false)}>Close</button>}>
      <div aria-live="polite" style={{ padding: '14px 20px 16px', display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14, lineHeight: 1.5 }}>
        {!calFeed && <span><button type="button" className="sl-btn" onClick={fetchCalFeed}>Get the calendar link</button></span>}
        {calFeed === 'loading' && <span className="sl-d" role="status" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Fetching the link.</span>}
        {calFeed === 'denied' && <span style={{ color: 'var(--g-text-soft)' }}>You cannot fetch the calendar link for {selected ? personName(selected) : 'this person'}. Only the person themselves (once their account is linked to this record) or a practice admin can.</span>}
        {feedError && (
          <>
            <span role="alert" style={{ color: 'var(--sl-short-fg)' }}>
              {feedError === 'network' ? 'Could not reach GPDash to fetch the link. Check the connection and try again.'
                : feedError === 'no practice' ? 'Could not fetch the link: this page has no practice loaded. Reload the page and try again.'
                : feedError === '409' ? `There is no calendar link for ${selected ? personName(selected) : 'this person'} yet. Open their record in Team, People and save it to create one, then try again.`
                : feedError === '401' ? 'Could not fetch the link: you are signed out. Sign in again, then try again.'
                : feedError === '404' ? `Could not fetch the link: ${selected ? personName(selected) : 'this person'} was not found at this practice. Reload the page and try again.`
                : `Could not fetch the link (error ${feedError}). Try again; if it keeps failing, report that number.`}
            </span>
            <span><button type="button" className="sl-btn" onClick={fetchCalFeed}>Try again</button></span>
          </>
        )}
        {calFeed && typeof calFeed === 'object' && (
          <>
            <span style={{ color: 'var(--g-text-soft)' }}>A private calendar feed for {selected ? personName(selected) : 'this clinician'}: every session with its site and times. It updates as EMIS data is uploaded.</span>
            <code className="sl-in sl-m" style={{ display: 'block', padding: '8px 10px', fontSize: 12, overflowWrap: 'anywhere', color: 'var(--g-text-soft)', userSelect: 'all' }}>{calFeed.url}</code>
            <span className="sl-r" style={{ flexWrap: 'wrap', gap: 8 }}>
              <a href={calFeed.webcal} className="sl-btn sl-btn-primary">Open in calendar app</a>
              <button type="button" className="sl-btn" onClick={copyCalFeed}>{calCopied ? 'Copied' : 'Copy link'}</button>
            </span>
            {copyError && <span role="alert" style={{ color: 'var(--sl-short-fg)' }}>Could not copy. Select the link above and copy it by hand.</span>}
            <span className="sl-d" style={{ fontSize: 13 }}>Apple Calendar and Outlook open from the button. In Google Calendar, choose Other calendars, then From URL, and paste the link. Anyone with the link can see this rota, so keep it to yourself.</span>
          </>
        )}
      </div>
    </Panel>
  );

  const weekSidePanel = (
    <Panel title={thisWeek.title}>
      <div style={{ padding: '6px 16px' }}>
        {thisWeek.days.map((day, i) => {
          const line = detailLine(day.dd, day.detail);
          const isToday = day.isoKey === todayIso;
          return (
            <button key={day.isoKey} type="button" onClick={() => revealDay(day.isoKey, false)} className="w-full text-left sl-sb" style={{ minHeight: 44, padding: '8px 0', alignItems: 'flex-start', background: 'none', border: 0, borderTop: i > 0 ? '1px solid var(--sl-line)' : 0, cursor: 'pointer', color: 'var(--g-text-hi)', opacity: isPastDay(day.date) ? 0.8 : 1 }}>
              <span style={{ flex: '0 0 64px', fontWeight: 600, color: isToday ? 'var(--accent-2)' : 'var(--g-text-max)' }}>{WEEKDAYS[i]} {day.dayNum}</span>
              <span style={{ flex: 1, lineHeight: 1.3, minWidth: 0 }}>
                {whereLine(day.dd)}
                {line && <span className="sl-d" style={{ display: 'block', fontSize: 12, marginTop: 2 }}>{line}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </Panel>
  );

  const coveringPanel = (
    <Panel title="Covering">
      <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {coverList.length === 0 && <span className="sl-d" style={{ lineHeight: 1.5 }}>No buddy cover held in the days shown.</span>}
        {(allCovers ? coverList : coverList.slice(0, COVER_SHOWN)).map(({ day, c }, i) => (
          <button key={`${day.isoKey}-${i}`} type="button" onClick={() => revealDay(day.isoKey, false)} className="sl-in text-left" style={{ padding: '10px 12px', lineHeight: 1.4, cursor: 'pointer', color: 'var(--g-text-hi)' }}>
            <b style={{ color: 'var(--g-text-max)' }}>{personName(c)}, {day.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: day.isoKey.startsWith(monthKey) ? undefined : 'short' }).replace(',', '')}</b>
            <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{c.coverType === 'fileAction' ? 'File and action their results.' : 'View only: their results are visible, nothing to action.'}</span>
          </button>
        ))}
        {(coverList.length > COVER_SHOWN || setActiveSection) && (
          <span className="sl-sb" style={{ flexWrap: 'wrap' }}>
            {setActiveSection && <button type="button" className="sl-link inline-flex items-center min-h-[44px] md:min-h-[32px]" onClick={() => setActiveSection('buddy-cover')}>Open Buddy cover</button>}
            {coverList.length > COVER_SHOWN && <button type="button" className="sl-link inline-flex items-center min-h-[44px] md:min-h-[32px]" aria-expanded={allCovers} onClick={() => setAllCovers(!allCovers)}>{allCovers ? 'Show fewer' : `Show all ${coverList.length}`}</button>}
          </span>
        )}
      </div>
    </Panel>
  );

  const notesPanel = (
    <Panel title={selected && selected.id === linkedId ? 'My notes' : 'Notes'}>
      <div style={{ padding: '8px 16px 12px', display: 'flex', flexDirection: 'column' }}>
        {noteList.length === 0 && <span className="sl-d" style={{ lineHeight: 1.5, padding: '4px 0' }}>{canEditNotes ? 'No notes yet. Pick a day to add one.' : 'No notes.'}</span>}
        {noteList.map(([iso, text], i) => (
          <button key={iso} type="button" onClick={() => revealDay(iso, true)} className="w-full text-left" style={{ padding: '8px 0', background: 'none', border: 0, borderTop: i > 0 ? '1px solid var(--sl-line)' : 0, cursor: 'pointer', lineHeight: 1.5 }}>
            <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--g-text-hi)' }}>{dayLabel(fromIso(iso))}</span>
            <span className="sl-d">{text}</span>
          </button>
        ))}
        {olderNotes > 0 && <span className="sl-d" style={{ fontSize: 12, paddingTop: 6 }}>{olderNotes} earlier {olderNotes === 1 ? 'note' : 'notes'}: step back a month to see them.</span>}
        {canEditNotes && selected && (
          <span style={{ paddingTop: 8 }}>
            <button type="button" className="sl-btn sl-btn-sm min-h-[44px] md:min-h-[36px]" onClick={() => revealDay(expandedDay || todayIso, true)}>
              {expandedDay ? `Note for ${dayLabel(fromIso(expandedDay))}` : 'Note for today'}
            </button>
          </span>
        )}
      </div>
    </Panel>
  );

  return (
    <div>
      <PageTop headline={rotaHeadline(nextDay)} sub={sub} actions={actions} />
      {!selected ? (
        <Panel pad><span className="sl-d">There are no clinicians in this practice yet, so there is no rota to show. Add people under Team.</span></Panel>
      ) : !huddleData ? (
        <div className="sl-grid">
          {feedPanel}
          <Panel pad><span className="sl-d">No EMIS appointment data has been uploaded, so there are no sessions to show for {personName(selected)}. Upload a report on the Today page.</span></Panel>
        </div>
      ) : (
        <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(320px, 1fr)', alignItems: 'start' }}>
          {view === 'month' ? monthPanel : weekPanel}
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {feedPanel}
            {weekSidePanel}
            {coveringPanel}
            {notesPanel}
          </div>
        </div>
      )}
    </div>
  );
}
