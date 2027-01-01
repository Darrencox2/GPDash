// Unit tests for lib/staff-plan.js — the timeline maths under Staff Changes.
import { test, expect } from '@playwright/test';
import { monthKey, addMonths, aprilStart, monthRange, derivePeople, sessionsByMonth, totalsByMonth, per1000ByMonth, planSummary, suggestedEventsFromWindDowns, monthEndDate, capacityTimeline, absenceCode, monthFraction, listSizeLookup, changeDeltas, signedSessions, startingSessions, sessionsOn, stampFromSessions, goalHistory, goalOn, withGoal, levelOn, roleOn, longLeaveFromAbsences, reconcileRegister } from '../../lib/staff-plan.js';

const P = { id: 'a', name: 'Dr A', sessions: 6, kind: 'real' };
const MONTHS = monthRange('2026-04', 13);

test.describe('month helpers', () => {
  test('april anchoring follows the financial year', () => {
    expect(aprilStart(new Date(2026, 8, 1))).toBe('2026-04');   // Sept -> this April
    expect(aprilStart(new Date(2026, 1, 1))).toBe('2025-04');   // Feb -> LAST April
    expect(aprilStart(new Date(2026, 3, 1))).toBe('2026-04');   // April itself
  });
  test('addMonths crosses year ends', () => {
    expect(addMonths('2026-11', 3)).toBe('2027-02');
    expect(addMonths('2026-04', 12)).toBe('2027-04');
  });
  test('monthEndDate lands on the real month end', () => {
    expect(monthEndDate('2026-11')).toBe('2026-11-30');
    expect(monthEndDate('2028-02')).toBe('2028-02-29');   // leap year
  });
});

test.describe('sessionsByMonth', () => {
  test('no events means a flat line at base sessions', () => {
    const s = sessionsByMonth(P, [], MONTHS);
    expect(s['2026-04']).toBe(6);
    expect(s['2027-04']).toBe(6);
  });
  test('a leave zeroes from its month onwards', () => {
    const s = sessionsByMonth(P, [{ personRef: 'a', type: 'leave', month: '2026-09' }], MONTHS);
    expect(s['2026-08']).toBe(6);
    expect(s['2026-09']).toBe(0);
    expect(s['2027-04']).toBe(0);
  });
  test('a change steps to the new value', () => {
    const s = sessionsByMonth(P, [{ personRef: 'a', type: 'change', month: '2027-01', sessions: 4 }], MONTHS);
    expect(s['2026-12']).toBe(6);
    expect(s['2027-01']).toBe(4);
  });
  test('temporary leave zeroes the span and restores after', () => {
    const s = sessionsByMonth(P, [{ personRef: 'a', type: 'temp_leave', month: '2026-11', toMonth: '2027-02' }], MONTHS);
    expect(s['2026-10']).toBe(6);
    expect(s['2026-11']).toBe(0);
    expect(s['2027-02']).toBe(0);
    expect(s['2027-03']).toBe(6);   // automatically back
  });
  test('a planned person is 0 until their join', () => {
    const loc = { id: 'x', name: 'Dr Locum', sessions: 0, kind: 'planned' };
    const s = sessionsByMonth(loc, [{ personRef: 'x', type: 'join', month: '2026-11', sessions: 4 }], MONTHS);
    expect(s['2026-10']).toBe(0);
    expect(s['2026-11']).toBe(4);
  });
  test('events for other people are ignored', () => {
    const s = sessionsByMonth(P, [{ personRef: 'zzz', type: 'leave', month: '2026-05' }], MONTHS);
    expect(s['2026-06']).toBe(6);
  });
});

test.describe('totals and summaries', () => {
  const B = { id: 'b', name: 'Dr B', sessions: 4, kind: 'real' };
  test('totals sum every person per month', () => {
    const { totals } = totalsByMonth([P, B], [{ personRef: 'a', type: 'leave', month: '2026-09' }], MONTHS);
    expect(totals['2026-08']).toBe(10);
    expect(totals['2026-09']).toBe(4);
  });
  test('planSummary finds the low point and end delta', () => {
    const { totals } = totalsByMonth([P, B], [{ personRef: 'a', type: 'temp_leave', month: '2026-11', toMonth: '2026-12' }], MONTHS);
    const sum = planSummary(totals, MONTHS, '2026-09');
    expect(sum.low).toBe(4);
    expect(sum.lowMk).toBe('2026-11');
    expect(sum.endDelta).toBe(0);
  });
});

test.describe('per-1000-patients', () => {
  test('uses the nearest earlier known list size, then the current one', () => {
    const totals = { '2026-04': 157, '2026-05': 157, '2026-06': 157 };
    const out = per1000ByMonth(totals, ['2026-04', '2026-05', '2026-06'], { '2026-05': 10000 }, 11515);
    expect(out['2026-04']).toBeCloseTo(13.6, 1);   // current size fallback
    expect(out['2026-05']).toBeCloseTo(15.7, 1);   // NHS-known month
    expect(out['2026-06']).toBeCloseTo(15.7, 1);   // carried forward
  });
  test('no list size at all yields null, never Infinity', () => {
    const out = per1000ByMonth({ '2026-04': 157 }, ['2026-04'], null, null);
    expect(out['2026-04']).toBe(null);
  });
});

