'use client';

import { useState, useEffect, useCallback } from 'react';
import { confirmDialog } from '@/components/ui';
import { FIELD, Note, PROSE, Row, fmtDateTime } from './parts';

// Manage tokens for automated demand-CSV import (Power Automate).
// Tokens are leadership-only and shown in full exactly once at creation.
// Drawn as the body of a panel; SettingsBody supplies the panel.
export default function IngestTokens({ practiceId }) {
  const [tokens, setTokens] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState('Power Automate');
  const [freshToken, setFreshToken] = useState(null); // { token, label } shown once
  const [copied, setCopied] = useState(false);

  const endpointUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/api/v4/ingest/demand`
    : '/api/v4/ingest/demand';

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch(`/api/v4/ingest/tokens?practice=${encodeURIComponent(practiceId)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not load tokens');
      setTokens(data.tokens || []);
    } catch (e) { setError(e.message); setTokens([]); }
  }, [practiceId]);

  useEffect(() => { load(); }, [load]);

  const createToken = async () => {
    setCreating(true); setError(''); setFreshToken(null);
    try {
      const res = await fetch('/api/v4/ingest/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ practice_id: practiceId, label: label.trim() || 'Power Automate' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not create token');
      setFreshToken({ token: data.token, label: data.label });
      load();
    } catch (e) { setError(e.message); }
    setCreating(false);
  };

  const revoke = async (t) => {
    const ok = await confirmDialog({
      title: 'Revoke this token?',
      message: `Anything still sending files with "${t.label || 'this token'}" will be refused from now on. This cannot be undone; you would need to create a new token and update the automation.`,
      confirmLabel: 'Revoke token',
      danger: true,
    });
    if (!ok) return;
    const id = t.id;
    try {
      const res = await fetch(`/api/v4/ingest/tokens?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) { const d = await res.json(); throw new Error(d?.error || 'Could not revoke'); }
      load();
    } catch (e) { setError(e.message); }
  };

  const copy = async (text, what) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('This browser would not copy to the clipboard. Select the text and copy it by hand.');
    }
  };

  return (
    <div>
      <p className="sl-d" style={PROSE}>
        A token lets an automation such as Power Automate send your demand CSV to GPDash by itself.
        Sending a date again replaces that day, so running it daily is safe.
      </p>

      {error && <Note tone="short" style={{ marginTop: 12 }}>{error}</Note>}

      {/* A new token: shown once */}
      {freshToken && (
        <Note tone="ok" style={{ marginTop: 12 }}>
          <strong style={{ fontWeight: 600 }}>Token created. Copy it now: it is not shown again.</strong>
          <div className="sl-r" style={{ flexWrap: 'wrap', marginTop: 8 }}>
            <code className="sl-in sl-m" style={{ flex: '1 1 240px', padding: '10px 12px', fontSize: 13, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>
              {freshToken.token}
            </code>
            <button type="button" className="sl-btn" onClick={() => copy(freshToken.token, 'token')}>{copied === 'token' ? 'Copied' : 'Copy token'}</button>
          </div>
        </Note>
      )}

      <Row label="Token label" htmlFor="ingest-label" help="A name so you can tell tokens apart later.">
        <div className="sl-r" style={{ flexWrap: 'wrap' }}>
          <input
            id="ingest-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Power Automate"
            maxLength={80}
            style={{ ...FIELD, flex: '1 1 200px', width: 'auto', maxWidth: 320 }}
          />
          <button type="button" className="sl-btn" onClick={createToken} disabled={creating}>{creating ? 'Creating…' : 'Create token'}</button>
        </div>
      </Row>

      <Row label="Where to send the file" top
        help={<>Send the raw CSV as the body of an HTTP POST, with the header <code className="sl-m" style={{ color: 'var(--g-text-hi)' }}>X-Ingest-Token: your-token</code> and content type <code className="sl-m" style={{ color: 'var(--g-text-hi)' }}>text/csv</code>.</>}>
        <div className="sl-r" style={{ flexWrap: 'wrap' }}>
          <code className="sl-in sl-m" style={{ flex: '1 1 240px', padding: '10px 12px', fontSize: 13, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{endpointUrl}</code>
          <button type="button" className="sl-btn" onClick={() => copy(endpointUrl, 'url')}>{copied === 'url' ? 'Copied' : 'Copy address'}</button>
        </div>
      </Row>

      {/* Tokens that exist */}
      <div style={{ marginTop: 14 }}>
        <div className="sl-k" style={{ marginBottom: 6 }}>Tokens</div>
        {tokens === null && <p className="sl-d" role="status" style={{ margin: 0 }}>Loading…</p>}
        {tokens && tokens.length === 0 && (
          <p className="sl-d" style={{ margin: 0 }}>No tokens yet. Create one above to set up an automated import.</p>
        )}
        {tokens && tokens.length > 0 && (
          <div>
            {tokens.map((t) => (
              <div key={t.id} className="sl-row" style={{ flexWrap: 'wrap', gap: '6px 12px' }}>
                <div style={{ flex: '1 1 200px', minWidth: 0, lineHeight: 1.4 }}>
                  <div style={{ fontWeight: 500, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>
                    {t.label || 'Token'} {!t.enabled && <span className="sl-chip sl-chip-short">Disabled</span>}
                  </div>
                  <div className="sl-d" style={{ fontSize: 13 }}>
                    {t.last_used_at
                      ? `Last used ${fmtDateTime(t.last_used_at)}${t.last_used_count != null ? `, ${t.last_used_count} ${t.last_used_count === 1 ? 'row' : 'rows'}` : ''}`
                      : 'Never used'}
                  </div>
                </div>
                <button type="button" className="sl-btn" style={{ color: 'var(--sl-short-fg)' }} onClick={() => revoke(t)}>Revoke</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
