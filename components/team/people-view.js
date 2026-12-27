// What the People page reads off the data it is handed. Pure: nothing here
// saves, and nothing recalculates capacity. Sessions are counted the way
// lib/staff-plan counts them (a session in = 1, a half = 0.5).
import { matchesStaffMember, allRoles } from '@/lib/data';
import { locationMatchesSite } from '@/lib/site-staffing';
import { totalsByMonth } from '@/lib/staff-plan';

// Staff changes reads this on arrival, opens its planned-person dialog and
// offers the way back to People.
export const ADD_PERSON_FLAG = 'gpdash-staff-add-person';

export const WEEK = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday']];
const LONG_TERM = /long[ -]?term|wind[ -]?down/i;

const asList = (x) => (Array.isArray(x) ? x : Object.values(x || {}));
const tri = (v) => (v === 'in' ? 'in' : v === 'half' ? 'half' : 'off');

// One week as five days of { am, pm, eve }. `pattern` is a working_patterns
// row (short keys), `detail` the payload's sessionRotaDetail (long keys).
export function weekOf(pattern, detail) {
  return WEEK.map(([short, long]) => {
    const d = pattern?.[short] || pattern?.[long] || detail?.[long] || detail?.[short] || {};
    return { am: tri(d.am), pm: tri(d.pm), eve: tri(d.eve) };
  });
}
export function sessionsIn(week) {
  let n = 0;
  for (const d of week) for (const k of ['am', 'pm', 'eve']) n += d[k] === 'in' ? 1 : d[k] === 'half' ? 0.5 : 0;
  return n;
}

// Sessions a week now: the figure the headline gives, and the same one
// Staff changes opens on. It is the working patterns of everyone active,
// run through the changes recorded for this month by the same walk Staff
// changes uses (lib/staff-plan totalsByMonth): someone on recorded leave or
// already gone counts nothing, a planned starter who has joined counts
// theirs. `rows` are the People rows ({ id, name, status, sessions }).
// Returns the figure, the plain sum of the patterns, and who makes up the
// difference, so the page can say why the two are not the same number.
export function sessionsNow(rows, plan, today) {
  const real = (rows || []).filter((r) => r.status === 'active' && r.sessions > 0)
    .map((r) => ({ id: r.id, name: r.name, sessions: r.sessions, kind: 'real' }));
  const planned = (plan?.plannedPeople || []).map((p) => ({ ...p, kind: 'planned', sessions: 0 }));
  const mk = String(today).slice(0, 7);
  const { perPerson, totals } = totalsByMonth([...real, ...planned], plan?.events || [], [mk], { today });
  const less = []; const more = [];
  for (const p of [...real, ...planned]) {
    const d = (perPerson[p.id]?.[mk] ?? p.sessions) - p.sessions;
    if (d < 0) less.push({ name: p.name, n: -d });
    else if (d > 0) more.push({ name: p.name, n: d });
  }
  return { now: totals[mk] ?? 0, patterns: real.reduce((n, p) => n + p.sessions, 0), less, more };
}

// Where each person usually works: the site EMIS has them booked at most
// often in the uploaded report. Nobody types a site against a person, so
// someone who is not in the report has none.
export function usualSites(data, clinicians, sites) {
  const out = {};
  const hd = data?.huddleCsvData;
  const names = Array.isArray(hd?.clinicians) ? hd.clinicians : [];
  if (names.length && hd.locationData) {
    const tally = {};
    for (const day of Object.values(hd.locationData)) {
      for (const [idx, loc] of Object.entries(day || {})) {
        const t = (tally[idx] = tally[idx] || {});
        if (typeof loc === 'string') t[loc] = (t[loc] || 0) + 1;
        else for (const [l, n] of Object.entries(loc || {})) t[l] = (t[l] || 0) + (Number(n) || 0);
      }
    }
    names.forEach((csvName, idx) => {
      const top = Object.entries(tally[idx] || {}).sort((a, b) => b[1] - a[1])[0];
      if (!top) return;
      const who = clinicians.find((c) => matchesStaffMember(csvName, c));
      if (!who || out[who.id]) return;
      out[who.id] = (sites || []).find((s) => locationMatchesSite(top[0], s.name))?.name || top[0];
    });
  }
  // A row that already carries a site keeps it.
  for (const c of asList(data?.clinicians)) if (c.site && !out[c.id]) out[c.id] = c.site;
  return out;
}

