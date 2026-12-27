// /v4/admin/retention — admin view of the retention policy + manual
// cleanup trigger.
//
// Shows:
//   - The current retention windows for each table (sourced from
//     /lib/retention-policy.js — single source of truth shared with
//     the privacy notice and RoPA)
//   - The scheduled cron status (daily at 03:00 UTC)
//   - A "Dry-run cleanup now" button that hits the cleanup endpoint
//     with dry_run=true and shows the per-table counts
//   - A "Run cleanup now" button with typed-confirm friction for the
//     actual destructive action
//
// All trigger paths go through the same /api/cron/retention-cleanup
// route — the route accepts both the Vercel cron secret and a
// platform-admin session, so this UI just authenticates as the admin
// they already are.

import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { requireAdmin } from '@/lib/admin-guard';
import { AdminShell, TableScroll, mono } from '../_ui';
import { Card, ConfigError, Notice, NotSet, Row } from '@/app/_lib/public-ui';
import RetentionControls from './RetentionControls';
import { retentionSummary } from '@/lib/retention-policy';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Retention, platform admin' };

export default async function RetentionAdminPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) return <ConfigError />;
  await requireAdmin(supabase, { returnTo: '/v4/admin/retention' });

  const summary = retentionSummary();

  // Fetch the most recent retention_cleanup_run audit entry so the
  // page can show "Last run: …" with the headline result.
  const { data: lastRun, error: lastRunError } = await supabase
    .from('platform_audit_events')
    .select('created_at, description, details')
    .eq('action', 'other')
    .ilike('description', 'Retention cleanup%')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return (
    <AdminShell
      active="retention"
      title="Data retention"
      sub={(
        <>
          How long GPDash keeps each kind of personal data. These periods are the policy: the
          privacy notice quotes them and the nightly clean-up enforces them. They are set in{' '}
          <code className="sl-m" style={{ fontSize: 13 }}>lib/retention-policy.js</code>.
        </>
      )}
    >
      {lastRunError && <Notice tone="short" title="The last run could not be loaded">{lastRunError.message}</Notice>}

      <Card title="Clean-up schedule" pad="4px 20px">
        <Row label="Runs">Every night at 03:00 UTC</Row>
        <Row label="Last run">
          {lastRun ? (
            <>
              {new Date(lastRun.created_at).toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })} UTC
              <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{lastRun.description}</span>
            </>
          ) : (
            <NotSet>{lastRunError ? 'Not known' : 'No runs recorded yet'}</NotSet>
          )}
        </Row>
      </Card>

      <Card title="How long each kind of data is kept" pad={false}>
        <TableScroll label="Retention periods">
          <table className="sl-table" style={{ minWidth: 620 }}>
            <thead>
              <tr>
                <th scope="col">Table</th>
                <th scope="col">What it holds</th>
                <th scope="col" style={{ textAlign: 'right', paddingRight: 0 }}>Kept for</th>
              </tr>
            </thead>
            <tbody>
              {summary.map(row => (
                <tr key={row.name}>
                  <th scope="row" className="sl-d" style={mono}>{row.name}</th>
                  <td style={{ lineHeight: 1.45 }}>{row.description}</td>
                  <td style={{ textAlign: 'right', paddingRight: 0, color: 'var(--g-text-max)', fontWeight: 500, whiteSpace: 'nowrap' }}>{row.retentionLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="sl-d" style={{ fontSize: 13, lineHeight: 1.55, margin: 0, padding: '12px 20px 16px', borderTop: '1px solid var(--sl-line)', maxWidth: '80ch' }}>
          Not covered by this clean-up: uploaded appointment reports (<span className="sl-m">huddle_csv_data</span>) are trimmed
          to a rolling 4 months on every upload; rate-limit counters expire by themselves within minutes;
          and blocked-request reports sit in the hosting logs, which are cleared after 30 days.
        </p>
      </Card>

      {/* Manual run controls: interactive */}
      <RetentionControls lastRunResults={lastRun?.details?.results || null} />
    </AdminShell>
  );
}
