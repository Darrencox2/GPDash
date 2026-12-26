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

export const HEADLINE_INK = {
  short: 'var(--state-short)', tight: 'var(--state-tight)', ok: 'var(--state-ok)', over: 'var(--state-over)', none: 'var(--g-text-faint)',
};
