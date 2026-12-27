// lib/emis-attendance.js
//
// Who EMIS says is working, per date. Built once from the uploaded
// appointment report and handed to computeDayStatus (lib/data.js), so
// Buddy cover, Briefing and the public buddy page all read attendance
// from the same place.
//
// The result is plain data so it can cross the public API boundary:
//   { asOf, known: [clinicianId], byDate: { 'YYYY-MM-DD': [clinicianId] } }
//
// byDate holds only dates the report genuinely COVERS. A date is covered
// when at least two buddy-cover clinicians have sessions on it (one, if
// only one has a diary at all). That keeps out bank holidays, where a
// lone extended-hours clinician would otherwise mark everyone else as
// out, and the far end of the report where diaries are not built yet.
//
// known holds the people who have an EMIS diary: anyone with a session
// on any date from six weeks ago onwards. Someone with no diary is not
// "out every day" - they stay on their working pattern.

import { getCliniciansForDate, parseHuddleDateStr } from './huddle';
import { matchesStaffMember, toLocalIso } from './data';

const KNOWN_WINDOW_DAYS = 42;

export function buildEmisAttendance(huddleData, clinicians, { today = new Date() } = {}) {
  if (!huddleData || !Array.isArray(huddleData.clinicians) || !huddleData.clinicians.length) return null;
  const staff = (Array.isArray(clinicians) ? clinicians : Object.values(clinicians || {}))
    .filter((c) => c && c.id && c.status !== 'left' && c.status !== 'administrative');
  if (!staff.length) return null;

  // EMIS name -> clinician id, matched once.
  const idOfName = {};
  for (const name of huddleData.clinicians) {
    const hit = staff.find((c) => matchesStaffMember(name, c));
    if (hit) idOfName[name] = hit.id;
  }

  const dateStrs = new Set(huddleData.dates || []);
  for (const store of [huddleData.dateData, huddleData.bookedData, huddleData.embargoedData]) {
    Object.keys(store || {}).forEach((k) => dateStrs.add(k));
  }

  const buddyIds = new Set(staff.filter((c) => c.buddyCover).map((c) => c.id));
  const cutoff = new Date(today); cutoff.setHours(0, 0, 0, 0); cutoff.setDate(cutoff.getDate() - KNOWN_WINDOW_DAYS);
  const cutoffKey = toLocalIso(cutoff);

  const raw = {};
  const known = new Set();
  for (const ds of dateStrs) {
    const d = parseHuddleDateStr(ds);
    if (!d || Number.isNaN(d.getTime())) continue;
    const dk = toLocalIso(d);
    const ids = new Set();
    for (const name of getCliniciansForDate(huddleData, ds)) {
      const id = idOfName[name];
      if (id) ids.add(id);
    }
    if (!ids.size) continue;
    raw[dk] = [...ids];
    if (dk >= cutoffKey) ids.forEach((id) => known.add(id));
  }

  const knownBuddy = [...known].filter((id) => buddyIds.has(id)).length;
  const need = Math.min(2, knownBuddy);
  const byDate = {};
  if (need > 0) {
    for (const [dk, ids] of Object.entries(raw)) {
      if (ids.filter((id) => buddyIds.has(id)).length >= need) byDate[dk] = ids;
    }
  }
  if (!Object.keys(byDate).length) return null;
  return { asOf: huddleData.reportDate || null, known: [...known], byDate };
}

// The part of an attendance object between two date keys, for sending to
// the public buddy page.
export function sliceEmisAttendance(emis, fromKey, toKey) {
  if (!emis) return null;
  const byDate = {};
  for (const [dk, ids] of Object.entries(emis.byDate || {})) {
    if (dk >= fromKey && dk <= toKey) byDate[dk] = ids;
  }
  return { asOf: emis.asOf || null, known: emis.known || [], byDate };
}

// A short stable string of the attendance for the dates cover is
// generated for, so the dashboard can tell when a new upload changes it.
export function emisFingerprint(emis, fromKey, toKey) {
  const s = sliceEmisAttendance(emis, fromKey, toKey);
  if (!s) return '';
  const days = Object.keys(s.byDate).sort().map((dk) => [dk, [...s.byDate[dk]].sort()]);
  return JSON.stringify([days, [...s.known].sort()]);
}