test.describe('derivePeople', () => {
  test('counts in=1 and half=0.5 from the session rota detail', () => {
    const data = {
      clinicians: [{ id: 'a', name: 'Dr A', initials: 'DA', role: 'GP Partner', status: 'active' }],
      sessionRotaDetail: { a: { Monday: { am: 'in', pm: 'half' }, Tuesday: { am: 'in' } } },
    };
    const people = derivePeople(data);
    expect(people[0].sessions).toBe(2.5);
    expect(people[0].group).toBe('gp');
  });
  test('drops the inactive and the sessionless', () => {
    const data = {
      clinicians: [
        { id: 'a', name: 'A', status: 'left', role: 'GP' },
        { id: 'b', name: 'B', status: 'active', role: 'GP' },
      ],
      sessionRotaDetail: { a: { Monday: { am: 'in' } } },
    };
    expect(derivePeople(data)).toHaveLength(0);
  });
  test('withLeavers keeps a leaver who has a leaving date, and counts them only up to it', () => {
    const data = {
      clinicians: [
        { id: 'a', name: 'A', status: 'left', role: 'GP Registrar' },
        { id: 'c', name: 'C', status: 'left', role: 'GP' },
      ],
      sessionRotaDetail: { a: { Monday: { am: 'in', pm: 'in' } }, c: { Monday: { am: 'in' } } },
      staffPlan: { events: [{ id: 'l', type: 'leave', personRef: 'a', month: '2026-11', startDate: '2026-11-01', endDate: '2026-11-01' }] },
    };
    expect(derivePeople(data)).toHaveLength(0);
    const people = derivePeople(data, { withLeavers: true });
    // C has no leaving date, so nothing would ever take them off the total.
    expect(people.map((p) => p.id)).toEqual(['a']);
    expect(people[0].left).toBe(true);
    const { steps } = capacityTimeline(people, data.staffPlan.events, MONTHS, { today: '2027-01-04' });
    const at = (d) => { let v = steps[0]; for (const s of steps) if (s.date <= d) v = s; return v.value; };
    expect(at('2026-06-30')).toBe(2);
    expect(at('2026-11-01')).toBe(2);
    expect(at('2026-11-02')).toBe(0);
    expect(at('2027-01-04')).toBe(0);
  });
});

test.describe('wind-down bridge', () => {
  test('a leaving wind-down suggests a leave on the last working day, not at the end of the cover', () => {
    const people = [{ id: 'a', name: 'Dr A', sessions: 6, kind: 'real', windDown: { type: 'left', startDate: '2026-08-01', endDate: '2026-09-28' } }];
    const sugg = suggestedEventsFromWindDowns(people, []);
    expect(sugg[0]).toMatchObject({ type: 'leave', month: '2026-08', startDate: '2026-08-01', endDate: '2026-08-01' });
  });
  test('a sickness wind-down suggests a temp span', () => {
    const people = [{ id: 'a', name: 'Dr A', sessions: 6, kind: 'real', windDown: { type: 'sick', startDate: '2026-08-20', endDate: '2026-09-15' } }];
    const sugg = suggestedEventsFromWindDowns(people, []);
    expect(sugg[0]).toMatchObject({ type: 'temp_leave', month: '2026-08', toMonth: '2026-09' });
  });
  test('already-recorded events are not re-suggested', () => {
    const people = [{ id: 'a', name: 'Dr A', sessions: 6, kind: 'real', windDown: { type: 'left', endDate: '2026-09-28' } }];
    expect(suggestedEventsFromWindDowns(people, [{ personRef: 'a', type: 'leave', month: '2026-09' }])).toHaveLength(0);
  });
});

