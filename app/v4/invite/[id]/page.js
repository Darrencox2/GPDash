// /v4/invite/[id] — invite acceptance landing page.
//
// Visitor arrives via a copy-pasted invite link. We look up the invite
// summary (anonymously if needed — public_get_invite_summary is granted
// to anon) and render different states based on:
//
//   - Invite missing → 404 message
//   - Invite revoked → "this invite was revoked"
//   - Invite expired → "this invite has expired"
//   - Invite accepted → "this invite has already been used"
//   - Visitor signed out → "Sign in to <invited_email> to accept" with
//     links to /v4/login and /v4/signup pre-filled with the email
//   - Visitor signed in with WRONG email → "You're signed in as X but
//     this invite was sent to Y. Sign out and sign in with Y to accept."
//   - Visitor signed in with RIGHT email → "Accept" button → calls
//     accept_invite RPC → redirects to /p/<slug>
//
// The flow is server-rendered (signed-in state read on the server),
// with a client component only for the actual Accept action.

import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/server';
import AcceptInviteButton from './AcceptInviteButton';
import { CentredPage, Notice, fmtLongDate, roleName } from '@/app/_lib/public-ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Practice invite', robots: { index: false, follow: false } };

export default async function InviteAcceptPage({ params }) {
  const { id: inviteId } = await params;

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) {
    return (
      <Shell title="This invite cannot be opened">
        <Notice tone="short">The site is missing its database settings, so the invite could not be looked up. Tell the person who runs GPDash.</Notice>
      </Shell>
    );
  }

  // Look up summary — anonymously OK, server has the grant.
  const { data: summary, error } = await supabase.rpc('public_get_invite_summary', {
    invite_id: inviteId,
  });
  if (error) {
    return (
      <Shell title="This invite could not be loaded">
        <Notice tone="short">{error.message}</Notice>
        <p className="sl-d" style={para}>Try the link again in a moment. If it keeps failing, ask the person who invited you to send a new one.</p>
      </Shell>
    );
  }
  if (!summary) {
    return (
      <Shell title="Invite not found">
        <Notice tone="short">This link does not match an invite. Check you copied the whole link, or ask the person who sent it to send a new one.</Notice>
        <BackToSignIn />
      </Shell>
    );
  }

  // Pull the signed-in user too (may be null)
  const { data: { user } } = await supabase.auth.getUser();
  const callerEmail = user?.email?.toLowerCase() || null;
  const invitedEmail = summary.invited_email?.toLowerCase();
  const emailsMatch = callerEmail && invitedEmail && callerEmail === invitedEmail;

  // ─── State branches ─────────────────────────────────────────────────
  if (summary.revoked_at) {
    return (
      <Shell title="This invite was withdrawn">
        <Notice tone="tight">
          The person who sent this invite to {summary.practice_name} has withdrawn it. Ask them to send a new one if you still want to join.
        </Notice>
        <BackToSignIn />
      </Shell>
    );
  }
  if (summary.accepted_at) {
    return (
      <Shell title="This invite has already been used">
        <Notice tone="over">
          The invite to {summary.practice_name} was accepted{summary.accepted_at ? ` on ${fmtLongDate(summary.accepted_at)}` : ''}. If that was you, sign in and the practice will be there.
        </Notice>
        <Link href="/v4/login" className="sl-btn sl-btn-primary w-full" style={{ marginTop: 16 }}>Sign in</Link>
      </Shell>
    );
  }
  if (summary.is_expired) {
    return (
      <Shell title="This invite has expired">
        <Notice tone="tight">
          The invite to {summary.practice_name} expired on {fmtLongDate(summary.expires_at)}. Ask the person who sent it to send a new one.
        </Notice>
        <BackToSignIn />
      </Shell>
    );
  }

  return (
    <Shell title={`Join ${summary.practice_name}`}>
      <p style={{ fontSize: 15, color: 'var(--g-text-soft)', lineHeight: 1.55, margin: '0 0 16px' }}>
        <strong style={strong}>{summary.inviter_name}</strong> has invited you to join{' '}
        <strong style={strong}>{summary.practice_name}</strong> as{' '}
        <strong style={strong}>{roleName(summary.role)}</strong>.
      </p>

      {!user ? (
        <SignInPrompt
          invitedEmail={invitedEmail}
          inviteId={inviteId}
          hasAccount={!!summary.has_account}
          accountConfirmed={!!summary.account_confirmed}
        />
      ) : !emailsMatch ? (
        <WrongAccountMessage callerEmail={callerEmail} invitedEmail={invitedEmail} inviteId={inviteId} />
      ) : (
        <AcceptInviteButton
          inviteId={inviteId}
          practiceSlug={summary.practice_slug}
        />
      )}

      <p className="sl-d" style={{ fontSize: 13, margin: '16px 0 0', paddingTop: 14, borderTop: '1px solid var(--sl-line)' }}>
        This invite expires on {fmtLongDate(summary.expires_at)}.
      </p>
    </Shell>
  );
}

