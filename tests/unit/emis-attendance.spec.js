// EMIS-led attendance (decided 2026-12).
//
// For each person on each day: a manual change wins; then, where the EMIS
// upload covers the date, EMIS decides (any session = in, none = not in);
// otherwise the working pattern and TeamNet decide as before.
//
// The scenarios are the real ones from 7 to 24 December 2026, when the
// partners worked unusual days and Buddy cover and EMIS disagreed on 9 of
// 42 partner-days.
import { test, expect } from '@playwright/test';
import { computeDayStatus, emisState, manualStateFor, applyManualPresence, toHuddleDateStr, toLocalIso } from '../../lib/data.js';
import { buildEmisAttendance, sliceEmisAttendance, emisFingerprint } from '../../lib/emis-attendance.js';
import { regenerateCoverWindow, coverInputsFingerprint } from '../../lib/cover-regen.js';
import { withOverrideMeta } from '../../lib/v4-data.js';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
// 14 December 2026 is a Monday.
const D = { Mon: '2026-12-14', Tue: '2026-12-15', Wed: '2026-12-16', Thu: '2026-12-17', Fri: '2026-12-18', Mon2: '2026-12-21', Tue2: '2026-12-22', Wed2: '2026-12-23' };
const NAME = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Mon2: 'Monday', Tue2: 'Tuesday', Wed2: 'Wednesday' };
const clin = (id, extra = {}) => ({ id, initials: id.toUpperCase(), name: `Dr ${id}`, buddyCover: true, status: 'active', ...extra });
// a works Mon-Wed, b works Wed-Fri, c works every day.
const base = (extra = {}) => ({
  clinicians: [clin('a'), clin('b'), clin('c')],
  weeklyRota: { Monday: ['a', 'c'], Tuesday: ['a', 'c'], Wednesday: ['a', 'b', 'c'], Thursday: ['b', 'c'], Friday: ['b', 'c'] },
  plannedAbsences: [],
  dailyOverrides: {},
  ...extra,
});
const teamnet = (id, s, e = s, more = {}) => ({ clinicianId: id, startDate: s, endDate: e, reason: 'annual_leave', source: 'teamnet', ...more });
const emisOf = (byDay, known = ['a', 'b', 'c']) => ({
  asOf: '24-Dec-2026', known,
  byDate: Object.fromEntries(Object.entries(byDay).map(([k, ids]) => [D[k], ids])),
});
const on = (data, k, emis) => computeDayStatus(data, D[k], NAME[k], emis);
const where = (s, id) => (s.present.includes(id) ? 'in' : s.absent.includes(id) ? 'absent' : s.dayOff.includes(id) ? 'dayoff' : 'none');

test.describe('emisState', () => {
  const emis = emisOf({ Mon: ['a'] }, ['a', 'b']);
  test('in, out and not applicable', () => {
    expect(emisState(emis, 'a', D.Mon)).toBe('in');
    expect(emisState(emis, 'b', D.Mon)).toBe('out');
    expect(emisState(emis, 'c', D.Mon)).toBe(null);   // no EMIS diary
    expect(emisState(emis, 'a', D.Tue)).toBe(null);   // date not covered
    expect(emisState(null, 'a', D.Mon)).toBe(null);
  });
});

