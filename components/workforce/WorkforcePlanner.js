'use client';
// components/workforce/WorkforcePlanner.js
//
// Workforce planner — interactive session allocator.
//
//   • Drag clinicians across a Mon–Fri × AM/PM grid (mouse or touch).
//   • Activities sit at the top of each cell (Style 3 cards); each has a
//     duration (½ / 1 session / full day) and can repeat every week or on
//     alternate weeks (A / B). Click one to edit.
//   • Option-C session summary: three metric cards (working / general /
//     demand) relatively shaded across the week, plus a ratio-coloured footer.
//   • Clinicians popout doubles as a bench (drag on/off the grid), a session
//     tally, a working-days viewer, and staff add/remove (planner-only
//     overlay that never touches the live records, with a divergence note).
//   • Editable ratio thresholds + role filter in Settings.
//   • Totals strip under the grid. Everything auto-saves.
//
// Page layout (Slate): the top row with Scenarios and Planner settings; four
// figures; "Normal week" (a tile per session, coloured against demand) beside
// the design check; then the board itself, "Who works when".

import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { SaveStatus, confirmDialog } from '@/components/ui';
import { createClient } from '@/utils/supabase/client';
import { canEditPracticeData } from '@/lib/permissions';
import {
  buildContracted, cloneAllocation, pruneAllocation, detectAnomalies,
  allocatedCount, contractedCount, isIncluded, rolesInTeam, typicalWeekdayDemand,
  activityFraction, activityHitsSession, activityInWeek,
  WF_DAYS, WF_DAY_NAMES, WF_SESSIONS, cellKey,
} from '@/lib/workforce';
import RotaDesignPanel from '@/components/workforce/RotaDesignPanel';
import NormalWeek from '@/components/workforce/planner/NormalWeek';
import { Dialog, Popout, MiniWeek, Choice, NumRow, AddStaffDialog, IconButton, CloseIcon, fieldStyle } from '@/components/workforce/planner/parts';
import { PageTop, Panel, Stat, StatRow, Chip as SlChip } from '@/components/ui/slate';
import { ACTIVITY_KINDS, designFindings, DEFAULT_APPTS_PER_SESSION } from '@/lib/rota-design';

const SESSION_LABEL = { am: 'AM', pm: 'PM' };
const DEFAULT_THRESHOLDS = { over: 12, tight: 20, short: 28, apptsPerSession: 14 };
const ANOM_LABEL = { off_contract: 'on the board but not contracted for the session', missing: 'contracted for the session but not on the board' };
// Identifies one chip on the board (or the bench) while it is being dragged.
const dragKey = (i) => `${i.clinId}|${i.fromDay || ''}|${i.fromSession || ''}|${i.fromActivityId || ''}`;

// One entry per band. `state` names the Slate tile; the fill, tint and ink
// are that state's tokens, so both themes follow.
const band = (state, label) => ({ state, label, solid: `var(--sl-${state})`, tint: `var(--sl-${state}-soft)`, text: `var(--sl-${state}-fg)` });
const RC = {
  blue:  band('over', 'Overstaffed'),
  green: band('ok', 'Good'),
  amber: band('tight', 'Tight'),
  red:   band('short', 'Short'),
};
function ratioColour(general, demandHalf, th) {
  if (general <= 0) return RC.red;
  const r = demandHalf / general;
  if (r < th.over) return RC.blue;
  if (r <= th.tight) return RC.green;
  if (r <= th.short) return RC.amber;
  return RC.red;
}
// Relative shade across the week: t=0 is the short colour, 0.5 tight, 1 ok,
// blended between the state tokens so both themes follow.
function scaleTint(t) {
  if (t == null || Number.isNaN(t)) return 'var(--sl-mute-soft)';
  const lt = Math.round((t <= 0.5 ? t / 0.5 : (t - 0.5) / 0.5) * 100);
  const hue = t <= 0.5 ? `color-mix(in srgb, var(--sl-tight) ${lt}%, var(--sl-short))` : `color-mix(in srgb, var(--sl-ok) ${lt}%, var(--sl-tight))`;
  return `color-mix(in srgb, ${hue} 34%, transparent)`;
}
function initials(name) {
  if (!name) return '??';
  const p = String(name).replace(/\(.*?\)/g, '').trim().split(/\s+/);
  return (p.length === 1 ? p[0].slice(0, 2) : p[0][0] + p[p.length - 1][0]).toUpperCase();
}
function patternEmpty(pat) {
  for (const d of WF_DAYS) for (const s of WF_SESSIONS) if (pat?.[d]?.[s] === 'in') return false;
  return true;
}
const fmt = (n) => (Number.isInteger(n) ? `${n}` : n.toFixed(1));
const CURRENT_ID = 'sc_current';
const COMMON_ROLES = ['GP', 'GP Partner', 'Salaried GP', 'GP Registrar', 'ANP', 'Nurse', 'Practice Nurse', 'Pharmacist', 'Paramedic', 'Physician Associate', 'HCA', 'Other'];
function normalizeActivities(arr) {
  return (Array.isArray(arr) ? arr : []).map(a => ({ assignedClinicianId: null, ...a, week: a.week || 'all', duration: a.duration || 'one', kind: a.kind || (/(duty|triage)/i.test(a.label || '') ? 'duty' : 'other') }));
}
function healAlloc(alloc, acts) {
  for (const a of acts || []) {
    if (!a.assignedClinicianId) continue;
    const occ = a.duration === 'fullday' ? ['am', 'pm'] : [a.session];
    for (const s of occ) if (alloc?.[a.day] && !alloc[a.day][s].includes(a.assignedClinicianId)) alloc[a.day][s].push(a.assignedClinicianId);
  }
  return alloc;
}
// Count every clinician-session placed on the grid (a full-day activity person counts in both
// AM and PM since they occupy both), excluding any removed/invalid ids. Activity assignees are
// included because they sit in the allocation like anyone else.
function totalSessions(data, realClinicians) {
  if (!data?.allocation) return 0;
  const removed = new Set(data.removedIds || []);
  const validReal = new Set(realClinicians.filter(c => !removed.has(c.id)).map(c => c.id));
  const added = new Set((data.addedStaff || []).map(a => a.id));
  const ok = (id) => validReal.has(id) || added.has(id);
  let n = 0;
  for (const day of WF_DAYS) for (const s of WF_SESSIONS) n += (data.allocation?.[day]?.[s] || []).filter(ok).length;
  return n;
}

