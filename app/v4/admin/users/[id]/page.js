// /v4/admin/users/[id] — user detail. Shows email + identity, all
// practice memberships, and admin actions: edit profile, manage
// memberships, delete user, send password reset.

import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { requireAdmin } from '@/lib/admin-guard';
import { AdminShell, mono } from '../../_ui';
import { Card, ConfigError, Notice, Row, fmtDateTime } from '@/app/_lib/public-ui';
import PasswordResetButton from './PasswordResetButton';
import UserActions, { DeleteUserCard } from './UserActions';
import GenerateLinkButton from './GenerateLinkButton';
import SuspensionCard from './SuspensionCard';
import UserActivityTimeline from './UserActivityTimeline';
import ImpersonateButton from './ImpersonateButton';
import CopyableValue from '@/components/CopyableValue';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'User, platform admin' };

const BACK = { href: '/v4/admin/users', label: 'All users' };

export default async function AdminUserDetailPage({ params }) {
  const { id: userId } = await params;

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) return <ConfigError />;

  const { user } = await requireAdmin(supabase, { returnTo: `/v4/admin/users/${userId}` });

  const { data: details, error } = await supabase.rpc('admin_get_user', {
    target_user_id: userId,
  });
  if (error) {
    return (
      <AdminShell active="users" title="User" back={BACK} width={980}>
        <Notice tone="short" title="This user could not be loaded">{error.message}</Notice>
      </AdminShell>
    );
  }
  if (!details) notFound();

  // Pull every practice for the membership picker.
  const { data: practiceRows } = await supabase.rpc('admin_list_practices');
  const allPractices = (practiceRows || []).map(p => ({ id: p.id, name: p.name, slug: p.slug }));

  return (
    <AdminShell
      active="users"
      back={BACK}
      width={980}
      title={<span style={{ overflowWrap: 'anywhere' }}>{details.email}</span>}
      sub={details.name || null}
      actions={(details.suspended_at || details.is_platform_admin || !details.email_confirmed_at) ? (
        <>
          {details.suspended_at && <span className="sl-chip sl-chip-short">Suspended</span>}
          {details.is_platform_admin && <span className="sl-chip sl-chip-over">Platform admin</span>}
          {!details.email_confirmed_at && <span className="sl-chip sl-chip-tight">Email unconfirmed</span>}
        </>
      ) : null}
    >
      {/* Identity (read-only: name editing is handled by UserActions) */}
      <Card title="Account" pad="4px 20px">
        <Row label="Email">
          <CopyableValue value={details.email} title="Copy email"><span style={{ overflowWrap: 'anywhere' }}>{details.email}</span></CopyableValue>
        </Row>
        <Row label="User ID">
          <CopyableValue value={details.id} title="Copy user ID">
            <span className="sl-d" style={{ ...mono, fontSize: 12, overflowWrap: 'anywhere' }}>{details.id}</span>
          </CopyableValue>
        </Row>
        <Row label="Created">{fmtDateTime(details.created_at)}</Row>
        <Row label="Last sign-in">{details.last_sign_in_at ? fmtDateTime(details.last_sign_in_at) : 'Never'}</Row>
      </Card>

      {/* Profile editing and membership management */}
      <UserActions user={details} allPractices={allPractices} />

      {/* Activity timeline: recent audit + auth events for this user
          across every practice they touch. Cross-practice support
          view: "what has this person actually been doing?" */}
      <Card title="Recent activity" pad="4px 20px 8px">
        <UserActivityTimeline userId={details.id} />
      </Card>

      {/* Impersonation: sign in as this user for support / debugging.
          Powerful capability; every session is logged with reason +
          time-limited to 1 hour. See ImpersonateButton for the
          list of refusal cases (self / suspended / other admin). */}
      <Card title="Sign in as this user">
        <ImpersonateButton user={details} currentUserIsTarget={user.id === details.id} />
      </Card>

      {/* Sign-in / confirmation link generation. Useful for users
          stuck on email_unconfirmed, or anyone who can't access their
          email but the admin can verify identity by other means. */}
      <Card title="Sign-in link">
        <GenerateLinkButton email={details.email} emailUnconfirmed={!details.email_confirmed_at} />
      </Card>

      {/* Password reset stays separate: it's a one-shot transactional action */}
      <Card title="Password reset">
        <PasswordResetButton email={details.email} />
      </Card>

      {/* Suspend / unsuspend: less drastic than delete. Reversible. */}
      <Card title="Suspension" tone={details.suspended_at ? 'tight' : null}>
        <SuspensionCard user={details} />
      </Card>

      {/* Permanent deletion, last on the page. */}
      <DeleteUserCard user={details} />
    </AdminShell>
  );
}
