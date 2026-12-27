// /p/[slug]/setup-in-progress — friendly holding page shown to regular
// team members who arrive before the practice owner has finished the
// setup wizard. We don't want them to see a half-empty dashboard with
// no clinicians, list size, etc. — that's a poor first impression and
// a confusing one (they'd think the product is broken).
//
// Owners/admins land directly in /v4/onboarding/setup/[id] instead of
// here, via the redirect logic in /p/[id]/page.js. This route is for
// "I'm a regular user and my owner hasn't finished setup yet" only.
//
// Once setup completes, the dashboard becomes accessible and this
// route is effectively dead — the parent /p/[id]/page.js no longer
// redirects here. We don't actively bounce people away from it; they
// can refresh /p/<slug> and they'll land on the dashboard.

import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import Link from 'next/link';
import { CentredPage } from '@/app/_lib/public-ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Setup in progress' };

export default async function SetupInProgressPage({ params }) {
  const { id } = await params;
  // cookies() is a Promise in Next 16 - the sync-access shim is gone, so
  // passing it unawaited made createClient call getAll() on a Promise and
  // threw a 500 on the one page every new practice owner is sent to.
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) redirect('/v4/login');

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/v4/login');

  // Resolve the practice from the slug.
  const { data: practice } = await supabase
    .from('practices')
    .select('id, name, slug, setup_completed_at')
    .eq('slug', id)
    .maybeSingle();

  if (!practice) redirect('/v4/dashboard');

  // If setup is already complete, stop showing the holding page —
  // bounce straight through to the dashboard.
  if (practice.setup_completed_at) {
    redirect(`/p/${practice.slug}`);
  }

  return (
    <CentredPage width={480} brandHref="/v4/dashboard">
      <section className="sl-panel" style={{ padding: '26px 24px 24px' }}>
        <h1 className="sl-h" style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.2, color: 'var(--g-text-max)', margin: '0 0 12px' }}>
          This practice is still being set up
        </h1>
        <p style={{ fontSize: 15, color: 'var(--g-text-soft)', lineHeight: 1.55, margin: '0 0 12px' }}>
          Whoever runs <strong style={{ color: 'var(--g-text-max)', fontWeight: 600 }}>{practice.name}</strong> on
          GPDash has not finished setting it up yet. There is nothing you need to do.
        </p>
        <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 20px' }}>
          Once setup is finished, this same address opens the practice dashboard. Try again later, or ask them how it is going.
        </p>
        <Link href={`/p/${practice.slug}`} className="sl-btn sl-btn-primary w-full">Check again</Link>
        <Link href="/v4/dashboard" className="sl-btn w-full" style={{ marginTop: 10 }}>Back to your practices</Link>
      </section>
    </CentredPage>
  );
}