export default function WorkforcePlanner({ data, toast }) {
  const supabase = useMemo(() => createClient(), []);
  const v4 = data?._v4 || {};
  const practiceId = v4.practiceId;
  const canEdit = canEditPracticeData(data);
  const listSize = v4.practiceListSize;
  const demandSettings = v4.demandSettings;

  const realClinicians = useMemo(() => {
    const raw = data?.clinicians;
    const arr = Array.isArray(raw) ? raw : (raw ? Object.values(raw) : []);
    return arr.filter(c => c && c.status !== 'left');
  }, [data?.clinicians]);

  const [patternById, setPatternById] = useState(null);
  const [includedRoles, setIncludedRoles] = useState(null);
  const [allocation, setAllocation] = useState(null);
  const [activities, setActivities] = useState([]);
  const [addedStaff, setAddedStaff] = useState([]);
  const [removedIds, setRemovedIds] = useState([]);
  const [contractOverrides, setContractOverrides] = useState({});
  const [thresholds, setThresholds] = useState(DEFAULT_THRESHOLDS);
  const [holidayAllowance, setHolidayAllowance] = useState(2);
  const [holidayOn, setHolidayOn] = useState(false);
  const [dutyCapableIds, setDutyCapableIds] = useState([]);
  const [viewWeek, setViewWeek] = useState('a');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState('saved');
  const [panel, setPanel] = useState({ clinicians: false, anomalies: false, settings: false, scenarios: false, audit: false });
  const [auditLog, setAuditLog] = useState([]);
  const [scenarios, setScenarios] = useState([]);
  const [activeScenarioId, setActiveScenarioId] = useState(CURRENT_ID);
  const [scenarioName, setScenarioName] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [expandedClin, setExpandedClin] = useState(null);

  const demand = useMemo(() => typicalWeekdayDemand(demandSettings, listSize), [demandSettings, listSize]);

  // Effective roster = (real − removed) + added.
  const effClinicians = useMemo(() => {
    const removed = new Set(removedIds);
    const real = realClinicians.filter(c => !removed.has(c.id));
    return [...real, ...addedStaff.map(a => ({ ...a, _added: true }))];
  }, [realClinicians, removedIds, addedStaff]);
  const byId = useMemo(() => { const m = {}; for (const c of effClinicians) m[c.id] = c; return m; }, [effClinicians]);
  const byIdRef = useRef({}); byIdRef.current = byId;
  const realRef = useRef([]); realRef.current = realClinicians;
  // Falls back to the full register so someone marked as leaving still has a name.
  const nameOf = useCallback((id) => byIdRef.current[id]?.name || realRef.current.find(c => c.id === id)?.name || 'Someone', []);
  const logAction = useCallback((text) => { if (text) setAuditLog(prev => [...prev, { t: Date.now(), text }].slice(-300)); }, []);
  const effPattern = useMemo(() => {
    const m = {};
    for (const c of realClinicians) m[c.id] = contractOverrides[c.id] || patternById?.[c.id] || {};
    for (const a of addedStaff) m[a.id] = a.pattern || {};
    return m;
  }, [patternById, addedStaff, contractOverrides, realClinicians]);
  const additiveIds = useMemo(() => new Set(addedStaff.filter(a => patternEmpty(a.pattern)).map(a => a.id)), [addedStaff]);
  const allRoles = useMemo(() => rolesInTeam(effClinicians), [effClinicians]);

  // ─── Load ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!practiceId) { setError('No practice selected.'); setLoading(false); return; }
    let cancelled = false;
    (async () => {
      setLoading(true); setError('');
      const res = await supabase.from('working_patterns')
        .select('clinician_id, pattern, clinicians!inner(practice_id)')
        .eq('clinicians.practice_id', practiceId).is('effective_to', null);
      if (cancelled) return;
      if (res.error) { setError(`working patterns could not be read (${res.error.message})`); setLoading(false); return; }
      const pat = {}; for (const r of res.data || []) pat[r.clinician_id] = r.pattern || {};
      setPatternById(pat); setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [practiceId, supabase]);

  const initRef = useRef(false);
  useEffect(() => {
    if (initRef.current || !patternById || realClinicians.length === 0) return;
    initRef.current = true;
    (async () => {
      const { data: row, error: wfError } = await supabase.from('practice_settings').select('workforce').eq('practice_id', practiceId).maybeSingle();
      // Never start from a blank plan because the saved one failed to load:
      // the first edit would then save over it.
      if (wfError) { initRef.current = false; setError(`the saved plan could not be read (${wfError.message})`); return; }
      const wf = row?.workforce || {};

      // Build the data shape for one scenario from raw fields, healing + defaulting.
      const shape = (src) => {
        const overrides = (src.contractOverrides && typeof src.contractOverrides === 'object') ? src.contractOverrides : {};
        const added = Array.isArray(src.addedStaff) ? src.addedStaff : [];
        const removed = Array.isArray(src.removedIds) ? src.removedIds : [];
        const acts = normalizeActivities(src.activities);
        const eff = {}; for (const c of realClinicians) eff[c.id] = overrides[c.id] || patternById[c.id] || {}; for (const a of added) eff[a.id] = a.pattern || {};
        const effClin = [...realClinicians.filter(c => !removed.includes(c.id)), ...added];
        const vIds = [...effClin.map(c => c.id)];
        const alloc = src.allocation ? pruneAllocation(src.allocation, vIds) : buildContracted(effClin, eff);
        return { allocation: healAlloc(alloc, acts), activities: acts, contractOverrides: overrides, addedStaff: added, removedIds: removed, includedRoles: Array.isArray(src.includedRoles) ? src.includedRoles : null, thresholds: { ...DEFAULT_THRESHOLDS, ...(src.thresholds || {}) }, holidayAllowance: Number.isFinite(src.holidayAllowance) ? src.holidayAllowance : 2, auditLog: Array.isArray(src.auditLog) ? src.auditLog : [] };
      };

      let list = [];
      const rawScenarios = Array.isArray(wf.scenarios) ? wf.scenarios : [];
      const hasNewShape = rawScenarios.some(s => s && s.pinned);
      if (hasNewShape) {
        // Already migrated: normalise each scenario's data through shape().
        list = rawScenarios.map(s => ({ id: s.id, name: s.name, pinned: !!s.pinned, data: shape(s.data || {}) }));
        if (!list.some(s => s.pinned)) list.unshift({ id: CURRENT_ID, name: 'Current', pinned: true, data: shape(wf) });
      } else {
        // Legacy: top-level fields are the Current plan; old scenarios (if any) become alternates.
        list = [{ id: CURRENT_ID, name: 'Current', pinned: true, data: shape(wf) }];
        for (const s of rawScenarios) if (s && s.data) list.push({ id: s.id || `sc_${Math.random().toString(36).slice(2, 8)}`, name: s.name || 'Scenario', pinned: false, data: shape(s.data) });
      }

      // Seed a starting audit entry where a scenario has none, so the log always begins with its origin.
      for (const s of list) {
        if (!Array.isArray(s.data.auditLog) || s.data.auditLog.length === 0) {
          s.data.auditLog = [{ t: Date.now(), text: s.pinned ? 'Started from your live working patterns' : 'Starting point' }];
        }
      }

      const current = list.find(s => s.pinned) || list[0];
      setScenarios(list);
      setActiveScenarioId(current.id);
      setDutyCapableIds(Array.isArray(wf.dutyCapableIds) ? wf.dutyCapableIds : []);
      const d = current.data;
      setAllocation(d.allocation); setActivities(d.activities); setContractOverrides(d.contractOverrides);
      setAddedStaff(d.addedStaff); setRemovedIds(d.removedIds); setIncludedRoles(d.includedRoles); setThresholds(d.thresholds); setHolidayAllowance(d.holidayAllowance ?? 2); setAuditLog(d.auditLog || []);
    })();
  }, [patternById, realClinicians, practiceId, supabase]);

  // ─── Auto-save ─────────────────────────────────────────────────────
  const markDirty = useCallback(() => { setDirty(true); if (canEdit) setSaveState('saving'); }, [canEdit]);
  const snapshotWorking = useCallback(() => ({
    allocation: cloneAllocation(allocation), activities: JSON.parse(JSON.stringify(activities)),
    contractOverrides: JSON.parse(JSON.stringify(contractOverrides)), addedStaff: JSON.parse(JSON.stringify(addedStaff)),
    removedIds: [...removedIds], includedRoles: includedRoles ? [...includedRoles] : null, thresholds: { ...thresholds }, holidayAllowance, auditLog: [...auditLog],
  }), [allocation, activities, contractOverrides, addedStaff, removedIds, includedRoles, thresholds, holidayAllowance, auditLog]);
  const save = useCallback(async () => {
    if (!practiceId || !allocation) return;
    // Only managers can write practice settings. Anyone else can still try
    // things out; the page says the changes are not kept.
    if (!canEdit) { setDirty(false); return; }
    const merged = scenarios.map(s => s.id === activeScenarioId ? { ...s, data: snapshotWorking() } : s);
    const blob = { scenarios: merged, activeScenarioId, dutyCapableIds };
    const { error: err } = await supabase.from('practice_settings').upsert({ practice_id: practiceId, workforce: blob }, { onConflict: 'practice_id' });
    if (err) { setSaveState('error'); toast?.(`The plan was not saved: ${err.message}`, 'error'); return; }
    setSaveState('saved'); setDirty(false);
  }, [practiceId, allocation, scenarios, activeScenarioId, dutyCapableIds, snapshotWorking, supabase, toast, canEdit]);
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => save(), 700);
    return () => clearTimeout(t);
  }, [dirty, allocation, activities, addedStaff, removedIds, thresholds, contractOverrides, includedRoles, holidayAllowance, dutyCapableIds, auditLog, scenarios, activeScenarioId, save]);

  // ─── Mutators ──────────────────────────────────────────────────────
  const moveToCell = useCallback((info, toDay, toSession) => {
    const { clinId, fromDay, fromSession, fromActivityId } = info;
    setAllocation(prev => {
      const next = cloneAllocation(prev);
      if (fromDay) next[fromDay][fromSession] = next[fromDay][fromSession].filter(id => id !== clinId);
      if (!next[toDay][toSession].includes(clinId)) next[toDay][toSession].push(clinId);
      return next;
    });
    if (fromActivityId) setActivities(prev => prev.map(a => a.id === fromActivityId ? { ...a, assignedClinicianId: null } : a));
    logAction(`Moved ${nameOf(clinId)} to ${WF_DAY_NAMES[toDay].slice(0, 3)} ${SESSION_LABEL[toSession]}`);
    markDirty();
  }, [logAction, nameOf, markDirty]);
  const benchClinician = useCallback((info) => {
    const { clinId, fromDay, fromSession, fromActivityId } = info;
    if (fromDay) setAllocation(prev => { const next = cloneAllocation(prev); next[fromDay][fromSession] = next[fromDay][fromSession].filter(id => id !== clinId); return next; });
    if (fromActivityId) setActivities(prev => prev.map(a => a.id === fromActivityId ? { ...a, assignedClinicianId: null } : a));
    if (fromDay) logAction(`Took ${nameOf(clinId)} off ${WF_DAY_NAMES[fromDay].slice(0, 3)} ${SESSION_LABEL[fromSession]}`);
    markDirty();
  }, [logAction, nameOf, markDirty]);
  const assignToActivity = useCallback((info, activity) => {
    const { clinId, fromDay, fromSession, fromActivityId } = info;
    const occupies = activity.duration === 'fullday' ? ['am', 'pm'] : [activity.session];
    setAllocation(prev => {
      const next = cloneAllocation(prev);
      // Only pull them out of the source cell if it isn't one of the cells this activity occupies.
      if (fromDay && !(fromDay === activity.day && occupies.includes(fromSession))) next[fromDay][fromSession] = next[fromDay][fromSession].filter(id => id !== clinId);
      for (const s of occupies) if (!next[activity.day][s].includes(clinId)) next[activity.day][s].push(clinId);
      return next;
    });
    setActivities(prev => prev.map(a => a.id === activity.id ? { ...a, assignedClinicianId: clinId } : (a.id === fromActivityId ? { ...a, assignedClinicianId: null } : a)));
    logAction(`Assigned ${nameOf(clinId)} to ${activity.label || 'an activity'} (${WF_DAY_NAMES[activity.day].slice(0, 3)} ${SESSION_LABEL[activity.session]})`);
    markDirty();
  }, [logAction, nameOf, markDirty]);

  const addActivity = (day, session) => {
    const id = `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setActivities(prev => [...prev, { id, day, session, label: '', duration: 'one', week: 'all', kind: 'other', assignedClinicianId: null }]);
    setEditingId(id); markDirty();
  };
  const updateActivity = (id, patch) => { setActivities(prev => prev.map(a => a.id === id ? { ...a, ...patch } : a)); markDirty(); };
  const deleteActivity = (id) => { const a = activities.find(x => x.id === id); setActivities(prev => prev.filter(a => a.id !== id)); setEditingId(null); logAction(`Removed activity "${a?.label || 'Activity'}"`); markDirty(); };

  const toggleRole = (role) => { setIncludedRoles(prev => { const base = prev == null ? [...allRoles] : [...prev]; const i = base.indexOf(role); if (i >= 0) base.splice(i, 1); else base.push(role); return base; }); markDirty(); };
  const setThreshold = (k, v) => { setThresholds(prev => ({ ...prev, [k]: Math.max(0, parseFloat(v) || 0) })); markDirty(); };
  const resetToContract = async () => {
    if (!(await confirmDialog({ title: `Reset ${activeName} to your working patterns?`, message: 'Everyone goes back to the sessions in their live working pattern. Moves made on the board and edited contracts in this scenario are lost. Activities, added people and people marked as leaving stay.', confirmLabel: 'Reset', danger: true }))) return;
    const live = realClinicians.filter(c => !removedIds.includes(c.id));
    const eff = {};
    for (const c of live) eff[c.id] = patternById?.[c.id] || {};
    for (const a of addedStaff) eff[a.id] = a.pattern || {};
    setContractOverrides({});
    setAllocation(buildContracted([...live, ...addedStaff], eff));
    logAction('Reset the plan and contracts back to your working patterns');
    markDirty(); toast?.('Reset to your working patterns', 'success');
  };

  // Contract editing (planner-only overlay; never touches working_patterns).
  const togglePattern = (id, day, session) => {
    const c = byId[id]; const isAdded = !!c?._added;
    const cur = effPattern[id] || {};
    const nextVal = cur?.[day]?.[session] === 'in' ? 'off' : 'in';
    const nextPat = { ...cur, [day]: { ...(cur[day] || { am: 'off', pm: 'off' }), [session]: nextVal } };
    if (isAdded) setAddedStaff(prev => prev.map(a => a.id === id ? { ...a, pattern: nextPat } : a));
    else setContractOverrides(prev => ({ ...prev, [id]: nextPat }));
    // Keep the allocation in step with the contract edit: ticking a session on rosters them
    // there, ticking it off takes them out of that session entirely (and off the counts).
    setAllocation(prev => {
      const next = cloneAllocation(prev);
      if (nextVal === 'in') { if (!next[day][session].includes(id)) next[day][session].push(id); }
      else next[day][session] = next[day][session].filter(x => x !== id);
      return next;
    });
    if (nextVal === 'off') setActivities(prev => prev.map(a => (a.day === day && a.assignedClinicianId === id && (a.duration === 'fullday' || a.session === session)) ? { ...a, assignedClinicianId: null } : a));
    logAction(`${nextVal === 'in' ? 'Added' : 'Removed'} ${nameOf(id)} contract ${WF_DAY_NAMES[day].slice(0, 3)} ${SESSION_LABEL[session]}`);
    markDirty();
  };
  const allocatedPattern = (id) => {
    const p = {};
    for (const d of WF_DAYS) p[d] = { am: (allocation?.[d]?.am || []).includes(id) ? 'in' : 'off', pm: (allocation?.[d]?.pm || []).includes(id) ? 'in' : 'off' };
    return p;
  };
  const acceptAllocAsContract = (id) => {
    const pat = allocatedPattern(id); const c = byId[id];
    if (c?._added) setAddedStaff(prev => prev.map(a => a.id === id ? { ...a, pattern: pat } : a));
    else setContractOverrides(prev => ({ ...prev, [id]: pat }));
    logAction(`Set ${nameOf(id)} contract to their current allocation`); markDirty();
  };
  const resetContractToEmis = (id) => {
    const c = byId[id];
    if (c?._added) setAddedStaff(prev => prev.map(a => a.id === id ? { ...a, pattern: {} } : a));
    else setContractOverrides(prev => { const n = { ...prev }; delete n[id]; return n; });
    logAction(`Reset ${nameOf(id)} contract to their working pattern`); markDirty();
  };
  const acceptAllAsContract = async () => {
    if (!(await confirmDialog({ title: 'Accept the whole plan as the contract?', message: 'Every person\'s contract in this scenario is replaced by the sessions they are placed in on the board now. Live working patterns are not touched.', confirmLabel: 'Accept plan' }))) return;
    const ov = {}; const addPat = {};
    for (const c of effClinicians) { if (c._added) addPat[c.id] = allocatedPattern(c.id); else ov[c.id] = allocatedPattern(c.id); }
    setContractOverrides(ov);
    setAddedStaff(prev => prev.map(a => ({ ...a, pattern: addPat[a.id] || a.pattern })));
    logAction('Accepted the whole plan as the contract'); markDirty(); toast?.('Current plan accepted as the contract', 'success');
  };
  const resetAllContractsToEmis = async () => {
    const n = Object.keys(contractOverrides).length;
    if (!(await confirmDialog({ title: 'Reset all contracts to working patterns?', message: `${n} edited contract${n === 1 ? '' : 's'} in this scenario will go back to the live working pattern. Where people sit on the board does not change.`, confirmLabel: 'Reset contracts', danger: true }))) return;
    setContractOverrides({}); logAction('Reset all contracts to working patterns'); markDirty(); toast?.('Contracts reset to working patterns', 'success');
  };
  const contractEdited = (id) => byId[id]?._added ? false : !!contractOverrides[id];
  const dutySet = useMemo(() => new Set(dutyCapableIds), [dutyCapableIds]);
  const toggleDuty = (id) => { setDutyCapableIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]); markDirty(); };

  // ─── Scenarios (Current is pinned; one scenario is always active) ──
  const activeScenario = scenarios.find(s => s.id === activeScenarioId) || scenarios.find(s => s.pinned) || scenarios[0];
  const activeName = activeScenario?.name || 'Current';
  const loadData = (d) => {
    setAllocation(healAlloc(cloneAllocation(d.allocation), d.activities)); setActivities(normalizeActivities(d.activities));
    setContractOverrides(d.contractOverrides || {}); setAddedStaff(d.addedStaff || []); setRemovedIds(d.removedIds || []);
    setIncludedRoles(d.includedRoles ?? null); setThresholds({ ...DEFAULT_THRESHOLDS, ...(d.thresholds || {}) }); setHolidayAllowance(d.holidayAllowance ?? 2); setAuditLog(Array.isArray(d.auditLog) ? d.auditLog : []);
  };
  const saveAsNewScenario = () => {
    const name = scenarioName.trim(); if (!name) return;
    const id = `sc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const snap = { ...snapshotWorking(), auditLog: [{ t: Date.now(), text: `Started as a copy of ${activeName}` }] };
    // Freeze the working state into the current active scenario, add the new one, and switch to it.
    setScenarios(prev => prev.map(s => s.id === activeScenarioId ? { ...s, data: snapshotWorking() } : s).concat([{ id, name, pinned: false, data: snap }]));
    setActiveScenarioId(id); setAuditLog(snap.auditLog); setScenarioName(''); markDirty();
    toast?.(`Saved "${name}". You are now editing it; ${activeName} is untouched.`, 'success');
  };
  const switchScenario = (id) => {
    if (id === activeScenarioId) return;
    const target = scenarios.find(s => s.id === id); if (!target) return;
    setScenarios(prev => prev.map(s => s.id === activeScenarioId ? { ...s, data: snapshotWorking() } : s));
    setActiveScenarioId(id); loadData(target.data); markDirty();
    toast?.(`Now editing "${target.name}"`, 'success');
  };
  const deleteScenario = async (id) => {
    const sc = scenarios.find(s => s.id === id); if (!sc || sc.pinned) return;
    if (!(await confirmDialog({ title: `Delete the scenario "${sc.name}"?`, message: `Its board, activities, contracts and audit trail are deleted. This cannot be undone.${id === activeScenarioId ? ' You will go back to Current.' : ''}`, confirmLabel: 'Delete scenario', danger: true }))) return;
    setScenarios(prev => prev.filter(s => s.id !== id));
    if (id === activeScenarioId) { const cur = scenarios.find(s => s.pinned); if (cur) { setActiveScenarioId(cur.id); loadData(cur.data); } }
    markDirty();
  };

  const addStaff = (name, role, pattern) => {
    const id = `wf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setAddedStaff(prev => [...prev, { id, name, role, pattern }]);
    setAllocation(prev => {
      const next = cloneAllocation(prev);
      for (const d of WF_DAYS) for (const s of WF_SESSIONS) if (pattern?.[d]?.[s] === 'in') next[d][s].push(id);
      return next;
    });
    // If a role filter is active and does not include this role, the new person would be hidden — keep them visible.
    setIncludedRoles(prev => (prev && !prev.includes(role)) ? [...prev, role] : prev);
    markDirty(); setAddOpen(false); logAction(`Added ${name} (${role})`);
  };
  const removeReal = (id) => { logAction(`Marked ${nameOf(id)} as leaving`); setRemovedIds(prev => [...new Set([...prev, id])]); markDirty(); };
  const restoreReal = (id) => { logAction(`Restored ${nameOf(id)}`); setRemovedIds(prev => prev.filter(x => x !== id)); markDirty(); };
  const deleteAdded = async (id) => {
    if (!(await confirmDialog({ title: `Delete ${nameOf(id)} from the plan?`, message: 'They were added in the planner only. They come off the board and off any activity they hold.', confirmLabel: 'Delete', danger: true }))) return;
    logAction(`Deleted ${nameOf(id)}`);
    setAddedStaff(prev => prev.filter(a => a.id !== id));
    setAllocation(prev => { const next = cloneAllocation(prev); for (const d of WF_DAYS) for (const s of WF_SESSIONS) next[d][s] = next[d][s].filter(x => x !== id); return next; });
    setActivities(prev => prev.map(a => a.assignedClinicianId === id ? { ...a, assignedClinicianId: null } : a));
    markDirty();
  };

  // ─── Pointer drag (mouse + touch) ──────────────────────────────────
  const dragData = useRef(null);
  const [ghost, setGhost] = useState(null);
  const [overKey, setOverKey] = useState(null);
  // A drag starts on the first real movement, so a click or tap on a name
  // moves nothing. Names carry touch-action: none, so a finger drags them
  // rather than scrolling the page.
  const startDrag = (info) => (e) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    const name = byId[info.clinId]?.name || '';
    let active = false;
    const lift = (x, y) => { active = true; dragData.current = info; setGhost({ x, y, name, key: dragKey(info) }); };
    const cleanup = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    const reset = () => { dragData.current = null; setGhost(null); setOverKey(null); };
    function move(ev) {
      const x = ev.clientX, y = ev.clientY;
      if (!active) {
        if (Math.hypot(x - sx, y - sy) < 4) return;
        lift(x, y);
      }
      setGhost({ x, y, name, key: dragKey(info) });
      const el = document.elementFromPoint(x, y);
      const drop = el && el.closest && el.closest('[data-drop]');
      setOverKey(drop ? drop.getAttribute('data-drop') : null);
      if (ev.cancelable) ev.preventDefault();
    }
    function cancel() { cleanup(); reset(); }
    function up(ev) {
      cleanup();
      if (!active) return;
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const drop = el && el.closest && el.closest('[data-drop]');
      const target = drop ? drop.getAttribute('data-drop') : null;
      const info2 = dragData.current; reset();
      if (!info2 || !target) return;
      if (target === 'bench') { if (info2.fromDay) benchClinician(info2); }
      else if (target.startsWith('cell:')) {
        const [, d, s] = target.split(':');
        // Dropped back where it came from: nothing to move.
        if (d === info2.fromDay && s === info2.fromSession && !info2.fromActivityId) return;
        moveToCell(info2, d, s);
      } else if (target.startsWith('act:')) {
        const a = activities.find(x => x.id === target.slice(4));
        if (a && a.id !== info2.fromActivityId) assignToActivity(info2, a);
      }
    }
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  // ─── Per-cell model ────────────────────────────────────────────────
  const includedEffIds = useMemo(() => new Set(effClinicians.filter(c => isIncluded(c, includedRoles)).map(c => c.id)), [effClinicians, includedRoles]);
  const grid = useMemo(() => {
    const g = {};
    if (!allocation) return g;
    for (const day of WF_DAYS) {
      g[day] = {};
      for (const s of WF_SESSIONS) {
        const allIds = (allocation[day][s] || []).filter(id => includedEffIds.has(id));
        const acts = activities.filter(a => a.day === day && activityInWeek(a, viewWeek) && activityHitsSession(a, s));
        const consumed = {};
        for (const a of acts) if (a.assignedClinicianId) consumed[a.assignedClinicianId] = (consumed[a.assignedClinicianId] || 0) + activityFraction(a);
        const assignedSet = new Set(acts.map(a => a.assignedClinicianId).filter(Boolean));
        const general = allIds.reduce((sum, id) => sum + Math.max(0, 1 - Math.min(1, consumed[id] || 0)), 0);
        const freeIds = allIds.filter(id => !assignedSet.has(id) || (consumed[id] || 0) < 1);
        const demandHalf = Math.round((demand[day] || 0) / 2);
        const cut = holidayOn ? holidayAllowance : 0;
        const working = Math.max(0, allIds.length - cut);
        const generalAdj = Math.max(0, general - cut);
        const duty = Math.max(0, allIds.filter(id => dutySet.has(id) && !assignedSet.has(id)).length - cut);
        g[day][s] = { allIds, acts, general: generalAdj, freeIds, working, duty, demandHalf, ratio: generalAdj > 0 ? demandHalf / generalAdj : null };
      }
    }
    return g;
  }, [allocation, activities, viewWeek, includedEffIds, demand, holidayOn, holidayAllowance, dutySet]);

  const scale = useMemo(() => {
    let gMin = Infinity, gMax = -Infinity, dMin = Infinity, dMax = -Infinity;
    for (const day of WF_DAYS) for (const s of WF_SESSIONS) {
      const c = grid[day]?.[s]; if (!c) continue;
      gMin = Math.min(gMin, c.general); gMax = Math.max(gMax, c.general);
      dMin = Math.min(dMin, c.demandHalf); dMax = Math.max(dMax, c.demandHalf);
    }
    return { gMin, gMax, dMin, dMax };
  }, [grid]);
  const genT = (v) => scale.gMax > scale.gMin ? (v - scale.gMin) / (scale.gMax - scale.gMin) : 0.5;
  const demT = (v) => scale.dMax > scale.dMin ? 1 - (v - scale.dMin) / (scale.dMax - scale.dMin) : 0.5;

  const anomalies = useMemo(() => {
    if (!allocation || !patternById) return { items: [], cellCount: {}, clinMismatch: {} };
    return detectAnomalies({ allocation, patternById: effPattern, activities, clinicians: effClinicians, includedRoles, additiveIds });
  }, [allocation, patternById, effPattern, activities, effClinicians, includedRoles, additiveIds]);

  // The design check, computed here because the page's own figures read it too.
  const design = useMemo(() => designFindings({
    allocation, activities, week: viewWeek, includedIds: includedEffIds, clinicians: effClinicians,
    demandSettings, listSize, apptsPerSession: thresholds.apptsPerSession || DEFAULT_APPTS_PER_SESSION, dutyCapableIds: dutySet,
  }), [allocation, activities, viewWeek, includedEffIds, effClinicians, demandSettings, listSize, thresholds.apptsPerSession, dutySet]);

  // ─── Render ────────────────────────────────────────────────────────
  if (loading || !allocation) {
    const noTeam = !loading && !error && patternById && realClinicians.length === 0;
    return (
      <div>
        <PageTop headline={error ? 'Team. The planner could not load.' : 'Team. Loading the planner.'} sub="How the normal week is built, before anyone is away" />
        <Panel pad>
          <p role={error ? 'alert' : 'status'} style={{ ...S.muted, color: error ? 'var(--sl-short-fg)' : undefined }}>
            {error ? `Could not load the planner: ${error}` : noTeam ? 'No clinicians to plan yet. Add people under Team, People and they will appear here.' : 'Loading roster…'}
          </p>
        </Panel>
      </div>
    );
  }

  const included = effClinicians.filter(c => isIncluded(c, includedRoles));
  const tracker = included.map(c => ({ c, allocated: allocatedCount(allocation, c.id), contracted: contractedCount(effPattern, c.id) }))
    .sort((a, b) => b.allocated - a.allocated || a.c.name.localeCompare(b.c.name));
  const anomCount = anomalies.items.length;
  const editedCount = Object.keys(contractOverrides).filter(id => realClinicians.some(c => c.id === id)).length;
  const diverged = addedStaff.length + removedIds.length + editedCount;
  const togglePanel = (k) => setPanel(p => ({ ...p, [k]: !p[k] }));
  const totalCount = totalSessions({ allocation, addedStaff, removedIds }, realClinicians);
  const pinnedScenario = scenarios.find(s => s.pinned);
  const onCurrent = pinnedScenario ? activeScenarioId === pinnedScenario.id : true;
  const currentTotal = onCurrent ? totalCount : (pinnedScenario ? totalSessions(pinnedScenario.data, realClinicians) : totalCount);
  const totalDelta = totalCount - currentTotal;
  const tabBtn = (on) => (on ? { borderColor: 'var(--accent-2)', background: 'var(--accent-soft)', color: 'var(--accent-text)' } : undefined);

  // The page's own figures, all read off the grid and the design check above.
  const cellRc = (d, s) => ratioColour(grid[d][s].general, grid[d][s].demandHalf, thresholds);
  let shortN = 0, tightN = 0;
  for (const d of WF_DAYS) for (const s of WF_SESSIONS) { const rc = cellRc(d, s); if (rc === RC.red) shortN++; else if (rc === RC.amber) tightN++; }
  const thin = shortN + tightN;
  const weeksDiffer = activities.some(a => (a.week || 'all') !== 'all');
  const cap = design.capacity;
  const coverPct = cap.weekDemand > 0 ? Math.round((cap.weekCapacity / cap.weekDemand) * 100) : null;
  const savedCount = scenarios.filter(s => !s.pinned).length;
  const deltaText = `${totalDelta > 0 ? '+' : ''}${totalDelta} session${Math.abs(totalDelta) === 1 ? '' : 's'} against Current (${currentTotal})`;

  const rolesShown = rolesInTeam(included);
  const summaryRows = [{
    key: '__all', lead: true, label: 'Whole practice', note: 'free for general surgery',
    cells: Object.fromEntries(WF_DAYS.map(d => [d, Object.fromEntries(WF_SESSIONS.map(s => {
      const c = grid[d][s]; const rc = cellRc(d, s);
      return [s, { n: fmt(c.general), state: rc.state, title: `${WF_DAY_NAMES[d]} ${SESSION_LABEL[s]}: ${rc.label}. ${c.working} working, ${fmt(c.general)} free for general surgery, about ${c.demandHalf} requests${c.ratio != null ? ` (${c.ratio.toFixed(1)} per clinician)` : ''}. Select to see who.` }];
    }))])),
  }, ...(rolesShown.length > 1 ? rolesShown.map(role => ({
    key: role, label: role,
    cells: Object.fromEntries(WF_DAYS.map(d => [d, Object.fromEntries(WF_SESSIONS.map(s => {
      const n = grid[d][s].allIds.filter(id => (byId[id]?.role || 'No role') === role).length;
      return [s, { n, state: 'none', dim: n === 0, title: `${WF_DAY_NAMES[d]} ${SESSION_LABEL[s]}: ${n} ${role} working. Select to see who.` }];
    }))])),
  })) : [])];
  const goToCell = (d, s) => { const el = typeof document !== 'undefined' && document.getElementById(`wf-cell-${d}-${s}`); if (el) { el.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); el.focus({ preventScroll: true }); } };

  const PersonChip = ({ clinId, day, session, activityId }) => {
    const c = byId[clinId]; if (!c) return null;
    const off = !additiveIds.has(clinId) && effPattern[clinId]?.[day]?.[session] !== 'in';
    const lit = expandedClin === clinId;
    const dimmed = expandedClin && !lit;
    const lifted = ghost?.key === dragKey({ clinId, fromDay: day, fromSession: session, fromActivityId: activityId || null });
    return (
      <div onPointerDown={startDrag({ clinId, fromDay: day, fromSession: session, fromActivityId: activityId || null })} onContextMenu={e => e.preventDefault()}
        title={[c.name, c.role, c._added ? 'added in the planner' : null, off ? 'not contracted for this session' : null, dutySet.has(clinId) ? 'duty-capable' : null, 'drag to move'].filter(Boolean).join(' · ')}
        style={{ ...NO_SELECT, display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px 4px 4px', borderRadius: 'var(--r-pill)', cursor: 'grab', width: '100%', boxSizing: 'border-box', minHeight: 36,
          opacity: lifted ? 0.35 : dimmed ? 0.3 : 1, boxShadow: lit ? '0 0 0 2px var(--accent-2)' : 'none', transition: 'opacity 0.12s',
          background: off ? 'var(--sl-short-soft)' : 'var(--accent-soft)', border: `1px ${c._added ? 'dashed' : 'solid'} ${off ? 'var(--sl-short)' : 'color-mix(in srgb, var(--accent-2) 50%, transparent)'}` }}>
        <Avatar name={c.name} off={off} duty={dutySet.has(clinId)} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: off ? 'var(--sl-short-fg)' : 'var(--accent-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
      </div>
    );
  };

  return (
    <div style={{ position: 'relative' }}>
      <PageTop
        headline={`Team. ${totalCount} session${totalCount === 1 ? '' : 's'} planned, ${thin === 0 ? 'no thin spots' : `${thin} thin spot${thin === 1 ? '' : 's'}`}.`}
        sub="How the normal week is built, before anyone is away"
        actions={<>
          {canEdit ? <SaveStatus state={saveState} />
            : <SlChip tone="mute" title="Only practice managers can save the plan. You can still move things to try an idea; it is forgotten when you leave the page.">View only, changes are not saved</SlChip>}
          <button type="button" className="sl-btn" aria-pressed={panel.scenarios} onClick={() => togglePanel('scenarios')} style={tabBtn(panel.scenarios)}>Scenarios</button>
          <button type="button" className="sl-btn" aria-pressed={panel.settings} onClick={() => togglePanel('settings')} style={tabBtn(panel.settings)}>Planner settings</button>
        </>}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* The four figures */}
        <StatRow min={170}>
          <Stat label="Sessions" value={`${totalCount} a week`} sub={weeksDiffer ? 'Week A and Week B differ' : 'Week A and Week B match'}
            title="Every clinician-session on the board, including those on activities" />
          <Stat label="Against demand" value={coverPct != null ? `${coverPct}%` : 'Not known'} tone={coverPct == null ? null : coverPct >= 100 ? 'ok' : coverPct >= 85 ? 'tight' : 'short'}
            sub={coverPct != null ? `of a typical week, week ${viewWeek.toUpperCase()}` : 'No demand figures for this practice yet'} title={`About ${cap.weekCapacity} appointments planned against about ${cap.weekDemand} expected`} />
          <Stat label="Thin spots" value={`${thin} session${thin === 1 ? '' : 's'}`} tone={shortN ? 'short' : tightN ? 'tight' : 'ok'}
            sub={thin ? `${shortN} short, ${tightN} tight${holidayOn ? ', with holiday cover on' : ''}` : (holidayOn ? 'None, even with holiday cover on' : 'Every session is covered')} />
          <Stat label="Scenario" value={onCurrent ? 'None applied' : activeName} onClick={() => togglePanel('scenarios')} title="Open scenarios"
            sub={onCurrent ? (savedCount ? `${savedCount} saved to try` : 'Save a copy to try a what-if') : deltaText} />
        </StatRow>

        {/* Normal week and its verdict */}
        <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', alignItems: 'stretch' }}>
          <NormalWeek rows={summaryRows} demand={demand} viewWeek={viewWeek} onWeek={setViewWeek} onCell={goToCell}
            caption="Clinicians free for general surgery in a normal week, coloured against typical demand for that session. Select a session to jump to it on the board."
            roleCaption="The role rows count everyone working, whatever they are doing.">
            <div className="flex items-center gap-2 flex-wrap" style={{ marginTop: 12 }}>
              <SlChip tone={anomCount ? 'tight' : 'ok'}>{anomCount ? `${anomCount} ${anomCount === 1 ? 'difference' : 'differences'} from the contracted pattern` : 'Allocation matches the contracted pattern'}</SlChip>
              {diverged > 0 && (
                <SlChip tone="mute" style={{ whiteSpace: 'normal' }}>Planner differs from the live records: {[addedStaff.length > 0 ? `${addedStaff.length} added` : '', removedIds.length > 0 ? `${removedIds.length} leaving` : '', editedCount > 0 ? `${editedCount} contract${editedCount === 1 ? '' : 's'} edited` : ''].filter(Boolean).join(', ')}</SlChip>
              )}
              <span className="sl-d" style={{ fontSize: 12 }}>Only activities alternate between weeks. Staff work the same each week.</span>
            </div>
          </NormalWeek>

          {/* The template judged as a GP rota */}
          <RotaDesignPanel
            result={design}
            viewWeek={viewWeek}
            apptsPerSession={thresholds.apptsPerSession}
            onApptsChange={(v) => { setThresholds(t => ({ ...t, apptsPerSession: v })); markDirty(); }}
          />
        </div>

        {/* The board: who works which session, and what they are doing */}
        <Panel title="Who works when" sub={`Week ${viewWeek.toUpperCase()}, editing ${activeName}`}
          right={<>
            <button type="button" className={SM} aria-pressed={panel.clinicians} onClick={() => togglePanel('clinicians')} style={tabBtn(panel.clinicians)}>Clinicians</button>
            <button type="button" className={SM} aria-pressed={panel.anomalies} onClick={() => togglePanel('anomalies')} style={tabBtn(panel.anomalies)}>Anomalies{anomCount ? ` (${anomCount})` : ''}</button>
            <button type="button" className={SM} aria-pressed={panel.audit} onClick={() => togglePanel('audit')} style={tabBtn(panel.audit)}>Audit</button>
            <button type="button" className={SM} aria-pressed={holidayOn} onClick={() => setHolidayOn(v => !v)}
              title={`Takes ${holidayAllowance} off every session, to show the week with the most people allowed away. Change the number in Planner settings.`}
              style={holidayOn ? { borderColor: 'var(--sl-tight)', background: 'var(--sl-tight-soft)', color: 'var(--sl-tight-fg)' } : undefined}>
              {holidayOn ? `Holiday cover on, ${holidayAllowance} off a session` : 'Holiday cover'}
            </button>
            <button type="button" className={SM} onClick={resetToContract}>Reset to working patterns</button>
          </>}>
          <div style={{ padding: '14px 20px 18px' }}>
            <p className="sl-d" style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.5, maxWidth: '75ch' }}>
              Drag people between sessions, add activities with the plus on a session, and see where each session sits against demand.
              The starting point is your live working patterns. Nothing here changes them: this is a plan laid over the top. To change someone&apos;s real pattern, edit it under{' '}
              <a href={`/p/${data?._v4?.practiceSlug || practiceId}?section=team-people`} className="sl-link">Team, People</a>.
            </p>
            {expandedClin && byId[expandedClin] && (
              <div style={{ marginBottom: 12 }}>
                <span style={{ fontSize: 13, color: 'var(--accent-text)', background: 'var(--accent-soft)', border: '1px solid color-mix(in srgb, var(--accent-2) 40%, transparent)', borderRadius: 'var(--r-pill)', padding: '0 4px 0 12px', minHeight: 36, display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                  Highlighting {byId[expandedClin].name}
                  <button type="button" onClick={() => setExpandedClin(null)} className="sl-link max-sm:!min-h-[44px]" style={{ color: 'var(--accent-text)', minHeight: 36, padding: '0 8px' }}>Clear</button>
                </span>
              </div>
            )}
            <div style={{ overflowX: 'auto' }} role="region" aria-label="Weekly board" tabIndex={0}>
              <div style={{ display: 'grid', gridTemplateColumns: '36px repeat(5, minmax(184px, 1fr))', gap: 10 }}>
                <div />
                {WF_DAYS.map(day => (
                  <div key={day} style={{ textAlign: 'center', paddingBottom: 2 }}>
                    <span className="sl-k">{WF_DAY_NAMES[day].slice(0, 3)}</span>
                    <span className="sl-d" style={{ fontSize: 12, marginLeft: 6 }} title={`About ${demand[day] || 0} requests on a typical ${WF_DAY_NAMES[day]}`}>about {demand[day] || 0}</span>
                  </div>
                ))}

                {WF_SESSIONS.map(session => (
                  <FragmentRow key={session}>
                    <div className="sl-k" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{SESSION_LABEL[session]}</div>
                    {WF_DAYS.map(day => {
                      const cd = grid[day][session];
                      const anomN = anomalies.cellCount[cellKey(day, session)] || 0;
                      const over = overKey === `cell:${day}:${session}`;
                      const rc = ratioColour(cd.general, cd.demandHalf, thresholds);
                      const where = `${WF_DAY_NAMES[day]} ${SESSION_LABEL[session]}`;
                      return (
                        <div key={day} id={`wf-cell-${day}-${session}`} tabIndex={-1} data-drop={`cell:${day}:${session}`} role="group"
                          aria-label={`${where}: ${rc.label}. ${cd.working} working, ${fmt(cd.general)} free for general surgery, about ${cd.demandHalf} requests.`}
                          style={{ minHeight: 168, borderRadius: 12, position: 'relative', overflow: 'hidden', outlineOffset: 2,
                            background: over ? 'var(--accent-soft)' : 'var(--g-tile)',
                            border: `1px solid ${over ? 'var(--accent-2)' : 'var(--sl-line)'}`, boxShadow: over ? 'inset 0 0 0 1px var(--accent-2)' : 'none', display: 'flex', flexDirection: 'column' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, padding: '0 4px 0 10px', minHeight: 36, background: rc.tint, borderBottom: `2px solid ${rc.solid}` }}>
                            <span style={{ fontSize: 13, fontWeight: 600, color: rc.text, minWidth: 0 }}>{rc.label}</span>
                            <span className="sl-r" style={{ gap: 4 }}>
                              {anomN > 0 && <span className="sl-chip sl-chip-short" style={{ fontSize: 12 }} title={`${anomN} ${anomN === 1 ? 'difference' : 'differences'} from the contracted pattern in this session. Open Anomalies for the list.`}>{anomN} off plan</span>}
                              <button type="button" onClick={() => addActivity(day, session)} title="Add an activity to this session" aria-label={`Add an activity, ${where}`}
                                className="max-sm:!min-w-[44px] max-sm:!min-h-[44px]"
                                style={{ width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 0, borderRadius: 8, color: rc.text, cursor: 'pointer', padding: 0 }}>
                                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M7 2v10M2 7h10" /></svg>
                              </button>
                            </span>
                          </div>
                          <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                            {cd.acts.map(a => {
                              const aover = overKey === `act:${a.id}`; const assigned = a.assignedClinicianId;
                              const wk = (a.week || 'all') !== 'all' ? `, week ${(a.week || 'all').toUpperCase()}` : '';
                              const ink = assigned ? 'var(--sl-over-fg)' : 'var(--sl-tight-fg)';
                              return (
                                <div key={a.id} data-drop={`act:${a.id}`}
                                  style={{ borderRadius: 10, padding: '2px 6px 6px', border: `1px solid ${aover ? 'var(--accent-2)' : assigned ? 'var(--sl-over)' : 'var(--sl-tight)'}`, boxShadow: aover ? 'inset 0 0 0 1px var(--accent-2)' : 'none',
                                    background: aover ? 'var(--accent-soft)' : assigned ? 'var(--sl-over-soft)' : 'var(--sl-tight-soft)' }}>
                                  <button type="button" className="max-sm:!min-h-[44px]" onClick={() => setEditingId(a.id)} title={`${a.label || 'Activity'}: ${DURATION_LABEL[a.duration] || DURATION_LABEL.one}${wk}. Select to edit.`}
                                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, width: '100%', minHeight: 32, background: 'none', border: 0, padding: '0 2px', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
                                    <span style={{ fontSize: 13, fontWeight: 600, color: ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.label || 'Activity'}</span>
                                    <span style={{ fontSize: 12, color: ink, flexShrink: 0 }}>{DURATION_SHORT[a.duration] || DURATION_SHORT.one}{(a.week || 'all') !== 'all' ? ` · wk ${(a.week || 'all').toUpperCase()}` : ''}</span>
                                  </button>
                                  {assigned ? <PersonChip clinId={assigned} day={day} session={session} activityId={a.id} />
                                    : <div style={{ fontSize: 12, color: 'var(--sl-tight-fg)', border: '1px dashed var(--sl-tight)', borderRadius: 'var(--r-pill)', minHeight: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>No one yet. Drop a person here</div>}
                                </div>
                              );
                            })}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>{cd.freeIds.map(id => <PersonChip key={id} clinId={id} day={day} session={session} />)}</div>
                            {cd.allIds.length === 0 && cd.acts.length === 0 && <div className="sl-d" style={{ fontSize: 12, textAlign: 'center', padding: '14px 4px' }}>No one working. Drag a person here.</div>}
                            {/* The session in four figures */}
                            <div style={{ marginTop: 'auto', paddingTop: 8 }}>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 5, marginBottom: 5 }}>
                                <Metric label="Working" value={cd.working} title={`${cd.working} ${cd.working === 1 ? 'person' : 'people'} working this session${holidayOn ? `, after ${holidayAllowance} away` : ''}`} />
                                <Metric label="General" value={fmt(cd.general)} bg={scaleTint(genT(cd.general))} title={`${fmt(cd.general)} free for general surgery once activities are taken out. Shaded against the rest of the week: red is the fewest, green the most.`} />
                                <Metric label="Demand" value={`~${cd.demandHalf}`} bg={scaleTint(demT(cd.demandHalf))} title={`About ${cd.demandHalf} requests expected this session (half the day). Shaded against the rest of the week: red is the busiest, green the quietest.`} />
                                <Metric label="Duty" value={cd.duty} title={`${cd.duty} duty-capable ${cd.duty === 1 ? 'person' : 'people'} working and not already on an activity`} />
                              </div>
                              <div style={{ background: rc.tint, color: rc.text, borderRadius: 8, padding: '5px 8px', fontSize: 12, fontWeight: 500, display: 'flex', justifyContent: 'space-between', gap: 6 }}
                                title={cd.ratio != null ? `${cd.demandHalf} requests shared between ${fmt(cd.general)} general clinicians` : 'No one free for general surgery'}>
                                <span>Requests each</span><span className="sl-m" style={{ fontWeight: 600 }}>{cd.ratio != null ? cd.ratio.toFixed(1) : 'none free'}</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </FragmentRow>
                ))}

                {/* Day totals */}
                <div className="sl-k" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11 }}>Day</div>
                {WF_DAYS.map(day => {
                  const w = grid[day].am.working + grid[day].pm.working;
                  const g = grid[day].am.general + grid[day].pm.general;
                  return (
                    <div key={day} className="sl-in" style={{ display: 'flex', justifyContent: 'center', gap: 14, padding: '8px 10px', fontSize: 13, color: 'var(--g-text-soft)' }}
                      title={`${WF_DAY_NAMES[day]}: ${w} clinician-sessions, ${fmt(g)} of them free for general surgery`}>
                      <span><b className="sl-m" style={{ color: 'var(--g-text-max)', fontWeight: 600 }}>{w}</b> working</span>
                      <span><b className="sl-m" style={{ color: 'var(--g-text-max)', fontWeight: 600 }}>{fmt(g)}</b> general</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* What the board's marks mean */}
            <div className="flex items-center gap-x-5 gap-y-2 flex-wrap sl-d" style={{ fontSize: 12, marginTop: 14 }}>
              {Object.values(RC).map(b => <span key={b.state} className="sl-r" style={{ gap: 6 }}><span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 3, background: b.solid }} />{b.label}</span>)}
              <span className="sl-r" style={{ gap: 6 }}><span aria-hidden="true" style={{ ...KEY_PILL, background: 'var(--accent-soft)', border: '1px solid color-mix(in srgb, var(--accent-2) 50%, transparent)' }} />Contracted</span>
              <span className="sl-r" style={{ gap: 6 }}><span aria-hidden="true" style={{ ...KEY_PILL, background: 'var(--sl-short-soft)', border: '1px solid var(--sl-short)' }} />Not contracted for the session</span>
              <span className="sl-r" style={{ gap: 6 }}><span aria-hidden="true" style={{ ...KEY_PILL, background: 'var(--accent-soft)', border: '1px dashed var(--accent-2)' }} />Added in the planner</span>
              <span className="sl-r" style={{ gap: 6 }}><span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: '50%', background: 'var(--accent)', boxShadow: DUTY_RING }} />Duty-capable</span>
            </div>
            <p className="sl-d" style={{ fontSize: 12, margin: '8px 0 0', lineHeight: 1.5, maxWidth: '85ch' }}>
              The band across the top of a session judges requests per general clinician against the thresholds in Planner settings. The General and Demand figures are shaded against the rest of the week, from red through amber to green.
              {' '}To place someone without dragging, open Clinicians, select their name and tick the session.
            </p>
          </div>
        </Panel>
      </div>

      {/* Floating popouts */}
      {(panel.clinicians || panel.anomalies || panel.settings || panel.scenarios || panel.audit) && (
        <div data-drop={panel.clinicians ? 'bench' : undefined} className="max-lg:!max-h-[calc(100dvh-168px)]" style={{ position: 'fixed', top: 84, right: 16, width: 'min(348px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 100px)', overflowY: 'auto', overflowX: 'hidden', scrollbarWidth: 'thin', display: 'flex', flexDirection: 'column', gap: 12, zIndex: 60 }}>
          {panel.clinicians && (
            <Popout title="Clinicians" sub={`${tracker.length} in the plan`} onClose={() => togglePanel('clinicians')} highlight={overKey === 'bench'}>
              <button type="button" className={SM} onClick={() => setAddOpen(true)} style={{ width: '100%', marginBottom: 10 }}>Add a person</button>
              <p className="sl-d" style={{ fontSize: 12, margin: '0 0 10px', lineHeight: 1.45 }}>Drag the initials onto the board to place someone, or drag a name from the board back here to take them off. Select a name to see and edit their contracted sessions. D marks someone as duty-capable.</p>
              <ul style={{ display: 'flex', flexDirection: 'column', gap: 2, listStyle: 'none', margin: 0, padding: 0 }}>
                {tracker.map(({ c, allocated, contracted }) => {
                  const additive = additiveIds.has(c.id);
                  const mismatch = !additive && allocated !== contracted;
                  const open = expandedClin === c.id;
                  const duty = dutySet.has(c.id);
                  return (
                    <li key={c.id} style={{ borderRadius: 10, background: open ? 'var(--g-tile)' : 'transparent' }}>
                      <div className="flex items-center gap-1.5" style={{ padding: '2px 2px 2px 6px' }}>
                        <span onPointerDown={startDrag({ clinId: c.id, fromDay: null, fromSession: null, fromActivityId: null })} onContextMenu={e => e.preventDefault()} title={`Drag ${c.name} onto the board`}
                          style={{ ...NO_SELECT, cursor: 'grab', display: 'inline-flex', padding: 3 }}>
                          <Avatar name={c.name} added={c._added} duty={duty} />
                        </span>
                        <button type="button" aria-expanded={open} onClick={() => setExpandedClin(open ? null : c.id)} title={`${c.name}${c.role ? `, ${c.role}` : ''}`}
                          style={{ flex: 1, minWidth: 0, minHeight: 36, background: 'none', border: 0, padding: '0 4px', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, color: 'var(--g-text-hi)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.name}
                          {c._added && <span style={{ color: 'var(--accent-text)', fontSize: 12, marginLeft: 6 }}>added</span>}
                          {contractEdited(c.id) && <span style={{ color: 'var(--sl-tight-fg)', fontSize: 12, marginLeft: 6 }}>edited</span>}
                        </button>
                        <span className="sl-m" style={{ fontSize: 13, color: mismatch ? 'var(--sl-short-fg)' : 'var(--g-text-mid)' }}
                          title={additive ? `${allocated} ${allocated === 1 ? 'session' : 'sessions'} on the board; no contract, ad hoc` : `${allocated} on the board against ${contracted} contracted${mismatch ? ', which do not match' : ''}`}>
                          {allocated}{!additive ? `/${contracted}` : ''}
                        </span>
                        <button type="button" onClick={() => toggleDuty(c.id)} aria-pressed={duty} aria-label={`${c.name} is duty-capable`} title={duty ? 'Duty-capable. Select to unmark.' : 'Mark as duty-capable'}
                          className="max-sm:!min-w-[44px] max-sm:!min-h-[44px]"
                          style={{ width: 30, height: 30, borderRadius: 'var(--r-pill)', cursor: 'pointer', fontSize: 12, fontWeight: 700, flexShrink: 0, fontFamily: 'inherit', padding: 0,
                            background: duty ? 'var(--sl-short-soft)' : 'transparent', border: `1px solid ${duty ? 'var(--sl-short)' : 'var(--sl-btn-bd)'}`, color: duty ? 'var(--sl-short-fg)' : 'var(--g-text-mid)' }}>D</button>
                        {c._added
                          ? <IconButton label={`Delete ${c.name} from the plan`} onClick={() => deleteAdded(c.id)} size={30}><CloseIcon /></IconButton>
                          : <IconButton label={`Mark ${c.name} as leaving`} onClick={() => removeReal(c.id)} size={30}><CloseIcon /></IconButton>}
                      </div>
                      {open && (
                        <div style={{ padding: '4px 10px 12px 12px' }}>
                          <p className="sl-d" style={{ fontSize: 12, margin: '0 0 6px', lineHeight: 1.4 }}>Contracted sessions. Ticking one also places them on the board in that session; unticking takes them off it.</p>
                          <MiniWeek pattern={effPattern[c.id]} onToggle={(d, s) => togglePattern(c.id, d, s)} who={c.name} />
                          <div className="flex gap-x-4 gap-y-0 flex-wrap" style={{ marginTop: 6 }}>
                            <button type="button" onClick={() => acceptAllocAsContract(c.id)} className="sl-link" style={LINK} title="Set their contract to the sessions they are placed in on the board now">Use their board sessions</button>
                            {!c._added && contractEdited(c.id) && <button type="button" onClick={() => resetContractToEmis(c.id)} className="sl-link" style={LINK} title="Go back to their live working pattern">Back to working pattern</button>}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {tracker.length === 0 && <p className="sl-d" style={{ fontSize: 13, margin: 0 }}>No one to show. Check the roles ticked in Planner settings.</p>}
              {removedIds.length > 0 && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--sl-line)' }}>
                  <div className="sl-k" style={{ marginBottom: 2 }}>Leaving</div>
                  {removedIds.map(id => { const c = realClinicians.find(x => x.id === id); if (!c) return null; return (
                    <div key={id} className="flex justify-between items-center gap-2" style={{ minHeight: 36 }}>
                      <span style={{ fontSize: 13, color: 'var(--g-text-mid)', textDecoration: 'line-through', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                      <button type="button" onClick={() => restoreReal(id)} className="sl-link" style={LINK} aria-label={`Put ${c.name} back in the plan`}>Put back</button>
                    </div>
                  ); })}
                </div>
              )}
              <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--sl-line)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="sl-k">Contracts</div>
                <p className="sl-d" style={{ fontSize: 12, margin: 0, lineHeight: 1.45 }}>Contracts here are part of the plan. They never change anyone&apos;s live working pattern.</p>
                <button type="button" className={SM} onClick={acceptAllAsContract} style={{ width: '100%' }}>Accept the whole plan as the contract</button>
                {editedCount > 0 && <button type="button" className={SM} onClick={resetAllContractsToEmis} style={{ width: '100%' }}>Reset all contracts to working patterns</button>}
              </div>
            </Popout>
          )}
          {panel.anomalies && (
            <Popout title="Anomalies" sub={anomCount ? `${anomCount} ${anomCount === 1 ? 'difference' : 'differences'} from the contracted pattern` : null} onClose={() => togglePanel('anomalies')}>
              {anomCount === 0 ? <p style={S.muted}>None. The board matches everyone&apos;s contracted pattern and every activity has someone on it.</p> : (
                <ul style={{ display: 'flex', flexDirection: 'column', gap: 8, listStyle: 'none', margin: 0, padding: 0 }}>
                  {anomalies.items.map((it, i) => {
                    const when = it.day ? `${WF_DAY_NAMES[it.day].slice(0, 3)} ${SESSION_LABEL[it.session]}` : '';
                    const who = byId[it.clinicianId]?.name || 'Someone no longer in the plan';
                    return (
                      <li key={i} style={{ fontSize: 13, color: 'var(--g-text-soft)', lineHeight: 1.4, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                        <SlChip tone={it.type === 'unassigned_activity' ? 'tight' : 'short'} style={{ flexShrink: 0 }}>{it.type === 'unassigned_activity' ? 'Activity' : it.type === 'total' ? 'Total' : when}</SlChip>
                        <span style={{ paddingTop: 2 }}>
                          {it.type === 'unassigned_activity' ? <>{it.label || 'Activity'} has no one on it ({when}{it.week !== 'all' ? `, week ${it.week.toUpperCase()}` : ''})</>
                            : it.type === 'total' ? <>{who}: {it.allocated} on the board against {it.contracted} contracted</>
                              : <>{who}: {ANOM_LABEL[it.type]}</>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Popout>
          )}
          {panel.settings && (
            <Popout title="Planner settings" sub={`Saved with ${activeName}`} onClose={() => togglePanel('settings')}>
              <div className="sl-k" style={{ marginBottom: 6 }}>Roles to include</div>
              <div className="flex flex-wrap gap-1.5" style={{ marginBottom: 6 }}>
                {allRoles.map(role => { const on = includedRoles == null || includedRoles.includes(role); return (
                  <button key={role} type="button" aria-pressed={on} onClick={() => toggleRole(role)}
                    style={{ minHeight: 36, padding: '0 12px', borderRadius: 'var(--r-pill)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6, border: `1px solid ${on ? 'var(--accent-2)' : 'var(--sl-btn-bd)'}`, background: on ? 'var(--accent-soft)' : 'var(--g-tile)', color: on ? 'var(--accent-text)' : 'var(--g-text-mid)' }}>
                    {on && <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 6.5l2.5 2.5 4.5-5.5" /></svg>}
                    {role}
                  </button>
                ); })}
              </div>
              <p className="sl-d" style={{ fontSize: 12, margin: '0 0 14px', lineHeight: 1.45 }}>People in a role that is not ticked are left off the board and out of every count.</p>
              <div className="sl-k" style={{ marginBottom: 2 }}>Requests per general clinician</div>
              <NumRow label="Overstaffed below" value={thresholds.over} onChange={v => setThreshold('over', v)} colour={RC.blue.solid} />
              <NumRow label="Tight above" value={thresholds.tight} onChange={v => setThreshold('tight', v)} colour={RC.amber.solid} />
              <NumRow label="Short above" value={thresholds.short} onChange={v => setThreshold('short', v)} colour={RC.red.solid} />
              {!(thresholds.over <= thresholds.tight && thresholds.tight <= thresholds.short)
                ? <p role="alert" style={{ fontSize: 12, margin: '4px 0 0', lineHeight: 1.45, color: 'var(--sl-short-fg)' }}>These should rise in order: overstaffed, then tight, then short. As set, some sessions will be judged wrongly.</p>
                : <p className="sl-d" style={{ fontSize: 12, margin: '4px 0 0', lineHeight: 1.45 }}>Between the first two a session is Good.</p>}
              <div className="sl-k" style={{ margin: '16px 0 2px' }}>Holiday cover</div>
              <NumRow label="People allowed off at once" value={holidayAllowance} onChange={v => { setHolidayAllowance(Math.max(0, parseInt(v, 10) || 0)); markDirty(); }} colour="var(--sl-tight)" />
              <p className="sl-d" style={{ fontSize: 12, margin: '4px 0 0', lineHeight: 1.45 }}>Holiday cover, on the board, takes this many off every session to show the week with the most people away.</p>
            </Popout>
          )}
          {panel.scenarios && (
            <Popout title="Scenarios" onClose={() => togglePanel('scenarios')}>
              <p className="sl-d" style={{ fontSize: 12, margin: '0 0 10px', lineHeight: 1.45 }}>Current is your live plan and opens by default. Save a copy to try a what-if, such as losing a clinician, then switch back to Current at any time.</p>
              <ul style={{ display: 'flex', flexDirection: 'column', gap: 4, listStyle: 'none', margin: '0 0 14px', padding: 0 }}>
                {scenarios.map(sc => {
                  const active = sc.id === activeScenarioId;
                  return (
                    <li key={sc.id} aria-current={active ? 'true' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 4px 4px 12px', minHeight: 44, borderRadius: 10, background: active ? 'var(--accent-soft)' : 'var(--g-tile)', border: `1px solid ${active ? 'var(--accent-2)' : 'var(--sl-line)'}` }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: active ? 'var(--accent-text)' : 'var(--g-text-hi)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={sc.name}>{sc.name}</span>
                      {sc.pinned && <SlChip tone="mute">Live plan</SlChip>}
                      {active ? <SlChip tone="over">Editing</SlChip>
                        : <button type="button" onClick={() => switchScenario(sc.id)} className="sl-link" style={{ ...LINK, padding: '0 6px' }} aria-label={`Switch to ${sc.name}`}>Switch</button>}
                      {!sc.pinned && <IconButton label={`Delete ${sc.name}`} onClick={() => deleteScenario(sc.id)} size={32}><CloseIcon /></IconButton>}
                    </li>
                  );
                })}
              </ul>
              <form onSubmit={(e) => { e.preventDefault(); saveAsNewScenario(); }}>
                <label htmlFor="wf-scenario-name" className="sl-d" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>Save {activeName} as a new scenario</label>
                <div className="flex gap-2">
                  <input id="wf-scenario-name" type="text" value={scenarioName} placeholder="If Dr Lobb leaves" maxLength={60} onChange={e => setScenarioName(e.target.value)} style={{ ...fieldStyle, flex: 1, minWidth: 0 }} />
                  <button type="submit" className="sl-btn" disabled={!scenarioName.trim()}>Save copy</button>
                </div>
              </form>
            </Popout>
          )}
          {panel.audit && (
            <Popout title="Audit" sub={`Changes to ${activeName}, newest first`} onClose={() => togglePanel('audit')}>
              {auditLog.length === 0 ? <p style={S.muted}>No changes recorded yet.</p> : (
                <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {[...auditLog].reverse().map((e, i) => {
                    const start = i === auditLog.length - 1;
                    return (
                      <li key={`${e.t}-${i}`} style={{ display: 'flex', gap: 10, padding: '7px 0', borderBottom: start ? 'none' : '1px solid var(--sl-line)' }}>
                        <span className="sl-m" style={{ flexShrink: 0, width: 52, fontSize: 12, color: 'var(--g-text-mid)', paddingTop: 1 }}>{e.t ? new Date(e.t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</span>
                        <span style={{ fontSize: 13, color: start ? 'var(--g-text-mid)' : 'var(--g-text-hi)', lineHeight: 1.4 }}>{e.text}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Popout>
          )}
        </div>
      )}
      {editingId && (() => {
        const a = activities.find(x => x.id === editingId); if (!a) return null;
        return (
          <Dialog title={`${a.label ? 'Edit activity' : 'New activity'}, ${WF_DAY_NAMES[a.day].slice(0, 3)} ${SESSION_LABEL[a.session]}`} onClose={() => setEditingId(null)}>
            <label htmlFor="wf-act-name" style={S.modalLabel}>Name</label>
            <input id="wf-act-name" data-autofocus type="text" value={a.label} placeholder="Duty doctor" maxLength={60} onChange={e => updateActivity(a.id, { label: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter') setEditingId(null); }} style={fieldStyle} />
            <div style={S.modalLabel}>How long</div>
            <Choice label="How long" options={[['quarter', 'Quarter'], ['half', 'Half'], ['one', '1 session'], ['fullday', 'Full day']]} value={a.duration} onChange={v => updateActivity(a.id, { duration: v })} />
            {/* The type prices the activity in clinical yield for the design
                check: duty closes a book, a special clinic halves one, admin
                is fully non-clinical. See lib/rota-design.js. */}
            <label htmlFor="wf-act-kind" style={S.modalLabel}>Type</label>
            <select id="wf-act-kind" value={a.kind || 'other'} onChange={e => updateActivity(a.id, { kind: e.target.value })} style={{ ...fieldStyle, cursor: 'pointer' }}>
              {ACTIVITY_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
            <p className="sl-d" style={{ fontSize: 12, margin: '6px 0 0', lineHeight: 1.45 }}>The type decides how many appointments the design check counts for whoever is on it.</p>
            <div style={S.modalLabel}>Repeats</div>
            <Choice label="Repeats" options={[['all', 'Every week'], ['a', 'Week A'], ['b', 'Week B']]} value={a.week} onChange={v => updateActivity(a.id, { week: v })} />
            <div className="flex justify-between gap-2" style={{ marginTop: 18 }}>
              <button type="button" className="sl-btn" onClick={() => deleteActivity(a.id)} style={{ color: 'var(--sl-short-fg)', borderColor: 'var(--sl-short)' }}>Delete activity</button>
              <button type="button" className="sl-btn sl-btn-primary" onClick={() => setEditingId(null)}>Done</button>
            </div>
          </Dialog>
        );
      })()}

      {addOpen && <AddStaffDialog roles={Array.from(new Set([...COMMON_ROLES, ...allRoles]))} onClose={() => setAddOpen(false)} onAdd={addStaff} />}

      {/* What is being dragged, following the pointer */}
      {ghost && (
        <div aria-hidden="true" style={{ position: 'fixed', left: ghost.x + 12, top: ghost.y + 12, pointerEvents: 'none', zIndex: 200, display: 'flex', alignItems: 'center', gap: 8, background: 'var(--accent)', color: '#fff', padding: '4px 12px 4px 4px', borderRadius: 'var(--r-pill)', fontSize: 13, fontWeight: 600, boxShadow: '0 8px 24px rgba(2,6,23,0.45)', whiteSpace: 'nowrap' }}>
          <span style={{ width: 26, height: 26, borderRadius: '50%', background: 'rgba(255,255,255,0.22)', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{initials(ghost.name)}</span>
          {ghost.name}
        </div>
      )}
    </div>
  );
}

function FragmentRow({ children }) { return <>{children}</>; }
// One figure of a session: a word and a number, optionally shaded.
function Metric({ label, value, bg, title }) {
  return (
    <div title={title} style={{ background: bg || 'var(--sl-mute-soft)', borderRadius: 8, padding: '5px 8px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 4, minWidth: 0 }}>
      <span style={{ fontSize: 12, color: 'var(--g-text-soft)' }}>{label}</span>
      <span className="sl-m" style={{ fontSize: 14, fontWeight: 600, color: 'var(--g-text-max)' }}>{value}</span>
    </div>
  );
}
// Initials in a circle. A ring marks someone duty-capable.
function Avatar({ name, off = false, added = false, duty = false }) {
  return (
    <span style={{ width: 26, height: 26, borderRadius: '50%', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      background: added ? 'transparent' : off ? 'var(--sl-short)' : 'var(--accent)', border: added ? '1px dashed var(--accent-2)' : 'none',
      color: added ? 'var(--accent-text)' : off ? 'var(--sl-tile-ink)' : '#fff', boxShadow: duty ? DUTY_RING : 'none' }}>{initials(name)}</span>
  );
}

const SM = 'sl-btn sl-btn-sm max-sm:min-h-[44px]';
const LINK = { minHeight: 36, display: 'inline-flex', alignItems: 'center' };
const NO_SELECT = { touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' };
const DUTY_RING = '0 0 0 1.5px var(--g-tile), 0 0 0 3.5px var(--sl-short)';
const KEY_PILL = { width: 22, height: 12, borderRadius: 6, boxSizing: 'border-box' };
const DURATION_LABEL = { quarter: 'a quarter of a session', half: 'half a session', one: 'one session', fullday: 'the full day' };
const DURATION_SHORT = { quarter: 'quarter', half: 'half', one: '1 session', fullday: 'full day' };
const S = {
  muted: { fontSize: 14, color: 'var(--g-text-mid)', margin: 0, lineHeight: 1.45 },
  modalLabel: { display: 'block', fontSize: 13, color: 'var(--g-text-mid)', margin: '14px 0 6px' },
};
