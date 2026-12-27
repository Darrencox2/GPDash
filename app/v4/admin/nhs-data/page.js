// /v4/admin/nhs-data — Platform admin page for managing the NHS OC
// baseline data uploads. Shows latest month present, freshness indicator,
// and the upload form for new monthly data.

import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { requireAdmin } from '@/lib/admin-guard';
import { AdminShell, TableScroll } from '../_ui';
import { Card, ConfigError, Notice, fmtDate, plural } from '@/app/_lib/public-ui';
import NhsDataUploader from './NhsDataUploader';
import ListSizeBackfill from './ListSizeBackfill';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'NHS data, platform admin' };

export default async function NhsDataAdminPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) return <ConfigError />;

  await requireAdmin(supabase, { returnTo: '/v4/admin/nhs-data' });

  // Get all months we have data for (most recent first)
  const { data: monthsRaw, error: monthsError } = await supabase
    .from('nhs_oc_baseline')
    .select('month, ingested_at')
    .order('month', { ascending: false });

  // Group by month (table has many rows per month)
  const monthsMap = new Map();
  for (const r of monthsRaw || []) {
    if (!monthsMap.has(r.month)) {
      monthsMap.set(r.month, { month: r.month, count: 0, ingested_at: r.ingested_at });
    }
    monthsMap.get(r.month).count++;
  }
  const months = Array.from(monthsMap.values());

  return (
    <AdminShell
      active="nhs-data"
      width={980}
      title="NHS data"
      sub={(
        <>
          The NHS England figures for online consultation submissions. They seed the demand
          prediction for a new practice and power the PCN and national comparisons. A new month is
          published about 6 weeks after the month ends. Download it from{' '}
          <a href="https://digital.nhs.uk/data-and-information/publications/statistical/submissions-via-online-consultation-systems-in-general-practice/" target="_blank" rel="noopener noreferrer" className="sl-link" style={{ fontSize: 'inherit' }}>
            digital.nhs.uk
          </a>{' '}
          (opens in a new tab) and upload it below.
        </>
      )}
    >
      {monthsError && <Notice tone="short" title="The list of months could not be loaded">{monthsError.message}</Notice>}

      <FreshnessReminder months={months} />

      <Card title="Months held" sub={months.length ? plural(months.length, 'month') : null} pad={false}>
        {months.length === 0 ? (
          <p className="sl-d" style={{ padding: '24px 20px', margin: 0 }}>
            {monthsError ? 'Nothing to show because the list could not be loaded.' : 'No months have been uploaded yet.'}
          </p>
        ) : (
          <TableScroll label="Months held">
            <table className="sl-table" style={{ minWidth: 420 }}>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Practices</th>
                  <th scope="col" style={{ textAlign: 'right', paddingRight: 0 }}>Uploaded</th>
                </tr>
              </thead>
              <tbody>
                {months.map(m => (
                  <tr key={m.month}>
                    <th scope="row" style={{ color: 'var(--g-text-max)', fontWeight: 500 }}>{formatMonthYear(m.month)}</th>
                    <td style={{ textAlign: 'right' }}>{m.count.toLocaleString('en-GB')}</td>
                    <td className="sl-d" style={{ textAlign: 'right', paddingRight: 0, whiteSpace: 'nowrap' }}>
                      {m.ingested_at ? `${fmtDate(m.ingested_at)} (${formatRelativeDate(m.ingested_at)})` : 'Not recorded'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Card>

      <NhsDataUploader />

      <ListSizeBackfill />
    </AdminShell>
  );
}

// The month column is a date (the first of the month), so it is read as
// UTC: otherwise a server west of Greenwich would name the month before.
function formatMonthYear(iso) {
  return new Date(iso).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function formatRelativeDate(iso) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24));
  if (days < 1) return 'today';
  if (days < 2) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  if (days < 60) return '1 month ago';
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? 'year' : 'years'} ago`;
}

function FreshnessReminder({ months }) {
  if (months.length === 0) return null;
  const latest = months[0];
  // NHS publishes ~6 weeks after month-end. So if today is past
  // (latest_month + 2 months mid-month), the next month is likely available.
  const cutoff = new Date(latest.month);
  cutoff.setUTCMonth(cutoff.getUTCMonth() + 2);
  cutoff.setUTCDate(15);
  if (new Date() < cutoff) return null;

  // Format the missing month
  const missing = new Date(latest.month);
  missing.setUTCMonth(missing.getUTCMonth() + 1);
  const missingLabel = formatMonthYear(missing);

  return (
    <Notice tone="tight" title={`${missingLabel} is probably ready to upload`}>
      The newest month held is {formatMonthYear(latest.month)}. NHS England usually publishes a
      month about 6 weeks after it ends, so {missingLabel} should be available. Until it is
      uploaded, new practices are seeded from {formatMonthYear(latest.month)}.
    </Notice>
  );
}
