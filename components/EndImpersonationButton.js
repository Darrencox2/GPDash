'use client';

// The button inside ImpersonationBanner. Separate because the banner is a
// server component.

import { useState } from 'react';

export default function EndImpersonationButton() {
  const [busy, setBusy] = useState(false);

  const end = async () => {
    setBusy(true);
    try {
      await fetch('/api/v4/admin/end-impersonation', { method: 'POST' });
    } catch {}
    // Whether or not that worked, go back to the sign-in page: the route
    // signs the session out, so a fresh sign-in is needed either way.
    window.location.href = '/v4/login';
  };

  return (
    <button
      type="button"
      onClick={end}
      disabled={busy}
      className="min-h-[44px] md:min-h-[36px]"
      style={{
        flex: 'none', padding: '0 14px', borderRadius: 9, fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap',
        background: 'var(--sl-tile-ink)', color: '#ffffff', border: '1px solid var(--sl-tile-ink)',
        cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.7 : 1,
      }}
    >
      {busy ? 'Ending' : 'End impersonation'}
    </button>
  );
}
