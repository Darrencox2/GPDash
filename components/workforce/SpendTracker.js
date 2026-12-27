'use client';
import { confirmDialog } from '@/components/ui';
// Locum spend tracker.
//
// Month-on-month locum spend from two sources: actual locums (sessions x
// per-locum rate) and regular GPs doing confirmed extra sessions (review
// queue - the human confirms or denies each candidate; a swap is not an
// extra). Session detection uses the three-zone M/A/E model in lib/spend.js
// with deliberate buffer gaps so duty overlaps never misclassify.
//
// Rates: per-locum, plus a practice-wide default for GP extras with
// optional per-GP overrides. Monthly totals are live - the review queue is
// the human control, so months need no separate sign-off.

import { useState, useMemo, useEffect } from 'react';
import { EmptyState } from '@/components/ui';
import { PageTop, Panel, Seg, Stat, StatRow } from '@/components/ui/slate';
import ReviewQueue from '@/components/workforce/spend/ReviewQueue';
import { gbp, MonthBars, RecentDecisions, RatesPanel, MonthDetail } from '@/components/workforce/spend/SpendPanels';
import { spendHeadline } from '@/lib/headline';
import { canEditPracticeData } from '@/lib/permissions';
import { logEvent } from '@/lib/data';
import {
  findCandidateExtras, computeMonthlySpend, availableMonths,
  isLocum, currentRate, withRateStep, findUnclassifiedNames, rateForDate, SLOTS,
} from '@/lib/spend';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Who is signed in, for the "by" on a decision. The server render hands the
// page a display name (the linked clinician, else the profile name); a later
// refetch of the data carries only the linked clinician and the email.
const signedInName = (data) => {
  const v = data?._v4 || {};
  return v.userDisplayName || v.userName || v.linkedClinicianName || v.userEmail || null;
};
const thisMonth = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; };
const monthShort = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
};
const quarterOf = (m) => { const [y, mo] = m.split('-').map(Number); return `${y}-${Math.floor((mo - 1) / 3)}`; };
const monthLabel = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
};

