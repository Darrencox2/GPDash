// Notices stop showing after their last day, and the routine rings take
// their colour from per-window marks a practice can change.
import { test, expect } from '@playwright/test';
import { liveNotices, noticeUntilOptions, RING_DEFAULTS, ringThresholds, ringState } from '../../lib/notices.js';
import { assembleBriefing } from '../../lib/briefing.js';

const WED = new Date(2027, 0, 6); // Wed 6 Jan 2027
const FRI = new Date(2027, 0, 8);

test.describe('liveNotices', () => {
  const msgs = [
    { id: 1, text: 'old, no end date' },
    { id: 2, text: 'ended yesterday', until: '2027-01-05' },
    { id: 3, text: 'today only', until: '2027-01-06' },
    { id: 4, text: 'to Friday', until: '2027-01-08' },
  ];
  test('a notice shows through its last day and not after', () => {
    expect(liveNotices(msgs, WED).map(m => m.id)).toEqual([1, 3, 4]);
    expect(liveNotices(msgs, new Date(2027, 0, 7)).map(m => m.id)).toEqual([1, 4]);
    expect(liveNotices(msgs, new Date(2027, 0, 9)).map(m => m.id)).toEqual([1]);
  });
  test('a notice with no end date stays, and a missing list is empty', () => {
    expect(liveNotices([{ text: 'x' }], new Date(2099, 0, 1))).toHaveLength(1);
    expect(liveNotices(null, WED)).toEqual([]);
  });
  test('the briefing drops notices that ended before the day briefed', () => {
    const b = assembleBriefing({ data: {}, huddleData: null, huddleMessages: msgs, date: FRI });
    expect(b.notices.map(n => n.text)).toEqual(['old, no end date', 'to Friday']);
  });
});

test.describe('noticeUntilOptions', () => {
  const by = (opts) => Object.fromEntries(opts.map(o => [o.id, o.until]));
  test('midweek: today, tomorrow, Friday, a week, or no end', () => {
    expect(by(noticeUntilOptions(WED))).toEqual({ today: '2027-01-06', next: '2027-01-07', week: '2027-01-08', seven: '2027-01-13', none: null });
  });
  test('Friday: the next working day is Monday, and no separate Friday choice', () => {
    const o = noticeUntilOptions(FRI);
    expect(by(o)).toEqual({ today: '2027-01-08', next: '2027-01-11', seven: '2027-01-15', none: null });
    expect(o[1].label).toBe('Until the end of Monday');
  });
  test('Thursday: Friday is tomorrow, so it is offered once', () => {
    expect(noticeUntilOptions(new Date(2027, 0, 7)).map(o => o.id)).toEqual(['today', 'next', 'seven', 'none']);
  });
});

test.describe('ring marks', () => {
  test('nothing saved gives the defaults, nearer windows more forgiving', () => {
    expect(ringThresholds(undefined)).toEqual(RING_DEFAULTS);
    expect(RING_DEFAULTS[0].ok).toBeLessThan(RING_DEFAULTS[3].ok);
  });
  test('saved marks are used, clamped, and red never sits above green', () => {
    const t = ringThresholds([{ ok: 30, tight: 45 }, { ok: 150, tight: -5 }, { ok: 'x' }, null]);
    expect(t[0]).toEqual({ ok: 30, tight: 30 });
    expect(t[1]).toEqual({ ok: 100, tight: 0 });
    expect(t[2]).toEqual(RING_DEFAULTS[2]);
    expect(t[3]).toEqual(RING_DEFAULTS[3]);
  });
  test('green at or above the first mark, red below the second', () => {
    const m = { ok: 20, tight: 8 };
    expect(ringState(20, m)).toBe('ok');
    expect(ringState(19, m)).toBe('tight');
    expect(ringState(8, m)).toBe('tight');
    expect(ringState(7, m)).toBe('short');
  });
});