// ─── Day-level timeline (the chart) ───────────────────────────────────────
test.describe('capacityTimeline', () => {
  const PEOPLE = [
    { id: 'a', name: 'Ann Adams', initials: 'AA', sessions: 6, group: 'gp', kind: 'real' },
    { id: 'b', name: 'Bea Brown', initials: 'BB', sessions: 4, group: 'nursing', kind: 'real' },
  ];
  const flat = (t) => t.steps.map((s) => [s.date, s.value]);

  test('no events is a single step at the window start', () => {
    const t = capacityTimeline(PEOPLE, [], MONTHS);
    expect(flat(t)).toEqual([['2026-04-01', 10]]);
    expect(t.marks).toEqual([]);
  });

  test('temp leave starting mid-month steps on the day, not the 1st', () => {
    const ev = [{ id: 'e', personRef: 'a', type: 'temp_leave', month: '2026-08', toMonth: '2027-08',
                  startDate: '2026-08-28', endDate: '2027-08-28', reason: 'maternity' }];
    const t = capacityTimeline(PEOPLE, ev, MONTHS);
    expect(flat(t)).toEqual([['2026-04-01', 10], ['2026-08-28', 4]]);
    // 4 whole months in, then 27/31 of August
    expect(t.steps[1].x).toBeCloseTo(4 + 27 / 31, 5);
  });

  test('a mark carries the signed change and a short code, not the new total', () => {
    const ev = [
      { id: 'e1', personRef: 'a', type: 'change', month: '2026-06', startDate: '2026-06-15', sessions: 8 },
      { id: 'e2', personRef: 'b', type: 'temp_leave', month: '2026-09', toMonth: '2026-10',
        startDate: '2026-09-10', endDate: '2026-10-09', reason: 'long_term_sick' },
    ];
    const m = capacityTimeline(PEOPLE, ev, MONTHS).marks;
    expect(m.map((x) => [x.date, x.tag, x.code, x.delta])).toEqual([
      ['2026-06-15', 'AA', null, 2],      // 6 -> 8 reads as +2
      ['2026-09-10', 'BB', 'SICK', -4],
      ['2026-10-10', 'BB', 'BACK', 4],    // the return is a mark of its own
    ]);
  });

  test('a leaving date is the last day worked; a month-only leave keeps the monthly rule', () => {
    const dated = capacityTimeline(PEOPLE, [{ id: 'e', personRef: 'a', type: 'leave', month: '2026-07', endDate: '2026-07-20' }], MONTHS);
    expect(flat(dated)).toEqual([['2026-04-01', 10], ['2026-07-21', 4]]);
    const legacy = capacityTimeline(PEOPLE, [{ id: 'e', personRef: 'a', type: 'leave', month: '2026-07' }], MONTHS);
    expect(flat(legacy)).toEqual([['2026-04-01', 10], ['2026-07-01', 4]]);
  });

  test('a change to the sessions someone already works is not a step', () => {
    const t = capacityTimeline(PEOPLE, [{ id: 'e', personRef: 'a', type: 'change', month: '2026-06', startDate: '2026-06-04', sessions: 6 }], MONTHS);
    expect(flat(t)).toEqual([['2026-04-01', 10]]);
    expect(t.marks).toEqual([]);
  });

  test('planned people start at nothing and join on their date', () => {
    const people = [...PEOPLE, { id: 'p1', name: 'Peter', sessions: 0, group: 'gp', kind: 'planned' }];
    const t = capacityTimeline(people, [{ id: 'e', personRef: 'p1', type: 'join', month: '2026-09', startDate: '2026-09-07', sessions: 6 }], MONTHS);
    expect(flat(t)).toEqual([['2026-04-01', 10], ['2026-09-07', 16]]);
    expect(t.marks[0]).toMatchObject({ tag: 'Peter', code: 'JOIN', delta: 6 });
  });

  test('groups are split out, so a flat group reads as flat', () => {
    const ev = [{ id: 'e', personRef: 'a', type: 'leave', month: '2026-05' }];
    const t = capacityTimeline(PEOPLE, ev, MONTHS);
    expect(t.steps[1].byGroup).toEqual({ gp: 0, nursing: 4, hca: 0, other: 0 });
  });

  test('absenceCode turns the stored reasons into labels', () => {
    expect(absenceCode('maternity')).toBe('MAT');
    expect(absenceCode('long_term_sick')).toBe('SICK');
    expect(absenceCode('training')).toBe('TRG');
    expect(absenceCode('')).toBe('AWAY');
  });

  test('monthFraction places a date inside its own month band', () => {
    expect(monthFraction('2026-04-01', MONTHS)).toBe(0);
    expect(monthFraction('2026-04-16', MONTHS)).toBeCloseTo(0.5, 5);
    expect(monthFraction('2027-04-01', MONTHS)).toBe(12);
  });
});

// A recorded join means "not here before this" for anyone, not just for a
// planned placeholder. This is what makes linking a planned person to the
// real clinician safe: without it the starter reads as having worked all year.
test.describe('a join applies to real people too', () => {
  const REAL = { id: 'r', name: 'Peter Sandford', initials: 'PS', sessions: 6, group: 'gp', kind: 'real' };
  const JOIN = [{ id: 'j', personRef: 'r', type: 'join', month: '2026-09', startDate: '2026-09-01', sessions: 6 }];

  test('monthly walk: nothing before the join month', () => {
    const s = sessionsByMonth(REAL, JOIN, MONTHS);
    expect(s['2026-08']).toBe(0);
    expect(s['2026-09']).toBe(6);
    expect(s['2027-04']).toBe(6);
  });
  test('monthly walk: no join still means their full pattern all year', () => {
    const s = sessionsByMonth(REAL, [], MONTHS);
    expect(s['2026-04']).toBe(6);
  });
  test('day-level walk agrees, and steps on the join date', () => {
    const t = capacityTimeline([REAL], JOIN, MONTHS);
    expect(t.steps.map((s) => [s.date, s.value])).toEqual([['2026-04-01', 0], ['2026-09-01', 6]]);
    expect(t.marks[0]).toMatchObject({ tag: 'PS', code: 'JOIN', delta: 6 });
  });
});

