// /v4/admin — platform admin landing page. Lists every practice on the
// platform with member counts and quick links. Only accessible if the
// signed-in user has profiles.is_platform_admin = true.
//
// This is for support and oversight, not day-to-day practice work — for
// that, click into a practice and use the normal /p/[slug] dashboard,
// which RLS lets the platform admin into via the is_practice_admin()
// override.

import { cookies } from 'next/headers';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/server';
import { requireAdmin } from '@/lib/admin-guard';
import { AdminShell, StatTile, Stats, TableScroll, mono } from './_ui';
import { Card, ConfigError, Notice, NotSet, fmtDate, plural } from '@/app/_lib/public-ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Practices, platform admin' };

export default async function AdminPracticesPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) return <ConfigError />;

  // Auth + platform-admin + MFA enforcement in one call. Redirects on
  // any failure; if we get past this line the user is fully cleared.
  await requireAdmin(supabase, { returnTo: '/v4/admin' });

  const { data: practices, error } = await supabase.rpc('admin_list_practices');
  const list = practices || [];

  return (
    <AdminShell
      active="practices"
      title="Practices"
      sub="Every practice on GPDash. Open one to work in it as its staff do, or manage it to change its details and members."
    >
      {error && <Notice tone="short" title="The practice list could not be loaded">{error.message}</Notice>}

      <Stats min={180}>
        <StatTile label="Practices" value={list.length} />
        <StatTile label="Members" value={list.reduce((s, p) => s + Number(p.member_count || 0), 0)} sub="Across all practices" />
        <StatTile label="Clinicians" value={list.reduce((s, p) => s + Number(p.clinician_count || 0), 0)} sub="Across all practices" />
      </Stats>

      <Card title="All practices" sub={plural(list.length, 'practice')} pad={false}>
        {list.length === 0 ? (
          <p className="sl-d" style={{ padding: '28px 20px', margin: 0, textAlign: 'center' }}>
            {error ? 'Nothing to show because the list could not be loaded.' : 'No practices have been created yet.'}
          </p>
        ) : (
          <TableScroll label="All practices">
            <table className="sl-table" style={{ minWidth: 860 }}>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Address name</th>
                  <th scope="col">ODS code</th>
                  <th scope="col">Region</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Members</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Clinicians</th>
                  <th scope="col">Created</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" style={{ color: 'var(--g-text-max)', fontWeight: 500 }}>{p.name}</th>
                    <td className="sl-d" style={mono}>{p.slug}</td>
                    <td className="sl-d" style={mono}>{p.ods_code || <NotSet>None</NotSet>}</td>
                    <td className="sl-d">{p.region || <NotSet>None</NotSet>}</td>
                    <td style={{ textAlign: 'right' }}>{p.member_count}</td>
                    <td style={{ textAlign: 'right' }}>{p.clinician_count}</td>
                    <td className="sl-d" style={{ whiteSpace: 'nowrap' }}>{fmtDate(p.created_at)}</td>
                    <td style={{ textAlign: 'right', paddingRight: 0 }}>
                      <span style={{ display: 'inline-flex', gap: 8 }}>
                        <Link href={`/p/${p.slug}`} className="sl-btn sl-btn-sm" aria-label={`Open ${p.name} dashboard`}>Open</Link>
                        <Link href={`/v4/admin/practices/${p.id}`} className="sl-btn sl-btn-sm" aria-label={`Manage ${p.name}`}>Manage</Link>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Card>

      <PublicLegalLinksCard />
    </AdminShell>
  );
}

// Card surfacing the unlisted public /legal pages so platform admins
// can find and share them. These URLs are deliberately not linked
// anywhere else in the app (the legal landing page also carries
// noindex/nofollow), so this card is the canonical entry point.
//
// Intended use: paste a URL into an email to a practice's IG officer
// during due diligence. The pages render cleanly without auth so the
// recipient can read them straight away.
function PublicLegalLinksCard() {
  const links = [
    { href: '/legal', label: 'Legal and compliance', desc: 'The index of practice-facing documents: the agreement, the DSPT pack, the privacy notice and the sub-processors. Share this one for the full set.' },
    { href: '/legal/dpa', label: 'Data processing agreement', desc: 'The Article 28 agreement template, for an IG officer who only wants this one.' },
    { href: '/legal/dspt', label: 'DSPT evidence pack', desc: 'GPDash controls mapped to all 10 NHS DSPT standards.' },
    { href: '/privacy', label: 'Privacy notice', desc: 'Also linked from the foot of the sign-in pages.' },
    { href: '/privacy/processors', label: 'Sub-processors', desc: 'Also linked from the privacy notice.' },
  ];

  return (
    <Card title="Public legal pages" sub="Not linked from the public site" pad="12px 20px 8px">
      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 4px', maxWidth: '70ch' }}>
        For sharing with a practice&apos;s information governance lead during due diligence. They open without signing in, so the address can be pasted straight into an email. Each opens in a new tab.
      </p>
      {links.map((link) => (
        <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="sl-row" style={{ textDecoration: 'none', alignItems: 'baseline', flexWrap: 'wrap', gap: '2px 14px' }}>
          <span style={{ flex: '0 0 220px', maxWidth: '100%', color: 'var(--g-text-max)', fontWeight: 500 }}>{link.label}</span>
          <span style={{ flex: '1 1 260px', minWidth: 0 }}>
            <span className="sl-m" style={{ display: 'block', fontSize: 13, color: 'var(--g-text-soft)', textDecoration: 'underline', textUnderlineOffset: 2 }}>{link.href}</span>
            <span className="sl-d" style={{ display: 'block', fontSize: 13, lineHeight: 1.45, marginTop: 2 }}>{link.desc}</span>
          </span>
        </a>
      ))}
    </Card>
  );
}