test.describe('EMIS leads attendance', () => {
  test('with no EMIS data the working pattern decides, as before', () => {
    const s = on(base(), 'Mon', null);
    expect(s.present).toEqual(['a', 'c']);
    expect(s.dayOff).toEqual(['b']);
    expect(s.emisLed).toBe(false);
  });

  test('a session on an unusual day counts as in (Darren, Tue 15 Dec)', () => {
    const s = on(base(), 'Tue', emisOf({ Tue: ['a', 'b', 'c'] }));
    expect(where(s, 'b')).toBe('in');
    expect(s.why.b).toBe('emis-in-extra');
    expect(s.emisLed).toBe(true);
  });

  test('an EMIS session on a TeamNet leave day is in, and flagged (Darren, Fri 18 Dec)', () => {
    const s = on(base({ plannedAbsences: [teamnet('b', D.Fri)] }), 'Fri', emisOf({ Fri: ['b', 'c'] }));
    expect(where(s, 'b')).toBe('in');
    expect(s.flags.leaveClash).toEqual(['b']);
  });

  test('half-day TeamNet leave with an EMIS session is in and not flagged', () => {
    const s = on(base({ plannedAbsences: [teamnet('b', D.Fri, D.Fri, { session: 'am' })] }), 'Fri', emisOf({ Fri: ['b', 'c'] }));
    expect(where(s, 'b')).toBe('in');
    expect(s.flags.leaveClash).toEqual([]);
  });

  test('nothing in EMIS with TeamNet leave is away', () => {
    const s = on(base({ plannedAbsences: [teamnet('a', D.Tue)] }), 'Tue', emisOf({ Mon: ['a', 'c'], Tue: ['c'], Wed: ['a', 'b', 'c'] }));
    expect(where(s, 'a')).toBe('absent');
    expect(s.why.a).toBe('emis-out-leave');
  });

  test('one empty usual working day, working either side, is a swapped day off (Katie, Tue 22 Dec)', () => {
    const emis = emisOf({ Mon: ['a', 'c'], Tue: ['c'], Wed: ['a', 'b', 'c'] });
    const s = on(base(), 'Tue', emis);
    expect(where(s, 'a')).toBe('dayoff');
    expect(s.why.a).toBe('emis-out-swap');
    expect(s.flags.notInEmis).toEqual(['a']);
  });

  test('two or more empty working days in a row are away (Ruth, 21 to 24 Dec)', () => {
    const emis = emisOf({ Mon: ['c'], Tue: ['c'], Wed: ['b', 'c'], Thu: ['b', 'c'], Fri: ['b', 'c'] });
    for (const k of ['Mon', 'Tue', 'Wed']) {
      const s = on(base(), k, emis);
      expect(where(s, 'a')).toBe('absent');
      expect(s.why.a).toBe('emis-out-run');
    }
    // ...and the days off that follow the run are covered too.
    expect(where(on(base(), 'Thu', emis), 'a')).toBe('absent');
  });

  test('a swapped day does not turn the next day off into leave', () => {
    // a: in Mon, empty Tue (usual day), in Wed. Thursday is a normal day off.
    const emis = emisOf({ Mon: ['a', 'c'], Tue: ['c'], Wed: ['a', 'b', 'c'], Thu: ['b', 'c'], Fri: ['b', 'c'] });
    expect(where(on(base(), 'Thu', emis), 'a')).toBe('dayoff');
  });

  test('an absence entered by hand beats EMIS, and is flagged', () => {
    const hand = { clinicianId: 'c', startDate: D.Mon, endDate: D.Fri, reason: 'other' };
    const s = on(base({ plannedAbsences: [hand] }), 'Tue', emisOf({ Tue: ['a', 'c'] }));
    expect(where(s, 'c')).toBe('absent');
    expect(s.flags.emisWhileAway).toEqual(['c']);
  });

  test('a leaver in wind-down is not brought back by leftover EMIS sessions', () => {
    const wd = { clinicianId: 'c', startDate: '2026-12-01', endDate: '2027-02-09', reason: 'other', source: 'winddown' };
    const s = on(base({ plannedAbsences: [wd] }), 'Mon', emisOf({ Mon: ['a', 'c'] }));
    expect(where(s, 'c')).toBe('absent');
    expect(s.flags.emisWhileAway).toEqual(['c']);
  });

  test('long-term absent stays away whatever EMIS says', () => {
    const data = base({ clinicians: [clin('a'), clin('b'), clin('c', { longTermAbsent: true })] });
    const s = on(data, 'Mon', emisOf({ Mon: ['a', 'c'] }));
    expect(where(s, 'c')).toBe('absent');
    expect(s.flags.emisWhileAway).toEqual(['c']);
  });

  test('someone with no EMIS diary stays on their working pattern', () => {
    const s = on(base(), 'Mon', emisOf({ Mon: ['a'] }, ['a', 'b']));
    expect(where(s, 'c')).toBe('in');
    expect(s.why.c).toBe('pattern-in');
  });

  test('a date the upload does not cover falls back to the pattern', () => {
    const s = on(base(), 'Thu', emisOf({ Mon: ['a'] }));
    expect(s.present).toEqual(['b', 'c']);
    expect(s.emisLed).toBe(false);
  });

  test('CPD with nothing in EMIS is still a day off, not leave', () => {
    const cpd = teamnet('a', D.Tue, D.Tue, { reason: 'Training/Cpd' });
    const s = on(base({ plannedAbsences: [cpd] }), 'Tue', emisOf({ Mon: ['a', 'c'], Tue: ['c'], Wed: ['a', 'b', 'c'] }));
    expect(where(s, 'a')).toBe('dayoff');
    expect(s.cpd).toEqual(['a']);
  });
});

