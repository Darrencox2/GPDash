// /v4/goodbye: landing page after successful account deletion.
// Public (no auth: the user no longer has an account).

import Link from 'next/link';
import { CentredPage } from '@/app/_lib/public-ui';

export const metadata = {
  title: 'Account deleted',
  robots: { index: false, follow: false },
};

export default function GoodbyePage() {
  return (
    <CentredPage width={460}>
      <section className="sl-panel" style={{ padding: '28px 24px 24px', textAlign: 'center' }}>
        <div aria-hidden="true" style={{ width: 52, height: 52, borderRadius: 14, margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--sl-ok-soft)', color: 'var(--sl-ok-fg)' }}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6L9 17l-5-5" />
          </svg>
        </div>

        <h1 className="sl-h" style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.2, color: 'var(--g-text-max)', margin: '0 0 12px' }}>
          Your account has been deleted
        </h1>

        <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--g-text-soft)', margin: '0 0 10px' }}>
          Your GPDash account, profile, two-step sign-in devices and practice memberships
          have been permanently removed.
        </p>
        <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--g-text-soft)', margin: '0 0 16px' }}>
          Audit log entries you appeared in have been anonymised. They stay for the
          practice&apos;s records but no longer identify you.
        </p>

        <p className="sl-in sl-d" style={{ fontSize: 13, lineHeight: 1.55, padding: '10px 12px', margin: '0 0 20px', textAlign: 'left' }}>
          If you change your mind you can create a new GPDash account at any time,
          but the old one cannot be restored.
        </p>

        <Link href="/v4/login" className="sl-btn sl-btn-primary w-full">Go to sign in</Link>
      </section>
    </CentredPage>
  );
}
