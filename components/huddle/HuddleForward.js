'use client';
// Capacity planning: the six-week calendar (Monthly), one week session by
// session (Weekly), and the per-clinician view of routine slots.
//
// This file holds the data and the state; the pieces it draws live in
// ./capacity (the grid, the day drawer, the figures and lists under the
// grid, and the filters and targets).
import { useState, useMemo, useEffect, useRef } from 'react';
import { PageTop, Seg } from '@/components/ui/slate';
import { capacityHeadline } from '@/lib/headline';
import { getHuddleCapacity, getDateTotals, getDutyDoctor, getSiteColour } from '@/lib/huddle';
import { matchesStaffMember, toLocalIso, toHuddleDateStr } from '@/lib/data';
import { predictDemand, getWeatherForecast } from '@/lib/demandPredictor';
import { getSchoolHolidaysForLEA } from '@/lib/school-holidays-by-lea';
import { detectPatterns } from '@/lib/capacity-patterns';
import ClinicianCapacity from './ClinicianCapacity';
import { canEditPracticeData } from '@/lib/permissions';
import { getSiteStaffingForDate, computeTotalEntry } from '@/lib/site-staffing';
import CapacityWeek from './CapacityWeek';
import { createClient } from '@/utils/supabase/client';
import MonthGrid from './capacity/MonthGrid';
import DayDrawer from './capacity/DayDrawer';
import FiltersTargets from './capacity/FiltersTargets';
import { StatStrip, InsightPanel } from './capacity/Insights';
import { demandLevel, trailingBlankFrom, lastExportedDay, routineWait, stripFigures } from './capacity/bands';

