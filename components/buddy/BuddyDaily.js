'use client';
import { confirmDialog, promptDialog } from '@/components/ui';
import { PageTop, Panel, Sq, Chip, useShell } from '@/components/ui/slate';
import { buddyHeadline, notInBreakdown } from '@/lib/headline';
import { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { DAYS, getActiveWeekStart, addWeeks, formatWeekRange, getCurrentDay, generateBuddyAllocations, groupAllocationsByCovering, DEFAULT_SETTINGS, toHuddleDateStr, matchesStaffMember, computeDayStatus, logEvent, findCoveringAbsence, isCpdOn, getScheduledSessions } from '@/lib/data';
import { getCliniciansForDate, parseHuddleDateStr, getSlotRowsForClinicianDate, getSiteColour } from '@/lib/huddle';
import { getEffectivePattern, patternDayLabel } from '@/lib/session-patterns';
import { STATUS_TRANSITIONS, recordStatusChange, undoTransition, adjustTransition, getWindDownAlerts } from '@/lib/status-transitions';
import { canEditPracticeData } from '@/lib/permissions';
import { createClient } from '@/utils/supabase/client';
import BuddyOverrideModal from './BuddyOverrideModal';
import ChangeHistoryPanel from './ChangeHistoryPanel';
import { usualSites, siteByClinician, groupBySite } from './buddy-sites';

export default function BuddyDaily({ data, saveData, toast, selectedWeek, setSelectedWeek, selectedDay, setSelectedDay, syncStatus, helpers, huddleData, onRevertChange }) {
  const canEdit = canEditPracticeData(data);
  const shell = useShell();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { ensureArray, getDateKey, getDateKeyForDay, isPastDate, isToday, isClosedDay, getClosedReason, toggleClosedDay, hasPlannedAbsence, getPlannedAbsenceReason, getPresentClinicians, getAbsentClinicians, getDayOffClinicians, getClinicianStatus, getDayStatus, emis, togglePresence, getCurrentAllocations, getClinicianById } = helpers;
  // Who is signed in, for the "by" on anything changed by hand.
  const me = data?._v4?.userName || data?._v4?.userEmail || null;

  // Lazy supabase client for the manual override audit-log insert.
  // Allocations themselves still flow through saveData → /api/v4/data
  // (mutation 4 handles buddy_allocations writes), but the audit
  // event we write alongside lives on the audit_events table which
  // doesn't have a bulk-save path.
  const supabaseRef = useRef(null);
  if (!supabaseRef.current && typeof window !== 'undefined') {
    supabaseRef.current = createClient();
  }
  // Manual override modal state. When set, the modal renders for that
  // absent person + covertype combination. Cleared on save or cancel.
  const [overrideTarget, setOverrideTarget] = useState(null);

  const currentAlloc = getCurrentAllocations();
  const presentIds = ensureArray(getPresentClinicians(selectedDay));
  const absentIds = ensureArray(getAbsentClinicians(selectedDay));
  const dayOffIds = ensureArray(getDayOffClinicians(selectedDay));
  const cliniciansList = ensureArray(data.clinicians).filter(c => c.buddyCover && c.status !== 'left' && c.status !== 'administrative');

  // Wind-down awareness: while a clinician has an active windDown marker
  // (set via the Has left / Long-term sick transitions), their EMIS
  // mismatches are EXPECTED - a leaver's sessions typically stay in EMIS
  // for future weeks, and a sick person's are missing. Flagging them again
  // every week was the "it keeps re-asking me" bug. Suppress them from
  // both mismatch detectors and show a greyed label on the board instead.
  const windDownFor = (c, dateKey) =>
    c?.windDown && dateKey >= c.windDown.startDate && dateKey <= c.windDown.endDate
      ? c.windDown
      : null;
  const windDownLabel = (wd) => {
    if (!wd?.endDate) return 'No end date';
    const weeksLeft = Math.max(0, Math.ceil((new Date(wd.endDate + 'T23:59:59') - Date.now()) / (7 * 86400000)));
    return `${weeksLeft} week${weeksLeft === 1 ? '' : 's'} left`;
  };
  const [wdMenuOpen, setWdMenuOpen] = useState(null); // clinicianId
  useEffect(() => {
    if (!wdMenuOpen) return undefined;
    const close = () => setWdMenuOpen(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [wdMenuOpen]);
  // A click on someone who is not in sets them in: that is the only thing it
  // can mean. A click on someone who is in cannot know whether they are now
  // on a day off (cover only views) or away (cover files and actions), so it
  // asks. askFor is the id of the person being asked about.
  const [askFor, setAskFor] = useState(null);
  useEffect(() => {
    if (!askFor) return undefined;
    const close = () => setAskFor(null);
    const onKey = (e) => { if (e.key === 'Escape') setAskFor(null); };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', onKey); };
  }, [askFor]);
  const changeStatus = (e, c, status) => {
    e.stopPropagation();
    if (status === 'present') { setHovered(null); setWdMenuOpen(null); setAskFor((id) => (id === c.id ? null : c.id)); }
    else { setAskFor(null); togglePresence(c.id, selectedDay, 'present'); }
  };
  const presentClinicians = cliniciansList.filter(c => presentIds.includes(c.id));
  const absentClinicians = cliniciansList.filter(c => absentIds.includes(c.id));
  const dayOffClinicians = cliniciansList.filter(c => dayOffIds.includes(c.id));
  const hasAllocations = currentAlloc && (Object.keys(currentAlloc.allocations || {}).length > 0 || Object.keys(currentAlloc.dayOffAllocations || {}).length > 0);
  const groupedAllocations = currentAlloc ? groupAllocationsByCovering(currentAlloc.allocations || {}, currentAlloc.dayOffAllocations || {}, presentIds) : {};

  // One source for the day: who is in, why, and who was changed by hand.
  // (This used to recompute "natural" attendance from the rota here, which
  // could not know about EMIS.)
  const dayStatus = getDayStatus ? getDayStatus(selectedDay) : null;
  const overriddenIds = new Set(dayStatus?.overriddenIds || []);
  const whyOf = (id) => dayStatus?.why?.[id] || null;

  const csvMismatches = (() => {
    if (!huddleData) return { presentNoCSV: new Set(), absentHasCSV: new Set() };
    const dateKey = getDateKey();
    const d = new Date(dateKey + 'T12:00:00');
    const csvDateStr = toHuddleDateStr(d);
    const csvClinicians = getCliniciansForDate(huddleData, csvDateStr);
    // Closed-day test on the REGISTER, not on raw count: bank-holiday
    // skeletons carry synthetic rows ("Unknown", "TRIAGE, TELEPHONE (Dr)")
    // that defeat any count threshold. If nobody on the actual staff
    // register has sessions, the practice is shut.
    if (!csvClinicians.some((n) => cliniciansList.some((c) => matchesStaffMember(n, c)))) {
      return { presentNoCSV: new Set(), absentHasCSV: new Set() };
    }
    const presentNoCSV = new Set();
    const absentHasCSV = new Set();
    presentIds.forEach(id => {
      const c = cliniciansList.find(cl => cl.id === id);
      if (!c || windDownFor(c, dateKey)) return;
      const inCSV = csvClinicians.some(csv => matchesStaffMember(csv, c));
      if (!inCSV) presentNoCSV.add(id);
    });
    [...absentIds, ...dayOffIds].forEach(id => {
      const c = cliniciansList.find(cl => cl.id === id);
      if (!c || windDownFor(c, dateKey)) return;
      // Half-day TeamNet absences (session am/pm): EMIS sessions in the
      // other half of the day are EXPECTED, not an inconsistency.
      const cov = findCoveringAbsence(data, id, dateKey);
      if (cov?.session === 'am' || cov?.session === 'pm') return;
      const inCSV = csvClinicians.some(csv => matchesStaffMember(csv, c));
      if (inCSV) absentHasCSV.add(id);
    });
    return { presentNoCSV, absentHasCSV };
  })();
  const hasCsvMismatches = csvMismatches.presentNoCSV.size > 0 || csvMismatches.absentHasCSV.size > 0;

  // ─── Plain-English "why this status" for the hover tooltip ───────────
  // Mirrors the decision path in computeDayStatus so the explanation is
  // always faithful to how the conclusion was actually reached: working-
  // days grid → planned leave today → multi-day leave block → day-off
  // upgraded for cover → manual override.
  const [hovered, setHovered] = useState(null); // { id, rect }
  const explainStatus = (c) => {
    const dateKey = getDateKey();
    const status = getClinicianStatus(c.id, selectedDay); // present | absent | dayoff
    const dayRota = data?.weeklyRota?.[selectedDay] || [];
    const scheduled = (Array.isArray(dayRota) ? dayRota : Object.values(dayRota)).includes(c.id);
    const planned = hasPlannedAbsence(c.id, dateKey);
    const reason = planned ? tidyReason(getPlannedAbsenceReason(c.id, dateKey)) : null;
    const isOverridden = overriddenIds.has(c.id) || whyOf(c.id) === 'manual';
    const cpd = !isOverridden && (dayStatus?.cpd || []).includes(c.id);
    const why = whyOf(c.id);
    // The board shows any day of the week, so "today" is only said of today.
    const on = isToday(dateKey) ? 'today' : `on ${selectedDay}`;
    const lines = [];

    const wd = windDownFor(c, dateKey);
    if (c.longTermAbsent) {
      lines.push('Flagged as long term absent, so always counted as away until that flag is cleared.');
    } else if (wd && !isOverridden && status !== 'present') {
      lines.push(wd.type === 'sick'
        ? `Set as long term absent, so counted as away until ${shortDate(wd.endDate)}. Cover files and actions their results.`
        : `Set as leaving. Their remaining work is covered until ${shortDate(wd.endDate)}.`);
    } else if (isOverridden) {
      lines.push(`Set as ${status === 'present' ? 'in' : status === 'absent' ? 'away' : 'a day off'} by hand ${on === 'today' ? 'for today' : `for ${selectedDay}`}. This wins over EMIS and TeamNet.`);
    } else if (why === 'emis-in') {
      lines.push(`EMIS has sessions for them ${on}, so they are counted as in.`);
    } else if (why === 'emis-in-extra') {
      lines.push(`EMIS has sessions for them ${on}, so they are counted as in, although ${selectedDay} is not one of their usual working days.`);
    } else if (why === 'emis-in-clash') {
      lines.push(`EMIS has sessions for them ${on}, so they are counted as in. TeamNet has them on leave${reason ? ` (${reason})` : ''}. One of the two needs correcting.`);
    } else if (why === 'emis-out-leave') {
      lines.push(`Nothing in EMIS for them ${on}, and leave is recorded${reason ? ` (${reason})` : ''}.`);
    } else if (why === 'emis-out-cpd') {
      lines.push(status === 'absent'
        ? `On CPD ${on} and away the next day they are due in, so cover files and actions their results.`
        : `On CPD ${on}. Treated like a day off, so cover only views results.`);
    } else if (why === 'emis-out-swap') {
      lines.push(`${selectedDay} is a usual working day, but EMIS has nothing for them ${on} and no leave is recorded. They are working either side, so this is treated as a swapped day off and cover only views results.`);
    } else if (why === 'emis-out-run') {
      lines.push(`${selectedDay} is a usual working day, but EMIS has nothing for them ${on} or on a neighbouring working day, and no leave is recorded. Treated as away, so cover files and actions their results.`);
    } else if (status === 'present') {
      lines.push(`Works ${selectedDay}s in the working days grid, and has no leave recorded ${on === 'today' ? 'for today' : `for this ${selectedDay}`}.`);
    } else if (cpd && status === 'dayoff') {
      lines.push(`On CPD ${on}. Treated like a day off, so cover only views results.`);
    } else if (cpd && status === 'absent') {
      lines.push(`On CPD ${on} and on leave the next day they are in, so cover files and actions their results.`);
    } else if (status === 'dayoff') {
      if (planned) {
        lines.push(`${reason || 'Leave'} is recorded, and ${selectedDay} is not one of their working days, so it counts as a day off and cover only views results.`);
      } else {
        lines.push(dayStatus?.emisLed
          ? `Nothing in EMIS for them ${on}, and ${selectedDay} is not one of their usual working days. A normal day off.`
          : `Does not work ${selectedDay}s in the working days grid, so this is a normal day off. Cover only views results.`);
      }
    } else if (status === 'absent') {
      if (planned) {
        lines.push(`On planned leave ${on}${reason ? ` (${reason})` : ''}.`);
      } else if (!scheduled) {
        lines.push(`Normally off on ${selectedDay}s, but needs full cover because the working day before or after is leave.`);
      } else {
        lines.push('Counted as away because this day sits inside a run of leave (the leave was recorded on a working day either side).');
      }
    }

    if (csvMismatches.presentNoCSV.has(c.id)) lines.push('Check: no sessions found for them in the latest EMIS upload.');
    if (csvMismatches.absentHasCSV.has(c.id)) lines.push(`Check: EMIS shows sessions booked for them ${on}.`);

    // Audit trail: who last changed this clinician's status for this day.
    const ovMeta = data?.dailyOverrides?.[`${dateKey}-${selectedDay}`]?.meta?.[c.id];
    if (ovMeta?.at) lines.push(`Changed by ${ovMeta.by || 'a colleague'}, ${stamp(ovMeta.at)}`);
    return { chip: chipFor(c, status), lines };
  };

  const handleGenerate = () => {
    const dateKey = getDateKey();
    const day = selectedDay;
    const cls = ensureArray(data.clinicians).filter(c => c.buddyCover && c.status !== 'left' && c.status !== 'administrative');
    const status = computeDayStatus(data, dateKey, day, emis);
    const { allocations, dayOffAllocations } = generateBuddyAllocations(cls, status.present, status.absent, status.dayOff, data.settings || DEFAULT_SETTINGS);
    const newHistory = { ...data.allocationHistory, [dateKey]: { date: dateKey, day, allocations, dayOffAllocations, presentIds: status.present, absentIds: status.absent, dayOffIds: status.dayOff, hasOverride: status.hasOverride, overriddenIds: status.overriddenIds , emisLed: status.emisLed} };
    saveData(logEvent({ ...data, allocationHistory: newHistory }, 'allocation', `Buddy allocation generated for ${day} ${dateKey}`));
  };

  const handleCopyDay = () => {
    const dateKey = getDateKey();
    const date = new Date(dateKey + 'T12:00:00');
    if (!currentAlloc) return;
    const grouped = groupAllocationsByCovering(currentAlloc.allocations || {}, currentAlloc.dayOffAllocations || {}, currentAlloc.presentIds || []);

    let s = 'BUDDY COVER\n';
    s += `${date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}\n`;
    // Public URL line — included only if this practice has opted in to
    // the public buddy cover page (BuddyCoverSettings → "Public buddy
    // cover page" toggle). Otherwise the URL would 404 for whoever
    // clicked it from EMIS, so we omit it. Environment-aware host —
    // uses window.location.origin so previews don't paste production
    // URLs into clipboards.
    const slug = data?._v4?.practiceSlug;
    if (data?._v4?.practiceBuddyCoverPublic && slug && typeof window !== 'undefined') {
      const host = window.location.host.replace(/^app\./, ''); // strip app. subdomain if present
      s += `https://${host}/buddy/${slug}\n\n`;
    } else {
      s += '\n';
    }

    const rows = ensureArray(currentAlloc.presentIds).map(id => {
      const c = getClinicianById(id); const t = grouped[id] || { absent: [], dayOff: [] };
      return c ? { clinician: c, tasks: t, hasAllocs: t.absent.length > 0 || t.dayOff.length > 0 } : null;
    }).filter(Boolean).filter(r => r.hasAllocs);

    if (rows.length > 0) {
      rows.forEach(({ clinician, tasks }) => {
        const initials = clinician.initials || '??';
        const padded = initials.length < 4 ? initials + ' '.repeat(4 - initials.length) : initials;
        const parts = [];
        if (tasks.absent.length > 0) parts.push('File: ' + tasks.absent.map(id => getClinicianById(id)?.initials || '??').join(' '));
        if (tasks.dayOff.length > 0) parts.push('View: ' + tasks.dayOff.map(id => (getClinicianById(id)?.initials || '??') + (isCpdOn(data, id, dateKey) ? ' (CPD)' : '')).join(' '));
        s += `  ${padded}\t${parts.join('  |  ')}\n`;
      });
    } else {
      s += '  No cover needed\n';
    }

    navigator.clipboard.writeText(s.trim());
    toast?.(`${selectedDay} copied for EMIS`, 'success', 2000);
  };

  const handleCopyWeek = () => {
    const missing = DAYS.filter(d => { const dk = getDateKeyForDay(d); return !isClosedDay(dk) && !data?.allocationHistory?.[dk]; });
    if (missing.length > 0) { toast?.(`The week cannot be copied yet: no cover is saved for ${missing.join(', ')}`, 'warning', 5000); return; }

    let s = 'BUDDY COVER\n';
    const wcDate = new Date(getDateKeyForDay('Monday') + 'T12:00:00');
    s += `Week commencing ${wcDate.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}\n`;
    // See handleCopyDay for the same logic — URL included only when
    // the practice has opted in to the public buddy cover page.
    const slug = data?._v4?.practiceSlug;
    if (data?._v4?.practiceBuddyCoverPublic && slug && typeof window !== 'undefined') {
      const host = window.location.host.replace(/^app\./, '');
      s += `https://${host}/buddy/${slug}\n\n`;
    } else {
      s += '\n';
    }

    DAYS.forEach(d => {
      const dk = getDateKeyForDay(d);
      const dt = new Date(dk + 'T12:00:00');
      const ds = dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();

      if (isClosedDay(dk)) {
        s += `${ds}\n  PRACTICE CLOSED - ${getClosedReason(dk)}\n\n`;
        return;
      }

      const e = data?.allocationHistory?.[dk];
      if (!e) { s += `${ds}\n  No allocation generated\n\n`; return; }

      const g = groupAllocationsByCovering(e.allocations || {}, e.dayOffAllocations || {}, e.presentIds || []);
      const rows = (e.presentIds || []).map(id => {
        const c = getClinicianById(id);
        const t = g[id] || { absent: [], dayOff: [] };
        return c ? { clinician: c, tasks: t, canCover: c.canProvideCover !== false, hasAllocs: t.absent.length > 0 || t.dayOff.length > 0 } : null;
      }).filter(Boolean);
      rows.sort((a, b) => {
        if (a.canCover && !b.canCover) return -1;
        if (!a.canCover && b.canCover) return 1;
        if (a.hasAllocs && !b.hasAllocs) return -1;
        if (!a.hasAllocs && b.hasAllocs) return 1;
        return 0;
      });

      const activeRows = rows.filter(r => r.hasAllocs);
      if (activeRows.length === 0) { s += `${ds}\n  No cover needed\n\n`; return; }

      s += `${ds}\n`;
      activeRows.forEach(({ clinician, tasks }) => {
        const initials = clinician.initials || '??';
        const padded = initials.length < 4 ? initials + ' '.repeat(4 - initials.length) : initials;
        const parts = [];
        if (tasks.absent.length > 0) parts.push('File: ' + tasks.absent.map(id => getClinicianById(id)?.initials || '??').join(' '));
        if (tasks.dayOff.length > 0) parts.push('View: ' + tasks.dayOff.map(id => (getClinicianById(id)?.initials || '??') + (isCpdOn(data, id, dk) ? ' (CPD)' : '')).join(' '));
        s += `  ${padded}\t${parts.join('  |  ')}\n`;
      });
      s += '\n';
    });

    navigator.clipboard.writeText(s.trim());
    toast?.('Week copied for EMIS', 'success', 2000);
  };

  // Week strip data
  const weekAbsences = useMemo(() => {
    const abs = {};
    DAYS.forEach(d => {
      const dk = getDateKeyForDay(d);
      abs[d] = ensureArray(data?.plannedAbsences).filter(a => dk >= a.startDate && dk <= a.endDate).map(a => {
        const c = cliniciansList.find(cl => cl.id === a.clinicianId);
        return c ? { ...a, clinician: c } : null;
      }).filter(Boolean);
    });
    return abs;
    // ensureArray and getDateKeyForDay come off the `helpers` prop object,
    // which the parent rebuilds every render. Listing them would recompute
    // this on every render, which is what the memo exists to avoid; the data
    // they read is already in the dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.plannedAbsences, selectedWeek, cliniciansList]);

  // ═══ Weekly inconsistency review ═══
  // Clinician-days where the buddy board and the EMIS CSV disagree, across
  // this week's editable (non-past) days. A row disappears once someone makes
  // an explicit Present/Absent decision (which also stamps who + when).
  // Suggestions: a clinician with NO EMIS sessions on every CSV-covered,
  // non-past day they are due in this week has effectively disappeared from
  // EMIS "moving forward" - that pattern deserves a proactive suggestion
  // (left? long-term sick?) rather than a pile of identical daily rows.
  // One-off single-day mismatches stay as simple Present/Absent rows.
  // Inline status-transition confirm state for the inconsistency panel:
  // { id, key } when a row's "Left" / "Sick" option is open, plus the
  // editable cover period in weeks.
  const [transitionOpen, setTransitionOpen] = useState(null);
  // Dates, not week counts — "until 28 Sept" is how a practice actually
  // talks about cover. Default seeds from the transition's old week preset.
  const [transitionUntil, setTransitionUntil] = useState('');
  const [suggestMenuOpen, setSuggestMenuOpen] = useState(null); // clinicianId

  const confirmTransition = (clinicianId) => {
    const t = STATUS_TRANSITIONS[transitionOpen?.key];
    if (!t) return;
    // Through the shared path, so the change is recorded on Staff changes
    // too and replaces any earlier record of the same absence.
    const next = recordStatusChange(data, clinicianId, t.key, {
      untilDate: transitionUntil || undefined,
      by: me,
    });
    // saveData is the persistence path: the save route's Mutation 6b writes
    // wind_down for any clinician whose incoming copy carries the field.
    // (A persistWindDown helper was called here for months without ever
    // being defined - every apply threw after saving.)
    saveData(next);
    setTransitionOpen(null);
  };

  const weekMismatches = (() => {
    if (!huddleData || !canEdit) return [];
    const out = [];
    DAYS.forEach((day) => {
      const dateKey = getDateKeyForDay(day);
      if (isPastDate(dateKey)) return;
      const csvDateStr = toHuddleDateStr(new Date(dateKey + 'T12:00:00'));
      const csvClinicians = getCliniciansForDate(huddleData, csvDateStr);
      // Closed-day test on the register (see daily guard).
      if (!csvClinicians.some((n) => cliniciansList.some((c) => matchesStaffMember(n, c)))) return;
      if (csvClinicians.length === 0) return; // no CSV evidence for that day
      const dayMeta = data?.dailyOverrides?.[`${dateKey}-${day}`]?.meta || {};
      cliniciansList.forEach((c) => {
        if (windDownFor(c, dateKey)) return; // wind-down active - mismatches are expected
        const covHalf = findCoveringAbsence(data, c.id, dateKey);
        if (covHalf?.session === 'am' || covHalf?.session === 'pm') return; // half-day leave - other half in EMIS is expected
        if (dayMeta[c.id]) return; // explicitly decided — reviewed
        const status = getClinicianStatus(c.id, day);
        const inCSV = csvClinicians.some((csv) => matchesStaffMember(csv, c));
        if (status === 'present' && !inCSV) out.push({ id: c.id, name: c.name, day, type: 'presentNoCSV' });
        else if (status === 'absent' && inCSV) out.push({ id: c.id, name: c.name, day, type: 'absentHasCSV' });
        // EMIS leads, so they are shown as in - but TeamNet says leave.
        else if (status === 'present' && inCSV && (getDayStatus?.(day)?.flags?.leaveClash || []).includes(c.id)) out.push({ id: c.id, name: c.name, day, type: 'leaveClash' });
      });
    });
    return out;
  })();

  // Wind-down ERROR detection: someone marked as LEFT should not be in
  // EMIS at all. If they are, something has gone wrong - surface it
  // loudly rather than suppressing it.
  // Hover detail for mismatch rows: the actual EMIS appointments behind
  // "marked absent - EMIS has sessions", so a CPD-only day is instantly
  // distinguishable from real clinical work.
  const [slotTip, setSlotTip] = useState(null); // { x, y, name, day, lines }
  const showSlotTip = (ev, m) => {
    try {
    if (!huddleData) return;
    const dk = getDateKeyForDay(m.day);
    const csvStr = toHuddleDateStr(new Date(dk + 'T12:00:00'));
    const c = cliniciansList.find((x) => x.id === m.id);
    const names = getCliniciansForDate(huddleData, csvStr);
    const csvName = c ? names.find((n) => matchesStaffMember(n, c)) : null;
    const rows = csvName ? (getSlotRowsForClinicianDate(huddleData, csvStr, csvName) || []) : [];
    const agg = {};
    for (const r of rows) {
      const key = `${r.slotType || 'Unknown'}|${String(r.time || '').toLowerCase().includes('before') ? 'AM' : String(r.time || '').toLowerCase().includes('after') ? 'PM' : (r.time || '')}`;
      agg[key] = (agg[key] || 0) + (Number(r.count) || 1);
    }
    const lines = Object.entries(agg)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([k, n]) => { const [t, when] = k.split('|'); return `${n}x ${t}${when ? ` (${when})` : ''}`; });
    // Anchor to the CURSOR, not the row: these rows span the panel, so
    // centring on the element put the popup far from the mouse.
    setSlotTip({ x: ev.clientX, y: ev.clientY - 12, name: m.name, day: m.day, lines });
    } catch (e) { console.error('[gpdash] slot tip failed:', e?.message); }
  };

  const cliniciansListWithWindDown = ensureArray(data.clinicians).filter((c) => c.windDown && c.status !== 'left');
  const windDownAlerts = (canEdit && huddleData) ? getWindDownAlerts(data, huddleData, { getDateKeyForDay }) : [];

  // REVERSE inconsistency (user request): a clinician who regularly HAS
  // EMIS sessions on a weekday that is not one of their working days.
  // The system works out which day it is by scanning the last 28 days of
  // CSV history: 2+ occurrences of sessions on that weekday, while the
  // rota says not working, earns a suggestion to add the working day.
  // Session pattern labels for the viewed day (shared engine - same
  // source as the working days grid and locum spend).
  const dayPatternLabels = useMemo(() => {
    if (!huddleData) return {};
    const out = {};
    for (const c of cliniciansList) {
      const eff = getEffectivePattern(huddleData, c, data?.huddleSettings || {}, { data });
      out[c.id] = patternDayLabel(eff[selectedDay]);
    }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [huddleData, cliniciansList, data?.huddleSettings?.sessionPatternOverrides, selectedDay]);

  const rotaSuggestions = useMemo(() => {
    if (!canEdit || !huddleData?.dates?.length) return [];
    const ignores = data?.huddleSettings?.rotaSuggestionIgnores || {};
    const dayNums = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5 };
    const cutoff = Date.now() - 28 * 86400000;
    const byDay = {};
    for (const ds of huddleData.dates) {
      const d = parseHuddleDateStr(ds);
      if (!d || isNaN(d) || d.getTime() < cutoff || d.getTime() > Date.now()) continue;
      const dayName = Object.keys(dayNums).find((k) => dayNums[k] === d.getDay());
      if (!dayName) continue;
      (byDay[dayName] = byDay[dayName] || []).push(ds);
    }
    const out = [];
    for (const c of cliniciansList) {
      if (c.windDown) continue;
      for (const [dayName, dsList] of Object.entries(byDay)) {
        if (getScheduledSessions(data, c.id, dayName).length) continue;
        if (ignores[`${c.id}-${dayName}`]) continue;
        let hits = 0;
        for (const ds of dsList) {
          const names = getCliniciansForDate(huddleData, ds);
          if (names.some((n) => matchesStaffMember(n, c))) hits += 1;
        }
        if (hits >= 2) out.push({ clinicianId: c.id, name: c.name, dayName, hits, weeks: dsList.length });
      }
    }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [huddleData, data?.weeklyRota, data?.huddleSettings?.rotaSuggestionIgnores, cliniciansList, canEdit]);

  const applyRotaSuggestion = (sug) => {
    if (!canEdit) return;
    // Sessions from what EMIS actually showed on those days (fallback
    // morning + afternoon) - written to the authoritative sessionRota,
    // with the day-level view re-derived in the same save.
    const c = cliniciansList.find((x) => x.id === sug.clinicianId);
    const inferred = c && huddleData ? getEffectivePattern(huddleData, c, data?.huddleSettings || {})[sug.dayName]?.slots : null;
    const slots = inferred?.length ? inferred : ['M', 'A'];
    const sessionRota = { ...(data.sessionRota || {}), [sug.clinicianId]: { ...(data.sessionRota?.[sug.clinicianId] || {}), [sug.dayName]: slots } };
    const rota = { ...(data.weeklyRota || {}) };
    rota[sug.dayName] = [...new Set([...ensureArray(rota[sug.dayName]), sug.clinicianId])];
    saveData(logEvent({ ...data, sessionRota, weeklyRota: rota }, 'staff',
      `${sug.dayName} added as a working day for ${sug.name} (${slots.join('+')}) - EMIS showed sessions on ${sug.hits} of the last ${sug.weeks} ${sug.dayName}s`));
  };

  const ignoreRotaSuggestion = (sug) => {
    if (!canEdit) return;
    const hs = data.huddleSettings || {};
    const ignores = { ...(hs.rotaSuggestionIgnores || {}), [`${sug.clinicianId}-${sug.dayName}`]: true };
    saveData({ ...data, huddleSettings: { ...hs, rotaSuggestionIgnores: ignores } }, false);
  };

  // [ and ] step the week, unless someone is typing.
  useEffect(() => {
    const onKey = (e) => {
      const t = e.target;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === '[') { e.preventDefault(); setSelectedWeek(addWeeks(selectedWeek, -1)); }
      else if (e.key === ']') { e.preventDefault(); setSelectedWeek(addWeeks(selectedWeek, 1)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedWeek, setSelectedWeek]);

  const undoWindDown = async (clinicianId) => {
    if (!canEdit) return;
    const c = cliniciansList.find((x) => x.id === clinicianId) || (data.clinicians || []).find?.((x) => x.id === clinicianId);
    const label = c?.windDown?.type === 'sick' ? 'long term absence' : 'has left';
    setWdMenuOpen(null);
    if (!(await confirmDialog({ title: `Undo ${label} for ${c?.name || 'this clinician'}?`, message: 'They go back to their usual working days, and the cover that was set up for the period is removed.', confirmLabel: 'Undo status', danger: true }))) return;
    saveData(undoTransition(data, clinicianId, { by: me }));
  };

  const adjustWindDown = async (clinicianId) => {
    if (!canEdit) return;
    const c = (data.clinicians || []).find((x) => x.id === clinicianId);
    if (!c?.windDown) return;
    setWdMenuOpen(null);
    const v = await promptDialog({
      title: 'Change the end date', message: `${c.name} is covered until ${longDate(c.windDown.endDate)}.`,
      label: 'New end date', type: 'date', defaultValue: c.windDown.endDate,
      validate: (x) => (!/^\d{4}-\d{2}-\d{2}$/.test(x) ? 'Pick a date.' : x < (c.windDown.startDate || '') ? 'The end date is before the start date.' : ''),
    });
    if (!v) return;
    const adjusted = adjustTransition(data, clinicianId, v.trim(), { by: me });
    saveData(adjusted);
  };

  // Group this week's presentNoCSV mismatches by clinician; if someone is
  // missing from EMIS on 2+ days AND on every day we have CSV evidence for
  // them, promote them to a suggestion card and drop their daily rows.
  const { suggestions, singleMismatches } = (() => {
    const byClin = {};
    weekMismatches.forEach((m) => {
      if (m.type !== 'presentNoCSV') return;
      (byClin[m.id] = byClin[m.id] || { id: m.id, name: m.name, days: [] }).days.push(m.day);
    });
    const suggested = Object.values(byClin).filter((g) => g.days.length >= 2);
    const suggestedIds = new Set(suggested.map((g) => g.id));
    return {
      suggestions: suggested,
      singleMismatches: weekMismatches.filter((m) => !(m.type === 'presentNoCSV' && suggestedIds.has(m.id))),
    };
  })();

  // This week's decisions (audit history for the panel): every stamped manual
  // presence decision across the week, newest first.
  const decidedThisWeek = (() => {
    const out = [];
    DAYS.forEach((day) => {
      const dateKey = getDateKeyForDay(day);
      const meta = data?.dailyOverrides?.[`${dateKey}-${day}`]?.meta || {};
      Object.entries(meta).forEach(([cid, m]) => {
        const c = cliniciansList.find((cl) => cl.id === cid);
        out.push({ id: cid, name: c?.name || 'Unknown', day, to: m.to, by: m.by, at: m.at });
      });
    });
    return out.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
  })();

  // ─── What the page draws ─────────────────────────────────────────────
  const dateKey = getDateKey();
  const past = isPastDate(dateKey);
  const closed = isClosedDay(dateKey);
  const slug = data?._v4?.practiceSlug;
  const buddyIds = new Set(cliniciansList.map((c) => c.id));

  // Sites: a coloured square per person, and the attendance list in groups.
  const sites = data?.roomAllocation?.sites?.length ? data.roomAllocation.sites : (data?.huddleSettings?.sites || data?.sites || []);
  const usual = useMemo(() => usualSites(huddleData), [huddleData]);
  const siteOf = siteByClinician({ huddleData, clinicians: cliniciansList, sites, dateKey, usual });
  const colourOf = (c) => (c && siteOf[c.id] ? getSiteColour(siteOf[c.id], sites) : null);
  const siteGroups = groupBySite(cliniciansList, siteOf, sites, (name) => getSiteColour(name, sites));

  const headline = buddyHeadline({
    absentIds, dayOffIds,
    allocations: currentAlloc?.allocations || {}, dayOffAllocations: currentAlloc?.dayOffAllocations || {},
    generated: !!currentAlloc, closed, past,
  });

  // The board is generated FROM the TeamNet sync, and a fortnight-old one
  // looks the same as a fresh one, so past 24 hours it turns amber with its age.
  const syncAgeH = data.lastSyncTime ? (Date.now() - new Date(data.lastSyncTime).getTime()) / 3600000 : null;
  const syncStale = syncAgeH != null && syncAgeH > 24;
  const syncLabel = data.lastSyncTime
    ? (syncStale
        ? `TeamNet synced ${Math.floor(syncAgeH / 24)} day${Math.floor(syncAgeH / 24) === 1 ? '' : 's'} ago`
        : `TeamNet synced ${stamp(data.lastSyncTime)}`)
    : 'TeamNet not synced';
  const onThisWeek = selectedWeek.getTime() === getActiveWeekStart().getTime();

  // Who covers whom, one row per person who is away. The saved allocation
  // says who was given to whom; whether that is "file and action" or "view
  // only" is read from the LIVE status, because a day off can turn into an
  // absence after the cover was worked out. Someone now in needs no row.
  const coverOf = {};
  presentIds.filter((id) => buddyIds.has(id)).forEach((covererId) => {
    const t = groupedAllocations[covererId] || { absent: [], dayOff: [] };
    (t.absent || []).forEach((aid) => { coverOf[aid] = { covererId, stored: 'absent' }; });
    (t.dayOff || []).forEach((aid) => { coverOf[aid] = { covererId, stored: 'dayOff' }; });
  });
  const overrideFor = (aid) => (currentAlloc?.manualOverrides || []).filter((o) => o.absentId === aid && o.toCovererId === coverOf[aid]?.covererId).pop() || null;
  const awayRows = [
    ...absentClinicians.map((c) => ({ c, live: 'absent' })),
    ...dayOffClinicians.map((c) => ({ c, live: 'dayOff' })),
  ];
  // Cover is "worked out" when a saved entry exists and either gives someone
  // to somebody or has nobody to give (everyone in is a finished answer too).
  const worked = !!currentAlloc && (hasAllocations || awayRows.length === 0);
  const canReassign = canEdit && !past;
  const reassignTargets = awayRows.filter((r) => coverOf[r.c.id]).map((r) => ({ absentId: r.c.id, coverType: coverOf[r.c.id].stored, currentCovererId: coverOf[r.c.id].covererId }));

  // The one chip for a person on this day, used by the cover table, the
  // Attendance list and the hover card, so the three can never disagree.
  // The WORD is the reason when one is recorded; the TONE is the state:
  // red is away (cover files and actions), grey is a day off (cover only
  // views). A reason that lands on a day off says so in words as well
  // ("Annual leave, day off"), because leave on its own reads as away.
  const chipFor = (c, status) => {
    if (status === 'present') return { label: 'In', tone: 'ok', state: 'In' };
    const away = status === 'absent';
    const state = away ? 'Away' : 'Day off';
    const wd = windDownFor(c, dateKey);
    const why = whyOf(c.id);
    const byHand = overriddenIds.has(c.id) || why === 'manual';
    let label = null; let tone = away ? 'short' : 'mute';
    if (byHand) label = null;                                   // a hand change is the whole story
    else if (c.longTermAbsent || wd?.type === 'sick') label = 'Long term absence';
    else if (wd) label = 'Leaving';
    else if (hasPlannedAbsence(c.id, dateKey)) {
      label = tidyReason(getPlannedAbsenceReason(c.id, dateKey));
      if (/train|study|cpd|course/i.test(label)) tone = 'tight';
    } else if (isCpdOn(data, c.id, dateKey)) { label = 'CPD'; tone = 'tight'; }
    else if (why === 'emis-out-swap') label = 'Swapped day off';
    else if (why === 'emis-out-run') label = 'Not in EMIS';
    if (!label || label === state) return { label: state, tone, state };
    const saysDayOff = /day off/i.test(label);
    return { label: away || saysDayOff ? label : `${label}, day off`, tone, state };
  };

  // The "why" card opens on hover and on keyboard focus.
  const showWhy = (c) => (e) => { const r = e.currentTarget.getBoundingClientRect(); setHovered({ id: c.id, rect: { top: r.top, left: r.left, width: r.width, height: r.height } }); };
  const hideWhy = (c) => () => setHovered((h) => (h?.id === c.id ? null : h));
  const hoverProps = (c) => ({ onMouseEnter: showWhy(c), onMouseLeave: hideWhy(c), onFocus: showWhy(c), onBlur: hideWhy(c) });

  // EMIS stamps the upload "16-Dec-2026"; show the day and month.
  const uploadDay = (v) => {
    const str = String(v);
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) return new Date(str.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return str.replace(/-/g, ' ').replace(/ \d{4}$/, '');
  };
  // The EMIS check: everything that needs a decision, as one list.
  const issueCount = windDownAlerts.length + rotaSuggestions.length + suggestions.length + singleMismatches.length;
  const emisLine = dayStatus?.emisLed
    ? `Following EMIS${emis?.asOf ? `, upload of ${uploadDay(emis.asOf)}` : ''}`
    : 'Beyond the EMIS upload, so using working days and TeamNet';
  const issueBox = { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 };

  // Per-day figures for the five day cards.
  const dayCards = DAYS.map((day) => {
    const dk = getDateKeyForDay(day);
    const st = getDayStatus ? getDayStatus(day) : null;
    const abs = ensureArray(st ? st.absent : getAbsentClinicians(day)).filter((id) => buddyIds.has(id)).length;
    const off = ensureArray(st ? st.dayOff : getDayOffClinicians(day)).filter((id) => buddyIds.has(id)).length;
    const isClosed = isClosedDay(dk);
    const ready = !!data?.allocationHistory?.[dk];
    const leave = (weekAbsences[day] || []).map((a) => `${a.clinician.name}: ${tidyReason(a.reason)}`);
    const tip = isClosed
      ? `Closed${getClosedReason(dk) ? `: ${getClosedReason(dk)}` : ''}`
      : [abs + off === 0 ? 'Everyone is in' : `${abs + off} not in: ${notInBreakdown(abs, off)}`, ready || isPastDate(dk) ? null : 'Cover not worked out yet', leave.length ? `Leave recorded (${leave.length}):\n${leave.join('\n')}` : null].filter(Boolean).join('\n');
    const inN = ensureArray(st ? st.present : getPresentClinicians(day)).filter((id) => buddyIds.has(id)).length;
    return { day, dk, date: new Date(dk + 'T12:00:00').getDate(), notIn: abs + off, inN, awayN: abs, offN: off, isClosed, ready: ready || isPastDate(dk), tip };
  });

  // The week board: for each day, who is in and covering, and whom.
  const weekBoard = dayCards.map((d) => {
    const e = data?.allocationHistory?.[d.dk];
    const g = e ? groupAllocationsByCovering(e.allocations || {}, e.dayOffAllocations || {}, e.presentIds || []) : {};
    const people = (ids) => ensureArray(ids).map((id) => getClinicianById(id)).filter(Boolean);
    const rows = e ? ensureArray(e.presentIds).map((bid) => {
      const b = getClinicianById(bid);
      const t = g[bid] || { absent: [], dayOff: [] };
      return b && (t.absent.length || t.dayOff.length) ? { b, absent: people(t.absent), dayOff: people(t.dayOff) } : null;
    }).filter(Boolean) : [];
    // Whoever files and actions comes first, so the red column gathers at
    // the top of every day and the eye does not hunt for it.
    rows.sort((x, y) => (y.absent.length > 0) - (x.absent.length > 0));
    return { ...d, has: !!e, rows, leave: weekAbsences[d.day] || [], dateLabel: new Date(d.dk + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) };
  });

  // The selected day by who is covering: one row for each person who is in,
  // with the people they file and action for (away) and only view (day off).
  // Which column someone sits in follows their LIVE status, as above.
  const covererRows = presentClinicians.map((b) => ({
    b,
    absent: awayRows.filter((r) => r.live === 'absent' && coverOf[r.c.id]?.covererId === b.id).map((r) => r.c),
    dayOff: awayRows.filter((r) => r.live === 'dayOff' && coverOf[r.c.id]?.covererId === b.id).map((r) => r.c),
  })).sort((x, y) => (y.absent.length + y.dayOff.length > 0) - (x.absent.length + x.dayOff.length > 0));
  const uncovered = awayRows.filter((r) => !coverOf[r.c.id] || !presentIds.includes(coverOf[r.c.id].covererId));

  const miniBase = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 26, height: 22, padding: '0 4px', borderRadius: 5, fontSize: 12, fontWeight: 700, lineHeight: 1, flex: 'none' };
  const miniChip = {
    absent: { ...miniBase, background: 'var(--sl-short)', color: 'var(--sl-tile-ink)' },
    dayOff: { ...miniBase, background: 'var(--sl-tight-soft)', color: 'var(--sl-tight-fg)', boxShadow: 'inset 0 0 0 1.5px var(--sl-tight)' },
  };
  // Attendance in four bands: in, day off, away, and last the people who
  // are leaving or long term absent, who are away every day and so only
  // crowd the list anywhere else.
  const attBands = (() => {
    const g = { in: [], off: [], away: [], long: [] };
    cliniciansList.forEach((c) => {
      const st = getClinicianStatus(c.id, selectedDay);
      if (st === 'present') g.in.push(c);
      else if (windDownFor(c, dateKey) || c.longTermAbsent) g.long.push(c);
      else if (st === 'absent') g.away.push(c);
      else g.off.push(c);
    });
    return [
      { key: 'in', label: 'In', colour: 'var(--sl-ok)', people: g.in },
      { key: 'off', label: 'Day off', colour: 'var(--g-text-mid)', people: g.off },
      { key: 'away', label: 'Away', colour: 'var(--sl-short)', people: g.away },
      { key: 'long', label: 'Leaving or long term absent', colour: 'var(--g-text-mid)', people: g.long },
    ];
  })();
  // One covered person in the table: their initials, the reason on hover,
  // and (for editors) a press to hand them to someone else.
  const coveredChip = (c, kind) => {
    const cov = coverOf[c.id];
    const ov = cov ? overrideFor(c.id) : null;
    const reason = chipFor(c, kind === 'absent' ? 'absent' : 'dayoff').label;
    const style = { ...(kind === 'absent' ? miniChip.absent : miniChip.dayOff), minWidth: 36, height: 30, fontSize: 14, borderRadius: 7, position: 'relative' };
    const mark = ov ? <span role="img" aria-label="Reassigned by hand" style={{ position: 'absolute', top: -3, right: -3, width: 9, height: 9, borderRadius: '50%', background: 'var(--accent-2)', boxShadow: '0 0 0 2px var(--g-panel)' }} /> : null;
    const title = `${c.name}: ${reason}${ov ? `. Reassigned by hand: ${ov.reason}` : ''}${cov && canReassign ? '. Select to reassign' : ''}`;
    return cov && canReassign ? (
      <button key={c.id} type="button" title={title} aria-label={title} {...hoverProps(c)} style={{ ...style, border: 0, cursor: 'pointer' }}
        onClick={() => setOverrideTarget({ absentId: c.id, coverType: cov.stored, currentCovererId: cov.covererId })}>{c.initials || '??'}{mark}</button>
    ) : <span key={c.id} tabIndex={0} title={title} {...hoverProps(c)} style={style}>{c.initials || '??'}{mark}</span>;
  };

  const [shareHost, setShareHost] = useState('www.gpdash.net');
  useEffect(() => { setShareHost(window.location.host.replace(/^app\./, '')); }, []);
  const isPublic = !!(data?._v4?.practiceBuddyCoverPublic && slug);

  const dot = (tone, ch, label) => (
    <span role="img" title={label} aria-label={label} className="sl-h" style={{ width: 16, height: 16, borderRadius: '50%', flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, lineHeight: 1, background: `var(--sl-${tone})`, color: 'var(--sl-tile-ink)' }}>{ch}</span>
  );

  // First visit: nobody is in the buddy pool yet, so the board would be an
  // empty week. Say so, and point straight at where people are switched on.
  if (cliniciansList.length === 0) {
    return (
      <div>
        <PageTop headline="Buddy cover. Nobody takes part yet." sub="Choose who shares cover and the board fills in" />
        <Panel pad tone="tight">
            <h2 className="sl-title" style={{ fontSize: 16 }}>Nobody is in the buddy cover pool yet</h2>
            <p style={{ margin: '6px 0 0', lineHeight: 1.5, color: 'var(--g-text-soft)', maxWidth: '70ch' }}>
              Buddy cover works out who looks after the results of colleagues who are not in. First choose who takes part: in Team, People, switch on &ldquo;in buddy system&rdquo; for the GPs and other clinicians who share cover. GP partners and salaried GPs are switched on by default.
            </p>
            {slug && canEdit && <a href={`/p/${slug}?section=team-people&grid=open`} className="sl-btn sl-btn-primary" style={{ marginTop: 12 }}>Choose who takes part</a>}
            {!canEdit && <p className="sl-d" style={{ margin: '8px 0 0', fontSize: 13 }}>Ask a practice manager or partner to set this up.</p>}
          </Panel>
      </div>
    );
  }

  return (
    <div>
      <PageTop
        headline={{ ...headline, title: `Buddy cover. ${headline.title}` }}
        sub={longDate(dateKey, true)}
        actions={<>
          <div className="sl-seg" role="group" aria-label="Week">
            <button type="button" aria-label="Previous week" title="Previous week ( [ )" onClick={() => setSelectedWeek(addWeeks(selectedWeek, -1))}>&#9664;</button>
            <span className="sl-r" style={{ justifyContent: 'center', minWidth: 132, padding: '0 6px', fontSize: 14, fontWeight: 500, color: 'var(--g-text-hi)', whiteSpace: 'nowrap' }}>{formatWeekRange(selectedWeek)}</span>
            <button type="button" aria-label="Next week" title="Next week ( ] )" onClick={() => setSelectedWeek(addWeeks(selectedWeek, 1))}>&#9654;</button>
          </div>
          {!onThisWeek && <button type="button" className="sl-btn" onClick={() => { setSelectedWeek(getActiveWeekStart()); setSelectedDay(getCurrentDay()); }}>This week</button>}
          <span className="sl-r" style={{ gap: 6, fontSize: 13 }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: !data.lastSyncTime ? 'var(--g-text-mid)' : syncStale ? 'var(--sl-tight)' : 'var(--sl-ok)' }} />
            <span title={syncStale ? 'Leave added to TeamNet since then is not on this board yet. Sync now to bring it in.' : undefined} style={{ color: syncStale ? 'var(--sl-tight-fg)' : 'var(--g-text-mid)' }}>{syncLabel}</span>
            {syncStatus && <span role="status" style={{ color: /error|fail|first/i.test(syncStatus) ? 'var(--sl-short-fg)' : 'var(--sl-ok-fg)' }}>{syncStatus}</span>}
          </span>
          {/* The sync endpoint refuses anyone outside the management roles. */}
          {canEdit && helpers?.syncTeamNet && <button type="button" className="sl-btn" onClick={() => helpers.syncTeamNet()}>Sync now</button>}
          {/* Absences are changed in one place; this board only reads them. */}
          {shell?.navigate && <button type="button" className="sl-btn" title="See and change every absence, on Staff changes"
            onClick={() => { try { sessionStorage.setItem('gpdash-goto-absences', '1'); } catch { /* private mode */ } shell.navigate('staff-changes'); }}>Absences</button>}
        </>}
      />

      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 1fr)', alignItems: 'start' }}>
        <div className="flex flex-col min-w-0" style={{ gap: 14 }}>
          {/* Phone: the five-column board does not fit, so the week is a
              row of day buttons and the day below carries the detail. */}
          <div className="md:hidden">
        <div className="flex" style={{ gap: 8 }} role="group" aria-label="Day">
          {dayCards.map((d) => {
            const sel = selectedDay === d.day;
            return (
              <button key={d.day} type="button" onClick={() => setSelectedDay(d.day)} aria-pressed={sel} aria-current={isToday(d.dk) ? 'date' : undefined} title={d.tip}
                className="text-left"
                style={{
                  position: 'relative', flex: '1 1 0', minWidth: 0, minHeight: 58, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '6px clamp(7px, 1.2vw, 14px)', borderRadius: 12, cursor: 'pointer',
                  background: sel ? 'var(--sl-mute-soft)' : 'var(--g-tile)',
                  border: '1px solid var(--sl-line)',
                  boxShadow: sel ? 'inset 0 0 0 1.5px var(--accent-2)' : 'none',
                  color: sel ? 'var(--g-text-max)' : 'var(--g-text-hi)',
                  opacity: d.isClosed && !sel ? 0.6 : 1,
                }}>
                <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{d.day.slice(0, 3)} {d.date}</span>
                {isToday(d.dk) && <span role="img" aria-label="Today" title="Today" style={{ position: 'absolute', top: 5, right: 5, width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-2)' }} />}
                <span className="sl-r" style={{ gap: 6, fontSize: 13, color: 'var(--g-text-mid)', whiteSpace: 'nowrap' }}>
                  {d.isClosed ? 'Closed' : d.notIn === 0 ? 'All in' : `${d.notIn} not in`}
                  {!d.isClosed && !d.ready && <span role="img" aria-label="Cover not worked out yet" style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--sl-tight)', flex: 'none' }} />}
                </span>
              </button>
            );
          })}
        </div>

          </div>

          {/* The week board: one column a day. Every column is the same
              header, the same count of who is in, and the same small table
              (buddy, files, views), so the days line up and each one reads
              top to bottom. */}
          <section className="sl-panel hidden md:block" style={{ overflow: 'hidden' }} aria-label="The week">
            <div className="flex" role="group" aria-label="Day">
              {weekBoard.map((d, i) => {
                const sel = selectedDay === d.day;
                const today = isToday(d.dk);
                const cols = { display: 'grid', gridTemplateColumns: '40px minmax(0, 1fr) minmax(0, 1fr)', columnGap: 6 };
                const head = { fontSize: 11, letterSpacing: '0.03em' };
                const reasonOf = (x) => { const a = d.leave.find((l) => l.clinician.id === x.id); return a ? tidyReason(a.reason) : null; };
                const empty = d.isClosed ? (getClosedReason(d.dk) || 'Practice closed')
                  : !d.ready ? 'Cover not worked out yet'
                  : d.rows.length === 0 ? (d.has ? (d.awayN + d.offN === 0 ? 'Everyone is in' : 'Nobody needs cover') : 'No cover recorded')
                  : null;
                const counts = [
                  { n: d.inN, word: 'in', bar: 'var(--sl-ok)', fg: 'var(--sl-ok-fg)' },
                  { n: d.awayN, word: 'away', bar: 'var(--sl-short)', fg: 'var(--sl-short-fg)' },
                  { n: d.offN, word: 'day off', bar: 'var(--sl-tight)', fg: 'var(--sl-tight-fg)' },
                ];
                return (
                  <button key={d.day} type="button" onClick={() => setSelectedDay(d.day)} aria-pressed={sel} aria-current={today ? 'date' : undefined}
                    className="text-left flex flex-col"
                    style={{
                      flex: '1 1 0', minWidth: 0, padding: '14px clamp(8px, 0.85vw, 12px) 14px', gap: 12, cursor: 'pointer', color: 'inherit',
                      background: sel ? 'color-mix(in srgb, var(--accent-2) 12%, transparent)' : 'transparent',
                      border: 0, borderLeft: i ? '1px solid var(--sl-line)' : 0,
                      boxShadow: sel ? 'inset 0 3px 0 var(--accent-2)' : 'none',
                      opacity: d.isClosed && !sel ? 0.6 : 1,
                    }}>
                    <span className="sl-sb" title={d.tip} style={{ alignItems: 'flex-start', gap: 6, width: '100%' }}>
                      <span style={{ lineHeight: 1.2 }}>
                        <span className="sl-h" style={{ display: 'block', fontSize: 20, fontWeight: 600, color: sel ? 'var(--g-text-max)' : 'var(--g-text-hi)' }}>{d.day.slice(0, 3)}</span>
                        <span className="sl-d" style={{ fontSize: 13 }}>{d.dateLabel}</span>
                      </span>
                      <span className="flex flex-col items-end" style={{ gap: 4 }}>
                        {today && <span style={{ fontSize: 11, fontWeight: 600, lineHeight: 1.5, padding: '1px 7px', borderRadius: 5, background: 'var(--accent-2)', color: 'var(--g-panel)' }}>Today</span>}
                        {d.isClosed ? <Chip tone="mute">Closed</Chip> : !d.ready ? <Chip tone="tight" title="Cover has not been worked out for this day yet">Pending</Chip> : null}
                      </span>
                    </span>

                    {!d.isClosed && (
                      <span className="flex flex-col" style={{ gap: 6, width: '100%' }}>
                        <span aria-hidden="true" className="flex" style={{ gap: 2, height: 6 }}>
                          {counts.filter((c) => c.n > 0).map((c) => <span key={c.word} style={{ flex: `${c.n} 1 0`, minWidth: 4, borderRadius: 3, background: c.bar }} />)}
                        </span>
                        <span className="flex flex-wrap" style={{ columnGap: 10, rowGap: 0, fontSize: 12, lineHeight: 1.4 }}>
                          {counts.map((c) => <span key={c.word} style={{ whiteSpace: 'nowrap', color: c.n > 0 ? c.fg : 'var(--g-text-mid)' }}><b style={{ fontWeight: 700 }}>{c.n}</b> {c.word}</span>)}
                        </span>
                      </span>
                    )}

                    {empty ? (
                      <span className="sl-d" style={{ display: 'block', flex: 1, minHeight: 40, fontSize: 13, lineHeight: 1.4, paddingTop: 10, borderTop: '1px solid var(--sl-line)', width: '100%' }}>{empty}</span>
                    ) : (
                      <span className="flex flex-col" style={{ width: '100%' }}>
                        <span style={{ ...cols, paddingBottom: 6, borderBottom: '1px solid var(--sl-line)' }}>
                          <span className="sl-k" style={head}>Buddy</span>
                          <span className="sl-k" style={{ ...head, color: 'var(--sl-short-fg)' }}>Files</span>
                          <span className="sl-k" style={{ ...head, color: 'var(--sl-tight-fg)' }}>Views</span>
                        </span>
                        {d.rows.slice(0, 8).map((r, k, shown) => (
                          <span key={r.b.id} style={{ ...cols, alignItems: 'center', minHeight: 34, padding: '5px 0', borderBottom: k < shown.length - 1 ? '1px solid var(--sl-line)' : 0 }}>
                            <span className="sl-h" title={r.b.name} style={{ fontSize: 14, fontWeight: 700, color: 'var(--g-text-max)' }}>{r.b.initials || '??'}</span>
                            <span className="flex flex-wrap" style={{ gap: 4 }}>
                              {r.absent.map((x) => <span key={x.id} title={`${x.name}: ${reasonOf(x) || 'away'}. ${r.b.name} files and actions`} style={miniChip.absent}>{x.initials || '??'}</span>)}
                            </span>
                            <span className="flex flex-wrap" style={{ gap: 4 }}>
                              {r.dayOff.map((x) => <span key={x.id} title={`${x.name}: ${isCpdOn(data, x.id, d.dk) ? 'CPD' : reasonOf(x) ? `${reasonOf(x)}, day off` : 'day off'}. ${r.b.name} only views`} style={miniChip.dayOff}>{x.initials || '??'}</span>)}
                            </span>
                          </span>
                        ))}
                        {d.rows.length > 8 && <span className="sl-d" style={{ fontSize: 12, paddingTop: 6 }}>and {d.rows.length - 8} more</span>}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="sl-r sl-d" style={{ gap: 18, flexWrap: 'wrap', fontSize: 12, padding: '10px 14px', borderTop: '1px solid var(--sl-line)' }}>
              <span className="sl-r" style={{ gap: 6 }}><b className="sl-h" style={{ color: 'var(--g-text-max)', fontSize: 13 }}>AB</b> Buddy: in, and covering</span>
              <span className="sl-r" style={{ gap: 6 }}><span style={miniChip.absent}>AB</span> Away: buddy files and actions</span>
              <span className="sl-r" style={{ gap: 6 }}><span style={miniChip.dayOff}>AB</span> Day off: buddy only views</span>
              <span style={{ marginLeft: 'auto' }}>Hover a name for the reason</span>
            </div>
          </section>

          {closed ? (
              <Panel pad="32px 20px">
                <div className="flex flex-col items-center text-center" style={{ gap: 4 }}>
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="var(--g-text-mid)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginBottom: 8 }}>
                    <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><path d="M9 22V12h6v10" />
                  </svg>
                  <h2 className="sl-title">Practice closed</h2>
                  <div className="sl-d">{getClosedReason(dateKey)}</div>
                  {canEdit && !past && <button type="button" className="sl-btn" style={{ marginTop: 12 }} onClick={() => toggleClosedDay(dateKey)}>Mark as open</button>}
                </div>
              </Panel>
          ) : (
            <>
              <Panel
                title={`${selectedDay}: attendance`}
                sub={past ? 'Past days cannot be changed' : canEdit ? 'Select a person to change them: in, day off, away' : 'Only practice managers and partners can change who is in'}
                right={<span>{[`${presentClinicians.length} in`, notInBreakdown(absentClinicians.length, dayOffClinicians.length)].filter(Boolean).join(' \u00b7 ')}</span>}
              >
                <div style={{ padding: '12px 16px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {attBands.map((band) => band.people.length > 0 && (
                    <div key={band.key} className="flex flex-col" style={{ gap: 8 }}>
                      <h3 className="sl-r" style={{ gap: 8, margin: 0, paddingTop: 4, fontWeight: 'inherit' }}>
                        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: band.colour }} />
                        <span className="sl-k">{band.label}</span>
                        <span className="sl-d" style={{ fontSize: 12 }}>{band.people.length}</span>
                        <span aria-hidden="true" style={{ flex: 1, height: 1, background: 'var(--sl-line)' }} />
                      </h3>
                      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${band.key === 'long' ? 300 : 240}px, 1fr))`, gap: 8 }}>
                        {band.people.map((c) => {
                          const slim = band.key === 'long';
                          const status = getClinicianStatus(c.id, selectedDay);
                          const chip = chipFor(c, status);
                          const isOverridden = overriddenIds.has(c.id);
                          const hasCsvFlag = csvMismatches.presentNoCSV.has(c.id) || csvMismatches.absentHasCSV.has(c.id);
                          const wd = windDownFor(c, dateKey);
                          const cov = findCoveringAbsence(data, c.id, dateKey);
                          const halfDay = (cov?.session === 'am' || cov?.session === 'pm') ? cov.session : null;
                          const pattern = dayPatternLabels[c.id] && dayPatternLabels[c.id] !== 'Not in' ? dayPatternLabels[c.id] : null;
                          const until = cov?.endDate && cov.endDate !== dateKey && !wd ? `to ${shortDate(cov.endDate)}` : null;
                          // One line under the name. In: role and sessions. Not in:
                          // the reason, so the chip can stay one short word and
                          // every card is the same height.
                          const reason = chip.label !== chip.state ? chip.label : null;
                          const notes = (status === 'present'
                            ? [c.role || null, pattern, halfDay ? (halfDay === 'pm' ? 'PM off, in AM' : 'AM off, in PM') : null, halfDay && cov?.reason ? tidyReason(cov.reason) : null]
                            : [reason ? [reason, until].filter(Boolean).join(' ') : (c.role || null)]
                          ).filter(Boolean);
                          const editable = canEdit && !past;
                          const stateLine = `${c.name}: ${chip.state}${reason ? `, ${reason}` : ''}`;
                          const one = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
                          const wdControl = wd && (canEdit ? (
                            <span className="relative" style={{ flex: 'none' }} onKeyDown={(e) => { if (e.key === 'Escape' && wdMenuOpen === c.id) { e.stopPropagation(); setWdMenuOpen(null); } }}>
                              <button type="button" className="sl-link" style={{ fontSize: 12, whiteSpace: 'nowrap' }} aria-haspopup="menu" aria-expanded={wdMenuOpen === c.id}
                                title="Change the end date or undo this status"
                                onClick={(e) => { e.stopPropagation(); setHovered(null); setWdMenuOpen((m) => (m === c.id ? null : c.id)); }}>{windDownLabel(wd)}</button>
                              {wdMenuOpen === c.id && (
                                <span role="menu" className="absolute right-0 top-full z-20 flex flex-col sl-in" style={{ marginTop: 4, minWidth: 180, overflow: 'hidden', background: 'var(--g-panel)', boxShadow: 'var(--sl-shadow)' }} onClick={(e) => e.stopPropagation()}>
                                  <button type="button" role="menuitem" onClick={() => adjustWindDown(c.id)} className="text-left" style={{ minHeight: 40, padding: '0 12px', fontSize: 14, background: 'none', border: 0, borderBottom: '1px solid var(--sl-line)', color: 'var(--g-text-hi)', cursor: 'pointer' }}>Change end date</button>
                                  <button type="button" role="menuitem" onClick={() => undoWindDown(c.id)} className="text-left" style={{ minHeight: 40, padding: '0 12px', fontSize: 14, background: 'none', border: 0, color: 'var(--sl-short-fg)', cursor: 'pointer' }}>Undo status</button>
                                </span>
                              )}
                            </span>
                          ) : <span className="sl-d" style={{ fontSize: 12, flex: 'none' }}>{windDownLabel(wd)}</span>);
                          return (
                            <div key={c.id} className="sl-in sl-r" onMouseEnter={showWhy(c)} onMouseLeave={hideWhy(c)}
                              onClick={editable ? (e) => changeStatus(e, c, status) : undefined}
                              style={{ height: slim ? 46 : 56, padding: '0 12px', gap: 10, cursor: editable ? 'pointer' : 'help', overflow: wdMenuOpen === c.id || askFor === c.id ? 'visible' : undefined }}>
                              <span style={{ flex: 'none', display: 'inline-flex', opacity: slim ? 0.6 : 1 }}><Sq size={slim ? 26 : 32} colour={colourOf(c)}>{c.initials || '??'}</Sq></span>
                              <span style={slim ? { flex: '0 1 auto', minWidth: 96, lineHeight: 1.3 } : { flex: 1, minWidth: 0, lineHeight: 1.3 }}>
                                <span className="sl-r" style={{ gap: 6 }}>
                                  <span title={c.name} style={{ ...one, color: slim ? 'var(--g-text-mid)' : 'var(--g-text-hi)' }}>{c.name}</span>
                                  {isOverridden && dot('tight', '!', 'Changed by hand')}
                                  {hasCsvFlag && dot('over', '?', 'Does not match EMIS')}
                                </span>
                                {!slim && notes.length > 0 && <span className="sl-d" style={{ display: 'block', fontSize: 12, ...one }} title={notes.join(' \u00b7 ')}>{notes.join(' \u00b7 ')}</span>}
                              </span>
                              {slim && <span className="sl-d" title={reason || chip.state} style={{ fontSize: 12, ...one, flex: '1 1 0', minWidth: 0, textAlign: 'right' }}>{reason || chip.state}</span>}
                              {slim && wdControl}
                              {editable ? (
                                <span className="relative" style={{ flex: 'none' }}>
                                  <button type="button" title={status === 'present' ? 'Set as a day off or away' : 'Set as in'} aria-label={`${stateLine}. ${status === 'present' ? 'Set as a day off or away' : 'Set as in'}`}
                                    aria-haspopup={status === 'present' ? 'menu' : undefined} aria-expanded={status === 'present' ? askFor === c.id : undefined}
                                    onFocus={showWhy(c)} onBlur={hideWhy(c)} onClick={(e) => changeStatus(e, c, status)}
                                    className={`sl-chip sl-chip-${chip.tone}`} style={{ border: 0, cursor: 'pointer', fontSize: 12, fontWeight: 600, minHeight: 28, opacity: slim ? 0.75 : 1 }}>{chip.state}</button>
                                  {askFor === c.id && status === 'present' && (
                                    <span role="menu" aria-label={`${c.name} is not in`} className="absolute right-0 top-full z-20 flex flex-col sl-in" style={{ marginTop: 4, minWidth: 210, overflow: 'hidden', background: 'var(--g-panel)', boxShadow: 'var(--sl-shadow)' }} onClick={(e) => e.stopPropagation()}>
                                      {[['dayoff', 'Day off', 'Not a working day. Cover only views.', 'var(--g-text-hi)'], ['absent', 'Away', 'Leave or sickness. Cover files and actions.', 'var(--sl-short-fg)']].map(([to, label, sub, colour], i) => (
                                        <button key={to} type="button" role="menuitem" autoFocus={i === 0} onClick={() => { setAskFor(null); togglePresence(c.id, selectedDay, to); }} className="text-left"
                                          style={{ padding: '8px 12px', minHeight: 44, background: 'none', border: 0, borderBottom: i === 0 ? '1px solid var(--sl-line)' : 0, cursor: 'pointer', lineHeight: 1.3 }}>
                                          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: colour }}>{label}</span>
                                          <span className="sl-d" style={{ display: 'block', fontSize: 12 }}>{sub}</span>
                                        </button>
                                      ))}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span tabIndex={0} aria-label={stateLine} onFocus={showWhy(c)} onBlur={hideWhy(c)} className={`sl-chip sl-chip-${chip.tone}`} style={{ fontSize: 12, fontWeight: 600, flex: 'none', opacity: slim ? 0.75 : 1 }}>{chip.state}</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                {(overriddenIds.size > 0 || hasCsvMismatches) && (
                  <span className="sl-r sl-d" style={{ gap: 14, fontSize: 12, flexWrap: 'wrap', paddingTop: 6 }}>
                    {overriddenIds.size > 0 && <span className="sl-r" style={{ gap: 6 }}>{dot('tight', '!', 'Changed by hand')}Changed by hand</span>}
                    {hasCsvMismatches && <span className="sl-r" style={{ gap: 6 }}>{dot('over', '?', 'Does not match EMIS')}Does not match EMIS</span>}
                  </span>
                )}

                {canEdit && <span className="sl-r" style={{ gap: 14, flexWrap: 'wrap', paddingTop: 8, marginTop: 4, borderTop: '1px solid var(--sl-line)' }}>
                  {canEdit && slug && <a href={`/p/${slug}?section=team-people&grid=open`} className="sl-link" title="Each person's usual working days, in Team, People">Working days grid</a>}
                  {canEdit && slug && <a href={`/v4/practice/${slug}?tab=buddy-cover`} className="sl-link" title="How cover is shared out: open Buddy rules in Settings">Buddy rules</a>}
                  {canEdit && !past && <button type="button" className="sl-link" onClick={() => toggleClosedDay(dateKey, 'Bank Holiday')}>Mark closed</button>}
                </span>}
                </div>
              </Panel>

              <Panel
                title="Buddy allocations"
                sub={`${selectedDay}. Workload balanced across the people who are in`}
                right={<>
                  {/* Cover works itself out whenever attendance moves, so this
                      is only the way out for a day that somehow has nothing. */}
                  {canEdit && !worked && !past && presentClinicians.length > 0 && (
                    <button type="button" className="sl-btn sl-btn-primary" onClick={handleGenerate}>Generate</button>
                  )}
                  {canReassign && reassignTargets.length > 0 && (
                    <button type="button" className="sl-btn" title="Give someone's results to a different colleague, with a reason" onClick={() => setOverrideTarget({ pick: true })}>Reassign</button>
                  )}
                  <button type="button" className="sl-btn" title="Who changed what, and when, with revert" onClick={() => setHistoryOpen(true)}>History</button>
                  {helpers?.reloadData && (
                    <button type="button" className="sl-btn" disabled={refreshing}
                      title="Load the latest saved staff, absences and cover, and rebuild the next 4 weeks if anything changed"
                      onClick={async () => { setRefreshing(true); try { await helpers.reloadData(); } finally { setRefreshing(false); } }}>
                      {refreshing ? 'Refreshing...' : 'Refresh'}
                    </button>
                  )}
                </>}
              >
                {!worked ? (
                  <div style={{ padding: '16px 20px 18px' }}>
                    <div className="sl-in" style={{ padding: '14px 16px', borderStyle: 'dashed' }}>
                      <div style={{ fontWeight: 500, color: 'var(--g-text-hi)' }}>{past ? `No cover recorded for ${selectedDay}.` : `No cover worked out for ${selectedDay} yet.`}</div>
                      <div className="sl-d" style={{ fontSize: 13, marginTop: 4 }}>
                        {past
                          ? 'No cover was recorded for this day, and past days cannot be changed.'
                          : !canEdit
                            ? 'Cover appears here once a practice manager or partner has set who is in.'
                            : presentClinicians.length > 0
                              ? 'Cover fills in on its own once attendance is set. Generate works it out now.'
                              : 'Nobody is set as in. Set who is in under attendance and cover is worked out.'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="px-3 md:px-5" style={{ paddingTop: 4, paddingBottom: 10, overflowX: 'auto' }}>
                    <table className="sl-table" style={{ minWidth: 300 }}>
                      <thead><tr>
                        <th scope="col" style={{ width: '40%' }}>Covering</th>
                        <th scope="col" style={{ width: '30%' }}><span style={{ color: 'var(--sl-short-fg)' }}>File and action</span><span className="hidden md:inline"> (away)</span></th>
                        <th scope="col" style={{ width: '30%' }}><span style={{ color: 'var(--sl-tight-fg)' }}>View only</span><span className="hidden md:inline"> (day off)</span></th>
                      </tr></thead>
                      <tbody>
                        {covererRows.map((r) => (
                          <tr key={r.b.id} style={r.absent.length + r.dayOff.length === 0 ? { opacity: 0.55 } : undefined}>
                            <th scope="row">
                              <span className="sl-r" style={{ gap: 10 }}>
                                <Sq size={32} colour={colourOf(r.b)}>{r.b.initials || '??'}</Sq>
                                <span style={{ lineHeight: 1.3 }}>
                                  <b style={{ display: 'block', fontWeight: 600, color: 'var(--g-text-max)' }}>{r.b.name}</b>
                                  {r.b.role && <span className="sl-d hidden md:block" style={{ fontSize: 13, fontWeight: 400 }}>{r.b.role}</span>}
                                </span>
                              </span>
                            </th>
                            <td>{r.absent.length ? <span className="flex flex-wrap" style={{ gap: 6 }}>{r.absent.map((x) => coveredChip(x, 'absent'))}</span> : <span className="sl-d" aria-label="Nobody">&ndash;</span>}</td>
                            <td>{r.dayOff.length ? <span className="flex flex-wrap" style={{ gap: 6 }}>{r.dayOff.map((x) => coveredChip(x, 'dayOff'))}</span> : <span className="sl-d" aria-label="Nobody">&ndash;</span>}</td>
                          </tr>
                        ))}
                        {uncovered.length > 0 && (
                          <tr>
                            <th scope="row"><Chip tone="short" title="Nobody who is in has been given these people. Cover is worked out again whenever attendance changes.">No cover</Chip></th>
                            <td><span className="flex flex-wrap" style={{ gap: 6 }}>{uncovered.filter((r) => r.live === 'absent').map((r) => coveredChip(r.c, 'absent'))}</span></td>
                            <td><span className="flex flex-wrap" style={{ gap: 6 }}>{uncovered.filter((r) => r.live === 'dayOff').map((r) => coveredChip(r.c, 'dayOff'))}</span></td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    {awayRows.length === 0 && <div className="sl-d" style={{ padding: '10px 0 4px' }}>Everyone is in, so nobody needs their results covered.</div>}
                  </div>
                )}
              </Panel>
            </>
          )}
        </div>

        <div className="flex flex-col min-w-0" style={{ gap: 14 }}>
              {/* Check against EMIS: where the board and the upload disagree. */}
              <section className="sl-panel" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8, ...(issueCount > 0 ? { borderColor: 'color-mix(in srgb, var(--sl-tight) 45%, transparent)' } : {}) }}>
                <span className="sl-r">
                  {issueCount > 0
                    ? <span className="sl-tile sl-tight" style={{ minWidth: 22, height: 22, padding: '0 5px', fontSize: 12 }} aria-label={`${issueCount} to check`}>{issueCount}</span>
                    : huddleData && canEdit ? <span className="sl-tile sl-ok" style={{ width: 22, height: 22, fontSize: 12 }} aria-hidden="true">&#10003;</span> : null}
                  <h2 className="sl-title" style={{ fontSize: 16 }}>Check against EMIS</h2>
                </span>
                {!huddleData ? (
                  <p style={{ margin: 0, lineHeight: 1.45 }}>No EMIS appointment report has been uploaded, so there is nothing to check against. Until one is, who is in comes from working days and TeamNet. Upload the report on Today.</p>
                ) : (
                  <>
                    <p className="sl-d" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>{emisLine}.</p>
                    {canEdit && issueCount === 0 && <p style={{ margin: 0, lineHeight: 1.45 }}>Nothing to check. Attendance matches EMIS for the days of this week that can still be changed.</p>}
                  </>
                )}

                {issueCount > 0 && (
                  <div className="flex flex-col" style={{ gap: 6 }}>
                    {windDownAlerts.map((a) => (
                      <div key={`wd-${a.clinicianId}`} className="sl-in" style={{ ...issueBox, borderColor: 'color-mix(in srgb, var(--sl-short) 50%, transparent)' }}>
                        <b style={{ fontWeight: 600, color: 'var(--sl-short-fg)' }}>{a.name}: set as left, but EMIS still shows sessions</b>
                        <span className="sl-d" style={{ fontSize: 13, lineHeight: 1.45 }}>Someone who has left should not appear in EMIS at all, yet they have booked sessions on {a.days.join(', ')}. Either their EMIS rota was not removed, or the status was set in error.</span>
                        <span><button type="button" className="sl-btn sl-btn-sm" onClick={() => undoWindDown(a.clinicianId)}>Undo has left</button></span>
                      </div>
                    ))}
                    {rotaSuggestions.map((sug) => (
                      <div key={`rs-${sug.clinicianId}-${sug.dayName}`} className="sl-in" style={issueBox}>
                        <b style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{sug.name}: {sug.dayName} looks like a working day</b>
                        <span className="sl-d" style={{ fontSize: 13, lineHeight: 1.45 }}>EMIS shows booked sessions on {sug.hits} of the last {sug.weeks} {sug.dayName}s, but {sug.dayName} is not one of their working days.</span>
                        <span className="sl-r" style={{ gap: 6 }}>
                          <button type="button" className="sl-btn sl-btn-sm" onClick={() => applyRotaSuggestion(sug)}>Add {sug.dayName}</button>
                          <button type="button" className="sl-btn sl-btn-sm" onClick={() => ignoreRotaSuggestion(sug)}>Ignore</button>
                        </span>
                      </div>
                    ))}
                    {suggestions.map((g) => (
                      <div key={`sg-${g.id}`} className="sl-in" style={issueBox}>
                        <b style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{g.name}</b>
                        <span style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--sl-tight-fg)' }}>No booked EMIS sessions on any of their days this week ({g.days.join(', ')}).</span>
                        <span className="sl-d" style={{ fontSize: 13, lineHeight: 1.45 }}>If they have left or are off long term, set a status so their work keeps getting covered.</span>
                        {transitionOpen?.id !== g.id && (
                          <div>
                            <button type="button" className="sl-btn sl-btn-sm" aria-haspopup="menu" aria-expanded={suggestMenuOpen === g.id} onClick={() => setSuggestMenuOpen(suggestMenuOpen === g.id ? null : g.id)}>Set status <span aria-hidden="true" style={{ fontSize: 11 }}>&#9662;</span></button>
                            {suggestMenuOpen === g.id && (
                              <div className="sl-in" style={{ marginTop: 6, overflow: 'hidden', background: 'var(--g-panel)' }}>
                                {Object.values(STATUS_TRANSITIONS).map((t) => (
                                  <button key={t.key} type="button"
                                    onClick={() => { setSuggestMenuOpen(null); setTransitionOpen({ id: g.id, key: t.key }); setTransitionUntil(''); }}
                                    className="block w-full text-left"
                                    style={{ padding: '8px 12px', fontSize: 13, color: 'var(--g-text-hi)', background: 'transparent', border: 0, borderBottom: '1px solid var(--sl-line)', cursor: 'pointer' }}>
                                    <span className="block" style={{ fontWeight: 600 }}>{t.label}</span>
                                    <span className="block sl-d" style={{ marginTop: 2 }}>{t.key === 'left_winddown' ? 'Covered while their work winds down, then removed' : 'Away for an estimated period, and back automatically when EMIS shows them'}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        {transitionOpen?.id === g.id && STATUS_TRANSITIONS[transitionOpen.key] && (() => {
                          const t = STATUS_TRANSITIONS[transitionOpen.key];
                          const defIso = new Date(Date.now() + t.defaultWeeks * 7 * 86400000).toISOString().slice(0, 10);
                          const until = transitionUntil || defIso;
                          const untilPretty = new Date(until + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                          const weeksApprox = Math.max(1, Math.round((new Date(until + 'T12:00:00') - Date.now()) / (7 * 86400000)));
                          return (
                            <div className="sl-in" style={{ padding: '10px 12px', background: 'var(--g-panel)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                              <b style={{ fontWeight: 600, fontSize: 13, color: 'var(--g-text-hi)' }}>{t.label}: {g.name}</b>
                              <label className="sl-r sl-d" style={{ gap: 8, fontSize: 13, flexWrap: 'wrap' }}>
                                Until
                                <input type="date" value={until} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setTransitionUntil(e.target.value)}
                                  style={{ minHeight: 36, padding: '0 8px', borderRadius: 8, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }} />
                                <span>(about {weeksApprox} week{weeksApprox === 1 ? '' : 's'})</span>
                              </label>
                              <span className="sl-d" style={{ fontSize: 13, lineHeight: 1.45 }}>{t.describe(weeksApprox, untilPretty)}</span>
                              <span className="sl-r" style={{ gap: 6 }}>
                                <button type="button" className="sl-btn sl-btn-sm sl-btn-primary" onClick={() => confirmTransition(g.id)}>Confirm</button>
                                <button type="button" className="sl-btn sl-btn-sm" onClick={() => setTransitionOpen(null)}>Cancel</button>
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    ))}
                    {singleMismatches.map((m) => (
                      <div key={`mm-${m.id}-${m.day}`} className="sl-in" style={issueBox}
                        onMouseEnter={(ev) => (m.type === 'absentHasCSV' || m.type === 'leaveClash') && showSlotTip(ev, m)} onMouseLeave={() => setSlotTip(null)}>
                        <span style={{ lineHeight: 1.45 }}>
                          <b style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{m.name}</b> <span className="sl-d">{m.day}</span><br />
                          <span style={{ fontSize: 13, color: 'var(--sl-tight-fg)' }}>
                            {m.type === 'presentNoCSV' ? 'Shown as in, but EMIS has no sessions' : m.type === 'leaveClash' ? 'Shown as in: EMIS has sessions, but TeamNet has leave' : 'Shown as away, but EMIS has sessions'}
                          </span>
                        </span>
                        <span className="sl-r" style={{ gap: 6 }}>
                          <button type="button" className="sl-btn sl-btn-sm" aria-label={`${m.name}, ${m.day}: set as in`} onClick={() => togglePresence(m.id, m.day, 'present', { confirm: true })}>In</button>
                          <button type="button" className="sl-btn sl-btn-sm" aria-label={`${m.name}, ${m.day}: set as away`} onClick={() => togglePresence(m.id, m.day, 'absent', { confirm: true })}>Away</button>
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {canEdit && cliniciansListWithWindDown.length > 0 && (
                  <div className="sl-d" style={{ fontSize: 13, lineHeight: 1.5 }}>
                    <span className="sl-k" style={{ display: 'block', marginBottom: 2 }}>Leaving or long term absent</span>
                    {cliniciansListWithWindDown.map((c) => (
                      <div key={c.id}>{c.name}: {c.windDown.type === 'sick' ? 'long term absence' : 'leaving'}, covered until {shortDate(c.windDown.endDate)}</div>
                    ))}
                  </div>
                )}

                {canEdit && decidedThisWeek.length > 0 && (
                  <details>
                    <summary className="sl-link" style={{ display: 'inline-block' }}>Decided this week ({decidedThisWeek.length})</summary>
                    <div className="flex flex-col" style={{ gap: 6, marginTop: 8, maxHeight: 220, overflowY: 'auto' }}>
                      {decidedThisWeek.map((d, i) => (
                        <div key={`${d.id}-${d.day}-${i}`} style={{ fontSize: 13, lineHeight: 1.45 }}>
                          <b style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>{d.name}</b> <span className="sl-d">{d.day}</span>{' '}
                          <span style={{ fontWeight: 600, color: d.to === 'present' ? 'var(--sl-ok-fg)' : d.to === 'absent' ? 'var(--sl-short-fg)' : 'var(--g-text-mid)' }}>{d.to === 'present' ? 'In' : d.to === 'absent' ? 'Away' : 'Day off'}</span>
                          <div className="sl-d">{d.by || 'A colleague'}{d.at ? `, ${stamp(d.at)}` : ''}</div>
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {canEdit && slug && (
                  <a href={`/p/${slug}?section=team-people&grid=open`} className="sl-link" style={{ alignSelf: 'flex-start' }}
                    title="Each person's usual working days, which attendance falls back on when EMIS has nothing">Working days grid</a>
                )}
              </section>

              {/* Share with the team: the public page and the EMIS copies. */}
              <section className="sl-panel" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h2 className="sl-title" style={{ fontSize: 16 }}>Share with the team</h2>
                {isPublic ? (
                  <>
                    <a href={`/buddy/${slug}`} target="_blank" rel="noreferrer" className="sl-m" style={{ fontSize: 14, color: 'var(--sl-over-fg)', textDecoration: 'none', overflowWrap: 'anywhere' }}>{shareHost}/buddy/{slug}</a>
                    <span className="sl-d" style={{ fontSize: 13, lineHeight: 1.45 }}>The team&apos;s page: no sign-in, refreshes every 2 minutes. It shows who covers whom, never why someone is not in.</span>
                  </>
                ) : (
                  <span className="sl-d" style={{ fontSize: 13, lineHeight: 1.45 }}>The team&apos;s public page is switched off for this practice{canEdit ? ', so the copies below carry no link. Switch it on in Practice settings, Buddy cover' : ''}.</span>
                )}
                {canEdit ? (
                  <span className="sl-r" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="sl-btn" disabled={!worked || closed} title={closed ? 'The practice is closed on this day' : worked ? `Copy ${selectedDay} in the layout EMIS takes` : 'No cover worked out for this day yet'} onClick={handleCopyDay}>Copy day for EMIS</button>
                    <button type="button" className="sl-btn" title="Copy Monday to Friday in the layout EMIS takes" onClick={handleCopyWeek}>Copy week</button>
                  </span>
                ) : null}
              </section>
        </div>
      </div>

      <ChangeHistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} changeLog={data.changeLog} canEdit={canEdit} onRevert={onRevertChange} />

      {overrideTarget && currentAlloc && (
        <BuddyOverrideModal
          open={true}
          onClose={() => setOverrideTarget(null)}
          dateKey={dateKey}
          allocationEntry={currentAlloc}
          targets={overrideTarget.pick ? reassignTargets : null}
          absentClinicianId={overrideTarget.absentId}
          coverType={overrideTarget.coverType}
          currentCovererId={overrideTarget.currentCovererId}
          cliniciansList={ensureArray(data.clinicians)}
          onSave={async (newEntry, override) => {
            try {
              // The new entry goes through the bulk save path, which upserts
              // buddy_allocations for the changed date.
              const newHistory = { ...(data.allocationHistory || {}), [dateKey]: newEntry };
              saveData({ ...data, allocationHistory: newHistory });

              // Audit trail: a separate insert into audit_events (the bulk
              // endpoint does not reach that table). Best effort: if it
              // fails the reassignment still stands, and the console says so.
              const sb = supabaseRef.current;
              if (sb) {
                const practiceId = data?._v4?.practiceId;
                if (practiceId) {
                  // Through the database function: the table refuses a
                  // direct insert, so the old one here never landed.
                  const { error: aErr } = await sb.rpc('log_audit_event', {
                    target_practice_id: practiceId,
                    event_type: 'buddy_allocations_edited',
                    description: `Manually reassigned ${override.type === 'dayOff' ? 'day-off' : 'absent'} cover`,
                    details: { kind: 'allocation', by: me || null, date: dateKey, override },
                  });
                  if (aErr) console.warn('audit_events insert failed', aErr);
                }
              }

              if (toast) toast('Buddy cover reassigned', 'success', 2000);
              return { ok: true };
            } catch (e) {
              return { error: e?.message || 'Save failed' };
            }
          }}
        />
      )}

      <StatusHoverTooltip hovered={wdMenuOpen || askFor ? null : hovered} explainStatus={explainStatus} getClinicianById={getClinicianById} />
      {slotTip && (
        <div className="fixed z-50 pointer-events-none" style={{ left: slotTip.x, top: slotTip.y - 8, transform: 'translate(-50%, -100%)' }}>
          <div className="sl-in sl-page" role="tooltip" style={{ padding: 12, minWidth: 210, maxWidth: 280, background: 'var(--g-panel)', borderColor: 'var(--sl-edge)', boxShadow: '0 20px 50px -14px rgba(0,0,0,0.55)' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--g-text-max)' }}>{slotTip.name}, {slotTip.day}</div>
            <div className="sl-k" style={{ margin: '4px 0 2px' }}>EMIS appointments that day</div>
            {slotTip.lines.length === 0 && <div className="sl-d" style={{ fontSize: 13 }}>None found</div>}
            {slotTip.lines.map((l) => <div key={l} style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--g-text-soft)' }}>{l}</div>)}
          </div>
        </div>
      )}
    </div>
  );
}

// House style for dates and times: "Wed 16 Dec", "16 December 2026", "09:12".
const at12 = (v) => new Date(String(v).slice(0, 10) + 'T12:00:00');
const shortDate = (v) => at12(v).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const longDate = (v, weekday = false) => at12(v).toLocaleDateString('en-GB', { ...(weekday ? { weekday: 'long' } : {}), day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '');
const stamp = (v) => { const d = new Date(v); return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`; };
// TeamNet sends reasons in Title Case ("Annual Leave"); the page is sentence
// case. Words in capitals (CPD, A/L) are left alone.
const tidyReason = (r) => {
  const str = String(r || 'Leave').trim();
  const words = str.split(/\s+/).map((w, i) => (i > 0 && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w));
  const out = words.join(' ');
  return out.charAt(0).toUpperCase() + out.slice(1);
};

// Styled, portaled hover card that explains WHY a clinician shows as
// In / Away / Day off. Portaled to document.body so it is never
// clipped by the buddy card grid's overflow, and positioned from the
// hovered card's rect (placed below, or above if there is no room).
function StatusHoverTooltip({ hovered, explainStatus, getClinicianById }) {
  // Self-correcting horizontal clamp: the pill rect is measured inside the
  // zoomed page while the tip renders portaled to body — engines disagree on
  // how CSS zoom maps between those spaces (Safari drifts, worst at the right
  // edge). Measure where the tip ACTUALLY rendered and nudge by the real
  // overflow; converges in 1-3 passes regardless of engine.
  //
  // The nudge and the entrance animation have to live on SEPARATE elements,
  // and this is why: a running CSS animation that sets `transform` beats an
  // inline transform in the cascade. While shtIn ran it silently discarded
  // translateX(nudgeX), so every pass measured the same un-nudged rect and
  // computed the same delta. A layout-effect loop does not let the clock
  // advance, so the animation never finished and the clamp never converged -
  // nudgeX escalated until React gave up with "maximum update depth
  // exceeded" (#185) and the error boundary replaced the board. So the nudge
  // goes on an outer wrapper and shtIn on the card inside it, and shtIn
  // stays opacity + translateY only: an X term would revive the loop.
  const tipRef = useRef(null);
  const [nudgeX, setNudgeX] = useState(0);
  // Belt and braces for the same failure. However an engine maps zoom, give
  // up after a few passes rather than let the clamp escalate: a tooltip
  // sitting slightly off is a blemish, a section replaced by an error page
  // is an outage.
  const passes = useRef(0);
  useLayoutEffect(() => { passes.current = 0; setNudgeX(0); }, [hovered?.id]);
  useLayoutEffect(() => {
    const el = tipRef.current; if (!el) return;
    if (passes.current >= 4) return;
    const vw = window.visualViewport?.width || window.innerWidth;
    const r = el.getBoundingClientRect();
    let delta = 0;
    if (r.right > vw - 10) delta = (vw - 10) - r.right;
    else if (r.left < 10) delta = 10 - r.left;
    if (Math.abs(delta) > 2) { passes.current += 1; setNudgeX((n) => n + delta); }
  }, [hovered, nudgeX]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted || !hovered || typeof document === 'undefined') return null;
  const c = getClinicianById(hovered.id);
  if (!c) return null;
  const { chip, lines } = explainStatus(c);

  const rect = hovered.rect;
  const W = 300;
  const gap = 10;
  let left = rect.left + rect.width / 2 - W / 2;
  left = Math.max(10, Math.min(left, window.innerWidth - W - 10));
  const below = rect.top + rect.height + gap + 150 < window.innerHeight;
  const top = below ? rect.top + rect.height + gap : null;
  const bottom = below ? null : window.innerHeight - rect.top + gap;

  const tip = (
    // Outer wrapper: position and the self-correcting nudge, never animated.
    <div
      style={{
        transform: `translateX(${nudgeX}px)`,
        position: 'fixed', zIndex: 1300, width: W, maxWidth: 'calc(100vw - 20px)',
        left, ...(below ? { top } : { bottom }),
        pointerEvents: 'none',
      }}
    >
    {/* Inner card: the entrance animation, measured for the clamp. shtIn
        moves it in Y only, so the horizontal rect stays truthful. */}
    <div
      ref={tipRef} role="tooltip" className="sl-page"
      style={{
        background: 'var(--g-panel)', border: '1px solid var(--sl-edge)',
        borderRadius: 12, padding: '12px 14px',
        boxShadow: '0 20px 50px -14px rgba(0,0,0,0.55)',
        animation: 'shtIn 0.16s ease-out',
      }}
    >
      <style>{'@keyframes shtIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } } @media (prefers-reduced-motion: reduce) { [role="tooltip"] { animation: none !important; } }'}</style>
      <div className="sl-sb" style={{ marginBottom: 8, alignItems: 'flex-start' }}>
        <span style={{ fontWeight: 600, color: 'var(--g-text-max)', fontSize: 14 }}>{c.name}</span>
        <Chip tone={chip.tone} style={{ fontSize: 12, fontWeight: 600, flex: 'none' }}>{chip.state}</Chip>
      </div>
      {lines.map((l, i) => (
        <div key={i} style={{ fontSize: 13, color: i === 0 ? 'var(--g-text-hi)' : 'var(--g-text-mid)', lineHeight: 1.5, marginTop: i === 0 ? 0 : 6 }}>{l}</div>
      ))}
      <div className="sl-d" style={{ fontSize: 12, marginTop: 8 }}>{[c.role, c.initials].filter(Boolean).join(' \u00b7 ')}</div>
    </div>
    </div>
  );
  return createPortal(tip, document.body);
}