// A linked planned person leaves behind a join with NO session count - the
// real clinician's rota is the truth from that date on.
test.describe('a join without a number means the rota sessions', () => {
  const REAL = { id: 'r', name: 'Peter Sandford', initials: 'PS', sessions: 6, group: 'gp', kind: 'real' };
  const JOIN = [{ id: 'j', personRef: 'r', type: 'join', month: '2026-09', startDate: '2026-09-01' }];

  test('monthly walk: zero before, rota sessions after', () => {
    const s = sessionsByMonth(REAL, JOIN, MONTHS);
    expect(s['2026-08']).toBe(0);
    expect(s['2026-09']).toBe(6);
  });
  test('day-level walk agrees', () => {
    const t = capacityTimeline([REAL], JOIN, MONTHS);
    expect(t.steps.map((s) => [s.date, s.value])).toEqual([['2026-04-01', 0], ['2026-09-01', 6]]);
  });
  test('a planned person still needs the number, so nothing changes for them', () => {
    const planned = { id: 'p', name: 'Posy', sessions: 0, group: 'gp', kind: 'planned' };
    const s = sessionsByMonth(planned, [{ id: 'j', personRef: 'p', type: 'join', month: '2026-09' }], MONTHS);
    expect(s['2026-09']).toBe(0);
  });
});

test.describe('wind-down suggestions claim their board absence', () => {
  test('a sickness suggestion carries the absence start date and exact span', () => {
    const people = [{ id: 'c1', name: 'Trudi', windDown: { type: 'sick', startDate: '2026-10-07', endDate: '2027-01-07' } }];
    const [sg] = suggestedEventsFromWindDowns(people, []);
    expect(sg).toMatchObject({ type: 'temp_leave', absenceStart: '2026-10-07', startDate: '2026-10-07', endDate: '2027-01-07' });
  });
  test('a leaving suggestion carries the absence start date', () => {
    const people = [{ id: 'c1', name: 'Alex', windDown: { type: 'left', startDate: '2026-08-10', endDate: '2026-09-28' } }];
    const [sg] = suggestedEventsFromWindDowns(people, []);
    expect(sg).toMatchObject({ type: 'leave', absenceStart: '2026-08-10' });
  });
});

test.describe('listSizeLookup', () => {
  test('carries the nearest earlier size forward, even from before the window', () => {
    const at = listSizeLookup({ '2026-01': 11400, '2026-04': 11515 }, 12000);
    expect(at('2026-03-15')).toBe(11400);   // pre-window publication still applies
    expect(at('2026-09-01')).toBe(11515);
    expect(at('2025-06-01')).toBe(12000);   // nothing earlier -> registered size
  });
  test('no sizes at all falls back to the registered size, or null', () => {
    expect(listSizeLookup(null, 9000)('2026-05-01')).toBe(9000);
    expect(listSizeLookup({}, null)('2026-05-01')).toBeNull();
  });
});

test.describe('changeDeltas — the grid says what moved', () => {
  const A = { id: 'a', name: 'Dr A', sessions: 6, kind: 'real' };
  test('a change reads against what came before it, not zero', () => {
    const evs = [
      { id: 'e1', personRef: 'a', type: 'change', month: '2026-07', sessions: 8 },
      { id: 'e2', personRef: 'a', type: 'change', month: '2026-10', sessions: 5 },
    ];
    const d = changeDeltas([A], evs);
    expect(d.e1).toBe(2);     // 6 -> 8
    expect(d.e2).toBe(-3);    // 8 -> 5
  });
  test('a joiner starts from nothing, and leaving gives it all back', () => {
    const evs = [
      { id: 'j', personRef: 'a', type: 'join', month: '2026-05', sessions: 4 },
      { id: 'c', personRef: 'a', type: 'change', month: '2026-08', sessions: 6 },
      { id: 'l', personRef: 'a', type: 'leave', month: '2026-11' },
    ];
    const d = changeDeltas([A], evs);
    expect(d.j).toBe(4);
    expect(d.c).toBe(2);
    expect(d.l).toBe(-6);
  });
  test('a real person with no recorded join is already at their rota sessions', () => {
    const d = changeDeltas([A], [{ id: 'l', personRef: 'a', type: 'leave', month: '2026-09' }]);
    expect(d.l).toBe(-6);
  });
  test('exact dates order the walk, not the month they fall in', () => {
    const evs = [
      { id: 'late', personRef: 'a', type: 'change', month: '2026-07', startDate: '2026-07-28', sessions: 4 },
      { id: 'early', personRef: 'a', type: 'change', month: '2026-07', startDate: '2026-07-02', sessions: 8 },
    ];
    const d = changeDeltas([A], evs);
    expect(d.early).toBe(2);    // 6 -> 8
    expect(d.late).toBe(-4);    // 8 -> 4
  });
  test('a change to the number already worked is no change at all', () => {
    const d = changeDeltas([A], [{ id: 'e', personRef: 'a', type: 'change', month: '2026-07', sessions: 6 }]);
    expect(d.e).toBe(0);
  });
  test('signedSessions signs it, with a real minus', () => {
    expect(signedSessions(2)).toBe('+2');
    expect(signedSessions(-1.5)).toBe('\u22121.5');
    expect(signedSessions(0)).toBe('\u00b10');
    expect(signedSessions(null)).toBe('');
  });
});

