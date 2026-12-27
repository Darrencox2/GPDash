'use client';

// One person's details, in a drawer from the right. It holds what does not
// fit a table row: title, aliases, preferred buddies, preferred rooms, notes,
// and a read-only picture of their working week.
//
// Saving: every change is written half a second after the last one, straight
// to the clinicians table under the signed-in user's own permissions. Name,
// title, initials, role, status and aliases are columns; buddies, rooms and
// notes sit in clinicians.metadata. Closing writes anything still waiting.
// onPatch hands each saved change back so the list behind stays in step.

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createClient } from '@/utils/supabase/client';
import { allRoles } from '@/lib/data';
import { Sq, Chip } from '@/components/ui/slate';
import { useDialog, FIELD, Labelled, SaveNote, plural } from '@/components/team/parts';

const TITLES = ['', 'Dr', 'Mr', 'Mrs', 'Ms', 'Miss', 'Mx', 'Prof'];
const ROLES = allRoles();
const STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'administrative', label: 'Administrative' },
  { value: 'left', label: 'Left' },
];
const STATUS_WORD = Object.fromEntries(STATUSES.map((s) => [s.value, s.label]));
const DAYS = [['mon', 'Mon', 'Monday'], ['tue', 'Tue', 'Tuesday'], ['wed', 'Wed', 'Wednesday'], ['thu', 'Thu', 'Thursday'], ['fri', 'Fri', 'Friday']];
const SESSIONS = [['am', 'AM', 'morning'], ['pm', 'PM', 'afternoon'], ['eve', 'Eve', 'evening']];
const tri = (v) => (v === 'in' ? 'in' : v === 'half' ? 'half' : 'off');
const TRI_WORD = { in: 'working', half: 'half a session', off: 'off' };

