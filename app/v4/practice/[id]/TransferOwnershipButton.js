'use client';

// TransferOwnershipButton — owner-only action. Opens a modal listing
// every other member of the practice; owner picks one, types confirm,
// and we call transfer_practice_ownership which atomically promotes
// the target to owner and demotes the caller to admin.
//
// This is the only safe self-service way for an owner to step down,
// and the prerequisite for an owner to use Leave Practice.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { markSaved } from './settingsStore';
import { DANGER_BTN, DANGER_QUIET, Dialog, FIELD, FIELD_MONO, Note } from './parts';
import { roleLabel } from './roles';

export default function TransferOwnershipButton({ practiceId, practiceName, members, myUserId }) {
  const router = useRouter();
  const supabase = createClient();
  const [showModal, setShowModal] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Eligible candidates = everyone in the practice except me
  const candidates = members.filter(m => m.user_id !== myUserId);
  const selected = candidates.find(c => c.user_id === selectedUserId);

  // Type "transfer" to confirm — adds friction proportional to how
  // irreversible this is from the perspective of the outgoing owner
  const confirmRequired = 'transfer';
  const canSubmit = !!selectedUserId && confirmText.trim().toLowerCase() === confirmRequired;

  const close = () => {
    setShowModal(false);
    setSelectedUserId('');
    setConfirmText('');
    setError('');
  };

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('transfer_practice_ownership', {
      target_practice_id: practiceId,
      new_owner_user_id: selectedUserId,
    });
    setBusy(false);
    if (err) { setError(`Ownership was not transferred. ${err.message}`); return; }
    markSaved();
    close();
    router.refresh();
  };

  const typed = confirmText.trim().toLowerCase();
  const typedWrong = typed !== '' && typed !== confirmRequired;

  return (
    <>
      <button type="button" className="sl-btn" style={DANGER_QUIET} onClick={() => setShowModal(true)}>Transfer ownership</button>

      {showModal && (
        <Dialog title={`Transfer ownership of ${practiceName}`} onClose={close} tone="short" busy={busy}
          footer={(
            <>
              <button type="button" className="sl-btn" onClick={close} disabled={busy}>Cancel</button>
              {candidates.length > 0 && (
                <button type="button" className="sl-btn" style={canSubmit ? DANGER_BTN : undefined} onClick={submit} disabled={!canSubmit || busy}>
                  {busy ? 'Transferring…' : 'Transfer ownership'}
                </button>
              )}
            </>
          )}>
          <p className="sl-d" style={{ margin: 0, lineHeight: 1.55 }}>
            The new owner gets full control of the practice and you become an admin in the same step. You keep most of your access,
            but you can no longer delete the practice, transfer ownership or remove the new owner.
            Only the new owner can give it back.
          </p>

          {candidates.length === 0 ? (
            <Note tone="tight" style={{ marginTop: 14 }}>
              There is nobody else in the practice to transfer it to. Invite someone first and come back once they have joined.
            </Note>
          ) : (
            <>
              <label htmlFor="transfer-to" style={{ display: 'block', fontWeight: 500, margin: '16px 0 6px' }}>New owner</label>
              <select id="transfer-to" data-autofocus value={selectedUserId} onChange={(e) => setSelectedUserId(e.target.value)} style={FIELD}>
                <option value="">Choose a member</option>
                {candidates.map((c) => (
                  <option key={c.user_id} value={c.user_id}>
                    {c.name || c.email}{c.role !== 'user' ? ` (${roleLabel(c.role).toLowerCase()})` : ''}
                  </option>
                ))}
              </select>

              {selected && (
                <Note tone="mute" style={{ marginTop: 10 }}>
                  <strong style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>{selected.name || selected.email}</strong> becomes the owner. You become an admin.
                </Note>
              )}

              <label htmlFor="transfer-confirm" style={{ display: 'block', fontWeight: 500, margin: '16px 0 6px' }}>
                Type <code className="sl-m" style={{ color: 'var(--sl-short-fg)' }}>transfer</code> to confirm
              </label>
              <input id="transfer-confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && canSubmit && !busy) submit(); }}
                autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={typedWrong}
                style={FIELD_MONO} />
              {!selectedUserId && typed === confirmRequired && (
                <div className="sl-d" role="status" style={{ fontSize: 13, marginTop: 6 }}>Choose the new owner above.</div>
              )}

              {error && <Note tone="short" style={{ marginTop: 12 }}>{error}</Note>}
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
