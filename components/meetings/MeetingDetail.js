'use client';

import { useState, useEffect, useCallback } from 'react';
import { createClient } from '@/utils/supabase/client';
import { confirmDialog, useToast, Skeleton } from '@/components/ui';
import { PageTop, Panel, Chip } from '@/components/ui/slate';
import AgendaDocument from './AgendaDocument';
import { field, fieldSm, Label, ErrorNote, Empty, Check, ToneToggle, typeLabel } from './kit';
import { fmt, fmtShort, plural, isOpenAction } from './overview';

const OUTCOME_META = {
  decision: { label: 'Decision', tone: 'ok' },
  noted: { label: 'Noted', tone: 'mute' },
  deferred: { label: 'Deferred', tone: 'tight' },
  action: { label: 'Action', tone: 'over' },
};

const STATUSES = ['scheduled', 'in_progress', 'minuted', 'cancelled'];
const STATUS_LABEL = { scheduled: 'Scheduled', in_progress: 'In progress', minuted: 'Minuted', cancelled: 'Cancelled' };

export default function MeetingDetail({ meetingId, data, onBack }) {
  const supabase = createClient();
  const toast = useToast();
  const practiceId = data?._v4?.practiceId || null;
  const userId = data?._v4?.userId || null;

  const [meeting, setMeeting] = useState(null);
  const [items, setItems] = useState([]);
  const [actions, setActions] = useState([]);
  const [carried, setCarried] = useState([]); // open actions from earlier meetings
  const [error, setError] = useState('');
  const [newItem, setNewItem] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [mRes, iRes, aRes] = await Promise.all([
        supabase.from('meetings').select('*').eq('id', meetingId).single(),
        supabase.from('agenda_items').select('*').eq('meeting_id', meetingId).order('position', { ascending: true }),
        supabase.from('meeting_actions').select('*').eq('meeting_id', meetingId).order('created_at', { ascending: true }),
      ]);
      if (mRes.error) throw mRes.error;
      setMeeting(mRes.data);
      setItems(iRes.data || []);
      setActions(aRes.data || []);

      // Carry-forward: open/in-progress actions from EARLIER meetings (so they
      // are not lost). If this meeting belongs to a recurring series, restrict
      // to that series; otherwise show open actions from any earlier meeting.
      // Wrapped so a failure here never breaks the main meeting view.
      try {
        const meetingDate = mRes.data?.meeting_date;
        if (meetingDate) {
          const { data: openRows } = await supabase
            .from('meeting_actions')
            .select('*, meetings!meeting_actions_meeting_id_fkey(title, meeting_date, schedule_id)')
            .eq('practice_id', practiceId)
            .in('status', ['open', 'in_progress'])
            .neq('meeting_id', meetingId);
          const earlier = (openRows || []).filter((r) => {
            const md = r.meetings?.meeting_date;
            if (!md) return false;
            if (md > meetingDate) return false;
            if (mRes.data.schedule_id) return r.meetings?.schedule_id === mRes.data.schedule_id;
            return true;
          });
          setCarried(earlier);
        } else {
          setCarried([]);
        }
      } catch { setCarried([]); }
    } catch (e) {
      setError(e?.message || 'Could not load this meeting');
    }
  }, [meetingId, supabase, practiceId]);

  useEffect(() => { load(); }, [load]);

  const updateMeeting = async (patch) => {
    setMeeting((m) => ({ ...m, ...patch }));
    try {
      const { error } = await supabase.from('meetings').update({ ...patch, updated_by: userId }).eq('id', meetingId);
      if (error) throw error;
    } catch (e) { setError(e?.message || 'Could not save'); load(); }
  };

  const deleteMeeting = async () => {
    const openActions = actions.filter((a) => a.status === 'open' || a.status === 'in_progress').length;
    const parts = [];
    if (items.length) parts.push(`${items.length} agenda item${items.length === 1 ? '' : 's'}`);
    const consequence = parts.length ? ` This also deletes ${parts.join(' and ')}.` : '';
    const actionNote = openActions > 0
      ? ` ${openActions} open action${openActions === 1 ? '' : 's'} from this meeting will be kept in the action register but no longer linked to a meeting.`
      : '';
    const ok = await confirmDialog({
      title: 'Delete this meeting?',
      message: `"${meeting.title}" will be permanently deleted.${consequence}${actionNote} This cannot be undone.`,
      confirmLabel: 'Delete meeting',
      danger: true,
    });
    if (!ok) return;
    try {
      const { error } = await supabase.from('meetings').delete().eq('id', meetingId);
      if (error) throw error;
      toast('Meeting deleted', 'success');
      onBack();
    } catch (e) { setError(e?.message || 'Could not delete the meeting'); }
  };

  const addItem = async (itemStatus = 'confirmed') => {
    if (!newItem.trim()) return;
    const title = newItem.trim();
    setNewItem('');
    try {
      const { error } = await supabase.from('agenda_items').insert({
        meeting_id: meetingId,
        practice_id: practiceId,
        position: items.length,
        title,
        item_status: itemStatus,
        added_by_user_id: userId || null,
        added_by_name: data?._v4?.userName || data?._v4?.userEmail || null,
      });
      if (error) throw error;
      load();
    } catch (e) { setError(e?.message || 'Could not add item'); }
  };

  const updateItem = async (id, patch) => {
    setItems((arr) => arr.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    try {
      const { error } = await supabase.from('agenda_items').update(patch).eq('id', id);
      if (error) throw error;
    } catch (e) { setError(e?.message || 'Could not save item'); load(); }
  };

  const deleteItem = async (id) => {
    const item = items.find((it) => it.id === id);
    const ok = await confirmDialog({
      title: 'Delete this agenda item?',
      message: `"${(item?.title || 'This item').slice(0, 80)}" and its minutes will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    setItems((arr) => arr.filter((it) => it.id !== id));
    try {
      await supabase.from('agenda_items').delete().eq('id', id);
      toast('Agenda item deleted', 'success');
    } catch (e) { setError(e?.message || 'Could not delete item'); load(); }
  };

  const addAction = async (agendaItemId, description) => {
    if (!description.trim()) return;
    try {
      const { error } = await supabase.from('meeting_actions').insert({
        practice_id: practiceId,
        meeting_id: meetingId,
        agenda_item_id: agendaItemId || null,
        description: description.trim(),
        created_by: userId,
      });
      if (error) throw error;
      load();
    } catch (e) { setError(e?.message || 'Could not add action'); }
  };

  const updateAction = async (id, patch) => {
    setActions((arr) => arr.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    try {
      const finalPatch = { ...patch };
      if (patch.status === 'done') finalPatch.completed_at = new Date().toISOString();
      if (patch.status && patch.status !== 'done') finalPatch.completed_at = null;
      const { error } = await supabase.from('meeting_actions').update(finalPatch).eq('id', id);
      if (error) throw error;
    } catch (e) { setError(e?.message || 'Could not save action'); load(); }
  };

  // Update a carried-forward action (from an earlier meeting) in place.
  const updateCarried = async (id, patch) => {
    setCarried((arr) => arr.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    try {
      const finalPatch = { ...patch };
      if (patch.status === 'done') finalPatch.completed_at = new Date().toISOString();
      if (patch.status && patch.status !== 'done') finalPatch.completed_at = null;
      const { error } = await supabase.from('meeting_actions').update(finalPatch).eq('id', id);
      if (error) throw error;
      // Keep the row visible (greyed) rather than removing it, so completion
      // is confirmed and reversible until the next refresh.
    } catch (e) { setError(e?.message || 'Could not save action'); load(); }
  };

  const back = <button type="button" className="sl-btn" onClick={onBack}>Back to meetings</button>;

  if (!meeting) {
    return (
      <div>
        <PageTop headline="Meetings." sub="Leadership only" actions={back} />
        {error
          ? <ErrorNote>{error}</ErrorNote>
          : <Panel><div className="flex flex-col gap-2.5" style={{ padding: 20 }} aria-label="Loading">{[0, 1, 2].map((i) => <Skeleton key={i} variant="card" style={{ height: 52 }} />)}</div></Panel>}
      </div>
    );
  }

  const openCount = actions.filter(isOpenAction).length;
  const confirmedCount = items.filter((x) => x.item_status !== 'proposed').length;
  const proposedCount = items.length - confirmedCount;
  const whenLine = [fmt(meeting.meeting_date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), meeting.start_time ? String(meeting.start_time).slice(0, 5) : null, meeting.location].filter(Boolean).join(', ');

  return (
    <div>
      <PageTop
        headline={`${(meeting.title || 'Untitled meeting').replace(/[.\s]+$/, '')}.`}
        sub={['Leadership only', typeLabel(meeting.meeting_type), whenLine, STATUS_LABEL[meeting.status]].filter(Boolean).join(' · ')}
        actions={<>
          {back}
          <AgendaDocument
            meeting={meeting}
            items={items}
            actions={actions}
            practiceName={data?._v4?.practiceName}
            mode={meeting.status === 'minuted' ? 'minutes' : 'agenda'}
          />
        </>}
      />

      <ErrorNote style={{ marginBottom: 14 }}>{error}</ErrorNote>

      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)', alignItems: 'start' }}>
        {/* Agenda / minutes */}
        <Panel
          title="Agenda and minutes"
          right={items.length ? [plural(confirmedCount, 'item'), proposedCount ? `${proposedCount} proposed` : null].filter(Boolean).join(', ') : null}
        >
          <div style={{ padding: '6px 20px 0' }}>
            {items.map((it, idx) => (
              <AgendaItem
                key={it.id}
                first={idx === 0}
                item={it}
                index={items.slice(0, idx + 1).filter((x) => x.item_status !== 'proposed').length}
                actions={actions.filter((a) => a.agenda_item_id === it.id)}
                onUpdate={(patch) => updateItem(it.id, patch)}
                onDelete={() => deleteItem(it.id)}
                onAddAction={(desc) => addAction(it.id, desc)}
                onUpdateAction={updateAction}
              />
            ))}
            {items.length === 0 && <Empty title="No agenda items yet">Add the first item below.</Empty>}
          </div>

          {/* Add agenda item */}
          <div className="flex gap-2 flex-wrap" style={{ padding: '12px 20px 16px', borderTop: '1px solid var(--sl-line)', marginTop: 6 }}>
            <input
              style={{ ...field, flex: '1 1 240px', width: 'auto' }}
              aria-label="New agenda item"
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addItem('confirmed'); }}
              placeholder="Add an agenda item, or propose a point for discussion"
            />
            <button type="button" className="sl-btn" onClick={() => addItem('proposed')}>Propose</button>
            <button type="button" className="sl-btn sl-btn-primary" onClick={() => addItem('confirmed')}>Add</button>
          </div>
        </Panel>

        <div className="sl-grid" style={{ minWidth: 0 }}>
          {/* Header / meeting meta */}
          <Panel title="Details">
            <div style={{ padding: '14px 20px 16px' }}>
              <Label>Title</Label>
              <input
                style={field}
                aria-label="Meeting title"
                value={meeting.title}
                onChange={(e) => setMeeting((m) => ({ ...m, title: e.target.value }))}
                onBlur={(e) => updateMeeting({ title: e.target.value.trim() || 'Untitled meeting' })}
              />
              <div className="flex gap-3 flex-wrap mt-3">
                <div style={{ flex: '1 1 150px' }}>
                  <Label>Date</Label>
                  <input
                    style={field}
                    type="date"
                    aria-label="Meeting date"
                    value={meeting.meeting_date || ''}
                    onChange={(e) => updateMeeting({ meeting_date: e.target.value })}
                  />
                </div>
                <div style={{ flex: '1 1 150px' }}>
                  <Label>Status</Label>
                  <select
                    style={{ ...field, cursor: 'pointer' }}
                    aria-label="Meeting status"
                    value={meeting.status}
                    onChange={(e) => updateMeeting({ status: e.target.value })}
                  >
                    {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                  </select>
                </div>
              </div>
              <div className="sl-sb" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--sl-line)' }}>
                <span className="sl-d" style={{ fontSize: 13 }}>Deleting removes the agenda and minutes.</span>
                <button type="button" className="sl-btn sl-btn-sm" onClick={deleteMeeting} style={{ color: 'var(--sl-short-fg)' }}>Delete meeting</button>
              </div>
            </div>
          </Panel>

          {/* Carried-forward open actions */}
          {carried.length > 0 && (
            <Panel title="Carried forward" right={<Chip tone="tight">{carried.filter(isOpenAction).length} open</Chip>}>
              <div style={{ padding: '10px 20px 10px' }}>
                <p className="sl-d" style={{ fontSize: 13, margin: '0 0 4px' }}>Still open from previous meetings. Update or complete them here.</p>
                {carried.map((a, i) => {
                  const done = a.status === 'done';
                  const inProgress = a.status === 'in_progress';
                  const from = a.meetings;
                  return (
                    <div key={a.id} className="flex items-center gap-3 flex-wrap" style={{ padding: '10px 0', borderTop: i ? '1px solid var(--sl-line)' : 0, opacity: done ? 0.62 : 1, transition: 'opacity 0.2s' }}>
                      <Check size={26} done={done} onClick={() => updateCarried(a.id, { status: done ? 'open' : 'done' })} />
                      <span style={{ flex: '1 1 150px', minWidth: 0, lineHeight: 1.35 }}>
                        <span className="block" style={{ color: 'var(--g-text-hi)', textDecoration: done ? 'line-through' : 'none', overflowWrap: 'anywhere' }}>{a.description}</span>
                        {(a.assignee_name || from?.meeting_date) && (
                          <span className="sl-d block" style={{ fontSize: 13 }}>
                            {[a.assignee_name, from?.meeting_date ? `from ${fmtShort(from.meeting_date)}` : null].filter(Boolean).join(', ')}
                          </span>
                        )}
                      </span>
                      {done ? (
                        <button type="button" className="sl-btn sl-btn-sm" onClick={() => updateCarried(a.id, { status: 'open' })}>Undo</button>
                      ) : (
                        <ToneToggle on={inProgress} tone="tight" onClick={() => updateCarried(a.id, { status: inProgress ? 'open' : 'in_progress' })}>
                          {inProgress ? 'In progress' : 'Start'}
                        </ToneToggle>
                      )}
                    </div>
                  );
                })}
              </div>
            </Panel>
          )}

          {/* All actions from this meeting */}
          <Panel title="Action log" right={actions.length ? `${openCount} open of ${actions.length}` : null}>
            <div style={{ padding: '6px 20px 10px' }}>
              {actions.length === 0 ? (
                <Empty title="No actions yet">Add actions against an agenda item: open it with Minute.</Empty>
              ) : actions.map((a, i) => (
                <ActionRow key={a.id} first={i === 0} action={a} onUpdate={(patch) => updateAction(a.id, patch)} />
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

// The agenda title is edited in place and reads as a heading, so it must not
// take the boxed look the theme gives every input (that rule is !important).
const bare = (el) => {
  if (!el) return;
  el.style.setProperty('background', 'transparent', 'important');
  el.style.setProperty('border-color', 'transparent', 'important');
};

function AgendaItem({ item, index, first, actions, onUpdate, onDelete, onAddAction, onUpdateAction }) {
  const [expanded, setExpanded] = useState(false);
  const [actionText, setActionText] = useState('');
  const outcome = item.outcome ? OUTCOME_META[item.outcome] : null;
  const proposed = item.item_status === 'proposed';

  return (
    <div style={{ borderTop: first ? 0 : '1px solid var(--sl-line)' }}>
      <div className="flex items-center gap-2.5 flex-wrap" style={{ padding: '10px 0', minHeight: 44 }}>
        <span className="sl-in sl-h" aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: 8, fontSize: 13, fontWeight: 600, color: proposed ? 'var(--sl-tight-fg)' : 'var(--g-text-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{proposed ? '·' : index}</span>
        <input
          aria-label={`Agenda item ${proposed ? 'proposed' : index} title`}
          ref={bare}
          style={{ flex: '1 1 180px', minWidth: 0, minHeight: 34, fontSize: 15, fontWeight: 600, background: 'transparent', border: 'none', color: 'var(--g-text-max)', padding: '2px 0', outline: 'none' }}
          value={item.title}
          onChange={(e) => onUpdate({ title: e.target.value })}
          onBlur={(e) => onUpdate({ title: e.target.value.trim() || 'Untitled item' })}
        />
        {proposed && (
          <>
            <Chip tone="tight">Proposed{item.added_by_name ? ` · ${item.added_by_name.split('@')[0]}` : ''}</Chip>
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => onUpdate({ item_status: 'confirmed' })} style={{ color: 'var(--sl-ok-fg)' }}>Add to agenda</button>
          </>
        )}
        {!proposed && outcome && <Chip tone={outcome.tone}>{outcome.label}</Chip>}
        {!expanded && actions.length > 0 && <span className="sl-d" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{plural(actions.length, 'action')}</span>}
        <button type="button" className="sl-btn sl-btn-sm" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>{expanded ? 'Close' : 'Minute'}</button>
      </div>

      {expanded && (
        <div className="sl-in" style={{ padding: '14px 16px', marginBottom: 12 }}>
          <div>
            <Label>Discussion / minute</Label>
            <textarea
              style={{ ...field, minHeight: 88, padding: '10px 12px', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.45 }}
              defaultValue={item.minute_note || ''}
              onBlur={(e) => onUpdate({ minute_note: e.target.value })}
              placeholder="What was discussed and agreed…"
            />
          </div>
          <div className="mt-3">
            <Label>Outcome</Label>
            <div className="flex gap-1.5 flex-wrap">
              {Object.keys(OUTCOME_META).map((key) => {
                const active = item.outcome === key;
                const meta = OUTCOME_META[key];
                return (
                  <ToneToggle key={key} on={active} tone={meta.tone} onClick={() => onUpdate({ outcome: active ? null : key })}>{meta.label}</ToneToggle>
                );
              })}
            </div>
          </div>

          {/* Actions for this item */}
          <div className="mt-3.5">
            <Label>Actions from this item</Label>
            {actions.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                {actions.map((a, i) => (
                  <ActionRow key={a.id} first={i === 0} action={a} onUpdate={(patch) => onUpdateAction(a.id, patch)} />
                ))}
              </div>
            )}
            <input
              style={field}
              aria-label="New action for this item"
              value={actionText}
              onChange={(e) => setActionText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { onAddAction(actionText); setActionText(''); } }}
              placeholder="Add an action and press Enter"
            />
          </div>

          <div className="mt-3 text-right">
            <button type="button" className="sl-btn sl-btn-sm" onClick={onDelete} style={{ color: 'var(--sl-short-fg)' }}>Delete item</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ActionRow({ action, onUpdate, first }) {
  const done = action.status === 'done';
  const inProgress = action.status === 'in_progress';
  return (
    <div className="flex items-center gap-2.5 flex-wrap" style={{ padding: '10px 0', borderTop: first ? 0 : '1px solid var(--sl-line)', opacity: done ? 0.62 : 1, transition: 'opacity 0.2s' }}>
      <Check size={26} done={done} onClick={() => onUpdate({ status: done ? 'open' : 'done' })} />
      <span style={{ flex: '1 1 150px', minWidth: 0, color: 'var(--g-text-hi)', textDecoration: done ? 'line-through' : 'none', overflowWrap: 'anywhere' }}>
        {action.description}
      </span>
      {done ? (
        <button type="button" className="sl-btn sl-btn-sm" onClick={() => onUpdate({ status: 'open' })}>Undo</button>
      ) : (
        <>
          <ToneToggle on={inProgress} tone="tight" onClick={() => onUpdate({ status: inProgress ? 'open' : 'in_progress' })}>
            {inProgress ? 'In progress' : 'Start'}
          </ToneToggle>
          <input
            style={{ ...fieldSm, flex: 'none', width: 140 }}
            aria-label="Assigned to"
            value={action.assignee_name || ''}
            onChange={(e) => onUpdate({ assignee_name: e.target.value })}
            placeholder="Assign to…"
          />
        </>
      )}
    </div>
  );
}
