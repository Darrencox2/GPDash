'use client';
// The wall board: Today, drawn to be read from across a room. One screen
// answers "are we covered today, who is duty, who is in"; a second view
// (or the second screen, in two-screen mode) carries routine capacity and
// the demand forecast.
import { useState, useEffect, useRef, useMemo } from 'react';
import { matchesStaffMember, toLocalIso, toHuddleDateStr, manualStateFor } from '@/lib/data';
import { getHuddleCapacity, getCliniciansForDate, getClinicianLocationsForDate, getNDayAvailability, getDutyDoctor, getBand, getSiteColour } from '@/lib/huddle';
import { predictDemand, getWeatherForecast } from '@/lib/demandPredictor';
import { getSchoolHolidaysForLEA } from '@/lib/school-holidays-by-lea';
import { labelReason } from '@/lib/briefing';
import { liveNotices, ringThresholds, ringState } from '@/lib/notices';
import { GridIcon } from '@/components/GPDashLogo';
import { Seg } from '@/components/ui/slate';
import { u, fu, useFit, initialsOf, BAND_STATE, Star, SolidChip, WallSq, LiveClock, WallGauge, WallRing, WallNotices, WallClinicians } from './wall/WallParts';

const MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// New practices start with no capacity cards. They appear via the
// "Add card" button or the empty-state how-to. Previously this defaulted
// to Minor Illness + Physiotherapy which are Winscombe-specific examples.
const DEFAULT_CAPACITY_CARDS = [];

// ── Theme (the board flips with the global toggle) ─────────────
// Everything drawn in the page reads theme tokens. The forecast chart is
// painted on a canvas, which cannot, so it gets concrete colours.
function useIsLight() {
  const [light, setLight] = useState(false);
  useEffect(() => {
    const read = () => setLight(document.documentElement.getAttribute('data-theme') === 'light');
    read();
    const obs = new MutationObserver(read);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  return light;
}
const FS_DARK = { today: '#f59e0b', textDim: '#94a3b8', textFaint: '#64748b', grid: '#1e293b', gridBH: '#1c1917' };
const FS_LIGHT = { today: '#b45309', textDim: '#475569', textFaint: '#64748b', grid: '#e2e8f0', gridBH: '#fde68a' };
const BOOKED_FILL = 'repeating-linear-gradient(55deg, transparent, transparent 1px, rgba(255,255,255,0.35) 1px, rgba(255,255,255,0.35) 1.8px), var(--sl-short)';

// The forecast chart is drawn by Chart.js, fetched once from a CDN when the
// routine view is first shown. A practice network can block it, so loading
// can fail, and has to say so rather than leave an empty box.
const CHART_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.js';
let chartLib = null;
function loadChartLib() {
  if (window.Chart) return Promise.resolve();
  if (!chartLib) {
    chartLib = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      const fail = (why) => { s.remove(); chartLib = null; reject(new Error(why)); };
      const timer = setTimeout(() => fail('The chart library took too long to download.'), 15000);
      s.src = CHART_SRC;
      s.async = true;
      s.onload = () => { clearTimeout(timer); if (window.Chart) resolve(); else fail('The chart library downloaded but did not start.'); };
      s.onerror = () => { clearTimeout(timer); fail('The chart library (Chart.js, from cdnjs.cloudflare.com) could not be downloaded. The network may be blocking it.'); };
      document.head.appendChild(s);
    });
  }
  return chartLib;
}

