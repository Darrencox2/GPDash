// AdminNav: the strip at the top of every /v4/admin page. The logo, a
// chip saying this is the platform admin area (not a practice), the way
// back to the practice list, and the links between the admin pages.
//
// The page links are real links, so they open in a new tab and work
// without script; the current one is marked with aria-current.

import Link from 'next/link';
import BrandHeader from '@/app/v4/_lib/BrandHeader';

const TABS = [
  { id: 'practices', label: 'Practices', href: '/v4/admin' },
  { id: 'users', label: 'Users', href: '/v4/admin/users' },
  { id: 'nhs-data', label: 'NHS data', href: '/v4/admin/nhs-data' },
  { id: 'retention', label: 'Retention', href: '/v4/admin/retention' },
  { id: 'errors', label: 'Errors', href: '/v4/admin/errors' },
];

export default function AdminNav({ active }) {
  return (
    <header style={{ marginBottom: 24 }}>
      <div className="sl-sb" style={{ flexWrap: 'wrap', gap: '12px 16px', marginBottom: 16 }}>
        <div className="sl-r" style={{ flexWrap: 'wrap', gap: '8px 14px' }}>
          <BrandHeader href="/v4/admin" />
          <span className="sl-chip sl-chip-over">Platform admin</span>
        </div>
        <Link href="/v4/dashboard" className="sl-btn">Back to your practices</Link>
      </div>

      <nav aria-label="Admin pages" className="sl-seg">
        {TABS.map((t) => {
          const on = active === t.id;
          return (
            <Link
              key={t.id}
              href={t.href}
              aria-current={on ? 'page' : undefined}
              style={{
                display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 14px', borderRadius: 9,
                fontSize: 14, fontWeight: on ? 600 : 500, whiteSpace: 'nowrap', flex: 'none', textDecoration: 'none',
                color: on ? 'var(--sl-seg-on-fg)' : 'var(--g-text-soft)',
                background: on ? 'var(--sl-seg-on-bg)' : 'transparent',
              }}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
