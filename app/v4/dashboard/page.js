// /v4/dashboard: the practice list. Protected, requires sign-in.
// Shows the signed-in user's practices and pending invites, the way to
// find or set up a practice, and a way to sign out. Someone with exactly
// one practice and no invites is sent straight to it.

import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/server';
import SignOutButton from './SignOutButton';
import AcceptInviteButton from './AcceptInviteButton';
import { Card, ColumnPage, ConfigError, NotSet, PageTitle, Row, fmtLongDate, plural, roleName } from '@/app/_lib/public-ui';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  if (!supabase) return <ConfigError />;

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/v4/login');

  // Fetch the user's profile (auto-created by the trigger)
  const { data: profile } = await supabase
    .from('profiles')
    .select('name, email, created_at')
    .eq('id', user.id)
    .single();

  // Fetch practices the user belongs to (RLS allows seeing other members of
  // the same practice, so we explicitly filter to only the current user's rows)
  const { data: memberships } = await supabase
    .from('practice_users')
    .select('role, joined_at, practices ( id, name, slug, ods_code )')
    .eq('user_id', user.id)
    .order('joined_at', { ascending: false });

  // Fetch any pending invites addressed to this user's email.
  // Wrapped to be tolerant of missing migration 003/004 — if the function or
  // table doesn't exist we just show no pending invites rather than crashing.
  let pendingInvites = null;
  try {
    const { data, error: invErr } = await supabase.rpc('get_my_pending_invites');
    if (!invErr) pendingInvites = data;
  } catch {
    // Silent fallback — get_my_pending_invites function not yet migrated
  }

  // Quality of life: if the user has exactly one practice and no pending
  // invites, skip the picker and go straight to the dashboard. They can
  // still get back here via the 'Switch practice' link in the dashboard footer.
  if (memberships?.length === 1 && (!pendingInvites || pendingInvites.length === 0)) {
    redirect(`/p/${memberships[0].practices.slug || memberships[0].practices.id}`);
  }

  const list = memberships || [];
  const invites = pendingInvites || [];
  const signedInAs = profile?.name || profile?.email || user.email;

  return (
    <ColumnPage width={720} brandHref="/v4/dashboard" actions={<SignOutButton />}>
      <PageTitle sub={`Signed in as ${signedInAs}`}>Your practices</PageTitle>

      <div className="sl-grid">
        {invites.length > 0 && (
          <Card title="Invites waiting for you" sub={plural(invites.length, 'invite')} tone="tight" pad="4px 20px">
            {invites.map((inv) => (
              <div key={inv.invite_id} className="sl-row" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                  <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{inv.practice_name}</div>
                  <div className="sl-d" style={{ fontSize: 13, marginTop: 2, overflowWrap: 'anywhere' }}>
                    {inv.inviter_name} invited {inv.invitee_email} as {roleName(inv.role)}
                  </div>
                </div>
                <AcceptInviteButton inviteId={inv.invite_id} practiceName={inv.practice_name} />
              </div>
            ))}
          </Card>
        )}

        <Card
          title="Practices"
          sub={list.length > 0 ? plural(list.length, 'practice') : null}
          right={list.length > 0 ? <Link href="/v4/onboarding/create-practice" className="sl-btn sl-btn-sm">Add a practice</Link> : null}
          pad={list.length > 0 ? '4px 20px' : '20px'}
        >
          {list.length === 0 ? (
            <div style={{ maxWidth: '60ch' }}>
              <p style={{ fontSize: 15, color: 'var(--g-text-max)', margin: '0 0 6px', fontWeight: 500 }}>You are not a member of a practice yet.</p>
              <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 16px' }}>
                Find your practice to get started. If it is already on GPDash you can ask to join it
                from the same screen; if it is new, you set it up and become its owner. A colleague
                can also invite you from their Users page, and the invite will appear here.
              </p>
              <Link href="/v4/onboarding/create-practice" className="sl-btn sl-btn-primary">Find or set up your practice</Link>
            </div>
          ) : (
            list.map((m) => (
              <Link
                key={m.practices.id}
                href={`/p/${m.practices.slug || m.practices.id}`}
                className="sl-row"
                style={{ justifyContent: 'space-between', textDecoration: 'none', minHeight: 44 }}
              >
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 15, fontWeight: 500, color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{m.practices.name}</span>
                  {m.practices.ods_code && (
                    <span className="sl-d sl-m" style={{ display: 'block', fontSize: 12, marginTop: 2 }}>{m.practices.ods_code}</span>
                  )}
                </span>
                <span className="sl-r" style={{ flex: 'none' }}>
                  <span className="sl-chip sl-chip-mute">{roleName(m.role)}</span>
                  <span aria-hidden="true" className="sl-d" style={{ fontSize: 18 }}>&rsaquo;</span>
                </span>
              </Link>
            ))
          )}
        </Card>

        <Card title="Your account" right={<Link href="/v4/security" className="sl-btn sl-btn-sm">Security</Link>} pad="4px 20px">
          <Row label="Name">{profile?.name || <NotSet />}</Row>
          <Row label="Email">{profile?.email || user.email}</Row>
          <Row label="Joined">{profile?.created_at ? fmtLongDate(profile.created_at) : <NotSet>Not recorded</NotSet>}</Row>
          <Row label="User ID"><code className="sl-m sl-d" style={{ fontSize: 12 }}>{user.id}</code></Row>
        </Card>
      </div>
    </ColumnPage>
  );
}

export const metadata = { title: 'Your practices' };
