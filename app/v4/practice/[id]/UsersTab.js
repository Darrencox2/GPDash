'use client';

// UsersTab — who is in the practice and what each person may do.
//
//   - A one-line count by role, with the people still to link to a
//     clinician record called out
//   - One row per member: name, email, whether they are linked to a
//     clinician record, their role (a select when you may change it) and
//     Remove; your own row carries Leave instead
//   - Requests to join and pending invites, the invite form, transfer of
//     ownership and the membership history, passed in by SettingsBody
//
// Who may act on whom (the database functions enforce the same):
//   Owner, partner, practice manager: anyone but themselves
//   Admin: anyone but the leadership roles and themselves
//   User: nobody

import { useMemo, useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import LeavePracticeButton from './LeavePracticeButton';
import { markSaved } from './settingsStore';
import { DANGER_QUIET, FIELD, FieldError, PAD, PROSE } from './parts';
import { ROLE_HELP, assignableRoles, roleLabel } from './roles';

const LEADERSHIP = ['owner', 'partner', 'practice_manager'];
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function UsersTab({
  members,
  invites,
  practiceId,
  practiceName,         // for confirm dialogs (Leave / Transfer)
  canManage,            // owner OR admin (true means show invite form)
  myMembership,         // {role} for the signed-in user, or null
  myUserId,             // for the "you" highlight
  isPlatformAdmin,
  InviteForm,           // injected so we don't duplicate the form
  bulkInviteButton,     // injected: <BulkInviteButton />
  pendingInviteList,    // injected: <JoinRequestsCard /> + <PendingInvitesCard />
  transferOwnershipButton, // injected: <TransferOwnershipButton /> (owner only)
  membershipChangesCard,   // injected: <MembershipChangesCard />
  helpfulFooter,        // injected: where to link your own account
}) {
  const myRole = myMembership?.role || (isPlatformAdmin ? 'owner' : null);

  // ─── Counts ─────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const byRole = {};
    let unlinked = 0, nonClinical = 0;
    for (const m of members) {
      byRole[m.role] = (byRole[m.role] || 0) + 1;
      if (m.marked_non_clinical) nonClinical++;
      // "Not linked" counts only people who are neither linked nor marked
      // as non-clinical. Non-clinical staff are not a problem to surface.
      else if (!m.linked_clinician_id) unlinked++;
    }
    return { total: members.length, byRole, owners: byRole.owner || 0, unlinked, nonClinical, invites: invites.length };
  }, [members, invites]);
  const roleOrder = ['owner', 'partner', 'practice_manager', 'admin', 'user', 'clinician', 'receptionist'];

  return (
    <>
      <section className="sl-panel">
        <div className="sl-head">
          <span style={{ lineHeight: 1.3 }}>
            <h3 className="sl-title">Members</h3>
            <span className="sl-d" style={{ fontSize: 13 }}>
              {plural(stats.total, 'member')}
              {stats.total > 0 && ': '}
              {roleOrder.filter((r) => stats.byRole[r]).map((r) => plural(stats.byRole[r], roleLabel(r).toLowerCase())).join(', ')}
            </span>
          </span>
          <span className="sl-r" style={{ flexWrap: 'wrap', gap: 6 }}>
            {stats.unlinked > 0 && (
              <span className="sl-chip sl-chip-tight" title="Members whose account is not linked to a clinician record and who have not been marked as non-clinical. A clinician's own rota is empty until they link it.">
                {stats.unlinked} not linked
              </span>
            )}
            {stats.nonClinical > 0 && (
              <span className="sl-chip sl-chip-mute" title="Members who are not clinicians here: practice managers, reception, IT, finance and so on.">
                {stats.nonClinical} non-clinical
              </span>
            )}
            {stats.invites > 0 && <span className="sl-chip sl-chip-over">{plural(stats.invites, 'invite')} pending</span>}
          </span>
        </div>
        <div style={{ padding: '2px 20px 6px' }}>
          {members.length === 0 ? (
            <p className="sl-d" style={{ margin: 0, padding: '14px 0' }}>No members yet. Invite someone below.</p>
          ) : (
            members.map((m) => (
              <MemberRow
                key={m.user_id}
                member={m}
                practiceId={practiceId}
                practiceName={practiceName}
                myRole={myRole}
                myUserId={myUserId}
                isPlatformAdmin={isPlatformAdmin}
                totalOwners={stats.owners}
              />
            ))
          )}
        </div>
      </section>

      {/* Requests to join and pending invites */}
      {pendingInviteList}

      {canManage && (
        <section className="sl-panel">
          <div className="sl-head">
            <h3 className="sl-title">Invite someone</h3>
            {/* Many at once: the paste-a-list dialog */}
            {bulkInviteButton}
          </div>
          <div style={{ ...PAD, paddingTop: 2 }}>{InviteForm}</div>
        </section>
      )}

      {/* Membership history: answers "did I do that or did someone else?" */}
      {membershipChangesCard}

      {/* Owner only, and apart from the rest because it gives control away */}
      {transferOwnershipButton && (
        <section className="sl-panel" style={{ borderColor: 'var(--sl-short)' }}>
          <div className="sl-head" style={{ borderBottom: 0 }}>
            <span style={{ lineHeight: 1.4, flex: '1 1 300px', minWidth: 0 }}>
              <h3 className="sl-title">Transfer ownership</h3>
              <span className="sl-d" style={{ fontSize: 13, display: 'block', maxWidth: '70ch' }}>
                Make another member the owner and step down to admin in one go. For when the practice changes hands, and the only way for a sole owner to leave.
              </span>
            </span>
            {transferOwnershipButton}
          </div>
        </section>
      )}

      {helpfulFooter}
    </>
  );
}

