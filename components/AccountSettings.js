'use client';

// Account: the signed-in person's own settings (as opposed to the
// practice's). Reads data._v4, which the dashboard fills with the user's
// id, email, role and linked clinician.

import { useEffect, useRef, useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { PageTop, Panel, Chip, useShell } from '@/components/ui/slate';
import { createClient } from '@/utils/supabase/client';
import { useRouter } from 'next/navigation';
import { roleLabel, isPlatformAdmin, isOwner, isAdmin, canEditPracticeData } from '@/lib/permissions';

const sameEmail = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
const FIELD = { minHeight: 44, padding: '0 12px', borderRadius: 10, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)', width: '100%', boxSizing: 'border-box' };
const PROSE = { margin: 0, fontSize: 14, lineHeight: 1.55, color: 'var(--g-text-soft)', maxWidth: '70ch' };

// A labelled fact: the label on the left, the value on the right.
function Row({ label, children }) {
  return (
    <div className="sl-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px 16px', minHeight: 44, padding: '8px 0' }}>
      <span className="sl-d" style={{ fontSize: 14 }}>{label}</span>
      <span style={{ fontSize: 14, color: 'var(--g-text-max)', minWidth: 0, overflowWrap: 'anywhere', textAlign: 'right' }}>{children}</span>
    </div>
  );
}

// An error that says what failed, in the place it failed.
function ErrorNote({ children }) {
  if (!children) return null;
  return <div role="alert" style={{ padding: '10px 12px', borderRadius: 10, fontSize: 14, lineHeight: 1.5, background: 'var(--sl-short-soft)', color: 'var(--sl-short-fg)', overflowWrap: 'anywhere' }}>{children}</div>;
}

export default function AccountSettings({ data }) {
  const supabase = createClient();
  const router = useRouter();
  const { navigate } = useShell();
  const v4 = data?._v4 || {};
  const linkedName = v4.linkedClinicianName;
  const linkedId = v4.linkedClinicianId;
  const practiceId = v4.practiceId;
  const userId = v4.userId;
  const markedNonClinical = !!v4.markedNonClinical;

  const [signOutBusy, setSignOutBusy] = useState(false);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [nonClinicalBusy, setNonClinicalBusy] = useState(false);
  const [error, setError] = useState('');

  // Someone not yet linked can pick themselves from the active clinicians
  // nobody else has claimed.
  const activeUnlinkedClinicians = (data?.clinicians || []).filter(
    c => c.status === 'active' && !c.linkedUserId
  );

  const [pickClinician, setPickClinician] = useState('');

  const linkSelf = async () => {
    if (!pickClinician) return;
    setError(''); setLinkBusy(true);
    const { error: rpcErr } = await supabase.rpc('claim_clinician_as_self', {
      target_clinician_id: pickClinician,
    });
    if (rpcErr) { setLinkBusy(false); setError(`Could not link the record: ${rpcErr.message}`); return; }
    window.location.reload();
  };

  const setNonClinical = async (marked) => {
    if (marked && !(await confirmDialog({ title: 'Mark yourself as not a clinician here?', message: 'This hides the "Is this you?" suggestion on the dashboard and the "Not linked" warning in Practice settings, Users. You can switch back here at any time.', confirmLabel: 'I am not a clinician here', danger: false }))) return;
    if (!marked && !(await confirmDialog({ title: 'Clear the non-clinical mark?', message: 'The prompts to link a clinician record will come back until you pick one.', confirmLabel: 'Clear the mark', danger: false }))) return;
    setNonClinicalBusy(true); setError('');
    const { error: rpcErr } = await supabase.rpc('set_member_non_clinical_flag', {
      target_practice_id: practiceId,
      target_user_id: userId,
      marked,
    });
    setNonClinicalBusy(false);
    if (rpcErr) { setError(`Could not change the non-clinical mark: ${rpcErr.message}`); return; }
    window.location.reload();
  };

  const unlinkSelf = async () => {
    if (!(await confirmDialog({ title: 'Unlink your clinician record?', message: `Your account will no longer be tied to ${linkedName || 'this clinician'}. My rota will stop opening on your own rota and you will not be able to edit your rota notes until you link again.`, confirmLabel: 'Unlink', danger: false }))) return;
    setUnlinkBusy(true); setError('');
    try {
      const { error: updErr } = await supabase
        .from('clinicians')
        .update({ linked_user_id: null })
        .eq('id', linkedId);
      if (updErr) throw updErr;
      window.location.reload();
    } catch (err) {
      setError(`Could not unlink the record: ${err.message || 'the request failed'}`);
    } finally {
      setUnlinkBusy(false);
    }
  };

  const signOut = async () => {
    setSignOutBusy(true);
    // Record the logout BEFORE signing out: afterwards auth.uid() is null
    // and the function rejects the call.
    await supabase.rpc('log_auth_event', {
      event_type: 'logout',
      details: null,
    }).then(null, () => {});
    await supabase.auth.signOut();
    router.push('/v4/login');
  };

  // Outside the signed-in v4 app there is no account to show.
  if (!v4.userId) {
    return (
      <div>
        <PageTop headline="Account." sub="Not signed in" />
        <Panel pad><p style={PROSE}>Account settings are not available here because nobody is signed in. Sign in to GPDash to see them.</p></Panel>
      </div>
    );
  }

  const role = roleLabel(data);
  const roleTone = isPlatformAdmin(data) ? 'over' : isOwner(data) ? 'ok' : isAdmin(data) ? 'tight' : 'mute';
  const who = v4.userName || v4.userEmail;

  return (
    <div>
      <PageTop
        headline={`Account. Signed in as ${who}, ${role.toLowerCase()}.`}
        sub={[v4.practiceName, v4.userName ? v4.userEmail : null].filter(Boolean).join(' · ')}
        actions={<button type="button" className="sl-btn" onClick={signOut} disabled={signOutBusy}>{signOutBusy ? 'Signing out' : 'Sign out'}</button>}
      />

      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', alignItems: 'start', maxWidth: 1240 }}>
        <div className="sl-grid" style={{ minWidth: 0 }}>
          {/* ─── Sign-in ─── */}
          <Panel title="Sign-in">
            <div style={{ padding: '6px 20px 16px' }}>
              <Row label="Email">{v4.userEmail}</Row>
              <Row label="Role"><Chip tone={roleTone}>{role}</Chip></Row>
              <Row label="User ID"><span className="sl-m" style={{ fontSize: 12, color: 'var(--g-text-soft)', userSelect: 'all' }}>{v4.userId}</span></Row>
              <div className="flex flex-wrap" style={{ gap: 8, marginTop: 14 }}>
                <a href="/v4/reset-password" className="sl-btn">Change password</a>
                <a href="/v4/security" className="sl-btn">Two-step sign-in</a>
              </div>
            </div>
          </Panel>

          {/* ─── Linked clinician ─── */}
          <Panel title="Your clinician record" right={linkedId ? <Chip tone="ok">Linked</Chip> : markedNonClinical ? <Chip tone="mute">Not a clinician</Chip> : <Chip tone="tight">Not linked</Chip>}>
            <div style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={PROSE}>
                Linking your account to your clinician record tells My rota and rota notes which person you are.
                If you do not see patients at this practice (practice manager, reception, IT), say so instead.
              </p>
              <ErrorNote>{error}</ErrorNote>
              {linkedId ? (
                <div className="sl-in sl-sb" style={{ padding: '10px 12px 10px 14px', flexWrap: 'wrap' }}>
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>Linked to <b style={{ color: 'var(--g-text-max)' }}>{linkedName}</b></span>
                  <button type="button" className="sl-btn" onClick={unlinkSelf} disabled={unlinkBusy}>{unlinkBusy ? 'Unlinking' : 'Unlink'}</button>
                </div>
              ) : markedNonClinical ? (
                <div className="sl-in sl-sb" style={{ padding: '10px 12px 10px 14px', flexWrap: 'wrap' }}>
                  <span style={{ flex: '1 1 220px', minWidth: 0, lineHeight: 1.5 }}>
                    You are marked as <b style={{ color: 'var(--g-text-max)' }}>not a clinician</b> at this practice.
                    <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>No clinician record is linked and the prompts to link one are hidden.</span>
                  </span>
                  <button type="button" className="sl-btn" onClick={() => setNonClinical(false)} disabled={nonClinicalBusy}>{nonClinicalBusy ? 'Saving' : 'I am a clinician here'}</button>
                </div>
              ) : (
                <>
                  <label style={{ display: 'block' }}>
                    <span className="sl-k" style={{ display: 'block', marginBottom: 6 }}>Which one is you?</span>
                    <select value={pickClinician} onChange={e => setPickClinician(e.target.value)} style={FIELD} disabled={activeUnlinkedClinicians.length === 0}>
                      <option value="">{activeUnlinkedClinicians.length === 0 ? 'No unlinked clinicians to choose from' : 'Choose yourself from the list'}</option>
                      {activeUnlinkedClinicians.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name}{c.initials ? ` (${c.initials})` : ''}{c.role ? `, ${c.role}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                    <button type="button" className="sl-btn sl-btn-primary" onClick={linkSelf} disabled={!pickClinician || linkBusy}>{linkBusy ? 'Linking' : 'Link this record to me'}</button>
                    <button type="button" className="sl-btn" onClick={() => setNonClinical(true)} disabled={nonClinicalBusy}>{nonClinicalBusy ? 'Saving' : 'I am not a clinician here'}</button>
                  </div>
                </>
              )}
            </div>
          </Panel>
        </div>

        <div className="sl-grid" style={{ minWidth: 0 }}>
          {/* ─── Practice ─── */}
          <Panel title="Practice">
            <div style={{ padding: '6px 20px 16px' }}>
              <Row label="Current practice">{v4.practiceName}</Row>
              <div className="flex flex-wrap" style={{ gap: 8, marginTop: 14 }}>
                {canEditPracticeData(data) && (
                  <a href={`/v4/practice/${v4.practiceSlug || practiceId}`} className="sl-btn">Practice settings</a>
                )}
                <a href="/v4/dashboard" className="sl-btn">Switch practice</a>
              </div>
            </div>
          </Panel>

          {/* ─── Calendar ─── */}
          <Panel title="Calendar feed">
            <div style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={PROSE}>
                Your sessions, with site and times, can appear in Apple Calendar, Google Calendar or Outlook.
                {linkedId ? ' The private link is on My rota, under Calendar feed.' : ' Link your clinician record first, then get the private link on My rota, under Calendar feed.'}
              </p>
              {navigate && <span><button type="button" className="sl-btn" onClick={() => navigate('huddle-rota')}>Open My rota</button></span>}
            </div>
          </Panel>

          {/* ─── Data and privacy ─── */}
          <DataAndPrivacy userEmail={v4.userEmail} />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Data and privacy: UK GDPR Article 15 (a copy of your data) and Article 17
// (erasure). The export endpoint streams a JSON archive. Deleting walks a
// dialog: a pre-flight check (/api/v4/account/delete-check) that surfaces
// blockers such as being the only owner, then the account email typed in
// full before the button comes alive.
// ─────────────────────────────────────────────────────────────────────────
function DataAndPrivacy({ userEmail }) {
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [checkLoading, setCheckLoading] = useState(false);
  const [checkResult, setCheckResult] = useState(null);
  const [confirmText, setConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const dialogRef = useRef(null);
  const openerRef = useRef(null);

  const exportData = async () => {
    setExportBusy(true); setExportError('');
    try {
      const res = await fetch('/api/v4/account/export');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setExportError(err.error || `the server answered ${res.status}`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      // Use the filename the server suggests, with a sensible default.
      const dispo = res.headers.get('content-disposition') || '';
      const m = /filename="([^"]+)"/.exec(dispo);
      a.download = m ? m[1] : `gpdash-account-${new Date().toISOString().slice(0,10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(e?.message || 'the request failed');
    } finally {
      setExportBusy(false);
    }
  };

  const openDeleteModal = async () => {
    openerRef.current = document.activeElement;
    setShowDeleteModal(true);
    setCheckLoading(true);
    setCheckResult(null);
    setDeleteError('');
    setConfirmText('');
    try {
      const res = await fetch('/api/v4/account/delete-check');
      const json = await res.json();
      setCheckResult(json);
    } catch {
      setCheckResult({ can_delete: false, blockers: [{ type: 'network', message: 'Could not run the check that has to pass before deleting. Close this and try again.' }] });
    } finally {
      setCheckLoading(false);
    }
  };
  const closeDeleteModal = () => {
    if (deleteBusy) return;
    setShowDeleteModal(false);
    const el = openerRef.current; openerRef.current = null;
    if (el && typeof el.focus === 'function') setTimeout(() => el.focus(), 0);
  };

  const doDelete = async () => {
    if (!checkResult?.can_delete) return;
    if (!sameEmail(confirmText, userEmail)) {
      setDeleteError('Type your account email exactly to confirm.');
      return;
    }
    setDeleteBusy(true); setDeleteError('');
    try {
      const res = await fetch('/api/v4/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm_email: confirmText.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setDeleteError(`Could not delete the account: ${json.error || `the server answered ${res.status}`}`);
        setDeleteBusy(false);
        return;
      }
      // Done: go to /v4/goodbye with a full reload, so all client state is
      // dropped and the now-invalid session is forgotten.
      window.location.href = json.redirect || '/v4/goodbye';
    } catch (e) {
      setDeleteError(`Could not delete the account: ${e?.message || 'the request failed'}`);
      setDeleteBusy(false);
    }
  };

  // The dialog takes focus when it opens and keeps Tab inside it.
  useEffect(() => {
    if (showDeleteModal) dialogRef.current?.focus();
  }, [showDeleteModal]);
  const onDialogKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeDeleteModal(); return; }
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const items = dialogRef.current.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]');
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const canDelete = checkResult?.can_delete === true;
  const blockers = Array.isArray(checkResult?.blockers) ? checkResult.blockers : [];

  return (
    <>
      <Panel title="Data and privacy">
        <div style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={PROSE}>Your rights under UK GDPR: a copy of what GPDash holds about your account, and the right to have the account deleted.</p>

          {/* Export */}
          <div className="sl-in" style={{ padding: '12px 14px' }}>
            <div className="sl-sb" style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: '10px 16px' }}>
              <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                <div style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>Download my data</div>
                <div className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 2 }}>
                  A JSON file of your profile, practice memberships, two-step sign-in devices (details only, no secrets) and the audit and sign-in events you appear in.
                  Practice data (clinicians, rotas, EMIS uploads) is not included: the practice is the controller for that.
                </div>
              </div>
              <button type="button" className="sl-btn" onClick={exportData} disabled={exportBusy}>{exportBusy ? 'Preparing the file' : 'Download JSON'}</button>
            </div>
            {exportError && <div style={{ marginTop: 10 }}><ErrorNote>Could not download your data: {exportError}</ErrorNote></div>}
          </div>

          {/* Delete */}
          <div className="sl-in" style={{ padding: '12px 14px' }}>
            <div className="sl-sb" style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: '10px 16px' }}>
              <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                <div style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>Delete my account</div>
                <div className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 2 }}>
                  Permanent. Removes your profile, two-step sign-in devices and practice memberships. Audit entries you appear in are kept for the practice, with your name removed.
                </div>
              </div>
              <button type="button" className="sl-btn" onClick={openDeleteModal} aria-haspopup="dialog" style={{ color: 'var(--sl-short-fg)' }}>Delete account</button>
            </div>
          </div>
        </div>
      </Panel>

      {/* ─── Delete dialog ─── */}
      {showDeleteModal && (
        <div
          onMouseDown={(e) => { if (e.target === e.currentTarget) closeDeleteModal(); }}
          style={{ position: 'fixed', inset: 0, zIndex: 2147483000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgba(2,6,23,0.62)' }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-delete-title"
            tabIndex={-1}
            onKeyDown={onDialogKey}
            className="sl-panel"
            style={{ width: 'min(520px, 100%)', maxHeight: '88vh', overflowY: 'auto', outline: 'none', boxShadow: '0 24px 64px -16px rgba(0,0,0,0.6)' }}
          >
            <div style={{ padding: '20px 22px 0' }}>
              <h2 id="account-delete-title" className="sl-h" style={{ margin: 0, fontSize: 20, fontWeight: 500, color: 'var(--g-text-max)', lineHeight: 1.25 }}>Delete your GPDash account</h2>
              <p className="sl-d" style={{ margin: '6px 0 0', fontSize: 14, lineHeight: 1.5 }}>This cannot be undone.</p>
            </div>

            <div aria-live="polite" style={{ padding: '16px 22px 4px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              {checkLoading ? (
                <div className="sl-d" role="status" style={{ minHeight: 64, display: 'flex', alignItems: 'center' }}>Checking whether the account can be deleted.</div>
              ) : !canDelete ? (
                <>
                  <div style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>Your account cannot be deleted yet.</div>
                  {blockers.length === 0 && <ErrorNote>The check did not say why{checkResult?.error ? `: ${checkResult.error}` : ''}. Close this and try again.</ErrorNote>}
                  {blockers.map((b, i) => (
                    <div key={i} style={{ padding: '10px 12px', borderRadius: 10, fontSize: 14, lineHeight: 1.5, background: 'var(--sl-short-soft)', color: 'var(--g-text-hi)' }}>
                      <div style={{ fontWeight: 600, color: 'var(--sl-short-fg)' }}>{b.message}</div>
                      {b.action && <div style={{ marginTop: 2 }}>{b.action}</div>}
                      {b.practices && b.practices.length > 0 && (
                        <ul style={{ margin: '6px 0 0', paddingLeft: 18, listStyle: 'disc' }}>
                          {b.practices.map(p => <li key={p.slug}>{p.name} <span className="sl-d">({p.slug})</span></li>)}
                        </ul>
                      )}
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <div style={{ padding: '10px 12px', borderRadius: 10, fontSize: 14, lineHeight: 1.5, background: 'var(--sl-tight-soft)', color: 'var(--g-text-hi)' }}>
                    <div style={{ fontWeight: 600, color: 'var(--sl-tight-fg)' }}>Deleting will:</div>
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18, listStyle: 'disc' }}>
                      <li>permanently delete your profile and two-step sign-in devices</li>
                      <li>remove you from every practice you belong to</li>
                      <li>keep audit entries you appear in, with your name removed</li>
                      <li>sign you out</li>
                    </ul>
                  </div>
                  <label style={{ display: 'block' }}>
                    <span style={{ display: 'block', fontSize: 14, lineHeight: 1.5, color: 'var(--g-text-soft)', marginBottom: 6 }}>
                      To confirm, type your account email: <b style={{ color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{userEmail}</b>
                    </span>
                    <input
                      type="email"
                      value={confirmText}
                      onChange={e => { setConfirmText(e.target.value); setDeleteError(''); }}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); doDelete(); } }}
                      placeholder="Your account email"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      style={FIELD}
                    />
                  </label>
                </>
              )}

              <ErrorNote>{deleteError}</ErrorNote>
            </div>

            <div className="flex items-center justify-end flex-wrap" style={{ gap: 8, padding: '16px 22px 20px' }}>
              <button type="button" className="sl-btn" onClick={closeDeleteModal} disabled={deleteBusy}>{canDelete ? 'Cancel' : 'Close'}</button>
              {canDelete && (
                <button
                  type="button"
                  className="sl-btn"
                  onClick={doDelete}
                  disabled={deleteBusy || !sameEmail(confirmText, userEmail)}
                  style={{ background: 'var(--sl-short)', borderColor: 'var(--sl-short)', color: 'var(--sl-tile-ink)', fontWeight: 600 }}
                >
                  {deleteBusy ? 'Deleting' : 'Permanently delete my account'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
