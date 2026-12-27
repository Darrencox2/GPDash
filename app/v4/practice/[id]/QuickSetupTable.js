'use client';

// The editable team table: one row a person, every everyday field editable
// in place, with a bar for changing several people at once.
//
// Saving: an edit shows at once and is written about 800ms after the last
// change. Only the columns that changed, on the rows that changed, are
// written, straight to the clinicians table under the signed-in user's own
// permissions. That keeps these edits clear of any other part of the app
// saving the whole team with an older copy.
//
// Rows that still need initials or a real role are marked, and sort first.
// Used on Team, People (Edit the team) and in the setup wizard.

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { guessGroupFromRole, buddyDefaultsForRole, allRoles } from '@/lib/data';
import { FIELD, FIELD_SM, Switch, SaveNote, plural } from '@/components/team/parts';
import QuickRoleWizard from './QuickRoleWizard';
import ClinicianTour from './ClinicianTour';
import WorkingDaysGrid from './WorkingDaysGrid';
import ClinicianDetailsPanel from './ClinicianDetailsPanel';

const ROLES = allRoles();
// Group is auto-derived from role via guessGroupFromRole. No UI for it
// anymore — exposing it as a separate field just let users put a row
// into a state where role and group disagreed. The four groups
// (gp / nursing / allied / admin) are still stored in the DB
// (clinician_group enum) and used for filtering elsewhere; the role
// dropdown determines which one a row gets.
// Database enum public.clinician_status only allows these three values.
// Long-term absent is modelled separately via a boolean on the clinician
// record in v3 — not a status here. Don't add other values to this list
// or saves will fail with a Postgres enum constraint violation.
const STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'administrative', label: 'Administrative' },
  { value: 'left', label: 'Left' },
];

// Treat these strings as "role wasn't really set" — usually CSV-import
// debris (a title that landed in the parens, or our literal default).
// Title-like values can sneak in when the CSV has names like
// "Smith, Jane (Mrs)" — old imports may have these stored. Showing
// them in the dropdown as "(custom)" was misleading.
const TITLE_LIKE = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'doctor', 'prof', 'professor', 'rev', 'sir', 'dame', 'lord', 'lady']);
const PLACEHOLDER_ROLES = new Set(['', 'staff', 'unknown', 'unknow', 'none', 'n/a', 'na', 'tbc']);
function isPlaceholderOrTitle(role) {
  const r = (role || '').trim().toLowerCase();
  return PLACEHOLDER_ROLES.has(r) || TITLE_LIKE.has(r);
}

const roleHeading = (c) => (isPlaceholderOrTitle(c.role) ? '' : c.role);

function needsAttention(c) {
  if (!c.initials || c.initials.trim().length === 0) return true;
  if (isPlaceholderOrTitle(c.role)) return true;
  return false;
}

function clinicianFieldsEqual(a, b) {
  return (
    a.name === b.name &&
    a.title === b.title &&
    a.initials === b.initials &&
    a.role === b.role &&
    a.group === b.group &&
    a.status === b.status &&
    (a.sessions || 0) === (b.sessions || 0) &&
    !!a.buddyCover === !!b.buddyCover &&
    (a.canProvideCover !== false) === (b.canProvideCover !== false) &&
    (a.showWhosIn !== false) === (b.showWhosIn !== false)
  );
}

