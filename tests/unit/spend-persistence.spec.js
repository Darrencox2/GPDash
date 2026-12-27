// Locum spend rates and review-queue decisions must survive a reload.
//
// The page (components/workforce/SpendTracker.js) has always written
// `spendRates` and `spendDecisions` onto the dashboard document, but the
// adapter never returned them and the save route never stored
// them, so every rate and every confirm / not-an-extra decision was lost on
// the next load. They now live in practice_settings.extras beside staffPlan.
// These tests pin the read half; the write half is in app/api/v4/data.
import { test, expect } from '@playwright/test';
import { adaptToV3Shape } from '../../lib/v4-data.js';
import { computeMonthlySpend, currentRate } from '../../lib/spend.js';

const base = (extras) => ({
  practice: { id: 'p1' },
  clinicians: [],
  workingPatterns: [],
  absences: [],
  settings: extras === undefined ? null : { extras },
});

const RATES = {
  locums: { 'c-locum': [{ from: '2026-01-01', rate: 420 }] },
  gpExtraDefault: [{ from: '2026-01-01', rate: 380 }],
  gpExtra: { 'c-gp': [{ from: '2026-06-01', rate: 400 }] },
};
const DECISIONS = {
  'c-gp|2026-12-08|M': { verdict: 'extra', name: 'Dr A', slotLabel: 'Morning', date: '2026-12-08', by: 'Sam Hill', at: '2026-12-09T09:00:00.000Z' },
  'c-gp|2026-12-09|A': { verdict: 'not', name: 'Dr A', slotLabel: 'Afternoon', date: '2026-12-09', by: null, at: '2026-12-09T09:01:00.000Z' },
};

test.describe('adaptToV3Shape: locum spend', () => {
  test('returns the stored rate card and decisions unchanged', () => {
    const out = adaptToV3Shape(base({ spendRates: RATES, spendDecisions: DECISIONS, staffPlan: { people: [] } }));
    expect(out.spendRates).toEqual(RATES);
    expect(out.spendDecisions).toEqual(DECISIONS);
    // The neighbour it is stored beside is untouched.
    expect(out.staffPlan).toEqual({ people: [] });
  });

  test('is null, not undefined, when nothing has been stored', () => {
    // null keeps the key present on the document, so the page spreads it
    // (`{ ...(data.spendDecisions || {}) }`) and the first save writes it.
    for (const v4 of [base(undefined), base({}), base({ staffPlan: null })]) {
      const out = adaptToV3Shape(v4);
      expect(out.spendRates).toBeNull();
      expect(out.spendDecisions).toBeNull();
    }
  });

  test('the loaded shape is what lib/spend reads', () => {
    const out = adaptToV3Shape(base({ spendRates: RATES, spendDecisions: DECISIONS }));
    expect(currentRate(out.spendRates.gpExtraDefault)).toBe(380);
    expect(currentRate(out.spendRates.locums['c-locum'])).toBe(420);
    // No EMIS data: the month is empty rather than a crash on the new keys.
    const month = computeMonthlySpend({ huddleData: { dates: [] }, data: out, month: '2026-12' });
    expect(month.grandTotal).toBe(0);
  });
});
