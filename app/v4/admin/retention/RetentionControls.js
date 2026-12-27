'use client';

// RetentionControls — interactive dry-run + run-now panel for the
// retention admin page. Server component above provides the static
// policy table + last-run summary; this handles the live interaction.

import { useState } from 'react';
import { TableScroll, dangerButton, dangerQuiet, mono } from '../_ui';
import { Card, Notice, TextField, fmtDate } from '@/app/_lib/public-ui';

export default function RetentionControls({ lastRunResults }) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(lastRunResults);
  const [resultsMeta, setResultsMeta] = useState(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const runCleanup = async (dryRun) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/cron/retention-cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dry_run: dryRun }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ? `The clean-up failed: ${json.error}` : `The clean-up failed (the server answered ${res.status}).`);
      } else {
        setResults(json.results || []);
        setResultsMeta({
          dry_run: json.dry_run,
          total_deleted: json.total_deleted,
          duration_ms: json.duration_ms,
        });
        setConfirming(false);
        setConfirmText('');
      }
    } catch (e) {
      setError(`The clean-up failed: ${e?.message || 'the server could not be reached'}.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Run the clean-up by hand" pad={false}>
      <div style={{ padding: '16px 20px' }}>
        <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 14px', maxWidth: '70ch' }}>
          A count shows how many rows are past their retention period without deleting anything.
          Running the clean-up deletes them for good, up to 5,000 rows per table in one run. Both
          are recorded in the platform audit log, counts included.
        </p>

        <div className="sl-r" style={{ flexWrap: 'wrap' }}>
          <button type="button" onClick={() => runCleanup(true)} disabled={busy} aria-busy={busy || undefined} className="sl-btn">
            {busy ? 'Working…' : 'Count only'}
          </button>
          {!confirming && (
            <button type="button" onClick={() => setConfirming(true)} disabled={busy} className="sl-btn" style={dangerQuiet}>
              Run the clean-up now
            </button>
          )}
        </div>

        {confirming && (
          <form
            onSubmit={(e) => { e.preventDefault(); if (confirmText === 'RUN' && !busy) runCleanup(false); }}
            className="sl-in"
            style={{ marginTop: 14, padding: '12px 14px', borderColor: 'var(--sl-short)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}
          >
            <TextField
              id="retention-confirm" type="text" autoComplete="off" spellCheck={false} autoCapitalize="characters" autoFocus
              label={<>This deletes data for good. Type <strong className="sl-m" style={{ color: 'var(--g-text-max)' }}>RUN</strong> to confirm</>}
              value={confirmText} onChange={e => setConfirmText(e.target.value)}
              style={{ flex: '1 1 220px', marginBottom: 0 }}
            />
            <button type="submit" disabled={confirmText !== 'RUN' || busy} className="sl-btn" style={dangerButton}>
              {busy ? 'Deleting…' : 'Delete expired data'}
            </button>
            <button type="button" className="sl-btn" onClick={() => { setConfirming(false); setConfirmText(''); }}>Cancel</button>
          </form>
        )}

        {error && <Notice tone="short" style={{ marginTop: 14 }}>{error}</Notice>}

        {resultsMeta && (
          <Notice tone={resultsMeta.dry_run ? 'over' : 'ok'} title={resultsMeta.dry_run ? 'Count finished, nothing deleted' : 'Clean-up finished'} style={{ marginTop: 14 }}>
            {resultsMeta.dry_run
              ? `${Number(resultsMeta.total_deleted || 0).toLocaleString('en-GB')} rows are past their retention period and would be deleted.`
              : `${Number(resultsMeta.total_deleted || 0).toLocaleString('en-GB')} rows deleted.`}
            {' '}Took {(resultsMeta.duration_ms / 1000).toFixed(1)} seconds.
          </Notice>
        )}
      </div>

      {results && results.length > 0 && (
        <div style={{ borderTop: '1px solid var(--sl-line)' }}>
          <h3 className="sl-k" style={{ padding: '14px 20px 0' }}>{resultsMeta ? 'This run, table by table' : 'Last recorded run, table by table'}</h3>
          <TableScroll label="Clean-up results by table">
            <table className="sl-table" style={{ minWidth: 640 }}>
              <thead>
                <tr>
                  <th scope="col">Table</th>
                  <th scope="col">Older than</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Past retention</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Deleted</th>
                  <th scope="col" style={{ paddingRight: 0 }}>Result</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r, i) => (
                  <tr key={i}>
                    <th scope="row" className="sl-d" style={mono}>{r.table}</th>
                    <td className="sl-d" style={{ whiteSpace: 'nowrap' }}>{r.cutoff ? fmtDate(r.cutoff) : 'No cutoff'}</td>
                    <td style={{ textAlign: 'right' }}>{r.rows_to_delete ?? 'Not counted'}</td>
                    <td style={{ textAlign: 'right', color: r.rows_deleted > 0 ? 'var(--g-text-max)' : undefined, fontWeight: r.rows_deleted > 0 ? 600 : undefined }}>{r.rows_deleted ?? 0}</td>
                    <td style={{ paddingRight: 0 }}>
                      {r.error
                        ? <span style={{ color: 'var(--sl-short-fg)', overflowWrap: 'anywhere' }}><span className="sl-chip sl-chip-short" style={{ marginRight: 6 }}>Failed</span>{r.error}</span>
                        : r.capped
                          ? <span className="sl-chip sl-chip-tight" title="More rows are waiting. Run it again.">Stopped at {r.rows_deleted || r.rows_to_delete}</span>
                          : <span className="sl-chip sl-chip-ok">Done</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}
    </Card>
  );
}
