'use client';

// NhsBenchmarkRibbon: the panel that closes Today. This practice's monthly
// online consultation demand beside its PCN average and the national
// average, all as requests per 1,000 patients per reporting weekday, so
// practices of different sizes compare like for like.
//
// Data sources:
//   - nhs_oc_baseline                  (this practice's own row + list_size)
//   - nhs_oc_baseline_pcn_summary      (PCN per-1000 averages)
//   - nhs_oc_baseline_national_summary (national per-1000 averages)
//   - practices.list_size              (this practice's local list_size — preferred)
//
// If list_size is unknown for a practice, that practice doesn't contribute
// to the per-1000 averages but still shows in raw counts. The summary views
// surface practices_with_list_size so we can disclose backfill coverage.

import { useEffect, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { Chip } from '@/components/ui/slate';

const supabase = createClient();

export default function NhsBenchmarkRibbon({ odsCode, listSize, practiceSlug }) {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    if (!odsCode) {
      setState({ loading: false, error: 'no-ods' });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        // Take the newest month that actually HAS data, not simply the newest
        // month. NHS Digital publishes a row for a month before the figures
        // land, so the latest row is routinely total=0, days_with_data=0.
        // Reading that row made yourPer1000 null and the ribbon then told
        // every practice to go and set a list size they had already set.
        const { data: ownRow, error: ownErr } = await supabase
          .from('nhs_oc_baseline')
          .select('total, days_with_data, list_size, pcn_code, month')
          .eq('ods_code', odsCode)
          .gt('days_with_data', 0)
          .order('month', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (ownErr) throw ownErr;
        if (!ownRow) {
          if (!cancelled) setState({ loading: false, error: 'no-data' });
          return;
        }

        const month = ownRow.month;
        const effectiveListSize = listSize || ownRow.list_size || null;

        const [{ data: pcnRow, error: pcnErr }, { data: natRow, error: natErr }] = await Promise.all([
          ownRow.pcn_code
            ? supabase
                .from('nhs_oc_baseline_pcn_summary')
                .select('practice_count, practices_with_list_size, avg_per_1000_per_day, avg_total_per_practice, avg_days_with_data')
                .eq('month', month)
                .eq('pcn_code', ownRow.pcn_code)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          supabase
            .from('nhs_oc_baseline_national_summary')
            .select('practice_count, practices_with_list_size, avg_per_1000_per_day, avg_total_per_practice, avg_days_with_data')
            .eq('month', month)
            .maybeSingle(),
        ]);

        const yourPer1000 = effectiveListSize && ownRow.days_with_data
          ? (ownRow.total / ownRow.days_with_data) / effectiveListSize * 1000
          : null;

        // When backfill is incomplete, the views' calibrated avg_per_1000_per_day
        // may be null. Fall back to an estimate computed from raw totals divided
        // by the typical UK GP practice list size (~9,665 patients per NHS Digital).
        const UK_AVG_LIST_SIZE = 9665;
        function calibratedOrEstimate(row) {
          if (!row) return { value: null, estimated: false };
          const calibrated = row.avg_per_1000_per_day != null ? Number(row.avg_per_1000_per_day) : null;
          if (calibrated != null) return { value: calibrated, estimated: false };
          if (row.avg_total_per_practice != null && Number(row.avg_days_with_data) > 0) {
            const rawPerDay = Number(row.avg_total_per_practice) / Number(row.avg_days_with_data);
            return { value: (rawPerDay / UK_AVG_LIST_SIZE) * 1000, estimated: true };
          }
          return { value: null, estimated: false };
        }
        const pcn = calibratedOrEstimate(pcnRow);
        const nat = calibratedOrEstimate(natRow);

        if (!cancelled) {
          setState({
            loading: false,
            month,
            yourPer1000,
            yourListSize: effectiveListSize,
            pcnPer1000: pcn.value,
            pcnEstimated: pcn.estimated,
            natPer1000: nat.value,
            natEstimated: nat.estimated,
            pcnPracticeCount: pcnRow?.practice_count || 0,
            pcnWithListSize: pcnRow?.practices_with_list_size || 0,
            // A comparison that failed to load is said, not left out silently.
            compareError: (pcnErr || natErr)?.message || null,
          });
        }
      } catch (err) {
        if (!cancelled) setState({ loading: false, error: err.message || 'fetch-failed' });
      }
    })();
    return () => { cancelled = true; };
  }, [odsCode, listSize]);

  // No ODS code: there is nothing to look up and nothing to say.
  if (!odsCode || state.error === 'no-ods') return null;

  if (state.loading) {
    return (
      <Shell>
        <p className="sl-d" role="status" style={{ margin: 0, padding: '14px 20px', minHeight: 88 }}>Loading the NHS figures…</p>
      </Shell>
    );
  }

  if (state.error === 'no-data') {
    return (
      <Shell>
        <p className="sl-d" style={{ margin: 0, padding: '14px 20px', maxWidth: '70ch', lineHeight: 1.5 }}>
          NHS England has not published online consultation figures for this practice (ODS code {odsCode}), so there is nothing to compare yet. They appear here once it does.
        </p>
      </Shell>
    );
  }
  if (state.error) {
    return (
      <Shell>
        <p role="alert" style={{ margin: 0, padding: '14px 20px', color: 'var(--sl-short-fg)', lineHeight: 1.5 }}>
          The NHS benchmark figures could not be loaded: {state.error}. The rest of this page is not affected.
        </p>
      </Shell>
    );
  }

  const { month, yourPer1000, yourListSize, pcnPer1000, pcnEstimated, natPer1000, natEstimated, pcnPracticeCount, pcnWithListSize, compareError } = state;
  const monthLabel = formatMonthYear(month);

  if (yourPer1000 == null) {
    // Say which of the two things is actually missing: the list size, or
    // figures in the published month.
    return (
      <Shell month={monthLabel}>
        <p className="sl-d" style={{ margin: 0, padding: '14px 20px', maxWidth: '70ch', lineHeight: 1.5 }}>
          {!yourListSize
            ? <>The comparison needs your practice list size. <a className="sl-link" style={{ fontSize: 'inherit' }} href={practiceSlug ? `/v4/practice/${practiceSlug}` : '/v4/dashboard'}>Set it in Practice settings, Details</a>.</>
            : <>The latest month NHS England has published has no figures in it for this practice, so there is nothing to compare yet.</>}
        </p>
      </Shell>
    );
  }

  const pcnCoverage = pcnPracticeCount > 0 ? Math.round((pcnWithListSize / pcnPracticeCount) * 100) : 0;
  const notes = [
    yourListSize ? `Your list size: ${yourListSize.toLocaleString('en-GB')}` : null,
    (pcnEstimated || natEstimated) ? 'Figures marked est. assume the UK average list size, because the real ones are not all recorded yet' : null,
    !(pcnEstimated || natEstimated) && pcnPer1000 != null && pcnCoverage < 80 && pcnCoverage > 0 ? `The PCN average covers ${pcnWithListSize} of its ${pcnPracticeCount} practices so far` : null,
  ].filter(Boolean);

  return (
    <Shell month={monthLabel}>
      <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, padding: 14 }}>
        <Figure label="This practice" value={yourPer1000} />
        {pcnPer1000 != null && <Figure label="PCN average" value={pcnPer1000} yours={yourPer1000} estimated={pcnEstimated} />}
        {natPer1000 != null && <Figure label="National average" value={natPer1000} yours={yourPer1000} estimated={natEstimated} />}
      </div>
      {notes.length > 0 && <p className="sl-d" style={{ margin: 0, padding: '0 20px 14px', fontSize: 13, lineHeight: 1.5 }}>{notes.join('. ')}.</p>}
      {compareError && <p role="alert" style={{ margin: 0, padding: '0 20px 14px', fontSize: 13, color: 'var(--sl-short-fg)' }}>An average to compare against could not be loaded: {compareError}.</p>}
    </Shell>
  );
}

