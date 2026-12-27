'use client';

// BulkInviteButton — modal flow for inviting many people at once.
//
// Two-stage:
//   1. Paste anything (Outlook contact list, comma-separated emails,
//      "Name <email>" pairs, line-separated, mixed). Click "Parse".
//      lib/parse-emails extracts emails and (where available) display
//      names.
//   2. Show extracted list, each with a role dropdown (default: User).
//      Admin can adjust per row, remove rows, see counts. Click "Send N
//      invites" → calls bulk_invite_users_to_practice RPC. Result panel
//      shows per-row outcome (created / already a member / already
//      invited / error).
//
// The invitation emails are sent by GPDash itself once the invites exist;
// nothing is emailed from this dialog.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { parseEmails } from '@/lib/parse-emails';
import { markSaved } from './settingsStore';
import { Dialog, FIELD, FIELD_MONO, Note } from './parts';
import { assignableRoles, roleLabel } from './roles';

export default function BulkInviteButton({ practiceId, canMakeOwner, canAssignLeadership }) {
  const router = useRouter();
  const supabase = createClient();
  const [showModal, setShowModal] = useState(false);
  const [stage, setStage] = useState('paste'); // 'paste' | 'review' | 'submitting' | 'done'
  const [rawInput, setRawInput] = useState('');
  const [rows, setRows] = useState([]); // [{ email, displayName?, role }]
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');

  const close = () => {
    setShowModal(false);
    setStage('paste');
    setRawInput('');
    setRows([]);
    setResults(null);
    setError('');
  };

  const parse = () => {
    const parsed = parseEmails(rawInput);
    if (parsed.length === 0) {
      setError('No email addresses were found in that. Check what was pasted and try again.');
      return;
    }
    setError('');
    // include defaults to true — admin ticks/unticks to choose what to send
    setRows(parsed.map(p => ({ ...p, role: 'user', include: true })));
    setStage('review');
  };

  const updateRole = (idx, role) => {
    setRows(rs => rs.map((r, i) => i === idx ? { ...r, role } : r));
  };
  const toggleInclude = (idx) => {
    setRows(rs => rs.map((r, i) => i === idx ? { ...r, include: !r.include } : r));
  };
  const setAllIncluded = (include) => {
    setRows(rs => rs.map(r => ({ ...r, include })));
  };
  const removeRow = (idx) => {
    setRows(rs => rs.filter((_, i) => i !== idx));
  };

  // The set actually sent: only rows the admin has ticked.
  const includedRows = rows.filter(r => r.include);

  const submit = async () => {
    if (includedRows.length === 0) return;
    setStage('submitting');
    setError('');
    const { data, error: err } = await supabase.rpc('bulk_invite_users_to_practice', {
      target_practice_id: practiceId,
      invitees: includedRows.map(r => ({ email: r.email, role: r.role })),
    });
    if (err) {
      setError(`No invites were sent. ${err.message}`);
      setStage('review');
      return;
    }
    setResults(data);
    setStage('done');
    markSaved();
    router.refresh();
  };

  const roles = assignableRoles({ canAssignLeadership, canMakeOwner });
  const n = includedRows.length;
  const others = results ? (results.results || []).filter((r) => r.status !== 'created') : [];

  const title = stage === 'paste' ? 'Invite several people'
    : stage === 'review' ? `Check ${rows.length} ${rows.length === 1 ? 'address' : 'addresses'}`
      : stage === 'submitting' ? 'Sending invites'
        : 'Invites sent';

  const footer = stage === 'paste' ? (
    <>
      <button type="button" className="sl-btn" onClick={close}>Cancel</button>
      <button type="button" className="sl-btn sl-btn-primary" onClick={parse} disabled={!rawInput.trim()}>Find the addresses</button>
    </>
  ) : stage === 'review' ? (
    <>
      <button type="button" className="sl-btn" onClick={() => { setStage('paste'); setError(''); }}>Back</button>
      <button type="button" className="sl-btn sl-btn-primary" onClick={submit} disabled={n === 0}>
        {n === 0 ? 'Nobody selected' : `Send ${n} ${n === 1 ? 'invite' : 'invites'}`}
      </button>
    </>
  ) : stage === 'done' ? (
    <button type="button" className="sl-btn sl-btn-primary" onClick={close}>Done</button>
  ) : null;

  return (
    <>
      <button type="button" className="sl-btn" onClick={() => setShowModal(true)}>Invite several</button>

      {showModal && (
        <Dialog title={title} onClose={close} footer={footer} width={600} busy={stage === 'submitting'}>
          {/* ─── Paste ─────────────────────────────────────────── */}
          {stage === 'paste' && (
            <>
              <label htmlFor="bulk-paste" className="sl-d" style={{ display: 'block', lineHeight: 1.55, marginBottom: 10 }}>
                Paste a list of email addresses in any form: one per line, separated by commas, as name and address pairs, or copied straight from Outlook.
                You choose each person&apos;s role in the next step.
              </label>
              <textarea
                id="bulk-paste"
                data-autofocus
                value={rawInput}
                onChange={(e) => { setRawInput(e.target.value); setError(''); }}
                placeholder={'sarah@example.com\nJohn Smith <john@example.com>\nrachel@example.com, mark@example.com'}
                rows={8}
                style={{ ...FIELD_MONO, minHeight: 160, padding: '10px 12px', fontSize: 13, lineHeight: 1.5, resize: 'vertical', display: 'block' }}
              />
              {error && <Note tone="short" style={{ marginTop: 10 }}>{error}</Note>}
            </>
          )}

          {/* ─── Review ────────────────────────────────────────── */}
          {stage === 'review' && (
            <>
              <p className="sl-d" style={{ margin: '0 0 10px', lineHeight: 1.55 }}>
                Untick anyone who should not be invited and set each role. Everyone ticked is emailed an invitation.
              </p>
              <div className="sl-r" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                <span className="sl-d" role="status" style={{ fontSize: 13, flex: 1, minWidth: 120 }}>{n} of {rows.length} selected</span>
                <button type="button" className="sl-link" style={{ minHeight: 32 }} onClick={() => setAllIncluded(true)}>Select all</button>
                <button type="button" className="sl-link" style={{ minHeight: 32 }} onClick={() => setAllIncluded(false)}>Select none</button>
              </div>
              <ul className="sl-in" style={{ listStyle: 'none', margin: 0, padding: '0 12px', maxHeight: 320, overflowY: 'auto' }}>
                {rows.map((r, idx) => (
                  <li key={r.email} className="sl-row" style={{ flexWrap: 'wrap', gap: '6px 10px', padding: '8px 0' }}>
                    <label className="sl-r" style={{ flex: '1 1 200px', minWidth: 0, minHeight: 44, cursor: 'pointer', opacity: r.include ? 1 : 0.6 }}>
                      <input type="checkbox" checked={r.include} onChange={() => toggleInclude(idx)}
                        style={{ flex: 'none', width: 18, height: 18, accentColor: 'var(--accent-2)' }} />
                      <span style={{ minWidth: 0, lineHeight: 1.35 }}>
                        <span style={{ display: 'block', color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{r.email}</span>
                        {r.displayName && <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{r.displayName}</span>}
                      </span>
                    </label>
                    <span className="sl-r" style={{ gap: 6, flex: 'none' }}>
                      <select value={r.role} onChange={(e) => updateRole(idx, e.target.value)} disabled={!r.include}
                        aria-label={`Role for ${r.email}`} style={{ ...FIELD, width: 170 }}>
                        {roles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                      </select>
                      <button type="button" className="sl-btn" onClick={() => removeRow(idx)} aria-label={`Take ${r.email} off the list`} title="Take off the list"
                        style={{ width: 44, padding: 0, border: 0, background: 'transparent' }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
                      </button>
                    </span>
                  </li>
                ))}
                {rows.length === 0 && <li className="sl-d" style={{ padding: '14px 0' }}>Nobody left on the list. Go back to paste again.</li>}
              </ul>
              {error && <Note tone="short" style={{ marginTop: 10 }}>{error}</Note>}
            </>
          )}

          {/* ─── Sending ───────────────────────────────────────── */}
          {stage === 'submitting' && (
            <p className="sl-d" role="status" style={{ margin: 0, padding: '28px 0', textAlign: 'center' }}>
              Sending {n} {n === 1 ? 'invite' : 'invites'}…
            </p>
          )}

          {/* ─── Done ──────────────────────────────────────────── */}
          {stage === 'done' && results && (
            <>
              <div className="sl-r" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                <span className="sl-chip sl-chip-ok">{results.created} invited</span>
                {results.skipped > 0 && <span className="sl-chip sl-chip-mute">{results.skipped} skipped</span>}
                {results.errored > 0 && <span className="sl-chip sl-chip-short">{results.errored} failed</span>}
              </div>
              {others.length > 0 && (
                <ul className="sl-in" style={{ listStyle: 'none', margin: '0 0 12px', padding: '0 12px', maxHeight: 240, overflowY: 'auto' }}>
                  {others.map((r) => (
                    <li key={r.email} className="sl-row" style={{ flexWrap: 'wrap', gap: '2px 10px', padding: '8px 0', fontSize: 13 }}>
                      <span style={{ color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{r.email}</span>
                      <span style={{ color: r.status === 'error' ? 'var(--sl-short-fg)' : 'var(--g-text-mid)' }}>{r.message || r.status}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="sl-d" style={{ margin: 0, lineHeight: 1.55 }}>
                {results.created > 0
                  ? 'The invitation emails are going out now. Each invite is listed under Pending invites, which shows whether its email was delivered and lets you copy its link.'
                  : 'No new invites were needed: everyone on the list is already a member or already has an invite waiting.'}
              </p>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
