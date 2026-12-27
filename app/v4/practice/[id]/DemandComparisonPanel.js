'use client';

// DemandComparisonPanel — runs the predictor over a list of dated
// actuals and shows how well the model predicted them.
//
// Two callers today:
//
//   1. Post-upload (DemandUpload) — passes the PRE-upload demand_settings
//      so the comparison is genuine ("how well did your existing model
//      predict the new data?") rather than incestuous ("how well does the
//      model fit data it was just re-fit to?").
//
//   2. Persistent recent-accuracy card (RecentAccuracyCard) — passes the
//      CURRENT demand_settings as an at-a-glance "is the model still
//      tracking my practice?" view.
//
// First-time path: when settings has no baseline (no prior calibration),
// surfaces an explanatory message. Caller can also opt to hide the panel
// entirely via the `firstTimeMode` prop.

import { useMemo } from 'react';
import { predictDemand } from '@/lib/demandPredictor';
import { Facts, Note } from './parts';

const DOW_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

export default function DemandComparisonPanel({
  uploadedRows,
  settings,
  // Legacy alias for backwards compat — older callers passed preUploadSettings
  preUploadSettings,
  schoolHolidayRanges,
  listSize,
  title = 'Model accuracy on this batch',
  firstTimeMode = 'message', // 'message' shows explanatory text; 'hide' renders nothing
}) {
  const effectiveSettings = settings || preUploadSettings || null;
  const analysis = useMemo(() => {
    if (!effectiveSettings || typeof effectiveSettings.baseline !== 'number') {
      return { firstTime: true };
    }
    if (!Array.isArray(uploadedRows) || uploadedRows.length === 0) {
      return { empty: true };
    }

    // Filter out weekends / bank holidays — predictor returns 0/closed
    // and including them swamps the error metrics with zero-actual,
    // zero-predicted days that don't tell us anything about model fit.
    const points = [];
    for (const row of uploadedRows) {
      const date = row.date;
      const actual = Number(row.count) || 0;
      const out = predictDemand(date, null, {
        demandSettings: effectiveSettings,
        schoolHolidayRanges,
        listSize,
      });
      if (out.isWeekend || out.isBankHoliday) continue;
      const predicted = Math.max(0, Math.round(out.predicted));
      const error = actual - predicted;
      // dayOfWeekIndex matches predictor: 0=Mon..4=Fri
      const d = new Date(date + 'T00:00:00');
      const dow = (d.getDay() + 6) % 7;
      points.push({
        date,
        actual,
        predicted,
        error,
        absError: Math.abs(error),
        pctError: predicted > 0 ? (error / predicted) * 100 : null,
        dow,
        factors: out.factors,
      });
    }

    if (points.length === 0) {
      return { empty: true };
    }

    // Aggregate stats
    const n = points.length;
    const mae = sum(points.map(p => p.absError)) / n;
    const meanError = sum(points.map(p => p.error)) / n;
    const meanActual = sum(points.map(p => p.actual)) / n;
    const mapeValues = points.map(p => p.pctError).filter(v => v !== null);
    const mape = mapeValues.length > 0 ? sum(mapeValues.map(Math.abs)) / mapeValues.length : null;

    // Day-of-week bias: mean signed error per weekday
    const dowBias = DOW_NAMES.map((label, idx) => {
      const inDow = points.filter(p => p.dow === idx);
      if (inDow.length === 0) return { label, count: 0, meanError: null, meanActual: null };
      return {
        label,
        count: inDow.length,
        meanError: sum(inDow.map(p => p.error)) / inDow.length,
        meanActual: sum(inDow.map(p => p.actual)) / inDow.length,
      };
    });

    // Top outliers (largest absolute error)
    const outliers = [...points]
      .sort((a, b) => b.absError - a.absError)
      .slice(0, 5);

    return {
      points,
      n,
      mae,
      meanError,
      meanActual,
      mape,
      dowBias,
      outliers,
    };
  }, [uploadedRows, effectiveSettings, schoolHolidayRanges, listSize]);

  if (analysis.firstTime) {
    if (firstTimeMode === 'hide') return null;
    return (
      <Note tone="mute" style={{ marginTop: 12 }}>
        This is the first calibration for your practice, so there is no earlier model to compare against.
        After the next upload you will see how well the model predicted it.
      </Note>
    );
  }
  if (analysis.empty) return null;

  const { n, mae, meanError, mape, dowBias, outliers, points } = analysis;
  const biasDirection = meanError > 0 ? 'low' : meanError < 0 ? 'high' : 'on';
  const biasMag = Math.abs(meanError);

  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--sl-line)' }}>
      <div className="sl-k" style={{ marginBottom: 8 }}>{title}</div>

      <Facts style={{ marginBottom: 12 }} items={[
        ['Days compared', `${n} ${n === 1 ? 'weekday' : 'weekdays'}`],
        ['Average miss', `${mae.toFixed(1)} requests a day${mape != null ? ` (${mape.toFixed(0)}%)` : ''}`],
        ['Lean', biasMag < 0.5 ? 'On target' : `Predicted ${biasDirection} by ${biasMag.toFixed(1)} requests a day on average`],
      ]} />

      <ComparisonChart points={points} />

      {/* Lean by weekday */}
      <div style={{ marginTop: 12 }}>
        <div className="sl-d" style={{ fontSize: 13, marginBottom: 6 }}>By weekday: actual minus predicted (a minus means the prediction was too high)</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
          {dowBias.map((d) => {
            const flat = d.meanError == null || Math.abs(d.meanError) < 1;
            return (
              <div key={d.label} className="sl-in" style={{ padding: '8px 4px', textAlign: 'center' }}>
                <div className="sl-d" style={{ fontSize: 12, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{d.label}</div>
                <div className="sl-h" style={{ fontSize: 18, fontWeight: 500, marginTop: 2, color: flat ? 'var(--g-text-soft)' : d.meanError > 0 ? 'var(--sl-tight-fg)' : 'var(--sl-over-fg)' }}>
                  {d.meanError == null ? 'none' : (d.meanError > 0 ? '+' : '') + d.meanError.toFixed(0)}
                </div>
                <div className="sl-d" style={{ fontSize: 12 }}>{d.count} {d.count === 1 ? 'day' : 'days'}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* The days it missed by most */}
      {outliers.length > 0 && (
        <details style={{ marginTop: 12, fontSize: 13 }}>
          <summary className="cursor-pointer" style={{ minHeight: 32, color: 'var(--g-text-hi)' }}>
            The {outliers.length === 1 ? 'day' : `${outliers.length} days`} it missed by most
          </summary>
          <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {outliers.map((p) => (
              <div key={p.date} className="sl-in" style={{ padding: '8px 12px' }}>
                <div className="sl-sb" style={{ flexWrap: 'wrap', gap: '2px 12px' }}>
                  <span style={{ fontWeight: 500, color: 'var(--g-text-hi)' }}>{formatDate(p.date)}</span>
                  <span style={{ color: p.error > 0 ? 'var(--sl-tight-fg)' : 'var(--sl-over-fg)' }}>
                    {Math.abs(p.error)} {p.error > 0 ? 'more' : 'fewer'} than predicted
                  </span>
                </div>
                <div className="sl-d" style={{ marginTop: 2 }}>
                  Predicted <span style={{ color: 'var(--g-text-hi)' }}>{p.predicted}</span>, actual <span style={{ color: 'var(--g-text-hi)' }}>{p.actual}</span>
                </div>
                <FactorBreakdown factors={p.factors} />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function ComparisonChart({ points }) {
  if (!points || points.length === 0) return null;

  const W = 600;
  const H = 160;
  const PAD_L = 32;
  const PAD_R = 8;
  const PAD_T = 8;
  const PAD_B = 22;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;

  const maxY = Math.max(1, ...points.map((p) => Math.max(p.actual, p.predicted))) * 1.1;
  const yScale = (v) => PAD_T + innerH - (v / maxY) * innerH;
  const xScale = (i) => PAD_L + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);

  const predPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i)} ${yScale(p.predicted)}`).join(' ');
  const actualPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(i)} ${yScale(p.actual)}`).join(' ');

  // Y axis ticks: 0, mid, max
  const yTicks = [0, Math.round(maxY / 2), Math.round(maxY)];

  // X axis labels: first, middle, last
  const labelIndices = points.length <= 3
    ? points.map((_, i) => i)
    : [0, Math.floor(points.length / 2), points.length - 1];

  return (
    <div className="sl-in" style={{ padding: 10 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`Predicted and actual requests for ${points.length} ${points.length === 1 ? 'weekday' : 'weekdays'}, ${shortDate(points[0].date)} to ${shortDate(points[points.length - 1].date)}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}>
        {yTicks.map((y) => (
          <g key={y}>
            <line x1={PAD_L} y1={yScale(y)} x2={W - PAD_R} y2={yScale(y)} stroke="var(--sl-track)" strokeWidth="1" />
            <text x={PAD_L - 4} y={yScale(y) + 3} textAnchor="end" fontSize="11" style={{ fill: 'var(--g-text-mid)' }}>{y}</text>
          </g>
        ))}

        {/* Predicted: dashed, so the two lines differ by more than colour */}
        <path d={predPath} fill="none" stroke="var(--g-text-mid)" strokeWidth="1.5" strokeDasharray="5 4" strokeLinejoin="round" />
        {/* Actual */}
        <path d={actualPath} fill="none" stroke="var(--accent-2)" strokeWidth="2" strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={p.date} cx={xScale(i)} cy={yScale(p.actual)} r="2.5" fill="var(--accent-2)" />
        ))}

        {labelIndices.map((i) => (
          <text key={i} x={xScale(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} fontSize="11" style={{ fill: 'var(--g-text-mid)' }}>
            {shortDate(points[i].date)}
          </text>
        ))}
      </svg>

      <div className="sl-d" style={{ display: 'flex', justifyContent: 'center', gap: 18, fontSize: 13, marginTop: 6 }}>
        <span className="sl-r" style={{ gap: 6 }}>
          <span aria-hidden="true" style={{ width: 16, borderTop: '2px dashed var(--g-text-mid)', display: 'inline-block' }} />
          Predicted
        </span>
        <span className="sl-r" style={{ gap: 6 }}>
          <span aria-hidden="true" style={{ width: 16, height: 2, background: 'var(--accent-2)', display: 'inline-block' }} />
          Actual
        </span>
      </div>
    </div>
  );
}

function FactorBreakdown({ factors }) {
  if (!factors || typeof factors !== 'object') return null;
  const parts = [];
  if (factors.baseline != null) parts.push(`baseline ${Math.round(factors.baseline)}`);
  if (factors.dayOfWeek?.effect != null) parts.push(`${factors.dayOfWeek.day} ${fmtNum(factors.dayOfWeek.effect)}`);
  if (factors.month?.effect != null) parts.push(`month ${fmtNum(factors.month.effect)}`);
  if (factors.schoolHoliday) parts.push(`school holiday ${fmtNum(factors.schoolHoliday.effect || 0)}`);
  if (factors.firstWeekBack) parts.push(`first week back ${fmtNum(factors.firstWeekBack.effect || 0)}`);
  if (factors.trend?.effect != null) parts.push(`trend ${fmtNum(factors.trend.effect)}`);
  if (parts.length === 0) return null;
  return <div className="sl-d" style={{ fontSize: 12, marginTop: 2 }}>Made up of: {parts.join(', ')}</div>;
}

function fmtNum(n) {
  if (n == null) return 'none';
  const r = Math.round(n * 10) / 10;
  return r > 0 ? `+${r}` : String(r);
}

function sum(arr) {
  return arr.reduce((acc, v) => acc + (Number(v) || 0), 0);
}

function shortDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  } catch { return iso; }
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return iso; }
}
