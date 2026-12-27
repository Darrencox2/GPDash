'use client';

// RecentAccuracyCard — at-a-glance "is the model still tracking?" view
// on the practice settings → Demand tab. Fetches the most recent days
// of demand_history (default 30 weekdays), runs the CURRENT predictor
// over them, and renders the same comparison output we show after an
// upload — except labelled as recent-history rather than batch-specific.
//
// Fetches client-side rather than threading through the page load, so
// the tab is responsive even when the underlying table is large. Skips
// rendering if there's no prior calibration (the predictor would just
// fall back to the global Winscombe baseline and the comparison would
// be misleading).

import { useState, useEffect, useMemo } from 'react';
import { createClient } from '@/utils/supabase/client';
import DemandComparisonPanel from './DemandComparisonPanel';
import { Note, PROSE } from './parts';

export default function RecentAccuracyCard({
  practiceId,
  demandSettings,
  schoolHolidayRanges,
  listSize,
  // How many recent calendar days to pull. We pull a window then filter
  // to weekdays in the panel — so 60 calendar days roughly = ~42 weekdays.
  days = 60,
}) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!practiceId) return;
    if (!demandSettings || typeof demandSettings.baseline !== 'number') return;
    let cancelled = false;
    const supabase = createClient();
    const sinceIso = (() => {
      const d = new Date();
      d.setDate(d.getDate() - days);
      return d.toISOString().slice(0, 10);
    })();
    supabase
      .from('demand_history')
      .select('date, request_count')
      .eq('practice_id', practiceId)
      .gte('date', sinceIso)
      .order('date', { ascending: true })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { setErr(error.message); return; }
        setRows((data || []).map(r => ({ date: r.date, count: r.request_count })));
      });
    return () => { cancelled = true; };
  }, [practiceId, days, demandSettings]);

  // Effective school-holiday ranges to feed the predictor. The predictor
  // accepts these via options; the comparison panel passes them through.
  const effectiveHolidays = useMemo(() => {
    if (schoolHolidayRanges) return schoolHolidayRanges;
    return demandSettings?.schoolHolidayRanges || null;
  }, [schoolHolidayRanges, demandSettings]);

  // With no prior calibration the panel would compare against the built-in
  // baseline, which is misleading for a practice that has not had its own
  // model fitted. Say so instead.
  if (!demandSettings || typeof demandSettings.baseline !== 'number') {
    return (
      <p className="sl-d" style={PROSE}>
        Nothing to compare yet: the model has not been calibrated for this practice. Upload demand history above and this will show how well the prediction tracks it.
      </p>
    );
  }

  if (err) {
    return <Note tone="short">The recent demand history could not be loaded. {err}</Note>;
  }

  if (rows == null) {
    return <p className="sl-d" role="status" style={{ margin: 0, minHeight: 44, display: 'flex', alignItems: 'center' }}>Loading recent accuracy…</p>;
  }

  if (rows.length === 0) {
    return (
      <p className="sl-d" style={PROSE}>
        No demand history in the last {days} days. Upload a recent export above, or set up the automated import below, and this will show how well the prediction is tracking.
      </p>
    );
  }

  return (
    <div>
      <p className="sl-d" style={PROSE}>
        How the current model has tracked your actual demand over the last {rows.length} {rows.length === 1 ? 'day' : 'days'} on file. Weekdays only.
      </p>
      <DemandComparisonPanel
        uploadedRows={rows}
        settings={demandSettings}
        schoolHolidayRanges={effectiveHolidays}
        listSize={listSize}
        title="Predicted against actual"
        firstTimeMode="hide"
      />
    </div>
  );
}
