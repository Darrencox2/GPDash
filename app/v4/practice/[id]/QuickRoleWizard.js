'use client';

// Quick role setup: give the whole team their roles in one pass, a role at
// a time rather than a person at a time.
//
// Each step names a role and lists everyone on the team. Tick the people
// who do that job, confirm, and they take the role (and its buddy cover
// defaults) through onAssign. Anyone left over at the end is still in the
// table behind, to finish by hand.
//
// Props:
//   clinicians  the team ({ id, name, role, status, aliases })
//   onAssign    (ids, role, opts?) => void   the parent applies and saves
//   onClose     () => void

import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { allRoles } from '@/lib/data';
import { useDialog, FIELD, plural } from '@/components/team/parts';

// The pass only steps through the everyday roles; rarer ones are left for
// the table, which keeps it short. The first step pulls out the people who
// are not clinicians (telephone triage, care navigators, slot holders) and
// marks them administrative, so they are out of the way for the rest.
const COMMON_ROLES = [
  { role: 'Administrator', admin: true, question: 'Who is not a clinician?',
    hint: 'Telephone triage, care navigators, and any system or slot-holder entries that are not real people seeing patients. They are marked administrative and left out of buddy cover.' },
  { role: 'GP Partner',     question: 'Who are your GP partners?', hint: 'Partners who own a share of the practice.' },
  { role: 'Salaried GP',    question: 'Who are your salaried GPs?', hint: 'Employed GPs who are not partners.' },
  { role: 'GP Registrar',   question: 'Who are your GP registrars?', hint: 'GPs still in training.' },
  { role: 'ANP',            question: 'Who are your advanced nurse practitioners?', hint: 'ANPs and advanced clinical practitioners.' },
  { role: 'Practice Nurse', question: 'Who are your practice nurses?', hint: 'Practice and treatment-room nurses.' },
  { role: 'HCA',            question: 'Who are your healthcare assistants?', hint: 'Healthcare assistants and phlebotomists.' },
];

// Role values that mean "not really set" — treated as needing a role.
const PLACEHOLDER = new Set(['', 'staff', 'unknown', 'unknow', 'none', 'n/a', 'na', 'tbc']);
// Pull a title hint (Dr, Mrs…) from the original CSV name kept in aliases.
function titleHint(c) {
  const alias = (c.aliases && c.aliases[0]) || '';
  const m = alias.match(/\(([^)]+)\)/);
  if (!m) return '';
  const t = m[1].trim();
  return /^(mr|mrs|ms|miss|mx|dr|prof|rev)$/i.test(t) ? t : '';
}