test.describe('manual changes are per person', () => {
  const emis = emisOf({ Mon: ['a', 'c'], Tue: ['a', 'c'], Wed: ['a', 'b', 'c'] });
  const key = `${D.Tue}-Tuesday`;

  test('a manual change moves that person and nobody else', () => {
    const data = base({ dailyOverrides: { [key]: { present: [], scheduled: [], meta: { a: { to: 'absent' } } } } });
    const s = on(data, 'Tue', emis);
    expect(where(s, 'a')).toBe('absent');
    expect(where(s, 'c')).toBe('in');     // still following EMIS
    expect(s.overriddenIds).toEqual(['a']);
    expect(s.hasOverride).toBe(true);
    expect(s.why.a).toBe('manual');
    expect(s.natural.a).toBe('present');
  });

  test('a later EMIS change still reaches everyone not changed by hand', () => {
    const data = base({ dailyOverrides: { [key]: { present: ['a', 'c'], scheduled: ['a', 'c'], meta: { a: { to: 'present' } } } } });
    // c drops out of EMIS after the manual change was made.
    const later = emisOf({ Mon: ['a', 'c'], Tue: ['a'], Wed: ['a', 'b', 'c'] });
    const s = on(data, 'Tue', later);
    expect(where(s, 'a')).toBe('in');
    expect(where(s, 'c')).toBe('dayoff');
  });

  test('a manual day off is honoured', () => {
    const data = base({ dailyOverrides: { [key]: { present: [], scheduled: [], meta: { c: { to: 'dayoff' } } } } });
    expect(where(on(data, 'Tue', emis), 'c')).toBe('dayoff');
  });

  test('a manual absence on the day before upgrades the day off after it', () => {
    // a is marked absent by hand on Wednesday; Thursday is a's day off.
    const k = `${D.Wed}-Wednesday`;
    const data = base({ dailyOverrides: { [k]: { present: [], scheduled: [], meta: { a: { to: 'absent' } } } } });
    const e = emisOf({ Mon: ['a', 'c'], Tue: ['a', 'c'], Wed: ['a', 'b', 'c'], Thu: ['b', 'c'], Fri: ['b', 'c'] });
    expect(where(on(data, 'Thu', e), 'a')).toBe('absent');
  });

  test('an older override with no per-person record still means the whole day', () => {
    const data = base({ dailyOverrides: { [key]: { present: ['c'], scheduled: ['a', 'c'] } } });
    const s = on(data, 'Tue', emis);
    expect(s.present).toEqual(['c']);
    expect(where(s, 'a')).toBe('absent');
    expect(s.hasOverride).toBe(true);
  });

  test('manualStateFor', () => {
    const data = base({ dailyOverrides: {
      [key]: { present: ['c'], scheduled: ['a', 'c'], meta: { a: { to: 'absent' } } },
      [`${D.Wed}-Wednesday`]: { present: ['c'], scheduled: ['a', 'c'] },
    } });
    expect(manualStateFor(data, D.Tue, 'Tuesday', 'a')).toBe('absent');
    expect(manualStateFor(data, D.Tue, 'Tuesday', 'c')).toBe(null);       // not changed by hand
    expect(manualStateFor(data, D.Wed, 'Wednesday', 'c')).toBe('present'); // older whole-day
    expect(manualStateFor(data, D.Wed, 'Wednesday', 'a')).toBe('absent');
    expect(manualStateFor(data, D.Wed, 'Wednesday', 'b')).toBe(null);
    expect(manualStateFor(data, D.Mon, 'Monday', 'a')).toBe(null);
  });

  test('withOverrideMeta carries the per-person record across a reload', () => {
    const rows = { [key]: { present: ['c'], scheduled: ['a', 'c'] }, other: { present: [], scheduled: [] } };
    const blob = { [key]: { present: ['x'], scheduled: ['x'], meta: { a: { to: 'absent', by: 'Someone' } } }, gone: { meta: { z: { to: 'present' } } } };
    const out = withOverrideMeta(rows, blob);
    expect(out[key].meta.a.to).toBe('absent');
    expect(out[key].present).toEqual(['c']);   // the rows stay the record
    expect(out.other.meta).toBeUndefined();
    expect(out.gone).toBeUndefined();
  });
});