const DAY_NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const DAY_SHORT = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const ICON = {
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2.2-1.3L14 3h-4l-.3 2.4a7 7 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2.2 1.3L10 21h4l.3-2.4a7 7 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z',
};
const Icon = ({ d, size = 16 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d={d} /></svg>
);

// `view` comes from the shell: Monthly and Weekly are tabs of this place
// (drawn by PageTop), so which one is showing is a place you navigate to,
// not a setting held here.
export default function HuddleForward({ data, saveData, huddleData, setActiveSection, view = 'month', requestedWeek, requestedOpen }) {
  const canEdit = canEditPracticeData(data);
  const [selectedDay, setSelectedDay] = useState(null);
  // Which "Look closer" list is open under the grid. It and the day drawer
  // are independent, so opening a day from a list does not lose the list.
  const [selectedMarker, setSelectedMarker] = useState(null);
  const pickDay = (isoKey) => setSelectedDay(isoKey);
  const closeDay = () => setSelectedDay(null);
  const toggleDay = (isoKey) => setSelectedDay(prev => prev === isoKey ? null : isoKey);
  // The drawer closes on a click anywhere outside it, except inside the
  // calendar: clicking another day cell swaps the day rather than closing.
  const drawerRef = useRef(null);
  const calendarRef = useRef(null);
  const [weather, setWeather] = useState(null);
  const hs = useMemo(() => data?.huddleSettings || {}, [data?.huddleSettings]);
  const sites = useMemo(() => data?.roomAllocation?.sites || [], [data?.roomAllocation?.sites]);
  const siteCol = (name) => getSiteColour(name, sites);

  // The per-site staffing layer, off until asked for. A clinician counts
  // for a site only if they have routine slots there that day; people based
  // there with none are listed separately in the hover and the day drawer.
  const [showStaffing, setShowStaffing] = useState(false);
  // Which view is showing belongs to the shell. setCapView exists because
  // the month grid deep-links into a specific week, and it moves the tabs too.
  const capView = view === 'week' ? 'week' : 'month';
  const setCapView = (v) => setActiveSection?.(v === 'week' ? 'huddle-forward-week' : 'huddle-forward');
  // The calendar or the per-clinician view, inside the Monthly tab.
  const [pane, setPane] = useState('calendar');
  // "Filters and targets": slot filters, targets and the site minimums.
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Arriving from Settings: open the minimums editor, or the slot filters
  // (the slot filter itself opens on the same request, see FiltersTargets).
  useEffect(() => {
    if (requestedOpen?.key === 'minimums') { setShowStaffing(true); setFiltersOpen(true); }
    if (requestedOpen?.key === 'slot-filters') setFiltersOpen(true);
  }, [requestedOpen]);
  const [staffTip, setStaffTip] = useState(null); // { x, y, entry }
  // Stored INSIDE huddleSettings so it persists: the save route only
  // writes known fields, and a top-level capacityStaffing was silently
  // dropped on every save (the "not saving between sessions" bug).
  const capacityStaffing = hs?.capacityStaffing || data?.capacityStaffing || {};
  const saveStaffing = (next) => {
    saveData({ ...data, huddleSettings: { ...hs, capacityStaffing: next } }, false);
  };
  const staffingCacheRef = useRef({});
  useEffect(() => { staffingCacheRef.current = {}; }, [showStaffing, huddleData, data?.capacityStaffing, hs, sites]);
  const staffingFor = (isoKey) => {
    if (!showStaffing || !huddleData || sites.length === 0) return [];
    const cache = staffingCacheRef.current;
    if (!cache[isoKey]) {
      // A failure here is reported once, above the grid (staffingError),
      // rather than taking the whole calendar down with it.
      try {
        const csvStr = toHuddleDateStr(new Date(isoKey + 'T12:00:00'));
        const entries = getSiteStaffingForDate(huddleData, csvStr, {
          sites,
          huddleSettings: hs,
          capacityStaffing,
          clinicians: data?.clinicians,
        });
        cache[isoKey] = entries.length ? [computeTotalEntry(entries, capacityStaffing), ...entries] : entries;
      } catch { cache[isoKey] = []; }
    }
    return cache[isoKey];
  };
  const saved = hs?.savedSlotFilters || {};
  const urgOv = saved.urgent || null;
  const routOv = saved.routine || null;
  const rTarget = hs?.routineWeeklyTarget || 0;
  const convRate = hs?.demandCapacity?.conversionRate ?? 0.25;
  const dutySlots = hs?.dutyDoctorSlot;
  const hasDuty = dutySlots && (!Array.isArray(dutySlots) || dutySlots.length > 0);
  const teamClin = useMemo(() => {
    if (!data?.clinicians) return [];
    return (Array.isArray(data.clinicians)?data.clinicians:Object.values(data.clinicians)).filter(c=>c.status!=='left');
  }, [data?.clinicians]);
  // List of slot types seen in the parsed CSV — required by SlotFilter for
  // the picker. Memoised because the underlying data array is stable.
  const knownSlotTypes = useMemo(() => huddleData?.allSlotTypes || [], [huddleData]);
  // Persist a saved slot filter (urgent/routine) — same key/value shape as
  // the Today page uses. Editing here writes to data.huddleSettings.
  // savedSlotFilters[key], so the change applies wherever the dashboard
  // reads that filter (Today urgent breakdown, capacity gauges, etc.) —
  // we deliberately don't fork separate filters for capacity planning.
  const persistFilter = (key, value) => {
    if (!canEdit) return;
    const newSaved = { ...hs.savedSlotFilters, [key]: value };
    saveData({ ...data, huddleSettings: { ...hs, savedSlotFilters: newSaved } }, false);
  };

  useEffect(() => {
    const lat = data?._v4?.practiceLatitude;
    const lon = data?._v4?.practiceLongitude;
    getWeatherForecast(16, lat, lon).then(w=>setWeather(w)).catch(()=>{});
  }, [data?._v4?.practiceLatitude, data?._v4?.practiceLongitude]);

  // Escape closes the day drawer.
  useEffect(() => {
    if (!selectedDay) return;
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) closeDay(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedDay]);

  // A click outside closes it. A confirmation opened from the drawer is not
  // "outside": answering it must not shut the drawer underneath.
  useEffect(() => {
    if (!selectedDay) return;
    const onDown = (e) => {
      const inDrawer = drawerRef.current && drawerRef.current.contains(e.target);
      const inCalendar = calendarRef.current && calendarRef.current.contains(e.target);
      const inDialog = e.target.closest?.('[aria-modal="true"]');
      if (!inDrawer && !inCalendar && !inDialog) closeDay();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [selectedDay]);

  // ─── Day notes ─────────────────────────────────────────────────────
  // One note per date, keyed by isoKey (YYYY-MM-DD), kept in the
  // day_annotations table. Everyone can read them; editors change them in
  // the drawer.
  const practiceId = data?._v4?.practiceId || null;
  const userId = data?._v4?.userId || null;
  const [annotations, setAnnotations] = useState({});
  const [annDraft, setAnnDraft] = useState('');      // textarea contents while editing
  const [annEditing, setAnnEditing] = useState(false);
  const [annSaving, setAnnSaving] = useState(false);
  const [annError, setAnnError] = useState('');

  useEffect(() => {
    if (!practiceId) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data: rows, error } = await supabase
          .from('day_annotations')
          .select('id, date, note, updated_at')
          .eq('practice_id', practiceId);
        if (error || cancelled || !rows) return;
        const map = {};
        for (const r of rows) map[r.date] = { id: r.id, note: r.note, updated_at: r.updated_at };
        setAnnotations(map);
      } catch { /* table may not exist yet on older DBs — fail silent */ }
    })();
    return () => { cancelled = true; };
  }, [practiceId]);

  // When the selected day changes, reset the annotation editor to view mode
  // and seed the draft with whatever note exists for that day.
  useEffect(() => {
    setAnnEditing(false);
    setAnnError('');
    setAnnDraft(selectedDay ? (annotations[selectedDay]?.note || '') : '');
  }, [selectedDay]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveAnnotation = async (isoKey) => {
    if (!practiceId || !canEdit) return;
    const note = annDraft.trim();
    setAnnSaving(true);
    setAnnError('');
    try {
      const supabase = createClient();
      if (!note) {
        // Empty note = delete any existing annotation for this day.
        const existing = annotations[isoKey];
        if (existing?.id) {
          const { error } = await supabase.from('day_annotations').delete().eq('id', existing.id);
          if (error) throw error;
        }
        setAnnotations(prev => { const n = { ...prev }; delete n[isoKey]; return n; });
      } else {
        const { data: row, error } = await supabase
          .from('day_annotations')
          .upsert({ practice_id: practiceId, date: isoKey, note, updated_by: userId },
                  { onConflict: 'practice_id,date' })
          .select('id, date, note, updated_at')
          .single();
        if (error || !row) throw error || new Error('no row came back');
        setAnnotations(prev => ({ ...prev, [isoKey]: { id: row.id, note: row.note, updated_at: row.updated_at } }));
      }
      setAnnEditing(false);
    } catch (e) { setAnnError(`The note was not saved: ${e?.message || 'unknown error'}.`); }
    finally { setAnnSaving(false); }
  };

  const deleteAnnotation = async (isoKey) => {
    if (!practiceId || !canEdit) return;
    const existing = annotations[isoKey];
    setAnnSaving(true);
    setAnnError('');
    try {
      const supabase = createClient();
      if (existing?.id) {
        const { error } = await supabase.from('day_annotations').delete().eq('id', existing.id);
        if (error) throw error;
      }
      setAnnotations(prev => { const n = { ...prev }; delete n[isoKey]; return n; });
      setAnnDraft('');
      setAnnEditing(false);
    } catch (e) { setAnnError(`The note was not deleted: ${e?.message || 'unknown error'}.`); }
    finally { setAnnSaving(false); }
  };

  // Per-practice prediction context (calibrated baseline + LEA holidays)
  const predictionOptions = useMemo(() => {
    const opts = {};
    if (data?._v4?.demandSettings) opts.demandSettings = data._v4.demandSettings;
    if (data?._v4?.practiceAdminDistrict) {
      const cal = getSchoolHolidaysForLEA(data._v4.practiceAdminDistrict);
      if (cal?.ranges) opts.schoolHolidayRanges = cal.ranges;
    }
    if (typeof data?._v4?.practiceListSize === 'number') {
      opts.listSize = data._v4.practiceListSize;
    }
    return opts;
  }, [data?._v4?.demandSettings, data?._v4?.practiceAdminDistrict, data?._v4?.practiceListSize]);

  const weeks = useMemo(() => {
    if (!huddleData) return [];
    const today = new Date(); today.setHours(0,0,0,0);
    const dow = today.getDay(); const off = dow===0?-6:1-dow;
    const mon = new Date(today); mon.setDate(today.getDate()+off);
    const res = [];
    for (let w=0;w<6;w++) {
      const ws = new Date(mon); ws.setDate(mon.getDate()+w*7);
      const days = []; let wU=0,wRA=0,wRE=0,wRB=0,wT=0;
      for (let d=0;d<5;d++) {
        const date = new Date(ws); date.setDate(ws.getDate()+d);
        const dateStr = toHuddleDateStr(date);
        const isoKey = toLocalIso(date);
        const dayName = DAY_NAMES[date.getDay()];
        const hasData = huddleData.dates?.includes(dateStr);
        const isToday = isoKey===toLocalIso(today);
        const pred = predictDemand(date, weather?.[isoKey]||null, predictionOptions);
        const isBH = pred?.isBankHoliday||false;
        const predicted = pred?.predicted?Math.round(pred.predicted):null;
        // dow-specific baseline = practice's own baseline + this dow's effect.
        // Read from pred.factors so it tracks per-practice calibration.
        const dowBaseline = (pred?.factors?.baseline || 0) + (pred?.factors?.dayOfWeek?.effect || 0);
        const dc = demandLevel(predicted, dowBaseline);
        const uCap = hasData&&!isBH?getHuddleCapacity(huddleData,dateStr,hs,urgOv):null;
        const amS=uCap?(uCap.am.total||0)+(uCap.am.embargoed||0)+(uCap.am.booked||0):0;
        const pmS=uCap?(uCap.pm.total||0)+(uCap.pm.embargoed||0)+(uCap.pm.booked||0):0;
        const amT=hs?.expectedCapacity?.[dayName]?.am||0;
        const pmT=hs?.expectedCapacity?.[dayName]?.pm||0;
        const rTots = hasData&&!isBH?getDateTotals(huddleData,dateStr,hs,routOv):null;
        const rA=rTots?.available||0,rE=rTots?.embargoed||0,rB=rTots?.booked||0;
        const isPast = date < today;
        let amDuty=null,pmDuty=null;
        if(hasDuty&&hasData&&!isBH){amDuty=getDutyDoctor(huddleData,dateStr,'am',dutySlots,teamClin);pmDuty=getDutyDoctor(huddleData,dateStr,'pm',dutySlots,teamClin);}
        if(!isBH){wU+=amS+pmS;wRA+=rA;wRE+=rE;wRB+=rB;wT+=amT+pmT;}
        days.push({date,dateStr,isoKey,dayName,dayShort:DAY_SHORT[date.getDay()],dayNum:date.getDate(),
          monthStr:date.toLocaleString('en-GB',{month:'short'}),hasData,isToday,isBH,isPast,
          amS,pmS,amT,pmT,rA,rE,rB,rTotal:rA+rE+rB,
          predicted,dc,needed:predicted?Math.round(predicted*convRate):0,
          // Full pred object (factors, confidence band, demand level) is
          // surfaced in the day-detail panel so the user can see WHY a
          // particular day is rated the way it is.
          pred,
          uCap,routCap:hasData&&!isBH?getHuddleCapacity(huddleData,dateStr,hs,routOv):null,
          amDuty,pmDuty});
      }
      // #1: a bank-holiday week must not be judged against a five-day
      // target. openDays scales it, so wk1 of a BH week aims at 200, not 250.
      const openDays = days.filter(d=>!d.isBH).length;
      const effTarget = rTarget > 0 ? Math.round(rTarget * openDays / 5) : 0;
      res.push({days,ws,mondayIso:toLocalIso(ws),label:`${ws.getDate()} ${ws.toLocaleString('en-GB',{month:'short'})}`,wU,wT,wR:wRA+wRE+wRB,wRA,wRE,wRB,openDays,effTarget});
    }
    return res;
  }, [huddleData,hs,urgOv,routOv,weather,convRate,dutySlots,hasDuty,predictionOptions,rTarget,teamClin]);

  // Below-minimum day count across the whole calendar window - shown as a
  // badge on the toggle button so warnings are visible WITHOUT opening the
  // layer (an early-warning system you have to remember to open is not
  // one). Only computed when at least one minimum is set.
  const minimumsSet = capacityStaffing.totalThreshold > 0 ||
    Object.values(capacityStaffing.thresholds || {}).some((n) => n > 0);
  const staffingCheck = useMemo(() => {
    if (!huddleData || sites.length === 0) return { list: [], error: null };
    const out = [];
    try {
      for (const wk of weeks) {
        for (const d of wk.days) {
          if (!d.hasData || d.isBH || d.isPast) continue;
          const csvStr = toHuddleDateStr(new Date(d.isoKey + 'T12:00:00'));
          const entries = getSiteStaffingForDate(huddleData, csvStr, { sites, huddleSettings: hs, capacityStaffing, clinicians: data?.clinicians });
          if (!entries.length) continue;
          const total = computeTotalEntry(entries, capacityStaffing);
          if (total.below || entries.some((e) => e.below)) out.push(`${d.dayShort} ${d.dayNum} ${d.monthStr}`);
        }
      }
    } catch (e) {
      // The count is advisory and must not crash the calendar, but a count
      // that could not be made is said so, not shown as "no breaches".
      return { list: [], error: e?.message || 'unknown error' };
    }
    return { list: minimumsSet ? out : [], error: null };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [huddleData, sites, hs, data?.capacityStaffing, weeks, minimumsSet]);
  const breaches = staffingCheck.list;
  const staffingError = staffingCheck.error;


  const shortDays = useMemo(()=>weeks.flatMap(w=>w.days).filter(d=>d.hasData&&!d.isBH&&(d.amT+d.pmT)>0&&(d.amS+d.pmS)<(d.amT+d.pmT)*0.8).sort((a,b)=>a.date-b.date),[weeks]);
  const topDemand = useMemo(()=>weeks.flatMap(w=>w.days).filter(d=>!d.isBH&&d.predicted).sort((a,b)=>b.predicted-a.predicted).slice(0,5),[weeks]);
  // Pattern detection — runs over the same `weeks` data used by the
  // calendar. See lib/capacity-patterns.js for the rules.
  const patterns = useMemo(()=>detectPatterns(weeks, hs, teamClin, huddleData), [weeks, hs, teamClin, huddleData]);
  // #9: which week a grid-row click should land on in the detail view.
  const [weekDetailOffset, setWeekDetailOffset] = useState(0);
  // The ⌘K palette asks for "week 3": weeks are 1-based on screen.
  useEffect(() => { if (requestedWeek?.n) setWeekDetailOffset(Math.max(0, requestedWeek.n - 1)); }, [requestedWeek]);
  const blankFrom = trailingBlankFrom(weeks);
  const lastExported = lastExportedDay(weeks);

  const detailDay = selectedDay?weeks.flatMap(w=>w.days).find(d=>d.isoKey===selectedDay):null;
  const detailClin = useMemo(()=>{
    if(!detailDay) return {am:[],pm:[],rout:[]};
    const map=list=>(list||[]).filter(c=>(c.available||0)+(c.embargoed||0)+(c.booked||0)>0).map(c=>{
      const m=teamClin.find(tc=>matchesStaffMember(c.name,tc));
      return {name:m?.name||c.name,initials:m?.initials||'?',loc:c.location,slots:(c.available||0)+(c.embargoed||0),bkd:c.booked||0};
    }).sort((a,b)=>(b.slots+b.bkd)-(a.slots+a.bkd));
    const routMerge=[...(detailDay.routCap?.am?.byClinician||[]),...(detailDay.routCap?.pm?.byClinician||[])].reduce((a,c)=>{
      const e=a.find(x=>x.name===c.name);
      if(e){e.available+=c.available||0;e.embargoed+=c.embargoed||0;e.booked+=c.booked||0;e.location=e.location||c.location;}
      else a.push({...c});return a;
    },[]);
    return {am:map(detailDay.uCap?.am?.byClinician),pm:map(detailDay.uCap?.pm?.byClinician),rout:map(routMerge)};
  },[detailDay,teamClin]);

  // The drawer lists site staffing for its day whenever sites exist, so the
  // names behind a count can be read without a pointer.
  const detailStaffing = useMemo(() => {
    if (!detailDay || !detailDay.hasData || detailDay.isBH || !huddleData || sites.length === 0) return [];
    try {
      const entries = getSiteStaffingForDate(huddleData, detailDay.dateStr, { sites, huddleSettings: hs, capacityStaffing, clinicians: data?.clinicians });
      return entries.length ? [computeTotalEntry(entries, capacityStaffing), ...entries] : [];
    } catch { return []; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailDay, huddleData, sites, hs, data?.clinicians]);

  const updateTarget=v=>saveData({...data,huddleSettings:{...hs,routineWeeklyTarget:parseInt(v)||0}},false);

  // ─── Week review status ────────────────────────────────────────────
  // Whether each week on the grid has been marked reviewed on the Week
  // review page. Read-only here. Until it has loaded (or if the table is
  // not there) the grid simply shows no status rather than a wrong one.
  const mondayKeys = weeks.map((w) => w.mondayIso).join(',');
  const [reviews, setReviews] = useState(null);
  useEffect(() => {
    if (!practiceId || !mondayKeys) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data: rows, error } = await supabase
          .from('week_reviews')
          .select('week_start, reviewed_at')
          .eq('practice_id', practiceId)
          .in('week_start', mondayKeys.split(','));
        if (error || cancelled || !rows) return;
        const map = {};
        for (const r of rows) map[r.week_start] = r;
        setReviews(map);
      } catch { /* the table may not exist yet: the grid works without it */ }
    })();
    return () => { cancelled = true; };
  }, [practiceId, mondayKeys]);

  const figures = useMemo(() => stripFigures(weeks), [weeks]);
  const wait = useMemo(() => routineWait(huddleData, hs, routOv, teamClin), [huddleData, hs, routOv, teamClin]);

  const hasUrgentTargets = weeks.some((w) => w.days.some((d) => d.amT + d.pmT > 0));
  const practiceSlug = data?._v4?.practiceSlug;
  const sentence = huddleData && weeks.length > 0
    ? capacityHeadline({
        weeks: weeks.length,
        days: weeks.flatMap((w) => w.days).filter((d) => d.hasData && !d.isBH && !d.isPast)
          .map((d) => ({ label: `${d.dayShort} ${d.dayNum} ${d.monthStr}`, urgent: d.amS + d.pmS, target: d.amT + d.pmT })),
      })
    : { state: 'none', title: 'No appointment report yet.', detail: 'Capacity is read from the EMIS export.' };
  // Every tab of this place opens "Capacity planning." and then its sentence.
  const headline = { ...sentence, title: `Capacity planning. ${sentence.title}` };
  const topActions = canEdit && practiceSlug && huddleData && !hasUrgentTargets
    ? <a className="sl-btn" href={`/v4/practice/${practiceSlug}?tab=demand`}>Set targets</a>
    : null;

  if (!huddleData) {
    return (
      <div>
        <PageTop headline={headline} actions={topActions} />
        <section className="sl-panel">
          <div className="sl-head"><h2 className="sl-title">Nothing to plan from yet</h2></div>
          <div style={{ padding: '18px 20px 20px' }}>
            <p style={{ margin: '0 0 14px', maxWidth: '70ch', lineHeight: 1.55, color: 'var(--g-text-soft)' }}>
              Capacity planning reads the EMIS appointment report. Upload one on the Today page and the next six weeks appear here.
            </p>
            <button type="button" className="sl-btn sl-btn-primary" onClick={() => setActiveSection?.('huddle-today')}>Go to Today</button>
          </div>
        </section>
      </div>
    );
  }

  const openWeek = (wi) => { setWeekDetailOffset(wi); setCapView('week'); };
  const openFilters = () => {
    setFiltersOpen(true);
    if (typeof document !== 'undefined') requestAnimationFrame(() => document.getElementById('capacity-filters')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const showingGrid = capView === 'month' && pane === 'calendar';
  // The page already opens "Capacity planning.", so the panel names the view.
  const [panelTitle, subtitle] = capView === 'week' ? ['One week', 'who is offering appointments, session by session']
    : pane === 'clinicians' ? ['Clinicians', 'routine slots by clinician, next 28 days']
    : ['Next six weeks', 'urgent slots each session, routine slots each week'];

  return (
    <div>
      <PageTop headline={headline} actions={topActions} />

      <div className="flex flex-col" style={{ gap: 14 }}>
        <section ref={calendarRef} className="sl-panel" style={{ overflow: 'visible' }}>
          <div className="sl-head">
            <span className="sl-r" style={{ gap: 12, alignItems: 'baseline', flexWrap: 'wrap', rowGap: 0, color: 'var(--g-text-max)' }}>
              <span style={{ alignSelf: 'center', display: 'flex' }}><Icon d={ICON.calendar} size={18} /></span>
              <h2 className="sl-title">{panelTitle}</h2>
              <span className="sl-d">{subtitle}</span>
            </span>
            <span className="sl-r" style={{ gap: 6, flexWrap: 'wrap' }}>
              {capView === 'month' && (
                <Seg small label="Show" value={pane} onChange={setPane}
                  options={[{ id: 'calendar', label: 'Calendar' }, { id: 'clinicians', label: 'Clinicians' }]} />
              )}
              {sites.length > 0 && showingGrid && (
                <button type="button" onClick={() => setShowStaffing((v) => !v)} aria-pressed={showStaffing}
                  title="Show or hide how many clinicians each site has, in each day" className="sl-btn"
                  style={showStaffing ? { borderColor: 'var(--accent-2)', background: 'var(--accent-soft)', color: 'var(--accent-text)' } : undefined}>
                  Site staffing
                  {breaches.length > 0 && (
                    <span className="sl-chip sl-chip-tight" style={{ fontSize: 12, padding: '0 7px' }}
                      title={`${breaches.length} day${breaches.length === 1 ? '' : 's'} in the next 6 weeks below a staffing minimum`}>
                      {breaches.length} {breaches.length === 1 ? 'day' : 'days'} short
                    </span>
                  )}
                </button>
              )}
              <button type="button" className="sl-btn" onClick={() => setFiltersOpen((v) => !v)} aria-expanded={filtersOpen} aria-controls="capacity-filters">
                <Icon d={ICON.cog} />Filters and targets
              </button>
            </span>
          </div>

          <FiltersTargets open={filtersOpen} canEdit={canEdit} urgOv={urgOv} routOv={routOv} persistFilter={persistFilter}
            knownSlotTypes={knownSlotTypes} slotFilterRequest={requestedOpen?.key === 'slot-filters' ? requestedOpen.n : null}
            rTarget={rTarget} updateTarget={updateTarget} hasUrgentTargets={hasUrgentTargets} practiceSlug={practiceSlug}
            sites={sites} capacityStaffing={capacityStaffing} saveStaffing={saveStaffing} />

          {showingGrid && showStaffing && staffingError && (
            <p role="alert" style={{ margin: 0, padding: '10px 18px', borderBottom: '1px solid var(--sl-line)', color: 'var(--sl-short-fg)' }}>
              Site staffing could not be worked out: {staffingError}.
            </p>
          )}
          {showingGrid && (
            <MonthGrid weeks={weeks} blankFrom={blankFrom} lastExported={lastExported} selectedDay={selectedDay}
              onToggleDay={toggleDay} onOpenWeek={openWeek} onUpload={() => setActiveSection?.('huddle-today')}
              annotations={annotations} showStaffing={showStaffing} staffingFor={staffingFor} setStaffTip={setStaffTip} sites={sites}
              teamClin={teamClin} rTarget={rTarget} reviews={reviews} onOpenReview={() => setActiveSection?.('week-review')} />
          )}
          {capView === 'month' && pane === 'clinicians' && (
            <ClinicianCapacity data={data} huddleData={huddleData} routineOverrides={routOv} />
          )}
          {capView === 'week' && (
            <CapacityWeek key={weekDetailOffset} initialOffset={weekDetailOffset} data={data} hs={hs} huddleData={huddleData} sites={sites}
              capacityStaffing={capacityStaffing} teamClin={teamClin} />
          )}
        </section>

        {/* The week detail answers one question (can we function that week)
            and these answer a six-week one, so they stand down there. */}
        {showingGrid && (
          <>
            <StatStrip figures={figures} topDemand={topDemand} wait={wait} breaches={breaches} staffingError={staffingError} minimumsSet={minimumsSet} hasSites={sites.length > 0}
              onOpen={setSelectedMarker} onStaffing={() => setShowStaffing(true)} onFilters={openFilters} />
            <InsightPanel selected={selectedMarker} onSelect={setSelectedMarker} weeks={weeks} shortDays={shortDays} topDemand={topDemand}
              patterns={patterns} rTarget={rTarget} onPickDay={pickDay} />
          </>
        )}
      </div>

      <DayDrawer ref={drawerRef} day={capView === 'month' ? detailDay : null} staffing={detailStaffing} clin={detailClin} convRate={convRate} teamClin={teamClin} siteCol={siteCol}
        onClose={closeDay} canEdit={canEdit}
        note={{
          annotations, editing: annEditing, draft: annDraft, setDraft: setAnnDraft, saving: annSaving, error: annError,
          startEdit: () => { setAnnDraft(annotations[selectedDay]?.note || ''); setAnnError(''); setAnnEditing(true); },
          cancel: () => { setAnnEditing(false); setAnnError(''); setAnnDraft(annotations[selectedDay]?.note || ''); },
          save: saveAnnotation, remove: deleteAnnotation,
        }} />

      {staffTip && (
        <div className="fixed z-50 pointer-events-none" style={{ left: staffTip.x, top: staffTip.y - 8, transform: 'translate(-50%, -100%)' }}>
          <div className="sl-panel text-left" style={{ padding: 12, minWidth: 200, maxWidth: 260, fontSize: 13, background: 'var(--surface-solid)' }}>
            <div style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{staffTip.entry.site.name}</div>
            <div style={{ marginTop: 2, color: staffTip.entry.below ? 'var(--sl-tight-fg)' : 'var(--g-text-mid)' }}>
              {staffTip.entry.below
                ? `Below minimum: ${staffTip.entry.worstCount ?? staffTip.entry.counted.length} counted, minimum ${staffTip.entry.threshold}`
                : staffTip.entry.threshold != null
                  ? `${staffTip.entry.counted.length} counted (minimum ${staffTip.entry.threshold})`
                  : `${staffTip.entry.counted.length} counted (no minimum set)`}
            </div>
            {staffTip.entry.sessions && Object.keys(staffTip.entry.sessions).length > 0 && (
              <div style={{ marginTop: 2, color: 'var(--g-text-soft)' }}>
                {['am','pm','eve'].filter((k) => k in staffTip.entry.sessions).map((k) => `${k.toUpperCase()} ${staffTip.entry.sessions[k]}`).join(' \u00b7 ')}
                {staffTip.entry.worstSession && Object.keys(staffTip.entry.sessions).length > 1 ? `, judged on the ${staffTip.entry.worstSession.toUpperCase()}` : ''}
              </div>
            )}
            {staffTip.entry.counted.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <div className="sl-k" style={{ fontSize: 11, marginBottom: 2 }}>Counted: routine slots here</div>
                {staffTip.entry.counted.map((n) => <div key={n} style={{ color: 'var(--g-text-soft)', lineHeight: 1.45 }}>{n}</div>)}
              </div>
            )}
            {staffTip.entry.basedButOut.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <div className="sl-k" style={{ fontSize: 11, marginBottom: 2 }}>Based here, no bookable slots today</div>
                {staffTip.entry.basedButOut.map((n) => <div key={n} className="sl-d" style={{ lineHeight: 1.45 }}>{n}</div>)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
