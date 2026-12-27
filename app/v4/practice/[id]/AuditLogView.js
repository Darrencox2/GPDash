'use client';

// AuditLogView — v4-native viewer for audit_events. Fetches recent events
// directly from supabase (RLS lets practice admins read their own events).
// Filter chips + simple list. The legacy components/AuditLog.js reads from
// the v3 in-memory blob and doesn't apply here.

import { useEffect, useId, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { Note, fmtAgo, fmtDateTime } from './parts';

const supabase = createClient();

// What kind of thing each event is about; shown as a chip on its row.
const TYPE_LABEL = {
  // Practice management
  practice_created: 'Practice',
  practice_updated: 'Practice',
  user_invited: 'Users',
  invite_accepted: 'Users',
  invite_revoked: 'Users',
  user_role_changed: 'Users',
  user_removed: 'Users',
  // Clinicians
  clinician_added: 'Clinician',
  clinician_updated: 'Clinician',
  clinician_status_changed: 'Clinician',
  clinician_deleted: 'Clinician',
  // Patterns / absences
  working_pattern_changed: 'Pattern',
  absence_added: 'Absence',
  absence_updated: 'Absence',
  absence_deleted: 'Absence',
  daily_override_set: 'Override',
  // CSV
  csv_uploaded: 'CSV',
  // Buddy / rota
  buddy_allocations_generated: 'Buddy',
  buddy_allocations_edited: 'Buddy',
  rota_note_added: 'Rota',
  rota_note_updated: 'Rota',
  rota_note_deleted: 'Rota',
  // Settings
  settings_changed: 'Settings',
  // Catch-all
  other: 'Other',
};

// The filters above the list
const FILTER_GROUPS = [
  { id: 'all', label: 'All', types: null },
  { id: 'users', label: 'Users', types: ['user_invited', 'invite_accepted', 'invite_revoked', 'user_role_changed', 'user_removed'] },
  { id: 'clinicians', label: 'Clinicians', types: ['clinician_added', 'clinician_updated', 'clinician_status_changed', 'clinician_deleted'] },
  { id: 'absences', label: 'Absences', types: ['working_pattern_changed', 'absence_added', 'absence_updated', 'absence_deleted', 'daily_override_set'] },
  { id: 'csv', label: 'CSV', types: ['csv_uploaded'] },
  { id: 'buddy', label: 'Buddy / rota', types: ['buddy_allocations_generated', 'buddy_allocations_edited', 'rota_note_added', 'rota_note_updated', 'rota_note_deleted'] },
  { id: 'settings', label: 'Settings', types: ['settings_changed', 'practice_updated'] },
];

const PAGE_SIZE = 50;

export default function AuditLogView({ practiceId }) {
  const [filter, setFilter] = useState('all');
  const [events, setEvents] = useState([]);
  const [users, setUsers] = useState({}); // user_id → email
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const group = FILTER_GROUPS.find(g => g.id === filter);
        let q = supabase
          .from('audit_events')
          .select('id, event_type, description, details, occurred_at, user_id')
          .eq('practice_id', practiceId)
          .order('occurred_at', { ascending: false })
          .limit(PAGE_SIZE + 1); // grab one extra to know if there's more
        if (group?.types) q = q.in('event_type', group.types);
        const { data, error: err } = await q;
        if (err) throw err;
        if (cancelled) return;
        const more = (data || []).length > PAGE_SIZE;
        const trimmed = more ? data.slice(0, PAGE_SIZE) : (data || []);
        setEvents(trimmed);
        setHasMore(more);

        // Enrich with user emails (one query for all distinct user_ids)
        const userIds = [...new Set(trimmed.map(e => e.user_id).filter(Boolean))];
        if (userIds.length > 0) {
          const { data: members } = await supabase
            .rpc('list_practice_members', { target_practice_id: practiceId });
          if (!cancelled && members) {
            const map = {};
            for (const m of members) {
              if (m.user_id) map[m.user_id] = m.email || m.name || m.user_id.slice(0, 8);
            }
            setUsers(map);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'No reason was given.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [practiceId, filter]);

  return (
    <div>
      <div role="group" aria-label="Show activity about" className="sl-seg" style={{ marginBottom: 12 }}>
        {FILTER_GROUPS.map((g) => (
          <button key={g.id} type="button" aria-pressed={filter === g.id} onClick={() => setFilter(g.id)}>{g.label}</button>
        ))}
      </div>

      {error && <Note tone="short">The activity could not be loaded. {error}</Note>}

      {loading && <p className="sl-d" role="status" style={{ margin: 0, minHeight: 60, display: 'flex', alignItems: 'center' }}>Loading…</p>}

      {!loading && events.length === 0 && !error && (
        <p className="sl-d" style={{ margin: 0, padding: '18px 0', lineHeight: 1.55 }}>
          {filter === 'all'
            ? 'Nothing has been recorded yet. Changes to the team, uploads and settings appear here as they are made.'
            : 'Nothing of this kind has been recorded. Choose All to see everything.'}
        </p>
      )}

      {!loading && events.length > 0 && (
        <div>
          {events.map((e) => <EventRow key={e.id} event={e} userLabel={users[e.user_id] || (e.user_id ? 'someone no longer in the practice' : 'GPDash')} />)}
        </div>
      )}

      {hasMore && !loading && (
        <p className="sl-d" style={{ margin: '12px 0 0', fontSize: 13 }}>
          Showing the latest {PAGE_SIZE}. Older activity is kept but not shown here; use a filter to reach further back.
        </p>
      )}
    </div>
  );
}

function EventRow({ event, userLabel }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const label = TYPE_LABEL[event.event_type] || TYPE_LABEL.other;
  const hasDetails = event.details && Object.keys(event.details).length > 0;
  const when = event.occurred_at;

  return (
    <div className="sl-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: '4px 12px' }}>
      <span className="sl-chip sl-chip-mute" style={{ flex: 'none', minWidth: 78, justifyContent: 'center' }}>{label}</span>
      <div style={{ flex: '1 1 240px', minWidth: 0, lineHeight: 1.45 }}>
        <div style={{ overflowWrap: 'anywhere' }}>{event.description || String(event.event_type || '').replace(/_/g, ' ')}</div>
        <div className="sl-d sl-r" style={{ fontSize: 13, flexWrap: 'wrap', gap: '0 10px' }}>
          <span>By {userLabel}{when ? <>, <span title={fmtDateTime(when)}>{fmtAgo(when)}</span></> : null}</span>
          {hasDetails && (
            <button type="button" className="sl-link" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)} style={{ minHeight: 24 }}>
              {open ? 'Hide details' : 'Show details'}
            </button>
          )}
        </div>
        {open && hasDetails && (
          <pre id={detailsId} className="sl-in sl-m" style={{ margin: '8px 0 0', padding: 10, fontSize: 12, color: 'var(--g-text-soft)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {JSON.stringify(event.details, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}