test.describe('applyManualPresence (the in / out toggle)', () => {
  const emis = emisOf({ Mon: ['a', 'c'], Tue: ['a', 'c'], Wed: ['a', 'b', 'c'] });
  const key = `${D.Tue}-Tuesday`;
  const opts = { emis, by: 'Tester', at: '2026-12-10T09:00:00.000Z' };

  test('marking someone away records it against them only', () => {
    const r = applyManualPresence(base(), D.Tue, 'Tuesday', 'a', 'absent', opts);
    expect(r.from).toBe('present');
    expect(r.dailyOverrides[key].meta).toEqual({ a: { at: opts.at, by: 'Tester', to: 'absent' } });
    expect(r.dailyOverrides[key].present).toEqual(['c']);
    expect(r.dailyOverrides[key].scheduled).toEqual(['a', 'c']);
    expect(where(r.status, 'a')).toBe('absent');
    expect(where(r.status, 'c')).toBe('in');
  });

  test('setting them back to what EMIS says removes the change and clears the day', () => {
    const one = applyManualPresence(base(), D.Tue, 'Tuesday', 'a', 'absent', opts);
    const two = applyManualPresence(base({ dailyOverrides: one.dailyOverrides }), D.Tue, 'Tuesday', 'a', 'present', opts);
    expect(two.dailyOverrides[key]).toBeUndefined();
    expect(where(two.status, 'a')).toBe('in');
    expect(two.status.hasOverride).toBe(false);
  });

  test('a second person changed the same day keeps the first', () => {
    const one = applyManualPresence(base(), D.Tue, 'Tuesday', 'a', 'absent', opts);
    const two = applyManualPresence(base({ dailyOverrides: one.dailyOverrides }), D.Tue, 'Tuesday', 'b', 'present', opts);
    expect(Object.keys(two.dailyOverrides[key].meta).sort()).toEqual(['a', 'b']);
    expect(where(two.status, 'a')).toBe('absent');
    expect(where(two.status, 'b')).toBe('in');
    // Undo the second: the first is still there.
    const three = applyManualPresence(base({ dailyOverrides: two.dailyOverrides }), D.Tue, 'Tuesday', 'b', 'dayoff', opts);
    expect(Object.keys(three.dailyOverrides[key].meta)).toEqual(['a']);
  });

  test('confirm records a reviewed decision even when it agrees with EMIS', () => {
    const r = applyManualPresence(base(), D.Tue, 'Tuesday', 'a', 'present', { ...opts, confirm: true });
    expect(r.dailyOverrides[key].meta.a.to).toBe('present');
    expect(r.status.overriddenIds).toEqual([]);     // agrees with EMIS, so not an override
    expect(r.status.hasOverride).toBe(false);
  });

  test('an older whole-day override is converted, keeping what it said', () => {
    // Older record: a marked away by hand (no per-person record kept).
    const data = base({ dailyOverrides: { [key]: { present: ['c'], scheduled: ['a', 'c'] } } });
    const r = applyManualPresence(data, D.Tue, 'Tuesday', 'b', 'present', opts);
    expect(r.dailyOverrides[key].meta.a.to).toBe('absent');
    expect(r.dailyOverrides[key].meta.b.to).toBe('present');
    expect(where(r.status, 'a')).toBe('absent');
    expect(where(r.status, 'b')).toBe('in');
    expect(where(r.status, 'c')).toBe('in');
  });

  test('does not change the data it was given', () => {
    const data = base();
    const snapshot = JSON.stringify(data);
    applyManualPresence(data, D.Tue, 'Tuesday', 'a', 'absent', opts);
    expect(JSON.stringify(data)).toBe(snapshot);
  });
});

