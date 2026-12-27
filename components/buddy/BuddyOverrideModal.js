'use client';

// BuddyOverrideModal: reassign one person's buddy cover by hand, with a
// required reason. Opens from a coverer in the cover table (that person is
// preset) or from the panel's Reassign button (the person is chosen here). Builds a fresh allocations entry where
// the absent/dayoff clinician moves from their original coverer to
// the newly-chosen one, appends a record to manualOverrides so the
// override is visible inline, and writes an audit_event for the
// permanent trail.
//
// Why a required reason: the algorithm tries to optimise across
// fairness, workload, and ability-to-cover constraints. Silent
// overrides accumulate and the model can't learn from them. With a
// reason captured, future iterations can mine the trail ("this
// person is consistently overridden when paired with X: is there
// something we should weight differently?").

import { useState, useMemo } from 'react';
import BuddyDialog from './BuddyDialog';

const LABEL = { display: 'block', marginBottom: 6 };
const FIELD = { display: 'block', width: '100%', minHeight: 44, padding: '0 12px', borderRadius: 10, fontSize: 14, boxSizing: 'border-box', background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' };

export default function BuddyOverrideModal({
  open,
  onClose,
  dateKey,
  allocationEntry,            // { allocations, dayOffAllocations, presentIds, manualOverrides? }
  absentClinicianId: presetAbsentId,   // who's currently being covered
  coverType: presetCoverType,          // 'absent' or 'dayOff'
  currentCovererId: presetCovererId,   // who's currently covering them
  targets,                    // optional [{ absentId, coverType, currentCovererId }]: opened from the
                              // panel's Reassign button, so the person is picked here
  cliniciansList,             // full list for name lookup
  onSave,                     // (newEntry, override) => Promise
}) {
  const [newCovererId, setNewCovererId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(0);
  const picked = targets?.length ? (targets[pick] || targets[0]) : null;
  const absentClinicianId = picked ? picked.absentId : presetAbsentId;
  const coverType = picked ? picked.coverType : presetCoverType;
  const currentCovererId = picked ? picked.currentCovererId : presetCovererId;

  const getById = (id) => (cliniciansList || []).find(c => c.id === id);
  const absent = getById(absentClinicianId);
  const currentCoverer = getById(currentCovererId);

  // Eligible new coverers: clinicians who are present today, can
  // provide cover, are in the buddy system, and aren't the
  // absent person nor the current coverer.
  const eligibleCoverers = useMemo(() => {
    if (!allocationEntry) return [];
    const presentIds = new Set(allocationEntry.presentIds || []);
    return (cliniciansList || []).filter(c =>
      presentIds.has(c.id)
      && c.id !== absentClinicianId
      && c.id !== currentCovererId
      && c.canProvideCover !== false
      && c.buddyCover !== false
      && c.status !== 'left'
      && c.status !== 'administrative'
    );
  }, [allocationEntry, cliniciansList, absentClinicianId, currentCovererId]);

  if (!open) return null;

  const handleSave = async () => {
    if (!newCovererId) { setErr('Choose who to reassign to.'); return; }
    if (!reason.trim()) { setErr('Give a reason. A few words is enough.'); return; }

    setBusy(true);
    setErr('');

    // Build the new entry. Both maps are keyed by the person who is not in
    // and hold the id of whoever covers them (see generateBuddyAllocations),
    // so a reassignment is one key pointed at a different colleague.
    // (This used to treat the map as coverer -> list of people, which left
    // the original cover in place and added a junk key for the new coverer.)
    const field = coverType === 'dayOff' ? 'dayOffAllocations' : 'allocations';
    const nextMap = { ...(allocationEntry[field] || {}), [absentClinicianId]: newCovererId };

    const override = {
      absentId: absentClinicianId,
      type: coverType,
      fromCovererId: currentCovererId,
      toCovererId: newCovererId,
      reason: reason.trim(),
      at: new Date().toISOString(),
    };

    const newEntry = {
      ...allocationEntry,
      [field]: nextMap,
      manualOverrides: [...(allocationEntry.manualOverrides || []), override],
    };

    const res = await onSave(newEntry, override);
    if (res?.error) {
      setErr(res.error);
      setBusy(false);
      return;
    }
    setBusy(false);
    onClose();
  };

  const kindOf = (t) => (t === 'dayOff' ? 'view only' : 'file and action');
  return (
    <BuddyDialog
      open
      onClose={onClose}
      locked={busy}
      title="Reassign buddy cover"
      sub={<>
        <b style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>{currentCoverer?.name || 'Nobody'}</b> is covering{' '}
        <b style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>{absent?.name || 'this person'}</b>
        {' '}({coverType === 'dayOff' ? 'day off, view only' : 'away, file and action'}).
      </>}
      footer={<>
        <button type="button" className="sl-btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="sl-btn sl-btn-primary" onClick={handleSave} disabled={busy || eligibleCoverers.length === 0}>{busy ? 'Saving...' : 'Reassign'}</button>
      </>}
    >
      <div style={{ padding: '16px 20px 4px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {targets?.length > 0 && (
          <div>
            <label htmlFor="buddy-reassign-whose" className="sl-k" style={LABEL}>Whose results</label>
            <select id="buddy-reassign-whose" data-autofocus value={pick} disabled={busy} style={FIELD}
              onChange={(e) => { setPick(Number(e.target.value)); setNewCovererId(''); setErr(''); }}>
              {targets.map((t, i) => (
                <option key={t.absentId} value={i}>{getById(t.absentId)?.name || 'Unknown'} ({kindOf(t.coverType)})</option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="buddy-reassign-to" className="sl-k" style={LABEL}>Reassign to</label>
          <select id="buddy-reassign-to" data-autofocus={targets?.length ? undefined : true} value={newCovererId} disabled={busy || eligibleCoverers.length === 0} style={FIELD}
            aria-describedby={eligibleCoverers.length === 0 ? 'buddy-reassign-none' : undefined}
            onChange={(e) => { setNewCovererId(e.target.value); setErr(''); }}>
            <option value="">Choose someone who is in</option>
            {eligibleCoverers.map(c => (
              <option key={c.id} value={c.id}>{c.name}{c.role ? `, ${c.role}` : ''}</option>
            ))}
          </select>
          {eligibleCoverers.length === 0 && (
            <div id="buddy-reassign-none" style={{ fontSize: 13, color: 'var(--sl-tight-fg)', marginTop: 6, lineHeight: 1.45 }}>
              Nobody else who is in today can take cover. Set someone as in under Attendance first.
            </div>
          )}
        </div>

        <div>
          <label htmlFor="buddy-reassign-reason" className="sl-k" style={LABEL}>Reason</label>
          <textarea id="buddy-reassign-reason" value={reason} disabled={busy} rows={2}
            onChange={(e) => { setReason(e.target.value); setErr(''); }}
            placeholder="For example: already covering a clinic this afternoon"
            style={{ ...FIELD, minHeight: 68, padding: '10px 12px', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.4 }} />
          <div className="sl-d" style={{ fontSize: 13, marginTop: 4 }}>Kept in the audit log with this change.</div>
        </div>

        <div role="alert" style={{ fontSize: 13, color: 'var(--sl-short-fg)', minHeight: err ? undefined : 0 }}>{err}</div>
      </div>
    </BuddyDialog>
  );
}
