// The one-sentence answer at the top of a page.
//
// Each page opens with the conclusion a manager would otherwise have to
// work out from the cards beneath it. These are pure functions over the
// same numbers the cards show, so the sentence can never disagree with
// the page: nothing here recalculates capacity.
import { getBand } from './huddle.js';

const ORDER = { Short: 0, Tight: 1, Good: 2, Over: 3 };
const STATE = { Short: 'short', Tight: 'tight', Good: 'ok', Over: 'over' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Urgent on-the-day capacity against the day's target, both sessions.
// Inputs are the totals the two session panels on Today already show.
export function todayHeadline({ urgentAm = 0, urgentPm = 0, expectedAm = 0, expectedPm = 0 } = {}) {
  const total = urgentAm + urgentPm;
  const target = expectedAm + expectedPm;
  if (target <= 0) {
    return { state: 'none', title: `${plural(total, 'urgent slot', 'urgent slots')} today.`, detail: 'No urgent target is set for this day, so there is nothing to judge it against.' };
  }
  const sessions = [
    { name: 'morning', slots: urgentAm, target: expectedAm },
    { name: 'afternoon', slots: urgentPm, target: expectedPm },
  ].filter((s) => s.target > 0).map((s) => ({ ...s, band: getBand(s.slots, s.target).label, gap: Math.max(0, s.target - s.slots) }));
  const worst = sessions.reduce((w, s) => (ORDER[s.band] < ORDER[w.band] ? s : w), sessions[0]);
  const gap = sessions.reduce((n, s) => n + s.gap, 0);
  const detail = sessions.map((s) => `${s.name === 'morning' ? 'AM' : 'PM'} ${s.slots} of ${s.target}`).join(' · ');
  const below = sessions.filter((s) => s.band === 'Short' || s.band === 'Tight');
  if (below.length > 0) {
    const word = worst.band === 'Short' ? 'Short' : 'Tight';
    // Name the session when only one of the two is the problem.
    const where = below.length === 1 && sessions.length === 2 ? ` ${below[0].name}` : ' day';
    return { state: STATE[worst.band], title: `${word}${where}. ${plural(gap, 'urgent slot', 'urgent slots')} short.`, detail };
  }
  if (sessions.every((s) => s.band === 'Over')) {
    return { state: 'over', title: `Over target. ${plural(total - target, 'urgent slot', 'urgent slots')} above.`, detail };
  }
  return { state: 'ok', title: `On target. ${plural(total, 'urgent slot', 'urgent slots')} against ${target}.`, detail };
}

// Buddy cover for one day. `allocations` maps an absent clinician to who
// covers them; `dayOffAllocations` does the same for a day off. `generated`
// is false when no cover has been worked out for the day yet; `past` says
// the day has gone by.
//
// One vocabulary, the same on the page beneath: people are "in" or "not in",
// and "not in" is either "away" (absent: cover files and actions their
// results) or "on a day off" (cover only views them). The total is never
// called "away", so it cannot be read as the absent count.
export function buddyHeadline({ absentIds = [], dayOffIds = [], allocations = {}, dayOffAllocations = {}, generated = true, closed = false, past = false } = {}) {
  if (closed) return { state: 'none', title: 'Closed.', detail: 'No cover is needed on a closed day.' };
  const notIn = absentIds.length + dayOffIds.length;
  const detail = notInBreakdown(absentIds.length, dayOffIds.length);
  if (notIn === 0) return { state: 'ok', title: 'Everyone is in.', detail: 'No cover is needed.' };
  // A day that has gone by with nothing saved is history, not a job to do.
  if (!generated) return past
    ? { state: 'none', title: `${notIn} not in. No cover was recorded.`, detail }
    : { state: 'tight', title: `${notIn} not in. Cover not worked out yet.`, detail };
  const uncovered = absentIds.filter((id) => !allocations[id]).length + dayOffIds.filter((id) => !dayOffAllocations[id]).length;
  if (uncovered > 0) return { state: 'short', title: `${notIn} not in, ${uncovered} without cover.`, detail };
  return { state: 'ok', title: `${notIn} not in, all covered.`, detail };
}
// "1 away · 2 on a day off": the split of the people who are not in.
export function notInBreakdown(away = 0, dayOff = 0) {
  const parts = [];
  if (away) parts.push(`${away} away`);
  if (dayOff) parts.push(`${dayOff} on a day off`);
  return parts.join(' \u00b7 ');
}

// The weeks on the capacity calendar. `days` are the calendar days from
// today on, each { label, urgent, target }; a day is short on the same rule
// the calendar uses for its Short list (under 80% of its urgent target).
export function capacityHeadline({ days = [], weeks = 6 } = {}) {
  const span = `the next ${plural(weeks, 'week', 'weeks')}`;
  const judged = days.filter((d) => d.target > 0);
  if (judged.length === 0) return { state: 'none', title: 'No urgent targets set.', detail: `Without a target there is nothing to judge ${span} against.` };
  const short = judged.filter((d) => d.urgent < d.target * 0.8);
  if (short.length === 0) return { state: 'ok', title: `No short days in ${span}.`, detail: `${plural(judged.length, 'day', 'days')} checked against the urgent target.` };
  return { state: 'short', title: `${plural(short.length, 'short day', 'short days')} in ${span}.`, detail: `First: ${short[0].label}.` };
}

// Staff changes: sessions a week now against the end of the view.
export function staffHeadline({ now = 0, end = 0, low = 0, endLabel = '', lowLabel = '', unit = 'sessions a week', nowWord = 'now' } = {}) {
  const delta = Math.round((end - now) * 10) / 10;
  const here = nowWord === 'now';
  const detail = low < now ? `Low point ${low} in ${lowLabel}.` : here ? 'It does not dip below where it is now.' : 'It does not dip below where it starts.';
  if (delta === 0) return { state: low < now ? 'tight' : 'ok', title: `${now} ${unit}${here ? '' : ` ${nowWord}`}, and the same by ${endLabel}.`, detail };
  return { state: delta < 0 || low < now ? 'tight' : 'ok', title: `${now} ${unit} ${nowWord}, ${end} by ${endLabel}.`, detail };
}

// Locum spend for one month. `toReview` is the queue of sessions that
// might be paid extras and have not been decided.
export function spendHeadline({ total = 0, locumSessions = 0, extras = 0, toReview = 0, monthLabel = '' } = {}) {
  const money = `\u00a3${(Number(total) || 0).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
  const parts = [plural(locumSessions, 'locum session', 'locum sessions'), plural(extras, 'confirmed extra', 'confirmed extras')];
  if (toReview > 0) parts.push(`${toReview} to review`);
  return { state: toReview > 0 ? 'tight' : 'none', title: `${money} in ${monthLabel}.`, detail: parts.join(' · ') };
}
