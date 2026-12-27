'use client';

// A value with a copy button beside it. Used on the platform admin user
// page next to the email and user ID, which get pasted into other tools.
// The value renders as given (the caller wraps it in whatever type it
// wants); the button turns to a tick for a moment once copied.

import { useState } from 'react';

export default function CopyableValue({ children, value, title }) {
  const [state, setState] = useState('idle'); // idle | copied | failed
  const flash = (s) => { setState(s); setTimeout(() => setState('idle'), s === 'copied' ? 1200 : 2500); };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      flash('copied');
    } catch {
      // Older browsers and insecure origins: fall back to a textarea.
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      document.body.removeChild(ta);
      flash(ok ? 'copied' : 'failed');
    }
  };

  const label = title || 'Copy to clipboard';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
      {children}
      <button
        type="button"
        onClick={copy}
        title={state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy. Select the text and copy it by hand.' : label}
        aria-label={label}
        className="hover:text-[var(--g-text-max)]"
        style={{
          flex: 'none', width: 28, height: 28, borderRadius: 7, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer',
          color: state === 'copied' ? 'var(--sl-ok-fg)' : state === 'failed' ? 'var(--sl-short-fg)' : 'var(--g-text-mid)',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        {state === 'copied' ? (
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        ) : state === 'failed' ? (
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        ) : (
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
        )}
      </button>
      <span role="status" className="sr-only">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : ''}</span>
    </span>
  );
}
