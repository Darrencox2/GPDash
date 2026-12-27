'use client';

// Last resort: catches an error in the root layout itself. It replaces the
// whole document, so it brings its own <html> and <body> and cannot rely
// on the site stylesheet: everything here is inline. Shows the real
// message; never a blank page.

import { useEffect } from 'react';

export default function GlobalError({ error, retry, unstable_retry, reset }) {
  useEffect(() => {
    console.error('[gpdash] app crashed:', error);
  }, [error]);

  const message = String(error?.message || error || 'No error message was given.');
  const digest = error?.digest ? String(error.digest) : null;
  const again = retry || unstable_retry || reset;
  const btn = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, padding: '0 18px',
    borderRadius: 10, fontSize: 15, fontWeight: 500, fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'none', flex: '1 1 160px', boxSizing: 'border-box',
  };

  return (
    <html lang="en-GB">
      <head><title>GPDash hit an error</title></head>
      <body style={{ margin: 0, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, boxSizing: 'border-box', background: '#0f172a', color: '#e2e8f0', fontFamily: "'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
        <main style={{ width: '100%', maxWidth: 520, background: '#1e293b', border: '1px solid #334155', borderRadius: 14, padding: 24, boxSizing: 'border-box' }}>
          <h1 style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.2, color: '#ffffff', margin: '0 0 10px' }}>GPDash hit an error</h1>
          <p style={{ fontSize: 15, lineHeight: 1.55, color: '#cbd5e1', margin: '0 0 16px' }}>
            Something went wrong before the page could be shown. Your data has not been changed by this.
            Try again, and if it keeps happening, send the details below to the person who runs GPDash.
          </p>
          <div role="alert" style={{ background: 'rgba(239,68,68,0.12)', borderLeft: '3px solid #f87171', borderRadius: 8, padding: '10px 12px', fontSize: 14, lineHeight: 1.5 }}>
            <strong style={{ display: 'block', color: '#ffffff', marginBottom: 2 }}>What the error says</strong>
            <span style={{ fontFamily: "ui-monospace, 'Space Mono', monospace", fontSize: 13, overflowWrap: 'anywhere' }}>{message}</span>
            {digest && <span style={{ display: 'block', marginTop: 6, fontSize: 13 }}>Reference {digest}</span>}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 20 }}>
            <button type="button" onClick={() => (again ? again() : window.location.reload())} style={{ ...btn, background: '#6366f1', color: '#ffffff', border: '1px solid #6366f1' }}>Try again</button>
            <a href="/" style={{ ...btn, background: 'transparent', color: '#e2e8f0', border: '1px solid #475569' }}>Go to the start page</a>
          </div>
        </main>
      </body>
    </html>
  );
}
