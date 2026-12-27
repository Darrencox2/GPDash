'use client';
import { confirmDialog, promptDialog } from '@/components/ui';
import { Headline } from '@/components/ui';
import { buddyHeadline } from '@/lib/headline';
import { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { DAYS, getWeekStart, getActiveWeekStart, addWeeks, formatWeekRange, formatDate, getCurrentDay, generateBuddyAllocations, groupAllocationsByCovering, DEFAULT_SETTINGS, toLocalIso, toHuddleDateStr, matchesStaffMember, computeDayStatus, logEvent, findCoveringAbsence, isCpdOn, getScheduledSessions } from '@/lib/data';
import { getCliniciansForDate, parseHuddleDateStr, getSlotRowsForClinicianDate } from '@/lib/huddle';
import { getEffectivePattern, patternDayLabel } from '@/lib/session-patterns';
import { STATUS_TRANSITIONS, applyTransition, undoTransition, adjustTransition, getWindDownAlerts } from '@/lib/status-transitions';
import { canEditPracticeData } from '@/lib/permissions';
import { createClient } from '@/utils/supabase/client';
import BuddyOverrideModal from './BuddyOverrideModal';
import ChangeHistoryPanel from './ChangeHistoryPanel';

// Chip styling for the two absence states.
//
// These used to be solid #ef4444 and #f59e0b with white text — 3.76:1 and
// 2.15:1 against white, both under the 4.5:1 AA floor, on text that is
// people's initials. They were also distinguished by hue ALONE, which is
// the one cue a red-green colour-deficient reader does not have.
//
// Now: absent is solid and dark enough for white text; day off is outlined
// with amber text on the card. Fill-vs-outline carries the state as well as
// the colour, so the board still reads without colour vision.
const CHIP = {
  absent: { bg: '#b91c1c', bd: '#ef4444', fg: '#ffffff', label: 'Absent' },
  dayOff: { bg: 'transparent', bd: '#f59e0b', fg: 'var(--c-amber-2)', label: 'Day off' },
};

// The board is a wall of coloured initials with no explanation. Capacity
// planning carries a key; this screen did not, which is how a normal week
// came to look like an emergency.
function BuddyKey() {
  return (
    <div className="flex items-center gap-4 flex-wrap" style={{ fontSize: 12, color: 'var(--meta)' }}>
      <span style={{ fontWeight: 500 }}>Key:</span>
      <span className="flex items-center gap-1.5">
        <span style={{ fontWeight: 700, color: 'var(--g-text-hi)', fontFamily: "var(--font-heading)", fontSize: 12 }}>AB</span>
        <span>in today &mdash; chips are who they cover</span>
      </span>
      {Object.values(CHIP).map((c) => (
        <span key={c.label} className="flex items-center gap-1.5">
          <span className="rounded font-bold" style={{ background: c.bg, border: `1px solid ${c.bd}`, color: c.fg, fontSize: 11, padding: '1px 5px' }}>AB</span>
          {c.label}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <span className="rounded font-bold" style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)', color: 'var(--meta)', fontSize: 11, padding: '1px 5px' }}>AB</span>
        Covering
      </span>
    </div>
  );
}

export default function BuddyDaily({ data, saveData, password, toast, selectedWeek, setSelectedWeek, selectedDay, setSelectedDay, syncStatus, setSyncStatus, isGenerating, setIsGenerating, helpers, huddleData, setActiveSection, onRevertChange }) {
  // Which day cards have their leave list expanded (item 7).
  const [expandedLeave, setExpandedLeave] = useState({});
  const canEdit = canEditPracticeData(data);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { ensureArray, getDateKey, getDateKeyForDay, getTodayKey, isPastDate, isToday, isClosedDay, getClosedReason, toggleClosedDay, hasPlannedAbsence, getPlannedAbsenceReason, getPresentClinicians, getAbsentClinicians, getDayOffClinicians, getClinicianStatus, getDayStatus, emis, togglePresence, getCurrentAllocations, getClinicianById, getWeekAbsences, dataVersion, setDataVersion, setData } = helpers;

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
    const base = wd?.type === 'sick' ? 'Long term absence' : 'Leaving';
    if (!wd?.endDate) return base;
    const weeksLeft = Math.max(0, Math.ceil((new Date(wd.endDate + 'T23:59:59') - Date.now()) / (7 * 86400000)));
    return `${base} - ${weeksLeft} wk${weeksLeft === 1 ? '' : 's'} left`;
  };
  const [wdMenuOpen, setWdMenuOpen] = useState(null); // clinicianId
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

  const getDiagnostic = (c) => {
    const status = getClinicianStatus(c.id, selectedDay);
    const dateKey = getDateKey();
    const lines = [`${c.name} (${c.initials})`, `Status: ${status}`, `Role: ${c.role}`];
    if (hasPlannedAbsence(c.id, dateKey)) lines.push(`Planned: ${getPlannedAbsenceReason(c.id, dateKey)}`);
    if (c.longTermAbsent) lines.push('Long-term absent');
    // Upgrade hint: if the live status is "absent" but the clinician
    // isn't scheduled on this day AND has no planned absence today,
    // it's the day-off-adjacent-to-leave upgrade firing. Explain why
    // so the user doesn't wonder "why is my Wednesday day-off person
    // showing as red absent?" The upgrade fires when the immediately
    // previous OR next working day has a planned absence — usually a
    // multi-day leave block that incidentally spans their day off.
    if (status === 'absent' && !hasPlannedAbsence(c.id, dateKey)) {
      const dayRota = data?.weeklyRota?.[selectedDay] || [];
      const isScheduled = (Array.isArray(dayRota) ? dayRota : Object.values(dayRota)).includes(c.id);
      if (!isScheduled) {
        lines.push('⚠ Flagged for cover (day off adjacent to leave)');
      }
    }
    const isOverridden = overriddenIds.has(c.id);
    const csvNoSession = csvMismatches.presentNoCSV.has(c.id);
    const csvHasSession = csvMismatches.absentHasCSV.has(c.id);
    const hasOverride = currentAlloc?.hasOverride;
    if (csvNoSession) lines.push('⚠ EMIS: No sessions found');
    if (csvHasSession) lines.push('⚠ EMIS: Has sessions booked');
    if (isOverridden && hasOverride) lines.push('⚠ Manual override active');
    return lines.join('\n');
  };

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
    const reason = planned ? getPlannedAbsenceReason(c.id, dateKey) : null;
    const isOverridden = overriddenIds.has(c.id) || whyOf(c.id) === 'manual';
    const cpd = !isOverridden && (dayStatus?.cpd || []).includes(c.id);
    const why = whyOf(c.id);
    const lines = [];

    if (c.longTermAbsent) {
      lines.push('Flagged as long-term absent, so always counted as away until that flag is cleared.');
    } else if (isOverridden) {
      lines.push(status === 'present' ? 'Manually set to present for today. This wins over EMIS and TeamNet.'
        : status === 'absent' ? 'Manually set to absent for today. This wins over EMIS and TeamNet.'
        : 'Manually set to a day off for today. This wins over EMIS and TeamNet.');
    } else if (why === 'emis-in') {
      lines.push('EMIS has sessions for them today, so they are counted as in.');
    } else if (why === 'emis-in-extra') {
      lines.push(`EMIS has sessions for them today, so they are counted as in, although ${selectedDay} is not one of their usual working days.`);
    } else if (why === 'emis-in-clash') {
      lines.push(`EMIS has sessions for them today, so they are counted as in. TeamNet has them on leave${reason ? ` (${reason})` : ''} - one of the two needs correcting.`);
    } else if (why === 'emis-out-leave') {
      lines.push(`Nothing in EMIS for them today, and leave is recorded${reason ? ` (${reason})` : ''}.`);
    } else if (why === 'emis-out-cpd') {
      lines.push(status === 'absent'
        ? 'On CPD today and away the next day they are due in, so cover files and actions their results.'
        : 'On CPD today - treated like a day off, so cover only views results.');
    } else if (why === 'emis-out-swap') {
      lines.push(`${selectedDay} is a usual working day, but EMIS has nothing for them today and no leave is recorded. They are working either side, so this is treated as a swapped day off - cover only views results.`);
    } else if (why === 'emis-out-run') {
      lines.push(`${selectedDay} is a usual working day, but EMIS has nothing for them today or on a neighbouring working day, and no leave is recorded. Treated as away - cover files and actions their results.`);
    } else if (status === 'present') {
      lines.push(`Works ${selectedDay}s in the working-days grid, and has no leave recorded for today.`);
    } else if (cpd && status === 'dayoff') {
      lines.push('On CPD today - treated like a day off, so cover only views results.');
    } else if (cpd && status === 'absent') {
      lines.push('On CPD today and on leave the next day they are in, so cover files and actions their results.');
    } else if (status === 'dayOff' || status === 'dayoff') {
      lines.push(dayStatus?.emisLed
        ? `Nothing in EMIS for them today, and ${selectedDay} is not one of their usual working days - a normal day off.`
        : `Does not work ${selectedDay}s in the working-days grid, so today is a normal day off — no cover needed.`);
    } else if (status === 'absent') {
      if (planned) {
        lines.push(`On planned leave today${reason ? ` — ${reason}` : ''}.`);
      } else if (!scheduled) {
        lines.push(`Normally off on ${selectedDay}s, but flagged for cover because the working day before or after is away.`);
      } else {
        lines.push('Counted as away because today sits inside a multi-day leave block (the leave was recorded on a working day either side).');
      }
    }

    if (csvMismatches.presentNoCSV.has(c.id)) lines.push('Heads-up: no sessions found for them in the latest EMIS upload.');
    if (csvMismatches.absentHasCSV.has(c.id)) lines.push('Heads-up: EMIS shows sessions booked for them today.');

    // Audit trail: who last changed this clinician's status for this day.
    const ovMeta = data?.dailyOverrides?.[`${dateKey}-${selectedDay}`]?.meta?.[c.id];
    if (ovMeta?.at) {
      const when = new Date(ovMeta.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      lines.push(`Changed by ${ovMeta.by || 'a colleague'} \u00b7 ${when}`);
    }
    return { status, lines };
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
    toast('Copied to clipboard', 'success', 2000);
  };

  const handleCopyWeek = () => {
    const missing = DAYS.filter(d => { const dk = getDateKeyForDay(d); return !isClosedDay(dk) && !data?.allocationHistory?.[dk]; });
    if (missing.length > 0) { toast?.(`Nothing allocated yet for ${missing.join(', ')}`, 'warning', 4000); return; }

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
    toast('Week copied to clipboard', 'success', 2000);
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
    const next = applyTransition(data, clinicianId, t.key, {
      untilDate: transitionUntil || undefined,
      by: data?._v4?.userDisplayName || null,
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

  // Below the lg breakpoint the board shows one day at a time.
  const [isPhone, setIsPhone] = useState(false);
  const phoneDay = DAYS.includes(selectedDay) ? selectedDay : DAYS[0];
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const apply = () => setIsPhone(mq.matches);
    apply(); mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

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
    const label = c?.windDown?.type === 'sick' ? 'Long term absence' : 'Has left';
    if (!(await confirmDialog({ title: `Undo ${label.toLowerCase()}?`, message: `${c?.name || 'This clinician'} returns to normal and the wind-down cover is removed.`, confirmLabel: 'Undo', danger: true }))) return;
    saveData(undoTransition(data, clinicianId, { by: data?._v4?.userDisplayName || null }));
    setWdMenuOpen(null);
  };

  const adjustWindDown = async (clinicianId) => {
    if (!canEdit) return;
    const c = (data.clinicians || []).find((x) => x.id === clinicianId);
    if (!c?.windDown) return;
    const v = await promptDialog({
      title: 'Change the wind-down end date', message: `${c.name} is currently covered until ${c.windDown.endDate}.`,
      label: 'New end date', type: 'date', defaultValue: c.windDown.endDate,
      validate: (x) => (!/^\d{4}-\d{2}-\d{2}$/.test(x) ? 'Pick a date.' : x < (c.windDown.startDate || '') ? 'The end date is before the start date.' : ''),
    });
    if (!v) { setWdMenuOpen(null); return; }
    const adjusted = adjustTransition(data, clinicianId, v.trim(), { by: data?._v4?.userDisplayName || null });
    saveData(adjusted);
    setWdMenuOpen(null);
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

  return (
    <div className="-m-4 lg:-m-6 min-h-screen buddy-scale-down page-wash">
    <div className="max-w-6xl xl:max-w-[1480px] mx-auto p-4 lg:p-6 space-y-4">
      <Headline h={buddyHeadline({
        absentIds, dayOffIds,
        allocations: currentAlloc?.allocations || {}, dayOffAllocations: currentAlloc?.dayOffAllocations || {},
        generated: !!currentAlloc, closed: isClosedDay(getDateKey()),
      })} />
      {/* ═══ HEADER ═══ */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold" style={{fontFamily:"var(--font-heading)", color:'var(--g-pill-text)'}}>Buddy Cover</h1>
          {(() => {
            // The board is generated FROM this sync, and a fortnight-old one
            // rendered identically to a fresh one — a stale sync silently
            // means a wrong board. Amber with the age past 24h.
            const ageH = data.lastSyncTime ? (Date.now() - new Date(data.lastSyncTime).getTime()) / 3600000 : null;
            const stale = ageH != null && ageH > 24;
            const label = data.lastSyncTime
              ? (stale
                  ? `TeamNet synced ${Math.floor(ageH / 24)} day${Math.floor(ageH / 24) === 1 ? '' : 's'} ago`
                  : `TeamNet synced: ${new Date(data.lastSyncTime).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`)
              : 'TeamNet not synced';
            return (
              <p className="text-sm mt-0.5" style={{ color: stale ? 'var(--c-amber-2)' : 'var(--meta)' }}>
                {stale && <span aria-hidden="true">&#9888; </span>}{label}
                {stale && helpers?.syncTeamNet && (
                  <button onClick={() => helpers.syncTeamNet()} className="ml-2 underline" style={{ color: 'var(--c-amber-2)' }}>sync now</button>
                )}
                {syncStatus && <span className="ml-2 text-emerald-600">{syncStatus}</span>}
              </p>
            );
          })()}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Link to the standing working pattern editor. Lives in
              Team → People → Working days grid (was Practice → Clinicians)
              (the in-dashboard team-rota was retired with the rest of
              the sidebar Clinicians page). Deep-links via ?grid=open
              so the modal opens on arrival rather than making the user
              find the button. */}
          {canEdit && data?._v4?.practiceSlug && (
            <a
              href={`/v4/practice/${data._v4.practiceSlug}?tab=buddy-cover`}
              className="px-3 py-2 rounded-lg text-sm font-medium text-slate-300 flex items-center gap-1.5 transition-colors hover:bg-white/10"
              style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)' }}
              title="How cover is shared out: open Buddy rules in Settings"
            >Buddy rules</a>
          )}
          {data?._v4?.practiceSlug && (
            <a
              href={`/p/${data._v4.practiceSlug}?section=team-people&grid=open`}
              className="px-3 py-2 rounded-lg text-sm font-medium text-slate-300 flex items-center gap-1.5 transition-colors hover:bg-white/10"
              style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)' }}
              title="Open the standing weekly pattern editor for the buddy-cover team"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M3 10h18M8 4v18M16 4v18"/></svg>
              Working days grid
            </a>
          )}
          <button
            onClick={() => setHistoryOpen(true)}
            className="px-3 py-2 rounded-lg text-sm font-medium text-slate-300 flex items-center gap-1.5 transition-colors hover:bg-white/10"
            style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)' }}
            title="Who changed what, and when — with revert"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
            History
          </button>
          {canEdit && (
          <button onClick={handleCopyWeek} className="px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5" style={{background:"rgba(16,185,129,0.12)",border:"1px solid rgba(16,185,129,0.45)",color:"var(--link)"}}>Copy Week</button>
          )}
        </div>
      </div>

      <div className="xl:flex xl:items-start xl:gap-5">
      <div className="flex-1 min-w-0 space-y-4">
      {/* First-visit prompt: if no clinicians are in the buddy-cover pool
          yet, the schedule below will be empty and confusing. Point the
          user straight to clinician setup so they can opt people in. */}
      {cliniciansList.length === 0 && (
        <div className="rounded-xl p-5" style={{ background: 'rgba(124,58,237,0.10)', border: '1px solid rgba(124,58,237,0.3)' }}>
          <div className="flex items-start gap-3">
            <div className="text-2xl leading-none">👋</div>
            <div className="flex-1">
              <h3 className="text-base font-semibold text-ink-max">No one is in the buddy-cover pool yet</h3>
              <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                Buddy cover works out who covers absent colleagues, but first you need to choose which clinicians are part of the pool. Head to clinician setup and switch on &ldquo;in buddy system&rdquo; for the GPs and other clinicians who take part. GP partners and salaried GPs are switched on by default.
              </p>
              {data?._v4?.practiceSlug && (
                <a
                  href={`/p/${data._v4.practiceSlug}?section=team-people&grid=open`}
                  className="inline-flex items-center gap-1.5 mt-3 px-3 py-2 rounded-lg text-sm font-medium text-ink-max transition-colors hover:brightness-110"
                  style={{ background: 'rgba(124,58,237,0.8)', border: '1px solid rgba(124,58,237,0.4)' }}
                >
                  Set up clinicians →
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══ WEEK STRIP ═══ */}
      {(() => {
        // Uniform-state roll-up: when every OPEN day is generated ("Ready"),
        // four identical pills say what one line can. Per-day pills return
        // the moment any day differs — state only shows when it discriminates.
        const openDays = DAYS.filter(d => !isClosedDay(getDateKeyForDay(d)));
        const readyDays = openDays.filter(d => !!data?.allocationHistory?.[getDateKeyForDay(d)]);
        const allReady = openDays.length > 0 && readyDays.length === openDays.length;
        const allReadyCount = allReady ? openDays.length : 0;
        return (
      <div className="rounded-xl overflow-hidden" style={{background:'var(--g-panel-2)',border:'1px solid var(--g-border)'}}>
        {/* Arrows used to sit at the board's far corners, a full width
            apart from the date they change. Grouped now, snap-back beside. */}
        <div className="flex items-center justify-center gap-2.5 px-4 py-2.5 relative" style={{background:'var(--g-panel-2)',borderBottom:'1px solid var(--g-tile)'}}>
          <button aria-label="Previous week" onClick={() => setSelectedWeek(addWeeks(selectedWeek, -1))} className="px-2.5 py-1 rounded-lg text-sm text-ink-max/80 hover:text-white hover:bg-white/10 shrink-0" style={{border:'1px solid var(--g-label-faint)'}}>◀</button>
          <div className="text-sm font-semibold text-ink-max shrink-0" style={{width:190,textAlign:'center'}}>{formatWeekRange(selectedWeek)}</div>
          <button aria-label="Next week" onClick={() => setSelectedWeek(addWeeks(selectedWeek, 1))} className="px-2.5 py-1 rounded-lg text-sm text-ink-max/80 hover:text-white hover:bg-white/10 shrink-0" style={{border:'1px solid var(--g-label-faint)'}}>▶</button>
          {/* The arrows must not move. They used to shift sideways as the
              "This week" link appeared and the date text changed width, so a
              second click landed somewhere else - clicking three times to skip
              three weeks was impossible. Fixed widths, and the link keeps its
              space when hidden. */}
          {(() => {
            const onThisWeek = selectedWeek.getTime() === getActiveWeekStart().getTime();
            return (
              <button
                onClick={() => { setSelectedWeek(getActiveWeekStart()); setSelectedDay(getCurrentDay()); }}
                aria-hidden={onThisWeek} tabIndex={onThisWeek ? -1 : 0}
                className="text-xs font-medium ml-1 shrink-0"
                style={{ color: 'var(--link)', width: 62, textAlign: 'left', visibility: onThisWeek ? 'hidden' : 'visible' }}>
                This week
              </button>
            );
          })()}
          {allReadyCount > 0 && (
            <span className="absolute right-4 text-xs" style={{color:'var(--c-green-2)'}}>&#10003; All {allReadyCount} days ready</span>
          )}
        </div>
        {/* On a phone the five-column board is a horizontal scroll with
            Wednesday cut in half. Show one day at a time instead: a row of
            day chips, then the selected day's column at full width. */}
        {isPhone && (
          <div className="flex gap-1.5 px-3 py-2" style={{ borderBottom: '1px solid var(--g-border)' }}>
            {DAYS.map((day) => {
              const dk = getDateKeyForDay(day);
              const sel = phoneDay === day;
              const ready = !!data?.allocationHistory?.[dk];
              return (
                <button key={day} onClick={() => setSelectedDay(day)} aria-pressed={sel}
                  className="flex-1 rounded-lg py-2 text-xs font-semibold"
                  style={{ minHeight: 44, background: sel ? 'var(--duty-bg)' : 'var(--g-tile)', border: `1px solid ${sel ? 'var(--duty-bd)' : 'var(--g-border)'}`, color: sel ? 'var(--duty-fg)' : 'var(--g-text-hi)' }}>
                  {day.slice(0, 3)}
                  <span className="block text-[10px] font-normal" style={{ color: sel ? 'var(--duty-fg)' : 'var(--meta)' }}>{new Date(dk + 'T12:00:00').getDate()}{ready ? '' : ' ·'}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="overflow-x-auto"><div className={`flex divide-x divide-white/5 ${isPhone ? '' : 'min-w-[600px]'}`}>
          {(isPhone ? [phoneDay] : DAYS).map(day => {
            const dk = getDateKeyForDay(day);
            const dt = new Date(dk + 'T12:00:00');
            const closed = isClosedDay(dk);
            const isSel = selectedDay === day;
            const todayDate = isToday(dk);
            const e = data?.allocationHistory?.[dk];
            const has = !!e;
            const g = has ? groupAllocationsByCovering(e.allocations || {}, e.dayOffAllocations || {}, e.presentIds || []) : {};
            const dayAbs = weekAbsences[day] || [];

            return (
              /* A closed day used to take a full fifth of the board to say
                 one word. It collapses to a labelled rail (still clickable —
                 selecting it shows the closed card with "Mark as open"), and
                 the real days share the space it frees. */
              closed && !isSel ? (
                <button key={day} onClick={() => setSelectedDay(day)} title={`${day} ${dt.toLocaleDateString('en-GB',{day:'numeric',month:'short'})} — closed`} className="transition-all duration-150 flex items-center justify-center hover:bg-white/5" style={{ flex: '0 0 40px', height: 320, background: 'var(--g-panel-soft)' }}>
                  <span style={{ writingMode: 'vertical-rl', fontSize: 10, letterSpacing: '0.12em', color: 'var(--meta)', fontFamily: "var(--font-mono)", textTransform: 'uppercase' }}>{day.slice(0,3)} · closed</span>
                </button>
              ) : (
              <button key={day} onClick={() => setSelectedDay(day)} className="text-left transition-all duration-150 flex flex-col hover:bg-white/5" style={{
                background: isSel ? 'rgba(124,58,237,0.15)' : 'var(--g-panel-soft)',
                borderBottom: isSel ? '4px solid #7c3aed' : todayDate ? '4px solid #6d28d9' : '4px solid transparent',
                boxShadow: isSel ? 'inset 0 0 0 1px rgba(124,58,237,0.3)' : 'none',
                height: 320,
                flex: closed ? '0 0 120px' : '1 1 0',
              }}>
                {/* Day header */}
                <div className="px-3 py-2 flex items-center justify-between flex-shrink-0">
                  <div>
                    <div className="text-lg font-bold" style={{color: isSel ? 'var(--c-violet)' : closed ? 'var(--g-text-faint)' : 'var(--g-text-hi)'}}>{day.slice(0, 3)}</div>
                    <div className="text-sm" style={{color: isSel ? 'var(--c-violet)' : 'var(--meta)'}}>{dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</div>
                  </div>
                  {closed ? null : has ? (
                    allReady ? null : <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold" style={{background:'rgba(16,185,129,0.15)',color:'var(--c-green-2)'}}>Ready</span>
                  ) : (
                    <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold" style={{background:'rgba(245,158,11,0.15)',color:'var(--c-amber-2)'}}>Pending</span>
                  )}
                </div>

                {/* Mini allocations — single column, aligned grid */}
                {!closed && has && (() => {
                  const rows = (e.presentIds || []).map(bid => {
                    const b = getClinicianById(bid);
                    const t = g[bid] || { absent: [], dayOff: [] };
                    if (!b || (t.absent.length === 0 && t.dayOff.length === 0)) return null;
                    return { bid, b, t };
                  }).filter(Boolean);
                  return rows.length > 0 ? (
                    <div className="px-2.5 flex-1 overflow-hidden flex flex-col" style={{gap:3}}>
                      {rows.slice(0, 10).map(({ bid, b, t }) => (
                        <div key={bid} className="flex items-center" style={{gap:6}}>
                          <span className="font-bold text-slate-200 flex-shrink-0 text-right" style={{fontFamily:"var(--font-heading)",fontSize:'clamp(11px,1.2vw,14px)',width:28}}>{b.initials}</span>
                          {/* Was a 6px glyph nobody could read. One word
                              carries the whole row grammar. */}
                          <span className="flex-shrink-0" style={{fontSize:9,color:'var(--meta)',fontFamily:"var(--font-mono)",letterSpacing:'0.02em'}}>covers</span>
                          <div className="flex gap-1 flex-wrap flex-1 min-w-0">
                            {t.absent.map(id => { const x = getClinicianById(id); return x ? <span key={id} title={`${x.name} — absent`} className="rounded font-bold text-white flex-shrink-0" style={{background:CHIP.absent.bg,border:`1px solid ${CHIP.absent.bd}`,fontSize:'clamp(11px,1.1vw,13px)',padding:'1px 5px'}}>{x.initials}</span> : null; })}
                            {t.dayOff.map(id => { const x = getClinicianById(id); return x ? <span key={id} title={`${x.name} — ${isCpdOn(data, id, dk) ? 'CPD' : 'day off'}`} className="rounded font-bold flex-shrink-0" style={{background:CHIP.dayOff.bg,border:`1px solid ${CHIP.dayOff.bd}`,color:CHIP.dayOff.fg,fontSize:'clamp(11px,1.1vw,13px)',padding:'1px 5px'}}>{x.initials}{isCpdOn(data, id, dk) && <span style={{fontSize:'0.7em',fontWeight:600,opacity:0.75,marginLeft:3}}>CPD</span>}</span> : null; })}
                          </div>
                        </div>
                      ))}
                      {rows.length > 10 && <div className="text-xs text-slate-400">+{rows.length - 10} more</div>}
                    </div>
                  ) : null;
                })()}

                {/* Leave badges — separated */}
                {dayAbs.length > 0 && !closed && (() => {
                  const expanded = !!expandedLeave[day];
                  const shown = expanded ? dayAbs : dayAbs.slice(0, 4);
                  const hidden = dayAbs.slice(4);
                  return (
                  <div className="px-2 pb-2 mt-auto flex-shrink-0">
                    <div className="pt-2 flex gap-1.5 flex-wrap" style={{borderTop:'1px solid var(--g-border)'}}>
                      {/* Count up front — "+8" was hiding most of a 35-person
                          team's list with no way in. */}
                      <span className="text-xs text-slate-400 mr-1" style={{lineHeight:'24px'}}>On leave ({dayAbs.length}):</span>
                      {shown.map((a, i) => {
                        const ccStyle = a.reason === 'Holiday' || a.reason === 'Annual Leave' ? {background:'rgba(59,130,246,0.15)',color:'var(--c-blue-2)'} : a.reason === 'Training' || a.reason === 'Study' ? {background:'rgba(245,158,11,0.15)',color:'var(--c-amber-2)'} : a.reason === 'Sick' ? {background:'rgba(239,68,68,0.15)',color:'var(--c-red-2)'} : {background:'rgba(100,116,139,0.15)',color:'var(--g-text-mid)'};
                        return <span key={i} className="text-xs font-medium px-1.5 py-0.5 rounded" style={ccStyle} title={`${a.clinician.name} — ${a.reason}`}>{a.clinician.initials}</span>;
                      })}
                      {hidden.length > 0 && (
                        <span
                          onClick={(ev) => { ev.stopPropagation(); setExpandedLeave((m) => ({ ...m, [day]: !expanded })); }}
                          title={expanded ? 'Show fewer' : hidden.map((a) => `${a.clinician.name} — ${a.reason}`).join('\n')}
                          className="text-xs px-1.5 py-0.5 rounded cursor-pointer"
                          style={{border:'1px dashed var(--g-border-2)', color:'var(--meta)'}}
                        >{expanded ? 'less' : `+${hidden.length}`} {expanded ? '\u25B4' : '\u25BE'}</span>
                      )}
                    </div>
                  </div>
                  );
                })()}
              </button>
              )
            );
          })}
        </div></div>

        {/* Key lives in the strip footer so the detail card can sit
            directly against the board it explains. */}
        <div className="px-4 py-2" style={{borderTop:'1px solid var(--g-tile)'}}>
          <BuddyKey />
        </div>
      </div>
        );
      })()}

      {/* ═══ DAILY DETAIL ═══
          The purple top border is the visible thread from the selected day
          column above (same #7c3aed as its underline) to the card that
          shows it — a tab and its panel. */}
      {isClosedDay(getDateKey()) ? (
        <div className="glass rounded-xl p-8 text-center" style={{borderTop:'3px solid #7c3aed'}}>
          {/* Was an emoji, beside line icons everywhere else — including the
              identical state on the Today screen one click away. */}
          <div className="mb-3 flex justify-center">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="var(--meta)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
              <path d="M9 22V12h6v10" />
            </svg>
          </div>
          <div className="text-lg font-medium text-ink-max mb-1" style={{fontFamily:"var(--font-heading)"}}>Practice Closed</div>
          <div className="text-sm text-slate-400">{getClosedReason(getDateKey())}</div>
          {canEdit && !isPastDate(getDateKey()) && <button onClick={() => toggleClosedDay(getDateKey())} className="mt-4 text-sm text-purple-400 hover:text-purple-300">Mark as open →</button>}
        </div>
      ) : (
        <>
          {/* Attendance */}
          <div className="glass overflow-hidden" style={{borderRadius:'var(--r-lg)', borderTop:'3px solid #7c3aed'}}>
            <div className="px-5 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-ink-max">{selectedDay} — Attendance</h2>
                <p className="text-xs text-slate-400 mt-0.5">{formatDate(getDateKey())}{!isPastDate(getDateKey()) && ' — Click to toggle'}</p>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-4 text-xs">
                  <span><strong className="text-emerald-400">{presentClinicians.length}</strong> <span className="text-slate-400">present</span></span>
                  <span><strong className="text-red-400">{absentClinicians.length}</strong> <span className="text-slate-400">absent</span></span>
                  <span><strong className="text-amber-400">{dayOffClinicians.length}</strong> <span className="text-slate-400">day off</span></span>
                </div>
                {canEdit && !isPastDate(getDateKey()) && <button onClick={() => toggleClosedDay(getDateKey(), 'Bank Holiday')} className="text-xs text-slate-400 hover:text-slate-300 px-2 py-1 rounded" style={{border:'1px solid var(--g-divider)'}}>Mark closed</button>}
              </div>
            </div>
            <div className="px-5 pb-5">
              {/* Three columns cut every name in the grid to about five
                  characters - Alexa..., Alice..., Darr... - on a page whose
                  whole job is saying who is covering whom, in a practice where
                  two clinicians share initials. Three only from 1400px up,
                  where the cards are actually wide enough for a name. */}
              <div className="grid grid-cols-1 md:grid-cols-2 min-[1400px]:grid-cols-3 gap-2">
              {cliniciansList.map(c => {
                const status = getClinicianStatus(c.id, selectedDay);
                const lta = c.longTermAbsent;
                const hasPlanned = hasPlannedAbsence(c.id, getDateKey());
                const plannedReason = getPlannedAbsenceReason(c.id, getDateKey());
                const past = isPastDate(getDateKey());
                const isOverridden = overriddenIds.has(c.id);
                const csvNoSession = csvMismatches.presentNoCSV.has(c.id);
                const csvHasSession = csvMismatches.absentHasCSV.has(c.id);
                const hasCsvFlag = csvNoSession || csvHasSession;
                const wd = windDownFor(c, getDateKey());
                const cov = findCoveringAbsence(data, c.id, getDateKey());
                const halfDay = (cov?.session === 'am' || cov?.session === 'pm') ? cov.session : null;
                const outlineCol = isOverridden ? '#f59e0b' : hasCsvFlag ? '#3b82f6' : null;
                const cardBg = status === 'present' ? 'rgba(16,185,129,0.12)' : status === 'absent' ? 'rgba(239,68,68,0.12)' : 'rgba(251,191,36,0.08)';
                const cardBorder = status === 'present' ? '#10b98140' : status === 'absent' ? '#ef444440' : '#f59e0b30';
                return (
                  <div
                    key={c.id}
                    className="rounded-lg px-3 py-2.5"
                    onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHovered({ id: c.id, rect: { top: r.top, left: r.left, width: r.width, height: r.height } }); }}
                    onMouseLeave={() => setHovered(h => (h?.id === c.id ? null : h))}
                    onClick={canEdit && !past ? () => togglePresence(c.id, selectedDay) : undefined}
                    style={{minHeight: 92, opacity: wd ? 0.55 : 1, background:cardBg, border:`1px solid ${cardBorder}`, cursor: canEdit && !past ? 'pointer' : 'help', ...(outlineCol?{outline:`2px solid ${outlineCol}`,outlineOffset:'-2px'}:{})}}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className="w-8 h-8 rounded-md flex items-center justify-center text-xs font-bold flex-shrink-0" style={{
                          background: status === 'present' ? '#10b98130' : status === 'absent' ? '#ef444430' : '#f59e0b20',
                          color: status === 'present' ? 'var(--c-green-2)' : status === 'absent' ? 'var(--c-red-2)' : 'var(--c-amber-2)',
                          border: `1px solid ${status === 'present' ? '#10b98150' : status === 'absent' ? '#ef444450' : '#f59e0b40'}`,
                        }}>{c.initials || '??'}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-medium text-slate-200 truncate">{c.name}</span>
                            {isOverridden && <span className="flex items-center justify-center w-4 h-4 rounded-full bg-amber-400 text-white flex-shrink-0" style={{fontSize:11,fontWeight:800,lineHeight:1}}>!</span>}
                            {hasCsvFlag && <span className="flex items-center justify-center w-4 h-4 rounded-full bg-blue-500 text-white flex-shrink-0" style={{fontSize:11,fontWeight:800,lineHeight:1}}>?</span>}
                          </div>
                          <div className="text-xs text-slate-400 truncate">{c.role}{dayPatternLabels[c.id] && dayPatternLabels[c.id] !== 'Not in' ? ` · ${dayPatternLabels[c.id]}` : ''}</div>
                        </div>
                      </div>
                      {past ? (
                        <span className="flex items-center gap-1 px-2.5 py-1 rounded-full flex-shrink-0" style={{
                          background: status === 'present' ? '#10b98125' : status === 'absent' ? '#ef444425' : '#f59e0b18',
                          border: `1px solid ${status === 'present' ? '#10b98140' : status === 'absent' ? '#ef444440' : '#f59e0b30'}`,
                        }}>
                          <span style={{fontSize:12, color: status === 'present' ? 'var(--c-green-2)' : status === 'absent' ? 'var(--c-red-2)' : 'var(--c-amber-2)'}}>{status === 'present' ? '✓' : status === 'absent' ? '✗' : '—'}</span>
                          <span style={{fontSize:11, fontWeight:500, color: status === 'present' ? 'var(--c-green-2)' : status === 'absent' ? 'var(--c-red-2)' : 'var(--c-amber-2)'}}>{status === 'present' ? 'Present' : status === 'absent' ? 'Absent' : 'Day off'}</span>
                        </span>
                      ) : (
                        <button onClick={canEdit ? (e) => { e.stopPropagation(); togglePresence(c.id, selectedDay); } : undefined} className="flex items-center gap-1.5 rounded-full flex-shrink-0 transition-all duration-150" style={{
                          padding: '5px 14px',
                          background: status === 'present' ? '#10b98130' : status === 'absent' ? '#ef444430' : '#f59e0b20',
                          border: `1px solid ${status === 'present' ? '#10b98160' : status === 'absent' ? '#ef444460' : '#f59e0b40'}`,
                          cursor: canEdit ? 'pointer' : 'default',
                        }}>
                          <span style={{fontSize:13, color: status === 'present' ? 'var(--c-green-2)' : status === 'absent' ? 'var(--c-red-2)' : 'var(--c-amber-2)'}}>{status === 'present' ? '✓' : status === 'absent' ? '✗' : '—'}</span>
                          <span style={{fontSize:12, fontWeight:500, color: status === 'present' ? 'var(--c-green-2)' : status === 'absent' ? 'var(--c-red-2)' : 'var(--c-amber-2)'}}>{status === 'present' ? 'Present' : status === 'absent' ? 'Absent' : 'Day off'}</span>
                        </button>
                      )}
                    </div>
                    {(wd || halfDay || hasPlanned || lta) && (
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        {wd && <span className="relative flex-shrink-0">
                        <button
                        title={canEdit ? 'Click to adjust or undo this status' : windDownLabel(wd)}
                        onClick={canEdit ? (e) => { e.stopPropagation(); setWdMenuOpen(m => m === c.id ? null : c.id); } : undefined}
                        className="px-1.5 py-0.5 rounded text-[11px] font-medium"
                        style={{background:'#64748b25', border:'1px solid #64748b50', color:'var(--g-text-mid)', cursor: canEdit ? 'pointer' : 'default'}}>{windDownLabel(wd)}</button>
                        {wdMenuOpen === c.id && canEdit && (
                          <span className="absolute left-0 top-full mt-1 z-20 flex flex-col rounded-md overflow-hidden"
                            style={{background:'#1e293b', border:'1px solid rgba(255,255,255,0.15)', minWidth:150}}
                            onClick={(e) => e.stopPropagation()}>
                            <button onClick={() => adjustWindDown(c.id)} className="px-3 py-1.5 text-left text-[11px] text-slate-200 hover:bg-white/10">Adjust end date</button>
                            <button onClick={() => undoWindDown(c.id)} className="px-3 py-1.5 text-left text-[11px] hover:bg-white/10" style={{color:'var(--c-red)'}}>Undo status</button>
                          </span>
                        )}
                      </span>}
                        {halfDay && <span className="flex-shrink-0 px-1.5 py-0.5 rounded text-[11px] font-medium" style={{background:'#38bdf825', border:'1px solid #38bdf850', color:'var(--c-sky)'}}>{halfDay === 'pm' ? 'PM off - in AM' : 'AM off - in PM'}</span>}
                        {hasPlanned && !wd && (
                          <span className="flex-shrink-0 px-1.5 py-0.5 rounded text-[11px] font-medium truncate" title={`${plannedReason || 'Leave'}${cov?.endDate ? ' until ' + cov.endDate : ''}`} style={{background:'#f59e0b1a', border:'1px solid #f59e0b40', color:'var(--c-amber-2)', maxWidth: '100%'}}>
                            {plannedReason || 'Leave'}{cov?.endDate && cov.endDate !== getDateKey() ? ` until ${new Date(cov.endDate + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}
                          </span>
                        )}
                        {halfDay && cov?.reason && !hasPlanned && <span className="text-[11px] text-slate-400 truncate">{cov.reason}</span>}
                        {lta && <span className="flex-shrink-0 px-1.5 py-0.5 rounded text-[11px] font-medium" style={{background:'#a78bfa1f', border:'1px solid #a78bfa45', color:'var(--duty-fg)'}}>Long term absence</span>}
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
              {(overriddenIds.size > 0 || hasCsvMismatches) && (
                <div className="flex items-center gap-4 mt-3 pt-3 text-xs text-slate-400 flex-wrap" style={{borderTop:'1px solid var(--g-divider)'}}>
                  {overriddenIds.size > 0 && <span className="flex items-center gap-1.5"><span className="flex items-center justify-center w-4 h-4 rounded-full bg-amber-400 text-white flex-shrink-0" style={{fontSize:11,fontWeight:800,lineHeight:1}}>!</span>Manually overridden</span>}
                  {hasCsvMismatches && <span className="flex items-center gap-1.5"><span className="flex items-center justify-center w-4 h-4 rounded-full bg-blue-500 text-white flex-shrink-0" style={{fontSize:11,fontWeight:800,lineHeight:1}}>?</span>EMIS / Rota mismatch</span>}
                </div>
              )}
            </div>
          </div>

          {/* KEY */}
          <div className="flex gap-4 text-xs text-slate-400 flex-wrap px-1">
            <span className="flex items-center gap-1.5"><span className="px-2 py-0.5 rounded-full text-xs font-semibold" style={{background:'rgba(16,185,129,0.15)',color:'var(--c-green-2)'}}>Ready</span>Generated</span>
            <span className="flex items-center gap-1.5"><span className="px-2 py-0.5 rounded-full text-xs font-semibold" style={{background:'rgba(245,158,11,0.15)',color:'var(--c-amber-2)'}}>Pending</span>Not generated</span>
            <span className="flex items-center gap-1.5"><span className="px-1.5 py-0.5 rounded text-xs font-medium" style={{background:'rgba(239,68,68,0.15)',color:'var(--c-red-2)'}}>XX</span>File & action</span>
            <span className="flex items-center gap-1.5"><span className="px-1.5 py-0.5 rounded text-xs font-medium" style={{background:'rgba(245,158,11,0.1)',color:'var(--c-amber-2)'}}>XX</span>View only</span>
            <span className="flex items-center gap-1.5"><span className="px-1.5 py-0.5 rounded text-xs font-medium" style={{background:'rgba(59,130,246,0.1)',color:'var(--c-blue-2)'}}>XX</span>On leave</span>
          </div>

          {/* Allocations */}
          <div className="rounded-xl overflow-hidden" style={{background:'var(--g-panel-2)',border:'1px solid var(--g-border)'}}>
            <div className="flex items-center justify-between" style={{background:'var(--g-panel-2)',padding:'12px 20px',borderBottom:'1px solid var(--g-tile)'}}>
              <div>
                <h2 className="text-base font-semibold text-ink-max">Buddy Allocations — {selectedDay}</h2>
                <p className="text-xs text-slate-400 mt-0.5">Workload balanced across present clinicians</p>
              </div>
              <div className="flex items-center gap-2">
                {helpers?.reloadData && (
                  <button
                    onClick={async () => { setRefreshing(true); try { await helpers.reloadData(); } finally { setRefreshing(false); } }}
                    disabled={refreshing}
                    title="Load the latest saved staff, absences and cover, and rebuild the next 4 weeks if anything changed"
                    className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
                    style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)', opacity: refreshing ? 0.6 : 1, cursor: refreshing ? 'wait' : 'pointer' }}
                  >{refreshing ? 'Refreshing...' : '↻ Refresh'}</button>
                )}
                {canEdit && hasAllocations && <button onClick={handleCopyDay} className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5" style={{background:'rgba(16,185,129,0.12)',border:'1px solid rgba(16,185,129,0.45)',color:'var(--link)'}}>Copy Day</button>}
                {/* Cover regenerates itself whenever anything that affects
                    it moves, and the window is filled on load - so there is
                    no routine reason to press anything. This stays only as
                    the escape hatch for a day that somehow has nothing. */}
                {canEdit && !hasAllocations && !isPastDate(getDateKey()) && presentClinicians.length > 0 && (
                  <button onClick={handleGenerate} className="px-3 py-1.5 rounded-lg text-xs font-medium" style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)', color: 'var(--g-text-hi)' }}>Generate now</button>
                )}
              </div>
            </div>
            <div className="p-5">
            {!hasAllocations ? (
              <div className="py-5 px-4 rounded-lg" style={{ border: '1px dashed var(--g-border-2)' }}>
                <div className="text-sm font-medium" style={{ color: 'var(--g-text-hi)' }}>Nothing allocated{selectedDay ? ` for ${selectedDay}` : ''} yet.</div>
                <div className="text-xs mt-1" style={{ color: 'var(--meta)' }}>
                  {presentClinicians.length > 0 && !isPastDate(getDateKey())
                    ? 'Cover fills in on its own once attendance is set. Generate now forces it if the day stays empty.'
                    : 'Set who is in above and cover will be allocated.'}
                </div>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto"><table className="w-full min-w-[500px]">
                    <thead>
                      <tr style={{borderBottom:"1px solid var(--g-border)"}}>
                        <th className="text-left py-2.5 px-4 text-xs font-medium text-slate-400 uppercase tracking-wide">Covering</th>
                        <th className="text-left py-2.5 px-4 text-xs font-medium text-slate-400 uppercase tracking-wide"><span className="text-red-400">File & Action</span><span className="text-slate-400 font-normal ml-1">(absent)</span></th>
                        <th className="text-left py-2.5 px-4 text-xs font-medium text-slate-400 uppercase tracking-wide"><span className="text-amber-400">View Only</span><span className="text-slate-400 font-normal ml-1">(day off)</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        // Filter to clinicians who are actually in the buddy
                        // system. Without this filter, anyone present in the
                        // rota shows up in the allocations table as a
                        // "Covering" row, including registrars/ANPs/anyone
                        // with buddyCover=false — even though they're
                        // (correctly) absent from the top mini grid which
                        // uses cliniciansList.
                        //
                        // Reclassification: the saved allocation captures who's
                        // assigned to cover whom (which is the bit we actually
                        // want to preserve), but its absent/dayOff split can
                        // go stale. Specifically: if a clinician was a
                        // regular day-off person at generation time and has
                        // since picked up an adjacent planned absence, the
                        // computeDayStatus upgrade logic moves them from
                        // dayOff to absent. The top mini grid uses live
                        // status and shows them red, but the saved
                        // allocation still has them in dayOffAllocations →
                        // bottom table shows them in the View Only column.
                        //
                        // Walk each person who was assigned (whether to the
                        // absent or dayOff column originally) and recheck
                        // their current status. People now present don't
                        // need cover at all and disappear from both
                        // columns; people now absent move into the File &
                        // Action column; people still on a day-off stay in
                        // View Only. Top and bottom now always agree.
                        const buddyIds = new Set(cliniciansList.map(c => c.id));
                        const rows = presentIds.filter(id => buddyIds.has(id)).map(id => {
                          const c = getClinicianById(id);
                          const t = groupedAllocations[id] || { absent: [], dayOff: [] };
                          const reclassified = { absent: [], dayOff: [] };
                          const allAssigned = [...(t.absent || []), ...(t.dayOff || [])];
                          for (const aid of allAssigned) {
                            if (!buddyIds.has(aid)) continue;
                            const liveStatus = getClinicianStatus(aid, selectedDay);
                            if (liveStatus === 'absent') reclassified.absent.push(aid);
                            else if (liveStatus === 'dayoff') reclassified.dayOff.push(aid);
                            // status === 'present' → don't render at all
                          }
                          return c ? { id, clinician: c, tasks: reclassified, canCover: c.canProvideCover !== false, hasAllocs: reclassified.absent.length > 0 || reclassified.dayOff.length > 0 } : null;
                        }).filter(Boolean);
                        rows.sort((a, b) => { if (a.canCover && !b.canCover) return -1; if (!a.canCover && b.canCover) return 1; if (a.canCover && b.canCover) { if (a.hasAllocs && !b.hasAllocs) return -1; if (!a.hasAllocs && b.hasAllocs) return 1; } return 0; });
                        return rows.map(({ clinician, tasks, canCover }) => {
                          // Build a set of (absent person id) → override info
                          // for this coverer's badges, so we can mark overridden
                          // ones visually + show the reason on hover.
                          const overrideByAbsentId = {};
                          for (const ov of (currentAlloc?.manualOverrides || [])) {
                            if (ov.toCovererId === clinician.id) {
                              overrideByAbsentId[ov.absentId] = ov;
                            }
                          }
                          const renderBadge = (id, type, bg) => {
                            const x = getClinicianById(id);
                            if (!x) return null;
                            const ov = overrideByAbsentId[id];
                            // Past days are read-only: you can't rewrite who
                            // covered whom on a day that has already happened.
                            const canReassign = canEdit && !isPastDate(getDateKey());
                            const title = ov
                              ? `Manual override: ${ov.reason} — reassigned from previous coverer`
                              : (canReassign ? 'Click to reassign' : '');
                            return (
                              <span
                                key={id}
                                onClick={canReassign ? () => setOverrideTarget({
                                  absentId: id,
                                  coverType: type,
                                  currentCovererId: clinician.id,
                                }) : undefined}
                                title={title}
                                className="inline-flex items-center justify-center rounded-md text-sm font-bold text-ink-max"
                                style={{
                                  padding: '4px 8px',
                                  background: bg,
                                  minWidth: 32,
                                  cursor: canReassign ? 'pointer' : 'default',
                                  border: ov ? '1.5px dashed var(--g-marker)' : 'none',
                                  position: 'relative',
                                }}
                              >
                                {x.initials}
                                {type === 'dayOff' && isCpdOn(data, id, getDateKey()) && <span style={{fontSize:'0.7em',fontWeight:600,opacity:0.75,marginLeft:3}}>CPD</span>}
                                {ov && (
                                  <span style={{
                                    position: 'absolute', top: -4, right: -4,
                                    width: 10, height: 10, borderRadius: '50%',
                                    background: '#a78bfa',
                                    border: '1.5px solid var(--g-surface)',
                                  }} />
                                )}
                              </span>
                            );
                          };
                          return (
                            <tr key={clinician.id} style={{borderBottom:"1px solid var(--g-tile)"}} className={!canCover ? "opacity-50" : ""}>
                              <td className="py-3 px-4"><div className="flex items-center gap-2.5"><div className="w-8 h-8 rounded-md flex items-center justify-center text-xs font-bold text-white flex-shrink-0" style={{background:"#10b981",fontFamily:"var(--font-heading)"}}>{clinician.initials}</div><div><div className="text-sm font-medium text-slate-200">{clinician.name}</div><div className="text-xs text-slate-400">{clinician.role}</div></div></div></td>
                              <td className="py-3 px-4">{tasks.absent.length > 0 ? <div className="flex flex-wrap gap-1">{tasks.absent.map(id => renderBadge(id, 'absent', '#ef4444'))}</div> : <span className="text-slate-400">—</span>}</td>
                              <td className="py-3 px-4">{tasks.dayOff.length > 0 ? <div className="flex flex-wrap gap-1">{tasks.dayOff.map(id => renderBadge(id, 'dayOff', '#f59e0b'))}</div> : <span className="text-slate-400">—</span>}</td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table></div>
                <div className="mt-4 pt-4 flex gap-6 text-xs text-slate-400" style={{borderTop:"1px solid var(--g-border)"}}>
                  <span><strong className="text-emerald-600">{presentClinicians.length}</strong> present</span>
                  <span><strong className="text-red-600">{absentClinicians.length}</strong> absent</span>
                  <span><strong className="text-amber-600">{dayOffClinicians.length}</strong> day off</span>
                </div>
              </>
            )}
            </div>
          </div>
        </>
      )}

      <ChangeHistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} changeLog={data.changeLog} canEdit={canEdit} onRevert={onRevertChange} />

      {overrideTarget && currentAlloc && (
        <BuddyOverrideModal
          open={true}
          onClose={() => setOverrideTarget(null)}
          dateKey={getDateKey()}
          allocationEntry={currentAlloc}
          absentClinicianId={overrideTarget.absentId}
          coverType={overrideTarget.coverType}
          currentCovererId={overrideTarget.currentCovererId}
          cliniciansList={ensureArray(data.clinicians)}
          onSave={async (newEntry, override) => {
            try {
              // Persist the new allocation entry via the bulk save path
              // — mutation 4 picks up changes to allocationHistory and
              // upserts buddy_allocations on the changed date.
              const dk = getDateKey();
              const newHistory = { ...(data.allocationHistory || {}), [dk]: newEntry };
              saveData({ ...data, allocationHistory: newHistory });

              // Audit trail — separate insert into audit_events. Direct
              // supabase call (the bulk endpoint doesn't surface this
              // table). Best-effort: if it fails we still keep the
              // allocation change, just log a warning since the user
              // already got the operational win.
              const sb = supabaseRef.current;
              if (sb) {
                const practiceId = data?._v4?.practiceId;
                const userId = data?._v4?.userId;
                if (practiceId) {
                  const { error: aErr } = await sb.from('audit_events').insert({
                    practice_id: practiceId,
                    user_id: userId || null,
                    event_type: 'buddy_allocations_edited',
                    description: `Manually reassigned ${override.type === 'dayOff' ? 'day-off' : 'absent'} cover`,
                    details: { date: dk, override },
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

      </div>

      {canEdit && (() => {
        // When the board matches EMIS — the usual case — a full sticky column
        // saying so is space spent on nothing (the noticeboard pattern). One
        // quiet line instead; the full panel returns when something needs
        // fixing or a wind-down is in progress.
        const clean = !!huddleData
          && suggestions.length === 0 && singleMismatches.length === 0
          && windDownAlerts.length === 0 && rotaSuggestions.length === 0
          && cliniciansListWithWindDown.length === 0;
        if (clean) return (
          <aside className="xl:w-[300px] xl:shrink-0">
            <div className="rounded-xl px-4 py-2.5 flex items-center gap-2" style={{ border: '1px solid rgba(52,211,153,0.3)', background: 'rgba(52,211,153,0.05)' }}>
              <span style={{ color: 'var(--c-green-2)' }}>&#10003;</span>
              <span className="text-body-sm" style={{ color: 'var(--g-text-hi)' }}>{dayStatus?.emisLed ? `Following EMIS${emis?.asOf ? ` \u00b7 upload of ${String(emis.asOf).replace(/-/g, ' ').replace(/ \d{4}$/, '')}` : ''}` : 'Beyond the EMIS upload \u00b7 using working days and TeamNet'}</span>
              {data?._v4?.practiceId && (
                <a href={`/v4/practice/${data._v4.practiceId}`} className="ml-auto text-caption" style={{ color: 'var(--accent-text)', textDecoration: 'none' }}>Edit working days &rarr;</a>
              )}
            </div>
          </aside>
        );
        return (
        <aside className="xl:w-[300px] xl:shrink-0 xl:sticky xl:top-4 space-y-3">
          <div className="rounded-xl p-4 bg-card border border-edge">
            <div className="text-body font-semibold text-hi mb-2">This week&apos;s inconsistencies</div>
              {data?._v4?.practiceId && (
                <a href={`/v4/practice/${data._v4.practiceId}`}
                  className="inline-block mb-2 text-caption font-medium"
                  style={{ color: 'var(--accent-text)', textDecoration: 'none' }}
                  title="Open the working days grid on the practice page - the three session rota that buddy cover runs on">
                  Edit working days &rarr;
                </a>
              )}
              {(() => {
                const active = cliniciansListWithWindDown;
                if (!active.length) return null;
                return (
                  <div className="mb-2 px-3 py-2 rounded-lg" style={{ background: 'rgba(100,116,139,0.12)', border: '1px solid rgba(100,116,139,0.3)' }}>
                    <div className="text-caption font-semibold text-mid mb-1">Wind-downs in progress</div>
                    {active.map((c) => (
                      <div key={c.id} className="text-caption text-mid leading-normal">
                        {c.name} - {c.windDown.type === 'sick' ? 'long term absence' : 'leaving'}, until {new Date(c.windDown.endDate + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                      </div>
                    ))}
                  </div>
                );
              })()}
            {!huddleData ? (
              <div className="text-meta text-mid">Upload the appointment CSV to check the board against EMIS.</div>
            ) : (suggestions.length === 0 && singleMismatches.length === 0 && windDownAlerts.length === 0 && rotaSuggestions.length === 0) ? (
              <div className="text-body-sm" style={{ color: 'var(--c-mint)' }}>✓ No inconsistencies — the board matches EMIS for this week&apos;s editable days.</div>
            ) : (
              <>
              {windDownAlerts.length > 0 && (
                <div className="flex flex-col gap-2 mb-2">
                  {windDownAlerts.map((a) => (
                    <div key={a.clinicianId} className="px-3 py-2.5 rounded-lg border" style={{ background: '#ef444418', borderColor: '#ef444460' }}>
                      <div className="text-body-sm font-semibold" style={{ color: 'var(--c-red)' }}>{a.name} - marked as left, but EMIS still shows sessions</div>
                      <div className="text-caption mt-0.5 leading-normal text-mid">
                        Someone who has left should not appear in EMIS at all, yet they have booked sessions on {a.days.join(', ')}. Something has gone wrong - either their EMIS rota was not removed, or the status was set in error.
                      </div>
                      <button onClick={() => undoWindDown(a.clinicianId)}
                        className="mt-2 px-2.5 py-1 rounded-md text-caption font-semibold"
                        style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)', color: 'var(--g-text-hi)' }}>
                        Undo Has left
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {rotaSuggestions.length > 0 && (
                <div className="flex flex-col gap-2 mb-2">
                  {rotaSuggestions.map((sug) => (
                    <div key={`${sug.clinicianId}-${sug.dayName}`} className="px-3 py-2.5 rounded-lg border" style={{ background: 'rgba(34,197,94,0.10)', borderColor: 'rgba(34,197,94,0.4)' }}>
                      <div className="text-body-sm font-semibold" style={{ color: 'var(--c-green)' }}>{sug.name} - {sug.dayName} looks like a working day</div>
                      <div className="text-caption mt-0.5 leading-normal text-mid">
                        EMIS shows booked sessions on {sug.hits} of the last {sug.weeks} {sug.dayName}s, but {sug.dayName} is not one of their working days.
                      </div>
                      <div className="flex gap-2 mt-2">
                        <button onClick={() => applyRotaSuggestion(sug)}
                          className="px-2.5 py-1 rounded-md text-caption font-semibold"
                          style={{ background: 'rgba(34,197,94,0.2)', border: '1px solid rgba(34,197,94,0.5)', color: 'var(--c-green)' }}>
                          Add {sug.dayName}
                        </button>
                        <button onClick={() => ignoreRotaSuggestion(sug)}
                          className="px-2.5 py-1 rounded-md text-caption font-semibold"
                          style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)', color: 'var(--g-text-mid)' }}>
                          Ignore
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {suggestions.length > 0 && (
                <div className="flex flex-col gap-2 mb-2">
                  {suggestions.map((g) => (
                    <div key={g.id} className="px-3 py-2.5 rounded-lg border" style={{ background: 'rgba(251,191,36,0.06)', borderColor: 'rgba(251,191,36,0.4)' }}>
                      <div className="text-body-sm font-semibold text-hi">{g.name}</div>
                      <div className="text-caption mt-0.5 leading-normal" style={{ color: 'var(--c-amber)' }}>
                        No booked EMIS sessions on any of their days this week ({g.days.join(', ')}).
                      </div>
                      <div className="text-caption text-mid mt-1 mb-2 leading-normal">
                        If they have left or are off long-term, set a status so their work keeps getting covered:
                      </div>
                      {transitionOpen?.id !== g.id && (
                        <div className="relative">
                          <button
                            onClick={() => setSuggestMenuOpen(suggestMenuOpen === g.id ? null : g.id)}
                            className="text-caption font-semibold px-3 py-1.5 rounded-lg cursor-pointer inline-flex items-center gap-1.5"
                            style={{ background: 'rgba(103,232,249,0.12)', color: 'var(--c-cyan)', border: '1px solid rgba(103,232,249,0.35)' }}
                          >Set status <span style={{ fontSize:11 }}>▾</span></button>
                          {suggestMenuOpen === g.id && (
                            <div className="mt-1.5 rounded-lg overflow-hidden border border-edge bg-card">
                              {Object.values(STATUS_TRANSITIONS).map((t) => (
                                <button
                                  key={t.key}
                                  onClick={() => {
                                    setSuggestMenuOpen(null);
                                    setTransitionOpen({ id: g.id, key: t.key });
                                    setTransitionWeeks(t.defaultWeeks);
                                  }}
                                  className="block w-full text-left px-3 py-2 text-caption cursor-pointer"
                                  style={{ color: 'var(--g-text-hi)', background: 'transparent', border: 'none', borderBottom: '1px solid var(--g-divider)' }}
                                >
                                  <span className="font-semibold block">{t.label}</span>
                                  <span className="block mt-0.5" style={{ color: 'var(--g-text-mid)' }}>{t.key === 'left_winddown' ? 'Covered while their work winds down, then removed' : 'Absent for an estimated period, auto-back when EMIS shows them'}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {transitionOpen?.id === g.id && STATUS_TRANSITIONS[transitionOpen.key] && (
                        <div className="px-3 py-2.5 rounded-lg bg-field border border-edge">
                          <div className="text-caption text-hi font-semibold mb-1.5">
                            {STATUS_TRANSITIONS[transitionOpen.key].label}: {g.name}
                          </div>
                          {(() => {
                            const t = STATUS_TRANSITIONS[transitionOpen.key];
                            const defIso = new Date(Date.now() + t.defaultWeeks * 7 * 86400000).toISOString().slice(0, 10);
                            const until = transitionUntil || defIso;
                            const untilPretty = new Date(until + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                            const weeksApprox = Math.max(1, Math.round((new Date(until + 'T12:00:00') - Date.now()) / (7 * 86400000)));
                            return (
                              <>
                                <label className="flex items-center gap-2 text-caption text-mid mb-2">
                                  Until:
                                  <input
                                    type="date"
                                    value={until}
                                    min={new Date().toISOString().slice(0, 10)}
                                    onChange={(e) => setTransitionUntil(e.target.value)}
                                    className="px-1.5 py-1 rounded-md bg-card border border-edge text-hi text-caption"
                                    style={{ colorScheme: 'dark' }}
                                  />
                                  <span style={{ color: 'var(--meta)' }}>(~{weeksApprox} wk{weeksApprox === 1 ? '' : 's'})</span>
                                </label>
                                <div className="text-caption text-mid mb-2 leading-normal">
                                  {t.describe(weeksApprox, untilPretty)}
                                </div>
                              </>
                            );
                          })()}
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => confirmTransition(g.id)}
                              className="text-caption font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                              style={{ background: 'rgba(16,185,129,0.15)', color: 'var(--c-mint)', border: '1px solid rgba(16,185,129,0.35)' }}
                            >Confirm</button>
                            <button
                              onClick={() => setTransitionOpen(null)}
                              className="text-caption font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                              style={{ background: 'rgba(148,163,184,0.1)', color: 'var(--g-text-mid)', border: '1px solid rgba(148,163,184,0.25)' }}
                            >Cancel</button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-col gap-2">
                {singleMismatches.map((m) => (
                  <div key={`${m.id}-${m.day}`} onMouseEnter={(ev) => (m.type === 'absentHasCSV' || m.type === 'leaveClash') && showSlotTip(ev, m)} onMouseLeave={() => setSlotTip(null)} className="px-3 py-2.5 rounded-lg bg-tile border" style={{ borderColor: 'rgba(251,191,36,0.35)' }}>
                    <div className="flex items-baseline gap-2">
                      <span className="text-body-sm font-semibold text-hi">{m.name}</span>
                      <span className="text-caption text-mid">{m.day}</span>
                    </div>
                    <div className="text-caption mt-0.5 mb-2" style={{ color: 'var(--c-amber)' }}>
                      {m.type === 'presentNoCSV' ? 'Marked present — EMIS has no sessions' : m.type === 'leaveClash' ? 'Shown as in — EMIS has sessions, but TeamNet has leave' : 'Marked absent — EMIS has sessions'}
                    </div>
                    <div className="flex gap-1.5 flex-wrap">
                      <button
                        onClick={() => togglePresence(m.id, m.day, 'present', { confirm: true })}
                        className="text-caption font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                        style={{ background: 'rgba(16,185,129,0.15)', color: 'var(--c-mint)', border: '1px solid rgba(16,185,129,0.35)' }}
                      >Present</button>
                      <button
                        onClick={() => togglePresence(m.id, m.day, 'absent', { confirm: true })}
                        className="text-caption font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                        style={{ background: 'rgba(239,68,68,0.12)', color: 'var(--c-red)', border: '1px solid rgba(239,68,68,0.3)' }}
                      >Absent</button>
                    </div>

                  </div>
                ))}
              </div>
              </>
            )}
            {decidedThisWeek.length > 0 && (
              <div className="mt-3 pt-3" style={{ borderTop: '1px solid var(--g-divider)' }}>
                <div className="text-caption font-semibold text-mid mb-2 uppercase tracking-wide">Decided this week</div>
                <div className="flex flex-col gap-1.5">
                  {decidedThisWeek.map((d, i) => (
                    <div key={`${d.id}-${d.day}-${i}`} className="px-3 py-2 rounded-lg bg-tile" style={{ opacity: 0.6 }}>
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="text-caption font-semibold text-hi">{d.name}</span>
                        <span className="text-caption text-mid">{d.day}</span>
                        <span className="text-caption font-semibold" style={{ color: d.to === 'present' ? 'var(--c-mint)' : d.to === 'absent' ? 'var(--c-red)' : 'var(--g-text-mid)' }}>
                          {d.to === 'present' ? 'Present' : d.to === 'absent' ? 'Absent' : 'Day off'}
                        </span>
                      </div>
                      <div className="text-caption text-mid mt-0.5">
                        {d.by || 'A colleague'}{d.at ? ` \u00b7 ${new Date(d.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
        );
      })()}
      </div>

      <StatusHoverTooltip hovered={hovered} explainStatus={explainStatus} getClinicianById={getClinicianById} />
    </div>
      {slotTip && (
        <div className="fixed z-50 pointer-events-none" style={{ left: slotTip.x, top: slotTip.y - 8, transform: 'translate(-50%, -100%)' }}>
          <div className="rounded-xl p-3 shadow-2xl text-left" style={{ background: '#1e293b', border: '1px solid rgba(255,255,255,0.16)', minWidth: 210, maxWidth: 280 }}>
            <div className="text-caption font-semibold text-hi">{slotTip.name} - {slotTip.day}</div>
            <div className="text-[11px] uppercase tracking-wide text-slate-400 mt-1 mb-0.5">EMIS appointments that day</div>
            {slotTip.lines.length === 0 && <div className="text-caption text-mid">None found</div>}
            {slotTip.lines.map((l) => <div key={l} className="text-caption text-slate-300 leading-normal">{l}</div>)}
          </div>
        </div>
      )}
    </div>
  );
}

// Styled, portaled hover tooltip that explains WHY a clinician shows as
// Present / Absent / Day off. Portaled to document.body so it is never
// clipped by the buddy card grid's overflow, and positioned from the
// hovered card's rect (placed below, or above if there is no room).
const STATUS_META = {
  present: { label: 'Present', colour: 'var(--c-green-2)', bg: 'rgba(16,185,129,0.18)', icon: '✓' },
  absent:  { label: 'Absent',  colour: 'var(--c-red-2)', bg: 'rgba(239,68,68,0.18)',  icon: '✗' },
  dayOff:  { label: 'Day off', colour: 'var(--c-amber-2)', bg: 'rgba(251,191,36,0.16)',  icon: '—' },
};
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
  const { status, lines } = explainStatus(c);
  const meta = STATUS_META[status] || STATUS_META.dayOff;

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
      ref={tipRef}
      style={{
        background: 'var(--surface-solid)', border: '1px solid var(--g-line)',
        borderRadius: 'var(--r-lg)', padding: '13px 15px',
        boxShadow: '0 20px 50px -14px rgba(0,0,0,0.7)',
        animation: 'shtIn 0.16s ease-out',
      }}
    >
      <style>{`@keyframes shtIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }`}</style>
      <div className="flex items-center gap-2 mb-2">
        <span style={{ fontWeight: 600, color: 'var(--g-text-pale)', fontSize: 14 }}>{c.name}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 'auto', padding: '2px 9px', borderRadius: 'var(--r-pill)', background: meta.bg, color: meta.colour, fontSize: 12, fontWeight: 600 }}>
          <span>{meta.icon}</span>{meta.label}
        </span>
      </div>
      {lines.map((l, i) => (
        <div key={i} style={{ fontSize: 13, color: i === 0 ? 'var(--g-text-hi)' : 'var(--g-text-mid)', lineHeight: 1.5, marginTop: i === 0 ? 0 : 6 }}>{l}</div>
      ))}
      <div style={{ fontSize: 11, color: 'var(--meta)', marginTop: 9 }}>{c.role}{c.initials ? ` · ${c.initials}` : ''}</div>
    </div>
    </div>
  );
  return createPortal(tip, document.body);
}
