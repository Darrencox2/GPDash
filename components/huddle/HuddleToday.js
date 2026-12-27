'use client';
import { useState, useRef, useMemo, useEffect } from 'react';
import { PageTop, Gauge, Ring, Chip, useShell } from '@/components/ui/slate';
import { getHuddleCapacity, parseHuddleCSV, mergeHuddleData, getNDayAvailability, getPastWeeksRoutine, getDutyDoctor, getDutyDoctorDiagnostic, getBand, getCliniciansForDate, getSiteColour, getActiveSlotTypes } from '@/lib/huddle';
import SlotFilter from './SlotFilter';
import { todayHeadline } from '@/lib/headline';
import WhosInOut from './WhosInOut';
import HuddleFullscreen from './HuddleFullscreen';
import { guessGroupFromRole, buddyDefaultsForRole, matchesStaffMember, toLocalIso, toHuddleDateStr, logEvent } from '@/lib/data';
import { predictDemand } from '@/lib/demandPredictor';
import { getSchoolHolidaysForLEA } from '@/lib/school-holidays-by-lea';
import { SevenDayStrip, TwentyEightDayChart, ACCENT_BAR_COLOURS, ClinicianDayPanel } from './HuddleShared';
import { canEditPracticeData } from '@/lib/permissions';
import { inferWeeklyRota } from '@/lib/auto-rota';
import NhsBenchmarkRibbon from './NhsBenchmarkRibbon';
import RoutineWaitTime, { useRoutineWaits, formatWait, waitDate } from './RoutineWaitTime';
import { DateStepper, SessionCard, MiniStat, WeekBars, Noticeboard, Icon, ICONS, stateOf } from './today/pieces';

// ── Colour palette for capacity cards ─────────────────────────────
const CARD_COLOURS = [
  { key: 'violet', label: 'Violet', gradient: 'from-violet-500 to-purple-600' },
  { key: 'sky', label: 'Sky', gradient: 'from-sky-500 to-cyan-600' },
  { key: 'rose', label: 'Rose', gradient: 'from-rose-500 to-pink-600' },
  { key: 'indigo', label: 'Indigo', gradient: 'from-indigo-500 to-blue-600' },
  { key: 'amber', label: 'Amber', gradient: 'from-amber-500 to-orange-600' },
  { key: 'lime', label: 'Lime', gradient: 'from-lime-500 to-green-600' },
  { key: 'fuchsia', label: 'Fuchsia', gradient: 'from-fuchsia-500 to-pink-600' },
  { key: 'cyan', label: 'Cyan', gradient: 'from-cyan-500 to-teal-600' },
  { key: 'emerald', label: 'Emerald', gradient: 'from-emerald-500 to-teal-600' },
  { key: 'teal', label: 'Teal', gradient: 'from-teal-500 to-emerald-600' },
];

// New practices start with no capacity cards. The empty state below the
// "Add card" button explains how to create them. Previously HuddleToday
// referenced DEFAULT_CAPACITY_CARDS without declaring it — the only reason
// the page didn't crash for new practices was that hs?.capacityCards
// happened to be truthy after they ran setup. This makes the fallback
// explicit and safe.
const DEFAULT_CAPACITY_CARDS = [];

