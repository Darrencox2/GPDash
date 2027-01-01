// lib/status-transitions.js
//
// Clinician status transitions for the buddy system: structured ways to
// change someone's standing that go beyond a single-day present/absent
// toggle. Born from a real workflow (2026-06): when a clinician leaves,
// results and letters keep arriving for ~2 months, so "left" must mean
// "covered while their work drains, THEN removed" - not "vanished today".
//
// Design: each transition builds (a) a planned absence covering the period
// (the existing buddy engine then allocates cover automatically - no new
// status machinery) and (b) a windDown marker on the clinician that the
// sweep resolves later. Add new transitions to STATUS_TRANSITIONS; the
// panel UI and the sweep pick them up generically.
//
// IMPORTANT: wind-down absences carry source 'gpdash' so the TeamNet sync
// (which replaces only source:'teamnet' rows) leaves them alone.

import { DAYS, toLocalIso, toHuddleDateStr, matchesStaffMember, logEvent } from '@/lib/data';
import { getCliniciansForDate } from '@/lib/huddle';

const WEEK_MS = 7 * 86400000;

export const STATUS_TRANSITIONS = {
  left_winddown: {
    key: 'left_winddown',
    label: 'Has left',
    defaultWeeks: 8, // the usual run for results to stop arriving; the
                     // dialog takes an explicit date, this only seeds it
    describe: (weeks, endDate) =>
      `Covered by the buddy system for ${weeks} weeks (until ${endDate}), then automatically marked as left.`,
    reason: 'Leaving - wind down cover',
    windDownType: 'left',
  },
  long_term_sick: {
    key: 'long_term_sick',
    label: 'Long term absence',
    defaultWeeks: 4,
    describe: (weeks, endDate) =>
      `Marked absent for ${weeks} weeks (until ${endDate}). If EMIS shows booked sessions for them before then, they are automatically marked as back.`,
    reason: 'Long term absence',
    windDownType: 'sick',
  },
};

// Apply a transition. Returns a NEW data object ready for saveData.
export function applyTransition(data, clinicianId, transitionKey, { weeks, untilDate, startDate: startOverride, by } = {}) {
  const t = STATUS_TRANSITIONS[transitionKey];
  if (!t) throw new Error(`Unknown transition: ${transitionKey}`);
  const start = startOverride ? new Date(startOverride + 'T12:00:00') : new Date();
  // Dates first (Darren: "use dates rather than 6 weeks"). An explicit
  // untilDate wins; the weeks path survives for old callers and as the
  // fallback that seeds the date input's default.
  let end;
  if (untilDate) {
    end = new Date(untilDate + 'T12:00:00');
    if (!(end > start)) end = new Date(start.getTime() + WEEK_MS);
  } else {
    const w = Math.max(1, Math.min(52, Number(weeks) || t.defaultWeeks));
    end = new Date(start.getTime() + w * WEEK_MS);
  }
  const startDate = toLocalIso(start);
  const endDate = toLocalIso(end);

  const absence = {
    id: `winddown-${clinicianId}-${Date.now()}`,
    clinicianId,
    startDate,
    endDate,
    reason: t.reason,
    source: 'winddown', // survives TeamNet sync (which only owns source:'teamnet') and links undo/adjust after reload
  };

  const clinicians = (Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians || {})).map((c) =>
    c.id === clinicianId
      ? {
          ...c,
          windDown: {
            type: t.windDownType,
            startDate,
            endDate,
            setBy: by || null,
            setAt: new Date().toISOString(),
          },
        }
      : c
  );

  // Setting the same status again with new dates REPLACES the cover the
  // earlier one set up. It used to be left behind: Nicola was marked as
  // leaving on 1 January, then re-dated to 31 March, and the board went on
  // counting her away in January from a row nothing pointed at any more.
  // A different status is kept - someone on long term absence who then
  // leaves is still absent until the leaving date.
  const before = (Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians || {})).find((c) => c.id === clinicianId)?.windDown;
  const superseded = (a) => !!before && before.type === t.windDownType
    && a.clinicianId === clinicianId && a.startDate === before.startDate
    && (a.source === 'winddown' || String(a.id || '').startsWith('winddown-') || a.reason === t.reason);
  const next = {
    ...data,
    clinicians,
    plannedAbsences: [...(Array.isArray(data.plannedAbsences) ? data.plannedAbsences : []).filter((a) => !superseded(a)), absence],
  };
  return logEvent(next, 'staff', `${t.label} set for ${(clinicians.find((c) => c.id === clinicianId) || {}).name || clinicianId} - wind-down ${startDate} to ${endDate}${by ? ` (by ${by})` : ''}`);
}

