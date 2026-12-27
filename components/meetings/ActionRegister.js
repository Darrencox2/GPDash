'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { createClient } from '@/utils/supabase/client';
import { useToast, Skeleton, confirmDialog } from '@/components/ui';
import { Panel, Seg, Chip } from '@/components/ui/slate';
import { fieldSm, ErrorNote, Empty, Check, ToneToggle } from './kit';
import { dueChip, isOverdue, isOpenAction, fmt } from './overview';

const fmtDate = (iso) => fmt(iso, { day: 'numeric', month: 'short', year: 'numeric' });

export default function ActionRegister({ data }) {
  const supabase = createClient();
  const toast = useToast();
  const practiceId = data?._v4?.practiceId || null;

  const [actions, setActions] = useState(null);
  const [meetings, setMeetings] = useState({}); // id -> {title, date}
  const [members, setMembers] = useState([]);   // {user_id, name}
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('active'); // active | all | mine | done
  const [justCompleted, setJustCompleted] = useState(new Set()); // completed this session — stay visible
  const myUserId = data?._v4?.userId || null;

  const load = useCallback(async () => {
    if (!practiceId) return;
    setError('');
    try {
      const [aRes, mRes, pRes] = await Promise.all([
        supabase.from('meeting_actions').select('*').eq('practice_id', practiceId).order('due_date', { ascending: true, nullsFirst: false }),
        supabase.from('meetings').select('id, title, meeting_date').eq('practice_id', practiceId),
        supabase.rpc('list_practice_members', { target_practice_id: practiceId }),
      ]);
      if (aRes.error) throw aRes.error;
      setActions(aRes.data || []);
      // Without these the rows still work; say what is missing.
      if (mRes.error || pRes.error) setError(`${mRes.error ? 'The meetings each action came from' : 'The list of people to assign to'} could not be loaded: ${(mRes.error || pRes.error).message || 'the request failed'}`);
      const mMap = {};
      (mRes.data || []).forEach((m) => { mMap[m.id] = { title: m.title, date: m.meeting_date }; });
      setMeetings(mMap);
      setMembers((pRes.data || []).map((r) => ({
        user_id: r.user_id,
        name: r.name || r.email || 'Member',
      })));
    } catch (e) {
      setError(`The action register could not be loaded: ${e?.message || 'the request failed'}`);
      setActions([]);
    }
  }, [practiceId, supabase]);

  useEffect(() => { load(); }, [load]);

  const updateAction = async (id, patch) => {
    setActions((arr) => arr.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    // Remember actions completed this session so they stay visible (greyed)
    // in the Active view until the next load, instead of vanishing instantly.
    if (patch.status === 'done') setJustCompleted((s) => new Set(s).add(id));
    if (patch.status && patch.status !== 'done') setJustCompleted((s) => { const n = new Set(s); n.delete(id); return n; });
    try {
      const finalPatch = { ...patch };
      if (patch.status === 'done') finalPatch.completed_at = new Date().toISOString();
      if (patch.status && patch.status !== 'done') finalPatch.completed_at = null;
      const { error } = await supabase.from('meeting_actions').update(finalPatch).eq('id', id);
      if (error) throw error;
      if (patch.status === 'done') toast('Action completed', 'success');
      else if (patch.status === 'open') toast('Action reopened', 'success');
    } catch (e) { setError(`The action could not be saved: ${e?.message || 'the request failed'}`); load(); }
  };

  const deleteAction = async (id, description) => {
    const ok = await confirmDialog({
      title: 'Delete this action?',
      message: `"${(description || 'This action').slice(0, 80)}" will be permanently deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    setActions((arr) => arr.filter((a) => a.id !== id));
    try {
      const { error } = await supabase.from('meeting_actions').delete().eq('id', id);
      if (error) throw error;
      toast('Action deleted', 'success');
    } catch (e) { setError(`The action could not be deleted: ${e?.message || 'the request failed'}`); load(); }
  };
  const filtered = useMemo(() => {
    if (!actions) return [];
    let list = actions;
    // Active/mine keep items that are open/in-progress OR were completed this
    // session (so a tick greys the row in place rather than vanishing).
    if (filter === 'active') list = actions.filter((a) => isOpenAction(a) || justCompleted.has(a.id));
    else if (filter === 'done') list = actions.filter((a) => a.status === 'done');
    else if (filter === 'mine') list = actions.filter((a) => a.assignee_user_id === myUserId && (isOpenAction(a) || justCompleted.has(a.id)));
    // Done sinks to the bottom; then overdue first; then by due date.
    return [...list].sort((a, b) => {
      const ad = a.status === 'done' ? 1 : 0, bd = b.status === 'done' ? 1 : 0;
      if (ad !== bd) return ad - bd;
      const ao = isOverdue(a) ? 0 : 1, bo = isOverdue(b) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
      if (a.due_date) return -1;
      if (b.due_date) return 1;
      return 0;
    });
  }, [actions, filter, myUserId, justCompleted]);

  const counts = useMemo(() => {
    if (!actions) return { active: 0, mine: 0, done: 0, overdue: 0 };
    return {
      active: actions.filter(isOpenAction).length,
      mine: actions.filter((a) => a.assignee_user_id === myUserId && isOpenAction(a)).length,
      done: actions.filter((a) => a.status === 'done').length,
      overdue: actions.filter((a) => isOverdue(a)).length,
    };
  }, [actions, myUserId]);

  const filters = [
    { id: 'active', label: `Active (${counts.active})` },
    { id: 'mine', label: `My actions (${counts.mine})` },
    { id: 'done', label: `Done (${counts.done})` },
    { id: 'all', label: `All (${actions ? actions.length : 0})` },
  ];

  return (
    <Panel
      title="Action register"
      sub="Every action from every meeting"
      right={<>
        {counts.overdue > 0 && <Chip tone="short">{counts.overdue} overdue</Chip>}
        <div className="mt-filters"><Seg options={filters} value={filter} onChange={setFilter} label="Which actions" /></div>
      </>}
    >
      <div style={{ padding: '6px 20px 10px' }}>
        <ErrorNote style={{ margin: '8px 0' }}>{error}</ErrorNote>

        {actions === null && <div className="flex flex-col gap-2" style={{ padding: '8px 0' }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} variant="card" style={{ height: 54 }} />)}</div>}
        {actions && filtered.length === 0 && (
          <Empty title={error && !actions.length ? 'Nothing to show' : filter === 'mine' ? 'Nothing assigned to you' : filter === 'done' ? 'Nothing completed yet' : filter === 'active' && actions.length ? 'Nothing outstanding' : 'No actions yet'}>
            {error && !actions.length ? 'The reason is shown above.' : filter === 'mine' ? 'Actions assigned to you from any meeting appear here.' : filter === 'done' ? 'Tick an action when it is finished and it moves here.' : filter === 'active' && actions.length ? 'Every action has been completed.' : 'Open a meeting, choose Minute on an agenda item and add the actions that come out of it.'}
          </Empty>
        )}

        {filtered.map((a, i) => {
          const late = isOverdue(a);
          const mtg = a.meeting_id ? meetings[a.meeting_id] : null;
          const done = a.status === 'done';
          const inProgress = a.status === 'in_progress';
          const chip = done ? { tone: 'ok', label: 'Done' } : a.status === 'cancelled' ? { tone: 'mute', label: 'Cancelled' } : dueChip(a);
          return (
            <div key={a.id} className="flex items-start gap-3" style={{ padding: '12px 0', borderTop: i ? '1px solid var(--sl-line)' : 0, opacity: done ? 0.62 : 1, transition: 'opacity 0.2s' }}>
              <span style={{ paddingTop: 1 }}>
                <Check done={done} name={a.description} onClick={() => updateAction(a.id, { status: done ? 'open' : 'done' })} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div style={{ lineHeight: 1.35, minWidth: 0 }}>
                    <b className="block" style={{ fontWeight: 600, color: 'var(--g-text-max)', textDecoration: done ? 'line-through' : 'none', overflowWrap: 'anywhere' }}>{a.description}</b>
                    {/* Source meeting (always shown) */}
                    <span className="sl-d block" style={{ fontSize: 13 }}>
                      {[a.assignee_name || 'Unassigned', mtg ? `from ${mtg.title}${mtg.date ? `, ${fmtDate(mtg.date)}` : ''}` : 'not linked to a meeting', (a.priority === 'high' && !done) ? 'high priority' : null].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <Chip tone={chip.tone} style={{ flex: 'none' }}>{chip.label}</Chip>
                </div>
                <div className="flex gap-2 flex-wrap mt-2 items-center">
                  {done ? (
                    <button type="button" className="sl-btn sl-btn-sm" onClick={() => updateAction(a.id, { status: 'open' })}>Undo completion</button>
                  ) : (
                    <>
                      {/* In-progress toggle */}
                      <ToneToggle on={inProgress} tone="tight" onClick={() => updateAction(a.id, { status: inProgress ? 'open' : 'in_progress' })}>
                        {inProgress ? 'In progress' : 'Mark in progress'}
                      </ToneToggle>
                      {/* Assignee */}
                      <select
                        className="mt-field-sm"
                        aria-label={`Assigned to, for: ${a.description}`}
                        value={a.assignee_user_id || ''}
                        onChange={(e) => {
                          const uid = e.target.value || null;
                          const m = members.find((x) => x.user_id === uid);
                          updateAction(a.id, { assignee_user_id: uid, assignee_name: m ? m.name : a.assignee_name });
                        }}
                        style={{ ...fieldSm, cursor: 'pointer', maxWidth: 200 }}
                      >
                        <option value="">{a.assignee_name || 'Unassigned'}</option>
                        {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
                      </select>
                      {/* Due date */}
                      <input
                        type="date"
                        className="mt-field-sm"
                        aria-label={`Due date, for: ${a.description}`}
                        value={a.due_date || ''}
                        onChange={(e) => updateAction(a.id, { due_date: e.target.value || null })}
                        style={{ ...fieldSm, ...(late ? { color: 'var(--sl-short-fg)' } : {}) }}
                      />
                      {/* Priority */}
                      <select className="mt-field-sm" aria-label={`Priority, for: ${a.description}`} value={a.priority || 'normal'} onChange={(e) => updateAction(a.id, { priority: e.target.value })} style={{ ...fieldSm, cursor: 'pointer' }}>
                        <option value="low">Low priority</option>
                        <option value="normal">Normal priority</option>
                        <option value="high">High priority</option>
                      </select>
                    </>
                  )}
                  <button
                    type="button"
                    className="sl-link"
                    onClick={() => deleteAction(a.id, a.description)}
                    aria-label={`Delete the action: ${a.description}`}
                    style={{ minHeight: 34, padding: '0 6px', color: 'var(--sl-short-fg)' }}
                  >Delete</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
