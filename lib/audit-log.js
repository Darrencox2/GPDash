// lib/audit-log.js
//
// The dashboard's audit log, kept in the audit_events table.
//
// Pages call logEvent() (lib/data.js), which appends an entry to
// data.auditLog in memory. Until v4.185 nothing stored those entries, so
// they vanished on reload. Now:
//   - saving sends each new entry through the log_audit_event() database
//     function, the one sanctioned way to write to audit_events (it stamps
//     the signed-in user itself, so the actor cannot be forged);
//   - loading reads the practice's most recent events back.
// The table is append-only by design: there is no clearing it from the app.
//
// Pure functions except the two that take a Supabase client.

export const AUDIT_KEEP = 500;

// logEvent kind -> audit_event_type. The kind itself rides in details.kind
// so it reads back exactly; the enum value is the closest standing type.
const KIND_TO_EVENT = {
  csv: 'csv_uploaded',
  allocation: 'buddy_allocations_edited',
  settings: 'settings_changed',
  staff: 'clinician_updated',
};

// audit_event_type -> the kind the log viewer filters by, for rows written
// by the server (membership changes, TeamNet sync) which carry no kind.
export function kindForEventType(t) {
  const s = String(t || '');
  if (s === 'csv_uploaded') return 'csv';
  if (s.startsWith('buddy_') || s.startsWith('rota_note')) return 'allocation';
  if (s === 'settings_changed' || s.startsWith('practice_')) return 'settings';
  if (s.startsWith('clinician_') || s.startsWith('working_pattern') || s.startsWith('absence_') || s === 'daily_override_set') return 'staff';
  if (s.startsWith('user_') || s.startsWith('invite_') || s.startsWith('member')) return 'auth';
  return 'system';
}

// One audit_events row -> the entry shape the pages use.
export function entryFromRow(row) {
  const d = row?.details && typeof row.details === 'object' ? row.details : {};
  return {
    id: row.id,
    type: d.kind || kindForEventType(row.event_type),
    description: row.description || String(row.event_type || '').replace(/_/g, ' '),
    timestamp: row.occurred_at,
    ...(d.by ? { by: d.by } : {}),
    ...(d.details != null ? { details: d.details } : {}),
    stored: true,
  };
}

// Entries a page has added since the last save: those not yet marked stored.
// Returns { fresh, log } where log is the same list with every entry marked,
// so the same entry is never sent twice.
export function takeFreshEntries(auditLog) {
  if (!Array.isArray(auditLog)) return { fresh: [], log: auditLog };
  const fresh = auditLog.filter((e) => e && !e.stored);
  if (!fresh.length) return { fresh, log: auditLog };
  return { fresh, log: auditLog.map((e) => (e && !e.stored ? { ...e, stored: true } : e)) };
}

// The arguments for one log_audit_event() call.
export function rpcArgsFor(entry, practiceId, by) {
  return {
    target_practice_id: practiceId,
    event_type: KIND_TO_EVENT[entry.type] || 'other',
    description: String(entry.description || '').slice(0, 2000),
    details: {
      kind: entry.type || 'system',
      ...(by ? { by } : {}),
      ...(entry.details != null ? { details: entry.details } : {}),
      at: entry.timestamp || null,
    },
  };
}

// Store new entries, oldest first so they read back in order. Returns the
// first error message, or null. Never throws: the audit trail must not be
// able to block the save it describes.
export async function storeAuditEntries(supabase, practiceId, entries, by) {
  if (!supabase || !practiceId || !entries?.length) return null;
  let firstError = null;
  for (const e of [...entries].reverse()) {
    try {
      const { error } = await supabase.rpc('log_audit_event', rpcArgsFor(e, practiceId, by));
      if (error && !firstError) firstError = error.message || String(error);
    } catch (err) {
      if (!firstError) firstError = err?.message || String(err);
    }
  }
  return firstError;
}

// The practice's most recent events, newest first, in the page shape.
export async function loadAuditLog(supabase, practiceId, limit = AUDIT_KEEP) {
  if (!supabase || !practiceId) return { log: [], error: null };
  try {
    const { data, error } = await supabase.from('audit_events')
      .select('id, event_type, description, details, occurred_at')
      .eq('practice_id', practiceId)
      .order('occurred_at', { ascending: false })
      .limit(limit);
    if (error) return { log: [], error: error.message || String(error) };
    return { log: (data || []).map(entryFromRow), error: null };
  } catch (err) {
    return { log: [], error: err?.message || String(err) };
  }
}
