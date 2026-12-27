'use client';

// Catches an error thrown while rendering any page that has no closer
// error.js. Shows the real message and the way back; never a blank page.
import ErrorScreen from '@/app/_lib/ErrorScreen';

export default function Error({ error, retry, unstable_retry, reset }) {
  return <ErrorScreen error={error} onRetry={retry || unstable_retry || reset} />;
}
