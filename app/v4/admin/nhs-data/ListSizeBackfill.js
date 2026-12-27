'use client';

// ListSizeBackfill — button to backfill nhs_oc_baseline.list_size from
// OpenPrescribing. Calls /api/admin/backfill-nhs-list-sizes in batches and
// shows progress. Each batch handles up to 500 rows; longer than that hits
// Vercel's 60s function timeout.

import { useState } from 'react';
import { Card, Notice } from '@/app/_lib/public-ui';

export default function ListSizeBackfill() {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [autoLoop, setAutoLoop] = useState(false);

  async function runBatch() {
    setRunning(true);
    setError('');
    try {
      const r = await fetch('/api/admin/backfill-nhs-list-sizes?limit=300', { method: 'POST' });
      // The endpoint may emit Vercel's HTML error page if it times out;
      // try-parse so we report a useful message instead of "Unexpected token A".
      const text = await r.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        if (r.status === 504 || /timed?\s*out|gateway/i.test(text)) {
          throw new Error('The server ran out of time (60 seconds) before the batch finished. Progress so far has been saved. Run it again to carry on.');
        }
        throw new Error(`The server gave an answer that could not be read (status ${r.status}): ${text.slice(0, 120)}`);
      }
      if (!r.ok) throw new Error(json.error ? `The batch failed: ${json.error}` : `The batch failed (the server answered ${r.status}).`);
      setProgress(json);
      // Only auto-chain when there was forward progress (avoid runaway loops
      // on persistent errors). batch>0 means we processed at least one ODS.
      if (autoLoop && !json.done && json.batch > 0) {
        setTimeout(() => runBatch(), 1500);
        return;
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  const pct = progress && progress.total > 0
    ? Math.round(((progress.total - progress.remaining) / progress.total) * 100)
    : null;

  return (
    <Card title="Practice list sizes">
      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 16px', maxWidth: '70ch' }}>
        The NHS figures do not include how many patients each practice has, and that is needed
        to compare demand fairly (per 1,000 patients). This fetches the list size from
        OpenPrescribing for every practice that does not have one yet. It is safe to run again:
        practices that already have a list size are left alone.
      </p>

      {error && <Notice tone="short" style={{ marginBottom: 14 }}>{error}</Notice>}

      <div className="sl-r" style={{ flexWrap: 'wrap', gap: '8px 16px' }}>
        <button type="button" onClick={runBatch} disabled={running} aria-busy={running || undefined} className="sl-btn">
          {running ? 'Fetching…' : 'Fetch the next 300'}
        </button>
        <label className="sl-r" style={{ minHeight: 44, cursor: 'pointer', fontSize: 14, gap: 8 }}>
          <input type="checkbox" checked={autoLoop} onChange={(e) => setAutoLoop(e.target.checked)} style={{ width: 18, height: 18, accentColor: '#6366f1' }} />
          Keep going until finished (about 10 minutes)
        </label>
      </div>

      {progress && (
        <div className="sl-in" role="status" style={{ padding: '12px 14px', marginTop: 14, fontSize: 14, lineHeight: 1.6 }}>
          {pct != null && (
            <div style={{ marginBottom: 10 }}>
              <div className="sl-sb" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
                <span>{(progress.total - progress.remaining).toLocaleString('en-GB')} of {progress.total.toLocaleString('en-GB')} practices have a list size</span>
                <span className="sl-m" style={{ color: 'var(--g-text-max)' }}>{pct}%</span>
              </div>
              <div role="progressbar" aria-label="List sizes fetched" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} style={{ width: '100%', height: 8, background: 'var(--sl-track)', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ width: `${pct}%`, height: '100%', background: progress.done ? 'var(--sl-ok)' : 'var(--sl-over)', transition: 'width 0.3s ease' }} />
              </div>
            </div>
          )}
          {progress.done ? (
            <div style={{ color: 'var(--sl-ok-fg)', fontWeight: 600 }}>
              Finished. {progress.total != null ? `All ${progress.total.toLocaleString('en-GB')} practices have a list size.` : 'Every practice has a list size.'}
            </div>
          ) : (
            <>
              <div>
                Last run: {progress.batch} practices looked up
                {progress.elapsedMs != null ? ` in ${(progress.elapsedMs / 1000).toFixed(1)} seconds` : ''}.
                {progress.timedOut && <span className="sl-d"> It stopped early to stay inside the 60-second server limit; run it again to carry on.</span>}
              </div>
              <div className="sl-d" style={{ fontSize: 13 }}>
                {progress.updated} updated, {progress.skipped} skipped (OpenPrescribing has no list size for them), {progress.errors} failed
              </div>
              {progress.errorSamples?.length > 0 && (
                <details style={{ marginTop: 4 }}>
                  <summary className="sl-link" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>Show what failed</summary>
                  <pre className="sl-m" style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--sl-short-fg)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {JSON.stringify(progress.errorSamples, null, 2)}
                  </pre>
                </details>
              )}
            </>
          )}
        </div>
      )}
    </Card>
  );
}
