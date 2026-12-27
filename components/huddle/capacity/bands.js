// Pure helpers for the capacity calendar: how a session and a demand figure
// are named, and the handful of figures the strip under the grid shows.
// Nothing here recalculates capacity; every input is a number the calendar
// has already worked out.
import { getHuddleCapacity } from '@/lib/huddle';
import { matchesStaffMember, toHuddleDateStr } from '@/lib/data';

// A session against its target. The cut-offs are the calendar's own and have
// not moved: 120% over, 90% on target, 80% tight, below that short.
export function sessionState(slots, target) {
  if (target <= 0) return 'none';
  const p = (slots / target) * 100;
  return p >= 120 ? 'over' : p >= 90 ? 'ok' : p >= 80 ? 'tight' : 'short';
}
export const STATE_FG = { over: 'var(--sl-over-fg)', ok: 'var(--sl-ok-fg)', tight: 'var(--sl-tight-fg)', short: 'var(--sl-short-fg)', none: 'var(--g-text-max)' };
export const STATE_FILL = { over: 'var(--sl-over)', ok: 'var(--sl-ok)', tight: 'var(--sl-tight)', short: 'var(--sl-short)', none: 'var(--g-text-mid)' };

// Predicted demand against a typical day of the same weekday. Demand does
// not compete with capacity for red, amber and green: it carries a
// direction, so a busy day reads as "more than usual" and the tiles stay the
// verdict on whether the practice can cope.
export function demandLevel(predicted, dowBaseline) {
  if (!predicted || !dowBaseline || dowBaseline <= 0) return { level: 'none', mark: '', label: '\u2013' };
  const ratio = predicted / dowBaseline;
  if (ratio <= 0.9) return { level: 'low', mark: '\u2193', label: 'Low' };
  if (ratio <= 1.1) return { level: 'normal', mark: '', label: 'Normal' };
  if (ratio <= 1.25) return { level: 'high', mark: '\u2191', label: 'High' };
  return { level: 'vhigh', mark: '\u2191\u2191', label: 'V.High' };
}
// How the chip is drawn for each level.
export function demandChipStyle(dc) {
  if (dc?.level === 'high' || dc?.level === 'vhigh') return { background: 'var(--sl-tight-soft)', color: 'var(--sl-tight-fg)', border: '1px solid transparent' };
  if (dc?.level === 'low') return { background: 'var(--sl-over-soft)', color: 'var(--sl-over-fg)', border: '1px solid transparent' };
  return { background: 'transparent', color: 'var(--g-text-soft)', border: '1px solid var(--sl-btn-bd)' };
}

// The first week from which every remaining week has no export data, or -1.
// Bank holidays do not count against a week: a week that is a bank holiday
// plus four unexported days is still unexported.
export function trailingBlankFrom(weeks) {
  let from = -1;
  for (let i = weeks.length - 1; i >= 0; i--) {
    const blank = weeks[i].days.every((d) => d.isBH || !d.hasData);
    if (!blank) break;
    from = i;
  }
  return from;
}
// The last day the export covers, as a Date, or null.
export function lastExportedDay(weeks) {
  let last = null;
  for (const wk of weeks) for (const d of wk.days) if (d.hasData) last = d.date;
  return last;
}

// Working days until the 1st and 10th free routine GP slot. This is the
// same count the Today page's "Routine GP wait times" card makes.
export function routineWait(huddleData, hs, routineOverrides, clinicians) {
  const gps = (clinicians || []).filter((c) => c.status !== 'left' && c.status !== 'administrative' && c.group === 'gp');
  if (!huddleData || gps.length === 0) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const byDay = [];
  let offset = 0;
  for (let i = 0; i < 60; i++) {
    const d = new Date(today); d.setDate(d.getDate() + i);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    offset++;
    const dateStr = toHuddleDateStr(d);
    if (!huddleData.dates?.includes(dateStr)) continue;
    const cap = getHuddleCapacity(huddleData, dateStr, hs, routineOverrides);
    let n = 0;
    for (const session of ['am', 'pm']) {
      for (const c of cap?.[session]?.byClinician || []) {
        if (gps.find((g) => matchesStaffMember(c.name, g))) n += c.available || 0;
      }
    }
    if (n > 0) byDay.push({ date: d, offset, count: n });
  }
  const find = (target) => {
    let sum = 0;
    for (const day of byDay) { sum += day.count; if (sum >= target) return { days: day.offset - 1, date: day.date }; }
    return null;
  };
  return { next: find(1), tenth: find(10) };
}

const DAY_PLURAL = { Monday: 'Mondays', Tuesday: 'Tuesdays', Wednesday: 'Wednesdays', Thursday: 'Thursdays', Friday: 'Fridays' };

// The figures for the strip under the grid, from the calendar's own weeks.
export function stripFigures(weeks) {
  // From today on: a session that has already happened cannot be fixed.
  const days = weeks.flatMap((w) => w.days).filter((d) => d.hasData && !d.isBH && !d.isPast);
  // Sessions below their urgent target: the ones the grid draws tight or
  // short. A session with no urgent slots on EMIS at all has not been built
  // yet, so it is neither counted nor judged, as on the grid.
  let judged = 0, below = 0;
  const byDow = {};
  for (const d of days) {
    for (const [s, t] of [[d.amS, d.amT], [d.pmS, d.pmT]]) {
      if (t <= 0 || s === 0) continue;
      judged += 1;
      const st = sessionState(s, t);
      if (st === 'tight' || st === 'short') { below += 1; byDow[d.dayName] = (byDow[d.dayName] || 0) + 1; }
    }
  }
  const ranked = Object.entries(byDow).sort((a, b) => b[1] - a[1]);
  const mostly = ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1]) && ranked[0][1] * 2 > below ? DAY_PLURAL[ranked[0][0]] : null;

  // The week furthest under its urgent target.
  let tightest = null;
  weeks.forEach((w, i) => {
    if (w.wT <= 0 || !w.days.some((d) => d.hasData && !d.isBH)) return;
    // Only days with an export count toward either side of the ratio.
    const have = w.days.filter((d) => d.hasData && !d.isBH);
    const slots = have.reduce((n, d) => n + d.amS + d.pmS, 0);
    const target = have.reduce((n, d) => n + d.amT + d.pmT, 0);
    if (target <= 0) return;
    const ratio = slots / target;
    if (!tightest || ratio < tightest.ratio) tightest = { index: i, ws: w.ws, slots, target, ratio, state: sessionState(slots, target) };
  });
  return { judged, below, mostly, tightest };
}
