// Shown for any address that matches no page, and wherever a page calls
// notFound(). Says what happened and offers the way back.
import Link from 'next/link';
import { CentredPage } from '@/app/_lib/public-ui';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <CentredPage width={460} brandHref="/">
      <section className="sl-panel" style={{ padding: '26px 24px 24px' }}>
        <p className="sl-k" style={{ margin: '0 0 6px' }}>Error 404</p>
        <h1 className="sl-h" style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.2, color: 'var(--g-text-max)', margin: '0 0 10px' }}>
          Page not found
        </h1>
        <p style={{ fontSize: 15, color: 'var(--g-text-soft)', lineHeight: 1.55, margin: '0 0 20px' }}>
          There is nothing at this address. The link may be mistyped or out of date, or the
          thing it pointed to may have been removed.
        </p>
        <Link href="/" className="sl-btn sl-btn-primary w-full">Go to your dashboard</Link>
        <Link href="/v4/dashboard" className="sl-btn w-full" style={{ marginTop: 10 }}>See your practices</Link>
      </section>
    </CentredPage>
  );
}