// ─── Row ─────────────────────────────────────────────────────────────
function MemberRow({ member: m, practiceId, practiceName, myRole, myUserId, isPlatformAdmin, totalOwners }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(null); // 'role' | 'remove' | null
  const [error, setError] = useState('');
  const [pendingRole, setPendingRole] = useState(m.role);

  const isMe = m.user_id === myUserId;
  const who = m.name || m.email || 'this member';
  // Permission to act on THIS row
  const canActOnTarget = useMemo(() => {
    if (isMe) return false; // your own row has Leave instead
    if (isPlatformAdmin) return true;
    // Leadership can act on anyone but themselves.
    if (LEADERSHIP.includes(myRole)) return true;
    // An admin cannot touch the leadership roles.
    if (myRole === 'admin') return !LEADERSHIP.includes(m.role);
    return false;
  }, [isMe, isPlatformAdmin, myRole, m.role]);

  // Only an owner (or platform admin) can make someone an owner; only
  // leadership can hand out the leadership roles.
  const canMakeOwner = isPlatformAdmin || myRole === 'owner';
  const canAssignLeadership = isPlatformAdmin || LEADERSHIP.includes(myRole);
  const options = assignableRoles({ canAssignLeadership, canMakeOwner });
  // An older role still on the row stays choosable so the select shows it.
  if (!options.includes(m.role)) options.unshift(m.role);

  // Demoting the last owner is refused by the database too.
  const wouldBeLastOwner = m.role === 'owner' && totalOwners === 1;

  const submitRoleChange = async (newRole) => {
    if (newRole === m.role) return;
    const ok = await confirmDialog({
      title: `Make ${who} ${/^[aeiou]/i.test(roleLabel(newRole)) ? 'an' : 'a'} ${roleLabel(newRole).toLowerCase()}?`,
      message: `${who} is ${/^[aeiou]/i.test(roleLabel(m.role)) ? 'an' : 'a'} ${roleLabel(m.role).toLowerCase()} now.\n\n${roleLabel(newRole)}: ${ROLE_HELP[newRole] || ''}\n\nIt takes effect straight away.`,
      confirmLabel: 'Change role',
      danger: newRole === 'owner',
    });
    if (!ok) { setPendingRole(m.role); return; }
    setBusy('role');
    setError('');
    const { error: err } = await supabase.rpc('set_practice_member_role', {
      target_practice_id: practiceId,
      target_user_id: m.user_id,
      new_role: newRole,
    });
    setBusy(null);
    if (err) {
      setError(`The role was not changed. ${err.message}`);
      setPendingRole(m.role); // back to what is stored
      return;
    }
    markSaved();
    router.refresh();
  };

  const remove = async () => {
    if (!(await confirmDialog({
      title: `Remove ${who} from the practice?`,
      message: 'They lose access to this practice straight away. Their own account and notes are kept, and they can be invited back later.',
      confirmLabel: 'Remove',
      danger: true,
    }))) return;
    setBusy('remove');
    setError('');
    const { error: err } = await supabase.rpc('remove_practice_member', {
      target_practice_id: practiceId,
      target_user_id: m.user_id,
    });
    setBusy(null);
    if (err) { setError(`${who} was not removed. ${err.message}`); return; }
    markSaved();
    router.refresh();
  };

  return (
    <div className="sl-row" style={{ flexWrap: 'wrap', gap: '8px 16px', alignItems: 'center' }}>
      <div style={{ minWidth: 0, flex: '1 1 240px', lineHeight: 1.4 }}>
        <div className="sl-r" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontWeight: 500, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{m.name || m.email || 'No name or email'}</span>
          {isMe && <span className="sl-chip sl-chip-over">You</span>}
        </div>
        {m.name && m.email && <div className="sl-d" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{m.email}</div>}
        <ClinicianLinkStatus member={m} practiceId={practiceId} isMe={isMe} canActOnTarget={canActOnTarget} />
      </div>

      <div className="sl-r" style={{ flexWrap: 'wrap', gap: 8, flex: 'none', maxWidth: '100%' }}>
        {/* Role: a select if you may change it, a chip otherwise */}
        {canActOnTarget && !wouldBeLastOwner ? (
          <select
            value={pendingRole}
            disabled={busy === 'role'}
            aria-label={`Role of ${who}`}
            onChange={(e) => { setPendingRole(e.target.value); submitRoleChange(e.target.value); }}
            style={{ ...FIELD, width: 190, cursor: busy === 'role' ? 'wait' : 'pointer' }}
          >
            {options.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </select>
        ) : (
          <span className={`sl-chip ${m.role === 'owner' ? 'sl-chip-over' : 'sl-chip-mute'}`}
            title={wouldBeLastOwner && canActOnTarget ? 'The only owner. Transfer ownership before changing this role.' : ROLE_HELP[m.role]}>
            {roleLabel(m.role)}
          </span>
        )}

        {canActOnTarget && (
          <button type="button" className="sl-btn" style={DANGER_QUIET} onClick={remove} disabled={busy === 'remove'} aria-label={`Remove ${who}`}>
            {busy === 'remove' ? 'Removing…' : 'Remove'}
          </button>
        )}

        {/* Your own row: Leave. An only owner cannot (the button says why). */}
        {isMe && (
          <LeavePracticeButton
            practiceId={practiceId}
            practiceName={practiceName}
            myRole={m.role}
            totalOwners={totalOwners}
          />
        )}
      </div>

      {error && <div style={{ flex: '1 1 100%' }}><FieldError>{error}</FieldError></div>}
    </div>
  );
}

// Whether the member's account is linked to a clinician record. Three
// states: linked; marked as non-clinical (no warning, can be undone by
// them or by someone who may act on them); neither (a warning, with a
// way to mark them non-clinical).
function ClinicianLinkStatus({ member: m, practiceId, isMe, canActOnTarget }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const who = m.name || m.email;

  const setNonClinical = async (marked) => {
    const ask = marked
      ? (isMe
        ? { title: 'Mark yourself as non-clinical here?', message: 'The "not linked to a clinician" warning goes away. You can change it back from My account.' }
        : { title: `Mark ${who} as non-clinical?`, message: 'The "not linked" warning on their row goes away. They can change it themselves from My account.' })
      : (isMe
        ? { title: 'Remove your non-clinical mark?', message: 'The "not linked" warning comes back until you link a clinician record.' }
        : { title: `Remove the non-clinical mark from ${who}?`, message: 'The "not linked" warning comes back until they link a clinician record.' });
    if (!(await confirmDialog({ ...ask, confirmLabel: marked ? 'Mark non-clinical' : 'Remove mark', danger: false }))) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('set_member_non_clinical_flag', {
      target_practice_id: practiceId,
      target_user_id: m.user_id,
      marked,
    });
    setBusy(false);
    if (err) { setError(`That was not saved. ${err.message}`); return; }
    markSaved();
    router.refresh();
  };

  const line = { fontSize: 13, marginTop: 2, flexWrap: 'wrap', gap: '2px 10px', minHeight: 24 };

  if (m.linked_clinician_id) {
    return <div className="sl-d" style={{ fontSize: 13, marginTop: 2 }}>Linked to {m.linked_clinician_name}</div>;
  }

  if (m.marked_non_clinical) {
    return (
      <div className="sl-d sl-r" style={line}>
        <span>Non-clinical</span>
        {(isMe || canActOnTarget) && (
          <button type="button" className="sl-link" onClick={() => setNonClinical(false)} disabled={busy}
            title="They are a clinician after all: remove the non-clinical mark" style={{ minHeight: 24 }}>
            {busy ? 'Saving…' : 'Undo'}
          </button>
        )}
        {error && <span role="alert" style={{ color: 'var(--sl-short-fg)' }}>{error}</span>}
      </div>
    );
  }

  return (
    <div className="sl-r" style={line}>
      <span style={{ color: 'var(--sl-tight-fg)' }}
        title="This account is not linked to a clinician record. A clinician's own rota is empty until they link it from My account. Someone who is not a clinician can be marked as non-clinical to clear this.">
        Not linked to a clinician
      </span>
      {(isMe || canActOnTarget) && (
        <button type="button" className="sl-link" onClick={() => setNonClinical(true)} disabled={busy} style={{ minHeight: 24 }}
          title={isMe ? 'You are here as a practice manager, reception, IT or similar' : 'For a practice manager, reception, IT or similar: clears this warning'}>
          {busy ? 'Saving…' : isMe ? 'I am not a clinician' : 'Mark non-clinical'}
        </button>
      )}
      {error && <span role="alert" style={{ color: 'var(--sl-short-fg)' }}>{error}</span>}
    </div>
  );
}
