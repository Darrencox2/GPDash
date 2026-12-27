// /r/unsubscribe/[token] — the page a recipient lands on from the footer
// link in a scheduled report email.
//
// Server component: resolves the token so the page can name what they are
// actually stopping ("the Monday email with Fill rate and Duty share")
// rather than asking them to confirm something anonymous. Nothing is
// changed by loading this page — the opt-out only happens when the button
// is pressed, which POSTs. A GET must stay safe here, because mail scanners
// and Safe Links follow footer links without a human involved.

import { createAdminClient } from '@/utils/supabase/admin';
import { resolveToken } from '@/lib/report-unsubscribe';
import UnsubscribeForm from './UnsubscribeForm';
import { CentredPage } from '@/app/_lib/public-ui';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Unsubscribe',
  robots: { index: false, follow: false },
};

export default async function UnsubscribePage({ params }) {
  const { token } = await params;
  const admin = createAdminClient();
  const resolved = admin ? await resolveToken(admin, token) : null;

  if (!resolved) {
    return (
      <Shell>
        <h1 style={H1}>This link is no longer valid</h1>
        <p style={P}>
          It may already have been used, or the report it came from may have been deleted.
          If you are still receiving emails you did not ask for, reply to one of them and
          ask the practice to remove you.
        </p>
      </Shell>
    );
  }

  const { practiceName, reportNames, schedule, recipient, alreadyOff } = resolved;

  return (
    <Shell>
      <UnsubscribeForm
        token={token}
        email={recipient.email}
        practiceName={practiceName}
        reportNames={reportNames}
        cadence={schedule.cadence}
        alreadyOff={alreadyOff}
      />
    </Shell>
  );
}

const H1 = { fontFamily: 'var(--font-heading)', margin: '0 0 12px', fontSize: 24, fontWeight: 500, color: 'var(--g-text-max)', lineHeight: 1.2 };
const P = { margin: 0, fontSize: 15, lineHeight: 1.6, color: 'var(--g-text-soft)' };

// The same calm single-panel page as sign in. The people who land here
// come from an inbox and may never have seen GPDash, so there is one
// panel, plain words and nothing else to work out. The logo is not a link
// to the app: there is nothing behind it for someone without an account.
function Shell({ children }) {
  return (
    <CentredPage width={520} brandHref="/privacy">
      <section className="sl-panel" style={{ padding: '26px 24px 24px' }}>{children}</section>
    </CentredPage>
  );
}
