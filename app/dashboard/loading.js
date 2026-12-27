// Branded splash, streamed instantly while the server prepares the
// dashboard. One shared component so every way in looks the same.
import LaunchSplash from '@/app/_lib/LaunchSplash';

export default function Loading() {
  return <LaunchSplash message="Loading your practice…" />;
}