// ─── Today is the anchor ───────────────────────────────────────────────────
// The rota figure is what someone works TODAY. A change that has already
// happened is already in it, so the walk has to start from what the change
// recorded as its "from" - or the past is drawn at today's number and the
// change reads as nothing.
test.describe('the rota figure is anchored at today, not at the window start', () => {
  const J = { id: 'j', name: 'Justin', initials: 'JG', sessions: 6, group: 'gp', kind: 'real' };
  const TODAY = '2026-10-09';

  test('a past change from 4 to 6 draws 4 before it and 6 after', () => {
    const evs = [{ id: 'c', personRef: 'j', type: 'change', month: '2026-06', startDate: '2026-06-01', sessions: 6, fromSessions: 4 }];
    expect(startingSessions(J, evs, TODAY)).toBe(4);
    const s = sessionsByMonth(J, evs, MONTHS, { today: TODAY });
    expect([s['2026-04'], s['2026-05'], s['2026-06'], s['2026-10'], s['2027-04']]).toEqual([4, 4, 6, 6, 6]);
    expect(changeDeltas([J], evs, { today: TODAY }).c).toBe(2);
    const t = capacityTimeline([J], evs, MONTHS, { today: TODAY });
    expect(t.steps.map((x) => [x.date, x.value])).toEqual([['2026-04-01', 4], ['2026-06-01', 6]]);
    expect(t.marks[0]).toMatchObject({ tag: 'JG', delta: 2 });
  });

  test('a future change still walks forward from the rota figure', () => {
    const evs = [{ id: 'c', personRef: 'j', type: 'change', month: '2026-12', startDate: '2026-12-01', sessions: 4 }];
    const s = sessionsByMonth(J, evs, MONTHS, { today: TODAY });
    expect([s['2026-11'], s['2026-12']]).toEqual([6, 4]);
    expect(changeDeltas([J], evs, { today: TODAY }).c).toBe(-2);
  });

  test('once the rota has caught up with that change, the step is kept', () => {
    // January: the working pattern now says 4, and the change carries from 6.
    const later = { ...J, sessions: 4 };
    const evs = [{ id: 'c', personRef: 'j', type: 'change', month: '2026-12', startDate: '2026-12-01', sessions: 4, fromSessions: 6 }];
    const s = sessionsByMonth(later, evs, MONTHS, { today: '2027-01-15' });
    expect([s['2026-04'], s['2026-11'], s['2026-12'], s['2027-01']]).toEqual([6, 6, 4, 4]);
    expect(changeDeltas([later], evs, { today: '2027-01-15' }).c).toBe(-2);
  });

  test('a past change recorded without a from changes nothing, as before', () => {
    const later = { ...J, sessions: 4 };
    const evs = [{ id: 'c', personRef: 'j', type: 'change', month: '2026-12', startDate: '2026-12-01', sessions: 4 }];
    const s = sessionsByMonth(later, evs, MONTHS, { today: '2027-01-15' });
    expect([s['2026-04'], s['2027-01']]).toEqual([4, 4]);
    expect(changeDeltas([later], evs, { today: '2027-01-15' }).c).toBe(0);
  });

  test('several past changes chain back to the earliest from', () => {
    const now = { ...J, sessions: 5 };
    const evs = [
      { id: 'a', personRef: 'j', type: 'change', month: '2026-06', startDate: '2026-06-01', sessions: 6, fromSessions: 4 },
      { id: 'b', personRef: 'j', type: 'change', month: '2026-09', startDate: '2026-09-01', sessions: 5, fromSessions: 6 },
    ];
    expect(startingSessions(now, evs, TODAY)).toBe(4);
    const d = changeDeltas([now], evs, { today: TODAY });
    expect([d.a, d.b]).toEqual([2, -1]);
  });

  test('a change dated today counts as already in the rota', () => {
    const evs = [{ id: 'c', personRef: 'j', type: 'change', month: '2026-10', startDate: TODAY, sessions: 6, fromSessions: 4 }];
    expect(startingSessions(J, evs, TODAY)).toBe(4);
    expect(startingSessions(J, evs, '2026-10-08')).toBe(6);   // yesterday it was still to come
  });

  test('a recorded join still means nothing before it', () => {
    const evs = [
      { id: 'jn', personRef: 'j', type: 'join', month: '2026-05', startDate: '2026-05-01', sessions: 4 },
      { id: 'c', personRef: 'j', type: 'change', month: '2026-08', startDate: '2026-08-01', sessions: 6, fromSessions: 4 },
    ];
    expect(startingSessions(J, evs, TODAY)).toBe(0);
    const s = sessionsByMonth(J, evs, MONTHS, { today: TODAY });
    expect([s['2026-04'], s['2026-05'], s['2026-08']]).toEqual([0, 4, 6]);
  });

  test('sessionsOn says what a change on a date would change from', () => {
    const evs = [{ id: 'c', personRef: 'j', type: 'change', month: '2026-06', startDate: '2026-06-01', sessions: 6, fromSessions: 4 }];
    expect(sessionsOn(J, evs, '2026-05-15', { today: TODAY })).toBe(4);
    expect(sessionsOn(J, evs, '2026-06-01', { today: TODAY })).toBe(6);
    expect(sessionsOn(J, [], '2026-05-15', { today: TODAY })).toBe(6);
    const planned = { id: 'p', name: 'Posy', sessions: 0, group: 'gp', kind: 'planned' };
    expect(sessionsOn(planned, [{ id: 'jn', personRef: 'p', type: 'join', month: '2026-09', startDate: '2026-09-07', sessions: 2 }], '2026-10-01', { today: TODAY })).toBe(2);
  });

  test('stampFromSessions fills the from on future changes and on leaves, and never overwrites', () => {
    const evs = [
      { id: 'past', personRef: 'j', type: 'change', month: '2026-06', startDate: '2026-06-01', sessions: 6 },
      { id: 'future', personRef: 'j', type: 'change', month: '2026-12', startDate: '2026-12-01', sessions: 4 },
      { id: 'later', personRef: 'j', type: 'change', month: '2027-03', startDate: '2027-03-01', sessions: 5 },
      { id: 'kept', personRef: 'j', type: 'change', month: '2027-06', startDate: '2027-06-01', sessions: 8, fromSessions: 1 },
      { id: 'leave', personRef: 'j', type: 'leave', month: '2027-09', startDate: '2027-09-01' },
    ];
    const out = stampFromSessions([J], evs, TODAY);
    const by = Object.fromEntries(out.map((e) => [e.id, e.fromSessions]));
    expect(by.past).toBeUndefined();   // already happened: no guessing
    expect(by.future).toBe(6);         // from the rota today
    expect(by.later).toBe(4);          // from the change before it
    expect(by.kept).toBe(1);           // a typed from stands
    expect(by.leave).toBe(8);          // a leave remembers what they were working
    expect(out[0]).toBe(evs[0]);       // untouched events are the same objects
  });
});

