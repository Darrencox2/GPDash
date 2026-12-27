'use client';

// PracticeMembers — client-side member management for the platform admin's
// practice detail page. Mirror of UserActions but viewed from the practice
// side: list members, change roles inline, remove, and add an existing
// user from a search dropdown.
//
// All operations route through the same admin_set_user_membership /
// admin_remove_user_membership RPCs as the user-side flow — the
// operations are symmetric, only the entry point differs.

import { useEffect, useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import { dangerQuiet, selectStyle } from '../../_ui';
import { Card, Notice, TextField, fmtDate, labelStyle, roleName } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';

// The roles this page can give. A member who holds another role (set
// from the practice's own Users page) is shown with that role, so the
// list never claims they are something they are not.
const ROLES = ['owner', 'admin', 'user'];

export default function PracticeMembers({ practice }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const showOk = (msg) => { setSuccess(msg); setError(''); setTimeout(() => setSuccess(''), 4000); };
  const showErr = (msg) => { setError(msg); setSuccess(''); };
  const errorRef = useErrorFocus(error);
  const refreshPage = () => router.refresh();

  // ─── Per-member: change role + remove ──────────────────────────────
  const changeRole = async (userId, newRole) => {
    setBusy(`role-${userId}`);
    const { error: err } = await supabase.rpc('admin_set_user_membership', {
      target_user_id: userId,
      target_practice_id: practice.id,
      new_role: newRole,
    });
    setBusy(null);
    if (err) { showErr(`The role could not be changed: ${err.message}`); return; }
    showOk('Role changed.');
    refreshPage();
  };

  const removeMember = async (userId, email) => {
    if (!(await confirmDialog({ title: `Remove from ${practice.name}?`, message: `${email} will lose access to ${practice.name} straight away. Their account is not affected, and they can be added back later.`, confirmLabel: 'Remove', danger: true }))) return;
    setBusy(`remove-${userId}`);
    const { error: err } = await supabase.rpc('admin_remove_user_membership', {
      target_user_id: userId,
      target_practice_id: practice.id,
    });
    setBusy(null);
    if (err) { showErr(`They could not be removed: ${err.message}`); return; }
    showOk('Member removed.');
    refreshPage();
  };

  // ─── Add existing user ─────────────────────────────────────────────
  // Uses admin_list_users with a search query so we don't load the entire
  // user table into the dropdown. Debounced to avoid hammering the RPC
  // on every keystroke.
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [pickedUser, setPickedUser] = useState(null); // { id, email, name } | null
  const [pickRole, setPickRole] = useState('user');

  useEffect(() => {
    if (!searchQuery || searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      const { data, error: err } = await supabase.rpc('admin_list_users', { search_query: searchQuery.trim() });
      setSearching(false);
      // A failed search used to look the same as "no one matches".
      if (err) { setSearchResults([]); setSearchError(err.message); return; }
      setSearchError('');
      // Hide users who are already in this practice — adding them via this
      // form would just be a role change, which is better done inline above.
      const existingIds = new Set((practice.members || []).map(m => m.user_id));
      setSearchResults((data || []).filter(u => !existingIds.has(u.id)).slice(0, 8));
    }, 200);
    return () => clearTimeout(t);
  }, [searchQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  const addMember = async () => {
    if (!pickedUser) { showErr('Choose a user first.'); return; }
    setBusy('add');
    const { error: err } = await supabase.rpc('admin_set_user_membership', {
      target_user_id: pickedUser.id,
      target_practice_id: practice.id,
      new_role: pickRole,
    });
    setBusy(null);
    if (err) { showErr(`They could not be added: ${err.message}`); return; }
    showOk(`Added ${pickedUser.email}.`);
    setPickedUser(null);
    setSearchQuery('');
    setSearchResults([]);
    refreshPage();
  };

  return (
    <>
      {error && <Notice tone="short" ref={errorRef}>{error}</Notice>}
      {success && <Notice tone="ok">{success}</Notice>}

      <Card title="Members" sub={practice.members.length === 0 ? 'None' : String(practice.members.length)} pad="4px 20px 16px">
        {practice.members.length === 0 ? (
          <p className="sl-d" style={{ fontSize: 14, margin: '12px 0' }}>This practice has no members. Add one below.</p>
        ) : (
          practice.members.map(m => (
            <div key={m.user_id} className="sl-row" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                <div className="sl-r" style={{ flexWrap: 'wrap', gap: '4px 8px' }}>
                  <span style={{ color: 'var(--g-text-max)', fontWeight: 500, overflowWrap: 'anywhere' }}>{m.email}</span>
                  {m.is_platform_admin && <span className="sl-chip sl-chip-over">Platform admin</span>}
                </div>
                <div className="sl-d" style={{ fontSize: 13, marginTop: 2, lineHeight: 1.45 }}>
                  {[m.name, `Joined ${fmtDate(m.joined_at)}`, m.last_sign_in_at ? `last signed in ${fmtDate(m.last_sign_in_at)}` : 'never signed in'].filter(Boolean).join(', ')}
                </div>
              </div>
              <div className="sl-r" style={{ flexWrap: 'wrap' }}>
                <select
                  aria-label={`Role of ${m.email}`}
                  value={m.role}
                  onChange={(e) => changeRole(m.user_id, e.target.value)}
                  disabled={busy === `role-${m.user_id}`}
                  style={selectStyle}
                >
                  {!ROLES.includes(m.role) && <option value={m.role}>{roleName(m.role)}</option>}
                  {ROLES.map(r => <option key={r} value={r}>{roleName(r)}</option>)}
                </select>
                <Link href={`/v4/admin/users/${m.user_id}`} className="sl-btn" aria-label={`Open ${m.email}`}>Open</Link>
                <button
                  type="button"
                  onClick={() => removeMember(m.user_id, m.email)}
                  disabled={busy === `remove-${m.user_id}`}
                  className="sl-btn" style={dangerQuiet}
                  aria-label={`Remove ${m.email}`}
                >
                  {busy === `remove-${m.user_id}` ? 'Removing…' : 'Remove'}
                </button>
              </div>
            </div>
          ))
        )}

        {/* Add an existing user */}
        <div style={{ borderTop: '1px solid var(--sl-line)', paddingTop: 14 }}>
          {pickedUser ? (
            // User has been picked: show a confirm row with role + add button
            <form onSubmit={(e) => { e.preventDefault(); addMember(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                <div style={labelStyle}>Add to this practice</div>
                <div className="sl-in" style={{ padding: '8px 12px', minHeight: 44, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                  <div style={{ color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{pickedUser.email}</div>
                  {pickedUser.name && <div className="sl-d" style={{ fontSize: 13 }}>{pickedUser.name}</div>}
                </div>
              </div>
              <div>
                <label htmlFor="member-add-role" style={labelStyle}>Role</label>
                <select id="member-add-role" value={pickRole} onChange={(e) => setPickRole(e.target.value)} style={selectStyle}>
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <button type="submit" disabled={busy === 'add'} className="sl-btn sl-btn-primary">
                {busy === 'add' ? 'Adding…' : 'Add to practice'}
              </button>
              <button type="button" className="sl-btn" onClick={() => { setPickedUser(null); setSearchQuery(''); setSearchResults([]); }}>
                Cancel
              </button>
            </form>
          ) : (
            // Search-as-you-type
            <div>
              <TextField
                id="member-search" label="Add someone who already has an account" type="search" autoComplete="off"
                value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Email or name" style={{ marginBottom: 0 }} describedBy="member-search-status"
                hint="To invite someone who has not signed up yet, send an invite from the practice's own Users page."
              />
              <div id="member-search-status" role="status" className="sl-d" style={{ fontSize: 13, marginTop: 6, minHeight: 20 }}>
                {searching && 'Searching…'}
                {!searching && searchError && <span style={{ color: 'var(--sl-short-fg)' }}>The search failed: {searchError}</span>}
                {!searching && !searchError && searchQuery.trim().length >= 2 && searchResults.length === 0 && 'No one else matches. They may already be a member, or have not signed up yet.'}
              </div>
              {searchResults.length > 0 && (
                <ul style={{ listStyle: 'none', margin: '4px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {searchResults.map(u => (
                    <li key={u.id}>
                      <button
                        type="button"
                        onClick={() => { setPickedUser(u); setSearchResults([]); }}
                        className="sl-in hover:brightness-110"
                        style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', minHeight: 44, color: 'var(--g-text-hi)', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}
                      >
                        <span style={{ display: 'block', color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{u.email}</span>
                        {u.name && <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{u.name}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Card>
    </>
  );
}
