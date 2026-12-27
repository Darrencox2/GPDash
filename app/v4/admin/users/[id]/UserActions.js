'use client';

// UserActions — client-side controls used on /v4/admin/users/[id].
//
// One file because the actions are tightly related and share state (e.g.
// editing the user's profile and managing their memberships both refresh
// the page on success). Splitting would mean prop-drilling the same
// "did anything change?" callback four times.
//
// All operations route through admin_* RPCs which are platform-admin
// only at the DB level — the UI guard is a usability nicety, not the
// security boundary.

import { useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { dangerButton, dangerQuiet, selectStyle } from '../../_ui';
import { Card, Notice, NotSet, Row, TextField, labelStyle, roleName } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';

// The roles this page can give. A member who holds another role (set
// from the practice's own Users page) is shown with that role, so the
// list never claims they are something they are not.
const ROLES = ['owner', 'admin', 'user'];

export default function UserActions({ user, allPractices }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(null); // which action is running, for spinners
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const showOk = (msg) => { setSuccess(msg); setError(''); setTimeout(() => setSuccess(''), 4000); };
  const showErr = (msg) => { setError(msg); setSuccess(''); };
  const errorRef = useErrorFocus(error);

  // Refresh server data after a mutation by re-running the page's server
  // component. Keeps the UI honest without forcing a full reload.
  const refreshPage = () => router.refresh();

  // ─── Profile editing ───────────────────────────────────────────────
  const [editingProfile, setEditingProfile] = useState(false);
  const [draftFirstName, setDraftFirstName] = useState(user.first_name || '');
  const [draftLastName, setDraftLastName] = useState(user.last_name || '');
  const [draftPlatformAdmin, setDraftPlatformAdmin] = useState(!!user.is_platform_admin);
  // admin_notes — internal-only field, only visible to platform admins.
  // Use it to capture context that would otherwise live in your head:
  // "called about ODS code", "wants free trial extension", etc.
  const [draftAdminNotes, setDraftAdminNotes] = useState(user.admin_notes || '');

  const saveProfile = async () => {
    setBusy('profile');
    const { error: err } = await supabase.rpc('admin_update_user_profile', {
      target_user_id: user.id,
      new_first_name: draftFirstName.trim() || null,
      new_last_name: draftLastName.trim() || null,
      new_is_platform_admin: draftPlatformAdmin,
      new_admin_notes: draftAdminNotes,
    });
    setBusy(null);
    if (err) { showErr(`The profile could not be saved: ${err.message}`); return; }
    showOk('Profile saved.');
    setEditingProfile(false);
    refreshPage();
  };

  // ─── Membership add ────────────────────────────────────────────────
  const [pickPracticeId, setPickPracticeId] = useState('');
  const [pickRole, setPickRole] = useState('user');

  // Practices the user isn't already in — anything else would just be a
  // role change, handled below.
  const currentPracticeIds = new Set((user.memberships || []).map(m => m.practice_id));
  const addablePractices = allPractices.filter(p => !currentPracticeIds.has(p.id));

  const addMembership = async () => {
    if (!pickPracticeId) { showErr('Choose a practice first.'); return; }
    setBusy('add-membership');
    const { error: err } = await supabase.rpc('admin_set_user_membership', {
      target_user_id: user.id,
      target_practice_id: pickPracticeId,
      new_role: pickRole,
    });
    setBusy(null);
    if (err) { showErr(`They could not be added to the practice: ${err.message}`); return; }
    showOk('Added to the practice.');
    setPickPracticeId('');
    refreshPage();
  };

  // ─── Per-membership actions: change role + remove ──────────────────
  const changeRole = async (practiceId, newRole) => {
    setBusy(`role-${practiceId}`);
    const { error: err } = await supabase.rpc('admin_set_user_membership', {
      target_user_id: user.id,
      target_practice_id: practiceId,
      new_role: newRole,
    });
    setBusy(null);
    if (err) { showErr(`The role could not be changed: ${err.message}`); return; }
    showOk('Role changed.');
    refreshPage();
  };

  const removeMembership = async (practiceId, practiceName) => {
    if (!(await confirmDialog({ title: `Remove from ${practiceName}?`, message: `${user.email} will lose access to ${practiceName} straight away. The practice's data is not affected, and they can be added back later.`, confirmLabel: 'Remove', danger: true }))) return;
    setBusy(`remove-${practiceId}`);
    const { error: err } = await supabase.rpc('admin_remove_user_membership', {
      target_user_id: user.id,
      target_practice_id: practiceId,
    });
    setBusy(null);
    if (err) { showErr(`They could not be removed: ${err.message}`); return; }
    showOk('Removed from the practice.');
    refreshPage();
  };

  return (
    <>
      {error && <Notice tone="short" ref={errorRef}>{error}</Notice>}
      {success && <Notice tone="ok">{success}</Notice>}

      {/* Profile editing */}
      <Card
        title="Profile"
        right={!editingProfile ? <button type="button" onClick={() => setEditingProfile(true)} className="sl-btn sl-btn-sm">Edit</button> : null}
        pad={editingProfile ? '16px 20px 20px' : '4px 20px'}
      >
        {editingProfile ? (
          <form onSubmit={(e) => { e.preventDefault(); saveProfile(); }}>
            <div style={{ display: 'flex', gap: '0 12px', flexWrap: 'wrap' }}>
              <TextField id="profile-first" label="First name" type="text" value={draftFirstName} onChange={(e) => setDraftFirstName(e.target.value)} style={{ flex: '1 1 200px' }} />
              <TextField id="profile-last" label="Surname" type="text" value={draftLastName} onChange={(e) => setDraftLastName(e.target.value)} style={{ flex: '1 1 200px' }} />
            </div>
            <div style={{ marginBottom: 16 }}>
              <label className="sl-r" style={{ minHeight: 44, cursor: 'pointer', fontSize: 14, color: 'var(--g-text-hi)' }}>
                <input
                  type="checkbox"
                  checked={draftPlatformAdmin}
                  onChange={(e) => setDraftPlatformAdmin(e.target.checked)}
                  aria-describedby={draftPlatformAdmin && !user.is_platform_admin ? 'profile-admin-warning' : undefined}
                  style={{ width: 18, height: 18, accentColor: '#6366f1' }}
                />
                Platform admin
              </label>
              {draftPlatformAdmin && !user.is_platform_admin && (
                <Notice tone="tight" id="profile-admin-warning" title="This gives full access">
                  A platform admin can open every practice and manage every user. Only save this if you trust this person with all of it.
                </Notice>
              )}
            </div>
            <TextField
              id="profile-notes" label="Admin notes" textarea rows={3}
              value={draftAdminNotes} onChange={(e) => setDraftAdminNotes(e.target.value)}
              hint="Only platform admins can see these."
              placeholder="For example: called about their ODS code and helped them find it."
            />
            <div className="sl-r" style={{ flexWrap: 'wrap' }}>
              <button type="submit" disabled={busy === 'profile'} aria-busy={busy === 'profile' || undefined} className="sl-btn sl-btn-primary">
                {busy === 'profile' ? 'Saving…' : 'Save profile'}
              </button>
              <button
                type="button"
                className="sl-btn"
                onClick={() => {
                  setEditingProfile(false);
                  setDraftFirstName(user.first_name || '');
                  setDraftLastName(user.last_name || '');
                  setDraftPlatformAdmin(!!user.is_platform_admin);
                  setDraftAdminNotes(user.admin_notes || '');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <Row label="First name">{user.first_name || <NotSet />}</Row>
            <Row label="Surname">{user.last_name || <NotSet />}</Row>
            <Row label="Display name">{user.name || <NotSet />}</Row>
            <Row label="Platform admin">{user.is_platform_admin ? 'Yes' : 'No'}</Row>
            {/* Admin notes shown read-only here too: quick to scan without
                pressing Edit. Empty notes hidden so the row isn't noise. */}
            {user.admin_notes && (
              <Row label="Admin notes"><span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{user.admin_notes}</span></Row>
            )}
          </>
        )}
      </Card>

      {/* Memberships management */}
      <Card title="Practice memberships" sub={user.memberships.length === 0 ? 'None' : String(user.memberships.length)} pad="4px 20px 16px">
        {user.memberships.length === 0 ? (
          <p className="sl-d" style={{ fontSize: 14, margin: '12px 0' }}>Not a member of any practice.</p>
        ) : (
          user.memberships.map(m => (
            <div key={m.practice_id} className="sl-row" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <div style={{ color: 'var(--g-text-max)', fontWeight: 500, overflowWrap: 'anywhere' }}>{m.practice_name}</div>
                <div className="sl-d sl-m" style={{ fontSize: 12, marginTop: 2 }}>{m.practice_slug}</div>
              </div>
              <div className="sl-r" style={{ flexWrap: 'wrap' }}>
                <select
                  aria-label={`Role at ${m.practice_name}`}
                  value={m.role}
                  onChange={(e) => changeRole(m.practice_id, e.target.value)}
                  disabled={busy === `role-${m.practice_id}`}
                  style={selectStyle}
                >
                  {!ROLES.includes(m.role) && <option value={m.role}>{roleName(m.role)}</option>}
                  {ROLES.map(r => <option key={r} value={r}>{roleName(r)}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => removeMembership(m.practice_id, m.practice_name)}
                  disabled={busy === `remove-${m.practice_id}`}
                  className="sl-btn" style={dangerQuiet}
                  aria-label={`Remove from ${m.practice_name}`}
                >
                  {busy === `remove-${m.practice_id}` ? 'Removing…' : 'Remove'}
                </button>
              </div>
            </div>
          ))
        )}

        {/* Add to a new practice */}
        <div style={{ borderTop: '1px solid var(--sl-line)', paddingTop: 14 }}>
          {addablePractices.length > 0 ? (
            <form onSubmit={(e) => { e.preventDefault(); addMembership(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                <label htmlFor="add-practice" style={labelStyle}>Add to a practice</label>
                <select id="add-practice" value={pickPracticeId} onChange={(e) => setPickPracticeId(e.target.value)} style={{ ...selectStyle, width: '100%' }}>
                  <option value="">Choose a practice</option>
                  {addablePractices.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="add-role" style={labelStyle}>Role</label>
                <select id="add-role" value={pickRole} onChange={(e) => setPickRole(e.target.value)} style={selectStyle}>
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <button type="submit" disabled={!pickPracticeId || busy === 'add-membership'} className="sl-btn">
                {busy === 'add-membership' ? 'Adding…' : 'Add'}
              </button>
            </form>
          ) : (
            <p className="sl-d" style={{ fontSize: 13, margin: 0 }}>Already a member of every practice on GPDash.</p>
          )}
        </div>
      </Card>
    </>
  );
}

// ─── Delete user ─────────────────────────────────────────────────────
// Its own card so the page can put it last, after everything reversible.
export function DeleteUserCard({ user }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const showErr = (msg) => setError(msg);
  const errorRef = useErrorFocus(error);

  // ─── Delete user ───────────────────────────────────────────────────
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const deleteWord = (user.email || '').split('@')[0]; // local-part — easy to type but not "yes"

  const deleteUser = async () => {
    if (deleteConfirm !== deleteWord) {
      showErr(`Type ${deleteWord} in the box to confirm.`);
      return;
    }
    setBusy('delete');
    const { error: err } = await supabase.rpc('admin_delete_user', {
      target_user_id: user.id,
    });
    setBusy(null);
    if (err) { showErr(`The user could not be deleted: ${err.message}`); return; }
    // Send the admin back to the user list
    router.push('/v4/admin/users');
  };

  return (
    <Card title="Delete this user" tone="short">
      <p style={{ fontSize: 14, color: 'var(--g-text-soft)', lineHeight: 1.55, margin: '0 0 14px', maxWidth: '70ch' }}>
        Deleting signs them out, removes them from every practice and unlinks them from any
        clinician record. Practice data is not affected. This cannot be undone. To block sign-in
        without deleting anything, suspend them instead.
      </p>
      {error && <Notice tone="short" ref={errorRef} style={{ marginBottom: 14 }}>{error}</Notice>}
      <form onSubmit={(e) => { e.preventDefault(); deleteUser(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <TextField
          id="delete-user-confirm" type="text" autoComplete="off" spellCheck={false} autoCapitalize="none"
          label={<>Type <strong className="sl-m" style={{ color: 'var(--g-text-max)' }}>{deleteWord}</strong> to confirm</>}
          value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)}
          style={{ flex: '1 1 220px', marginBottom: 0 }}
        />
        <button type="submit" disabled={deleteConfirm !== deleteWord || busy === 'delete'} className="sl-btn" style={dangerButton}>
          {busy === 'delete' ? 'Deleting…' : 'Delete user'}
        </button>
      </form>
    </Card>
  );
}