test.describe('the sessions goal keeps its history', () => {
  const plan = { goals: [{ from: '2028-01-01', sessions: 76, note: 'List grew' }, { from: '2027-01-01', sessions: '72' }, { from: 'soon', sessions: 80 }, { from: '2027-06-01', sessions: 0 }] };
  test('reads goals in date order and drops the unusable', () => {
    expect(goalHistory(plan).map((g) => [g.from, g.sessions])).toEqual([['2027-01-01', 72], ['2028-01-01', 76]]);
    expect(goalHistory({})).toEqual([]);
  });
  test('each date is held to the goal in force then', () => {
    const g = goalHistory(plan);
    expect(goalOn(g, '2027-06-30').sessions).toBe(72);
    expect(goalOn(g, '2027-12-31').sessions).toBe(72);
    expect(goalOn(g, '2028-01-01').sessions).toBe(76);
    // Before the first goal there was no other goal to hold that time to.
    expect(goalOn(g, '2026-04-01').sessions).toBe(72);
    expect(goalOn([], '2027-01-01')).toBe(null);
  });
  test('a new date adds to the history, the same date corrects it', () => {
    const g = goalHistory(plan);
    expect(withGoal(g, { from: '2029-01-01', sessions: 80 }).map((x) => x.sessions)).toEqual([72, 76, 80]);
    expect(withGoal(g, { from: '2028-01-01', sessions: 78 }).map((x) => x.sessions)).toEqual([72, 78]);
  });
});

