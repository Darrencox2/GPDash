// /v4/admin/practices/[id] — platform-admin practice detail.
//
// Stays inside the admin shell (AdminNav at the top) rather than dropping
// into the practice's own DashboardShell — that mode-switch was confusing
// when the goal is "manage this practice as platform admin".
//
// Scope:
//   - Identity card (name, ODS, slug, postcode, list size, region, etc.)
//   - Stats (members, clinicians, setup status)
//   - Members management — add existing user, change role, remove
//   - Quick links to deeper settings (the practice's own /v4/practice/[slug]
//     pages still exist for the practice-admin self-service experience)
//   - Delete (typed confirmation), last on the page
//
// We don't duplicate the deep settings forms (PracticeSetupForm,
// BuddyCoverSettings, DemandTab, etc.) here — they're 800+ lines and
// changing them in two places would invite drift. Linked instead.

import { notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/server';
import { requireAdmin } from '@/lib/admin-guard';
import { AdminShell, StatTile, Stats, mono } from '../../_ui';
import { Card, ConfigError, Notice, NotSet, Row, fmtDate, fmtDateTime } from '@/app/_lib/public-ui';
import PracticeMembers from './PracticeMembers';
import DeletePracticeButton from './DeletePracticeButton';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Practice, platform admin' };

const BACK = { href: '/v4/admin', label: 'All practices' };

export default async function AdminPracticeDetailPage({ params }) {
  const { id: practiceId } = await params;

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) return <ConfigError />;

  await requireAdmin(supabase, { returnTo: `/v4/admin/practices/${practiceId}` });

  const { data: details, error } = await supabase.rpc('admin_get_practice_detail', {
    target_practice_id: practiceId,
  });
  if (error) {
    return (
      <AdminShell active="practices" title="Practice" back={BACK} width={980}>
        <Notice tone="short" title="This practice could not be loaded">{error.message}</Notice>
      </AdminShell>
    );
  }
  if (!details) notFound();

  const settings = [
    ['details', 'Details'],
    ['users', 'Users'],
    ['buddy-cover', 'Buddy rules'],
    ['demand', 'Targets and demand model'],
    ['resources', 'TeamNet and imports'],
    ['activity', 'Activity'],
  ];

  return (
    <AdminShell
      active="practices"
      back={BACK}
      width={980}
      title={details.name}
      sub={<span className="sl-m">{details.slug}</span>}
      actions={(
        <>
          {!details.setup_completed_at && <span className="sl-chip sl-chip-tight">Setup not finished</span>}
          <Link href={`/p/${details.slug}`} className="sl-btn sl-btn-primary">Open dashboard</Link>
        </>
      )}
    >
      <Stats min={180}>
        <StatTile label="Members" value={details.members.length} />
        <StatTile label="Clinicians" value={details.clinician_count} />
        <StatTile label="List size" value={details.list_size ? details.list_size.toLocaleString('en-GB') : 'Not set'} sub={details.list_size ? 'Registered patients' : null} />
      </Stats>

      {/* Identity */}
      <Card title="Details" pad="4px 20px">
        <Row label="ODS code">{details.ods_code ? <span style={mono}>{details.ods_code}</span> : <NotSet />}</Row>
        <Row label="Postcode">{details.postcode || <NotSet />}</Row>
        <Row label="Region">{details.region || <NotSet />}</Row>
        <Row label="Created">{fmtDateTime(details.created_at)}</Row>
        <Row label="Setup finished">{details.setup_completed_at ? fmtDate(details.setup_completed_at) : <span className="sl-chip sl-chip-tight">Not yet</span>}</Row>
      </Card>

      {/* Members */}
      <PracticeMembers practice={details} />

      {/* Deeper settings: link out to the practice's own settings */}
      <Card title="Practice settings">
        <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 14px', maxWidth: '70ch' }}>
          The detailed settings live on the practice&apos;s own settings pages. You see what its
          owner sees, plus the parts only platform admins can change.
        </p>
        <div className="sl-r" style={{ flexWrap: 'wrap' }}>
          {settings.map(([tab, label]) => (
            <Link key={tab} href={`/v4/practice/${details.slug}?tab=${tab}`} className="sl-btn">{label}</Link>
          ))}
        </div>
      </Card>

      {/* Permanent deletion, last on the page. */}
      <Card title="Delete this practice" tone="short">
        <DeletePracticeButton
          practiceId={details.id}
          practiceName={details.name}
          practiceSlug={details.slug}
        />
      </Card>
    </AdminShell>
  );
}
