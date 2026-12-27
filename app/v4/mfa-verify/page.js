'use client';
export const dynamic = 'force-dynamic';

// /v4/mfa-verify — challenge step for users with MFA enrolled
//
// Reached when: a user has signed in with password (AAL1) but has a
// TOTP factor enrolled. Required to lift them to AAL2 before they
// can access /v4/admin/* (enforced by lib/admin-guard.js) and any
// other AAL2-protected area we add later.
//
// Flow:
//   1. Load the user's TOTP factors via listFactors()
//   2. Auto-pick the first one (most users will have just one)
//   3. Call challenge() to get a challengeId
//   4. User enters 6-digit code; we call verify() to lift to AAL2
//   5. On success, redirect to ?next= or /v4/dashboard
//
// Failed attempts log mfa_failed via log_auth_event so admins can spot
// patterns (someone trying to brute-force a TOTP code) in the auth
// timeline. Successful challenges log mfa_challenged.

import { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { mapAuthError } from '@/lib/friendly-errors';
import { AuthCard, primaryButton, quietButton } from '../_lib/auth-ui';
import { CodeField, Notice, Spinner } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';

export default function MfaVerifyPage() {
  return (
    <Suspense fallback={<AuthCard title="Two-step sign-in">{null}</AuthCard>}>
      <MfaVerifyInner />
    </Suspense>
  );
}

function MfaVerifyInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();
  const next = searchParams.get('next') || '/v4/dashboard';

  const [factorId, setFactorId] = useState(null);
  const [challengeId, setChallengeId] = useState(null);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const errorRef = useErrorFocus(error);

  // On mount: find the factor, issue a challenge so the form is ready
  // to verify the moment the user pastes their code in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!supabase) { setError('Verification is not available: the site is missing its database settings. Tell the person who runs GPDash.'); setLoading(false); return; }
      const { data: list, error: lerr } = await supabase.auth.mfa.listFactors();
      if (cancelled) return;
      if (lerr || !list?.totp || list.totp.length === 0) {
        // No factor — shouldn't have been sent here; bounce back.
        router.replace('/v4/security?required=mfa');
        return;
      }
      // Pick the first verified TOTP factor (Supabase already filters to
      // verified ones in the .totp list).
      const factor = list.totp[0];
      setFactorId(factor.id);
      // Issue the challenge eagerly so verify() doesn't need a round-trip
      // when the user submits.
      const { data: chal, error: cerr } = await supabase.auth.mfa.challenge({ factorId: factor.id });
      if (cancelled) return;
      if (cerr) { setError(mapAuthError(cerr.message)); setLoading(false); return; }
      setChallengeId(chal.id);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const verify = async () => {
    if (!factorId || !challengeId) return;
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setVerifying(true);
    setError('');
    const { error: verr } = await supabase.auth.mfa.verify({
      factorId,
      challengeId,
      code,
    });
    if (verr) {
      setError('That code is not right or has expired. Enter the next code your app shows.');
      setVerifying(false);
      setCode('');
      // Audit: failed challenge attempt
      supabase.rpc('log_auth_event', {
        event_type: 'mfa_failed',
        details: { phase: 'challenge', factor_id: factorId },
      }).then(null, () => {});
      // Re-issue a fresh challenge so they can immediately retry
      const { data: chal } = await supabase.auth.mfa.challenge({ factorId });
      if (chal?.id) setChallengeId(chal.id);
      return;
    }
    // Success — log + redirect
    supabase.rpc('log_auth_event', {
      event_type: 'mfa_challenged',
      details: { factor_id: factorId },
    }).then(null, () => {});
    // router.push then a hard refresh so server components on the next
    // page re-evaluate AAL with the new session.
    router.push(next);
    router.refresh();
  };

  const signOut = async () => {
    // Audit logout BEFORE actually signing out (auth.uid() goes null after).
    await supabase.rpc('log_auth_event', {
      event_type: 'logout',
      details: { reason: 'mfa_lockout' },
    }).then(null, () => {});
    await supabase.auth.signOut();
    router.push('/v4/login');
  };

  if (loading) {
    return (
      <AuthCard title="Two-step sign-in">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 56 }} aria-busy="true">
          <Spinner size={22} label="Getting ready" />
          <span className="sl-d">Getting ready…</span>
        </div>
      </AuthCard>
    );
  }

  const canVerify = !!factorId && !!challengeId;

  return (
    <AuthCard title="Two-step sign-in" subtitle="Open your authenticator app and enter the current 6-digit code for GPDash.">
      <form onSubmit={(e) => { e.preventDefault(); verify(); }}>
        {error && <Notice tone="short" id="mfa-error" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}
        <CodeField
          id="mfa-code" label="6-digit code" value={code} onChange={setCode}
          autoFocus disabled={!canVerify} invalid={!!error && canVerify} describedBy={error ? 'mfa-error' : undefined}
        />
        <button type="submit" disabled={verifying || code.length !== 6 || !canVerify} aria-busy={verifying || undefined} className={primaryButton}>
          {verifying ? 'Checking…' : 'Verify'}
        </button>
      </form>

      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.5, margin: '16px 0 0' }}>
        Lost access to your authenticator? Sign out and ask a platform admin to help you recover the account.
      </p>
      <button type="button" onClick={signOut} className={quietButton} style={{ marginTop: 10 }}>Sign out</button>
    </AuthCard>
  );
}
