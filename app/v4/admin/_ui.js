// app/v4/admin/_ui.js
//
// The pieces the platform admin pages share: the page shell (nav, title,
// footer), stat tiles, the scrolling table wrapper and the control styles.
// No hooks: safe for server and client components.

import Link from 'next/link';
import AdminNav from './AdminNav';
import { PageTitle, inputStyle } from '@/app/_lib/public-ui';

export function AdminShell({ active, title, sub, actions = null, back = null, width = 1180, children }) {
  return (
    <div className="sl-page min-h-screen" style={{ background: 'var(--app-bg)' }}>
      <div style={{ maxWidth: width, margin: '0 auto', padding: '24px 16px 48px', boxSizing: 'border-box' }}>
        <AdminNav active={active} />
        <main>
          {back && (
            <Link href={back.href} className="sl-link" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14, marginTop: -8 }}>
              <span aria-hidden="true" style={{ marginRight: 6 }}>&lsaquo;</span>{back.label}
            </Link>
          )}
          <PageTitle sub={sub} actions={actions}>{title}</PageTitle>
          <div className="sl-grid">{children}</div>
        </main>
        <footer className="sl-sb sl-d" style={{ marginTop: 32, paddingTop: 16, borderTop: '1px solid var(--sl-line)', fontSize: 13, flexWrap: 'wrap' }}>
          <span>GPDash platform admin</span>
          <span>Only platform admins can see these pages.</span>
        </footer>
      </div>
    </div>
  );
}

// A strip of figures inside one panel.
export function Stats({ children, min = 150 }) {
  return (
    <div className="sl-panel" style={{ padding: 14 }}>
      <div className="sl-grid" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 10 }}>{children}</div>
    </div>
  );
}

const TONE_FG = { ok: 'var(--sl-ok-fg)', tight: 'var(--sl-tight-fg)', short: 'var(--sl-short-fg)', over: 'var(--sl-over-fg)' };
export function StatTile({ label, value, sub, tone = null }) {
  return (
    <div className="sl-in" style={{ padding: '12px 14px' }}>
      <div className="sl-d" style={{ fontSize: 13 }}>{label}</div>
      <div className="sl-h" style={{ fontSize: 26, fontWeight: 500, lineHeight: 1.2, color: TONE_FG[tone] || 'var(--g-text-max)', marginTop: 2 }}>{value}</div>
      {sub && <div className="sl-d" style={{ fontSize: 13, marginTop: 1, lineHeight: 1.4 }}>{sub}</div>}
    </div>
  );
}

// A table inside a panel: it scrolls sideways within the panel on a
// narrow screen, so the page itself never does.
export function TableScroll({ children, label }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} style={{ position: 'relative', overflowX: 'auto', padding: '0 20px' }}>
      {children}
    </div>
  );
}

// Controls.
export const selectStyle = { ...inputStyle, width: 'auto', maxWidth: '100%', padding: '0 10px', fontSize: 14, cursor: 'pointer' };
export const fieldStyle = { ...inputStyle, fontSize: 14 };
export const dangerButton = { background: '#dc2626', borderColor: '#dc2626', color: '#ffffff', fontWeight: 600 };
export const dangerQuiet = { color: 'var(--sl-short-fg)' };
export const mono = { fontFamily: 'var(--font-mono)', fontSize: 13 };
