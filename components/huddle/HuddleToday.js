'use client';
import { useState, useRef, useMemo, useEffect } from 'react';
import { confirmDialog } from '@/components/ui';
import { PageTop, Gauge, Ring, Chip, useShell } from '@/components/ui/slate';
import { getHuddleCapacity, parseHuddleCSV, mergeHuddleData, getNDayAvailability, getPastWeeksRoutine, getDutyDoctor, getDutyDoctorDiagnostic, getBand, getCliniciansForDate, getSiteColour, getActiveSlotTypes } from '@/lib/huddle';
import SlotFilter from './SlotFilter';
import { todayHeadline } from '@/lib/headline';
import WhosInOut from './WhosInOut';
import HuddleFullscreen from './HuddleFullscreen';
import { guessGroupFromRole, buddyDefaultsForRole, matchesStaffMember, toLocalIso, toHuddleDateStr, logEvent } from '@/lib/data';
import { predictDemand } from '@/lib/demandPredictor';
import { useWeather } from '@/components/huddle/useDemandInputs';
import { getSchoolHolidaysForLEA } from '@/lib/school-holidays-by-lea';
import { SevenDayStrip, TwentyEightDayChart, ACCENT_BAR_COLOURS, ClinicianDayPanel } from './HuddleShared';
import { canEditPracticeData } from '@/lib/permissions';
import { inferWeeklyRota } from '@/lib/auto-rota';
import NhsBenchmarkRibbon from './NhsBenchmarkRibbon';
import RoutineWaitTime, { useRoutineWaits, formatWait, waitDate } from './RoutineWaitTime';
import { liveNotices, ringThresholds, ringState } from '@/lib/notices';
import { DateStepper, SessionCard, MiniStat, WeekBars, Noticeboard, Icon, ICONS, stateOf } from './today/pieces';

// The colours a capacity card can take: the name it is stored under, the
// name people see, and the colour of its bars.
const CARD_PALETTE = ['violet', 'sky', 'rose', 'indigo', 'amber', 'lime', 'fuchsia', 'cyan', 'emerald', 'teal']
  .map(key => ({ key, label: key.charAt(0).toUpperCase() + key.slice(1), hex: ACCENT_BAR_COLOURS[key] }));

// A practice starts with no capacity cards; the empty state explains them.
const NO_CARDS = [];