// Sweep wind-downs on load. Returns { changed, data, events } where events
// are human-readable strings for toasts / audit.
//
//  - 'left' past its end date  -> clinician.status = 'left', marker cleared.
//  - 'sick' + EMIS shows booked sessions on any non-past day -> absence
//    truncated to end yesterday, marker cleared ("they are back").
export function sweepWindDowns(data, huddleData, { getDateKeyForDay } = {}) {
  const events = [];
  const dbUpdates = [];
  const todayIso = toLocalIso(new Date());
  let clinicians = Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians || {});
  let absences = Array.isArray(data.plannedAbsences) ? data.plannedAbsences : [];
  let changed = false;

  clinicians = clinicians.map((c) => {
    if (!c.windDown) return c;

    // 1. Leaver whose wind-down has completed
    if (c.windDown.type === 'left' && todayIso > c.windDown.endDate) {
      changed = true;
      events.push(`${c.name} marked as left - wind-down cover period complete`);
      dbUpdates.push({ clinicianId: c.id, fields: { status: 'left', wind_down: null } });
      return { ...c, status: 'left', windDown: null };
    }

    // 2. Long-term sick who EMIS says is back (booked sessions on any
    //    editable day this week)
    if (c.windDown.type === 'sick' && huddleData && typeof getDateKeyForDay === 'function') {
      for (const day of DAYS) {
        const dk = getDateKeyForDay(day);
        if (dk < todayIso) continue;
        const csv = getCliniciansForDate(huddleData, toHuddleDateStr(new Date(dk + 'T12:00:00')));
        if (csv.length && csv.some((name) => matchesStaffMember(name, c))) {
          changed = true;
          const yesterday = toLocalIso(new Date(Date.now() - 86400000));
          absences = absences.map((a) =>
            a.clinicianId === c.id && a.reason === STATUS_TRANSITIONS.long_term_sick.reason && a.endDate > yesterday
              ? { ...a, endDate: yesterday }
              : a
          );
          events.push(`${c.name} marked as back - EMIS shows booked sessions from ${day}`);
          dbUpdates.push({ clinicianId: c.id, fields: { wind_down: null } });
          return { ...c, windDown: null };
        }
      }
    }

    return c;
  });

  if (!changed) return { changed: false, data, events: [], dbUpdates: [] };
  return { changed: true, data: { ...data, clinicians, plannedAbsences: absences }, events , dbUpdates };
}


