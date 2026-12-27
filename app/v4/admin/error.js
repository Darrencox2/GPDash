'use client';

// Errors inside the platform admin pages: same screen, but the way back
// is the admin home rather than the site start page.
import ErrorScreen from '@/app/_lib/ErrorScreen';

export default function AdminError({ error, retry, unstable_retry, reset }) {
  return <ErrorScreen error={error} onRetry={retry || unstable_retry || reset} title="This admin page hit an error" homeHref="/v4/admin" homeLabel="Back to admin" />;
}
