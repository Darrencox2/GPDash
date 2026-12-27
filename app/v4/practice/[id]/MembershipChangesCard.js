'use client';

// MembershipChangesCard — surfaces the membership-related slice of
// audit_events for this practice. Calls list_practice_membership_changes
// on mount; renders a simple timeline grouped by date.
//
// Designed to answer questions like "did I change Sarah's role or did
// someone else?", "when was Tom invited?", "who removed Jane?" — without
// digging through the full log under Activity.

import { useEffect, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { Note, fmtAgo } from './parts';

// What each kind of change is called, and the tone of its chip.
const EVENT_DISPLAY = {
  user_invited:      { tone: 'over',  label: 'Invited' },
  invite_accepted:   { tone: 'ok',    label: 'Joined' },
  invite_revoked:    { tone: 'mute',  label: 'Invite revoked' },
  user_role_changed: { tone: 'tight', label: 'Role changed' },
  user_removed:      { tone: 'short', label: 'Removed' },
};

export default function MembershipChangesCard({ practiceId }) {
  const supabase = createClient();
  const [events, setEvents] = useState(null); // null = loading
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: err } = await supabase.rpc('list_practice_membership_changes', {
        target_practice_id: practiceId,
        limit_count: 50,
      });
      if (cancelled) return;
      if (err) { setError(err.message); setEvents([]); return; }
      setEvents(Array.isArray(data) ? data : []);
    })();
    return () => { cancelled = true; };
  }, [practiceId, supabase]);

  // The first 8 to start with; "Show all" brings the rest.
  const visible = events ? (expanded ? events : events.slice(0, 8)) : [];
  const hasMore = events ? events.length > visible.length : false;

  return (
    <section className="sl-panel">
      <div className="sl-head"><h3 className="sl-title">Membership changes</h3></div>
      <div style={{ padding: events && events.length > 0 && !error ? '2px 20px 6px' : '14px 20px 18px' }}>
        {events === null && <p className="sl-d" role="status" style={{ margin: 0 }}>Loading…</p>}
        {error && <Note tone="short">The membership changes could not be loaded. {error}</Note>}
        {events && !error && events.length === 0 && (
          <p className="sl-d" style={{ margin: 0, lineHeight: 1.55, maxWidth: '70ch' }}>
            Nothing yet. Invites, people joining, role changes and removals are listed here as they happen.
          </p>
        )}
        {!error && visible.map((ev) => <EventRow key={ev.id} ev={ev} />)}
        {hasMore && (
          <div style={{ padding: '10px 0 8px' }}>
            <button type="button" className="sl-btn" onClick={() => setExpanded(true)}>Show all {events.length}</button>
          </div>
        )}
      </div>
    </section>
  );
}

function EventRow({ ev }) {
  const display = EVENT_DISPLAY[ev.event_type] || { tone: 'mute', label: String(ev.event_type || 'Change').replace(/_/g, ' ') };
  // The description is the sentence written when the change was logged.
  const text = ev.description || display.label;
  return (
    <div className="sl-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: '4px 12px' }}>
      <span className={`sl-chip sl-chip-${display.tone}`} style={{ flex: 'none' }}>{display.label}</span>
      <div style={{ flex: '1 1 220px', minWidth: 0, lineHeight: 1.45 }}>
        <div style={{ overflowWrap: 'anywhere' }}>{text}</div>
        <div className="sl-d" style={{ fontSize: 13 }}>
          {[ev.actor_name, fmtAgo(ev.occurred_at)].filter(Boolean).join(', ')}
        </div>
      </div>
    </div>
  );
}
