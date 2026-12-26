// The clinician row as the editable team table wants it. The table posts
// straight back to /api/v4/data, so what is read here is the shape that is
// written there. Shared by the server (Practice page) and the browser
// (Team, People) so the two cannot drift.
export const CLINICIAN_COLUMNS = 'id, name, title, initials, role, group_id, status, sessions, buddy_cover, can_provide_cover, show_whos_in, aliases, linked_user_id, metadata, created_at';

export function adaptClinicianRow(c) {
  const meta = c.metadata || {};
  return {
    id: c.id,
    name: c.name,
    title: c.title,
    initials: c.initials,
    role: c.role,
    group: c.group_id,
    status: c.status,
    sessions: c.sessions || 0,
    buddyCover: !!c.buddy_cover,
    canProvideCover: c.can_provide_cover !== false,
    showWhosIn: c.show_whos_in !== false,
    aliases: c.aliases || [],
    linkedUserId: c.linked_user_id,
    // v3-style extras unwrapped from metadata jsonb (see migration 033)
    primaryBuddy: meta.primaryBuddy || null,
    secondaryBuddy: meta.secondaryBuddy || null,
    roomPreferences: meta.roomPreferences || {},
    notes: meta.notes || '',
  };
}

// Current working patterns keyed by clinician, the shape the grid expects.
export function patternsByClinician(patterns) {
  const out = {};
  for (const wp of patterns || []) out[wp.clinician_id] = { id: wp.id, pattern: wp.pattern || {} };
  return out;
}
