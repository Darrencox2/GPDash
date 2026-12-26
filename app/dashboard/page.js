// /dashboard?practice=UUID — legacy URL, kept for one release as a redirect
// to the new canonical /p/[slug] route. Existing bookmarks keep working.
//
// New code should always link to /p/[slug] directly.

import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { resolvePracticeIdentifier } from '@/lib/v4-data';

export const dynamic = 'force-dynamic';

export default async function LegacyDashboardRedirect({ searchParams }) {
  const params = await searchParams;
  const practiceId = params?.practice;
  // Carry the section across, so a link to a page lands on that page.
  const section = typeof params?.section === 'string' && /^[a-z0-9-]{1,40}$/.test(params.section) ? params.section : null;
  if (!practiceId) redirect('/v4/dashboard');

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) redirect('/v4/dashboard');

  const practice = await resolvePracticeIdentifier(supabase, practiceId);
  if (!practice) redirect('/v4/dashboard');

  redirect(`/p/${practice.slug}${section ? `?section=${section}` : ''}`);
}
