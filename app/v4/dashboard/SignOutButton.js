'use client';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';

export default function SignOutButton() {
  const router = useRouter();
  const supabase = createClient();

  const handleSignOut = async () => {
    if (supabase) {
      // Audit: log BEFORE signOut. After signOut returns, auth.uid()
      // inside the RPC is null, so log_auth_event would reject the
      // call. Logging first attributes the row to the right user.
      await supabase.rpc('log_auth_event', {
        event_type: 'logout',
        details: null,
      }).then(null, () => {});
      await supabase.auth.signOut();
    }
    router.push('/v4/login');
    router.refresh();
  };

  return (
    <button type="button" onClick={handleSignOut} className="sl-btn">Sign out</button>
  );
}