// ── Main component ──────────────────────────────────────────────
export default function HuddleFullscreen({ data, huddleData, viewingDate: viewingDateProp, onExit, onNavigateDay, screen: screenProp, initialView = 'today' }) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const chartInstance = useRef(null);
  const [demandData, setDemandData] = useState(null);
  const [chartError, setChartError] = useState(null);
  const [chartTry, setChartTry] = useState(0);
  // Single screen: 'today' is the board itself, 'routine' is routine
  // capacity and the forecast. With two screens each shows its own half.
  const [view, setView] = useState(initialView);
  const [effectiveScreen, setEffectiveScreen] = useState(screenProp || null);
  const screen = effectiveScreen; // null = single, 1 = primary, 2 = secondary
  const isLight = useIsLight();
  const C = isLight ? FS_LIGHT : FS_DARK;
  const dualMode = screen === 1 || screen === 2;
  const showRoutine = screen === 2 || (!screen && view === 'routine');
  const screen2WindowRef = useRef(null);

  // BroadcastChannel for dual-screen date sync
  const channelRef = useRef(null);
  useEffect(() => {
    channelRef.current = new BroadcastChannel('gpdash-huddle-sync');
    channelRef.current.onmessage = (e) => {
      if (e.data.type === 'navigate' && onNavigateDay) onNavigateDay(e.data.direction);
      if (e.data.type === 'exit') onExit?.();
    };
    return () => channelRef.current?.close();
  }, [onNavigateDay, onExit]);

  const syncNavigate = (dir) => {
    onNavigateDay?.(dir);
    channelRef.current?.postMessage({ type: 'navigate', direction: dir });
  };

  const openingScreen2Ref = useRef(false);

  const openScreen2 = () => {
    openingScreen2Ref.current = true;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    // Pass current viewing date to screen 2
    const dateParam = viewingDateProp ? `&date=${toLocalIso(viewingDateProp)}` : '';
    setTimeout(() => {
      const w = window.open(window.location.origin + `/?huddle=2${dateParam}`, 'gpdash-screen2', 'popup=yes');
      screen2WindowRef.current = w;
      setEffectiveScreen(1); // This screen becomes screen 1
      openingScreen2Ref.current = false;
    }, 100);
  };

  const exitDual = () => {
    channelRef.current?.postMessage({ type: 'exit' });
    screen2WindowRef.current?.close();
    onExit?.();
  };

  const ensureArray = (val) => { if (!val) return []; if (Array.isArray(val)) return val; return Object.values(val); };
  const allClinicians = ensureArray(data?.clinicians);
  const realToday = useMemo(() => { const d = new Date(); d.setHours(0,0,0,0); return d; }, []);
  const today = useMemo(() => { if (viewingDateProp) { const d = new Date(viewingDateProp); d.setHours(0,0,0,0); return d; } return realToday; }, [viewingDateProp, realToday]);
  const dayName = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][today.getDay()];
  const dateKey = toLocalIso(today);
  const todayDateStr = useMemo(() => toHuddleDateStr(today), [today]);
  const hs = useMemo(() => data?.huddleSettings || {}, [data?.huddleSettings]);
  // Practice site list — used by useMemos and helpers further down. Must
  // be declared BEFORE any useMemo that references it: minified production
  // builds run dependency-array evaluation immediately, which hits the TDZ
  // for any const declared later in the function. (This was previously
  // declared near the bottom, which threw "Cannot access 'sites' before
  // initialization" once the file was minified.)
  const sites = useMemo(() => data?.roomAllocation?.sites || [], [data?.roomAllocation?.sites]);
  const siteCol = (name) => getSiteColour(name, sites);
  const messages = liveNotices(ensureArray(data?.huddleMessages || []));

  // Fullscreen API — skip in dual mode (use CSS overlay instead)
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  // Same idiom for exitDual: it is rebuilt every render, so depending on it
  // directly would tear down and re-register the fullscreen and keydown
  // listeners on every render.
  const exitDualRef = useRef(exitDual);
  exitDualRef.current = exitDual;
  useEffect(() => {
    const el = containerRef.current;
    if (!dualMode && !screen) {
      if (el?.requestFullscreen) el.requestFullscreen().catch(() => {});
    }
    const onFs = () => {
      if (!document.fullscreenElement && !openingScreen2Ref.current && !dualMode) {
        onExitRef.current();
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    const onKey = (e) => {
      if (e.key === 'Escape') { if (dualMode || screen) exitDualRef.current(); else onExitRef.current(); return; }
      // The board covers the page: keep Tab on the board's own controls.
      if (e.key === 'Tab' && el) {
        const stops = [...el.querySelectorAll('button:not([disabled]), a[href]')];
        if (!stops.length) return;
        const at = stops.indexOf(document.activeElement);
        if (e.shiftKey ? at <= 0 : at === stops.length - 1 || at < 0) { e.preventDefault(); stops[e.shiftKey ? stops.length - 1 : 0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('keydown', onKey); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  }, [dualMode, screen]);

  // Focus moves onto the board while it is up and goes back to where it
  // was when the board closes.
  useEffect(() => {
    const before = document.activeElement;
    containerRef.current?.focus({ preventScroll: true });
    // The page underneath must not scroll, or show its scrollbar, behind the board.
    const root = document.documentElement;
    const was = { overflow: root.style.overflow, scrollbarGutter: root.style.scrollbarGutter };
    root.style.overflow = 'hidden';
    root.style.scrollbarGutter = 'auto';
    return () => { Object.assign(root.style, was); if (before && before.isConnected) before.focus?.({ preventScroll: true }); };
  }, []);

  // Demand + weather (practice-specific lat/lon + LEA holidays + calibration)
  useEffect(() => {
    let stale = false;
    async function load() {
      const lat = data?._v4?.practiceLatitude;
      const lon = data?._v4?.practiceLongitude;
      const w = await getWeatherForecast(16, lat, lon);
      const opts = {};
      if (data?._v4?.demandSettings) opts.demandSettings = data._v4.demandSettings;
      if (data?._v4?.practiceAdminDistrict) {
        const cal = getSchoolHolidaysForLEA(data._v4.practiceAdminDistrict);
        if (cal?.ranges) opts.schoolHolidayRanges = cal.ranges;
      }
      if (typeof data?._v4?.practiceListSize === 'number') {
        opts.listSize = data._v4.practiceListSize;
      }
      const todayDk = toLocalIso(today);
      const todayW = w?.[todayDk] || null;
      const todayPred = predictDemand(today, todayW, opts);
      const chartDays = [];
      for (let i = 14; i >= 1; i--) {
        const d = new Date(today); d.setDate(d.getDate() - i);
        const isWE = d.getDay() === 0 || d.getDay() === 6;
        const dk = toLocalIso(d);
        const pred = isWE ? null : predictDemand(d, w?.[dk] || null, opts);
        chartDays.push({ predicted: pred?.predicted||null, date: d, dk, dayName: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()], dayNum: d.getDate(), isPast: true, isToday: false, isBH: pred?.isBankHoliday||false, isWE, confidence: pred?.confidence||{low:null,high:null} });
      }
      chartDays.push({ ...todayPred, date: today, dk: todayDk, dayName: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][today.getDay()], dayNum: today.getDate(), isPast: false, isToday: true, isBH: false, isWE: false, weather: todayW });
      for (let i = 1; i <= 14; i++) {
        const d = new Date(today); d.setDate(d.getDate() + i);
        const isWE = d.getDay() === 0 || d.getDay() === 6;
        const dk = toLocalIso(d);
        const pred = isWE ? null : predictDemand(d, w?.[dk] || null, opts);
        chartDays.push({ predicted: pred?.predicted||null, date: d, dk, dayName: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()], dayNum: d.getDate(), isPast: false, isToday: false, isBH: pred?.isBankHoliday||false, isWE, confidence: pred?.confidence||{low:null,high:null} });
      }
      if (!stale) setDemandData({ today: { ...todayPred, weather: todayW }, chartDays, weatherFailed: !w });
    }
    load().catch((err) => { if (!stale) setDemandData({ error: err?.message || 'unknown error' }); });
    return () => { stale = true; };
  }, [today, data?._v4?.demandSettings, data?._v4?.practiceAdminDistrict, data?._v4?.practiceLatitude, data?._v4?.practiceLongitude, data?._v4?.practiceListSize]);

  // Chart.js
  useEffect(() => {
    if (!demandData?.chartDays || !chartRef.current) return;
    let stale = false;
    const loadChart = async () => {
      try { await loadChartLib(); } catch (err) { if (!stale) setChartError(err.message); return; }
      // The view can change while the library downloads.
      if (stale || !chartRef.current) return;
      setChartError(null);
      if (chartInstance.current) chartInstance.current.destroy();
      // Axis lettering at board scale: the same unit the rest of the board uses.
      const tick = Math.max(12, Math.round(Math.min(window.innerWidth / 100, window.innerHeight / 62.5) * 0.95));
      const days = demandData.chartDays;
      const todayIdx = days.findIndex(d => d.isToday);
      const isClosed = days.map(d => d.isWE || d.isBH);
      const isBH = days.map(d => d.isBH);
      const labels = days.map(d => d.isBH ? 'BH' : d.isWE ? d.dayName : `${d.dayName} ${d.dayNum}`);
      const values = days.map((d, i) => isClosed[i] ? null : d.predicted);
      const lows = days.map((d, i) => isClosed[i] ? null : d.confidence?.low);
      const highs = days.map((d, i) => isClosed[i] ? null : d.confidence?.high);
      chartInstance.current = new window.Chart(chartRef.current, {
        type: 'line',
        data: { labels, datasets: [
          { data: highs, fill: '+1', backgroundColor: 'rgba(56,189,248,0.07)', borderWidth: 0, pointRadius: 0, tension: 0.3, spanGaps: true },
          { data: lows, fill: false, borderWidth: 0, pointRadius: 0, tension: 0.3, spanGaps: true },
          { data: values, borderWidth: 2.5, tension: 0.3, spanGaps: false, borderColor: '#38bdf8',
            pointRadius: (ctx) => { if (values[ctx.dataIndex] === null) return 0; return ctx.dataIndex === todayIdx ? 8 : 2.5; },
            pointBackgroundColor: (ctx) => ctx.dataIndex === todayIdx ? '#f59e0b' : ctx.dataIndex < todayIdx ? C.textDim : '#38bdf8',
            pointBorderColor: (ctx) => ctx.dataIndex === todayIdx ? '#fbbf24' : 'transparent',
            pointBorderWidth: (ctx) => ctx.dataIndex === todayIdx ? 4 : 0,
            segment: { borderColor: (ctx) => ctx.p0DataIndex < todayIdx ? C.textDim : '#38bdf8', borderDash: (ctx) => ctx.p0DataIndex >= todayIdx ? [5,4] : undefined },
          },
        ]},
        plugins: [{
          id: 'shade', beforeDraw(chart) {
            const ctx = chart.ctx, xs = chart.scales.x, ys = chart.scales.y, bw = (xs.getPixelForValue(1) - xs.getPixelForValue(0)) * 0.5;
            ctx.save(); for (let i = 0; i < isClosed.length; i++) { if (isClosed[i]) { const x = xs.getPixelForValue(i); ctx.fillStyle = isBH[i] ? C.gridBH : C.grid; ctx.fillRect(x-bw, ys.top, bw*2, ys.bottom-ys.top); if (isBH[i]) { ctx.fillStyle = '#f59e0b33'; ctx.fillRect(x-bw, ys.top, bw*2, 3); } } } ctx.restore();
          }
        }, {
          id: 'todayLine', afterDraw(chart) {
            const ctx = chart.ctx, x = chart.scales.x.getPixelForValue(todayIdx), y = chart.scales.y;
            ctx.save(); ctx.beginPath(); ctx.setLineDash([3,3]); ctx.strokeStyle = '#f59e0b44'; ctx.lineWidth = 1; ctx.moveTo(x, y.top); ctx.lineTo(x, y.bottom); ctx.stroke(); ctx.restore();
          }
        }],
        options: { responsive: true, maintainAspectRatio: false, animation: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? false : { duration: 1200 },
          plugins: { legend: { display: false }, tooltip: { enabled: false } },
          scales: {
            x: { ticks: { font: { size: tick }, color: (ctx) => { if (isBH[ctx.index]) return '#f59e0b88'; if (isClosed[ctx.index]) return C.textFaint; if (ctx.index === todayIdx) return C.today; return C.textDim; }, maxRotation: 0 }, grid: { display: false } },
            y: { position: 'right', suggestedMin: 40, suggestedMax: 220, ticks: { font: { size: tick }, color: C.textDim, stepSize: 40 }, grid: { color: C.grid, lineWidth: 0.5 }, border: { display: false } },
          },
        },
      });
    };
    loadChart();
    return () => { stale = true; if (chartInstance.current) { chartInstance.current.destroy(); chartInstance.current = null; } };
    // C is one of two module-level constants selected by isLight, so it is a
    // stable reference and adding it changes nothing about when this reruns.
  }, [demandData, isLight, C, showRoutine, chartTry]);

  // ── Who's in ──────────────────────────────────────────────────
  const visibleStaff = allClinicians.filter(c => c.showWhosIn !== false && c.status !== 'left' && c.status !== 'administrative');
  const todayCsvClinicians = useMemo(() => { if (!huddleData?.dates?.includes(todayDateStr)) return []; return getCliniciansForDate(huddleData, todayDateStr); }, [huddleData, todayDateStr]);
  const csvPresentIds = useMemo(() => { const s = new Set(); allClinicians.forEach(c => { if (todayCsvClinicians.some(n => matchesStaffMember(n, c))) s.add(c.id); }); return s; }, [allClinicians, todayCsvClinicians]);
  const hasCSV = todayCsvClinicians.length > 0;
  const csvLocationMap = useMemo(() => { if (!huddleData?.dates?.includes(todayDateStr)) return {}; return getClinicianLocationsForDate(huddleData, todayDateStr); }, [huddleData, todayDateStr]);
  const personLocationMap = useMemo(() => { const map = {}; allClinicians.forEach(p => { Object.entries(csvLocationMap).forEach(([csvName, loc]) => { if (matchesStaffMember(csvName, p)) map[p.id] = loc; }); }); return map; }, [allClinicians, csvLocationMap]);
  const absenceMap = useMemo(() => { const m = {}; ensureArray(data.plannedAbsences).forEach(a => { if (dateKey >= a.startDate && dateKey <= a.endDate) m[a.clinicianId] = a.reason || 'Leave'; }); return m; }, [data.plannedAbsences, dateKey]);
  const handAway = useMemo(() => { const ids = new Set(); ensureArray(data.plannedAbsences).forEach(a => { if (dateKey >= a.startDate && dateKey <= a.endDate && a.source !== 'teamnet' && a.session !== 'am' && a.session !== 'pm') ids.add(a.clinicianId); }); return ids; }, [data.plannedAbsences, dateKey]);
  const categories = useMemo(() => {
    const inP = [], leave = [], off = [];
    visibleStaff.forEach(p => {
      if (p.longTermAbsent || p.status === 'longTermAbsent') { leave.push({ person: p, reason: 'LTA' }); return; }
      // Same order as Today and Buddy cover: manual change, hand-entered
      // absence, then EMIS, then TeamNet leave.
      const manual = manualStateFor(data, dateKey, dayName, p.id);
      if (manual === 'absent') { leave.push({ person: p, reason: absenceMap[p.id] || 'Absent' }); return; }
      if (manual === 'present') { inP.push({ person: p }); return; }
      if (manual === 'dayoff') { off.push({ person: p }); return; }
      if (handAway.has(p.id)) { leave.push({ person: p, reason: absenceMap[p.id] || 'Absent' }); return; }
      if (hasCSV && csvPresentIds.has(p.id)) { inP.push({ person: p }); return; }
      if (absenceMap[p.id]) { leave.push({ person: p, reason: absenceMap[p.id] }); return; }
      if (!hasCSV && p.buddyCover && ensureArray(data.weeklyRota?.[dayName])?.includes(p.id)) { inP.push({ person: p }); return; }
      off.push({ person: p });
    });
    return { inPractice: inP, leaveAbsent: leave, dayOff: off };
  }, [visibleStaff, csvPresentIds, absenceMap, handAway, data, dateKey, hasCSV, dayName]);
  // Sort by configured site order from data.roomAllocation.sites. Unknown
  // CSV-only locations sort to the end alphabetically.
  const fsSiteOrder = useMemo(() => {
    const map = {};
    sites.forEach((s, i) => { map[s.name] = i; });
    return map;
  }, [sites]);
  const fsSortByLoc = (arr) => arr.sort((a, b) => {
    const locA = personLocationMap[a.person.id];
    const locB = personLocationMap[b.person.id];
    const la = fsSiteOrder[locA] ?? (locA ? 100 : 999);
    const lb = fsSiteOrder[locB] ?? (locB ? 100 : 999);
    if (la !== lb) return la - lb;
    return (locA || '').localeCompare(locB || '');
  });

  // ── Capacity ──────────────────────────────────────────────────
  const saved = useMemo(() => hs?.savedSlotFilters || {}, [hs]);
  const displayDate = huddleData?.dates?.includes(todayDateStr) ? todayDateStr : null;
  const capacity = huddleData && displayDate ? getHuddleCapacity(huddleData, displayDate, hs, saved.urgent || null) : null;
  const urgentAm = (capacity?.am?.total||0) + (capacity?.am?.embargoed||0) + (capacity?.am?.booked||0);
  const availAm = (capacity?.am?.total||0) + (capacity?.am?.embargoed||0), bookedAm = capacity?.am?.booked||0;
  const urgentPm = (capacity?.pm?.total||0) + (capacity?.pm?.embargoed||0) + (capacity?.pm?.booked||0);
  const availPm = (capacity?.pm?.total||0) + (capacity?.pm?.embargoed||0), bookedPm = capacity?.pm?.booked||0;
  const todayDayName = dayName;
  const expectedAm = hs.expectedCapacity?.[todayDayName]?.am || 0;
  const expectedPm = hs.expectedCapacity?.[todayDayName]?.pm || 0;
  const amBand = getBand(urgentAm, expectedAm);
  const pmBand = getBand(urgentPm, expectedPm);

  // ── Routine ───────────────────────────────────────────────────
  const knownSlotTypes = useMemo(() => hs?.knownSlotTypes || [], [hs]);
  const allSlotsOverrides = useMemo(() => { const o={}; knownSlotTypes.forEach(s=>{o[s]=true;}); if(huddleData?.allSlotTypes) huddleData.allSlotTypes.forEach(s=>{o[s]=true;}); return o; }, [knownSlotTypes, huddleData]);
  const effectiveRoutineOverrides = saved.routine || allSlotsOverrides;
  const routineDays = useMemo(() => huddleData ? getNDayAvailability(huddleData, hs, 30, effectiveRoutineOverrides) : [], [huddleData, hs, effectiveRoutineOverrides]);
  const routineGauges = useMemo(() => {
    // The same marks as the rings on Today, so the wall never disagrees.
    const marks = ringThresholds(hs?.routineRings);
    return [{label:'0–7 days',start:0,end:7},{label:'8–14 days',start:7,end:14},{label:'15–21 days',start:14,end:21},{label:'22–28 days',start:21,end:28}].map(({label,start,end},i)=>{
      const slice=routineDays.slice(start,end).filter(d=>d.available!==null&&!d.isWeekend);
      const avail=slice.reduce((s,d)=>s+(d.available||0)+(d.embargoed||0),0), booked=slice.reduce((s,d)=>s+(d.booked||0),0), total=avail+booked;
      const pct=total>0?Math.round((avail/total)*100):0, state=ringState(pct, marks[i]);
      return {label,pct,state};
    });
  }, [routineDays, hs?.routineRings]);
  const routineBarMax = useMemo(() => Math.max(...routineDays.filter(d=>d.available!==null&&!d.isWeekend).map(d=>(d.available||0)+(d.embargoed||0)+(d.booked||0)),1), [routineDays]);
  const capacityCards = hs?.capacityCards || DEFAULT_CAPACITY_CARDS;
  const cardData = useMemo(() => { if(!huddleData) return []; return capacityCards.map(card=>{ const ov=saved[card.id]||allSlotsOverrides; const cardDays=card.days||14; const days=getNDayAvailability(huddleData,hs,cardDays,ov); const w=days.filter(d=>d.available!==null&&!d.isWeekend); return {...card,cardDays,avail:w.reduce((s,d)=>s+(d.available||0),0),emb:w.reduce((s,d)=>s+(d.embargoed||0),0),booked:w.reduce((s,d)=>s+(d.booked||0),0)}; }); }, [huddleData,hs,capacityCards,saved,allSlotsOverrides]);

  // ── Demand derived ────────────────────────────────────────────
  const t = demandData?.today;
  const dowIdx = today.getDay()>0&&today.getDay()<6?(today.getDay()+6)%7:0;
  // "Typical day this month" = baseline + dow effect + month effect, derived
  // from the same per-practice prediction shown above. Earlier this used the
  // raw module-level BASELINE/DOW_EFFECTS/MONTH_EFFECTS constants which are
  // Winscombe-shaped and ignore the practice's own demand_settings — every
  // practice was seeing Winscombe's "typical Monday" no matter what their
  // own data said.
  const typicalDayMonth = (() => {
    if (dowIdx >= 5 || !t?.factors) return 0;
    const b = t.factors.baseline || 0;
    const d = t.factors.dayOfWeek?.effect || 0;
    const m = t.factors.month?.effect || 0;
    return Math.round(b + d + m);
  })();
  const vsPct = t&&typicalDayMonth>0?Math.round(((t.predicted-typicalDayMonth)/typicalDayMonth)*100):0;
  const tw = demandData?.today?.weather;
  const topFactors = useMemo(() => { if(!t?.factors) return []; const f=t.factors, list=[]; if(f.dayOfWeek) list.push({label:f.dayOfWeek.day,effect:f.dayOfWeek.effect,desc:'day of week'}); if(f.month) list.push({label:MONTH_SHORT[f.month.month-1],effect:f.month.effect,desc:'seasonal'}); if(f.trend) list.push({label:'Trend',effect:f.trend.effect,desc:'growth'}); if(f.weather) list.push({label:`${Math.round(f.weather.actualTemp)}°C`,effect:f.weather.tempEffect,desc:'temperature'}); if(f.endOfMonth) list.push({label:`${today.getDate()}th`,effect:f.endOfMonth,desc:'end of month'}); if(f.firstDayBack) list.push({label:'1st back',effect:f.firstDayBack,desc:'after bank hol'}); if(f.schoolHoliday) list.push({label:'School hol',effect:f.schoolHoliday,desc:'holidays'}); if(f.firstWeekBack) list.push({label:'Term starts',effect:f.firstWeekBack,desc:'first week back'}); if(f.shortWeek) list.push({label:`${f.shortWeek.workingDays}d week`,effect:f.shortWeek.effect,desc:'short week'}); list.sort((a,b)=>Math.abs(b.effect)-Math.abs(a.effect)); return list.slice(0,5); }, [t, today]);

  // ── Summary derived ─────────────────────────────────────────────
  // How many of the predicted requests would want an urgent appointment.
  const convRate = hs?.demandCapacity?.conversionRate ?? 0.25;
  const predicted = t ? Math.round(t.predicted) : 0;
  const urgentTotal = urgentAm + urgentPm;
  const needed = Math.round(predicted * convRate);
  // Urgent slots against what predicted demand would need. A different
  // question from the gauge (slots against the target), so its tile says
  // "against predicted demand" in words and carries its own colour.
  const dcSettings = hs?.demandCapacity || {};
  const coverage = needed > 0 ? Math.round((urgentTotal / needed) * 100) : null;
  const coverState = coverage == null || !capacity ? null : coverage >= (dcSettings.greenPct ?? 100) ? 'ok' : coverage >= (dcSettings.amberPct ?? 80) ? 'tight' : 'short';

  // The gauge: the day's urgent slots against the day's target. Its number
  // is the whole day; its colour is the worse of the two sessions, so a
  // strong morning cannot paint a short afternoon green.
  const totalTarget = expectedAm + expectedPm;
  const cPct = capacity && totalTarget > 0 ? Math.round((urgentTotal / totalTarget) * 100) : null;
  const sessionBands = [expectedAm > 0 ? amBand.label : null, expectedPm > 0 ? pmBand.label : null].filter(Boolean);
  const worstBand = ['Short', 'Tight', 'Good', 'Over'].find(l => sessionBands.includes(l)) || null;
  const dayState = !capacity || !worstBand ? 'none' : BAND_STATE[worstBand];
  const dayGap = totalTarget - urgentTotal;
  const dayChip = !capacity || totalTarget <= 0 ? null
    : dayGap > 0 ? `${dayGap} short`
    : (worstBand === 'Short' || worstBand === 'Tight') ? `${amBand.label === worstBand ? 'Morning' : 'Afternoon'} ${worstBand.toLowerCase()}`
    : dayGap < 0 ? `${-dayGap} over` : 'On target';

  // ── In today, by site ─────────────────────────────────────────
  const inBySite = [];
  fsSortByLoc([...categories.inPractice]).forEach(e => {
    const site = personLocationMap[e.person.id] || null;
    let g = inBySite.find(x => x.site === site);
    if (!g) { g = { site, colour: site ? siteCol(site) : null, people: [] }; inBySite.push(g); }
    g.people.push(e.person);
  });
  const awayCount = categories.leaveAbsent.length + categories.dayOff.length;
  // People away and people in, listed: a full house leaves less room for notices.
  const listed = categories.inPractice.length + categories.leaveAbsent.length;
  // The people who are in come first: their size goes by how many of them
  // there are, a long list of people away is set smaller on its own, and
  // useFit shrinks the lot until it fits the panel.
  const peopleRef = useFit();
  const dens = categories.inPractice.length <= 12 ? 1 : categories.inPractice.length <= 24 ? 0.8 : 0.64;
  const awayDens = categories.leaveAbsent.length <= 6 ? 1 : categories.leaveAbsent.length <= 14 ? 0.85 : 0.72;
  // The rings and cards over the routine bars shrink the same way when the
  // practice has more cards than the panel has room for.
  const routineRef = useFit();
  const fullName = (p) => p.title ? `${p.title} ${p.name}` : p.name;

  const uploadedAt = data?.huddleCsvUploadedAt ? new Date(data.huddleCsvUploadedAt) : null;
  const navBtn = { minWidth: 44, padding: '0 8px', fontSize: 22, lineHeight: 1 };
  const cols = screen === 1 ? 'minmax(0, 1.1fr) minmax(0, 1.4fr)'
    : screen === 2 ? 'minmax(0, 1fr) minmax(0, 2fr)'
    : showRoutine ? 'minmax(0, 1fr)'
    : 'minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 1.1fr)';
  const showToday = screen !== 2 && !showRoutine;   // the gauge and the two sessions
  const showPeople = screen === 2 || (!screen && !showRoutine); // in today and notices

  const sessions = [
    { label: 'Morning', slots: urgentAm, avail: availAm, booked: bookedAm, target: expectedAm, band: amBand, data: capacity?.am, session: 'am' },
    { label: 'Afternoon', slots: urgentPm, avail: availPm, booked: bookedPm, target: expectedPm, band: pmBand, data: capacity?.pm, session: 'pm' },
  ];

  return (
    <div ref={containerRef} role="dialog" aria-modal="true" aria-label="Wall board" tabIndex={-1} className="wb-root sl-page fixed inset-0 z-[9999]" style={{ outline: 'none', background: 'var(--app-bg)', color: 'var(--g-text-hi)', fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      {/* Every size on the board is a multiple of --wu, a hundredth of the
          board's own width (or 1.6 of its height, whichever is smaller). It
          is measured from the board, not the window, so the page zoom the
          app applies on wide screens cannot push the board off the wall. */}
      <style>{`
        .wb-root{container-type:size;overflow:hidden}
        .wb-inner{--wu:min(1vw,1.6vh);--wh:1vh;height:100%;display:flex;flex-direction:column;box-sizing:border-box}
        @supports (width:1cqw){.wb-inner{--wu:min(1cqw,1.6cqh);--wh:1cqh}}
        .wb-main{display:grid;flex:1;min-height:0}
        .wb-col{min-width:0;min-height:0;display:flex;flex-direction:column}
        .wb-scroll{overflow-y:auto;min-height:0}
        .wb-logo svg{width:100%;height:100%;display:block}
        .wb-notices{max-height:calc(var(--wh) * 44)}
        [data-tight] .wb-extra{display:none !important}
        .wb-live{animation:wbLive 2s ease infinite}
        .wb-in{animation:wbIn 0.5s ease both}
        @keyframes wbLive{0%,100%{opacity:1}50%{opacity:0.3}}
        @keyframes wbIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
        @keyframes wbGrow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
        @media (max-width:900px){
          .wb-root{overflow-y:auto}
          .wb-inner{--wu:9px;height:auto;min-height:100%}
          .wb-main{grid-template-columns:minmax(0,1fr) !important;flex:none}
          .wb-col{min-height:auto}
          .wb-notices{max-height:none}
          .wb-routine,.wb-forecast{flex:none !important}
          .wb-forecast{min-height:320px}
          .wb-root .sl-btn{min-height:44px;min-width:44px}
          .wb-root .sl-seg > button{min-height:44px !important}
        }
        @media (prefers-reduced-motion:reduce){.wb-live,.wb-in,.wb-grow{animation:none !important}}
      `}</style>
      <div className="wb-inner" style={{ padding: `${u(24, 10)} ${u(36, 12)}`, gap: u(20, 10) }}>

      {/* ── Top row: logo and date; state of the data, controls, exit ── */}
      <div className="sl-sb" style={{ flex: 'none', flexWrap: 'wrap', gap: `${u(10, 6)} ${u(22, 10)}` }}>
        <div className="sl-r" style={{ gap: u(22, 10), flexWrap: 'wrap', minWidth: 0 }}>
          <div className="sl-r" style={{ gap: u(10, 6) }}>
            <span className="wb-logo" aria-hidden="true" style={{ width: u(44, 26), height: u(44, 26), display: 'block' }}><GridIcon size={36} /></span>
            <span style={{ fontSize: u(28, 16), lineHeight: 1 }}>
              <span className="sl-m" style={{ color: 'var(--sl-ok-fg)' }}>[</span>
              <span className="sl-m" style={{ fontWeight: 700, color: 'var(--g-text-max)' }}>GP</span>
              <span className="sl-m" style={{ color: 'var(--sl-ok-fg)' }}>]</span>
              <span className="sl-h" style={{ fontWeight: 200, letterSpacing: 3, color: 'var(--sl-ok-fg)', marginLeft: 3 }}>DASH</span>
            </span>
          </div>
          <div className="sl-r" style={{ gap: u(10, 6) }}>
            {(onNavigateDay || screen === 2) && <button type="button" onClick={() => syncNavigate(-1)} className="sl-btn" style={navBtn} aria-label="Previous day">‹</button>}
            <span className="sl-h" style={{ fontSize: u(30, 18), fontWeight: 500, color: 'var(--g-text-max)', whiteSpace: 'nowrap' }} title={today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}>
              {dayName} {today.getDate()} {today.toLocaleDateString('en-GB', { month: 'long' })}
            </span>
            {(onNavigateDay || screen === 2) && <button type="button" onClick={() => syncNavigate(1)} className="sl-btn" style={navBtn} aria-label="Next day">›</button>}
          </div>
        </div>
        <div className="sl-r" style={{ gap: u(18, 8), flexWrap: 'wrap', justifyContent: 'flex-end', minWidth: 0 }}>
          <span className="sl-d" style={{ fontSize: u(16, 12), lineHeight: 1.3, textAlign: 'right' }}>
            <span className="sl-r" style={{ gap: 6, justifyContent: 'flex-end' }}>
              <span className="wb-live" aria-hidden="true" style={{ width: u(10, 7), height: u(10, 7), borderRadius: '50%', background: 'var(--sl-ok)' }} />
              Live{tw ? ` · ${Math.round(tw.temp)}°C, feels ${Math.round(tw.feelsLike)}°C${tw.precipMm > 0 ? `, ${Math.round(tw.precipMm)}mm rain` : ''}` : demandData?.weatherFailed ? ' · weather unavailable' : ''}
            </span>
            {uploadedAt && <span style={{ display: 'block', whiteSpace: 'nowrap' }}>Report updated {uploadedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}{toLocalIso(uploadedAt) !== toLocalIso(realToday) ? ` ${uploadedAt.getDate()} ${MONTH_SHORT[uploadedAt.getMonth()]}` : ''}</span>}
          </span>
          <LiveClock />
          {!screen && <Seg small label="Wall board view" value={view} onChange={setView} options={[{ id: 'today', label: 'Today' }, { id: 'routine', label: 'Routine' }]} />}
          {!screen && !dualMode && (
            <button type="button" onClick={openScreen2} className="sl-btn sl-btn-sm" aria-label="Open on two screens" title="Two screens: open the second half of the board in a window for another screen" style={{ padding: '0 9px' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2" y="3" width="8" height="18" rx="1" /><rect x="14" y="3" width="8" height="18" rx="1" /></svg>
            </button>
          )}
          {dualMode && screen !== 2 && <>
            <span className="sl-r" style={{ gap: 6, color: 'var(--sl-ok-fg)', fontSize: u(16, 12) }}>Screen 1</span>
            <button type="button" onClick={() => containerRef.current?.requestFullscreen?.().catch(() => {})} className="sl-btn sl-btn-sm">Full screen</button>
          </>}
          {screen === 2 && <span className="sl-r" style={{ gap: 6, color: 'var(--sl-ok-fg)', fontSize: u(16, 12) }}>Screen 2</span>}
          <button type="button" onClick={screen === 2 ? onExit : exitDual} className="sl-btn sl-btn-sm">Exit wall board</button>
        </div>
      </div>

      <div className="wb-main" style={{ gridTemplateColumns: cols, gap: u(20, 10) }}>

        {/* ── The gauge: the day in one number ── */}
        {showToday && (
          <section className="sl-panel wb-col wb-scroll wb-in" style={{ padding: `${u(18, 12)} ${u(24, 14)}`, alignItems: 'center', gap: u(8, 4) }}>
            <span className="sl-k" style={{ fontSize: u(16, 11), marginTop: 'auto' }}>Urgent on the day</span>
            <WallGauge pct={cPct} state={dayState} caption={totalTarget > 0 ? 'of the urgent target' : 'no urgent target set'} />
            {capacity && <span style={{ fontSize: u(28, 16), color: 'var(--g-text-hi)', textAlign: 'center' }}>
              {totalTarget > 0
                ? <><b style={{ color: 'var(--g-text-max)' }}>{urgentTotal}</b> of <b style={{ color: 'var(--g-text-max)' }}>{totalTarget}</b> urgent slots</>
                : <><b style={{ color: 'var(--g-text-max)' }}>{urgentTotal}</b> urgent {urgentTotal === 1 ? 'slot' : 'slots'}</>}
            </span>}
            {dayChip && <SolidChip state={dayState} size={24}>{dayChip}</SolidChip>}
            {!capacity && <span className="sl-d" style={{ fontSize: u(18, 12), textAlign: 'center' }}>No appointment report covers this day.</span>}

            <div style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: u(10, 6), marginTop: u(12, 8), marginBottom: t ? undefined : 'auto' }}>
              {[
                { label: 'Predicted demand', value: predicted || '–', sub: 'requests today' },
                { label: 'Against predicted demand', value: coverState ? `${coverage}%` : '–', state: coverState,
                  sub: !capacity ? 'no report for this day' : needed > 0 ? `${urgentTotal} urgent slots, about ${needed} needed` : 'no prediction for this day',
                  title: needed > 0 ? `${predicted} requests predicted, ${Math.round(convRate * 100)}% of them expected to need an urgent appointment, so about ${needed}. This is a different measure from the gauge, which compares urgent slots with your target.` : undefined },
                { label: 'Routine, 28 days', value: !huddleData ? '–' : routineDays.slice(0, 28).filter(d => d.available !== null && !d.isWeekend).reduce((s, d) => s + (d.available || 0) + (d.embargoed || 0), 0), sub: 'available' },
                { label: 'Clinicians in', value: categories.inPractice.length, sub: `of ${visibleStaff.length}`, title: 'Everyone shown on the board, not only those in buddy cover' },
              ].map((s, i) => (
                <div key={i} className="sl-in" title={s.title} style={{ padding: `${u(8, 5)} ${u(14, 8)}`, lineHeight: 1.2 }}>
                  <div className="sl-d" style={{ fontSize: u(14, 11) }}>{s.label}</div>
                  <div className="sl-h" style={{ fontSize: u(28, 18), fontWeight: 500, color: s.state ? `var(--sl-${s.state}-fg)` : 'var(--g-text-max)', fontVariantNumeric: 'tabular-nums' }}>{s.value}</div>
                  <div className="sl-d" style={{ fontSize: u(13, 11) }}>{s.sub}</div>
                </div>
              ))}
            </div>
            {t && (
              <div style={{ width: '100%', marginTop: u(4, 3), marginBottom: 'auto' }}>
                <div style={{ fontSize: u(16, 12), fontWeight: 500, color: vsPct > 3 ? 'var(--sl-tight-fg)' : vsPct < -3 ? 'var(--sl-ok-fg)' : 'var(--g-text-mid)' }}>
                  {vsPct > 3 ? 'Busier than' : vsPct < -3 ? 'Quieter than' : 'About the same as'} a typical {dayName} in {today.toLocaleDateString('en-GB', { month: 'long' })}
                </div>
                {topFactors.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: u(6, 4), marginTop: u(6, 4) }}>
                    {topFactors.map((f, i) => (
                      <span key={i} title={f.desc} style={{ fontSize: u(13, 11), fontWeight: 500, padding: `1px ${u(7, 5)}`, borderRadius: 6, background: f.effect >= 0 ? 'var(--sl-short-soft)' : 'var(--sl-ok-soft)', color: f.effect >= 0 ? 'var(--sl-short-fg)' : 'var(--sl-ok-fg)' }}>
                        <span aria-hidden="true">{f.effect >= 0 ? '↑' : '↓'}</span> {f.label} {f.effect > 0 ? '+' : ''}{Math.round(f.effect)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* ── Morning and afternoon ── */}
        {showToday && (
          <div className="wb-col" style={{ gap: u(20, 10) }}>
            {sessions.map((s, si) => {
              const allCliniciansList = (s.data?.byClinician || []).map(c => {
                const matched = allClinicians.find(tc => matchesStaffMember(c.name, tc));
                const avail = (c.available || 0) + (c.embargoed || 0);
                return {
                  ...c,
                  displayName: matched?.name || c.name,
                  title: matched?.title || '',
                  role: matched?.role || '',
                  total: avail + (c.booked || 0),
                  avail,
                };
              }).filter(c => c.total > 0);
              const dutySlots = hs?.dutyDoctorSlot;
              const hasDuty = dutySlots && (!Array.isArray(dutySlots) || dutySlots.length > 0);
              const dutyDoc = hasDuty ? getDutyDoctor(huddleData, todayDateStr, s.session, dutySlots, allClinicians) : null;
              const dutyDisplay = dutyDoc ? (() => {
                const m = allClinicians.find(tc => matchesStaffMember(dutyDoc.name, tc));
                const dutyInList = allCliniciansList.find(c => matchesStaffMember(c.name, m || { name: dutyDoc.name }));
                return { name: m?.name || dutyDoc.name, title: m?.title, location: dutyDoc.location, total: dutyInList?.total || 0 };
              })() : null;

              // Remainder = everyone except duty doctor, sorted by available
              // urgent slots descending (most spare capacity first). Tie-break
              // on total slots so a busier clinician ranks above an emptier
              // one with equal availability.
              const clinicians = (dutyDisplay
                  ? allCliniciansList.filter(c => !matchesStaffMember(c.name, { name: dutyDisplay.name, aliases: [] }))
                  : allCliniciansList
                ).slice().sort((a, b) => (b.avail || 0) - (a.avail || 0) || (b.total || 0) - (a.total || 0));
              const state = capacity && s.target > 0 ? (BAND_STATE[s.band.label] || 'none') : 'none';
              const gap = s.target - s.slots;
              return (
                <div key={si} className="sl-in wb-col wb-in" style={{ flex: 1, padding: `${u(18, 12)} ${u(22, 14)}`, gap: u(6, 4), animationDelay: `${0.1 + si * 0.1}s` }}>
                  <span className="sl-sb">
                    <span style={{ fontSize: u(22, 15), color: 'var(--g-text-hi)' }}>{s.label}</span>
                    {capacity && s.target > 0 && <SolidChip state={state}>{gap > 0 ? `${gap} short` : gap < 0 && s.band.label === 'Over' ? `${-gap} over` : 'On target'}</SolidChip>}
                  </span>
                  <span className="sl-h" style={{ fontSize: u(96, 44), fontWeight: 500, lineHeight: 1, color: capacity ? 'var(--g-text-max)' : 'var(--g-text-mid)', fontVariantNumeric: 'tabular-nums' }}>{capacity ? s.slots : '–'}</span>
                  {capacity ? (
                    <span className="sl-d" style={{ fontSize: u(20, 13) }}>
                      {s.avail} free, {s.booked} booked
                      {s.target > 0 && <span style={{ fontSize: u(15, 12), whiteSpace: 'nowrap' }}> · target {s.target} · {s.band.label} {Math.round(s.band.pct)}%</span>}
                    </span>
                  ) : (
                    <span className="sl-d" style={{ fontSize: u(20, 13) }}>No appointment report{s.target > 0 ? ` · target ${s.target}` : ''}</span>
                  )}
                  {dutyDisplay ? (
                    <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: `0 ${u(12, 6)}`, fontSize: u(24, 15), marginTop: u(6, 3), color: 'var(--g-text-max)', minWidth: 0 }}>
                      <span className="sl-r" style={{ gap: u(10, 6), minWidth: 0 }}>
                        <Star />
                        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{dutyDisplay.title ? `${dutyDisplay.title} ` : ''}{dutyDisplay.name}</span>
                      </span>
                      <span className="sl-d" style={{ fontSize: u(16, 12), whiteSpace: 'nowrap' }}>Duty doctor{dutyDisplay.location ? `, ${dutyDisplay.location}` : ''} · {dutyDisplay.total} {dutyDisplay.total === 1 ? 'slot' : 'slots'}</span>
                    </span>
                  ) : hasDuty && capacity ? (
                    <span className="sl-d" style={{ fontSize: u(18, 13), marginTop: u(6, 3) }}>No duty doctor found</span>
                  ) : null}
                  <WallClinicians clinicians={clinicians} state={state} siteCol={siteCol} />
                </div>
              );
            })}
          </div>
        )}

        {/* ── In today, and the notices ── */}
        {showPeople && (
          <div className="wb-col" style={{ gap: u(20, 10) }}>
            <section ref={peopleRef} aria-label="In today" className="sl-panel wb-col wb-scroll wb-in" style={{ flex: 1, padding: `${u(18, 12)} ${u(24, 14)}`, gap: fu(14 * dens, 4), animationDelay: '0.2s' }}>
              <span className="sl-sb" style={{ flex: 'none', flexWrap: 'wrap', gap: `0 ${u(12, 6)}` }}>
                <span className="sl-h" style={{ fontSize: u(26, 16), fontWeight: 500, color: 'var(--g-text-max)' }}>In today</span>
                <span className="sl-d" style={{ fontSize: u(18, 13) }}>All clinicians: {categories.inPractice.length} in, {awayCount} away</span>
              </span>
              {inBySite.length === 0 && <span className="sl-d" style={{ fontSize: u(20, 13) }}>Nobody is recorded as in.</span>}
              {inBySite.map((g, gi) => (
                <div key={gi}>
                  <span className="sl-k" style={{ fontSize: fu(16 * dens, 11), color: g.colour ? `color-mix(in srgb, ${g.colour} 75%, var(--g-text-max))` : undefined }}>{g.site || 'Site not set'}</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: `${fu(8 * dens, 3)} ${fu(26 * dens, 10)}`, paddingTop: fu(7 * dens, 3) }}>
                    {g.people.map(p => (
                      <span key={p.id} className="sl-r" title={p.role || undefined} style={{ gap: fu(12 * dens, 6), fontSize: fu(22 * dens, 12), color: 'var(--g-text-hi)', minWidth: 0 }}>
                        <WallSq fit colour={g.colour} size={40 * dens}>{p.initials || initialsOf(p.name)}</WallSq>
                        <span style={{ lineHeight: 1.15, minWidth: 0, overflowWrap: 'anywhere' }}>
                          {fullName(p)}
                          {dens >= 0.8 && p.role && <span className="sl-d wb-extra" style={{ display: 'block', fontSize: fu(13, 11) }}>{p.role}</span>}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {awayCount > 0 && (
                <div>
                  <span className="sl-k" style={{ fontSize: fu(16, 11), color: 'var(--sl-short-fg)' }}>Away</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: `${fu(6 * awayDens, 3)} ${fu(24 * awayDens, 12)}`, paddingTop: fu(6 * awayDens, 3), fontSize: fu(18 * awayDens, 12) }}>
                    {categories.leaveAbsent.map(e => (
                      <span key={e.person.id} style={{ color: 'var(--g-text-hi)' }}>
                        {fullName(e.person)} <span className="sl-d">· {e.reason === 'LTA' ? 'Long-term absent' : labelReason(e.reason).replace(' — ', ', ')}</span>
                      </span>
                    ))}
                    {categories.dayOff.length > 0 && <span className="sl-d">{categories.leaveAbsent.length > 0 ? 'and ' : ''}{categories.dayOff.length} on a day off</span>}
                  </div>
                </div>
              )}
            </section>
            {/* A full house needs the room: fewer notices to the page. */}
            <WallNotices messages={messages} perPage={listed > 18 ? 2 : 3} />
          </div>
        )}

        {/* ── Routine capacity and the forecast ── */}
        {showRoutine && (
          <div className="wb-col" style={{ gap: u(20, 10) }}>
            <section ref={routineRef} aria-label="Routine capacity" className="sl-panel wb-col wb-scroll wb-in wb-routine" style={{ flex: screen === 2 ? '2.2 1 0' : '1.7 1 0', padding: `${u(22, 12)} ${u(24, 14)}`, gap: u(16, 8) }}>
              <span className="sl-sb" style={{ flex: 'none' }}>
                <span className="sl-h" style={{ fontSize: u(26, 16), fontWeight: 500, color: 'var(--g-text-max)' }}>Routine capacity</span>
                <span className="sl-d" style={{ fontSize: u(20, 13) }}>30-day overview</span>
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: `${fu(12, 8)} ${fu(28, 12)}`, flex: 'none', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', justifyContent: 'space-around', gap: fu(16, 8), flex: '1 1 0', minWidth: 'min(100%, 360px)' }}>
                {routineGauges.map((g, i) => <WallRing key={i} pct={g.pct} state={g.state} label={g.label} />)}
              </div>
              {cardData.length > 0 && (
                <div style={{ display: 'flex', gap: fu(12, 6), flex: '1.2 1 0', minWidth: 'min(100%, 320px)', flexWrap: 'wrap' }}>
                  {cardData.map(c => (
                    <div key={c.id} className="sl-in" style={{ flex: '1 1 0', minWidth: fu(190, 118), padding: `${fu(8, 6)} ${fu(10, 8)}`, textAlign: 'center' }}>
                      <div style={{ fontSize: fu(20, 13), fontWeight: 600, color: 'var(--g-text-max)' }}>{c.title}</div>
                      <div className="sl-d" style={{ fontSize: fu(13, 11), marginBottom: fu(6, 3) }}>{c.cardDays} days</div>
                      <div style={{ display: 'flex', justifyContent: 'center', gap: fu(6, 4) }}>
                        {[[c.avail, 'available', 'var(--sl-ok-soft)', 'var(--sl-ok-fg)'], [c.emb, 'embargoed', 'var(--sl-tight-soft)', 'var(--sl-tight-fg)'], [c.booked, 'booked', 'var(--sl-mute-soft)', 'var(--g-text-soft)']].map(([n, l, bg, fg]) => (
                          <div key={l}>
                            <div className="sl-h" style={{ background: bg, color: fg, fontWeight: 600, fontSize: fu(22, 14), borderRadius: 8, padding: `${fu(2, 1)} ${fu(8, 6)}` }}>{n}</div>
                            <div className="sl-d" style={{ fontSize: fu(13, 11), marginTop: 1 }}>{l}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              </div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 'clamp(90px, calc(var(--wh) * 14), 260px)' }}>
                <div className="sl-sb sl-d" style={{ fontSize: u(15, 11), marginBottom: u(14, 10), flexWrap: 'wrap' }}>
                  <span>All routine · 30 days</span>
                  <span className="sl-r" style={{ gap: u(14, 8) }}>
                    <span className="sl-r" style={{ gap: 5 }}><span style={{ width: 10, height: 8, borderRadius: 2, background: 'var(--sl-ok)' }} />Available</span>
                    <span className="sl-r" style={{ gap: 5 }}><span style={{ width: 10, height: 8, borderRadius: 2, background: 'var(--sl-tight)' }} />Embargoed</span>
                    <span className="sl-r" style={{ gap: 5 }}><span style={{ width: 10, height: 8, borderRadius: 2, background: BOOKED_FILL }} />Booked</span>
                  </span>
                </div>
                <div style={{ flex: 1, display: 'flex', alignItems: 'flex-end', gap: 1, position: 'relative' }}>
                  {[3, 7, 14, 21].map(th => {
                    if (routineDays.length <= th) return null;
                    const pctPos = ((th + 1) / routineDays.length) * 100;
                    return (
                      <div key={`t${th}`} style={{ position: 'absolute', top: 0, bottom: 0, left: `${pctPos}%`, zIndex: 1, pointerEvents: 'none' }}>
                        <div style={{ position: 'absolute', top: 0, bottom: 0, width: 1, background: 'var(--g-text-mid)', opacity: 0.4 }} />
                        <div className="sl-d" style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', top: u(-16, -14), fontSize: u(13, 11), fontWeight: 600, whiteSpace: 'nowrap' }}>{th}d</div>
                      </div>
                    );
                  })}
                  {routineDays.map((d, i) => {
                    if (d.isWeekend) return <div key={i} style={{ flex: 0.3 }} />;
                    const avail = d.available || 0, emb = d.embargoed || 0, bkd = d.booked || 0, total = avail + emb + bkd;
                    const weekStart = d.isMonday && i > 0 ? { marginLeft: 2, paddingLeft: 2, borderLeft: '1px solid var(--sl-line)' } : null;
                    if (total === 0) return <div key={i} style={{ flex: 1, ...weekStart }} />;
                    const pct = Math.max(4, (total / routineBarMax) * 100);
                    return (
                      <div key={i} title={`${d.dayName || ''} ${d.dayNum || ''}: ${avail} available, ${emb} embargoed, ${bkd} booked`} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%', ...weekStart }}>
                        <div className="wb-grow" style={{ height: `${pct}%`, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', transformOrigin: 'bottom', animation: `wbGrow 0.8s ease ${0.2 + i * 0.03}s both` }}>
                          {avail > 0 && <div style={{ height: `${(avail / total) * 100}%`, background: 'var(--sl-ok)', borderRadius: '2px 2px 0 0', minHeight: 1 }} />}
                          {emb > 0 && <div style={{ height: `${(emb / total) * 100}%`, background: 'var(--sl-tight)', minHeight: 1 }} />}
                          {bkd > 0 && <div style={{ height: `${(bkd / total) * 100}%`, background: BOOKED_FILL, borderRadius: '0 0 2px 2px', minHeight: 1 }} />}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', gap: 1, marginTop: u(4, 2) }}>
                  {routineDays.map((d, i) => {
                    if (d.isWeekend) return <div key={i} style={{ flex: 0.3 }} />;
                    return (
                      <div key={i} style={{ flex: 1, textAlign: 'center', lineHeight: 1.2, ...(d.isMonday && i > 0 ? { marginLeft: 2, paddingLeft: 2 } : null) }}>
                        <div style={{ fontSize: u(13, 11), color: i === 0 ? 'var(--g-text-max)' : 'var(--g-text-mid)', fontWeight: i === 0 ? 700 : 400 }}>{d.dayName?.charAt(0)}</div>
                        <div style={{ fontSize: u(12, 11), color: i === 0 ? 'var(--g-text-max)' : 'var(--g-text-mid)', fontWeight: i === 0 ? 600 : 400 }}>{d.dayNum}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            <section aria-label="14-day demand forecast" className="sl-panel wb-col wb-in wb-forecast" style={{ flex: '1 1 0', padding: `${u(22, 12)} ${u(24, 14)}`, gap: u(10, 6), animationDelay: '0.1s' }}>
              <span className="sl-sb" style={{ flex: 'none' }}>
                <span className="sl-h" style={{ fontSize: u(26, 16), fontWeight: 500, color: 'var(--g-text-max)' }}>14-day demand forecast</span>
                <span className="sl-d" style={{ fontSize: u(20, 13) }}>{predicted ? `${predicted} requests predicted today` : 'Requests a day, two weeks either side of today'}</span>
              </span>
              <div style={{ flex: 1, position: 'relative', minHeight: 80, overflow: 'hidden' }}>
                {/* The canvas stays mounted under any message so a retry has something to draw on. */}
                <div style={{ position: 'absolute', inset: 0, visibility: chartError || !demandData?.chartDays ? 'hidden' : 'visible' }}>
                  <canvas ref={chartRef} role="img" aria-label="Line chart of requests a day, two weeks either side of today" />
                </div>
                {(chartError || !demandData?.chartDays) && (
                  <div role={chartError || demandData?.error ? 'alert' : 'status'} style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: u(8, 6), textAlign: 'center', padding: `0 ${u(24, 12)}` }}>
                    {demandData?.error ? (
                      <>
                        <b style={{ fontSize: u(22, 15), fontWeight: 600, color: 'var(--g-text-max)' }}>The forecast could not be worked out.</b>
                        <span className="sl-d" style={{ fontSize: u(17, 13), maxWidth: '70ch' }}>{demandData.error}</span>
                      </>
                    ) : chartError ? (
                      <>
                        <b style={{ fontSize: u(22, 15), fontWeight: 600, color: 'var(--g-text-max)' }}>The forecast chart could not be drawn.</b>
                        <span className="sl-d" style={{ fontSize: u(17, 13), maxWidth: '70ch' }}>{chartError} The figures on the board are not affected.</span>
                        <button type="button" className="sl-btn sl-btn-sm" onClick={() => { setChartError(null); setChartTry((n) => n + 1); }}>Try again</button>
                      </>
                    ) : <span className="sl-d" style={{ fontSize: u(18, 13) }}>Working out the forecast…</span>}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

      </div>
      </div>
    </div>
  );
}
