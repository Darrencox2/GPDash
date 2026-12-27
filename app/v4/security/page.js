'use client';
export const dynamic = 'force-dynamic';

// /v4/security — TOTP enrollment + factor management
//
// Two-stage UI:
//   1. List existing factors (if any)
//      - If platform admin and ?required=mfa, show a banner explaining
//        why they're being asked to enrol now
//      - "Add authenticator" button starts enrollment
//   2. Enrollment in progress
//      - Show QR code + manual secret
//      - 6-digit code input to verify
//      - On success: factor activates, list updates, redirect to ?next= or /v4/dashboard
//
// Supabase MFA API used:
//   listFactors()  → enrolled factors (totp[], phone[])
//   enroll({ factorType: 'totp' }) → { id, totp: { qr_code, secret, uri } }
//                                     qr_code is an SVG string we drop into innerHTML
//                                     (it's generated server-side by Supabase from
//                                     known-safe inputs — not user content)
//   challenge({ factorId }) → { id } (the challengeId for verify)
//   verify({ factorId, challengeId, code }) → session at aal2
//   unenroll({ factorId }) → removes a factor
//
// Audit: enrollment success logs an mfa_enrolled auth event for the
// timeline view on /v4/admin/users/[id].

import { useEffect, useState, Suspense } from 'react';
import { confirmDialog } from '@/components/ui';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import { mapAuthError } from '@/lib/friendly-errors';
import { Card, CodeField, ColumnPage, Notice, PageTitle, Spinner, fmtDate } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';

export default function SecurityPage() {
  return (
    <Suspense fallback={<PageShell><LoadingLine /></PageShell>}>
      <SecurityPageInner />
    </Suspense>
  );
}

function SecurityPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();
  const required = searchParams.get('required') === 'mfa';
  const next = searchParams.get('next') || '/v4/dashboard';

  // Page state
  const [loading, setLoading] = useState(true);
  const [factors, setFactors] = useState([]);
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const errorRef = useErrorFocus(error);

  // Enrollment-in-progress state
  const [enrolling, setEnrolling] = useState(null); // { factorId, qrSvg, secret }
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  const refresh = async () => {
    setError('');
    if (!supabase) {
      setError('Security settings are not available: the site is missing its database settings. Tell the person who runs GPDash.');
      setLoading(false);
      return;
    }
    const { data: { user: u } } = await supabase.auth.getUser();
    setUser(u);
    const { data: list, error: lerr } = await supabase.auth.mfa.listFactors();
    if (lerr) setError(`Your authenticators could not be loaded: ${lerr.message}`);
    // listFactors returns all factors; the .totp / .phone sub-arrays are
    // already filtered + sorted. Concatenate for unified display.
    const all = [...(list?.totp || []), ...(list?.phone || [])];
    setFactors(all);
    setLoading(false);
  };

  useEffect(() => { refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const startEnroll = async () => {
    setError('');
    setCode('');
    // friendlyName helps the user identify which factor is which on
    // the management list (and in the auth-events timeline).
    const friendlyName = `Authenticator (${new Date().toLocaleDateString('en-GB')})`;
    const { data, error: err } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName,
    });
    if (err) {
      setError(`Set-up could not be started: ${mapAuthError(err.message)}`);
      return;
    }
    setEnrolling({
      factorId: data.id,
      qrSvg: data.totp.qr_code,
      secret: data.totp.secret,
      uri: data.totp.uri,
    });
  };

  const cancelEnroll = async () => {
    // Clean up the un-verified factor so it doesn't clutter the user's
    // record. Unenroll silently — if it fails we just leave the orphan.
    if (enrolling?.factorId) {
      await supabase.auth.mfa.unenroll({ factorId: enrolling.factorId }).then(null, () => {});
    }
    setEnrolling(null);
    setCode('');
  };

  const verifyEnroll = async () => {
    if (!enrolling) return;
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setVerifying(true);
    setError('');
    // challenge() then verify() — two steps, as the API requires.
    const { data: chal, error: cerr } = await supabase.auth.mfa.challenge({
      factorId: enrolling.factorId,
    });
    if (cerr) {
      setError(`The code could not be checked: ${mapAuthError(cerr.message)}`);
      setVerifying(false);
      return;
    }
    const { error: verr } = await supabase.auth.mfa.verify({
      factorId: enrolling.factorId,
      challengeId: chal.id,
      code,
    });
    setVerifying(false);
    if (verr) {
      setError(verr.message ? mapAuthError(verr.message) : 'That code was not accepted. Check the code and try again.');
      // Log the failure for the audit timeline.
      supabase.rpc('log_auth_event', {
        event_type: 'mfa_failed',
        details: { phase: 'enrollment', factor_id: enrolling.factorId },
      }).then(null, () => {});
      return;
    }
    // Success — log the enrollment, refresh the list, redirect if we
    // came here for a required check.
    supabase.rpc('log_auth_event', {
      event_type: 'mfa_enrolled',
      details: { factor_id: enrolling.factorId, factor_type: 'totp' },
    }).then(null, () => {});
    setEnrolling(null);
    setCode('');
    await refresh();
    if (required) {
      router.push(next);
    }
  };

  const removeFactor = async (factorId) => {
    if (!(await confirmDialog({ title: 'Remove this authenticator?', message: 'Codes from it will stop working for GPDash. If it is your only one, two-step sign-in is turned off, and platform admins must set up another before using the admin pages again.', confirmLabel: 'Remove', danger: true }))) return;
    setError('');
    const { error: uerr } = await supabase.auth.mfa.unenroll({ factorId });
    if (uerr) {
      setError(`The authenticator could not be removed: ${mapAuthError(uerr.message)}`);
      return;
    }
    await refresh();
  };

  if (loading) {
    return <PageShell><LoadingLine /></PageShell>;
  }

  return (
    <PageShell>
      <PageTitle sub={user?.email ? <>Signed in as <strong style={{ color: 'var(--g-text-hi)', fontWeight: 500 }}>{user.email}</strong></> : null}>
        Security
      </PageTitle>

      {required && factors.length === 0 && (
        <Notice tone="tight" title="Two-step sign-in is required" style={{ marginBottom: 14 }}>
          Platform admin accounts must have two-step sign-in. Set up an authenticator below to continue.
        </Notice>
      )}

      <Card title="Two-step sign-in" sub="Authenticator app">
        <p style={{ color: 'var(--g-text-soft)', fontSize: 14, lineHeight: 1.6, margin: 0, maxWidth: '70ch' }}>
          Use an authenticator app such as Google Authenticator, 1Password or Authy, or the
          one built into your password manager. After scanning the QR code you enter a
          6-digit code from the app to confirm it works.
        </p>

        {error && <Notice tone="short" id="security-error" ref={errorRef} style={{ marginTop: 14 }}>{error}</Notice>}

        {factors.length === 0 && !enrolling && (
          <button type="button" onClick={startEnroll} className="sl-btn sl-btn-primary" style={{ marginTop: 16 }}>
            Set up authenticator
          </button>
        )}

        {factors.length > 0 && !enrolling && (
          <div style={{ marginTop: 16 }}>
            <h3 className="sl-k" style={{ marginBottom: 4 }}>Your authenticators</h3>
            {factors.map(f => (
              <div key={f.id} className="sl-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: 'var(--g-text-hi)', fontWeight: 500, overflowWrap: 'anywhere' }}>{f.friendly_name || 'Authenticator'}</div>
                  <div className="sl-d" style={{ fontSize: 13, marginTop: 2 }}>
                    {f.factor_type === 'totp' ? 'Authenticator app' : f.factor_type === 'phone' ? 'Phone' : f.factor_type}, added {fmtDate(f.created_at)}
                  </div>
                </div>
                <button type="button" onClick={() => removeFactor(f.id)} className="sl-btn" style={{ color: 'var(--sl-short-fg)' }} aria-label={`Remove ${f.friendly_name || 'authenticator'}`}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" onClick={startEnroll} className="sl-btn" style={{ marginTop: 12 }}>
              Add another authenticator
            </button>
          </div>
        )}

        {enrolling && (
          <div className="sl-in" style={{ marginTop: 16, padding: 16 }}>
            <h3 style={stepHead}>Step 1. Scan the QR code</h3>
            <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              {/* The QR sits on white in both themes: scanners need the contrast. */}
              <div style={{ background: '#ffffff', padding: 12, borderRadius: 10, width: 200, height: 200, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
                {/* Supabase returns totp.qr_code as a data: URI (image/svg+xml),
                    not raw SVG markup — render it as an image so it scales to
                    fit rather than overflowing and covering the controls below. */}
                <img src={enrolling.qrSvg} alt="QR code to scan with your authenticator app" width={176} height={176} style={{ display: 'block', width: 176, height: 176 }} />
              </div>
              <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                <p className="sl-d" style={{ fontSize: 14, margin: '0 0 8px', lineHeight: 1.5 }}>
                  Cannot scan? Type this key into your authenticator app instead:
                </p>
                <div className="sl-m" style={{ padding: '10px 12px', background: 'var(--g-field)', border: '1px solid var(--sl-line)', borderRadius: 10, fontSize: 14, color: 'var(--g-text-hi)', wordBreak: 'break-all', userSelect: 'all' }}>
                  {enrolling.secret}
                </div>
              </div>
            </div>

            <h3 style={{ ...stepHead, marginTop: 20 }}>Step 2. Enter the 6-digit code your app shows</h3>
            <form onSubmit={(e) => { e.preventDefault(); verifyEnroll(); }}>
              <CodeField
                id="enroll-code" label="6-digit code" value={code} onChange={setCode} autoFocus
                invalid={!!error} describedBy={error ? 'security-error' : undefined}
                style={{ maxWidth: 260, marginBottom: 14 }}
              />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="submit" disabled={verifying || code.length !== 6} aria-busy={verifying || undefined} className="sl-btn sl-btn-primary">
                  {verifying ? 'Checking…' : 'Verify and turn on'}
                </button>
                <button type="button" onClick={cancelEnroll} className="sl-btn">Cancel</button>
              </div>
            </form>
          </div>
        )}
      </Card>
    </PageShell>
  );
}

// ─── Layout shell ──────────────────────────────────────────────────────
function PageShell({ children }) {
  return (
    <ColumnPage width={720} brandHref="/v4/dashboard" actions={<Link href="/v4/dashboard" className="sl-btn">Back to your practices</Link>}>
      {children}
    </ColumnPage>
  );
}

function LoadingLine() {
  return (
    <div className="sl-r" aria-busy="true" style={{ minHeight: 56 }}>
      <Spinner size={22} />
      <span className="sl-d">Loading…</span>
    </div>
  );
}

const stepHead = { fontFamily: 'var(--font-heading)', fontSize: 16, fontWeight: 500, color: 'var(--g-text-max)', margin: '0 0 12px' };
