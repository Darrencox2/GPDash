'use client';

// "Saved 09:12" in the page's top row: the time the last change made on
// this page was stored. Blank until something has been saved.
import { useSavedAt } from './settingsStore';

export default function SavedStamp() {
  const at = useSavedAt();
  if (!at) return null;
  return (
    <span className="sl-d" role="status" title="The last change made on this page was stored at this time" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
      Saved {at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
    </span>
  );
}
