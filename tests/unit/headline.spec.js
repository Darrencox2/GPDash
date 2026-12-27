// The headline sentence on Today must agree with the session panels under
// it: same bands (getBand: 120 over, 90 good, 80 tight, below short), and
// a shortfall that is the sum of each session's own gap.
import { test, expect } from '@playwright/test';
import { todayHeadline, buddyHeadline, capacityHeadline, staffHeadline, spendHeadline } from '../../lib/headline.js';

test.describe('todayHeadline', () => {
  test('both sessions short: a short day, gaps added', () => {
    const h = todayHeadline({ urgentAm: 10, urgentPm: 12, expectedAm: 20, expectedPm: 20 });
    expect(h.state).toBe('short');
    expect(h.title).toBe('Short day. 18 urgent slots short.');
    expect(h.detail).toBe('AM 10 of 20 · PM 12 of 20');
  });
  test('one tight session is named, and a surplus elsewhere does not hide it', () => {
    const h = todayHeadline({ urgentAm: 17, urgentPm: 30, expectedAm: 20, expectedPm: 20 });
    expect(h.state).toBe('tight');
    expect(h.title).toBe('Tight morning. 3 urgent slots short.');
  });
  test('worst session sets the state', () => {
    const h = todayHeadline({ urgentAm: 17, urgentPm: 5, expectedAm: 20, expectedPm: 20 });
    expect(h.state).toBe('short');
    expect(h.title).toBe('Short day. 18 urgent slots short.');
  });
  test('on target, including a small gap inside the good band', () => {
    const h = todayHeadline({ urgentAm: 19, urgentPm: 21, expectedAm: 20, expectedPm: 20 });
    expect(h.state).toBe('ok');
    expect(h.title).toBe('On target. 40 urgent slots against 40.');
  });
  test('over only when every session is over', () => {
    expect(todayHeadline({ urgentAm: 25, urgentPm: 24, expectedAm: 20, expectedPm: 20 }).title).toBe('Over target. 9 urgent slots above.');
    expect(todayHeadline({ urgentAm: 25, urgentPm: 20, expectedAm: 20, expectedPm: 20 }).state).toBe('ok');
  });
  test('singular', () => {
    expect(todayHeadline({ urgentAm: 17, urgentPm: 20, expectedAm: 18, expectedPm: 20 }).title).toBe('On target. 37 urgent slots against 38.');
    expect(todayHeadline({ urgentAm: 15, urgentPm: 20, expectedAm: 16, expectedPm: 20 }).state).toBe('ok');
    expect(todayHeadline({ urgentAm: 9, urgentPm: 0, expectedAm: 10, expectedPm: 0 }).title).toBe('On target. 9 urgent slots against 10.');
    expect(todayHeadline({ urgentAm: 8, urgentPm: 20, expectedAm: 9, expectedPm: 20 }).title).toBe('Tight morning. 1 urgent slot short.');
  });
  test('no target: says so rather than judging', () => {
    const h = todayHeadline({ urgentAm: 4, urgentPm: 3 });
    expect(h.state).toBe('none');
    expect(h.title).toBe('7 urgent slots today.');
  });
  test('a session with no target is left out of the judgement', () => {
    const h = todayHeadline({ urgentAm: 10, urgentPm: 6, expectedAm: 20, expectedPm: 0 });
    expect(h.title).toBe('Short day. 10 urgent slots short.');
    expect(h.detail).toBe('AM 10 of 20');
  });
});

test.describe('buddyHeadline', () => {
  test('nobody away', () => {
    expect(buddyHeadline({}).title).toBe('Everyone is in.');
  });
  test('all covered, away and day off counted separately', () => {
    const h = buddyHeadline({ absentIds: ['a', 'b'], dayOffIds: ['c'], allocations: { a: 'x', b: 'y' }, dayOffAllocations: { c: 'x' } });
    expect(h.state).toBe('ok');
    expect(h.title).toBe('3 not in, all covered.');
    expect(h.detail).toBe('2 away · 1 on a day off');
  });
  test('someone without cover is the headline', () => {
    const h = buddyHeadline({ absentIds: ['a', 'b'], allocations: { a: 'x' } });
    expect(h.state).toBe('short');
    expect(h.title).toBe('2 not in, 1 without cover.');
  });
  test('cover not generated is not reported as uncovered', () => {
    const h = buddyHeadline({ absentIds: ['a'], generated: false });
    expect(h.state).toBe('tight');
    expect(h.title).toBe('1 not in. Cover not worked out yet.');
  });
  test('closed day', () => {
    expect(buddyHeadline({ absentIds: ['a'], closed: true }).title).toBe('Closed.');
  });
});

test.describe('capacityHeadline', () => {
  const d = (label, urgent, target) => ({ label, urgent, target });
  test('short is under 80% of target, the calendar rule', () => {
    const h = capacityHeadline({ days: [d('Mon 4 Jan', 80, 100), d('Tue 5 Jan', 79, 100), d('Wed 6 Jan', 10, 100)], weeks: 6 });
    expect(h.state).toBe('short');
    expect(h.title).toBe('2 short days in the next 6 weeks.');
    expect(h.detail).toBe('First: Tue 5 Jan.');
  });
  test('none short', () => {
    const h = capacityHeadline({ days: [d('Mon', 90, 100)], weeks: 1 });
    expect(h.state).toBe('ok');
    expect(h.title).toBe('No short days in the next 1 week.');
  });
  test('days without a target are not judged', () => {
    expect(capacityHeadline({ days: [d('Mon', 0, 0)] }).state).toBe('none');
    expect(capacityHeadline({ days: [d('Mon', 0, 0), d('Tue', 50, 100)] }).title).toBe('1 short day in the next 6 weeks.');
  });
});

test.describe('staffHeadline', () => {
  test('growing with a dip on the way', () => {
    const h = staffHeadline({ now: 61, end: 67, low: 58, endLabel: 'Apr 2027', lowLabel: 'Feb 2027' });
    expect(h.title).toBe('61 sessions a week now, 67 by Apr 2027.');
    expect(h.detail).toBe('Low point 58 in Feb 2027.');
    expect(h.state).toBe('tight');
  });
  test('growing with no dip', () => {
    const h = staffHeadline({ now: 61, end: 67, low: 61, endLabel: 'Apr 2027', lowLabel: 'Dec 2026' });
    expect(h.state).toBe('ok');
    expect(h.detail).toBe('It does not dip below where it is now.');
  });
  test('flat', () => {
    expect(staffHeadline({ now: 61, end: 61, low: 61, endLabel: 'Apr 2027' }).title).toBe('61 sessions a week, and the same by Apr 2027.');
  });
  test('falling', () => {
    expect(staffHeadline({ now: 61, end: 55, low: 55, endLabel: 'Apr 2027', lowLabel: 'Apr 2027' }).state).toBe('tight');
  });
});

test.describe('spendHeadline', () => {
  test('total with a review queue', () => {
    const h = spendHeadline({ total: 4250.4, locumSessions: 12, extras: 1, toReview: 4, monthLabel: 'December 2026' });
    expect(h.title).toBe('\u00a34,250 in December 2026.');
    expect(h.detail).toBe('12 locum sessions · 1 confirmed extra · 4 to review');
    expect(h.state).toBe('tight');
  });
  test('nothing to review is neutral', () => {
    expect(spendHeadline({ total: 0, monthLabel: 'May 2026' }).state).toBe('none');
  });
});