export default function SpendTracker({ data, saveData, huddleData, setActiveSection, requestedOpen }) {
  const canEdit = canEditPracticeData(data);
  const months = useMemo(() => availableMonths(huddleData), [huddleData]);
  const [month, setMonth] = useState(months[0]);
  const [showRates, setShowRates] = useState(false);
  // The page's own two views: the spend picture, or the whole review queue.
  const [view, setView] = useState('spend');
  // Arriving from Settings with the rate card asked for.
  useEffect(() => { if (requestedOpen?.key === 'locum-rates') setShowRates(true); }, [requestedOpen]);

  const rates = data?.spendRates || {};
  const clinicians = Array.isArray(data?.clinicians) ? data.clinicians : [];
  const locums = clinicians.filter((c) => c.status !== 'left' && isLocum(c));

  const candidates = useMemo(
    () => (huddleData ? findCandidateExtras({ huddleData, data }) : []),
    [huddleData, data]
  );
  const unclassified = useMemo(
    () => (huddleData ? findUnclassifiedNames({ huddleData, data }) : []),
    [huddleData, data]
  );
  const trend = useMemo(() => {
    if (!huddleData) return [];
    return [...months].reverse().map((m) => {
      const sp = computeMonthlySpend({ huddleData, data, month: m });
      return { month: m, total: sp.grandTotal, spend: sp, label: m === thisMonth() ? `${monthShort(m)} so far` : monthShort(m) };
    });
  }, [huddleData, data, months]);

  const exportCsv = () => {
    if (!spend) return;
    const rows = [['Type', 'Name', 'Detail', 'Sessions', 'Rate', 'Total']];
    spend.locumLines.forEach((l) => rows.push(['Locum', l.name, '', l.sessions, l.rate.toFixed(2), l.total.toFixed(2)]));
    spend.extraLines.forEach((l) => rows.push(['GP extra', l.name, `${l.date} ${l.slotLabel}`, 1, l.rate.toFixed(2), l.total.toFixed(2)]));
    rows.push([]);
    rows.push(['Total', '', '', '', '', spend.grandTotal.toFixed(2)]);
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `locum-spend-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const spend = useMemo(
    () => (huddleData && month ? computeMonthlySpend({ huddleData, data, month }) : null),
    [huddleData, data, month]
  );

  // The quarter the chosen month sits in, summed from the same monthly
  // figures the chart draws (only months there is EMIS data for).
  const quarter = useMemo(() => {
    if (!month) return null;
    const inQ = trend.filter((t) => quarterOf(t.month) === quarterOf(month));
    if (!inQ.length) return null;
    const first = inQ[0].month, last = inQ[inQ.length - 1].month;
    return {
      total: inQ.reduce((s, t) => s + t.total, 0),
      current: quarterOf(thisMonth()) === quarterOf(month),
      range: first === last ? monthLabel(first) : `${monthShort(first)} to ${monthShort(last)}`,
    };
  }, [trend, month]);

  // Who the month's money mostly went on, when one name is over half of it.
  const mostOf = useMemo(() => {
    if (!spend || !(spend.grandTotal > 0)) return null;
    const byName = new Map();
    [...spend.locumLines, ...spend.extraLines].forEach((l) => byName.set(l.name, (byName.get(l.name) || 0) + l.total));
    const top = [...byName.entries()].sort((a, b) => b[1] - a[1])[0];
    return top && top[1] > spend.grandTotal / 2 ? top[0] : null;
  }, [spend]);

  // Recent decisions, each paid extra with what it cost (the same rate
  // rule as the monthly total: the GP's own rate, else the practice default,
  // as in force on the day).
  const recentAll = useMemo(() => Object.entries(data?.spendDecisions || {})
    .map(([key, d]) => {
      const [clinicianId, iso] = key.split('|');
      const amount = d?.verdict === 'extra'
        ? (rateForDate((data?.spendRates?.gpExtra || {})[clinicianId], iso) || rateForDate(data?.spendRates?.gpExtraDefault, iso))
        : 0;
      return { key, ...d, amount, rateMissing: d?.verdict === 'extra' && !amount };
    })
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 12), [data?.spendDecisions, data?.spendRates]);

  const decide = (cand, verdict) => {
    if (!canEdit) return;
    const decisions = { ...(data.spendDecisions || {}) };
    decisions[cand.key] = {
      verdict, // 'extra' | 'not'
      name: cand.name,
      slotLabel: cand.slotLabel,
      date: cand.date,
      by: signedInName(data),
      at: new Date().toISOString(),
    };
    const next = { ...data, spendDecisions: decisions };
    saveData(logEvent(next, 'settings',
      `Locum spend: ${cand.name} ${cand.slotLabel.toLowerCase()} session on ${cand.date} marked ${verdict === 'extra' ? 'as a paid extra' : 'as not an extra (a swap, for example)'}`));
  };

  // Decide a whole group (one clinician, one week) at once. Each session
  // keeps its own decision so any one can be undone from Recent decisions;
  // the audit log gets one line for the group.
  const decideGroup = (group, verdict) => {
    if (!canEdit) return;
    const decisions = { ...(data.spendDecisions || {}) };
    const at = new Date().toISOString();
    const by = signedInName(data);
    group.items.forEach((c) => { decisions[c.key] = { verdict, name: c.name, slotLabel: c.slotLabel, date: c.date, by, at, group: true }; });
    const next = { ...data, spendDecisions: decisions };
    saveData(logEvent(next, 'settings',
      `Locum spend: ${group.name}, ${group.items.length} session${group.items.length === 1 ? '' : 's'} in the week of ${group.weekStart} marked ${verdict === 'extra' ? (group.items.length === 1 ? 'as a paid extra' : 'as paid extras') : (group.items.length === 1 ? 'as not an extra (a swap, for example)' : 'as not extras (swaps, for example)')}`));
  };

  // The queue reads as one row per clinician per week, not one per session.
  // Twenty-seven rows that each said the same sentence about the same
  // person were the queue at its worst; a person's week is the unit the
  // decision is actually made at.
  const groups = useMemo(() => {
    const byKey = new Map();
    for (const c of candidates) {
      const d = new Date(c.date + 'T12:00:00');
      const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const weekStart = mon.toISOString().slice(0, 10);
      const key = `${c.name}|${weekStart}`;
      if (!byKey.has(key)) byKey.set(key, { key, name: c.name, weekStart, weekLabel: mon.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), items: [], weekTotal: c.weekTotal, expectedWeekly: c.expectedWeekly });
      byKey.get(key).items.push(c);
    }
    const out = [...byKey.values()];
    for (const g of out) {
      g.items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)));
      g.allSwap = g.items.every((c) => c.likelySwap);
      g.allExtra = g.items.every((c) => !c.likelySwap);
    }
    out.sort((a, b) => (a.weekStart < b.weekStart ? 1 : a.weekStart > b.weekStart ? -1 : a.name.localeCompare(b.name)));
    return out;
  }, [candidates]);
  const [openGroups, setOpenGroups] = useState(() => new Set());
  const toggleGroup = (key) => setOpenGroups((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  // Bulk action: mark every likely-swap candidate as not-an-extra in one
  // go. Each decision is stored individually (so each is individually
  // undoable from Recent decisions) but the audit log gets ONE summary
  // entry - dozens of identical lines would drown the 500-entry log.
  const clearLikelySwaps = async () => {
    if (!canEdit) return;
    const swaps = candidates.filter((c) => c.likelySwap);
    if (!swaps.length) return;
    if (!(await confirmDialog({ title: `Mark ${plural(swaps.length, 'likely swap', 'likely swaps')} as not ${swaps.length === 1 ? 'an extra' : 'extras'}?`, message: 'Each one goes to Recent decisions, where it can be undone on its own.', confirmLabel: swaps.length === 1 ? 'Mark it' : 'Mark all' }))) return;
    const decisions = { ...(data.spendDecisions || {}) };
    const at = new Date().toISOString();
    const by = signedInName(data);
    swaps.forEach((c) => {
      decisions[c.key] = { verdict: 'not', name: c.name, slotLabel: c.slotLabel, date: c.date, by, at, bulk: true };
    });
    const next = { ...data, spendDecisions: decisions };
    saveData(logEvent(next, 'settings',
      `Locum spend: ${plural(swaps.length, 'likely swap', 'likely swaps')} marked as not extras in bulk (${[...new Set(swaps.map((c) => c.name))].slice(0, 6).join(', ')}${new Set(swaps.map((c) => c.name)).size > 6 ? ' and others' : ''})`));
  };

  // Undo a decision - the candidate returns to the review queue. Audited.
  const undoDecision = (key) => {
    if (!canEdit) return;
    const decisions = { ...(data.spendDecisions || {}) };
    const dec = decisions[key];
    if (!dec) return;
    delete decisions[key];
    const next = { ...data, spendDecisions: decisions };
    saveData(logEvent(next, 'settings',
      `Locum spend: decision undone for ${dec.name || key} (${[dec.date, dec.slotLabel].filter(Boolean).join(' ')}), back in the review queue`));
  };

  const setRate = (path, id, value) => {
    if (!canEdit) return;
    const todayIso = new Date().toISOString().slice(0, 10);
    const next = { ...(data.spendRates || {}) };
    const n = Math.max(0, Number(value) || 0);
    if (path === 'gpExtraDefault') {
      if (currentRate(next.gpExtraDefault) === n) return;
      next.gpExtraDefault = withRateStep(next.gpExtraDefault, n, todayIso);
    } else {
      next[path] = { ...(next[path] || {}) };
      if (currentRate(next[path][id]) === n) return;
      next[path][id] = withRateStep(next[path][id], n, todayIso);
      if (!next[path][id].length) delete next[path][id];
    }
    const who = path === 'gpExtraDefault' ? 'practice-wide GP extra default'
      : `${(clinicians.find((c) => c.id === id) || {}).name || id} (${path === 'locums' ? 'locum' : 'GP extra'})`;
    saveData(logEvent({ ...data, spendRates: next }, 'settings',
      n ? `Locum spend: session rate for ${who} set to £${n}` : `Locum spend: session rate for ${who} cleared`));
  };

  if (!huddleData?.dates?.length) {
    return (
      <div className="sl-page">
        <PageTop headline="Locum spend. No EMIS data yet." sub="Month-on-month spend on locums and extra GP sessions" />
        <Panel pad>
          <EmptyState title="No EMIS data yet" description="Spend is worked out from the sessions in your EMIS export. Upload one on the Today page and the months will appear here." />
        </Panel>
      </div>
    );
  }

  const locumSessions = spend ? spend.locumLines.reduce((s, l) => s + l.sessions, 0) : 0;
  const extras = spend ? spend.extraLines.length : 0;
  const h = spendHeadline({ total: spend?.grandTotal || 0, monthLabel: month ? monthLabel(month) : '', locumSessions, extras, toReview: candidates.length });
  const isNow = month === thisMonth();
  const review = view === 'review';

  const queue = (
    <ReviewQueue
      groups={groups} candidates={candidates} unclassified={unclassified} canEdit={canEdit}
      limit={review ? 20 : 5} openGroups={openGroups} toggleGroup={toggleGroup}
      decide={decide} decideGroup={decideGroup} clearLikelySwaps={clearLikelySwaps}
      onShowAll={review ? null : () => setView('review')}
      onRates={() => setShowRates((v) => !v)} ratesOpen={showRates}
      onRegister={typeof setActiveSection === 'function' ? () => setActiveSection('team-people') : null}
    />
  );

  return (
    <div className="sl-page" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PageTop
        className="!mb-0"
        headline={{ ...h, title: `Locum spend. ${h.title}` }}
        sub={mostOf ? `${mostOf} accounts for most of it` : null}
        actions={(
          <>
            <Seg label="Locum spend views" value={view} onChange={setView}
              options={[{ id: 'spend', label: 'Spend' }, { id: 'review', label: candidates.length ? `Review queue (${candidates.length})` : 'Review queue' }]} />
            <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" className="sl-btn" style={{ paddingRight: 8 }}>
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
            <button type="button" className="sl-btn" onClick={exportCsv} disabled={!spend} aria-label={`Export ${month ? monthLabel(month) : 'this month'} as a CSV file`} title="Download this month as a CSV file, for your accountant">Export</button>
          </>
        )}
      />

      {spend && (
        <StatRow min={150}>
          <Stat label={isNow ? 'This month so far' : monthLabel(month)} value={gbp(spend.grandTotal)}
            sub={`${locumSessions} locum, ${plural(extras, 'extra session', 'extra sessions')}`} />
          {quarter && <Stat label={quarter.current ? 'Quarter to date' : 'Quarter total'} value={gbp(quarter.total)} sub={quarter.range} />}
          <Stat label="Locum sessions" value={locumSessions} sub={`${gbp(spend.locumTotal)} in ${monthShort(month)}`} />
          <Stat label="Extra sessions" value={extras} sub={`${gbp(spend.extraTotal)} confirmed`} />
          <Stat label="To review" tone={candidates.length || unclassified.length ? 'tight' : null}
            value={candidates.length}
            sub={unclassified.length ? `sessions · ${plural(unclassified.length, 'name', 'names')} not yet classified` : 'sessions out of pattern'}
            onClick={() => setView('review')} title="Open the review queue" />
        </StatRow>
      )}

      {showRates && canEdit && (
        <RatesPanel locums={locums} rates={rates} setRate={setRate} onClose={() => setShowRates(false)}
          gpRows={clinicians.filter((c) => currentRate((rates.gpExtra || {})[c.id]) || spend?.extraLines.some((l) => l.id === c.id))} />
      )}

      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', alignItems: 'stretch' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          {queue}
          {!review && <MonthBars items={trend} month={month} onPick={setMonth} monthLabel={monthLabel} />}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <RecentDecisions recent={review ? recentAll : recentAll.slice(0, 6)} canEdit={canEdit} onUndo={undoDecision} />
          {!review && spend && <MonthDetail spend={spend} label={monthLabel(month)} />}
        </div>
      </div>
    </div>
  );
}
