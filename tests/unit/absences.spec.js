// The single absence list on Staff changes: one card a person, no repeats.
import { test, expect } from '@playwright/test';
import { absenceGroups, absenceLabel, absenceDateProblem, isTeamnetAbsence } from '../../lib/absences.js';
import { applyTransition, recordStatusChange, undoTransition, adjustTransition } from '../../lib/status-transitions.js';

const T = '2027-01-01';
const abs = (clinicianId, startDate, endDate, reason, extra = {}) => ({ id: `${clinicianId}-${startDate}-${endDate}-${reason}`, clinicianId, startDate, endDate, reason, ...extra });
const names = { n: 'Nicola', l: 'Laura', e: 'Elaine' };
const run = (o) => absenceGroups({ nameOf: (id) => names[id] || id, today: T, ...o });

test('each person appears once, with their lines in date order', () => {
  const g = run({ absences: [abs('l', '2027-11-01', '2028-01-03', 'Long term absence', { source: 'winddown' }), abs('n', '2027-02-01', '2027-02-05', 'Holiday'), abs('l', '2026-10-01', '2027-10-31', 'Long term absence')] });
  expect(g.map((x) => x.name)).toEqual(['Laura', 'Nicola']);
  expect(g[0].items.map((i) => i.from)).toEqual(['2026-10-01', '2027-11-01']);
  expect(g[0].awayNow).toBe(true);
  expect(g[1].awayNow).toBe(false);
});

test('absences that have ended are left out', () => {
  expect(run({ absences: [abs('n', '2026-12-01', '2026-12-31', 'Holiday')] })).toEqual([]);
});

test('the same person and dates twice is one line, and a TeamNet copy wins', () => {
  const g = run({ absences: [abs('e', '2027-01-18', '2027-02-12', 'Training/Cpd'), abs('e', '2027-01-18', '2027-02-12', 'Training/Cpd'), abs('e', '2027-03-02', '2027-03-02', 'Training/Cpd'), abs('e', '2027-03-02', '2027-03-02', '[teamnet] Training/Cpd', { source: 'teamnet' })] });
  expect(g[0].items).toHaveLength(2);
  expect(g[0].items.map((i) => [i.origin, i.editable])).toEqual([['gpdash', true], ['teamnet', false]]);
});

test('leave recorded as a change owns its cover, so they show as one line', () => {
  const g = run({
    absences: [abs('n', '2027-03-31', '2027-05-26', 'Leaving - wind down cover', { source: 'winddown' })],
    events: [{ id: 'ev1', type: 'leave', personRef: 'n', month: '2027-03', startDate: '2027-03-31', absenceStart: '2027-03-31' }],
  });
  expect(g[0].items).toHaveLength(1);
  expect(g[0].items[0]).toMatchObject({ kind: 'event', from: '2027-03-31', to: '2027-05-26' });
  expect(g[0].long).toBe(true);
});

test('an ordinary holiday from the same day is not swallowed by the change', () => {
  const g = run({
    absences: [abs('n', '2027-03-31', '2027-04-02', 'Holiday')],
    events: [{ id: 'ev1', type: 'leave', personRef: 'n', month: '2027-03', startDate: '2027-03-31', absenceStart: '2027-03-31' }],
  });
  expect(g[0].items.map((i) => i.kind).sort()).toEqual(['absence', 'event']);
});

test('the offer to record a marker sits on its own absence, for editors only', () => {
  const o = { absences: [abs('l', '2027-11-01', '2028-01-03', 'Leaving - wind down cover', { source: 'winddown' })], suggestions: [{ personRef: 'l', type: 'leave', month: '2028-01', absenceStart: '2027-11-01' }] };
  const ed = run({ ...o, canEdit: true });
  expect(ed[0].items).toHaveLength(1);
  expect(ed[0].items[0].sg).toBeTruthy();
  expect(run(o)[0].items[0].sg).toBeFalsy();
});

test('labels drop the TeamNet marker and use sentence case', () => {
  expect(absenceLabel({ reason: '[teamnet] Annual Leave' })).toBe('Annual leave');
  expect(absenceLabel({ reason: 'Training/Cpd' })).toBe('Training/Cpd');
  expect(absenceLabel({})).toBe('Leave');
  expect(isTeamnetAbsence({ reason: '[teamnet] x' })).toBe(true);
});

test('dates are refused when they are backwards or clash with another absence', () => {
  const list = [abs('n', '2027-02-01', '2027-02-05', 'Holiday'), abs('n', '2027-03-01', '2027-03-02', '[teamnet] Holiday', { source: 'teamnet' })];
  expect(absenceDateProblem(list, 'n', '2027-02-10', '2027-02-09')).toMatch(/before the start/);
  expect(absenceDateProblem(list, 'n', '2027-02-01', '2027-02-09')).toMatch(/already have an absence/);
  expect(absenceDateProblem(list, 'n', '2027-02-01', '2027-02-09', { except: list[0] })).toBe('');
  expect(absenceDateProblem(list, 'n', '2027-03-01', '2027-03-05')).toBe('');
  expect(absenceDateProblem(list, 'l', '2027-02-01', '2027-02-05')).toBe('');
});

test('a leaving date set again replaces the earlier leaving cover', () => {
  let d = { clinicians: [{ id: 'n', name: 'Nicola' }], plannedAbsences: [abs('n', '2027-02-01', '2027-02-05', 'Holiday')] };
  d = applyTransition(d, 'n', 'left_winddown', { startDate: '2027-01-01' });
  d = applyTransition(d, 'n', 'left_winddown', { startDate: '2027-03-31' });
  expect(d.plannedAbsences.filter((a) => a.source === 'winddown').map((a) => a.startDate)).toEqual(['2027-03-31']);
  expect(d.plannedAbsences).toHaveLength(2);
});

