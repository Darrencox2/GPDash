'use client';

// DemandUpload — drag-drop CSV upload for demand history.
// Auto-detects which online-consultation tool the file came from
// (AskMyGP, Anima, …), parses with the appropriate parser, upserts
// into demand_history with the right `source` tag, then recalibrates
// the model and writes to practice_settings.demand_settings. All in
// one go.

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { parseDemandFile, SUPPORTED_SOURCES } from '@/lib/demand-parsers';
import { recalibrateDemandModel } from '@/lib/demand-recalibration';
import { getSchoolHolidaysForLEA } from '@/lib/school-holidays-by-lea';
import DemandComparisonPanel from './DemandComparisonPanel';
import { markSaved } from './settingsStore';
import { Facts, Note, fmtDate } from './parts';

export default function DemandUpload({ practiceId, demandSettings, history, onUploadSuccess, listSize }) {
  const supabase = createClient();
  const router = useRouter();
  const fileInput = useRef(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState(null); // { added, skipped, errors, totalRows, calibration, source }
  const [error, setError] = useState('');

  async function handleFile(file) {
    if (!file) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      // 1. Auto-detect format + parse
      const { source, sourceLabel, parsed } = await parseDemandFile(file);
      if (!source) {
        setError(parsed.errors[0] || 'Could not recognise this file format');
        setBusy(false);
        return;
      }
      if (!parsed.summary || parsed.rows.length === 0) {
        setError(parsed.errors[0] || 'No data rows found in file');
        setBusy(false);
        return;
      }

      // 2. Upsert into demand_history. Schema constraint is
      //    `unique (practice_id, date)` — one row per practice per
      //    date, regardless of source. A re-upload (even from a
      //    different tool) overwrites: the `source` column records
      //    who provided the winning data point. If a practice ever
      //    runs parallel pilots and needs to combine multiple
      //    sources per date, we'd drop the unique constraint and
      //    sum at read-time — not today's problem.
      const records = parsed.rows.map(r => ({
        practice_id: practiceId,
        date: r.date,
        request_count: r.count,
        source,
      }));
      // Chunk to avoid request size limits
      const chunkSize = 500;
      let inserted = 0;
      for (let i = 0; i < records.length; i += chunkSize) {
        const chunk = records.slice(i, i + chunkSize);
        const { error: upErr } = await supabase
          .from('demand_history')
          .upsert(chunk, { onConflict: 'practice_id,date' });
        if (upErr) throw upErr;
        inserted += chunk.length;
      }

      // 3. Re-fetch ALL demand_history for this practice (across sources) to recalibrate
      const { data: allRows, error: fetchErr } = await supabase
        .from('demand_history')
        .select('date, request_count')
        .eq('practice_id', practiceId)
        .order('date', { ascending: true });
      if (fetchErr) throw fetchErr;

      // 4. Recalibrate
      // Get the practice's LEA holiday ranges from existing demand_settings,
      // or fall back to England-average if not set
      const holidays = (demandSettings?.schoolHolidayRanges)
        ? demandSettings.schoolHolidayRanges
        : getSchoolHolidaysForLEA(demandSettings?.lea).ranges;
      const calibration = recalibrateDemandModel(
        (allRows || []).map(r => ({ date: r.date, count: r.request_count })),
        holidays
      );

      // 5. Save to demand_settings (preserve LEA + holiday ranges from previous)
      const newDemandSettings = {
        ...(demandSettings || {}),
        ...(calibration.sufficient ? {
          baseline: calibration.baseline,
          growthPerDay: calibration.growthPerDay,
          referenceDate: calibration.referenceDate,
          dowEffects: calibration.dowEffects,
          monthEffects: calibration.monthEffects,
          monthEffectsAvailable: calibration.monthEffectsAvailable,
          sampleSize: calibration.sampleSize,
          spanDays: calibration.spanDays,
          lastCalibratedAt: new Date().toISOString(),
        } : {
          insufficientData: true,
          sampleSize: calibration.sampleSize,
          lastUploadAt: new Date().toISOString(),
        }),
      };

      // We use upsert here too because practice_settings might not have a
      // row yet for new practices
      const { error: settingsErr } = await supabase
        .from('practice_settings')
        .upsert(
          { practice_id: practiceId, demand_settings: newDemandSettings },
          { onConflict: 'practice_id' }
        );
      if (settingsErr) throw settingsErr;

      // Snapshot of pre-upload settings for the comparison panel.
      // We need this BEFORE the upsert + recalibration overwrites
      // demand_settings, so the comparison answers the honest question
      // "how well did your existing model predict this new batch?"
      // rather than the incestuous "how well does the new model
      // (re-fit to include this batch) fit the batch it was just fit
      // to?". Captured here as a plain copy.
      const preUploadSettings = demandSettings ? { ...demandSettings } : null;

      setResult({
        rowsInFile: parsed.rows.length,
        rowsTotal: (allRows || []).length,
        earliest: parsed.summary.earliest,
        latest: parsed.summary.latest,
        parseErrors: parsed.errors,
        calibration,
        source,
        sourceLabel,
        // Anima parser also returns proxyEvents / directEvents for
        // info — surface them when present so users can see the mix.
        totalEvents: parsed.summary.totalEvents,
        proxyEvents: parsed.summary.proxyEvents,
        directEvents: parsed.summary.directEvents,
        // For the comparison panel
        uploadedRows: parsed.rows,
        preUploadSettings,
        schoolHolidayRanges: holidays,
      });
      // Tell the wizard (or any other parent that cares) we just uploaded
      // demand data — so it can flip its "step done" indicator without
      // waiting for a page refresh. No-op for the standard practice
      // management page since it doesn't pass this prop.
      markSaved();
      onUploadSuccess?.();
      router.refresh();
    } catch (e) {
      setError(e?.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  }

  function onDrop(e) {
    e.preventDefault();
    setDrag(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  const fmt = (n) => (n == null ? 'none' : n > 0 ? `+${n}` : String(n));
  const days = (history || []).reduce((n, h) => n + (Number(h.row_count) || 0), 0);

  return (
    <div>
      {/* What is already on file */}
      {history && history.length > 0 && (
        <Note tone="mute" style={{ marginBottom: 12 }}>
          <strong style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>Already uploaded:</strong>{' '}
          {days > 0 ? `${days.toLocaleString('en-GB')} ${days === 1 ? 'day' : 'days'} of data` : 'demand history'}
          {history[0]?.earliest_date && <>, {fmtDate(history[0].earliest_date)} to {fmtDate(history[0].latest_date)}</>}
          {history.length > 1 && <>. Sources: {history.map((h) => h.source).join(', ')}</>}
        </Note>
      )}

      {/* Drop zone: a button, so it can be reached and pressed from the keyboard */}
      <button
        type="button"
        disabled={busy}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        onClick={() => fileInput.current?.click()}
        style={{
          display: 'block', width: '100%', padding: '22px 16px', textAlign: 'center', fontFamily: 'inherit',
          background: drag ? 'var(--sl-over-soft)' : 'var(--g-tile)',
          border: `2px dashed ${drag ? 'var(--sl-over)' : 'var(--sl-btn-bd)'}`,
          borderRadius: 12, cursor: busy ? 'wait' : 'pointer', color: 'var(--g-text-hi)',
        }}
      >
        <span style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>
          {busy ? 'Uploading and recalibrating…' : 'Drop a CSV here, or choose a file'}
        </span>
        <span className="sl-d" style={{ display: 'block', fontSize: 13, marginTop: 4 }}>
          Works with {SUPPORTED_SOURCES.map((s) => s.label).join(' and ')} exports
        </span>
      </button>
      <input
        ref={fileInput}
        type="file"
        accept=".csv,.txt,text/csv"
        aria-label="Demand history CSV file"
        onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ''; }}
        className="hidden"
      />

      {error && <Note tone="short" style={{ marginTop: 12 }}>The upload did not go through. {error}</Note>}

      {result && !error && (
        <div className="sl-in" style={{ marginTop: 12, padding: '14px 16px' }}>
          <div className="sl-r" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
            <span className="sl-chip sl-chip-ok">Uploaded</span>
            {result.sourceLabel && <span className="sl-d" style={{ fontSize: 13 }}>Recognised as {result.sourceLabel}</span>}
          </div>
          <Facts items={[
            ['Days in this file', result.rowsInFile.toLocaleString('en-GB')],
            ['Date range', `${fmtDate(result.earliest)} to ${fmtDate(result.latest)}`],
            ['Total days on file', result.rowsTotal.toLocaleString('en-GB')],
            ['Submissions', result.totalEvents != null
              ? `${result.totalEvents.toLocaleString('en-GB')} in total${result.proxyEvents != null && result.directEvents != null ? ` (${result.directEvents.toLocaleString('en-GB')} direct, ${result.proxyEvents.toLocaleString('en-GB')} entered by staff)` : ''}`
              : null],
          ]} />
          {result.calibration?.sufficient ? (
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--sl-line)' }}>
              <div className="sl-k" style={{ marginBottom: 8 }}>Calibration applied</div>
              <Facts items={[
                ['Baseline', `${result.calibration.baseline} requests a day`],
                ['Growth', `${(result.calibration.growthPerDay * 365).toFixed(1)} requests a year`],
                ['By weekday', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, i) => `${d} ${fmt(result.calibration.dowEffects[i])}`).join(', ')],
                ['Seasonal effects', result.calibration.monthEffectsAvailable
                  ? 'Fitted (nine months of data or more)'
                  : `Not yet: needs nine months of data, has ${(result.calibration.spanDays / 30).toFixed(0)}`],
              ]} />
            </div>
          ) : (
            <Note tone="tight" style={{ marginTop: 12 }}>
              Not enough data to calibrate yet. Keep uploading{result.calibration?.reason ? ` (${result.calibration.reason})` : ''}.
            </Note>
          )}
          {result.parseErrors.length > 0 && (
            <details className="sl-d" style={{ marginTop: 10, fontSize: 13 }}>
              <summary className="cursor-pointer" style={{ minHeight: 32 }}>
                {result.parseErrors.length} {result.parseErrors.length === 1 ? 'row' : 'rows'} could not be read
              </summary>
              <ul style={{ marginTop: 6, paddingLeft: 18, lineHeight: 1.5 }}>
                {result.parseErrors.slice(0, 10).map((e, i) => <li key={i}>{e}</li>)}
                {result.parseErrors.length > 10 && <li>and {result.parseErrors.length - 10} more</li>}
              </ul>
            </details>
          )}

          {/* How well the model as it stood before this upload predicted
              the days in it. Says so itself on a first upload. */}
          <DemandComparisonPanel
            uploadedRows={result.uploadedRows}
            preUploadSettings={result.preUploadSettings}
            schoolHolidayRanges={result.schoolHolidayRanges}
            listSize={listSize}
          />
        </div>
      )}
    </div>
  );
}
