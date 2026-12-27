// Branded splash, streamed instantly while the server looks up the
// signed-in user's practices.
import LaunchSplash from '@/app/_lib/LaunchSplash';

export default function Loading() {
  return <LaunchSplash message="Finding your practices…" />;
}