test('a long absence entered again with overlapping dates replaces the earlier one, even one with no source', () => {
  let d = { clinicians: [{ id: 'l', name: 'Laura' }], plannedAbsences: [abs('l', '2026-10-01', '2027-10-31', 'Long term absence')] };
  d = applyTransition(d, 'l', 'long_term_sick', { startDate: '2026-11-01', untilDate: '2027-11-01' });
  expect(d.plannedAbsences.map((a) => a.startDate)).toEqual(['2026-11-01']);
});

test('a long absence that starts where the last one ends is an extension, and both stay', () => {
  let d = { clinicians: [{ id: 'l', name: 'Laura' }], plannedAbsences: [] };
  d = applyTransition(d, 'l', 'long_term_sick', { startDate: '2026-11-01', untilDate: '2027-11-01' });
  d = applyTransition(d, 'l', 'long_term_sick', { startDate: '2027-11-01', untilDate: '2028-01-03' });
  expect(d.plannedAbsences.map((a) => a.startDate)).toEqual(['2026-11-01', '2027-11-01']);
});

test('a long absence followed by leaving keeps the absence', () => {
  let d = { clinicians: [{ id: 'n', name: 'Nicola' }], plannedAbsences: [] };
  d = applyTransition(d, 'n', 'long_term_sick', { startDate: '2026-10-07', untilDate: '2027-06-01' });
  d = applyTransition(d, 'n', 'left_winddown', { startDate: '2027-06-01' });
  expect(d.plannedAbsences.map((a) => a.startDate)).toEqual(['2026-10-07', '2027-06-01']);
});

test('set from Buddy cover, a status is recorded once in the plan, and re-entering it leaves one record', () => {
  let d = { clinicians: [{ id: 'l', name: 'Laura' }], plannedAbsences: [], staffPlan: { plannedPeople: [], events: [] } };
  d = recordStatusChange(d, 'l', 'long_term_sick', { startDate: '2026-10-01', untilDate: '2027-10-31', by: 'Sam' });
  expect(d.staffPlan.events).toHaveLength(1);
  expect(d.staffPlan.events[0]).toMatchObject({ type: 'temp_leave', personRef: 'l', startDate: '2026-10-01', endDate: '2027-10-31', absenceStart: '2026-10-01' });
  d = recordStatusChange(d, 'l', 'long_term_sick', { startDate: '2026-11-01', untilDate: '2027-11-01', by: 'Sam' });
  expect(d.plannedAbsences.map((a) => a.startDate)).toEqual(['2026-11-01']);
  expect(d.staffPlan.events.map((e) => e.startDate)).toEqual(['2026-11-01']);
  const g = absenceGroups({ absences: d.plannedAbsences, events: d.staffPlan.events, today: '2027-01-01' });
  expect(g[0].items).toHaveLength(1);
});

test('a leaver set from Buddy cover is recorded as a leave on the leaving date', () => {
  let d = { clinicians: [{ id: 'n', name: 'Nicola' }], plannedAbsences: [] };
  d = recordStatusChange(d, 'n', 'left_winddown', { startDate: '2027-03-31' });
  expect(d.staffPlan.events[0]).toMatchObject({ type: 'leave', month: '2027-03', startDate: '2027-03-31', endDate: '2027-03-31' });
});

test('leave added by hand for four weeks or more counts as a long absence', () => {
  const g = run({ absences: [abs('l', '2026-11-01', '2028-01-01', 'Other leave'), abs('n', '2027-02-01', '2027-02-05', 'Holiday'), abs('e', '2027-02-01', '2027-02-28', 'Maternity leave')] });
  expect(g.map((x) => [x.name, x.long])).toEqual([['Elaine', true], ['Laura', true], ['Nicola', false]]);
});

test('a change that follows a hand-entered absence is not listed beside it', () => {
  const a = abs('l', '2026-11-01', '2028-01-01', 'Maternity leave');
  const ev = { id: 'f', type: 'temp_leave', personRef: 'l', month: '2026-11', toMonth: '2028-01', startDate: '2026-11-01', endDate: '2028-01-01', absenceStart: '2026-11-01', absenceId: a.id, linked: 'absence' };
  const g = run({ absences: [a], events: [ev], canEdit: true });
  expect(g).toHaveLength(1);
  expect(g[0].items.map((i) => i.kind)).toEqual(['absence']);
  expect(g[0].items[0].editable).toBe(true);
});

test('undoing or moving a long absence on Buddy cover reaches the change on Staff changes', () => {
  const base = { clinicians: [{ id: 'l', name: 'Laura', status: 'active' }], plannedAbsences: [], staffPlan: { plannedPeople: [], events: [] } };
  const set = recordStatusChange(base, 'l', 'long_term_sick', { startDate: '2027-02-01', untilDate: '2027-08-01', by: 'T' });
  expect(set.staffPlan.events).toHaveLength(1);
  const moved = adjustTransition(set, 'l', '2027-05-01', { by: 'T' });
  expect(moved.staffPlan.events[0]).toMatchObject({ type: 'temp_leave', startDate: '2027-02-01', endDate: '2027-05-01', toMonth: '2027-05' });
  const undone = undoTransition(moved, 'l', { by: 'T' });
  expect(undone.staffPlan.events).toEqual([]);
});
