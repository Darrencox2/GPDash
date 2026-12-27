// /v4/admin/errors — recent client crash reports.
//
// The other half of app_errors: capture is worthless if nobody looks.
// Platform admins only, enforced twice — the RPC guards on
// is_platform_admin() inside its own query, and RLS on the table has no
// broad select policy.
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { requireAdmin } from '@/lib/admin-guard';
import { AdminShell } from '../_ui';
import { Card, ConfigError, Notice, fmtDateTime, plural } from '@/app/_lib/public-ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Errors, platform admin' };

// What each source means, in words, with the chip tone that goes with it.
const SOURCES = {
  boundary:  { tone: 'short', label: 'Page crash' },
  unhandled: { tone: 'tight', label: 'Unhandled error' },
  client:    { tone: 'mute',  label: 'Reported' },
  csp:       { tone: 'over',  label: 'Blocked by security policy' },
  ratelimit: { tone: 'tight', label: 'Rate limit switched off' },
};

function timeAgo(iso) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}

export default async function AdminErrorsPage() {
  const supabase = createClient(await cookies());
  if (!supabase) return <ConfigError />;

  // The same gate as every other admin page: signed in, platform admin,
  // two-step verified this session. (This page used to check only the
  // first two itself.)
  await requireAdmin(supabase, { returnTo: '/v4/admin/errors' });

  const { data: errors, error } = await supabase.rpc('list_app_errors', { limit_count: 100 });
  const list = errors || [];

  return (
    <AdminShell
      active="errors"
      title="Errors"
      sub="Crashes and blocked requests reported by browsers in the last 90 days, newest first, up to 100. Older reports are cleared by the retention job."
    >
      {error && <Notice tone="short" title="The error reports could not be loaded">{error.message}</Notice>}

      {!error && list.length === 0 && (
        <Card pad="28px 20px">
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 16, color: 'var(--g-text-max)', fontWeight: 500, marginBottom: 4 }}>No errors reported</div>
            <div className="sl-d" style={{ fontSize: 14 }}>Reports appear here within seconds of happening.</div>
          </div>
        </Card>
      )}

      {list.length > 0 && (
        <Card title="Reports" sub={plural(list.length, 'report')} pad="4px 20px">
          {list.map((e) => {
            const s = SOURCES[e.source] || SOURCES.client;
            return (
              <article key={e.id} style={{ padding: '14px 0', borderBottom: '1px solid var(--sl-line)' }}>
                <div className="sl-r" style={{ flexWrap: 'wrap', gap: '6px 10px', marginBottom: 8 }}>
                  <span className={`sl-chip sl-chip-${s.tone}`}>{s.label}</span>
                  {e.path && <code className="sl-m" style={{ fontSize: 13, color: 'var(--g-text-soft)', overflowWrap: 'anywhere' }}>{e.path}</code>}
                  {e.app_version && <span className="sl-d" style={{ fontSize: 13 }}>Version {e.app_version}</span>}
                  <time dateTime={e.created_at} title={fmtDateTime(e.created_at)} className="sl-d" style={{ fontSize: 13, marginLeft: 'auto' }}>
                    {timeAgo(e.created_at)}, {fmtDateTime(e.created_at)}
                  </time>
                </div>
                <div style={{ fontSize: 14, color: 'var(--g-text-max)', overflowWrap: 'anywhere', lineHeight: 1.5 }}>{e.message}</div>
                {(e.stack || e.component_stack) && (
                  <details style={{ marginTop: 6 }}>
                    <summary className="sl-link" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>Technical details</summary>
                    <pre className="sl-in sl-m" style={{ fontSize: 12, color: 'var(--g-text-soft)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '6px 0 0', padding: 12, lineHeight: 1.5 }}>
                      {[e.stack, e.component_stack].filter(Boolean).join('\n\n')}
                    </pre>
                  </details>
                )}
              </article>
            );
          })}
        </Card>
      )}
    </AdminShell>
  );
}
