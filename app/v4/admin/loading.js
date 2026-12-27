// Shown at once while an admin page loads its data, so moving between
// the admin pages never looks frozen. The nav stays put; only the body
// is a spinner.
import AdminNav from './AdminNav';
import { Spinner } from '@/app/_lib/public-ui';

export default function AdminLoading() {
  return (
    <div className="sl-page min-h-screen" style={{ background: 'var(--app-bg)' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto', padding: '24px 16px 48px', boxSizing: 'border-box' }}>
        <AdminNav />
        <div className="sl-r sl-d" aria-busy="true" style={{ minHeight: 120, justifyContent: 'center' }}>
          <Spinner size={22} />
          <span>Loading…</span>
        </div>
      </div>
    </div>
  );
}