test.describe('history is kept, not rebuilt from today', () => {
  const TODAY = '2027-01-04';
  test('a leaver whose rota has been cleared still shows the months they worked', () => {
    const gone = { id: 'g', name: 'G', sessions: 0, kind: 'real', left: true };
    const evs = [{ id: 'l', personRef: 'g', type: 'leave', month: '2026-07', startDate: '2026-07-01', endDate: '2026-07-01', fromSessions: 6 }];
    expect(levelOn(gone, evs, '2026-06-30', { today: TODAY })).toBe(6);
    expect(levelOn(gone, evs, '2026-07-01', { today: TODAY })).toBe(6);
    expect(levelOn(gone, evs, '2026-07-02', { today: TODAY })).toBe(0);
    // And derivePeople keeps them, sessions or not, because they have a history.
    const data = { clinicians: [{ id: 'g', name: 'G', status: 'left', role: 'GP' }], sessionRotaDetail: {}, staffPlan: { events: evs } };
    expect(derivePeople(data, { withLeavers: true }).map((p) => p.id)).toEqual(['g']);
  });
  test('leaving and coming back keeps the first stint', () => {
    const p = { id: 'r', name: 'R', sessions: 4, kind: 'real' };
    const evs = [
      { id: 'l', personRef: 'r', type: 'leave', month: '2026-06', startDate: '2026-06-30', endDate: '2026-06-30', fromSessions: 6 },
      { id: 'j', personRef: 'r', type: 'join', month: '2026-11', startDate: '2026-11-01', sessions: 4 },
    ];
    expect(levelOn(p, evs, '2026-05-15', { today: TODAY })).toBe(6);
    expect(levelOn(p, evs, '2026-08-15', { today: TODAY })).toBe(0);
    expect(levelOn(p, evs, '2026-12-15', { today: TODAY })).toBe(4);
    expect(sessionsByMonth(p, evs, ['2026-05', '2026-08', '2026-12'], { today: TODAY })).toEqual({ '2026-05': 6, '2026-08': 0, '2026-12': 4 });
  });
  test('a change planned for after someone has left does not bring them back', () => {
    const p = { id: 'x', name: 'X', sessions: 6, kind: 'real' };
    const evs = [
      { id: 'c', personRef: 'x', type: 'change', month: '2027-03', startDate: '2027-03-01', sessions: 4 },
      { id: 'l', personRef: 'x', type: 'leave', month: '2027-02', startDate: '2027-02-12', endDate: '2027-02-12' },
    ];
    expect(levelOn(p, evs, '2027-02-12', { today: TODAY })).toBe(6);
    expect(levelOn(p, evs, '2027-02-13', { today: TODAY })).toBe(0);
    expect(levelOn(p, evs, '2027-04-01', { today: TODAY })).toBe(0);
    expect(changeDeltas([p], evs, { today: TODAY }).c).toBeUndefined();
  });
  test('the month figures are read off the same days as the chart', () => {
    const p = { id: 'x', name: 'X', sessions: 6, kind: 'real' };
    // Last day 29 Jan: still working on the 4th, gone by the end of the month.
    const leave = [{ id: 'l', personRef: 'x', type: 'leave', month: '2027-01', startDate: '2027-01-29', endDate: '2027-01-29' }];
    expect(sessionsByMonth(p, leave, ['2027-01', '2027-02'], { today: TODAY })).toEqual({ '2027-01': 6, '2027-02': 0 });
    expect(sessionsByMonth(p, leave, ['2027-01', '2027-02'], { today: '2027-03-01' })).toEqual({ '2027-01': 0, '2027-02': 0 });
    // Away 27 Nov to 2 Feb: back by the end of February, so February counts.
    const away = [{ id: 't', personRef: 'x', type: 'temp_leave', month: '2026-11', toMonth: '2027-02', startDate: '2026-11-27', endDate: '2027-02-02' }];
    expect(sessionsByMonth(p, away, ['2026-10', '2026-11', '2026-12', '2027-02'], { today: '2027-03-01' })).toEqual({ '2026-10': 6, '2026-11': 0, '2026-12': 0, '2027-02': 6 });
  });
  test('a role change is dated, and a role filter counts each month by the role held in it', () => {
    const p = { id: 'h', name: 'H', sessions: 6, kind: 'real', role: 'Salaried GP' };
    const evs = [{ id: 'r', personRef: 'h', type: 'role', month: '2026-12', startDate: '2026-12-01', role: 'Salaried GP', fromRole: 'GP Registrar' }];
    expect(roleOn(p, evs, '2026-06-30')).toBe('GP Registrar');
    expect(roleOn(p, evs, '2026-12-01')).toBe('Salaried GP');
    expect(levelOn(p, evs, '2026-06-30', { today: TODAY, roles: ['Salaried GP'] })).toBe(0);
    expect(levelOn(p, evs, '2026-12-15', { today: TODAY, roles: ['Salaried GP'] })).toBe(6);
    expect(levelOn(p, evs, '2026-06-30', { today: TODAY })).toBe(6);
    const { steps } = capacityTimeline([p], evs, MONTHS, { today: TODAY, roles: ['Salaried GP'] });
    expect(steps.map((s) => [s.date, s.value])).toEqual([['2026-04-01', 0], ['2026-12-01', 6]]);
  });
  test('long leave that is only in TeamNet counts as away, holidays do not', () => {
    const abs = [
      { clinicianId: 'a', startDate: '2027-01-10', endDate: '2027-04-10', reason: '[teamnet] SICKNESS', source: 'teamnet' },
      { clinicianId: 'a', startDate: '2027-06-01', endDate: '2027-07-15', reason: '[teamnet] HOLIDAY', source: 'teamnet' },
      { clinicianId: 'b', startDate: '2027-01-10', endDate: '2027-01-20', reason: '[teamnet] SICKNESS', source: 'teamnet' },
      { clinicianId: 'c', startDate: '2027-01-10', endDate: '2027-04-10', reason: 'Sickness' },
    ];
    const out = longLeaveFromAbsences(abs, []);
    expect(out.map((e) => [e.personRef, e.startDate, e.endDate, e.reason, e.virtual])).toEqual([['a', '2027-01-10', '2027-04-10', 'sickness', true]]);
    // Already recorded as a change for those dates: not counted twice.
    expect(longLeaveFromAbsences(abs, [{ personRef: 'a', type: 'temp_leave', month: '2027-01', startDate: '2027-01-05', endDate: '2027-03-01' }])).toEqual([]);
  });
});