export default function ClinicianDetailsPanel({
  clinician,
  allClinicians,
  workingPattern,
  sites,
  onClose,
  onPatch,
  onOpenWorkingGrid,
}) {
  const supabaseRef = useRef(null);
  if (!supabaseRef.current) supabaseRef.current = createClient();
  const [local, setLocal] = useState(clinician);
  const [saveState, setSaveState] = useState('idle');   // idle | dirty | saving | saved | error
  const [error, setError] = useState('');
  const saveTimer = useRef(null);
  const waiting = useRef(null);        // the change still on its timer
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;
  const alive = useRef(true);

  // A different person: start again from their row. Keyed on the id, not
  // the object, which the parent rebuilds on every render; depending on it
  // would wipe whatever is being typed here.
  useEffect(() => {
    setLocal(clinician);
    setError('');
    setSaveState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinician?.id]);

  const saveNow = useCallback(async (next) => {
    waiting.current = null;
    if (alive.current) { setSaveState('saving'); setError(''); }
    try {
      const { error: err } = await supabaseRef.current
        .from('clinicians')
        .update({
          name: next.name,
          title: next.title || null,
          initials: next.initials || null,
          role: next.role || null,
          status: next.status || 'active',
          aliases: next.aliases || [],
          metadata: {
            primaryBuddy: next.primaryBuddy || null,
            secondaryBuddy: next.secondaryBuddy || null,
            roomPreferences: next.roomPreferences || {},
            notes: next.notes || '',
          },
        })
        .eq('id', next.id);
      if (err) throw err;
      if (alive.current) setSaveState('saved');
      // Hand the change up so the row behind shows it.
      onPatchRef.current?.(next);
    } catch (e) {
      if (alive.current) { setError(`${next.name || 'This person'} was not saved: ${e.message || 'the request failed'}`); setSaveState('error'); }
    }
  }, []);

  // Write whatever is still waiting, now.
  const flush = useCallback(() => {
    clearTimeout(saveTimer.current);
    if (waiting.current) saveNow(waiting.current);
  }, [saveNow]);
  // Closed some other way (the parent took the drawer away): still write it.
  useEffect(() => { alive.current = true; return () => { alive.current = false; flush(); }; }, [flush]);

  const close = () => { flush(); onClose(); };
  const dialogRef = useDialog(close);

  const updateField = (field, value) => {
    const next = { ...local, [field]: value };
    setLocal(next);
    setSaveState('dirty');
    waiting.current = next;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveNow(next), 500);
  };

  const updateRoomPref = (siteId, slot, roomId) => {
    const cur = local.roomPreferences || {};
    const nextForSite = { ...(cur[siteId] || {}), [slot]: roomId || null };
    const nextRooms = { ...cur };
    // No first or second choice left: drop the site's entry altogether.
    if (!nextForSite.preferred && !nextForSite.secondary) delete nextRooms[siteId];
    else nextRooms[siteId] = nextForSite;
    updateField('roomPreferences', nextRooms);
  };

  const addAlias = (raw) => {
    const v = (raw || '').trim();
    const cur = local.aliases || [];
    if (!v || cur.includes(v)) return;
    updateField('aliases', [...cur, v]);
  };
  const removeAlias = (alias) => updateField('aliases', (local.aliases || []).filter((a) => a !== alias));

  // Who could be a preferred buddy: everyone else who is active and in buddy cover.
  const buddyCandidates = useMemo(() => (allClinicians || [])
    .filter((c) => c.id !== local.id && c.status === 'active' && c.buddyCover)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '')), [allClinicians, local.id]);
  const buddyLabel = (b) => `${b.name}${b.initials ? ` (${b.initials})` : ''}`;

  const week = DAYS.map(([key]) => {
    const row = workingPattern?.pattern?.[key] || {};
    return { am: tri(row.am), pm: tri(row.pm), eve: tri(row.eve) };
  });
  const sessions = week.reduce((n, d) => n + SESSIONS.reduce((m, [k]) => m + (d[k] === 'in' ? 1 : d[k] === 'half' ? 0.5 : 0), 0), 0);
  const hasEve = week.some((d) => d.eve !== 'off');
  const shownSessions = hasEve ? SESSIONS : SESSIONS.slice(0, 2);

  const fullName = local.title && !String(local.name || '').toLowerCase().startsWith(String(local.title).toLowerCase()) ? `${local.title} ${local.name}` : (local.name || 'No name');
  const customRole = local.role && !ROLES.includes(local.role);

  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.62)', zIndex: 998, display: 'flex', justifyContent: 'flex-end' }}>
      <style>{'@keyframes cdpIn { from { transform: translateX(24px); opacity: 0; } to { transform: none; opacity: 1; } }'}</style>
      <aside ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="cdp-title" tabIndex={-1} className="sl-page"
        style={{ width: 'min(520px, 100vw)', height: '100%', background: 'var(--g-panel)', borderLeft: '1px solid var(--sl-edge)', display: 'flex', flexDirection: 'column', animation: 'cdpIn 0.18s ease-out', boxShadow: '-24px 0 48px -28px rgba(0,0,0,0.8)' }}>

        <header className="sl-sb" style={{ padding: '16px 20px', borderBottom: '1px solid var(--sl-line)', alignItems: 'flex-start', flex: 'none' }}>
          <div className="sl-r" style={{ gap: 12, minWidth: 0 }}>
            <Sq size={44}>{(local.initials || '?').toUpperCase()}</Sq>
            <div style={{ minWidth: 0 }}>
              <h2 id="cdp-title" className="sl-title" style={{ fontSize: 20, overflowWrap: 'anywhere' }}>{fullName}</h2>
              <div className="sl-r" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                <span className="sl-d" style={{ fontSize: 13 }}>{local.role || 'No role set'}</span>
                <Chip tone={local.status === 'left' || local.status === 'administrative' ? 'mute' : 'ok'}>{STATUS_WORD[local.status || 'active'] || local.status}</Chip>
                <Chip tone="mute" title={local.linkedUserId ? 'Linked to a GPDash login' : 'No GPDash login is linked to this person'}>{local.linkedUserId ? 'Login linked' : 'No login'}</Chip>
              </div>
            </div>
          </div>
          <button type="button" className="sl-btn sl-btn-sm" onClick={close} aria-label={`Close details for ${fullName}`}>Close</button>
        </header>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 20px 24px', display: 'flex', flexDirection: 'column', gap: 22 }}>
          <Section label="Name and role">
            <div className="sl-grid" style={{ gridTemplateColumns: '110px minmax(0, 1fr) 96px', gap: 10 }}>
              <Labelled label="Title">
                <select value={local.title || ''} onChange={(e) => updateField('title', e.target.value)} style={FIELD}>
                  {TITLES.map((t) => <option key={t} value={t}>{t || 'None'}</option>)}
                </select>
              </Labelled>
              <Labelled label="Name">
                <input type="text" value={local.name || ''} onChange={(e) => updateField('name', e.target.value)} style={FIELD} autoComplete="off" />
              </Labelled>
              <Labelled label="Initials">
                <input type="text" value={local.initials || ''} maxLength={4} className="sl-m" autoComplete="off"
                  onChange={(e) => updateField('initials', e.target.value.toUpperCase().slice(0, 4))} style={{ ...FIELD, textTransform: 'uppercase' }} />
              </Labelled>
            </div>
            <div className="sl-grid" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: 10 }}>
              <Labelled label="Role">
                <select value={local.role || ''} onChange={(e) => updateField('role', e.target.value)} style={FIELD}>
                  <option value="">Choose a role</option>
                  {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  {customRole && <option value={local.role}>{local.role} (custom)</option>}
                </select>
              </Labelled>
              <Labelled label="Status">
                <select value={local.status || 'active'} onChange={(e) => updateField('status', e.target.value)} style={FIELD}>
                  {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </Labelled>
            </div>
          </Section>

          <Section label="Working days" aside={plural(sessions, 'session', 'sessions') + ' a week'}>
            <div className="sl-in" style={{ padding: 12 }}>
              <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: '6px 4px', tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <td style={{ width: 34 }} />
                    {DAYS.map(([key, short, long]) => <th key={key} scope="col" className="sl-k" style={{ textAlign: 'center', fontSize: 12 }}><abbr title={long} style={{ textDecoration: 'none' }}>{short}</abbr></th>)}
                  </tr>
                </thead>
                <tbody>
                  {shownSessions.map(([k, short, long]) => (
                    <tr key={k}>
                      <th scope="row" className="sl-d" style={{ fontSize: 12, fontWeight: 400, textAlign: 'left' }}><abbr title={long} style={{ textDecoration: 'none' }}>{short}</abbr></th>
                      {week.map((d, i) => (
                        <td key={i}>
                          <span title={`${DAYS[i][2]} ${long}: ${TRI_WORD[d[k]]}`}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 22, borderRadius: 6, fontSize: 12, fontWeight: 700,
                              background: d[k] === 'in' ? 'var(--sl-ok)' : d[k] === 'half' ? 'var(--sl-ok-soft)' : 'var(--sl-track)',
                              color: d[k] === 'half' ? 'var(--sl-ok-fg)' : 'var(--sl-tile-ink)' }}>
                            {d[k] === 'half' ? '½' : ''}
                            <span className="sr-only">{TRI_WORD[d[k]]}</span>
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="sl-sb" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                <span className="sl-d" style={{ fontSize: 13 }}>{sessions === 0 ? 'No working days are set yet.' : 'Green is working. ½ is half a session.'}</span>
                {onOpenWorkingGrid && <button type="button" className="sl-btn sl-btn-sm" onClick={() => { flush(); onOpenWorkingGrid(); onClose(); }}>Edit working days</button>}
              </div>
            </div>
          </Section>

          <Section label="Aliases" hint="Other names this person appears under in the EMIS report, such as Smith, J for Dr Jane Smith. Appointments under any alias are matched to them.">
            <AliasEditor aliases={local.aliases || []} onAdd={addAlias} onRemove={removeAlias} />
          </Section>

          <Section label="Preferred buddies" hint={local.buddyCover
            ? 'Who should cover this person when they are away. The first choice is tried first, then the second if the first is also away.'
            : 'This person is not in buddy cover, so they have no buddies. Switch Buddy cover on for them in Edit the team first.'}>
            {local.buddyCover && (
              <div className="sl-grid sl-stack-md" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                <Labelled label="First choice">
                  <select value={local.primaryBuddy || ''} onChange={(e) => updateField('primaryBuddy', e.target.value || null)} style={FIELD}>
                    <option value="">No preference</option>
                    {buddyCandidates.map((b) => <option key={b.id} value={b.id}>{buddyLabel(b)}</option>)}
                  </select>
                </Labelled>
                <Labelled label="Second choice">
                  <select value={local.secondaryBuddy || ''} onChange={(e) => updateField('secondaryBuddy', e.target.value || null)} style={FIELD}>
                    <option value="">No preference</option>
                    {buddyCandidates.filter((b) => b.id !== local.primaryBuddy).map((b) => <option key={b.id} value={b.id}>{buddyLabel(b)}</option>)}
                  </select>
                </Labelled>
              </div>
            )}
          </Section>

          {sites && sites.length > 0 && (
            <Section label="Preferred rooms" hint="Where this person likes to sit at each site. Room planning tries the first choice, then the second, then any free room of the right kind.">
              {sites.map((site) => {
                const rooms = (site.rooms || []).filter((r) => r.isClinical !== false);
                const prefs = local.roomPreferences?.[site.id] || {};
                return (
                  <div key={site.id} className="sl-in" style={{ padding: '10px 12px' }}>
                    <div className="sl-r" style={{ gap: 8, marginBottom: rooms.length ? 8 : 0 }}>
                      <span aria-hidden="true" style={{ width: 3, height: 14, borderRadius: 2, background: site.colour || 'var(--g-text-mid)', flex: 'none' }} />
                      <span style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{site.name}</span>
                      {rooms.length === 0 && <span className="sl-d" style={{ fontSize: 13 }}>No clinical rooms are set up here.</span>}
                    </div>
                    {rooms.length > 0 && (
                      <div className="sl-grid sl-stack-md" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                        <select value={prefs.preferred || ''} aria-label={`First choice of room at ${site.name}`} onChange={(e) => updateRoomPref(site.id, 'preferred', e.target.value)} style={FIELD}>
                          <option value="">No first choice</option>
                          {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                        <select value={prefs.secondary || ''} aria-label={`Second choice of room at ${site.name}`} onChange={(e) => updateRoomPref(site.id, 'secondary', e.target.value)} style={FIELD}>
                          <option value="">No second choice</option>
                          {rooms.filter((r) => r.id !== prefs.preferred).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </Section>
          )}

          <Section label="Notes">
            <textarea value={local.notes || ''} onChange={(e) => updateField('notes', e.target.value)} rows={3} aria-label="Notes"
              placeholder="Anything the team should know: working preferences, reminders"
              style={{ ...FIELD, padding: '10px 12px', resize: 'vertical', minHeight: 84, lineHeight: 1.5 }} />
          </Section>
        </div>

        <footer className="sl-sb" style={{ padding: '12px 20px', borderTop: '1px solid var(--sl-line)', flex: 'none' }}>
          <div style={{ flex: 1, minWidth: 0 }}><SaveNote state={saveState} error={error} onRetry={() => saveNow(local)} /></div>
          <button type="button" className="sl-btn sl-btn-primary" onClick={close}>Done</button>
        </footer>
      </aside>
    </div>
  );
}

function Section({ label, aside, hint, children }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="sl-sb">
        <h3 className="sl-k">{label}</h3>
        {aside && <span className="sl-d" style={{ fontSize: 13 }}>{aside}</span>}
      </div>
      {hint && <p className="sl-d" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>{hint}</p>}
      {children}
    </section>
  );
}

function AliasEditor({ aliases, onAdd, onRemove }) {
  const [draft, setDraft] = useState('');
  const submit = () => {
    if (!draft.trim()) return;
    onAdd(draft);
    setDraft('');
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {aliases.length > 0 && (
        <ul style={{ display: 'flex', flexWrap: 'wrap', gap: 6, listStyle: 'none', margin: 0, padding: 0 }}>
          {aliases.map((a) => (
            <li key={a} className="sl-chip sl-chip-mute sl-m" style={{ padding: '0 0 0 10px', gap: 2, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
              {a}
              <button type="button" onClick={() => onRemove(a)} aria-label={`Remove the alias ${a}`} title="Remove"
                style={{ background: 'none', border: 0, cursor: 'pointer', color: 'inherit', minWidth: 32, minHeight: 32, fontSize: 16, lineHeight: 1 }}>×</button>
            </li>
          ))}
        </ul>
      )}
      <div className="sl-r" style={{ gap: 8 }}>
        <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="New alias" autoComplete="off"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
          placeholder={aliases.length ? 'Add another alias' : 'No aliases yet. Add one'} style={{ ...FIELD, flex: 1 }} />
        <button type="button" className="sl-btn" onClick={submit} disabled={!draft.trim()}>Add</button>
      </div>
    </div>
  );
}