export default function QuickRoleWizard({ clinicians, onAssign, onClose }) {
  // Everyone on the team (not left) — shown on every step. Stable for the
  // session, sorted by name for easy scanning.
  const allPeople = useMemo(
    () => (clinicians || [])
      .filter(c => c.status !== 'left')
      .map(c => ({ id: c.id, name: c.name || 'No name', tag: titleHint(c) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [clinicians]
  );
  // Live role per clinician, seeded from their current stored role. Updated
  // as the user assigns, so each step can pre-tick the people already on
  // that role (including ones assigned earlier in this same run).
  const initialRoles = useMemo(() => {
    const m = {};
    (clinicians || []).forEach(c => { if (c.status !== 'left') m[c.id] = c.role || ''; });
    return m;
  }, [clinicians]);
  const initialStatus = useMemo(() => {
    const m = {};
    (clinicians || []).forEach(c => { if (c.status !== 'left') m[c.id] = c.status || 'active'; });
    return m;
  }, [clinicians]);

  const [roleById, setRoleById] = useState(initialRoles);
  const [statusById, setStatusById] = useState(initialStatus);
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [done, setDone] = useState(allPeople.length === 0);
  const [headKey, setHeadKey] = useState(0);
  const [poolKey, setPoolKey] = useState(0);
  const [fading, setFading] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const advancing = useRef(false);

  const dialogRef = useDialog(() => onClose?.());

  const current = COMMON_ROLES[step];
  const isAdminStep = !!current?.admin;

  // On entering a step, pre-tick the right people: on the non-clinician
  // step, everyone already administrative; on a role step, everyone already
  // on that role (excluding administrative entries).
  useEffect(() => {
    if (done || !current) return;
    let pre;
    if (current.admin) {
      pre = new Set(allPeople.filter(p => statusById[p.id] === 'administrative').map(p => p.id));
    } else {
      const roleLc = current.role.toLowerCase();
      pre = new Set(allPeople.filter(p => statusById[p.id] !== 'administrative' && (roleById[p.id] || '').toLowerCase() === roleLc).map(p => p.id));
    }
    setSelected(pre);
    setQuery('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, done]);

  const roleLc = current ? current.role.toLowerCase() : '';
  // Sync semantics. Non-clinician step works on status; role steps on role.
  let toAssignIds, toClearIds;
  if (isAdminStep) {
    toAssignIds = allPeople.filter(p => selected.has(p.id) && statusById[p.id] !== 'administrative').map(p => p.id);
    toClearIds = allPeople.filter(p => !selected.has(p.id) && statusById[p.id] === 'administrative').map(p => p.id);
  } else {
    toAssignIds = current ? allPeople.filter(p => selected.has(p.id) && (roleById[p.id] || '').toLowerCase() !== roleLc).map(p => p.id) : [];
    toClearIds = current ? allPeople.filter(p => !selected.has(p.id) && (roleById[p.id] || '').toLowerCase() === roleLc).map(p => p.id) : [];
  }
  const selCount = current ? allPeople.filter(p => selected.has(p.id)).length : 0;

  const toggle = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const advance = () => {
    setFading(new Set());
    setHeadKey(k => k + 1);
    setPoolKey(k => k + 1);
    if (step + 1 >= COMMON_ROLES.length) setDone(true);
    else setStep(s => s + 1);
  };

  const confirm = () => {
    if (advancing.current) return;
    advancing.current = true;
    setQuery('');
    // Fade out the people who just got this step's role/admin status, so
    // there's clear "sorted" feedback before we move on (they then appear
    // greyed on later steps). Only the freshly-assigned fade — not the
    // ones being un-assigned.
    if (toAssignIds.length) setFading(new Set(toAssignIds));
    if (isAdminStep) {
      // Mark selected as administrative + Administrator; un-mark removes
      // them (back to active + needing a role).
      if (toAssignIds.length) onAssign?.(toAssignIds, 'Administrator', { status: 'administrative' });
      if (toClearIds.length) onAssign?.(toClearIds, '', { status: 'active' });
      setStatusById(prev => {
        const next = { ...prev };
        toAssignIds.forEach(id => { next[id] = 'administrative'; });
        toClearIds.forEach(id => { next[id] = 'active'; });
        return next;
      });
      setRoleById(prev => {
        const next = { ...prev };
        toAssignIds.forEach(id => { next[id] = 'Administrator'; });
        toClearIds.forEach(id => { next[id] = ''; });
        return next;
      });
    } else {
      if (toAssignIds.length) onAssign?.(toAssignIds, current.role);
      if (toClearIds.length) onAssign?.(toClearIds, '');
      setRoleById(prev => {
        const next = { ...prev };
        toAssignIds.forEach(id => { next[id] = current.role; });
        toClearIds.forEach(id => { next[id] = ''; });
        return next;
      });
      // Assigning a clinical role re-activates any admin entry.
      if (toAssignIds.length) {
        setStatusById(prev => {
          const next = { ...prev };
          toAssignIds.forEach(id => { if (next[id] === 'administrative') next[id] = 'active'; });
          return next;
        });
      }
    }
    // Hold long enough for the fade-out to play (or advance promptly if
    // nothing was assigned).
    setTimeout(() => { advancing.current = false; advance(); }, toAssignIds.length ? 480 : 160);
  };

  // Only ever opened by a click, so there is always a document to portal into.
  if (typeof document === 'undefined') return null;

  const total = COMMON_ROLES.length;
  const q = query.trim().toLowerCase();
  const shown = q ? allPeople.filter(p => p.name.toLowerCase().includes(q)) : allPeople;
  const known = allRoles();
  const withRole = allPeople.filter(p => {
    const r = (roleById[p.id] || '').toLowerCase();
    return r && known.some(x => x.toLowerCase() === r);
  }).length;
  const leftover = allPeople.length - withRole;

  const overlay = (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(2,6,23,0.62)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}
    >
      <style>{`
        @keyframes qrwIn { from { transform: translateY(8px); opacity: 0; } to { transform: none; opacity: 1; } }
        .qrw-p { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 1px; min-height: 48px; padding: 6px 12px; border-radius: 10px; text-align: left; cursor: pointer; font: inherit; min-width: 0;
          background: var(--g-tile); border: 1px solid var(--sl-line); color: var(--g-text-hi); transition: opacity 0.35s ease, transform 0.35s ease, background-color 0.12s, border-color 0.12s; }
        .qrw-p:hover { border-color: var(--g-text-mid); }
        .qrw-p[aria-pressed="true"] { background: var(--sl-over-soft); border-color: var(--accent-2, #6366f1); color: var(--g-text-max); font-weight: 600; }
        .qrw-p[data-else="true"] { opacity: 0.7; }
        .qrw-p[data-fading="true"] { opacity: 0; transform: scale(0.8); pointer-events: none; }
      `}</style>

      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="qrw-title" tabIndex={-1} className="sl-panel sl-page"
        style={{ width: 'min(1040px, 100%)', maxHeight: '100%', display: 'flex', flexDirection: 'column', background: 'var(--g-panel)', animation: 'qrwIn 0.2s ease-out' }}>
        <div style={{ padding: '16px 20px 0', flex: 'none' }}>
          <div className="sl-sb">
            <span className="sl-k">{done ? 'Quick role setup' : `Quick role setup · step ${step + 1} of ${total}`}</span>
            <button type="button" className="sl-btn sl-btn-sm" onClick={onClose}>Close</button>
          </div>
          <div role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done ? total : step}
            style={{ height: 4, background: 'var(--sl-track)', borderRadius: 999, overflow: 'hidden', margin: '12px 0 0' }}>
            <div style={{ height: '100%', width: `${done ? 100 : Math.round((step / total) * 100)}%`, background: 'var(--accent-2, #6366f1)', borderRadius: 999, transition: 'width 0.3s ease' }} />
          </div>
        </div>

        {done ? (
          <div style={{ padding: '32px 20px 28px', textAlign: 'center' }}>
            <div aria-hidden="true" className="sl-tile sl-ok" style={{ width: 56, height: 56, borderRadius: 16, margin: '0 auto 14px' }}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </div>
            <h2 id="qrw-title" className="sl-title" style={{ fontSize: 22 }}>{withRole} of {plural(allPeople.length, 'person has', 'people have')} a role</h2>
            <p className="sl-d" style={{ margin: '6px auto 20px', maxWidth: '52ch', lineHeight: 1.5 }}>
              {allPeople.length === 0
                ? 'There is nobody on the team to sort yet. People arrive with the first EMIS report upload on Today.'
                : leftover > 0
                  ? `${plural(leftover, 'person still needs', 'people still need')} a role. They are marked in the table behind, ready to finish by hand.`
                  : 'Everyone has a role.'}
            </p>
            <button type="button" className="sl-btn sl-btn-primary" onClick={onClose} autoFocus>Back to the team</button>
          </div>
        ) : (
          <>
            <div key={headKey} style={{ padding: '16px 20px 12px', flex: 'none', animation: 'qrwIn 0.25s ease-out' }}>
              <h2 id="qrw-title" className="sl-title" style={{ fontSize: 22 }}>{current.question}</h2>
              <p className="sl-d" style={{ margin: '4px 0 12px', lineHeight: 1.5, maxWidth: '80ch' }}>
                {current.hint} {isAdminStep ? 'Anyone already administrative is ticked.' : 'Anyone already in this role is ticked.'} Tick or untick, then confirm.
              </p>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search for a name" aria-label="Search for a name" style={FIELD} />
            </div>

            <div key={poolKey} role="group" aria-label={current.question}
              style={{ flex: 1, minHeight: 96, overflowY: 'auto', padding: '2px 20px 12px', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8, alignContent: 'start' }}>
              {shown.length === 0 && <div className="sl-d" style={{ padding: '12px 0', gridColumn: '1 / -1' }}>Nobody matches "{query}".</div>}
              {shown.map((p) => {
                const sel = selected.has(p.id);
                const cur = roleById[p.id] || '';
                const isAdmin = statusById[p.id] === 'administrative';
                const hasRole = isAdmin || (cur && !PLACEHOLDER.has(cur.trim().toLowerCase()));
                // Ticked for this step, already sorted into another role
                // (set back so it recedes), or still to sort.
                const elsewhere = !sel && hasRole;
                const subline = isAdmin ? 'Administrative' : (hasRole ? cur : (p.tag || 'No role yet'));
                return (
                  <button key={p.id} type="button" className="qrw-p" aria-pressed={sel} title={`${p.name}${subline ? `, ${subline}` : ''}`}
                    data-else={elsewhere || undefined} data-fading={fading.has(p.id) || undefined}
                    onClick={() => !fading.has(p.id) && toggle(p.id)}>
                    <span className="sl-r" style={{ gap: 6, width: '100%', minWidth: 0 }}>
                      {sel && <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                    </span>
                    <span className="sl-d" style={{ fontSize: 12, fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{subline}</span>
                  </button>
                );
              })}
            </div>

            <div className="sl-sb" style={{ padding: '12px 20px', borderTop: '1px solid var(--sl-line)', flex: 'none', flexWrap: 'wrap' }}>
              <span className="sl-d" aria-live="polite">{selCount} ticked as {isAdminStep ? 'not a clinician' : current.role}</span>
              <button type="button" className="sl-btn sl-btn-primary" onClick={confirm}>
                {step + 1 >= total ? 'Confirm and finish' : 'Confirm and continue'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return createPortal(overlay, document.body);
}
