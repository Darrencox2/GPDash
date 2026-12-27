'use client';

// JoinRequestsCard — people asking to join this practice.
//
// The counterpart to the "Ask to join" button on the create-practice
// screen. Before this existed, someone whose practice was already on
// GPDash was told to go and find the owner themselves, and the owner had
// no idea anybody was waiting.
//
// Approving always lands the person on the lowest role. Saying "yes, this
// person works here" is a different decision from "this person runs the
// place", and the Users list above is where a role gets raised
// deliberately.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { confirmDialog } from '@/components/ui';
import { markSaved } from './settingsStore';
import { DANGER_QUIET, FieldError, fmtDate } from './parts';

export default function JoinRequestsCard({ requests, canManage }) {
  if (!requests || requests.length === 0) return null;
  return (
    <section className="sl-panel" style={{ borderColor: 'var(--sl-tight)' }}>
      <div className="sl-head">
        <span style={{ lineHeight: 1.3 }}>
          <h3 className="sl-title">Requests to join</h3>
          <span className="sl-d" style={{ fontSize: 13, display: 'block', maxWidth: '70ch' }}>
            People who found this practice when signing up and asked to be let in. Approving adds them as a user; raise their role in Members afterwards if needed.
          </span>
        </span>
        <span className="sl-chip sl-chip-tight">{requests.length} waiting</span>
      </div>
      <div style={{ padding: '2px 20px 6px' }}>
        {requests.map((r) => <RequestRow key={r.id} request={r} canManage={canManage} />)}
      </div>
    </section>
  );
}

function RequestRow({ request: r, canManage }) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(null); // 'approve' | 'decline' | null
  const [error, setError] = useState('');
  const who = r.name || r.email;

  const decide = async (approve) => {
    if (!approve) {
      const ok = await confirmDialog({
        title: `Decline ${who}?`,
        message: 'They are not added to the practice. They can ask again.',
        confirmLabel: 'Decline',
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(approve ? 'approve' : 'decline'); setError('');
    const { error: err } = await supabase.rpc('decide_join_request', {
      p_request_id: r.id,
      p_approve: approve,
    });
    setBusy(null);
    if (err) { setError(`The request was not ${approve ? 'approved' : 'declined'}. ${err.message || 'Try again in a moment.'}`); return; }
    markSaved();
    router.refresh();
  };

  return (
    <div className="sl-row" style={{ flexWrap: 'wrap', gap: '8px 16px' }}>
      <div style={{ minWidth: 0, flex: '1 1 240px', lineHeight: 1.4 }}>
        <div style={{ fontWeight: 500, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{who}</div>
        <div className="sl-d" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>
          {r.name ? `${r.email}, asked ` : 'Asked '}{fmtDate(r.requested_at)}
        </div>
        {r.message && (
          <div style={{ fontSize: 13, marginTop: 2, color: 'var(--g-text-soft)', overflowWrap: 'anywhere' }}>&ldquo;{r.message}&rdquo;</div>
        )}
        {error && <FieldError>{error}</FieldError>}
      </div>
      {canManage && (
        <div className="sl-r" style={{ gap: 8, flex: 'none' }}>
          <button type="button" className="sl-btn" style={DANGER_QUIET} onClick={() => decide(false)} disabled={!!busy} aria-label={`Decline ${who}`}>
            {busy === 'decline' ? 'Declining…' : 'Decline'}
          </button>
          <button type="button" className="sl-btn" style={{ fontWeight: 600 }} onClick={() => decide(true)} disabled={!!busy} aria-label={`Approve ${who}`}>
            {busy === 'approve' ? 'Approving…' : 'Approve'}
          </button>
        </div>
      )}
    </div>
  );
}
