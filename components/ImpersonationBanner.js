// ImpersonationBanner — server component rendered in the v4 layout.
//
// Reads the gpdash_imp cookie (set by /api/v4/admin/impersonate) and
// validates it via the admin_check_impersonation RPC, which enforces:
//   - the caller IS the impersonation target
//   - the session hasn't been ended
//   - the session hasn't expired
//
// If the validation passes, render a sticky banner in the "short" state
// colour at the top of the page so the impersonator knows they are NOT
// acting as themselves, with a button that ends the session.
//
// If no cookie / invalid cookie / expired session: return null. The
// banner is silent when there's nothing to surface.

import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import EndImpersonationButton from './EndImpersonationButton';

export default async function ImpersonationBanner() {
  // MUST be awaited: in Next 15 cookies() returns a Promise and the sync
  // shim only survives on a deprecation path that logs an error on every
  // render; in Next 16 it throws outright. This banner is a security
  // control - it is the only thing telling an admin they are acting as
  // someone else - so it must never be the component that silently fails.
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get('gpdash_imp');
  if (!sessionCookie?.value) return null;

  const supabase = createClient(cookieStore);
  if (!supabase) return null;

  // RPC validates caller = target + active + not expired.
  // Returns null if anything's off, in which case we don't render.
  const { data: session } = await supabase.rpc('admin_check_impersonation', {
    session_id: sessionCookie.value,
  });
  if (!session) return null;

  return (
    <div role="alert" style={{
      position: 'sticky',
      top: 0,
      zIndex: 9999,
      background: 'var(--sl-short)',
      color: 'var(--sl-tile-ink)',
      padding: '8px 16px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '8px 16px',
      flexWrap: 'wrap',
      fontSize: 14,
      lineHeight: 1.45,
      boxShadow: '0 2px 10px rgba(0,0,0,0.3)',
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flex: '1 1 280px', minWidth: 0 }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', marginTop: 2 }}>
          <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01" />
        </svg>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <strong>Impersonating.</strong>
          {' '}You are signed in as <strong>{session.target_email}</strong> on behalf of <strong>{session.admin_email}</strong>.
          {' '}Everything you do here is logged.
          {session.reason && <> Reason: {session.reason}</>}
        </span>
      </div>
      <EndImpersonationButton />
    </div>
  );
}
