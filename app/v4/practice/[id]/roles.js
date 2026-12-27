// The roles a member of a practice can hold, named the same way everywhere
// in Practice settings. `clinician` and `receptionist` are older roles that
// still exist on some rows and invites; they behave as User.

export const ROLE_LABELS = {
  owner: 'Owner',
  partner: 'Partner',
  practice_manager: 'Practice manager',
  admin: 'Admin',
  user: 'User',
  clinician: 'Clinician',
  receptionist: 'Receptionist',
};

export const ROLE_HELP = {
  user: 'Sees the dashboard and edits their own rota notes.',
  admin: 'Runs the practice day to day: the team, working patterns, settings and invites. No access to confidential leadership areas.',
  practice_manager: 'Leadership: everything an admin can do, plus confidential areas such as Meetings.',
  partner: 'Leadership: everything an admin can do, plus confidential areas such as Meetings.',
  owner: 'Full control, including renaming the practice and transferring ownership.',
};

export const roleLabel = (role) => ROLE_LABELS[role] || String(role || 'User').replace(/_/g, ' ');

// The roles someone may hand out, lowest first.
export function assignableRoles({ canAssignLeadership, canMakeOwner }) {
  return [
    'user',
    'admin',
    ...(canAssignLeadership ? ['practice_manager', 'partner'] : []),
    ...(canMakeOwner ? ['owner'] : []),
  ];
}
