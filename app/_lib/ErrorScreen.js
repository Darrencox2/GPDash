'use client';

// The full-page error screen used by every error.js. It says what happened
// in plain words, shows the real error message (errors must name
// themselves), reports it once to the same place section crashes go, and
// offers the ways back: try again, or go home.

import { useEffect, useRef, useState } from 'react';
import { CentredPage, Notice } from '@/app/_lib/public-ui';
import { reportError } from '@/lib/report-error';
import { isStaleBuildError } from '@/lib/error-context';
import { APP_VERSION } from '@/lib/version';

export default function ErrorScreen({ error, onRetry, title = 'This page hit an error', homeHref = '/', homeLabel = 'Go to the start page' }) {
  const stale = isStaleBuildError(error);
  const [copied, setCopied] = useState(false);
  const headingRef = useRef(null);

  useEffect(() => {
    console.error('[gpdash] page crashed:', error);
    reportError(error, { source: 'boundary' });
    headingRef.current?.focus();
  }, [error]);

  // In production the server replaces the message of a server-side error
  // with a generic one and gives a digest that matches the server log.
  const message = String(error?.message || error || 'No error message was given.');
  const digest = error?.digest ? String(error.digest) : null;

  const copy = async () => {
    const text = [
      `GPDash ${APP_VERSION}`,
      `Page: ${typeof window !== 'undefined' ? window.location.pathname : ''}`,
      `Error: ${message}`,
      digest ? `Reference: ${digest}` : null,
      error?.stack ? `\n${String(error.stack).slice(0, 4000)}` : null,
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch { /* clipboard blocked: the message is on screen and can be selected */ }
  };

  return (
    <CentredPage width={520} brandHref={homeHref}>
      <section className="sl-panel" style={{ padding: '26px 24px 24px' }}>
        <h1 ref={headingRef} tabIndex={-1} className="sl-h" style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.2, color: 'var(--g-text-max)', margin: '0 0 10px', outline: 'none' }}>
          {stale ? 'GPDash has been updated' : title}
        </h1>
        <p style={{ fontSize: 15, color: 'var(--g-text-soft)', lineHeight: 1.55, margin: '0 0 16px' }}>
          {stale
            ? 'This tab is still on the previous version, so part of the page could not be loaded. Reload to get the new one. Nothing has been lost.'
            : 'Something went wrong while showing this page. Your data has not been changed by this. Try again, and if it keeps happening, copy the details below and send them to the person who runs GPDash.'}
        </p>

        <Notice tone="short" title="What the error says">
          <span className="sl-m" style={{ fontSize: 13, overflowWrap: 'anywhere', userSelect: 'text' }}>{message}</span>
          {digest && <span style={{ display: 'block', marginTop: 6, fontSize: 13 }}>Reference <span className="sl-m" style={{ userSelect: 'all' }}>{digest}</span></span>}
        </Notice>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 20 }}>
          {stale ? (
            <button type="button" className="sl-btn sl-btn-primary" style={{ flex: '1 1 160px' }} onClick={() => window.location.reload()}>Reload</button>
          ) : (
            <button type="button" className="sl-btn sl-btn-primary" style={{ flex: '1 1 160px' }} onClick={() => (onRetry ? onRetry() : window.location.reload())}>Try again</button>
          )}
          <a href={homeHref} className="sl-btn" style={{ flex: '1 1 160px' }}>{homeLabel}</a>
        </div>
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <button type="button" className="sl-link" onClick={copy} style={{ minHeight: 44, fontSize: 14 }}>
            <span aria-live="polite">{copied ? 'Copied' : 'Copy error details'}</span>
          </button>
        </div>
      </section>
    </CentredPage>
  );
}