test.describe('buildEmisAttendance', () => {
  const staff = [
    { id: 'cox', name: 'Darren Cox', buddyCover: true, status: 'active' },
    { id: 'col', name: 'Ruth Colson', buddyCover: true, status: 'active' },
    { id: 'ell', name: 'Katie Ellison', buddyCover: true, status: 'active' },
    { id: 'nur', name: 'Jane Gomm', buddyCover: false, status: 'active' },
    { id: 'old', name: 'Gone Away', buddyCover: true, status: 'left' },
  ];
  const names = ['COX, Darren (Dr)', 'COLSON, Ruth (Dr)', 'ELLISON, Katie (Dr)', 'GOMM, Jane (PracticeNurse)', 'AWAY, Gone (Dr)', 'Unknown'];
  const today = new Date(2026, 11, 27);
  const ds = (iso) => toHuddleDateStr(new Date(iso + 'T12:00:00'));
  const blob = {
    reportDate: '24-Dec-2026',
    clinicians: names,
    dates: [ds('2026-12-21'), ds('2026-12-22'), ds('2026-12-25'), ds('2026-12-28')],
    dateData: {
      [ds('2026-12-21')]: { am: { 0: { Routine: 3 }, 3: { Bloods: 4 } }, pm: { 2: { Routine: 2 } } },
      [ds('2026-12-22')]: { am: { 0: { Admin: 1 } } },
      [ds('2026-12-25')]: { am: { 5: { Triage: 9 } } },
    },
    bookedData: {
      [ds('2026-12-22')]: { pm: { 1: { Urgent: 2 } } },
      [ds('2026-12-25')]: { am: { 0: { 'Extended access': 1 } } },
    },
    embargoedData: {},
  };

  test('builds who is in per covered date, matched to staff ids', () => {
    const emis = buildEmisAttendance(blob, staff, { today });
    expect(emis.asOf).toBe('24-Dec-2026');
    expect([...emis.byDate['2026-12-21']].sort()).toEqual(['cox', 'ell', 'nur']);
    expect([...emis.byDate['2026-12-22']].sort()).toEqual(['col', 'cox']);   // admin-only still counts
    expect([...emis.known].sort()).toEqual(['col', 'cox', 'ell', 'nur']);
  });

  test('a day with one lone clinician is not treated as covered (bank holiday)', () => {
    const emis = buildEmisAttendance(blob, staff, { today });
    expect(emis.byDate['2026-12-25']).toBeUndefined();
    expect(emis.byDate['2026-12-28']).toBeUndefined();   // in the report, nobody working
    expect(emisState(emis, 'col', '2026-12-25')).toBe(null);
  });

  test('nothing to build from gives null', () => {
    expect(buildEmisAttendance(null, staff)).toBe(null);
    expect(buildEmisAttendance({ clinicians: [] }, staff)).toBe(null);
    expect(buildEmisAttendance(blob, [])).toBe(null);
  });

  test('slice and fingerprint', () => {
    const emis = buildEmisAttendance(blob, staff, { today });
    const s = sliceEmisAttendance(emis, '2026-12-22', '2026-12-31');
    expect(Object.keys(s.byDate)).toEqual(['2026-12-22']);
    const fp = emisFingerprint(emis, '2026-12-21', '2026-12-31');
    const moved = { ...emis, byDate: { ...emis.byDate, '2026-12-22': ['cox'] } };
    expect(emisFingerprint(moved, '2026-12-21', '2026-12-31')).not.toBe(fp);
    expect(emisFingerprint(null, 'a', 'b')).toBe('');
  });
});

test.describe('cover regeneration with EMIS', () => {
  // The next weekday from today, whatever day the test runs.
  const next = new Date(); next.setHours(12, 0, 0, 0);
  do { next.setDate(next.getDate() + 1); } while (next.getDay() === 0 || next.getDay() === 6);
  const dk = toLocalIso(next);
  const dn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][next.getDay()];
  const data = () => ({
    clinicians: [clin('a'), clin('b'), clin('c')],
    weeklyRota: Object.fromEntries(DAYS.map((d) => [d, ['a', 'b', 'c']])),
    plannedAbsences: [], dailyOverrides: {}, closedDays: {}, allocationHistory: {},
  });
  const emis = { asOf: null, known: ['a', 'b', 'c'], byDate: { [dk]: ['a', 'c'] } };

  test('cover is built from EMIS and stamped', () => {
    const res = regenerateCoverWindow(data(), { days: 7, emis });
    const entry = res.data.allocationHistory[dk];
    expect(entry.presentIds).toEqual(['a', 'c']);
    expect(entry.emisLed).toBe(true);
    expect(entry.day).toBe(dn);
  });

  test('an EMIS-built day is not rebuilt from the pattern when the upload is missing', () => {
    const first = regenerateCoverWindow(data(), { days: 7, emis });
    const again = regenerateCoverWindow(first.data, { days: 7, emis: null });
    expect(again.data.allocationHistory[dk].presentIds).toEqual(['a', 'c']);
    expect(again.data.allocationHistory[dk].emisLed).toBe(true);
  });

  test('regenerating with the same EMIS data changes nothing', () => {
    const first = regenerateCoverWindow(data(), { days: 7, emis });
    expect(regenerateCoverWindow(first.data, { days: 7, emis }).changed).toBe(false);
  });

  test('a new upload moves the fingerprint', () => {
    const d = data();
    const moved = { ...emis, byDate: { [dk]: ['a'] } };
    expect(coverInputsFingerprint(d, moved)).not.toBe(coverInputsFingerprint(d, emis));
    expect(coverInputsFingerprint(d, null)).not.toBe(coverInputsFingerprint(d, emis));
  });
});