// Allowed durations for the per-card period selector. 7/14/21/28 covers
// most needs — short rolling outlook (1 week), default fortnight, three
// weeks, and full month.
const CARD_DURATIONS = [
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 21, label: '21 days' },
  { days: 28, label: '28 days' },
];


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
    const cards = hs?.capacityCards || DEFAULT_CAPACITY_CARDS;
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
  const realToday = useMemo(() => { const d = new Date(); d.setHours(0,0,0,0); return d; }, []);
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

  const capacityCards = hs?.capacityCards || DEFAULT_CAPACITY_CARDS;

  const addCapacityCard = () => {
    if (!canEdit) return;
    if (!newCardTitle.trim()) return;
    const id = 'card_' + Date.now();
    // Default to 14 days — the previous fixed duration, so existing cards
    // that are missing the field render the same as before via the
    // (card.days || 14) fallback at render time.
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

  // Palette for the card-settings panel. Maps the existing CARD_COLOURS
  // entries into {key, label, hex} consumed by SlotFilter's cardSettings
  // prop. Hex from ACCENT_BAR_COLOURS so the swatch matches the actual
  // bar colour the user will see on the card.
  const cardPalette = useMemo(
    () => CARD_COLOURS.map(c => ({ key: c.key, label: c.label, hex: ACCENT_BAR_COLOURS[c.key] || '#8b5cf6' })),
    []
  );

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
      const desc = descParts.length > 1 ? descParts.join(' — ') : descParts[0];
      saveData(logEvent(updated, 'csv', desc, { newStaffCount: newCount, inferredPatterns: inferredCount }), false);

      // Toast: surface auto-inference if it happened — it's a substantial
      // one-time event and the user wants to know it ran.
      let msg;
      if (inferredCount > 0 && newCount > 0) {
        msg = `Report uploaded — ${newCount} new staff discovered, working patterns inferred for ${inferredCount}. Review on Team → Rota.`;
      } else if (inferredCount > 0) {
        msg = `Report uploaded — working patterns inferred for ${inferredCount} clinicians. Review on Team → Rota.`;
      } else if (newCount > 0) {
        msg = `Report uploaded — ${newCount} new staff discovered`;
      } else {
        msg = 'Report uploaded successfully';
      }
      toast(msg, (newCount > 0 || inferredCount > 0) ? 'warning' : 'success');
      setError('');
    } catch (err) { setError('Failed to parse CSV: ' + err.message); toast('Failed to parse CSV', 'error'); }
  };

  const onFileChange = (e) => { if (!canEdit) return; const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = (ev) => processCSV(ev.target.result); r.readAsText(f); e.target.value = ''; };
  const onDrop = (e) => { if (!canEdit) return; e.preventDefault(); setIsDragging(false); const f = e.dataTransfer.files?.[0]; if (!f || !f.name.endsWith('.csv')) { toast('Please drop a CSV file', 'warning'); return; } const r = new FileReader(); r.onload = (ev) => processCSV(ev.target.result); r.readAsText(f); };

  const addMessage = () => {
    if (!canEdit) return;
    if (!newMsg.trim()) return;
    // Author is always the logged-in user — pulled from _v4.userName which
    // resolves to linked clinician name → profile name → email local part.
    const author = data?._v4?.userName || null;
    const updated = [...huddleMessages, { id: Date.now(), text: newMsg.trim(), author, addedAt: new Date().toISOString() }];
    setHuddleMessages(updated);
    saveData({ ...data, huddleMessages: updated }, false);
    setNewMsg('');
  };
  const removeMessage = (i) => { if (!canEdit) return; const updated = huddleMessages.filter((_, idx) => idx !== i); setHuddleMessages(updated); saveData({ ...data, huddleMessages: updated }, false); };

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
  const viewingPrediction = useMemo(
    () => predictDemand(viewingDate, null, predictionOptions),
    [viewingDate, predictionOptions]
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
    if (!isViewingToday || !capacity || !displayDate || !huddleData) return;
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
  }, [isViewingToday, capacity, displayDate, huddleData]);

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
  if (!huddleData) headline = { state: 'none', title: 'No appointment data yet.', detail: null };
  else if (!isOpenDay) headline = { state: 'none', title: 'Closed.', detail: viewingPrediction?.isBankHoliday ? 'Bank holiday' : (!isViewingToday && !hasDataForDate ? 'No CSV data available for this date' : null) };
  else {
    // The sentence only: its detail (each session against its target) is
    // what the two session cards show, and the no-target note sits by the dial.
    const h = todayHeadline({ urgentAm, urgentPm, expectedAm, expectedPm });
    headline = { state: h.state, title: h.title, detail: null, note: h.state === 'none' ? h.detail : null };
  }
  const uploadedAt = data?.huddleCsvUploadedAt ? new Date(data.huddleCsvUploadedAt) : null;
  const uploadLine = !uploadedAt ? 'No EMIS export uploaded'
    : isUploadedToday ? `EMIS export uploaded ${uploadedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
    : `EMIS export uploaded ${uploadedAt.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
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
    const addedAm = snapshot ? urgentAm - snapshot.urgentAm : 0;
    const addedPm = snapshot ? urgentPm - snapshot.urgentPm : 0;

    const urgTotal = urgentAm + urgentPm;
    // Gauge target = predicted demand × urgent conversion ratio when both
    // are available (live, demand-driven). Falls back to the static
    // expected-capacity table when there is no prediction for the day. The
    // conversion rate lives in huddleSettings.demandCapacity.conversionRate
    // (0..1, default 0.25) and is editable in Settings, Targets and demand.
    const convRate = hs?.demandCapacity?.conversionRate ?? 0.25;
    const pred = viewingPrediction;
    const predTotal = pred?.predicted || 0;
    const demandDrivenTarget = predTotal > 0 ? Math.round(predTotal * convRate) : 0;
    const staticTarget = expectedAm + expectedPm;
    const targetTotal = demandDrivenTarget > 0 ? demandDrivenTarget : staticTarget;
    const targetSource = demandDrivenTarget > 0 ? 'demand' : (staticTarget > 0 ? 'static' : 'none');
    const coveragePct = targetTotal > 0 ? Math.round((urgTotal / targetTotal) * 100) : 0;
    // The dial averages the two sessions, so a comfortable morning can hide
    // a short afternoon. It keeps the average as its number and takes its
    // colour and its word from the worse of the two, measured against the
    // same per-session targets the session cards use.
    const sessionPcts = [];
    if (expectedAm > 0) sessionPcts.push((urgentAm / expectedAm) * 100);
    if (expectedPm > 0) sessionPcts.push((urgentPm / expectedPm) * 100);
    const worstSessionPct = sessionPcts.length ? Math.round(Math.min(...sessionPcts)) : coveragePct;
    const gaugeState = targetTotal > 0 ? stateOf(getBand(worstSessionPct, 100)) : 'none';
    const gap = targetTotal - urgTotal;
    // When the day clears its target but one session does not, the dial is
    // coloured by that session, so the chip names it.
    const under = [['Morning', expectedAm - urgentAm, expectedAm], ['Afternoon', expectedPm - urgentPm, expectedPm]].filter(([, g, t]) => t > 0 && g > 0).sort((a, b) => b[1] / b[2] - a[1] / a[2])[0];
    const shortSession = under && (gaugeState === 'short' || gaugeState === 'tight') ? `${under[0]} ${under[1]} short` : null;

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
      if (f.nearBankHoliday) displayFactors.push({ label: `Near bank holiday (${f.nearBankHoliday.daysAway}d)`, impact: f.nearBankHoliday.effect });
      if (f.christmasPeriod) displayFactors.push({ label: 'Christmas period', impact: f.christmasPeriod });
      if (f.endOfMonth) displayFactors.push({ label: 'End of month', impact: f.endOfMonth });
      if (f.shortWeek) displayFactors.push({ label: `Short week (${f.shortWeek.workingDays}d)`, impact: f.shortWeek.effect });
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
    const monday = new Date(viewingDate); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const weekDays = [0, 1, 2, 3, 4].map(i => {
      const d = new Date(monday); d.setDate(d.getDate() + i);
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
            <SlotFilter overrides={urgentOverrides} setOverrides={setUrgentOverrides} knownSlotTypes={knownSlotTypes} activeSlotTypes={activeSlotTypes} title="Urgent Slot Filter" dutyDoctorSlot={dutyDoctorSlot} setDutyDoctorSlot={setDutyDoctorSlot} readOnly={!canEdit} />
          </div>
          <Gauge pct={targetTotal > 0 ? coveragePct : NaN} state={gaugeState} width={236} big
            label={targetSource === 'demand' ? 'of predicted demand' : targetSource === 'static' ? 'of expected capacity' : 'no urgent target set'} />
          <div className="sl-r" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {targetTotal > 0
              ? <span title={targetSource === 'demand' ? `Target is ${Math.round(convRate * 100)}% of the ${predTotal} requests predicted` : 'Target from expected capacity'}><b style={{ fontSize: 16, color: 'var(--g-text-max)' }}>{urgTotal}</b> of <b style={{ fontSize: 16, color: 'var(--g-text-max)' }}>{targetTotal}</b> urgent slots</span>
              : <span><b style={{ fontSize: 16, color: 'var(--g-text-max)' }}>{urgTotal}</b> urgent slots</span>}
            {targetTotal > 0 && (gap > 0
              ? <Chip tone={gaugeState === 'short' ? 'solid-short' : gaugeState === 'tight' ? 'solid-tight' : 'mute'}>{gap} short</Chip>
              : shortSession
                ? <Chip tone={gaugeState === 'short' ? 'solid-short' : 'solid-tight'} title="The day as a whole meets its target, but this session is under its own">{shortSession}</Chip>
                : <Chip tone={gaugeState === 'over' ? 'over' : 'solid-ok'}>{gap < 0 ? `${-gap} over` : 'on target'}</Chip>)}
          </div>
          {headline.note && (
            <p className="sl-d" style={{ margin: 0, fontSize: 13, textAlign: 'center', lineHeight: 1.4 }}>
              {headline.note}{canEdit && slug && <> <a className="sl-link" href={`/v4/practice/${slug}?tab=demand`}>Set targets</a></>}
            </p>
          )}
        </div>

        {noneSelected ? (
          <div style={{ flex: '3 1 420px', padding: '40px 24px', textAlign: 'center', boxShadow: HAIR }}>
            <h3 className="sl-title" style={{ marginBottom: 4 }}>No slots selected</h3>
            <p className="sl-d" style={{ margin: '0 auto', maxWidth: 380 }}>Open the filter beside Urgent on the day to choose which slot types to include as urgent on the day.</p>
          </div>
        ) : (
          <>
            {/* Zone 2: the two sessions and three figures */}
            <div style={{ flex: '2 1 420px', minWidth: 0, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, boxShadow: HAIR }}>
              <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, flex: 1 }}>
                {sessions.map(s => (
                  <SessionCard key={s.key} label={s.label} slots={s.slots} avail={s.avail} booked={s.booked} added={s.added} target={s.target} band={s.band}
                    duty={s.duty} dutyColour={s.duty?.location ? siteCol(s.duty.location) : null}
                    onDuty={() => setSelectedUrgentClinician({ name: s.duty.csvName, accent: s.duty.location ? siteCol(s.duty.location) : '#8b5cf6' })}
                    dutyDiag={s.diag} dutySlotNames={dutySlotNames} />
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <MiniStat label="Predicted demand" value={predTotal || '–'} sub="requests today"
                  badge={pred?.usingFallback ? <Chip tone="tight" title="Estimated from list size. Calibrate by uploading an AskMyGP CSV in Settings, Targets and demand." style={{ fontSize: 11, padding: '0 6px' }}>est</Chip> : null} />
                <MiniStat label="Routine wait" value={waitNext.unit ? `${waitNext.num} ${waitNext.unit}` : waitNext.num} tone={waitNext.tone}
                  sub={waits?.next ? 'next GP appointment' : 'no routine GP slot found'} title={`Working days until the next available routine GP appointment${waits?.next ? `: ${waitDate(waits.next)}` : ''}`} />
                <MiniStat label="Clinicians today" value={inCount} sub={`of ${visibleClinicians.length} with slots today`} title="Active clinicians shown on Who's in who have slots in EMIS today" />
              </div>
            </div>

            {/* Zone 3: the week */}
            <div className="lg:max-w-[340px]" style={{ flex: '1 1 250px', minWidth: 0, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8, boxShadow: HAIR }}>
              <div className="sl-sb"><span className="sl-k">This week</span><button type="button" className="sl-link" onClick={() => setActiveSection('huddle-forward')}>Capacity planning</button></div>
              <WeekBars days={weekDays} onPick={(d) => { if (d >= minDate && d <= maxDate) setViewingDate(new Date(d)); }} />
            </div>

            {/* The detail behind the figures above, one line until opened. */}
            <div style={{ flex: '1 1 100%', minWidth: 0, padding: '8px 20px', boxShadow: HAIR, fontSize: 13 }}>
              <div className="sl-r" style={{ flexWrap: 'wrap', gap: '4px 14px' }}>
                {predTotal > 0 && (
                  <span style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <span style={{ fontWeight: 600, color: predColour }}>{predLabel}</span>
                    <span className="sl-d"> · avg {todayDayName.slice(0, 3)} {predAvgDay}{liveFactors.slice(0, 2).map(f => ` · ${f.label} ${f.impact > 0 ? '+' : ''}${f.impact}`).join('')}</span>
                  </span>
                )}
                <span className="sl-r" style={{ gap: 14, marginLeft: 'auto', flexWrap: 'wrap' }}>
                  {predTotal > 0 && <button type="button" className="sl-link" aria-expanded={openDetail === 'demand'} onClick={() => toggle('demand')}>Demand factors</button>}
                  {capacity.bySlotType.length > 0 && <button type="button" className="sl-link" aria-expanded={openDetail === 'slots'} onClick={() => toggle('slots')}>Slot type breakdown</button>}
                </span>
              </div>
              {/* Shown while no per-practice demand settings are in place: the
                  prediction is list-size-scaled national rates, not this
                  practice's own pattern. Goes once a calibration has run. */}
              {pred?.usingFallback && slug && (
                <p style={{ margin: '4px 0 0', color: 'var(--sl-tight-fg)', lineHeight: 1.45 }}>
                  <b>Demand prediction is an estimate.</b> It uses national-average submission rates scaled to your list size of {(data._v4.practiceListSize || 0).toLocaleString()}. For a prediction that reflects your own demand, upload an AskMyGP CSV (12+ weeks recommended) in{' '}
                  <a href={`/v4/practice/${slug}?tab=demand`} className="underline" style={{ color: 'inherit' }}>Settings → Targets and demand</a>.
                </p>
              )}
              {openDetail === 'demand' && predTotal > 0 && (
                <div className="sl-in" style={{ margin: '8px 0 6px', padding: '10px 14px', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="sl-sb"><span className="sl-d">Base {todayDayName} avg</span><b>{predAvgDay}</b></div>
                  {liveFactors.map((f, i) => (
                    <div key={i} className="sl-sb"><span className="sl-d">{f.label}</span><b style={{ color: f.impact > 0 ? 'var(--sl-short-fg)' : 'var(--sl-ok-fg)' }}>{f.impact > 0 ? '+' : ''}{f.impact}</b></div>
                  ))}
                  <div className="sl-sb" style={{ paddingTop: 6, borderTop: '1px solid var(--sl-line)' }}><span style={{ fontWeight: 500 }}>Predicted total</span><b style={{ color: 'var(--g-text-max)' }}>{predTotal}</b></div>
                </div>
              )}
              {openDetail === 'slots' && (
                <div className="sl-in" style={{ margin: '8px 0 6px', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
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
                      <div key={i} className="sl-r" style={{ gap: 8 }}>
                        <div className="sl-d truncate" style={{ width: 150, textAlign: 'right', flexShrink: 0 }} title={s.name}>{s.name}</div>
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
    const rings = [
      { label: '0 to 7 days', start: 0, end: 7 },
      { label: '8 to 14', start: 7, end: 14 },
      { label: '15 to 21', start: 14, end: 21 },
      { label: '22 to 28', start: 21, end: 28 },
    ].map(({ label, start, end }) => {
      const slice = routineDays.slice(start, end).filter(d => d.available !== null && !d.isWeekend);
      const avail = slice.reduce((s, d) => s + (d.available || 0) + (d.embargoed || 0), 0);
      const booked = slice.reduce((s, d) => s + (d.booked || 0), 0);
      const total = avail + booked;
      const pct = total > 0 ? (avail / total) * 100 : 0;
      return { label, avail, booked, pct, state: pct > 50 ? 'ok' : pct >= 20 ? 'tight' : 'short' };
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
            <SlotFilter overrides={routineOverrides} setOverrides={setRoutineOverrides} knownSlotTypes={knownSlotTypes} activeSlotTypes={activeSlotTypes} title="Routine Slot Filter" readOnly={!canEdit} />
          </span>
        </div>
        {noneSelected ? (
          <div style={{ padding: '36px 24px', textAlign: 'center' }}>
            <h3 className="sl-title" style={{ marginBottom: 4 }}>No slots selected</h3>
            <p className="sl-d" style={{ margin: '0 auto', maxWidth: 380 }}>Open the filter above to choose which slot types to include as routine capacity.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4" style={{ padding: '16px 14px', gap: '14px 8px' }}>
              {rings.map(g => (
                <div key={g.label} title={`${g.avail} available, ${g.booked} booked`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center' }}>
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
                      <div className="sl-d" style={{ fontSize: 12 }}>wc {w.label}</div>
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
      <input type="text" value={newCardTitle} onChange={e => setNewCardTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addCapacityCard(); }}
        placeholder={placeholder} aria-label="Card title" autoFocus className="focus:outline-none focus:ring-2 focus:ring-indigo-500"
        style={{ flex: '1 1 160px', minWidth: 0, minHeight: 44, padding: '0 12px', borderRadius: 10, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-max)' }} />
      <button type="button" className="sl-btn sl-btn-primary" onClick={addCapacityCard} disabled={!newCardTitle.trim()}>Add</button>
      <button type="button" className="sl-btn" onClick={() => { setShowAddCard(false); setNewCardTitle(''); }} aria-label="Cancel">✕</button>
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
          <div className="sl-panel" style={{ padding: 32, textAlign: 'center', border: '2px dashed var(--sl-ok)' }}>
            <div style={{ color: 'var(--sl-ok-fg)', display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Icon d={ICONS.upload} size={36} /></div>
            <div className="sl-title">Drop CSV here</div>
          </div>
        </div>
      )}

      {/* Morning briefing and Huddle board are this place's other two views,
          so the buttons stand where the tab strip would repeat them. */}
      <PageTop tabs={false} className="!mb-0" headline={headline} sub={sub} actions={actions}
        lead={<DateStepper date={viewingDate} onPrev={() => navigateDay(-1)} onNext={() => navigateDay(1)} open={showCalendar} setOpen={setShowCalendar}
          value={toLocalIso(viewingDate)} min={toLocalIso(minDate)} max={toLocalIso(maxDate)} onPick={goToDate} />} />

      {error && <div role="alert" className="sl-panel" style={{ padding: '12px 18px', borderColor: 'var(--sl-short)', color: 'var(--sl-short-fg)' }}>{error}</div>}

      <div style={{ opacity: contentOpacity, transition: 'opacity 0.15s ease-in-out', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!huddleData ? (
          <section className="sl-panel" style={{ padding: '48px 24px', textAlign: 'center' }}>
            <div className="sl-d" style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}><Icon d={ICONS.upload} size={32} /></div>
            <h2 className="sl-title" style={{ marginBottom: 4 }}>No appointment data yet</h2>
            {canEdit ? (
              <>
                <p className="sl-d" style={{ margin: '0 0 16px' }}>Upload or drag-and-drop your EMIS CSV to see urgent capacity.</p>
                <button type="button" className="sl-btn sl-btn-primary" onClick={() => fileRef.current?.click()}>Select CSV File</button>
              </>
            ) : <p className="sl-d" style={{ margin: 0 }}>Ask an admin to upload today&apos;s EMIS appointment report.</p>}
          </section>
        ) : !isOpenDay ? (
          <section className="sl-panel" style={{ padding: '56px 24px', textAlign: 'center' }}>
            <div className="mx-auto" style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--sl-mute-soft)', border: '1px solid var(--sl-line)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16, color: 'var(--g-text-mid)' }}>
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><path d="M9 22V12h6v10" /></svg>
            </div>
            <h2 className="sl-title" style={{ fontSize: 20, marginBottom: 6 }}>Practice closed</h2>
            <p className="sl-d" style={{ margin: 0 }}>{longDate}</p>
            {/* Only said when it is the reason: a past or future weekday the
                upload does not reach. */}
            {!isViewingToday && !hasDataForDate && <p className="sl-d" style={{ margin: '4px 0 0', fontSize: 13 }}>No CSV data available for this date</p>}
            {viewingPrediction?.isBankHoliday && <div style={{ marginTop: 12 }}><Chip tone="tight">Bank Holiday</Chip></div>}
            {/* A closed day used to be a dead end. Anyone landing here on a
                Sunday wants the next day the practice is actually open. */}
            <div style={{ marginTop: 20 }}>
              <button type="button" className="sl-btn" onClick={jumpToNextOpenDay}>Go to the next open day &rarr;</button>
            </div>
          </section>
        ) : (
          <>
            {urgentPanel()}

            <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 1.45fr) minmax(0, 1fr)', gap: 16, alignItems: 'stretch' }}>
              <WhosInOut data={data} saveData={saveData} huddleData={huddleData} onNavigate={go} viewingDate={viewingDate} urgent={capacity} urgentOverrides={urgentOverrides} />
              <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
                {routinePanel()}
                <Noticeboard messages={huddleMessages} canEdit={canEdit} value={newMsg} setValue={setNewMsg} onAdd={addMessage} onRemove={removeMessage} />
              </div>
            </div>

            {/* ─── Custom capacity cards ─── */}
            {capacityCards.length === 0 ? (
              // Shows when a practice has not created any capacity cards yet.
              // Explains what the cards are for and how to add one.
              <section className="sl-panel" style={{ padding: '18px 20px' }}>
                <h2 className="sl-title" style={{ marginBottom: 4 }}>Capacity cards</h2>
                <p className="sl-d" style={{ margin: '0 0 12px', lineHeight: 1.5, maxWidth: 760 }}>
                  Build cards to track availability for specific clinic types, for example &quot;Diabetes review&quot;, &quot;Travel clinic&quot;, or &quot;First trimester antenatal&quot;. Each card filters the routine slot types you assign to it and shows availability across the next 7, 14, 21, or 28 days.
                </p>
                {canEdit
                  ? (!showAddCard
                    ? <button type="button" className="sl-btn" onClick={() => setShowAddCard(true)}>+ Create your first card</button>
                    : <div style={{ maxWidth: 520 }}>{addCardForm('e.g. Diabetes review')}</div>)
                  : <p className="sl-d" style={{ margin: 0, fontStyle: 'italic' }}>Ask an admin to set these up.</p>}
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
                      className="sl-panel group relative transition-all"
                      style={{
                        gridColumn: card.fullWidth ? '1 / -1' : undefined,
                        overflow: 'visible',
                        opacity: isCardDragging ? 0.4 : 1,
                        cursor: canEdit ? 'grab' : 'default',
                        boxShadow: isDragOver ? `0 0 0 2px ${accentBar}, 0 8px 24px rgba(0,0,0,0.3)` : undefined,
                      }}
                    >
                      <div className="sl-head" style={{ boxShadow: `inset 0 3px 0 ${accentBar}`, borderRadius: '16px 16px 0 0' }}>
                        <span className="sl-r" style={{ minWidth: 0 }}>
                          {/* Drag handle: shown on hover, only for editors */}
                          {canEdit && (
                            <span className="sl-d opacity-0 group-hover:opacity-60 transition-opacity" title="Drag to reorder" style={{ flex: 'none', display: 'flex' }}>
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>
                            </span>
                          )}
                          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: accentBar }} />
                          <span style={{ minWidth: 0, lineHeight: 1.25 }}>
                            <h3 className="sl-title truncate">{card.title}</h3>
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
                            palette: cardPalette,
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
                  <button type="button" onClick={() => setShowAddCard(true)} className="sl-d transition-colors"
                    style={{ minHeight: 80, borderRadius: 16, border: '2px dashed var(--sl-btn-bd)', background: 'transparent', cursor: 'pointer', fontSize: 14 }}>
                    + Add card
                  </button>
                ) : (
                  <section className="sl-panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {addCardForm('Card title...')}
                    <div className="sl-r" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {CARD_COLOURS.map(c => (
                        <button key={c.key} type="button" onClick={() => setNewCardColour(c.key)} title={c.label} aria-label={`${c.label} card`} aria-pressed={newCardColour === c.key}
                          className={`rounded bg-gradient-to-r ${c.gradient} transition-all ${newCardColour === c.key ? 'scale-110' : 'opacity-50 hover:opacity-100'}`}
                          style={{ width: 24, height: 24, outline: newCardColour === c.key ? '2px solid var(--g-text-max)' : 'none', outlineOffset: 2 }} />
                      ))}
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