const fmtDay = (iso) => {
  const d = new Date(`${iso}T12:00:00`);
  return isNaN(d) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
export { fmtDay };

// The status chip for one person today.
//   away: 'long' (long-term absence or wound down), 'day' (away today), null
export function statusOf(c, { windDown, absences, events, today }) {
  if (c.status === 'left') return { label: 'Left', tone: 'mute', away: null };
  if (c.status === 'administrative') return { label: 'Administrative', tone: 'mute', away: null, title: 'Not part of the clinical rota' };
  if (windDown?.type === 'sick') return { label: 'Long-term absence', tone: 'short', away: 'long', title: windDown.endDate ? `Buddy cover runs to ${fmtDay(windDown.endDate)}` : undefined };
  if (windDown?.type === 'left') {
    if (windDown.startDate && windDown.startDate > today) return { label: `Leaves ${fmtDay(windDown.startDate)}`, tone: 'tight', away: null };
    return { label: 'Left, cover running', tone: 'short', away: 'long', title: windDown.endDate ? `Results are covered to ${fmtDay(windDown.endDate)}` : undefined };
  }
  const mine = absences.filter((a) => a.clinicianId === c.id && a.startDate <= today && a.endDate >= today);
  const long = mine.find((a) => LONG_TERM.test(a.reason || ''));
  if (long) return { label: 'Long-term absence', tone: 'short', away: 'long', title: `To ${fmtDay(long.endDate)}` };
  const myEvents = events.filter((e) => e.personRef === c.id);
  const tempNow = myEvents.find((e) => e.type === 'temp_leave' && e.startDate && e.endDate && e.startDate <= today && e.endDate >= today);
  if (tempNow) return { label: `Away to ${fmtDay(tempNow.endDate)}`, tone: 'short', away: 'long', title: tempNow.reason || undefined };
  if (mine.length) {
    const a = mine.reduce((x, y) => (y.endDate > x.endDate ? y : x), mine[0]);
    const word = /leave|holiday/i.test(a.reason || '') ? 'Leave' : 'Away';
    return { label: a.endDate === today ? `${word} today` : `${word} to ${fmtDay(a.endDate)}`, tone: 'tight', away: 'day', title: a.reason || undefined };
  }
  const leaving = myEvents.filter((e) => e.type === 'leave' && (e.endDate || e.startDate) && (e.endDate || e.startDate) >= today)
    .sort((x, y) => (x.endDate || x.startDate).localeCompare(y.endDate || y.startDate))[0];
  if (leaving) return { label: `Leaves ${fmtDay(leaving.endDate || leaving.startDate)}`, tone: 'tight', away: null };
  return { label: 'Working', tone: 'mute', away: null };
}

// What is about to change, soonest first: the staff changes still to come,
// and the long absences on Buddy cover that no staff change accounts for.
export function changesComing(data, { today, nameOf, sessionsOf, siteOf }) {
  const events = data?.staffPlan?.events || [];
  const out = [];
  const at = (id) => {
    const n = sessionsOf(id); const s = siteOf(id);
    return n ? `${n} ${n === 1 ? 'session' : 'sessions'}${s ? ` at ${s}` : ''}` : (s || '');
  };
  for (const e of events) {
    const who = nameOf(e.personRef);
    const start = e.startDate || `${e.month}-01`;
    if (e.type === 'join' && start >= today) {
      out.push({ key: `${e.id}-j`, date: start, title: `${who} starts`, sub: e.sessions != null ? `${e.sessions} sessions a week` : 'On their rota sessions' });
    } else if (e.type === 'leave' && (e.endDate || start) >= today) {
      out.push({ key: `${e.id}-l`, date: e.endDate || start, title: `${who} leaves`, sub: at(e.personRef) || 'Last working day' });
    } else if (e.type === 'change' && start >= today) {
      const from = e.fromSessions;
      const dir = from == null || from === e.sessions ? 'Changes' : e.sessions > from ? 'Up' : 'Down';
      out.push({ key: `${e.id}-c`, date: start, title: `${who} changes sessions`, sub: from != null ? `${dir} from ${from} to ${e.sessions} sessions` : `To ${e.sessions} sessions a week` });
    } else if (e.type === 'temp_leave') {
      const reason = e.reason ? `${e.reason.charAt(0).toUpperCase()}${e.reason.slice(1)}` : 'Away';
      if (start >= today) out.push({ key: `${e.id}-a`, date: start, title: `${who} goes on leave`, sub: e.endDate ? `${reason}, to ${fmtDay(e.endDate)}` : reason });
      if (e.endDate && e.endDate >= today) {
        const n = sessionsOf(e.personRef); const s = siteOf(e.personRef);
        out.push({ key: `${e.id}-r`, date: e.endDate, title: `${who} is due back`, sub: n ? `${n} ${n === 1 ? 'session' : 'sessions'} back${s ? ` at ${s}` : ''}, ${reason.toLowerCase()} ends` : `${reason} ends` });
      }
    }
  }
  const claimed = new Set(events.filter((e) => e.absenceStart || e.absenceId).map((e) => `${e.personRef}|${e.absenceStart || e.startDate || `${e.month}-01`}`));
  const seen = new Set();
  for (const a of asList(data?.plannedAbsences)) {
    if (!LONG_TERM.test(a.reason || '') || !(a.endDate >= today) || claimed.has(`${a.clinicianId}|${a.startDate}`)) continue;
    const k = `${a.clinicianId}|${a.startDate}|${a.endDate}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ key: `b-${k}`, date: a.endDate, title: `${nameOf(a.clinicianId)}, cover ends`, sub: `${a.reason || 'Long absence'} on Buddy cover` });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}

// Site first (in the practice's own order), then seniority, then name.
export function sortPeople(rows, sites) {
  const siteOrder = Object.fromEntries((sites || []).map((s, i) => [s.name, i]));
  const roleOrder = Object.fromEntries(allRoles().map((r, i) => [r, i]));
  const rank = (r) => (r.status === 'active' ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b)
    || (siteOrder[a.site] ?? 99) - (siteOrder[b.site] ?? 99)
    || (roleOrder[a.role] ?? 99) - (roleOrder[b.role] ?? 99)
    || String(a.name || '').localeCompare(String(b.name || '')));
}
