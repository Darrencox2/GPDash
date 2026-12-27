'use client';

// DeletePracticeButton — opens a dialog in which the practice's name must
// be typed exactly before the delete can be asked for.
// Platform admin only — page that uses this component must already gate
// rendering on isPlatformAdmin server-side. Any further check here is
// defence in depth.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { DANGER_BTN, Dialog, FIELD, Note } from './parts';

export default function DeletePracticeButton({ practiceId, practiceName }) {
  const router = useRouter();
  const supabase = createClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const matches = typed.trim() === practiceName.trim();

  async function deleteIt() {
    if (!matches) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.rpc('admin_delete_practice', {
      target_practice_id: practiceId,
    });
    setBusy(false);
    if (err) {
      setError(`The practice was not deleted. ${err.message || ''}`.trim());
      return;
    }
    // Success — bounce to admin practices list
    router.push('/v4/admin');
  }

  const close = () => { if (busy) return; setOpen(false); setTyped(''); setError(''); };
  const typedWrong = typed.trim() !== '' && !matches;

  return (
    <>
      <button type="button" className="sl-btn" style={DANGER_BTN} onClick={() => setOpen(true)}>Delete this practice</button>

      {open && (
        <Dialog title={`Delete ${practiceName}?`} onClose={close} tone="short" busy={busy}
          footer={(
            <>
              <button type="button" className="sl-btn" onClick={close} disabled={busy}>Cancel</button>
              <button type="button" className="sl-btn" style={matches ? DANGER_BTN : undefined} onClick={deleteIt} disabled={!matches || busy}>
                {busy ? 'Deleting…' : 'Delete permanently'}
              </button>
            </>
          )}>
          <p style={{ margin: 0, lineHeight: 1.55 }}>
            This is permanent. It removes every clinician record, working pattern, absence, rota note, room allocation and day of demand history,
            and every member&apos;s access to the practice. Nothing can be brought back.
          </p>
          <label htmlFor="delete-confirm" style={{ display: 'block', fontWeight: 500, margin: '16px 0 6px' }}>
            Type the practice name to confirm
          </label>
          <input id="delete-confirm" data-autofocus type="text" value={typed} onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && matches && !busy) deleteIt(); }}
            autoComplete="off" spellCheck={false} aria-invalid={typedWrong} aria-describedby="delete-confirm-help"
            style={FIELD} />
          <div id="delete-confirm-help" className="sl-d" style={{ fontSize: 13, marginTop: 6, overflowWrap: 'anywhere' }}>
            Exactly as written: <span style={{ color: 'var(--g-text-hi)' }}>{practiceName}</span>
          </div>
          {error && <Note tone="short" style={{ marginTop: 12 }}>{error}</Note>}
        </Dialog>
      )}
    </>
  );
}