// Undo an active wind-down: clears the marker and removes the absence it
// created, restoring the clinician to their normal standing. Only valid
// while the marker is still present (after the sweep has flipped someone
// to status left, use the staff register to change status instead).
// Audited via the audit log.
export function undoTransition(data, clinicianId, { by } = {}) {
  const clinicians = (Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians || {})).map((c) => {
    if (c.id !== clinicianId || !c.windDown) return c;
    // Explicit null, not a dropped key: the save route only clears the
    // stored marker when the incoming clinician actually carries the field.
    // A leaver stays 'active' on the row throughout their wind-down, but the
    // loader reads one past its end date as 'left' - so undoing it must say
    // 'active' outright, or the save would write that derived 'left' down.
    return { ...c, windDown: null, ...(c.windDown.type === 'left' && c.status === 'left' ? { status: 'active' } : {}) };
  });
  const target = (Array.isArray(data.clinicians) ? data.clinicians : []).find((c) => c.id === clinicianId);
  // Three ways to recognise the absence this wind-down created: the id it
  // was given client-side, its provenance, or simply the span it covers.
  // The span is what rescues rows written before provenance persisted.
  const wd = (Array.isArray(data.clinicians) ? data.clinicians : []).find((c) => c.id === clinicianId)?.windDown || null;
  const absences = (Array.isArray(data.plannedAbsences) ? data.plannedAbsences : [])
    .filter((a) => !(
      (typeof a.id === 'string' && a.id.startsWith(`winddown-${clinicianId}-`))
      || (a.source === 'winddown' && a.clinicianId === clinicianId)
      || (wd && a.clinicianId === clinicianId && a.startDate === wd.startDate)
    ));
  const label = target?.windDown?.type === 'sick' ? 'Long-term sick' : 'Has left';
  const next = { ...data, clinicians, plannedAbsences: absences };
  return logEvent(next, 'staff', `${label} status UNDONE for ${target?.name || clinicianId} - wind-down cancelled and cover absence removed${by ? ` (by ${by})` : ''}`);
}

// Error detection: a clinician marked as LEFT should not be in EMIS at
// all (their rota is removed when they leave). If EMIS still shows booked
// sessions for them on any non-past day this week, something has gone
// wrong - either the EMIS rota was not removed, or the status was set in
// error. Returns [{ clinicianId, name, type, days: [dayName] }]. The
// buddy panel renders these as loud warning cards with an undo option.
export function getWindDownAlerts(data, huddleData, { getDateKeyForDay } = {}) {
  if (!huddleData || typeof getDateKeyForDay !== 'function') return [];
  const todayIso = toLocalIso(new Date());
  const clinicians = Array.isArray(data.clinicians) ? data.clinicians : [];
  const alerts = [];
  for (const c of clinicians) {
    if (c.windDown?.type !== 'left') continue;
    const days = [];
    for (const day of DAYS) {
      const dk = getDateKeyForDay(day);
      if (dk < todayIso) continue;
      const csv = getCliniciansForDate(huddleData, toHuddleDateStr(new Date(dk + 'T12:00:00')));
      if (csv.length && csv.some((name) => matchesStaffMember(name, c))) days.push(day);
    }
    if (days.length) alerts.push({ clinicianId: c.id, name: c.name, type: 'left', days });
  }
  return alerts;
}


// Adjust an active wind-down's end date (notice periods change in real
// life). Updates both the marker and the cover absence, audited - this
// keeps the trail honest instead of forcing an undo + re-set.
export function adjustTransition(data, clinicianId, newEndDate, { by } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newEndDate || '')) return data;
  const target = (Array.isArray(data.clinicians) ? data.clinicians : []).find((c) => c.id === clinicianId);
  if (!target?.windDown) return data;
  const oldEnd = target.windDown.endDate;
  const clinicians = data.clinicians.map((c) =>
    c.id === clinicianId
      ? {
          ...c,
          windDown: { ...c.windDown, endDate: newEndDate },
          // Extending a leaver whose cover had already run out (and so read
          // as 'left') brings them back into cover until the new date.
          ...(c.windDown.type === 'left' && c.status === 'left' && newEndDate >= toLocalIso(new Date()) ? { status: 'active' } : {}),
        }
      : c
  );
  const absences = (Array.isArray(data.plannedAbsences) ? data.plannedAbsences : []).map((a) =>
    ((typeof a.id === 'string' && a.id.startsWith(`winddown-${clinicianId}-`)) || (a.source === 'winddown' && a.clinicianId === clinicianId))
      ? { ...a, endDate: newEndDate }
      : a
  );
  const label = target.windDown.type === 'sick' ? 'Long-term sick' : 'Has left';
  const next = { ...data, clinicians, plannedAbsences: absences };
  return logEvent(next, 'staff', `${label} wind-down for ${target.name} adjusted: end date ${oldEnd} -> ${newEndDate}${by ? ` (by ${by})` : ''}`);
}
