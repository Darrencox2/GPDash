'use client';
export const dynamic = 'force-dynamic';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { mapAuthError } from '@/lib/friendly-errors';
import Link from 'next/link';
import { AuthCard, primaryButton, isPasswordValid, PasswordChecklist, PASSWORD_RULE_TEXT } from '../../_lib/auth-ui';
import { CodeField, Notice, TextField } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';

const NOT_CONFIGURED = 'Password reset is not available: the site is missing its database settings. Tell the person who runs GPDash.';

export default function ResetPasswordUpdatePage() {
  const router = useRouter();
  const supabase = createClient();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  // Which field a validation message is about, so it can be marked and focused.
  const [errorField, setErrorField] = useState(null);
  const errorRef = useErrorFocus(error);

  // Establish a session from the reset link. Supabase can deliver the
  // recovery in three shapes depending on project/email-template config:
  //   1. PKCE:        ?code=...                  -> exchangeCodeForSession
  //   2. token_hash:  ?token_hash=...&type=recovery -> verifyOtp
  //   3. legacy hash: #access_token=...&type=recovery (handled automatically
  //      by the client's detectSessionInUrl, surfaced via getSession)
  // The previous version only did getSession(), so links of the first two
  // (now-default) shapes always showed "invalid" even when perfectly valid.
  useEffect(() => {
    if (!supabase) {
      setError(NOT_CONFIGURED);
      return;
    }
    let cancelled = false;

    const establish = async () => {
      // Already signed in (returning to the page, or the callback route
      // already exchanged the link)? Then we are ready.
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        if (!cancelled) {
          setReady(true);
          try {
            const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
              const { data: factors } = await supabase.auth.mfa.listFactors();
              const totp = factors?.totp?.[0];
              if (totp && !cancelled) setMfaFactorId(totp.id);
            }
          } catch { /* no MFA - nothing to do */ }
        }
        return;
      }

      // Otherwise complete the exchange here as a fallback. PKCE links
      // carry ?code=; token_hash links carry ?token_hash=&type=. The
      // /auth/callback route normally does this first, but handling it
      // here too means the page works whichever way the link is built.
      const url = new URL(window.location.href);
      const code = url.searchParams.get('code');
      const tokenHash = url.searchParams.get('token_hash');
      const type = url.searchParams.get('type') || 'recovery';

      try {
        if (code) {
          const { error: err } = await supabase.auth.exchangeCodeForSession(code);
          if (err) throw err;
        } else if (tokenHash) {
          const { error: err } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
          if (err) throw err;
        } else {
          await new Promise(r => setTimeout(r, 600));
          const { data: { session: s2 } } = await supabase.auth.getSession();
          if (!s2) throw new Error('no-link');
        }
        if (!cancelled) {
          setReady(true);
          window.history.replaceState({}, '', '/v4/reset-password/update');
          try {
            const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
              const { data: factors } = await supabase.auth.mfa.listFactors();
              const totp = factors?.totp?.[0];
              if (totp && !cancelled) setMfaFactorId(totp.id);
            }
          } catch { /* no MFA - nothing to do */ }
        }
      } catch {
        if (!cancelled) setError('This reset link has expired or has already been used. Links in email are often opened by a scanner first, which spends them. Request a new code and enter it instead.');
      }
    };

    establish();
    return () => { cancelled = true; };
  }, [supabase]);

  // Two-factor step: if the account has an authenticator enrolled, the
  // session must be lifted with a 6-digit code before a password change is
  // allowed. Detect that and ask inline, instead of letting the change
  // fail with a jargon error.
  const [mfaFactorId, setMfaFactorId] = useState(null);
  const [mfaCode, setMfaCode] = useState('');

  const passwordsMatch = !confirmPassword || password === confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setErrorField(null);
    if (!supabase) {
      setError(NOT_CONFIGURED);
      return;
    }
    if (!isPasswordValid(password)) {
      setErrorField('password');
      setError(PASSWORD_RULE_TEXT + '.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorField('confirm');
      setError('The two passwords do not match.');
      return;
    }
    if (mfaFactorId && mfaCode.length !== 6) {
      setErrorField('mfa');
      setError('Your account is protected by two-step sign-in. Enter the 6-digit code from your authenticator app, then save.');
      return;
    }
    setLoading(true);
    if (mfaFactorId) {
      const { error: mfaErr } = await supabase.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code: mfaCode });
      if (mfaErr) {
        setLoading(false);
        setErrorField('mfa');
        setError(mapAuthError(mfaErr.message));
        return;
      }
    }
    const { error: err } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (err) {
      setError(mapAuthError(err.message));
    } else {
      // Audit: log the password change. User is signed in at this
      // point (the reset link gave them a session), so auth.uid()
      // resolves correctly inside the RPC.
      supabase.rpc('log_auth_event', {
        event_type: 'password_changed',
        details: { via: 'reset_link' },
      }).then(null, () => {});
      router.push('/v4/dashboard');
      router.refresh();
    }
  };

  // The link could not be used and there is no session: nothing on the
  // form can work, so say so and offer the way back instead of a dead form.
  if (!ready && error && !loading) {
    return (
      <AuthCard title={supabase ? 'This reset link cannot be used' : 'Password reset is not available'}>
        <Notice tone="short" style={{ marginBottom: 16 }}>{error}</Notice>
        <Link href="/v4/reset-password" className={primaryButton}>Request a new code</Link>
        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <Link href="/v4/login" className="sl-link" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14 }}>Back to sign in</Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Set a new password" subtitle={ready ? 'Choose a password you have not used here before.' : 'Checking your reset link…'}>
      <form onSubmit={handleSubmit} aria-busy={!ready || undefined}>
        {error && <Notice tone="short" id="update-error" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}
        {mfaFactorId && (
          <CodeField
            id="update-mfa" label="Authenticator code" value={mfaCode} onChange={setMfaCode}
            invalid={errorField === 'mfa'} describedBy={errorField === 'mfa' ? 'update-error' : undefined}
            hint="Your account has two-step sign-in, so a code from your authenticator app is needed to change the password."
          />
        )}

        <div style={{ marginBottom: 16 }}>
          <TextField
            id="update-password" label="New password" type="password" required autoComplete="new-password"
            value={password} onChange={(e) => setPassword(e.target.value)} disabled={!ready}
            invalid={errorField === 'password'} describedBy="update-password-rules" style={{ marginBottom: 0 }}
          />
          <PasswordChecklist password={password} id="update-password-rules" />
        </div>

        <TextField
          id="update-confirm" label="Confirm new password" type="password" required autoComplete="new-password"
          value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} disabled={!ready}
          error={!passwordsMatch ? 'The two passwords do not match yet.' : undefined}
          invalid={errorField === 'confirm'}
        />

        <button type="submit" disabled={loading || !ready} aria-busy={loading || undefined} className={primaryButton}>
          {loading ? 'Saving…' : 'Save new password'}
        </button>
      </form>
    </AuthCard>
  );
}
