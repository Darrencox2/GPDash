'use client';

// UserActivityTimeline — recent activity for one user across all their
// practices. Pulls from both audit_events (practice-level actions like
// CSV uploads, settings changes) and auth_events (sign-ins, password
// resets, etc.) via admin_get_user_activity.
//
// Renders a simple chronological list: what happened (as a chip, in
// words), the detail, where (which practice if applicable), and when.
//
// Designed for support workflows: "what has this person been doing
// lately?" Currently you'd open each practice's audit log separately —
// this is the cross-practice view.

import { useEffect, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { Notice, fmtDateTime } from '@/app/_lib/public-ui';

// What each event type is called, and the tone of its chip. Anything
// unknown is shown by its own name, so nothing is hidden.
const EVENTS = {
  // Auth events
  signup:                  { tone: 'over',  label: 'Signed up' },
  login:                   { tone: 'ok',    label: 'Signed in' },
  logout:                  { tone: 'mute',  label: 'Signed out' },
  password_reset_requested:{ tone: 'tight', label: 'Password reset requested' },
  password_changed:        { tone: 'ok',    label: 'Password changed' },
  failed_login:            { tone: 'short', label: 'Failed sign-in' },
  account_locked:          { tone: 'short', label: 'Account locked' },
  mfa_enrolled:            { tone: 'ok',    label: 'Two-step sign-in set up' },
  mfa_challenged:          { tone: 'mute',  label: 'Two-step code entered' },
  mfa_failed:              { tone: 'short', label: 'Two-step code failed' },

  // Audit events (practice-level)
  csv_uploaded:            { tone: 'over',  label: 'Report uploaded' },
  settings_changed:        { tone: 'mute',  label: 'Settings changed' },
  member_added:            { tone: 'ok',    label: 'Added a member' },
  member_removed:          { tone: 'tight', label: 'Removed a member' },
  member_role_changed:     { tone: 'mute',  label: 'Changed a member role' },
  invite_created:          { tone: 'over',  label: 'Sent an invite' },
  invite_accepted:         { tone: 'ok',    label: 'Accepted an invite' },
  invite_revoked:          { tone: 'mute',  label: 'Withdrew an invite' },
  practice_created:        { tone: 'over',  label: 'Created a practice' },
  practice_updated:        { tone: 'mute',  label: 'Updated a practice' },
  other:                   { tone: 'mute',  label: 'Activity' },
};

function styleFor(eventType) {
  return EVENTS[eventType] || { tone: 'mute', label: String(eventType || 'Activity').replace(/_/g, ' ') };
}

function formatTime(iso) {
  const d = new Date(iso);
  const ageMs = Date.now() - d.getTime();
  const dayMs = 86400000;
  if (ageMs < 60000) return 'Just now';
  if (ageMs < 3600000) return `${Math.floor(ageMs / 60000)} min ago`;
  if (ageMs < dayMs) return `${Math.floor(ageMs / 3600000)} hr ago`;
  return fmtDateTime(iso);
}

export default function UserActivityTimeline({ userId }) {
  const supabase = createClient();
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: err } = await supabase.rpc('admin_get_user_activity', {
        target_user_id: userId,
        limit_count: 100,
      });
      if (cancelled) return;
      if (err) { setError(err.message); return; }
      setEvents(Array.isArray(data) ? data : []);
    })();
    return () => { cancelled = true; };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) {
    return <Notice tone="short" title="The activity could not be loaded" style={{ margin: '12px 0' }}>{error}</Notice>;
  }
  if (events === null) {
    return <p className="sl-d" role="status" style={{ fontSize: 14, margin: '12px 0' }}>Loading activity…</p>;
  }
  if (events.length === 0) {
    return <p className="sl-d" style={{ fontSize: 14, margin: '12px 0' }}>Nothing has been recorded for this user yet.</p>;
  }

  return (
    <>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 420, overflowY: 'auto' }} tabIndex={0} aria-label="Recent activity">
        {events.map(ev => {
          const s = styleFor(ev.event_type);
          return (
            <li key={ev.id} className="sl-row" style={{ alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 12px' }}>
              <span className={`sl-chip sl-chip-${s.tone}`} style={{ flex: 'none' }}>{s.label}</span>
              <span style={{ flex: '1 1 220px', minWidth: 0, color: 'var(--g-text-hi)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                {ev.description && ev.description !== s.label ? ev.description : null}
                {ev.practice_name && <span className="sl-d">{ev.description && ev.description !== s.label ? ', ' : ''}{ev.practice_name}</span>}
              </span>
              <time dateTime={ev.occurred_at} title={fmtDateTime(ev.occurred_at)} className="sl-d" style={{ fontSize: 13, flex: 'none', whiteSpace: 'nowrap' }}>{formatTime(ev.occurred_at)}</time>
            </li>
          );
        })}
      </ul>
      {events.length === 100 && (
        <p className="sl-d" style={{ fontSize: 13, textAlign: 'center', margin: '10px 0 4px' }}>
          Showing the 100 most recent events. Older ones are still in the audit log.
        </p>
      )}
    </>
  );
}