export default function QuickSetupTable({ practiceId, initialClinicians, initialPatterns, sites, onCliniciansChange }) {
  const [clinicians, setClinicians] = useState(initialClinicians || []);
  const [search, setSearch] = useState('');
  const [showLeft, setShowLeft] = useState(false);
  const [saveState, setSaveState] = useState('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // Working days grid modal — opened from the toolbar. Kept out of the
  // main table by user request ("don't create too much mess"). Can also
  // be auto-opened by deep link (?grid=open from Buddy Cover's "Working
  // days grid" button); we strip the param after opening so the modal
  // doesn't reopen if the user closes it then refreshes.
  const [showWorkingGrid, setShowWorkingGrid] = useState(false);
  const [showQuickRole, setShowQuickRole] = useState(false);
  // Let a parent (e.g. the setup wizard) react to edits live — used to
  // recompute "step complete" as roles are assigned, rather than only at
  // load time. Held in a ref so the effect fires only on real clinician
  // changes, not on every parent re-render.
  const onCliniciansChangeRef = useRef(onCliniciansChange);
  onCliniciansChangeRef.current = onCliniciansChange;
  useEffect(() => {
    onCliniciansChangeRef.current?.(clinicians);
  }, [clinicians]);
  const searchParams = useSearchParams();
  const router = useRouter();
  useEffect(() => {
    if (searchParams.get('grid') === 'open') {
      setShowWorkingGrid(true);
      const next = new URLSearchParams(searchParams.toString());
      next.delete('grid');
      // Replace (not push) so the back button doesn't bounce through
      // the deep-link URL.
      router.replace(`?${next.toString()}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Side panel for deeper per-clinician detail — opens on row click.
  // Holds the clinician id (not the object) so the panel always reads
  // the latest local state when the table edits a row underneath it.
  const [panelClinicianId, setPanelClinicianId] = useState(null);

  const supabaseRef = useRef(null);
  if (!supabaseRef.current && typeof window !== 'undefined') {
    supabaseRef.current = createClient();
  }

  const lastSavedRef = useRef(initialClinicians || []);
  const saveTimer = useRef(null);
  const inFlight = useRef(false);

  const isDirty = useMemo(() => {
    const saved = lastSavedRef.current;
    if (clinicians.length !== saved.length) return true;
    const savedById = new Map(saved.map(c => [c.id, c]));
    for (const c of clinicians) {
      const s = savedById.get(c.id);
      if (!s) return true;
      if (!clinicianFieldsEqual(c, s)) return true;
    }
    return false;
  }, [clinicians]);

  const doSave = useCallback(async () => {
    if (inFlight.current) return;
    const supabase = supabaseRef.current;
    if (!supabase) return;
    inFlight.current = true;
    setSaveState('saving');
    setErrorMsg('');
    try {
      // Compute per-clinician field-level deltas vs lastSaved. Only the
      // fields that ACTUALLY changed are sent. This bypasses the bulk
      // /api/v4/data endpoint entirely — writes go straight to the
      // clinicians table via the user's authenticated supabase session,
      // gated by the clinicians_update_admin RLS policy.
      //
      // Why direct writes instead of the bulk POST endpoint: the bulk
      // path sent the full clinicians array, server-side diffed against
      // current DB, and wrote any field that differed. That made
      // QuickSetupTable's saves vulnerable to being undone whenever ANY
      // other component (dashboard, side panel, sync) fired a saveData
      // call with stale clinicians data — because that save also sent
      // the full array with potentially-stale showWhosIn values, and
      // the server would dutifully write the stale values to the DB.
      //
      // Direct writes touch only the specific columns that changed for
      // the specific rows that changed, so there's no surface area for
      // unrelated stale state to clobber the user's edits.
      const saved = lastSavedRef.current;
      const savedById = new Map(saved.map(c => [c.id, c]));
      const writes = [];
      for (const c of clinicians) {
        const old = savedById.get(c.id);
        if (!old) continue; // QuickSetupTable doesn't add new clinicians
        const changes = {};
        if (c.name !== old.name) changes.name = c.name;
        if ((c.title || null) !== (old.title || null)) changes.title = c.title || null;
        if ((c.initials || null) !== (old.initials || null)) changes.initials = c.initials || null;
        if ((c.role || null) !== (old.role || null)) changes.role = c.role || null;
        if ((c.group || null) !== (old.group || null)) changes.group_id = c.group || null;
        if ((c.status || 'active') !== (old.status || 'active')) changes.status = c.status || 'active';
        if ((c.sessions || 0) !== (old.sessions || 0)) changes.sessions = c.sessions || 0;
        if (!!c.buddyCover !== !!old.buddyCover) changes.buddy_cover = !!c.buddyCover;
        if ((c.canProvideCover !== false) !== (old.canProvideCover !== false)) {
          changes.can_provide_cover = c.canProvideCover !== false;
        }
        if ((c.showWhosIn !== false) !== (old.showWhosIn !== false)) {
          changes.show_whos_in = c.showWhosIn !== false;
        }
        if (JSON.stringify(c.aliases || []) !== JSON.stringify(old.aliases || [])) {
          changes.aliases = c.aliases || [];
        }
        if (Object.keys(changes).length > 0) {
          writes.push({ id: c.id, changes });
        }
      }

      if (writes.length === 0) {
        // Nothing actually changed since last save — shouldn't normally
        // happen (isDirty wouldn't have triggered) but it's a no-op,
        // so just mark saved and exit.
        lastSavedRef.current = clinicians;
        setSaveState('saved');
        return;
      }

      const results = await Promise.all(
        writes.map(w => supabase.from('clinicians').update(w.changes).eq('id', w.id).select('id'))
      );

      // Check for explicit errors AND silent zero-row updates (which
      // typically mean RLS blocked the write — supabase returns no
      // error in that case, just an empty array).
      const errors = results
        .map((r, i) => {
          const who = clinicians.find(c => c.id === writes[i].id)?.name || 'One person';
          if (r.error) return `${who} was not saved: ${r.error.message}`;
          if (!Array.isArray(r.data) || r.data.length === 0) {
            return `${who} was not saved: the change was refused. You may not have permission to edit the team.`;
          }
          return null;
        })
        .filter(Boolean);
      if (errors.length > 0) {
        throw new Error(errors.join(' '));
      }

      lastSavedRef.current = clinicians;
      setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      setErrorMsg(e.message || 'The changes were not saved. Try again.');
    } finally {
      inFlight.current = false;
    }
  }, [clinicians]);

  useEffect(() => {
    if (!isDirty) return;
    setSaveState('dirty');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { doSave(); }, 800);
    return () => clearTimeout(saveTimer.current);
  }, [isDirty, clinicians, doSave]);

  const updateField = (id, field, value) => {
    setClinicians(prev => prev.map(c => {
      if (c.id !== id) return c;
      const updated = { ...c, [field]: value };
      if (field === 'role') {
        const guessed = guessGroupFromRole(value);
        if (guessed) updated.group = guessed;
        // Assigning a role also sets sensible buddy-cover defaults for that
        // role (GP partners / salaried GPs in and able to cover; registrars
        // and ANPs in but not covering; everyone else out). This is what
        // makes "set the role and the right people switch on" work even
        // when the imported CSV had no role info, so nobody starts in the
        // pool. Users can still override the toggles afterwards.
        const bd = buddyDefaultsForRole(value);
        updated.buddyCover = bd.buddyCover;
        updated.canProvideCover = bd.canProvideCover;
      }
      // Cascade: turning buddy off forces can-cover off too. If they're
      // not in the buddy system, they logically can't cover, and the
      // UI's already disabling the can-cover toggle — but the stored
      // value would still read as true from previous state, which
      // confuses downstream code. Flip it now.
      if (field === 'buddyCover' && value === false) {
        updated.canProvideCover = false;
      }
      return updated;
    }));
  };

  // ─── Bulk update: apply a partial change to every selected row ───────
  // Same role-derives-group rule as single-row updates. After applying,
  // the selection is cleared — once you've assigned the role you wanted,
  // those rows are "done" and shouldn't stay selected (where the next
  // bulk action would silently re-target them). If you DO want to chain
  // actions on the same set, just re-tick the rows.
  const bulkUpdate = (changes) => {
    if (selectedIds.size === 0) return;
    // Buddy-off cascade: if bulk-setting buddyCover to false, also
    // null out canProvideCover. The dependency rule is the same as
    // the per-row updateField above.
    const effectiveChanges = (changes.buddyCover === false)
      ? { ...changes, canProvideCover: false }
      : changes;
    setClinicians(prev => prev.map(c => {
      if (!selectedIds.has(c.id)) return c;
      const updated = { ...c, ...effectiveChanges };
      if (effectiveChanges.role !== undefined) {
        const guessed = guessGroupFromRole(effectiveChanges.role);
        if (guessed && effectiveChanges.group === undefined) updated.group = guessed;
        // Apply role-based buddy defaults too, unless the same bulk action
        // also explicitly set the buddy/cover toggles (then the explicit
        // choice wins).
        const bd = buddyDefaultsForRole(effectiveChanges.role);
        if (effectiveChanges.buddyCover === undefined) updated.buddyCover = bd.buddyCover;
        if (effectiveChanges.canProvideCover === undefined) updated.canProvideCover = bd.canProvideCover;
      }
      return updated;
    }));
    setSelectedIds(new Set());
  };

  // Assign a role to a specific set of clinician ids — used by the
  // QuickRoleWizard (role-by-role quick-fire pass). Same effect as setting
  // the role in the grid: applies the role, its derived group, and the
  // role's buddy-cover defaults. An optional opts.status lets the wizard's
  // "non-clinicians" step mark people administrative (which also takes them
  // out of buddy cover). Moving an administrative person onto a real
  // clinical role re-activates them. The save-diff effect persists it all.
  const assignRole = (ids, role, opts = {}) => {
    const idSet = new Set(ids);
    const makeAdmin = opts.status === 'administrative';
    setClinicians(prev => prev.map(c => {
      if (!idSet.has(c.id)) return c;
      const updated = { ...c, role };
      if (opts.status) {
        updated.status = opts.status;
      } else if (role && c.status === 'administrative') {
        // A clinical role was just assigned to an admin entry — bring them
        // back into the active clinician flow.
        updated.status = 'active';
      }
      const guessed = guessGroupFromRole(role);
      if (guessed) updated.group = guessed;
      const bd = buddyDefaultsForRole(role);
      updated.buddyCover = makeAdmin ? false : bd.buddyCover;
      updated.canProvideCover = makeAdmin ? false : bd.canProvideCover;
      return updated;
    }));
  };
  const toggleSelect = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const clearSelection = () => setSelectedIds(new Set());

  // ─── Derived: filtered + sorted rows ─────────────────────────────────
  // Sort priority:
  //   1. Rows needing attention first (so users see what to fix)
  //   2. Then by role, using ROLES array order (GP Partner, Associate
  //      Partner, Salaried GP, ... — practical seniority/group order
  //      already encoded in that constant). Unknown / custom roles
  //      go to the end so the structured roles cluster cleanly.
  //   3. Then alphabetically by name within each role.
  // Effect: GP Partners cluster, then Salaried GPs, then ANPs, then
  // Practice Nurses, etc. Makes bulk-edit (select all GP Partners →
  // turn buddy on) intuitive without needing a group filter.
  const filtered = useMemo(() => {
    let rows = clinicians;
    if (!showLeft) {
      rows = rows.filter(c => c.status !== 'left');
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter(c =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.initials || '').toLowerCase().includes(q) ||
        (c.role || '').toLowerCase().includes(q)
      );
    }
    const roleOrder = Object.fromEntries(ROLES.map((r, i) => [r, i]));
    return [...rows].sort((a, b) => {
      const aA = needsAttention(a) ? 0 : 1;
      const bA = needsAttention(b) ? 0 : 1;
      if (aA !== bA) return aA - bA;
      const aR = roleOrder[a.role] ?? 999;
      const bR = roleOrder[b.role] ?? 999;
      if (aR !== bR) return aR - bR;
      // Same role bucket — fall back to alphabetical
      const ar = (a.role || '').localeCompare(b.role || '');
      if (ar !== 0) return ar; // handles custom roles deterministically
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [clinicians, search, showLeft]);

  // Visible-rows-only "select all" — checking the header box selects
  // everything currently filtered, not hidden left/searched-out rows.
  const allFilteredSelected = filtered.length > 0 && filtered.every(c => selectedIds.has(c.id));
  const someFilteredSelected = filtered.some(c => selectedIds.has(c.id));
  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(prev => {
        const next = new Set(prev);
        filtered.forEach(c => next.delete(c.id));
        return next;
      });
    } else {
      setSelectedIds(prev => {
        const next = new Set(prev);
        filtered.forEach(c => next.add(c.id));
        return next;
      });
    }
  };

  const attentionCount = useMemo(() => clinicians.filter(c => c.status !== 'left' && needsAttention(c)).length, [clinicians]);
  const selectedCount = selectedIds.size;

  // ─── First-visit guided tour ─────────────────────────────────────────
  // Gentle coach-marks that walk a new owner through: run quick role setup
  // → sort the stragglers → check working days → confirm buddy toggles.
  // Shows once per browser per practice; "Skip tour" or finishing marks it
  // done. Non-blocking — clicks always pass through to the page.
  const quickRoleBtnRef = useRef(null);
  const workingGridBtnRef = useRef(null);
  const attnBannerRef = useRef(null);
  const buddyColRef = useRef(null);
  const [tourStep, setTourStep] = useState(null);
  const tourKey = `gpdash:clinicianTourDone:${practiceId}`;
  const tourInit = useRef(false);

  useEffect(() => {
    if (tourInit.current) return;
    tourInit.current = true;
    let alreadyDone = false;
    try { alreadyDone = localStorage.getItem(tourKey) === '1'; } catch {}
    if (alreadyDone) return;
    setTourStep(attentionCount > 0 ? 'quick' : 'days');
  }, [tourKey, attentionCount]);

  // Auto-advance the "sort the rest" step once everyone has a role.
  useEffect(() => {
    if (tourStep === 'sort' && attentionCount === 0) setTourStep('days');
  }, [tourStep, attentionCount]);

  // On the working-days step, advance to the buddy step only once the grid
  // has been opened AND closed again — so the buddy coach-mark doesn't try
  // to point at a column hidden behind the open grid modal.
  const daysGridOpenedRef = useRef(false);
  useEffect(() => {
    if (tourStep !== 'days') return;
    if (showWorkingGrid) daysGridOpenedRef.current = true;
    else if (daysGridOpenedRef.current) { daysGridOpenedRef.current = false; setTourStep('buddy'); }
  }, [tourStep, showWorkingGrid]);

  const finishTour = () => {
    try { localStorage.setItem(tourKey, '1'); } catch {}
    setTourStep(null);
  };

  const closeQuickRole = () => {
    setShowQuickRole(false);
    if (tourStep === 'quick') setTourStep(attentionCount > 0 ? 'sort' : 'days');
  };

  const TOUR_INDEX = { quick: 1, sort: 2, days: 3, buddy: 4 };
  const tourPrimary = {
    quick: { label: 'Start quick role setup', fn: () => setShowQuickRole(true) },
    sort:  null,
    days:  { label: 'Open working days', fn: () => setShowWorkingGrid(true) },
    buddy: { label: 'Finish', fn: finishTour },
  }[tourStep] || null;

  return (
    <div className="qst">
      <style>{QST_CSS}</style>

      {/* Search, people who left, the two helpers, and how the last save went. */}
      <div className="sl-r" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <input
          type="search" value={search} onChange={e => setSearch(e.target.value)}
          placeholder="Search by name, role or initials" aria-label="Search the team"
          style={{ ...FIELD, flex: '1 1 240px', width: 'auto' }}
        />
        <label className="sl-r" style={{ gap: 8, minHeight: 44, cursor: 'pointer', fontSize: 14 }}>
          <input type="checkbox" checked={showLeft} onChange={e => setShowLeft(e.target.checked)} style={CHECK} />
          Show people who left
        </label>
        <button type="button" ref={workingGridBtnRef} className="sl-btn" onClick={() => setShowWorkingGrid(true)}>Working days</button>
        <button type="button" ref={quickRoleBtnRef} className="sl-btn" onClick={() => setShowQuickRole(true)}>Quick role setup</button>
        <span style={{ marginLeft: 'auto' }}><SaveNote state={saveState} error={errorMsg} onRetry={doSave} /></span>
      </div>

      {attentionCount > 0 && selectedCount === 0 && (
        <div ref={attnBannerRef} className="sl-in" style={{ padding: '10px 14px', marginBottom: 12, borderColor: 'var(--sl-tight)', lineHeight: 1.5 }}>
          <b style={{ color: 'var(--sl-tight-fg)' }}>{plural(attentionCount, 'person needs', 'people need')} attention.</b>{' '}
          The rows marked Needs a role or Needs initials are missing one or the other.{' '}
          <button type="button" className="sl-link" style={{ fontSize: 14 }} onClick={() => setShowQuickRole(true)}>Sort roles quickly</button>
          , or tick several rows and use the bar below.
        </div>
      )}

      <BulkActionsBar
        count={selectedCount}
        onClear={clearSelection}
        onSetRole={(role) => bulkUpdate({ role })}
        onSetStatus={(status) => bulkUpdate({ status })}
        onSetBuddyCover={(buddyCover) => bulkUpdate({ buddyCover })}
        onSetCanCover={(canProvideCover) => bulkUpdate({ canProvideCover })}
        onSetWhosIn={(showWhosIn) => bulkUpdate({ showWhosIn })}
      />

      <div className="sl-in" style={{ overflowX: 'auto', background: 'transparent', position: 'relative' }}>
        <table className="sl-table" style={{ minWidth: 1040 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: 44, paddingLeft: 12 }}>
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  ref={el => { if (el) el.indeterminate = someFilteredSelected && !allFilteredSelected; }}
                  onChange={toggleSelectAllFiltered}
                  aria-label="Select everyone listed"
                  style={CHECK}
                />
              </th>
              <th scope="col" style={{ width: 210 }}>Name</th>
              <th scope="col" style={{ width: 86 }}>Initials</th>
              <th scope="col" style={{ width: 230 }}>Role</th>
              <th scope="col" style={{ width: 150 }}>Status</th>
              <th scope="col" style={{ width: 96 }} title="Their results need cover when they are away"><span ref={buddyColRef}>Buddy cover</span></th>
              <th scope="col" style={{ width: 96 }} title="Can be asked to cover a colleague who is away">Can cover</th>
              <th scope="col" style={{ width: 96 }} title="Listed on the Who is in board on Today">Who is in</th>
              <th scope="col" style={{ width: 80 }}><span className="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c, i) => {
              // A quiet heading whenever the role changes from the row above.
              // Skipped while searching, when the order can mix roles.
              const showRoleHeader = (
                !search.trim() &&
                (i === 0 || roleHeading(filtered[i - 1]) !== roleHeading(c))
              );
              return (
                <React.Fragment key={c.id}>
                  {showRoleHeader && (
                    <tr>
                      <th scope="colgroup" colSpan={9} className="sl-k" style={{ padding: '14px 12px 6px', background: 'var(--sl-hover)' }}>
                        {roleHeading(c) || 'No role yet'}
                      </th>
                    </tr>
                  )}
                  <Row
                    c={c}
                    needsAttn={c.status !== 'left' && needsAttention(c)}
                    selected={selectedIds.has(c.id)}
                    onToggleSelect={() => toggleSelect(c.id)}
                    onChange={(field, value) => updateField(c.id, field, value)}
                    onOpenPanel={() => setPanelClinicianId(c.id)}
                  />
                </React.Fragment>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="sl-d" style={{ padding: '36px 16px', textAlign: 'center' }}>
                  {clinicians.length === 0
                    ? 'Nobody on the team yet. People arrive with the first EMIS report upload on Today.'
                    : search.trim()
                      ? `Nobody matches "${search.trim()}". Clear the search to see everyone.`
                      : 'Everyone here has left. Tick Show people who left to see them.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="sl-d" style={{ fontSize: 13, margin: '10px 0 0', lineHeight: 1.5, maxWidth: '70ch' }}>
        Details opens a person's title, aliases, preferred buddies, preferred rooms and notes.
      </p>

      {showWorkingGrid && (
        <WorkingDaysGrid
          practiceId={practiceId}
          clinicians={clinicians}
          initialPatterns={initialPatterns || {}}
          onClose={() => setShowWorkingGrid(false)}
        />
      )}

      {showQuickRole && (
        <QuickRoleWizard
          clinicians={clinicians}
          onAssign={assignRole}
          onClose={closeQuickRole}
        />
      )}

      {tourStep && !showQuickRole && !showWorkingGrid && !panelClinicianId && (
        <ClinicianTour
          step={tourStep}
          targets={{ quick: quickRoleBtnRef, days: workingGridBtnRef, grid: attnBannerRef, buddy: buddyColRef }}
          stepIndex={TOUR_INDEX[tourStep]}
          totalSteps={4}
          primaryLabel={tourPrimary?.label}
          onPrimary={tourPrimary?.fn}
          onSkip={finishTour}
        />
      )}

      {/* The details drawer looks the person up by id, so it always shows
          the row as the table has it now. */}
      {panelClinicianId && (() => {
        const c = clinicians.find(x => x.id === panelClinicianId);
        if (!c) return null;
        const wp = (initialPatterns || {})[c.id] || null;
        return (
          <ClinicianDetailsPanel
            clinician={c}
            allClinicians={clinicians}
            workingPattern={wp}
            sites={sites || []}
            practiceId={practiceId}
            onClose={() => setPanelClinicianId(null)}
            onPatch={(next) => {
              // The drawer saves for itself; this only keeps the row and
              // the last-saved copy in step, so the table does not save
              // the same change a second time.
              setClinicians(prev => prev.map(x => x.id === next.id ? { ...x, ...next } : x));
              lastSavedRef.current = lastSavedRef.current.map(x => x.id === next.id ? { ...x, ...next } : x);
            }}
            onOpenWorkingGrid={() => setShowWorkingGrid(true)}
          />
        );
      })()}
    </div>
  );
}

const CHECK = { width: 18, height: 18, accentColor: '#6366f1', cursor: 'pointer', flex: 'none' };
// Row tints and the pinned name column. Below 720px the name scrolls with
// the rest: a pinned column would take half a phone's width.
const QST_CSS = `
.qst .sl-table td, .qst .sl-table th { padding: 6px 10px 6px 0; }
.qst .sl-table thead th { padding-top: 12px; padding-bottom: 10px; white-space: nowrap; }
.qst tr.qst-row { cursor: pointer; }
.qst tr.qst-row:hover > * { background-color: var(--sl-hover); }
.qst tr.qst-row[data-attn="true"] > * { background-color: var(--sl-tight-soft); }
.qst tr.qst-row[aria-selected="true"] > * { background-color: var(--sl-over-soft); }
.qst .qst-pin { position: sticky; left: 0; z-index: 1; background-color: var(--g-panel); background-clip: padding-box; }
.qst tr.qst-row:hover > .qst-pin { background-image: linear-gradient(var(--sl-hover), var(--sl-hover)); background-color: var(--g-panel); }
.qst tr.qst-row[data-attn="true"] > .qst-pin { background-image: linear-gradient(var(--sl-tight-soft), var(--sl-tight-soft)); background-color: var(--g-panel); }
.qst tr.qst-row[aria-selected="true"] > .qst-pin { background-image: linear-gradient(var(--sl-over-soft), var(--sl-over-soft)); background-color: var(--g-panel); }
.qst .qst-bulk[data-active="true"] { position: sticky; top: 8px; z-index: 3; box-shadow: 0 12px 24px -16px rgba(0,0,0,0.7); border-color: var(--sl-over); }
.qst [role="switch"]::before { content: ''; position: absolute; inset: -9px -3px; }
@media (max-width: 719px) { .qst .qst-pin { position: static; } .qst .qst-bulk[data-active="true"] { position: static; } }
@media (pointer: coarse) { .qst td input[type="text"], .qst td select, .qst .sl-btn-sm, .qst .qst-bulk select { min-height: 44px !important; } }
`;

// ─── Row ────────────────────────────────────────────────────────────────
function Row({ c, needsAttn, selected, onToggleSelect, onChange, onOpenPanel }) {
  const [localInitials, setLocalInitials] = useState(c.initials || '');
  useEffect(() => { setLocalInitials(c.initials || ''); }, [c.initials]);

  // A stored role that is really a title ("Mrs", left by an old import) is
  // not offered back as a custom role: the row asks for a real one instead.
  const showRoleAsCustom = c.role && !ROLES.includes(c.role) && !isPlaceholderOrTitle(c.role);
  const dropdownRole = isPlaceholderOrTitle(c.role) ? '' : c.role;
  const who = c.name || 'this person';
  const missing = !needsAttn ? null : isPlaceholderOrTitle(c.role) ? 'Needs a role' : 'Needs initials';

  // A click on the row that is not on a control opens the details drawer.
  const handleRowClick = (e) => {
    if (e.target.closest('input, select, button, label')) return;
    onOpenPanel?.();
  };

  return (
    <tr className="qst-row" onClick={handleRowClick} aria-selected={selected} data-attn={needsAttn && !selected ? 'true' : undefined}
      style={{ opacity: c.status === 'left' ? 0.65 : 1 }}>
      <td style={{ paddingLeft: 12 }}>
        <input type="checkbox" checked={selected} onChange={onToggleSelect} aria-label={`Select ${who}`} style={CHECK} />
      </td>
      <td className="qst-pin">
        <input type="text" value={c.name || ''} aria-label="Name" onChange={e => onChange('name', e.target.value)} style={FIELD_SM} />
        {missing && <span style={{ display: 'block', fontSize: 12, marginTop: 3, color: 'var(--sl-tight-fg)' }}>{missing}</span>}
      </td>
      <td>
        <input
          type="text" maxLength={4} value={localInitials} aria-label={`Initials for ${who}`}
          onChange={e => {
            const v = e.target.value.toUpperCase().slice(0, 4);
            setLocalInitials(v);
            onChange('initials', v);
          }}
          className="sl-m" style={{ ...FIELD_SM, textAlign: 'center', letterSpacing: '0.05em', padding: '0 4px' }}
        />
      </td>
      <td>
        <select value={dropdownRole || ''} aria-label={`Role for ${who}`} onChange={e => onChange('role', e.target.value)} style={FIELD_SM}>
          <option value="">Choose a role</option>
          {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
          {showRoleAsCustom && <option value={c.role}>{c.role} (custom)</option>}
        </select>
      </td>
      <td>
        <select value={c.status || 'active'} aria-label={`Status for ${who}`} onChange={e => onChange('status', e.target.value)} style={FIELD_SM}>
          {STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </td>
      <td>
        <Switch on={!!c.buddyCover} onChange={(v) => onChange('buddyCover', v)} label={`Buddy cover for ${who}`} />
      </td>
      <td>
        {/* Off and locked while they are outside buddy cover: someone who is
            not in it cannot cover for it. */}
        <Switch on={!!c.buddyCover && c.canProvideCover !== false} onChange={(v) => onChange('canProvideCover', v)}
          label={`${who} can cover others`} disabled={!c.buddyCover}
          title={c.buddyCover ? undefined : 'Switch Buddy cover on first'} />
      </td>
      <td>
        <Switch on={c.showWhosIn !== false} onChange={(v) => onChange('showWhosIn', v)} label={`Show ${who} on Who is in`} />
      </td>
      <td style={{ paddingRight: 12, textAlign: 'right' }}>
        <button type="button" className="sl-btn sl-btn-sm" onClick={onOpenPanel} aria-label={`Details for ${who}`}>Details</button>
      </td>
    </tr>
  );
}

// ─── Bulk actions bar ──────────────────────────────────────────────────
// Always drawn, so what it can do is visible before anything is ticked.
// Group is not offered: it follows from the role.
function BulkActionsBar({ count, onClear, onSetRole, onSetStatus, onSetBuddyCover, onSetCanCover, onSetWhosIn }) {
  const active = count > 0;
  const pair = (label, fn) => (
    <span role="group" aria-label={label} className="sl-r" style={{ gap: 4 }}>
      <span className="sl-d" style={{ fontSize: 13 }}>{label}</span>
      <button type="button" className="sl-btn sl-btn-sm" disabled={!active} onClick={() => fn(true)} aria-label={`${label} on for the people ticked`}>On</button>
      <button type="button" className="sl-btn sl-btn-sm" disabled={!active} onClick={() => fn(false)} aria-label={`${label} off for the people ticked`}>Off</button>
    </span>
  );
  return (
    <div role="toolbar" aria-label="Change the people ticked" className="sl-in qst-bulk" data-active={active}
      style={{ padding: '8px 12px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: '8px 14px', flexWrap: 'wrap', background: 'var(--g-tile)' }}>
      <span aria-live="polite" style={{ fontSize: 14, fontWeight: active ? 600 : 400, color: active ? 'var(--g-text-max)' : 'var(--g-text-mid)', minWidth: 150 }}>
        {active ? `${count} ticked` : 'Tick rows to change several at once'}
      </span>
      <BulkSelect label="Set role" onChange={onSetRole} disabled={!active}>
        {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
      </BulkSelect>
      <BulkSelect label="Set status" onChange={onSetStatus} disabled={!active}>
        {STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
      </BulkSelect>
      {pair('Buddy cover', onSetBuddyCover)}
      {pair('Can cover', onSetCanCover)}
      {pair('Who is in', onSetWhosIn)}
      {active && <button type="button" className="sl-link" style={{ marginLeft: 'auto' }} onClick={onClear}>Clear the ticks</button>}
    </div>
  );
}

function BulkSelect({ label, onChange, children, disabled }) {
  return (
    <select
      defaultValue="" disabled={disabled} aria-label={`${label} for the people ticked`}
      onChange={(e) => {
        if (!e.target.value) return;
        onChange(e.target.value);
        // Back to the prompt, so the same action can be used again.
        e.target.value = '';
      }}
      style={{ ...FIELD_SM, width: 'auto', minHeight: 34, opacity: disabled ? 0.45 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }}
    >
      <option value="">{label}</option>
      {children}
    </select>
  );
}