// The panel every state is drawn in, so the page does not change shape as
// the figures arrive.
function Shell({ month, children }) {
  return (
    <section className="sl-panel" aria-label="NHS demand benchmark">
      <div className="sl-head">
        <span style={{ lineHeight: 1.25, minWidth: 0 }}>
          <h2 className="sl-title">NHS demand benchmark</h2>
          <span className="sl-d" style={{ fontSize: 13 }}>Online consultation requests per 1,000 patients, per working day{month ? ` · ${month}` : ''}</span>
        </span>
      </div>
      {children}
    </section>
  );
}

// One figure. A comparison also says how this practice sits against it, in
// words, so the direction does not rest on a sign or a colour.
function Figure({ label, value, yours, estimated }) {
  const fmt = (n) => (n >= 100 ? Math.round(n).toLocaleString('en-GB') : n.toFixed(1));
  const delta = yours != null && value ? ((yours - value) / value) * 100 : null;
  const gap = delta == null ? null : Math.abs(delta) < 1 ? 'You are level with this' : `You are ${Math.round(Math.abs(delta))}% ${delta > 0 ? 'above' : 'below'} this`;
  return (
    <div className="sl-in" style={{ padding: '10px 14px', lineHeight: 1.3 }}>
      <div className="sl-sb sl-d" style={{ fontSize: 13 }}>
        {label}
        {estimated && <Chip tone="tight" title="Estimated using the UK average list size" style={{ fontSize: 12, padding: '0 6px' }}>est.</Chip>}
      </div>
      <div className="sl-h" style={{ fontSize: 26, fontWeight: 500, color: 'var(--g-text-max)' }}>{fmt(value)}</div>
      <div className="sl-d" style={{ fontSize: 13 }}>{gap || 'requests per 1,000 a day'}</div>
    </div>
  );
}

function formatMonthYear(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  } catch {
    return dateStr;
  }
}