function SignInPrompt({ invitedEmail, inviteId, hasAccount, accountConfirmed }) {
  // After sign-in/sign-up, send the user back to this same page so the
  // accept button takes over.
  const next = encodeURIComponent(`/v4/invite/${inviteId}`);
  const em = encodeURIComponent(invitedEmail);
  const loginHref = `/v4/login?email=${em}&next=${next}`;
  const signupHref = `/v4/signup?email=${em}&next=${next}`;
  const resetHref = `/v4/reset-password?email=${em}`;

  // Lead with the door that fits. Offering Sign in and Create an account
  // as equals sent a brand-new invitee through two failed sign-ins and
  // three password resets for an account that did not exist yet, none of
  // which could produce an email. The summary now says whether an
  // account exists for this address, so the page can be definite.
  if (!hasAccount) {
    return (
      <div>
        <p className="sl-d" style={para}>
          There is no GPDash account yet for <strong style={strong}>{invitedEmail}</strong>.
          Create one with that address and you will be brought straight back here to accept.
        </p>
        <Link href={signupHref} className="sl-btn sl-btn-primary w-full">Create an account</Link>
        <p className="sl-d" style={{ fontSize: 14, textAlign: 'center', margin: '8px 0 0' }}>
          Already have one? <Link href={loginHref} className="sl-link" style={linkRow}>Sign in</Link>
        </p>
      </div>
    );
  }

  if (!accountConfirmed) {
    return (
      <div>
        <p className="sl-d" style={para}>
          An account for <strong style={strong}>{invitedEmail}</strong> was started but the
          email address was never confirmed. Sign in and the sign-in page will offer to send a fresh
          confirmation code.
        </p>
        <Link href={loginHref} className="sl-btn sl-btn-primary w-full">Sign in</Link>
        <Link href={resetHref} className="sl-btn w-full" style={{ marginTop: 10 }}>Reset my password</Link>
      </div>
    );
  }

  return (
    <div>
      <p className="sl-d" style={para}>
        To accept, sign in with the email this invite was sent to:{' '}
        <strong style={strong}>{invitedEmail}</strong>
      </p>
      <Link href={loginHref} className="sl-btn sl-btn-primary w-full">Sign in</Link>
      <Link href={resetHref} className="sl-btn w-full" style={{ marginTop: 10 }}>Reset my password</Link>
    </div>
  );
}

function WrongAccountMessage({ callerEmail, invitedEmail, inviteId }) {
  return (
    <div>
      <Notice tone="tight" title="You are signed in with a different email">
        You are signed in as <strong>{callerEmail}</strong>, but this invite was sent to{' '}
        <strong>{invitedEmail}</strong>. Sign in with that address to accept, or ask the
        person who sent it to invite <strong>{callerEmail}</strong> instead.
      </Notice>
      {/* Same link the signed-out prompt uses, so signing in with the
          invited address comes straight back here to accept. */}
      <Link href={`/v4/login?email=${encodeURIComponent(invitedEmail || '')}&next=${encodeURIComponent(`/v4/invite/${inviteId}`)}`} className="sl-btn sl-btn-primary w-full" style={{ marginTop: 16 }}>Sign in with the invited email</Link>
    </div>
  );
}

function BackToSignIn() {
  return (
    <div style={{ textAlign: 'center', marginTop: 8 }}>
      <Link href="/v4/login" className="sl-link" style={linkRow}>Go to sign in</Link>
    </div>
  );
}

function Shell({ title, children }) {
  return (
    <CentredPage width={480}>
      <section className="sl-panel" style={{ padding: '26px 24px 24px' }}>
        {title && <h1 className="sl-h" style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.2, color: 'var(--g-text-max)', margin: '0 0 16px', overflowWrap: 'anywhere' }}>{title}</h1>}
        {children}
      </section>
    </CentredPage>
  );
}

const strong = { color: 'var(--g-text-max)', fontWeight: 600, overflowWrap: 'anywhere' };
const para = { fontSize: 14, lineHeight: 1.55, margin: '0 0 16px' };
const linkRow = { display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14 };