// ══════════════════════════════════════════════════════════════════
//  MAIN COMPONENT
// ══════════════════════════════════════════════════════════════════
export default function HuddleToday({ data, saveData, toast, huddleData, setHuddleData, huddleMessages, setHuddleMessages, setActiveSection, requestedDate, requestedWall }) {
  const canEdit = canEditPracticeData(data);
  const [newMsg, setNewMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState('');
  const [viewingDate, setViewingDate] = useState(() => { const d = new Date(); d.setHours(0,0,0,0); return d; });
  const [showCalendar, setShowCalendar] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [huddleScreen, setHuddleScreen] = useState(null);
  // The Wall board tab asks for the full-screen board. The value is a nonce,
  // so asking twice opens it twice.
  useEffect(() => { if (requestedWall) setIsFullscreen(true); }, [requestedWall]);

  // Auto-open screen 2 if ?huddle=2 in URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('huddle') === '2') {
        setHuddleScreen(2);
        setIsFullscreen(true);
        const dateParam = params.get('date');
        if (dateParam) {
          const d = new Date(dateParam + 'T00:00:00');
          if (!isNaN(d.getTime())) setViewingDate(d);
        }
      }
    }
  }, []);
  const fileRef = useRef(null);
  const hs = data?.huddleSettings || {};
  const saved = hs?.savedSlotFilters || {};
  // The universe of slot types the filter picker can show. Historically this
  // was just hs.knownSlotTypes (the permanent union built on CSV upload via
  // the Today page). But practices set up through the onboarding wizard get
  // their slot filters saved without hs.knownSlotTypes ever being populated,
  // which left the picker empty ("24 of 0 selected"). So build the union of
  // every source we have: the stored known list, the live CSV's slot types,
  // and any slot names already present in the saved routine/urgent filters.
  const knownSlotTypes = useMemo(() => {
    const set = new Set();
    (hs?.knownSlotTypes || []).forEach(s => set.add(s));
    (huddleData?.allSlotTypes || []).forEach(s => set.add(s));
    Object.keys(saved.routine || {}).forEach(s => set.add(s));
    Object.keys(saved.urgent || {}).forEach(s => set.add(s));
    (Array.isArray(hs?.dutyDoctorSlot) ? hs.dutyDoctorSlot : (hs?.dutyDoctorSlot ? [hs.dutyDoctorSlot] : [])).forEach(s => set.add(s));
    return Array.from(set);
  }, [hs?.knownSlotTypes, huddleData?.allSlotTypes, saved.routine, saved.urgent, hs?.dutyDoctorSlot]);
  // Slot types that actually have count data in the current huddleData
  // (vs the permanent union above). Used by SlotFilter to visually
  // distinguish stale entries — see getActiveSlotTypes docstring.
  const activeSlotTypes = useMemo(() => getActiveSlotTypes(huddleData), [huddleData]);

  // Initialise overrides from persisted settings
  const [urgentOverrides, setUrgentOverridesLocal] = useState(() => saved.urgent || null);
  const [routineOverrides, setRoutineOverridesLocal] = useState(() => saved.routine || null);
  const [cardOverrides, setCardOverrides] = useState(() => {
    // Load saved overrides for each capacity card
    const cards = hs?.capacityCards || NO_CARDS;
    const o = {};
    cards.forEach(c => { o[c.id] = saved[c.id] || null; });
    return o;
  });
  const [showAddCard, setShowAddCard] = useState(false);
  const [newCardTitle, setNewCardTitle] = useState('');
  const [newCardColour, setNewCardColour] = useState('rose');
  // Drag-and-drop state for reordering capacity cards. We track the index
  // being dragged + the index it's hovering over for the drop indicator.
  const [draggingCardIdx, setDraggingCardIdx] = useState(null);
  const [dragOverCardIdx, setDragOverCardIdx] = useState(null);
  // Clicking a clinician in the urgent on-the-day list opens their slot
  // breakdown in a side panel. Store both the clinician name (for lookup
  // in the parsed CSV) and the accent colour to use for the panel —
  // matches whichever band colour the clinician was rendered in.
  const [selectedUrgentClinician, setSelectedUrgentClinician] = useState(null);

  // Date navigation helpers
  // Today is state, not a value fixed at load: a tab left open overnight has
  // to move on to the new day. Checked each minute and whenever the tab is
  // looked at again. Someone viewing today is carried to the new today;
  // someone who had stepped to another date stays on it.
  const [realToday, setRealToday] = useState(() => { const d = new Date(); d.setHours(0,0,0,0); return d; });
  const realTodayRef = useRef(realToday);
  useEffect(() => {
    const check = () => {
      const now = new Date(); now.setHours(0,0,0,0);
      const was = realTodayRef.current;
      if (now.getTime() === was.getTime()) return;
      realTodayRef.current = now;
      setRealToday(now);
      setViewingDate(v => (v.getTime() === was.getTime() ? new Date(now) : v));
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    const timer = setInterval(check, 60000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', check); };
  }, []);
  const isViewingToday = viewingDate.getTime() === realToday.getTime();
  const maxDate = useMemo(() => { const d = new Date(realToday); d.setDate(d.getDate() + 60); return d; }, [realToday]);
  const minDate = useMemo(() => { const d = new Date(realToday); d.setDate(d.getDate() - 60); return d; }, [realToday]);

  const navigateDay = (direction) => {
    const d = new Date(viewingDate);
    do { d.setDate(d.getDate() + direction); } while (d.getDay() === 0 || d.getDay() === 6);
    if (d >= minDate && d <= maxDate) setViewingDate(new Date(d));
  };
  const goToToday = () => setViewingDate(new Date(realToday));
  const goToDate = (dateStr) => {
    const d = new Date(dateStr + 'T00:00:00');
    if (d >= minDate && d <= maxDate) { setViewingDate(d); setShowCalendar(false); }
  };
  // The ⌘K palette asks for a date; each request carries a nonce so the
  // same date twice still lands.
  // The directive has to sit on its own line immediately before the dependency
  // array. Inline inside the body it suppressed nothing, and the warning it
  // was meant to silence had been firing unread ever since.
  useEffect(() => {
    if (requestedDate?.iso) goToDate(requestedDate.iso);
    // goToDate is rebuilt every render; the nonce on requestedDate is what
    // makes this fire, and depending on the function would fire it constantly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedDate]);
  // [ and ] step the day, unless someone is typing.
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === '[') { e.preventDefault(); navigateDay(-1); }
      else if (e.key === ']') { e.preventDefault(); navigateDay(1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewingDate]);

  // For non-urgent cards, null overrides should mean ALL slots, not fall through to urgent filter
  const allSlotsOverrides = useMemo(() => {
    const o = {};
    knownSlotTypes.forEach(s => { o[s] = true; });
    // Also include any slot types from the live CSV data that might not be in knownSlotTypes yet
    if (huddleData?.allSlotTypes) huddleData.allSlotTypes.forEach(s => { o[s] = true; });
    return o;
  }, [knownSlotTypes, huddleData?.allSlotTypes]);
  const effectiveRoutineOverrides = routineOverrides || allSlotsOverrides;

  // Wrapper setters that persist to Redis
  const persistFilter = (key, value) => {
    if (!canEdit) return;
    const newSaved = { ...data.huddleSettings?.savedSlotFilters, [key]: value };
    saveData({ ...data, huddleSettings: { ...hs, savedSlotFilters: newSaved } }, false);
  };
  const setUrgentOverrides = (v) => { if (!canEdit) return; setUrgentOverridesLocal(v); persistFilter('urgent', v); };
  const setRoutineOverrides = (v) => { if (!canEdit) return; setRoutineOverridesLocal(v); persistFilter('routine', v); };
  const dutyDoctorSlot = hs?.dutyDoctorSlot || null;
  const hasDutySlot = dutyDoctorSlot && (!Array.isArray(dutyDoctorSlot) || dutyDoctorSlot.length > 0);
  const setDutyDoctorSlot = (v) => { if (!canEdit) return; saveData({ ...data, huddleSettings: { ...hs, dutyDoctorSlot: v && v.length > 0 ? v : null } }, false); };
  const setCardOverride = (cardId, v) => {
    if (!canEdit) return;
    setCardOverrides(prev => ({ ...prev, [cardId]: v }));
    persistFilter(cardId, v);
  };

  const capacityCards = hs?.capacityCards || NO_CARDS;

  const addCapacityCard = () => {
    if (!canEdit) return;
    if (!newCardTitle.trim()) return;
    const id = 'card_' + Date.now();
    // 14 days is also what a card with no period stored is drawn as.
    const newCard = { id, title: newCardTitle.trim(), colour: newCardColour, days: 14 };
    const updatedCards = [...capacityCards, newCard];
    saveData({ ...data, huddleSettings: { ...hs, capacityCards: updatedCards } });
    setCardOverrides(prev => ({ ...prev, [id]: null }));
    setNewCardTitle('');
    setShowAddCard(false);
  };

  // Update any field on an existing card. Used by the duration picker
  // and the inline title/colour editors.
  const updateCapacityCard = (cardId, patch) => {
    if (!canEdit) return;
    const updatedCards = capacityCards.map(c => c.id === cardId ? { ...c, ...patch } : c);
    saveData({ ...data, huddleSettings: { ...hs, capacityCards: updatedCards } });
  };

  // Reorder cards via drag-and-drop. Pure index shuffle: pull the dragged
  // card out of its current position and splice it in at the target index.
  const reorderCapacityCards = (fromIdx, toIdx) => {
    if (!canEdit) return;
    if (fromIdx === toIdx || fromIdx == null || toIdx == null) return;
    const next = [...capacityCards];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    saveData({ ...data, huddleSettings: { ...hs, capacityCards: next } });
  };

  const removeCapacityCard = (cardId) => {
    if (!canEdit) return;
    const updatedCards = capacityCards.filter(c => c.id !== cardId);
    const newSaved = { ...hs?.savedSlotFilters };
    delete newSaved[cardId];
    saveData({ ...data, huddleSettings: { ...hs, capacityCards: updatedCards, savedSlotFilters: newSaved } });
    setCardOverrides(prev => { const n = { ...prev }; delete n[cardId]; return n; });
  };

  const sites = data?.roomAllocation?.sites || [];
  const siteCol = (name) => getSiteColour(name, sites);
  const teamClinicians = useMemo(() => {
    if (!data?.clinicians) return [];
    return Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians);
  }, [data?.clinicians]);

  const processCSV = (csvText) => {
    try {
      const parsed = parseHuddleCSV(csvText);
      const merged = mergeHuddleData(huddleData, parsed);
      setHuddleData(merged);
      const uploadTime = new Date().toISOString();
      const newHs = { ...hs, knownClinicians: [...new Set([...(hs.knownClinicians||[]), ...merged.clinicians])], knownSlotTypes: [...new Set([...(hs.knownSlotTypes||[]), ...merged.allSlotTypes])], lastUploadDate: uploadTime };

      // Auto-discover unmatched CSV clinicians
      let updatedClinicians = [...teamClinicians];
      let newCount = 0;
      // Some CSVs have parens that hold a TITLE rather than a role — e.g.
      // "Smith, Jane (Mrs)" or "Brown, Tom (Dr)". We must not capture
      // those as the clinician's role; otherwise the dropdown ends up
      // showing "Mrs (custom)" / "Dr (custom)" and the user has to fix
      // every row by hand. Treat title-like parens as "no role detected".
      const TITLE_LIKE = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'doctor', 'prof', 'professor', 'rev', 'reverend', 'sir', 'dame', 'lord', 'lady']);
      (parsed.clinicians || []).forEach(csvName => {
        const matched = updatedClinicians.some(c => matchesStaffMember(csvName, c));
        if (!matched) {
          const roleMatch = csvName.match(/\(([^)]+)\)/);
          const rawRole = roleMatch ? roleMatch[1].trim() : '';
          // If the parens were just a title, drop the role (let the user
          // pick a real one in Quick Setup). Otherwise use what was found,
          // or fall back to empty string so the row flags as needs-attention.
          const role = (!rawRole || TITLE_LIKE.has(rawRole.toLowerCase())) ? '' : rawRole;
          const rawName = csvName.replace(/\(.*?\)/g, '').trim();
          // Flip "SURNAME, First" to "First Surname"
          let name = rawName;
          if (rawName.includes(',')) {
            const parts = rawName.split(',').map(s => s.trim());
            if (parts.length === 2 && parts[0].length > 0 && parts[1].length > 0) {
              name = parts[1] + ' ' + parts[0];
            }
          }
          // Title-case: lowercase first, then capitalise first letter of each word
          name = name.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
          // Skip generic/empty names
          if (name.length < 3 || name.toLowerCase().includes('generic') || name.toLowerCase().includes('session holder')) return;
          const initials = name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 3);
          const newId = Math.max(0, ...updatedClinicians.map(c => c.id)) + 1;
          // Role-aware buddy defaults — GP Partners + Salaried GPs default
          // in AND can cover; Registrars + ANPs default in but can't cover;
          // everyone else off. Matches the wizard's CSV import behaviour.
          const buddyDefaults = buddyDefaultsForRole(role);
          updatedClinicians.push({
            id: newId, name, initials, role, group: guessGroupFromRole(role),
            sessions: 0, primaryBuddy: null, secondaryBuddy: null,
            status: 'active', longTermAbsent: false,
            ...buddyDefaults,
            showWhosIn: true, source: 'csv', confirmed: false, aliases: [csvName],
          });
          newCount++;
        }
      });

      const updated = { ...data, clinicians: updatedClinicians, huddleCsvData: merged, huddleCsvUploadedAt: uploadTime, huddleSettings: newHs };

      // ─── First-upload baseline: auto-generate weekly working pattern ────
      // If the practice has no working-pattern data yet (fresh setup, or
      // explicit reset), infer everyone's pattern from the CSV history so
      // the user has a baseline to refine instead of starting from scratch.
      //
      // We use the permissive filter (every active, non-administrative
      // clinician with CSV activity, regardless of buddyCover) — and for
      // anyone we can infer a pattern for, we also flip buddyCover=true
      // so they show up in the rota grid. This is what makes the baseline
      // actually visible to the user; without the buddyCover flip the
      // weeklyRota entries are set but the UI hides them.
      //
      // Only fires on the FIRST upload (existing weeklyRota empty). On
      // subsequent uploads the user has already curated their team and
      // we don't want to clobber their decisions.
      const existingRota = data.weeklyRota || {};
      const hasExistingPattern = Object.values(existingRota).some(arr => Array.isArray(arr) && arr.length > 0);
      let inferredCount = 0;
      if (!hasExistingPattern && updatedClinicians.length > 0) {
        const result = inferWeeklyRota({
          huddleData: merged,
          clinicians: updatedClinicians,
          huddleSettings: newHs,
          plannedAbsences: data.plannedAbsences || [],
          existingRota,
          includeOnlyBuddyCover: false, // permissive: capture everyone with CSV activity
        });
        if (!result.error) {
          // Set buddyCover=true for every clinician we successfully inferred
          // a pattern for — otherwise the rota grid (which filters by
          // buddyCover) wouldn't show them and the baseline would be invisible.
          const inferredIds = new Set(
            (result.summary || []).filter(s => !s.incomplete).map(s => s.clinicianId)
          );
          inferredCount = inferredIds.size;
          if (inferredCount > 0) {
            updatedClinicians = updatedClinicians.map(c =>
              inferredIds.has(c.id) ? { ...c, buddyCover: true } : c
            );
            updated.clinicians = updatedClinicians;
            updated.weeklyRota = result.newRota;
          }
        }
      }

      const descParts = [`CSV uploaded`];
      if (newCount > 0) descParts.push(`${newCount} new staff`);
      if (inferredCount > 0) descParts.push(`patterns inferred for ${inferredCount}`);
      const desc = descParts.join(', ');
      saveData(logEvent(updated, 'csv', desc, { newStaffCount: newCount, inferredPatterns: inferredCount }), false);

      // Toast: surface auto-inference if it happened — it's a substantial
      // one-time event and the user wants to know it ran.
      let msg;
      if (inferredCount > 0 && newCount > 0) {
        msg = `EMIS export uploaded. ${newCount} new ${newCount === 1 ? 'person' : 'people'} found and working patterns worked out for ${inferredCount}. Check them in Team.`;
      } else if (inferredCount > 0) {
        msg = `EMIS export uploaded. Working patterns worked out for ${inferredCount} ${inferredCount === 1 ? 'clinician' : 'clinicians'}. Check them in Team.`;
      } else if (newCount > 0) {
        msg = `EMIS export uploaded. ${newCount} new ${newCount === 1 ? 'person' : 'people'} found: confirm them in Team.`;
      } else {
        msg = 'EMIS export uploaded.';
      }
      toast(msg, (newCount > 0 || inferredCount > 0) ? 'warning' : 'success');
      setError('');
    } catch (err) {
      setError(`That file could not be read as an EMIS appointment export: ${err.message}. Nothing was changed. Check it is the CSV from the EMIS appointment huddle report and try again.`);
      toast('The file could not be read. Nothing was changed.', 'error');
    }
  };

  const readFile = (f) => {
    const r = new FileReader();
    r.onload = (ev) => processCSV(ev.target.result);
    r.onerror = () => { setError(`${f.name} could not be opened: ${r.error?.message || 'the browser could not read it'}. Nothing was changed.`); toast('The file could not be opened.', 'error'); };
    r.readAsText(f);
  };
  const onFileChange = (e) => { if (!canEdit) return; const f = e.target.files?.[0]; if (!f) return; readFile(f); e.target.value = ''; };
  const onDrop = (e) => {
    if (!canEdit) return;
    e.preventDefault(); setIsDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (!f || !f.name.toLowerCase().endsWith('.csv')) { toast('That is not a CSV file. Drop the CSV exported from EMIS.', 'warning'); return; }
    readFile(f);
  };

  // What the board shows: notices whose last day has not passed.
  const shownMessages = useMemo(() => liveNotices(huddleMessages, realToday), [huddleMessages, realToday]);
  // until: the last day the notice shows (YYYY-MM-DD), or null to stay until
  // deleted. Notices whose day has passed are dropped from the stored list
  // whenever it is next written, so it does not grow for ever.
  const addMessage = (until = null) => {
    if (!canEdit) return;
    if (!newMsg.trim()) return;
    // Author is always the logged-in user — pulled from _v4.userName which
    // resolves to linked clinician name → profile name → email local part.
    const author = data?._v4?.userName || null;
    const updated = [...liveNotices(huddleMessages, realToday), { id: Date.now(), text: newMsg.trim(), author, addedAt: new Date().toISOString(), ...(until ? { until } : {}) }];
    setHuddleMessages(updated);
    saveData({ ...data, huddleMessages: updated }, false);
    setNewMsg('');
  };
  const removeMessage = async (msg) => {
    if (!canEdit) return;
    if (!msg) return;
    const ok = await confirmDialog({ title: 'Delete this notice?', message: `"${msg.text.length > 140 ? `${msg.text.slice(0, 140)}…` : msg.text}" is removed from the noticeboard for everyone.`, confirmLabel: 'Delete notice', danger: true });
    if (!ok) return;
    const updated = liveNotices(huddleMessages, realToday).filter((m) => m !== msg); setHuddleMessages(updated); saveData({ ...data, huddleMessages: updated }, false);
  };

  const isUploadedToday = data?.huddleCsvUploadedAt ? new Date(data.huddleCsvUploadedAt).toDateString() === realToday.toDateString() : false;
  const viewingDateStr = toHuddleDateStr(viewingDate);
  const displayDate = huddleData?.dates?.includes(viewingDateStr) ? viewingDateStr : null;
  const capacity = huddleData && displayDate ? getHuddleCapacity(huddleData, displayDate, hs, urgentOverrides) : null;
  const hasDataForDate = !!displayDate;
  // Check ALL slots (unfiltered) to determine if practice is open
  const allCapacity = huddleData && displayDate ? getHuddleCapacity(huddleData, displayDate, {}) : null;
  const hasSlots = allCapacity && ((allCapacity.am.total||0) + (allCapacity.pm.total||0) + (allCapacity.am.embargoed||0) + (allCapacity.pm.embargoed||0) + (allCapacity.am.booked||0) + (allCapacity.pm.booked||0)) > 0;
  // Build per-practice prediction options once. demandSettings comes from
  // the practice's NHS auto-seed or AskMyGP CSV calibration; school holidays
  // come from postcodes.io → LEA at setup time. Falls back gracefully if
  // either is missing (predictor falls back to list-size-scaled defaults
  // and flags the result with usingFallback so the UI shows a banner).
  const predictionOptions = useMemo(() => {
    const opts = {};
    if (data?._v4?.demandSettings) opts.demandSettings = data._v4.demandSettings;
    if (data?._v4?.practiceAdminDistrict) {
      const cal = getSchoolHolidaysForLEA(data._v4.practiceAdminDistrict);
      if (cal?.ranges) opts.schoolHolidayRanges = cal.ranges;
    }
    // List size is used by the fallback path to scale the generic
    // baseline proportionally. When the practice has no demand_settings
    // yet, this gives a much better first-time estimate than returning
    // an 11k-list-size practice's numbers verbatim.
    if (typeof data?._v4?.practiceListSize === 'number') {
      opts.listSize = data._v4.practiceListSize;
    }
    return opts;
  }, [data?._v4?.demandSettings, data?._v4?.practiceAdminDistrict, data?._v4?.practiceListSize]);
  // The forecast for the day being viewed, when there is one: the wall
  // board and the briefing use it too, so all three agree.
  const weather = useWeather(data);
  const viewingPrediction = useMemo(
    () => predictDemand(viewingDate, weather?.[toLocalIso(viewingDate)] || null, predictionOptions),
    [viewingDate, predictionOptions, weather]
  );
  const isPracticeClosed = !hasSlots || viewingPrediction?.isBankHoliday || viewingDate.getDay() === 0 || viewingDate.getDay() === 6;

  // A closed day was a dead end: a large empty card and no way onward. Step
  // forward to the next weekday that is not a bank holiday. Capped at 14 days
  // so a long shutdown cannot loop, and it lands on a weekday regardless.
  const jumpToNextOpenDay = () => {
    const d = new Date(viewingDate);
    for (let i = 0; i < 14; i++) {
      d.setDate(d.getDate() + 1);
      const dow = d.getDay();
      if (dow === 0 || dow === 6) continue;
      if (predictDemand(d, null, predictionOptions)?.isBankHoliday) continue;
      setViewingDate(d);
      return;
    }
    setViewingDate(d);
  };


  // 8AM daily snapshot — save today's capacity once per day
  useEffect(() => {
    // Only from an export uploaded today: yesterday's export also has rows for
    // today, but they are yesterday's view of it and no baseline to count from.
    if (!isViewingToday || !isUploadedToday || !capacity || !displayDate || !huddleData) return;
    const now = new Date();
    if (now.getHours() < 8) return;
    const todayKey = toLocalIso(realToday);
    const existing = data.predictionHistory?.[todayKey];
    if (existing) return;
    const dutySlots = hs?.dutyDoctorSlot;
    const hasDuty = dutySlots && (!Array.isArray(dutySlots) || dutySlots.length > 0);
    const dutyAm = hasDuty ? getDutyDoctor(huddleData, displayDate, 'am', dutySlots, teamClinicians) : null;
    const dutyPm = hasDuty ? getDutyDoctor(huddleData, displayDate, 'pm', dutySlots, teamClinicians) : null;
    // Routine capacity (unfiltered for simplicity)
    const routineOv = hs?.savedSlotFilters?.routine;
    let routineTotal = 0;
    if (routineOv) {
      const rCap = getHuddleCapacity(huddleData, displayDate, hs, routineOv);
      routineTotal = (rCap.am.total||0) + (rCap.pm.total||0) + (rCap.am.embargoed||0) + (rCap.pm.embargoed||0) + (rCap.am.booked||0) + (rCap.pm.booked||0);
    }
    const snapshot = {
      savedAt: now.toISOString(),
      urgentAm: (capacity.am.total || 0) + (capacity.am.embargoed || 0) + (capacity.am.booked || 0),
      urgentPm: (capacity.pm.total || 0) + (capacity.pm.embargoed || 0) + (capacity.pm.booked || 0),
      urgentTotal: (capacity.am.total || 0) + (capacity.am.embargoed || 0) + (capacity.am.booked || 0) + (capacity.pm.total || 0) + (capacity.pm.embargoed || 0) + (capacity.pm.booked || 0),
      availAm: (capacity.am.total || 0) + (capacity.am.embargoed || 0),
      availPm: (capacity.pm.total || 0) + (capacity.pm.embargoed || 0),
      bookedAm: capacity.am.booked || 0,
      bookedPm: capacity.pm.booked || 0,
      dutyDoctorAm: dutyAm?.name || null,
      dutyDoctorPm: dutyPm?.name || null,
      routineTotal,
      clinicianCount: (capacity.am.byClinician?.length || 0),
    };
    saveData({ ...data, predictionHistory: { ...(data.predictionHistory || {}), [todayKey]: snapshot } }, false);
    // Deliberately keyed on the measurement, not on the document. This effect
    // WRITES data via saveData, so depending on data or saveData would be a
    // save-render-save loop against the live practice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isViewingToday, isUploadedToday, capacity, displayDate, huddleData]);

  // Smooth fade transition when changing dates
  const [contentOpacity, setContentOpacity] = useState(1);
  const prevDateRef = useRef(viewingDate);
  useEffect(() => {
    if (prevDateRef.current.getTime() !== viewingDate.getTime()) {
      setContentOpacity(0);
      const t = setTimeout(() => setContentOpacity(1), 50);
      prevDateRef.current = viewingDate;
      return () => clearTimeout(t);
    }
  }, [viewingDate]);

  // ── What the page draws, worked out once ──────────────────────────
  const { navigate } = useShell();
  const go = navigate || setActiveSection;
  const waits = useRoutineWaits(data, huddleData, effectiveRoutineOverrides);
  // Which detail under the first panel is open: 'demand', 'slots' or none.
  const [openDetail, setOpenDetail] = useState(null);

  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const todayDayName = DAY_NAMES[viewingDate.getDay()];
  const slug = data?._v4?.practiceSlug;
  const longDate = viewingDate.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const sessionSlots = (cap, s) => (cap ? (cap[s].total || 0) + (cap[s].embargoed || 0) + (cap[s].booked || 0) : 0);
  const sessionFree = (cap, s) => (cap ? (cap[s].total || 0) + (cap[s].embargoed || 0) : 0);
  const isOpenDay = !!huddleData && !isPracticeClosed && !!capacity;

  const urgentAm = sessionSlots(capacity, 'am'), urgentPm = sessionSlots(capacity, 'pm');
  const expectedAm = hs.expectedCapacity?.[todayDayName]?.am || 0;
  const expectedPm = hs.expectedCapacity?.[todayDayName]?.pm || 0;

  // The sentence the page opens with. On an open day it comes from the same
  // totals and the same bands as the two session cards beneath it.
  let headline;
  // A weekday the export simply does not reach is not a closed day.
  const isWeekend = viewingDate.getDay() === 0 || viewingDate.getDay() === 6;
  const notInExport = !!huddleData && !hasDataForDate && !isWeekend && !viewingPrediction?.isBankHoliday;
  if (!huddleData) headline = { state: 'none', title: 'No appointment data yet.', detail: null };
  else if (notInExport) headline = { state: 'none', title: 'No appointment data for this day.', detail: null };
  else if (!isOpenDay) headline = { state: 'none', title: 'Closed.', detail: viewingPrediction?.isBankHoliday ? 'Bank holiday' : null };
  else {
    // The sentence only: its detail (each session against its target) is
    // what the two session cards show, and the no-target note sits where
    // the dial would be.
    const h = todayHeadline({ urgentAm, urgentPm, expectedAm, expectedPm });
    headline = { state: h.state, title: h.title, detail: null, note: h.state === 'none' ? h.detail : null };
  }
  const uploadedAt = data?.huddleCsvUploadedAt ? new Date(data.huddleCsvUploadedAt) : null;
  const uploadLine = !uploadedAt ? 'No EMIS export uploaded yet'
    : isUploadedToday ? `EMIS export uploaded ${uploadedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
    : `EMIS export uploaded ${uploadedAt.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
  // The export on screen was uploaded on an earlier day and the day viewed is
  // today or later: its free and booked counts are as things stood then.
  const staleExport = !!uploadedAt && !isUploadedToday && viewingDate.getTime() >= realToday.getTime();
  const sub = (
    <>
      {longDate} · {uploadLine}
      {!isViewingToday && <> · <button type="button" className="sl-link" onClick={goToToday}>Back to today</button></>}
    </>
  );

  const actions = (
    <>
      <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={onFileChange} />
      {canEdit && (
        /* Until today's export is in, uploading it is the one primary action
           here. Once it is in, this is a quiet status and the board leads. */
        <button type="button" onClick={() => fileRef.current?.click()} className={`sl-btn ${isUploadedToday ? '' : 'sl-btn-primary'}`}
          aria-label={isUploadedToday ? 'CSV uploaded. Upload again.' : 'Upload CSV'}
          title={uploadedAt ? `Uploaded ${uploadedAt.toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}` : 'No CSV uploaded'}>
          <Icon d={ICONS.upload} size={16} />
          {isUploadedToday && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 999, background: 'var(--sl-ok)', flexShrink: 0 }} />}
          <span className="sm:hidden">CSV</span><span className="hidden sm:inline">{isUploadedToday ? 'CSV uploaded' : 'Upload CSV'}</span>
        </button>
      )}
      <button type="button" className="sl-btn" onClick={() => go?.('briefing')} aria-label="Morning briefing" title="Open the morning briefing">
        <Icon d={ICONS.briefing} size={16} /><span className="sm:hidden">Briefing</span><span className="hidden sm:inline">Morning briefing</span>
      </button>
      <button type="button" className={`sl-btn ${isUploadedToday || !canEdit ? 'sl-btn-primary' : ''}`} onClick={() => setIsFullscreen(true)} aria-label="Huddle board" title="Open the wall board">
        <Icon d={ICONS.board} size={16} /><span className="sm:hidden">Board</span><span className="hidden sm:inline">Huddle board</span>
      </button>
    </>
  );

  const HAIR = '-1px 0 0 var(--sl-line), 0 -1px 0 var(--sl-line)';
  const dutySlotNames = Array.isArray(dutyDoctorSlot) ? dutyDoctorSlot : (dutyDoctorSlot ? [dutyDoctorSlot] : []);

  // ── First panel: urgent on the day ────────────────────────────────
  const urgentPanel = () => {
    const amBand = getBand(urgentAm, expectedAm);
    const pmBand = getBand(urgentPm, expectedPm);
    // 8AM snapshot: what has been added since.
    const snapshot = data.predictionHistory?.[toLocalIso(viewingDate)];
    // The snapshot is taken when the page is first opened after 8am with that
    // day's export in, which may be well after 8: say the time it was taken.
    const snapAt = snapshot?.savedAt ? new Date(snapshot.savedAt) : null;
    const since = snapAt && !isNaN(snapAt.getTime()) ? snapAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '8am';
    const addedAm = snapshot ? urgentAm - snapshot.urgentAm : 0;
    const addedPm = snapshot ? urgentPm - snapshot.urgentPm : 0;

    const urgTotal = urgentAm + urgentPm;
    // The dial tells the same story as the headline above it and the wall
    // board, from the same basis: the day's urgent slots against the day's
    // urgent target (the two session targets added together). Its number is
    // the whole day; its colour and its chip are the headline's, which take
    // the worse of the two sessions, so a comfortable morning cannot paint a
    // short afternoon green.
    const targetTotal = expectedAm + expectedPm;
    const coveragePct = targetTotal > 0 ? Math.round((urgTotal / targetTotal) * 100) : 0;
    const gaugeState = targetTotal > 0 ? headline.state : 'none';
    // Short of target, session by session: the figure the headline gives.
    const shortBy = [['Morning', expectedAm - urgentAm, amBand], ['Afternoon', expectedPm - urgentPm, pmBand]]
      .filter(([, g, band]) => g > 0 && (band.label === 'Short' || band.label === 'Tight'));
    const gap = shortBy.reduce((n, [, g]) => n + g, 0);
    const bothTargets = expectedAm > 0 && expectedPm > 0;
    const below = gaugeState === 'short' || gaugeState === 'tight';
    const dayChip = targetTotal <= 0 ? null
      : below ? { tone: `solid-${gaugeState}`, text: shortBy.length === 1 && bothTargets ? `${shortBy[0][0]} ${gap} short` : `${gap} short`, title: `${gaugeState === 'short' ? 'Short' : 'Tight'}: counted session by session against each session's own target` }
      : gaugeState === 'over' ? { tone: 'over', text: `${urgTotal - targetTotal} over`, title: 'Both sessions are well above their targets' }
      : { tone: 'solid-ok', text: 'On target', title: 'Each session is within reach of its target' };
    // What predicted demand alone would call for. Not a target: shown as a
    // line in the demand detail, never as the dial.
    const convRate = hs?.demandCapacity?.conversionRate ?? 0.25;
    const pred = viewingPrediction;
    const predTotal = pred?.predicted || 0;
    const demandNeed = predTotal > 0 ? Math.round(predTotal * convRate) : 0;

    const predAvgDay = Math.round((pred?.factors?.baseline || 0) + (pred?.factors?.dayOfWeek?.effect || 0));
    const predDiff = predTotal - predAvgDay;
    const predLabel = predDiff > 3 ? 'Higher than a normal ' + todayDayName : predDiff < -3 ? 'Lower than a normal ' + todayDayName : 'Typical for a ' + todayDayName;
    const predColour = predDiff > 3 ? 'var(--sl-tight-fg)' : predDiff < -3 ? 'var(--sl-ok-fg)' : 'var(--g-text-soft)';
    const displayFactors = [];
    if (pred?.factors) {
      const f = pred.factors;
      if (f.schoolHoliday) displayFactors.push({ label: 'School holiday', impact: f.schoolHoliday });
      if (f.firstWeekBack) displayFactors.push({ label: 'First week back', impact: f.firstWeekBack });
      if (f.firstDayBack) displayFactors.push({ label: 'First day back', impact: f.firstDayBack });
      if (f.secondDayBack) displayFactors.push({ label: 'Second day back', impact: f.secondDayBack });
      if (f.nearBankHoliday) displayFactors.push({ label: `Near a bank holiday (${f.nearBankHoliday.daysAway} ${f.nearBankHoliday.daysAway === 1 ? 'day' : 'days'})`, impact: f.nearBankHoliday.effect });
      if (f.christmasPeriod) displayFactors.push({ label: 'Christmas period', impact: f.christmasPeriod });
      if (f.endOfMonth) displayFactors.push({ label: 'End of month', impact: f.endOfMonth });
      if (f.shortWeek) displayFactors.push({ label: `Short week (${f.shortWeek.workingDays} working days)`, impact: f.shortWeek.effect });
      if (f.month) displayFactors.push({ label: 'Month effect', impact: f.month.effect });
      if (f.trend && Math.abs(f.trend.effect) >= 0.5) displayFactors.push({ label: 'Long-term trend', impact: Math.round(f.trend.effect) });
    }
    // Whole requests: the month effect arrives as a long decimal.
    const liveFactors = displayFactors.map(f => ({ ...f, impact: Math.round(f.impact) })).filter(f => f.impact !== 0);

    // Clinicians: use CSV data when available, else working patterns
    const dateKey = toLocalIso(viewingDate);
    const csvClinicians = getCliniciansForDate(huddleData, displayDate);
    const absentIds = new Set((Array.isArray(data.plannedAbsences) ? data.plannedAbsences : []).filter(a => dateKey >= a.startDate && dateKey <= a.endDate).map(a => a.clinicianId));
    const visibleClinicians = teamClinicians.filter(c => c.status !== 'left' && c.status !== 'administrative' && c.showWhosIn !== false && !c.longTermAbsent);
    const inCount = csvClinicians.length > 0
      ? visibleClinicians.filter(c => csvClinicians.some(csvName => matchesStaffMember(csvName, c))).length
      : visibleClinicians.filter(c => c.workingPattern?.[todayDayName] && !absentIds.has(c.id)).length;

    // Duty doctor for a session, with their own count among the urgent rows.
    const dutyFor = (session) => {
      if (!hasDutySlot) return { duty: null, diag: null };
      const d = getDutyDoctor(huddleData, displayDate, session, dutyDoctorSlot, teamClinicians);
      if (!d) return { duty: null, diag: getDutyDoctorDiagnostic(huddleData, displayDate, session, dutyDoctorSlot, teamClinicians) };
      const matched = teamClinicians.find(tc => matchesStaffMember(d.name, tc));
      const row = (capacity[session].byClinician || []).find(c => matchesStaffMember(c.name, matched || { name: d.name }));
      return { duty: { name: matched?.name || d.name, title: matched?.title, location: d.location, csvName: d.name, total: row ? (row.available || 0) + (row.embargoed || 0) + (row.booked || 0) : 0 }, diag: null };
    };
    const sessions = [
      { key: 'am', label: 'Morning', slots: urgentAm, avail: sessionFree(capacity, 'am'), booked: capacity.am.booked || 0, added: addedAm, target: expectedAm, band: amBand },
      { key: 'pm', label: 'Afternoon', slots: urgentPm, avail: sessionFree(capacity, 'pm'), booked: capacity.pm.booked || 0, added: addedPm, target: expectedPm, band: pmBand },
    ].map(s => ({ ...s, ...dutyFor(s.key) }));

    // This week: both sessions of each weekday of the week being viewed,
    // against the same per-session targets and bands as the cards.
    // The strip looks forward: the five working days starting today, so a
    // Friday huddle sees Friday and next Monday to Thursday instead of four
    // days that have gone. A date outside that run (stepped back, or further
    // ahead) gets the Monday to Friday week it falls in.
    const fromToday = [];
    for (const d = new Date(realToday); fromToday.length < 5; d.setDate(d.getDate() + 1)) {
      if (d.getDay() !== 0 && d.getDay() !== 6) fromToday.push(new Date(d));
    }
    const rolling = fromToday.some(d => d.getTime() === viewingDate.getTime());
    const monday = new Date(viewingDate); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const stripDates = rolling ? fromToday : [0, 1, 2, 3, 4].map(i => { const d = new Date(monday); d.setDate(d.getDate() + i); return d; });
    const stripTitle = !rolling ? `Week of ${monday.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
      : fromToday[0].getDay() === 1 ? 'This week' : 'Next 5 working days';
    const weekDays = stripDates.map(d => {
      const ds = toHuddleDateStr(d);
      const dn = DAY_NAMES[d.getDay()];
      const cap = huddleData.dates?.includes(ds) ? getHuddleCapacity(huddleData, ds, hs, urgentOverrides) : null;
      const am = sessionSlots(cap, 'am'), pm = sessionSlots(cap, 'pm');
      const amTarget = hs.expectedCapacity?.[dn]?.am || 0, pmTarget = hs.expectedCapacity?.[dn]?.pm || 0;
      return {
        key: ds, date: d, label: dn.slice(0, 3), full: d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }),
        am, pm, amTarget, pmTarget, amState: stateOf(getBand(am, amTarget)), pmState: stateOf(getBand(pm, pmTarget)),
        hasData: !!cap && am + pm > 0, closed: !!predictDemand(d, null, predictionOptions)?.isBankHoliday,
        selected: d.getTime() === viewingDate.getTime(),
      };
    });

    const noneSelected = urgentOverrides && Object.values(urgentOverrides).every(v => !v);
    const waitNext = formatWait(waits?.next);
    const toggle = (k) => setOpenDetail(openDetail === k ? null : k);

    return (
      <section className="sl-panel" aria-label="Urgent on the day" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch' }}>
        {/* Zone 1: the ratio */}
        <div className="lg:max-w-[300px]" style={{ flex: '1 1 250px', minWidth: 0, padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: HAIR, background: gaugeState === 'none' ? undefined : `radial-gradient(70% 70% at 50% 60%, color-mix(in srgb, var(--sl-${gaugeState}) 7%, transparent), transparent 70%)` }}>
          <div className="sl-sb" style={{ alignSelf: 'stretch', minHeight: 32 }}>
            <span className="sl-k">Urgent on the day</span>
            <SlotFilter overrides={urgentOverrides} setOverrides={setUrgentOverrides} knownSlotTypes={knownSlotTypes} activeSlotTypes={activeSlotTypes} title="Urgent slot types" dutyDoctorSlot={dutyDoctorSlot} setDutyDoctorSlot={setDutyDoctorSlot} readOnly={!canEdit} />
          </div>
          {targetTotal > 0 ? (
            <>
              <Gauge pct={coveragePct} state={gaugeState} width={236} big label="of the urgent target" />
              <div className="sl-r" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                <span title={`The day's urgent target is the morning target (${expectedAm}) plus the afternoon target (${expectedPm})`}><b style={{ fontSize: 16, color: 'var(--g-text-max)' }}>{urgTotal}</b> of <b style={{ fontSize: 16, color: 'var(--g-text-max)' }}>{targetTotal}</b> urgent slots</span>
                <Chip tone={dayChip.tone} title={dayChip.title}>{dayChip.text}</Chip>
              </div>
            </>
          ) : (
            /* No target for this day, so no dial and no percentage: a count
               and the reason there is nothing to measure it against. */
            <>
              <div style={{ textAlign: 'center', padding: '10px 0 2px' }}>
                <div className="sl-h" style={{ fontSize: 56, fontWeight: 300, lineHeight: 1, color: 'var(--g-text-max)' }}>{urgTotal}</div>
                <div className="sl-d">{urgTotal === 1 ? 'urgent slot' : 'urgent slots'}</div>
              </div>
              <p className="sl-d" style={{ margin: 0, fontSize: 13, textAlign: 'center', lineHeight: 1.45, maxWidth: 260 }}>
                {headline.note}{canEdit && slug && <> <a className="sl-link" href={`/v4/practice/${slug}?tab=demand`}>Set urgent targets</a></>}
              </p>
            </>
          )}
        </div>

        {noneSelected ? (
          <div style={{ flex: '3 1 420px', padding: '40px 24px', textAlign: 'center', boxShadow: HAIR }}>
            <h3 className="sl-title" style={{ marginBottom: 4 }}>No urgent slot types chosen</h3>
            <p className="sl-d" style={{ margin: '0 auto', maxWidth: 380 }}>Open the cog beside Urgent on the day and tick the slot types that count as urgent.</p>
          </div>
        ) : (
          <>
            {/* Zone 2: the two sessions and three figures */}
            <div style={{ flex: '2 1 420px', minWidth: 0, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, boxShadow: HAIR }}>
              <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, flex: 1 }}>
                {sessions.map(s => (
                  <SessionCard key={s.key} label={s.label} slots={s.slots} avail={s.avail} booked={s.booked} added={s.added} since={since} target={s.target} band={s.band}
                    duty={s.duty} dutyColour={s.duty?.location ? siteCol(s.duty.location) : null}
                    onDuty={() => setSelectedUrgentClinician({ name: s.duty.csvName, accent: s.duty.location ? siteCol(s.duty.location) : '#8b5cf6' })}
                    dutyDiag={s.diag} dutySlotNames={dutySlotNames} />
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <MiniStat label="Predicted demand" value={predTotal || '–'} sub={isViewingToday ? 'requests today' : 'requests that day'}
                  badge={pred?.usingFallback ? <Chip tone="tight" title="Estimated from list size. Upload an AskMyGP CSV in Practice settings, Targets and demand, to base it on your own demand." style={{ fontSize: 11, padding: '0 6px' }}>est</Chip> : null} />
                <MiniStat label="Routine wait" value={waitNext.unit ? `${waitNext.num} ${waitNext.unit}` : waitNext.num} tone={waitNext.tone}
                  sub={waits?.next ? 'next GP appointment' : 'no routine GP slot found'} title={`Working days until the next available routine GP appointment${waits?.next ? `: ${waitDate(waits.next)}` : ''}`} />
                <MiniStat label={isViewingToday ? 'Clinicians today' : 'Clinicians in'} value={inCount} sub={`of ${visibleClinicians.length} on Who's in have slots`} title="People shown on Who's in who have appointments in EMIS on this day" />
              </div>
            </div>

            {/* Zone 3: the week */}
            <div className="lg:max-w-[340px]" style={{ flex: '1 1 250px', minWidth: 0, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8, boxShadow: HAIR }}>
              <div className="sl-sb"><span className="sl-k">{stripTitle}</span><button type="button" className="sl-link" onClick={() => setActiveSection('huddle-forward')}>Capacity planning</button></div>
              <WeekBars days={weekDays} onPick={(d) => { if (d >= minDate && d <= maxDate) setViewingDate(new Date(d)); }} />
            </div>

            {/* The detail behind the figures above, one line until opened. */}
            <div style={{ flex: '1 1 100%', minWidth: 0, padding: '8px 20px', boxShadow: HAIR, fontSize: 13 }}>
              <div className="sl-r" style={{ flexWrap: 'wrap', gap: '4px 14px' }}>
                {predTotal > 0 && (
                  <span style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <span style={{ fontWeight: 600, color: predColour }}>{predLabel}</span>
                    <span className="sl-d"> · a normal {todayDayName} is {predAvgDay}{liveFactors.slice(0, 2).map(f => ` · ${f.label} ${f.impact > 0 ? '+' : ''}${f.impact}`).join('')}</span>
                  </span>
                )}
                <span className="sl-r" style={{ gap: 14, marginLeft: 'auto', flexWrap: 'wrap' }}>
                  {predTotal > 0 && <button type="button" className="sl-link" aria-expanded={openDetail === 'demand'} onClick={() => toggle('demand')}>Demand factors</button>}
                  {capacity.bySlotType.length > 0 && <button type="button" className="sl-link" aria-expanded={openDetail === 'slots'} onClick={() => toggle('slots')}>Slot type breakdown</button>}
                </span>
              </div>
              {openDetail === 'demand' && predTotal > 0 && (
                <div className="sl-in" style={{ margin: '8px 0 6px', padding: '10px 14px', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="sl-sb"><span className="sl-d">A normal {todayDayName}</span><b>{predAvgDay}</b></div>
                  {liveFactors.map((f, i) => (
                    <div key={i} className="sl-sb"><span className="sl-d">{f.label}</span><b style={{ color: f.impact > 0 ? 'var(--sl-short-fg)' : 'var(--sl-ok-fg)' }}>{f.impact > 0 ? '+' : ''}{f.impact}</b></div>
                  ))}
                  <div className="sl-sb" style={{ paddingTop: 6, borderTop: '1px solid var(--sl-line)' }}><span style={{ fontWeight: 500 }}>Predicted requests</span><b style={{ color: 'var(--g-text-max)' }}>{predTotal}</b></div>
                  {demandNeed > 0 && <div className="sl-sb" title="Set in Practice settings, Targets and demand"><span className="sl-d">Urgent slots that would need, at {Math.round(convRate * 100)}% of requests</span><b>{demandNeed}</b></div>}
                  {/* While no per-practice demand settings are in place the
                      prediction is national rates scaled to list size. The
                      est chip on the figure says so; the how-to lives here. */}
                  {pred?.usingFallback && slug && (
                    <p className="sl-d" style={{ margin: '4px 0 0', paddingTop: 6, borderTop: '1px solid var(--sl-line)', lineHeight: 1.5, fontSize: 13 }}>
                      This is an estimate from national average rates and your list size of {(data._v4.practiceListSize || 0).toLocaleString('en-GB')}. To base it on your own demand, upload an AskMyGP CSV (12 weeks or more) in{' '}
                      <a href={`/v4/practice/${slug}?tab=demand`} className="sl-link" style={{ fontSize: 'inherit' }}>Practice settings, Targets and demand</a>.
                    </p>
                  )}
                </div>
              )}
              {openDetail === 'slots' && (
                <div className="sl-in" style={{ margin: '8px 0 6px', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {sites.length > 0 && (
                    <div className="sl-r sl-d" style={{ flexWrap: 'wrap', gap: '2px 14px', fontSize: 12, justifyContent: 'flex-end' }}>
                      {sites.map(x => <span key={x.name} className="sl-r" style={{ gap: 5 }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: siteCol(x.name) }} />{x.name}</span>)}
                    </div>
                  )}
                  {capacity.bySlotType.map((s, i) => {
                    const slotTotal = (s.total || 0) + (s.totalEmb || 0) + (s.totalBook || 0);
                    if (slotTotal === 0) return null;
                    const locs = s.byLocation || {};
                    // Order and colours come from the practice's configured
                    // sites. Locations only the CSV mentions fall back to
                    // grey, sorted alphabetically at the end.
                    const configuredSiteNames = sites.map(x => x.name);
                    const csvLocations = Object.keys(locs).filter(l => !configuredSiteNames.includes(l)).sort();
                    const locEntries = [...configuredSiteNames, ...csvLocations].map(loc => ({ loc, count: locs[loc] || 0, col: siteCol(loc) })).filter(l => l.count > 0);
                    const locTotal = locEntries.reduce((sum, l) => sum + l.count, 0) || 1;
                    return (
                      <div key={i} className="sl-r" style={{ gap: 8 }} title={`${s.name}: ${locEntries.map(l => `${l.count} at ${l.loc}`).join(', ')}`}>
                        <div className="sl-d truncate" style={{ width: '32%', maxWidth: 170, textAlign: 'right', flexShrink: 0 }} title={s.name}>{s.name}</div>
                        <div style={{ flex: 1, height: 10, borderRadius: 3, overflow: 'hidden', background: 'var(--sl-track)', display: 'flex' }}>
                          {locEntries.map((l, j) => <div key={j} style={{ width: (l.count / locTotal) * 100 + '%', height: 10, background: l.col, minWidth: 2 }} title={`${l.loc}: ${l.count}`} />)}
                        </div>
                        <b style={{ minWidth: 24, textAlign: 'right' }}>{slotTotal}</b>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </section>
    );
  };

  // ── Routine capacity: the next 28 days in four windows ────────────
  const routinePanel = () => {
    const routineDays = getNDayAvailability(huddleData, hs, 28, effectiveRoutineOverrides);
    const open28 = routineDays.filter(d => d.available !== null && !d.isWeekend);
    const routineAvail = open28.reduce((s, d) => s + (d.available || 0), 0);
    const routineEmb = open28.reduce((s, d) => s + (d.embargoed || 0), 0);
    const marks = ringThresholds(hs?.routineRings);
    const rings = [
      { label: '0 to 7 days', start: 0, end: 7 },
      { label: '8 to 14', start: 7, end: 14 },
      { label: '15 to 21', start: 14, end: 21 },
      { label: '22 to 28', start: 21, end: 28 },
    ].map(({ label, start, end }, i) => {
      const slice = routineDays.slice(start, end).filter(d => d.available !== null && !d.isWeekend);
      const avail = slice.reduce((s, d) => s + (d.available || 0) + (d.embargoed || 0), 0);
      const booked = slice.reduce((s, d) => s + (d.booked || 0), 0);
      const total = avail + booked;
      const pct = total > 0 ? (avail / total) * 100 : 0;
      return { label, avail, booked, pct, state: ringState(Math.round(pct), marks[i]), marks: marks[i] };
    });
    // The rings only look forward. This is the backwards half: what each
    // of the last few weeks offered and how full it ended.
    const pastWeeks = getPastWeeksRoutine(huddleData, hs, 4, effectiveRoutineOverrides).filter(w => w.daysWithData > 0);
    const noneSelected = routineOverrides && Object.values(routineOverrides).every(v => !v);
    return (
      <section className="sl-panel" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="sl-head">
          <span style={{ lineHeight: 1.25 }}>
            <h2 className="sl-title">Routine capacity</h2>
            <span className="sl-d" style={{ fontSize: 13 }}>Next 28 days · {(routineAvail + routineEmb).toLocaleString()} free{routineEmb > 0 ? ` (${routineEmb} embargoed)` : ''}</span>
          </span>
          <span className="sl-r">
            <button type="button" className="sl-link" onClick={() => setActiveSection('huddle-forward')}>Clinician detail</button>
            <SlotFilter overrides={routineOverrides} setOverrides={setRoutineOverrides} knownSlotTypes={knownSlotTypes} activeSlotTypes={activeSlotTypes} title="Routine slot types" readOnly={!canEdit}
              ringSettings={{
                windows: rings.map(g => ({ label: g.label, ...g.marks })),
                isDefault: !Array.isArray(hs?.routineRings),
                onChange: (idx, patch) => { if (!canEdit) return; saveData({ ...data, huddleSettings: { ...hs, routineRings: ringThresholds(marks.map((m, j) => (j === idx ? { ...m, ...patch } : m))) } }, false); },
                onReset: () => { if (!canEdit) return; const rest = { ...hs }; delete rest.routineRings; saveData({ ...data, huddleSettings: rest }, false); },
              }} />
          </span>
        </div>
        {noneSelected ? (
          <div style={{ padding: '36px 24px', textAlign: 'center' }}>
            <h3 className="sl-title" style={{ marginBottom: 4 }}>No routine slot types chosen</h3>
            <p className="sl-d" style={{ margin: '0 auto', maxWidth: 380 }}>Open the cog above and tick the slot types that count as routine capacity.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4" style={{ padding: '16px 14px', gap: '14px 8px' }}>
              {rings.map(g => (
                <div key={g.label} title={`${g.avail} available, ${g.booked} booked. Green from ${g.marks.ok}% free, red below ${g.marks.tight}%: change these in the cog.`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center' }}>
                  <Ring pct={g.pct} state={g.state} size={92} />
                  <span style={{ fontWeight: 600 }}>{g.label}</span>
                  <span className="sl-d" style={{ fontSize: 12 }}>{g.avail} free</span>
                </div>
              ))}
            </div>
            <RoutineWaitTime waits={waits} />
            {pastWeeks.length > 0 && (
              <div style={{ padding: '12px 14px 14px', borderTop: '1px solid var(--sl-line)' }}>
                <div className="sl-k" style={{ padding: '0 6px 8px' }}>Previous weeks · offered / booked</div>
                <div className="sl-grid" style={{ gridTemplateColumns: `repeat(${pastWeeks.length}, minmax(0, 1fr))`, gap: 8 }}>
                  {pastWeeks.map((w) => (
                    <div key={w.weekStart} className="sl-in" style={{ padding: '8px 10px', textAlign: 'center', lineHeight: 1.3 }} title={`Week beginning ${w.label}: ${w.offered} routine slots offered across ${w.daysWithData} day${w.daysWithData === 1 ? '' : 's'}, ${w.booked} booked${w.fillPct != null ? ` (${w.fillPct}%)` : ''}`}>
                      <div className="sl-d" style={{ fontSize: 12 }}>Week of {w.label}</div>
                      <div className="sl-h" style={{ fontSize: 18, fontWeight: 500, color: 'var(--g-text-max)' }}>{w.offered}</div>
                      <div className="sl-d" style={{ fontSize: 12 }}>{w.fillPct != null ? `${w.fillPct}% booked` : 'no data'}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <details style={{ borderTop: '1px solid var(--sl-line)' }}>
              <summary className="sl-d" style={{ padding: '12px 20px', cursor: 'pointer', fontSize: 13 }}>View next 28 days, day by day</summary>
              <TwentyEightDayChart huddleData={huddleData} huddleSettings={hs} overrides={effectiveRoutineOverrides} teamClinicians={teamClinicians} />
            </details>
          </>
        )}
      </section>
    );
  };

  const addCardForm = (placeholder) => (
    <div className="sl-r" style={{ gap: 8, flexWrap: 'wrap' }}>
      <input type="text" value={newCardTitle} onChange={e => setNewCardTitle(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') addCapacityCard(); else if (e.key === 'Escape') { setShowAddCard(false); setNewCardTitle(''); } }}
        placeholder={placeholder} aria-label="Card title" autoFocus
        style={{ flex: '1 1 160px', minWidth: 0, minHeight: 44, padding: '0 12px', borderRadius: 10, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-max)' }} />
      <button type="button" className="sl-btn" onClick={addCapacityCard} disabled={!newCardTitle.trim()}>Add card</button>
      <button type="button" className="sl-btn" onClick={() => { setShowAddCard(false); setNewCardTitle(''); }}>Cancel</button>
    </div>
  );

  return (
    <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
      onDragOver={canEdit ? e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setIsDragging(true); } } : undefined}
      onDragLeave={canEdit ? e => { e.preventDefault(); setIsDragging(false); } : undefined}
      onDrop={canEdit ? e => { if (e.dataTransfer.types.includes('Files')) { onDrop(e); } } : undefined}>
      {isFullscreen && <HuddleFullscreen data={data} huddleData={huddleData} viewingDate={viewingDate} onExit={() => { setIsFullscreen(false); setHuddleScreen(null); if (huddleScreen === 2) window.close(); }} onNavigateDay={navigateDay} screen={huddleScreen} />}
      {isDragging && (
        <div className="fixed inset-0 z-40 flex items-center justify-center pointer-events-none" style={{ background: 'rgba(15,23,42,0.7)' }}>
          <div className="sl-panel" style={{ padding: '28px 36px', margin: 16, textAlign: 'center', border: '2px dashed var(--accent-2)' }}>
            <div style={{ color: 'var(--g-text-soft)', display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Icon d={ICONS.upload} size={36} /></div>
            <div className="sl-title">Drop the EMIS export to upload it</div>
            <div className="sl-d" style={{ marginTop: 2 }}>A CSV file from the EMIS appointment huddle report</div>
          </div>
        </div>
      )}

      {/* Morning briefing and Huddle board are this place's other two views,
          so the buttons stand where the tab strip would repeat them. */}
      <PageTop tabs={false} className="!mb-0" headline={headline} sub={sub} actions={actions}
        lead={<DateStepper date={viewingDate} onPrev={() => navigateDay(-1)} onNext={() => navigateDay(1)} open={showCalendar} setOpen={setShowCalendar}
          value={toLocalIso(viewingDate)} min={toLocalIso(minDate)} max={toLocalIso(maxDate)} onPick={goToDate} />} />

      {error && (
        <div role="alert" className="sl-panel sl-sb" style={{ padding: '10px 10px 10px 18px', borderColor: 'var(--sl-short)', alignItems: 'flex-start' }}>
          <p style={{ margin: '6px 0', color: 'var(--sl-short-fg)', lineHeight: 1.5, maxWidth: '80ch', overflowWrap: 'anywhere' }}>{error}</p>
          <button type="button" className="sl-btn sl-btn-sm" style={{ flex: 'none' }} onClick={() => setError('')}>Dismiss</button>
        </div>
      )}

      <div style={{ opacity: contentOpacity, transition: 'opacity 0.15s ease-in-out', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!huddleData ? (
          <section className="sl-panel" style={{ padding: '48px 24px', textAlign: 'center' }}>
            <div className="sl-d" style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}><Icon d={ICONS.upload} size={32} /></div>
            <h2 className="sl-title" style={{ marginBottom: 4 }}>No appointment data yet</h2>
            {canEdit ? (
              <>
                <p className="sl-d" style={{ margin: '0 auto 16px', maxWidth: 460, lineHeight: 1.5 }}>Upload the CSV from the EMIS appointment huddle report to see urgent capacity, who is in and routine availability. You can also drag the file onto this page.</p>
                <button type="button" className="sl-btn sl-btn-primary" onClick={() => fileRef.current?.click()}><Icon d={ICONS.upload} size={16} />Choose the CSV file</button>
              </>
            ) : <p className="sl-d" style={{ margin: 0 }}>Nothing has been uploaded yet. Ask someone who can edit the practice to upload the EMIS appointment export.</p>}
          </section>
        ) : notInExport ? (
          <section className="sl-panel" style={{ padding: '48px 24px', textAlign: 'center' }}>
            <h2 className="sl-title" style={{ marginBottom: 6 }}>The EMIS export does not cover this day</h2>
            <p className="sl-d" style={{ margin: '0 auto', maxWidth: 460, lineHeight: 1.5 }}>
              {longDate} is not in the export that was uploaded{isViewingToday && canEdit ? '. Upload a fresh one to see today.' : isViewingToday ? '. It needs a fresh upload.' : ', so there is nothing to show for it.'}
            </p>
            <div className="sl-r" style={{ marginTop: 18, justifyContent: 'center', flexWrap: 'wrap' }}>
              {isViewingToday && canEdit && <button type="button" className="sl-btn" onClick={() => fileRef.current?.click()}><Icon d={ICONS.upload} size={16} />Upload CSV</button>}
              {!isViewingToday && <button type="button" className="sl-btn" onClick={goToToday}>Back to today</button>}
            </div>
          </section>
        ) : !isOpenDay ? (
          <section className="sl-panel" style={{ padding: '48px 24px', textAlign: 'center' }}>
            <div className="mx-auto" style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--sl-mute-soft)', border: '1px solid var(--sl-line)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14, color: 'var(--g-text-mid)' }}>
              <svg aria-hidden="true" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><path d="M9 22V12h6v10" /></svg>
            </div>
            <h2 className="sl-title" style={{ fontSize: 20, marginBottom: 6 }}>Practice closed</h2>
            <p className="sl-d" style={{ margin: 0 }}>
              {viewingPrediction?.isBankHoliday ? `${longDate} is a bank holiday.` : isWeekend ? `${longDate} is a weekend.` : `There are no appointments in EMIS on ${longDate}.`}
            </p>
            {/* A closed day is not a dead end: the next day the practice is
                open is one press away. */}
            <div style={{ marginTop: 18 }}>
              <button type="button" className="sl-btn" onClick={jumpToNextOpenDay}>Go to the next open day</button>
            </div>
          </section>
        ) : (
          <>
            {staleExport && (
              <div role="status" className="sl-panel sl-sb" style={{ padding: '8px 10px 8px 18px', gap: 12, flexWrap: 'wrap', borderColor: 'var(--sl-tight)', background: 'var(--sl-tight-soft)' }}>
                <p style={{ margin: '4px 0', color: 'var(--sl-tight-fg)', lineHeight: 1.45, flex: '1 1 320px', minWidth: 0 }}>
                  <b>These figures are not from today.</b> They come from the EMIS export uploaded {uploadedAt.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, so slots booked or added since then are not counted.
                </p>
                {canEdit && <button type="button" className="sl-btn sl-btn-sm" style={{ flex: 'none' }} onClick={() => fileRef.current?.click()}><Icon d={ICONS.upload} size={16} />Upload today&apos;s export</button>}
              </div>
            )}
            {urgentPanel()}

            <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 1.45fr) minmax(0, 1fr)', gap: 16, alignItems: 'stretch' }}>
              <WhosInOut data={data} saveData={saveData} huddleData={huddleData} onNavigate={go} viewingDate={viewingDate} urgent={capacity} urgentOverrides={urgentOverrides} />
              <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
                {routinePanel()}
                <Noticeboard messages={shownMessages} today={realToday} canEdit={canEdit} value={newMsg} setValue={setNewMsg} onAdd={addMessage} onRemove={removeMessage} />
              </div>
            </div>

            {/* ─── Custom capacity cards ─── */}
            {capacityCards.length === 0 ? (
              // Shows when a practice has not created any capacity cards yet.
              // Explains what the cards are for and how to add one.
              <section className="sl-panel" style={{ padding: '18px 20px' }}>
                <h2 className="sl-title" style={{ marginBottom: 4 }}>Capacity cards</h2>
                <p className="sl-d" style={{ margin: '0 0 12px', lineHeight: 1.5, maxWidth: '70ch' }}>
                  A card tracks availability for one kind of clinic, for example diabetes reviews, the travel clinic or blood tests. You choose the slot types it counts, and it shows what is available over the next 7, 14, 21 or 28 days.
                </p>
                {canEdit
                  ? (!showAddCard
                    ? <button type="button" className="sl-btn" onClick={() => setShowAddCard(true)}>Create your first card</button>
                    : <div style={{ maxWidth: 520 }}>{addCardForm('e.g. Diabetes review')}</div>)
                  : <p className="sl-d" style={{ margin: 0 }}>None have been set up yet. Someone who can edit the practice can add them.</p>}
              </section>
            ) : (
              <div className="sl-grid sl-stack-md" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 16 }}>
                {capacityCards.map((card, idx) => {
                  const overrides = cardOverrides[card.id] || null;
                  const effective = overrides || allSlotsOverrides;
                  const cardDays = card.days || 14;
                  const accentBar = ACCENT_BAR_COLOURS[card.colour] || '#8b5cf6';
                  const isCardDragging = draggingCardIdx === idx;
                  const isDragOver = dragOverCardIdx === idx && draggingCardIdx !== null && draggingCardIdx !== idx;
                  return (
                    <section
                      key={card.id}
                      draggable={canEdit}
                      onDragStart={(e) => {
                        if (!canEdit) return;
                        setDraggingCardIdx(idx);
                        // Required so Firefox actually fires the drag.
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragOver={(e) => {
                        if (!canEdit || draggingCardIdx == null) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverCardIdx !== idx) setDragOverCardIdx(idx);
                      }}
                      onDragLeave={() => { if (dragOverCardIdx === idx) setDragOverCardIdx(null); }}
                      onDrop={(e) => {
                        e.preventDefault();
                        reorderCapacityCards(draggingCardIdx, idx);
                        setDraggingCardIdx(null);
                        setDragOverCardIdx(null);
                      }}
                      onDragEnd={() => { setDraggingCardIdx(null); setDragOverCardIdx(null); }}
                      aria-label={card.title}
                      className="sl-panel group relative transition-all"
                      style={{
                        gridColumn: card.fullWidth ? '1 / -1' : undefined,
                        overflow: 'visible',
                        opacity: isCardDragging ? 0.4 : 1,
                        cursor: canEdit ? 'grab' : 'default',
                        outline: isDragOver ? `2px solid ${accentBar}` : undefined, outlineOffset: 2,
                      }}
                    >
                      <div className="sl-head" style={{ boxShadow: `inset 0 3px 0 ${accentBar}`, borderRadius: '16px 16px 0 0' }}>
                        <span className="sl-r" style={{ minWidth: 0 }}>
                          {/* Drag handle: shown on hover, only for editors */}
                          {canEdit && (
                            <span className="sl-d hidden sm:flex opacity-40 group-hover:opacity-100 transition-opacity" title="Drag the card to move it" style={{ flex: 'none' }}>
                              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>
                            </span>
                          )}
                          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: accentBar }} />
                          <span style={{ minWidth: 0, lineHeight: 1.25 }}>
                            <h3 className="sl-title truncate" title={card.title}>{card.title}</h3>
                            <span className="sl-d" style={{ fontSize: 13 }}>Next {cardDays} days</span>
                          </span>
                        </span>
                        {/* One cog hosts the slot filter, title, colour, period, full width and delete */}
                        <SlotFilter
                          overrides={overrides}
                          setOverrides={(v) => setCardOverride(card.id, v)}
                          knownSlotTypes={knownSlotTypes}
                          activeSlotTypes={activeSlotTypes}
                          title={`${card.title} settings`}
                          readOnly={!canEdit}
                          cardSettings={canEdit ? {
                            card,
                            palette: CARD_PALETTE,
                            onChange: (patch) => updateCapacityCard(card.id, patch),
                            onDelete: () => removeCapacityCard(card.id),
                          } : null}
                        />
                      </div>
                      <SevenDayStrip huddleData={huddleData} huddleSettings={hs} overrides={effective} accent={card.colour} teamClinicians={teamClinicians} hasFilter={!!overrides} days={cardDays} />
                    </section>
                  );
                })}

                {/* Add card */}
                {canEdit && (!showAddCard ? (
                  <button type="button" onClick={() => setShowAddCard(true)} className="sl-d hover:text-ink-max transition-colors"
                    style={{ minHeight: 80, borderRadius: 16, border: '2px dashed var(--sl-btn-bd)', background: 'transparent', cursor: 'pointer', fontSize: 14 }}>
                    Add a card
                  </button>
                ) : (
                  <section className="sl-panel" aria-label="New capacity card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {addCardForm('Card title, for example Blood tests')}
                    <div role="group" aria-label="Card colour" className="sl-r" style={{ flexWrap: 'wrap', gap: 8 }}>
                      {CARD_PALETTE.map(c => {
                        const on = newCardColour === c.key;
                        return (
                          <button key={c.key} type="button" onClick={() => setNewCardColour(c.key)} title={c.label} aria-label={c.label} aria-pressed={on}
                            style={{ width: 32, height: 32, borderRadius: 8, border: 0, cursor: 'pointer', background: c.hex, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#04130d', boxShadow: on ? '0 0 0 2px var(--g-panel), 0 0 0 4px var(--g-text-max)' : 'none' }}>
                            {on && <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {/* NHS demand benchmarks: a monthly strategic read, not a morning
                one, so it closes the page. Stays quiet if the practice ODS is
                not in the latest NHS data. */}
            <NhsBenchmarkRibbon odsCode={data?._v4?.practiceOds} listSize={data?._v4?.practiceListSize} practiceSlug={slug} />
          </>
        )}
      </div>

      {/* Clinician slot breakdown: opens from the duty doctor row. Uses the
          urgent overrides so what is shown matches what was clicked. */}
      {selectedUrgentClinician && (
        <ClinicianDayPanel
          clinicianName={selectedUrgentClinician.name}
          dateStr={displayDate}
          huddleData={huddleData}
          huddleSettings={hs}
          overrides={urgentOverrides}
          teamClinicians={teamClinicians}
          onClose={() => setSelectedUrgentClinician(null)}
          accent={selectedUrgentClinician.accent}
        />
      )}
    </div>
  );
}
