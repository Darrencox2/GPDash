// /launch — the home-screen app's start page (manifest start_url).
//
// Purpose: paint the branded splash with as close to ZERO network as possible.
// This page is fully static (no auth, no data) and cache-friendly (see
// vercel.json headers), and everything it needs is inline — so on repeat
// launches the phone renders it from local cache instantly, while the inline
// script navigates on to the real dashboard (via the fast-path cookie) in the
// background. The previous flow could not paint anything until a server
// round-trip completed; this decouples first pixel from the network entirely.

import LaunchSplash from '@/app/_lib/LaunchSplash';

export const dynamic = 'force-static';

export const metadata = { title: { absolute: 'GPDash' } };

const NAV_SCRIPT = `(function(){
  try {
    var m = document.cookie.match(/(?:^|; )gpdash-last-practice=([a-zA-Z0-9-]{1,64})(?:;|$)/);
    var dest = m ? '/p/' + m[1] : '/';
    // replace() so Back never returns to the splash
    window.location.replace(dest);
  } catch (e) { window.location.replace('/'); }
})();`;

export default function Launch() {
  return (
    <LaunchSplash message="Opening GPDash…">
      <noscript><meta httpEquiv="refresh" content="0;url=/" /></noscript>
      <script dangerouslySetInnerHTML={{ __html: NAV_SCRIPT }} />
    </LaunchSplash>
  );
}