test.describe('edits made in settings become dated changes', () => {
  const TODAY = '2027-01-04';
  const reg = (over = {}, rota = { a: 6, b: 4 }) => ({
    clinicians: [{ id: 'a', name: 'Dr A', role: 'Salaried GP', status: 'active' }, { id: 'b', name: 'Dr B', role: 'GP Registrar', status: 'active' }].map((c) => ({ ...c, ...(over[c.id] || {}) })),
    sessionRotaDetail: Object.fromEntries(Object.entries(rota).map(([id, n]) => [id, Object.fromEntries(Array.from({ length: n }, (_, i) => [`d${Math.floor(i / 2)}`, i % 2 ? { am: 'in', pm: 'in' } : { am: 'in' }]))])),
  });
  const seen = { a: { sessions: 6, role: 'Salaried GP', status: 'active' }, b: { sessions: 4, role: 'GP Registrar', status: 'active' } };
  test('the first look only remembers', () => {
    const r = reconcileRegister({ ...reg(), staffPlan: { events: [] } }, TODAY);
    expect(r.notes).toEqual([]);
    expect(r.plan.events).toEqual([]);
    expect(r.plan.seen).toEqual(seen);
  });
  test('no difference, nothing to do; an empty register concludes nothing', () => {
    expect(reconcileRegister({ ...reg(), staffPlan: { events: [], seen } }, TODAY)).toBe(null);
    expect(reconcileRegister({ clinicians: [], staffPlan: { events: [], seen } }, TODAY)).toBe(null);
  });
  test('a rota edit is a change dated today that remembers the old number', () => {
    const r = reconcileRegister({ ...reg({}, { a: 4, b: 4 }), staffPlan: { events: [], seen } }, TODAY);
    expect(r.plan.events).toHaveLength(1);
    expect(r.plan.events[0]).toMatchObject({ personRef: 'a', type: 'change', sessions: 4, fromSessions: 6, startDate: TODAY, auto: true });
    const p = { id: 'a', name: 'Dr A', sessions: 4, kind: 'real' };
    expect(levelOn(p, r.plan.events, '2026-12-31', { today: TODAY })).toBe(6);
    expect(levelOn(p, r.plan.events, TODAY, { today: TODAY })).toBe(4);
    expect(r.plan.seen.a.sessions).toBe(4);
  });
  test('a change already planned for about now, to the same number, is not recorded twice', () => {
    const planned = [{ id: 'p', personRef: 'a', type: 'change', month: '2027-01', startDate: '2027-01-01', sessions: 4, fromSessions: 6 }];
    const r = reconcileRegister({ ...reg({}, { a: 4, b: 4 }), staffPlan: { events: planned, seen } }, TODAY);
    expect(r.plan.events).toEqual(planned);
    expect(r.plan.seen.a.sessions).toBe(4);
  });
  test('marked as left in settings becomes a leave that keeps their sessions', () => {
    const r = reconcileRegister({ ...reg({ b: { status: 'left' } }), staffPlan: { events: [], seen } }, TODAY);
    expect(r.plan.events[0]).toMatchObject({ personRef: 'b', type: 'leave', startDate: TODAY, endDate: TODAY, fromSessions: 4 });
    // A leave already recorded on Staff changes is left alone.
    const had = [{ id: 'l', personRef: 'b', type: 'leave', month: '2026-12', startDate: '2026-12-20', endDate: '2026-12-20' }];
    expect(reconcileRegister({ ...reg({ b: { status: 'left' } }), staffPlan: { events: had, seen } }, TODAY).plan.events).toEqual(had);
  });
  test('a leaver whose rota is later cleared keeps their sessions on the leave', () => {
    const had = [{ id: 'l', personRef: 'b', type: 'leave', month: '2026-12', startDate: '2026-12-20', endDate: '2026-12-20' }];
    const was = { ...seen, b: { sessions: 4, role: 'GP Registrar', status: 'left' } };
    const r = reconcileRegister({ ...reg({ b: { status: 'left' } }, { a: 6, b: 0 }), staffPlan: { events: had, seen: was } }, TODAY);
    expect(r.plan.events[0].fromSessions).toBe(4);
  });
  test('a role change is recorded with the role it replaced', () => {
    const r = reconcileRegister({ ...reg({ b: { role: 'Salaried GP' } }), staffPlan: { events: [], seen } }, TODAY);
    expect(r.plan.events[0]).toMatchObject({ personRef: 'b', type: 'role', role: 'Salaried GP', fromRole: 'GP Registrar', startDate: TODAY });
  });
  test('someone new with sessions is a start; someone missing from this load is remembered', () => {
    const data = { ...reg(), staffPlan: { events: [], seen: { a: seen.a, z: { sessions: 2, role: 'Locum', status: 'active' } } } };
    const r = reconcileRegister(data, TODAY);
    expect(r.plan.events[0]).toMatchObject({ personRef: 'b', type: 'join', sessions: 4, startDate: TODAY });
    expect(r.plan.seen.z).toEqual({ sessions: 2, role: 'Locum', status: 'active' });
  });
});
