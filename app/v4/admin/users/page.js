// /v4/admin/users — search and list every user on the platform.

import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { requireAdmin } from '@/lib/admin-guard';
import { AdminShell } from '../_ui';
import { ConfigError, Notice } from '@/app/_lib/public-ui';
import UserSearch from './UserSearch';
import UserListTable from './UserListTable';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Users, platform admin' };

export default async function AdminUsersPage({ searchParams }) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) return <ConfigError />;

  await requireAdmin(supabase, { returnTo: '/v4/admin/users' });

  const search = (await searchParams)?.q || '';
  const { data: users, error } = await supabase.rpc('admin_list_users', {
    search_query: search || null,
  });

  return (
    <AdminShell
      active="users"
      title="Users"
      sub="Everyone with a GPDash account. Search by email or name, then open a person to see and change their account."
    >
      <UserSearch initialSearch={search} />

      {error && <Notice tone="short" title="The user list could not be loaded">{error.message}</Notice>}

      {/* UserListTable handles stats, filters, sort and the no-practice flag.
          The server still runs the search query (preserves the ?q= URL flow)
          and passes the rows down. */}
      <UserListTable users={users || []} search={search} />
    </AdminShell>
  );
}
