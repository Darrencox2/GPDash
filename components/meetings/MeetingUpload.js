'use client';

import { useState, useRef, useId } from 'react';
import { createClient } from '@/utils/supabase/client';
import { useToast } from '@/components/ui';
import { Panel, Chip } from '@/components/ui/slate';
import { MEETING_TYPES, field, Label, ErrorNote, Empty } from './kit';

// Status per file: pending | extracting | review | filing | done | error
export default function MeetingUpload({ data, onFiled }) {
  const supabase = createClient();
  const toast = useToast();
  const practiceId = data?._v4?.practiceId || null;
  const userId = data?._v4?.userId || null;
  const fileRef = useRef(null);
  const [rows, setRows] = useState([]); // { id, file, name, status, result, error }

  const onPick = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const next = files.map((file, i) => ({
      id: `${Date.now()}-${i}`,
      file,
      name: file.name,
      status: 'pending',
      result: null,
      error: '',
    }));
    setRows((r) => [...r, ...next]);
    next.forEach((row) => extractOne(row));
    if (fileRef.current) fileRef.current.value = '';
  };

  const patchRow = (id, patch) =>
    setRows((r) => r.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const extractOne = async (row) => {
    patchRow(row.id, { status: 'extracting', error: '' });
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) throw new Error('You are signed out. Sign in again and retry.');

      const form = new FormData();
      form.append('practice_id', practiceId);
      form.append('file', row.file);

      // Direct fetch (the function now runs verify_jwt=false + handles its own
      // OPTIONS, so there is no preflight gate). We read the body as TEXT first
      // and parse defensively — supabase.functions.invoke throws an opaque
      // "Unexpected end of JSON input" if the body is ever empty.
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
      const res = await fetch(`${base}/functions/v1/extract-meeting-doc`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: form,
      });

      const raw = await res.text();
      let payload = null;
      if (raw) {
        try { payload = JSON.parse(raw); } catch { /* non-JSON body */ }
      }
      if (!res.ok) {
        throw new Error(payload?.error || `The document could not be read (the server answered ${res.status})${raw ? ': ' + raw.slice(0, 160) : ''}`);
      }
      if (!payload) throw new Error('The server returned an empty response');
      if (payload.error) throw new Error(payload.error);

      const s = payload.structured || {};
      patchRow(row.id, {
        status: 'review',
        result: {
          meeting_date: s.meeting_date || '',
          meeting_type: s.meeting_type || 'partners',
          title: s.title || row.name.replace(/\.(docx|pdf)$/i, ''),
          confidence: s.confidence || 'low',
          agenda_items: Array.isArray(s.agenda_items) ? s.agenda_items : [],
          actions: Array.isArray(s.actions) ? s.actions : [],
        },
      });
    } catch (e) {
      patchRow(row.id, { status: 'error', error: e?.message || 'This file could not be read' });
    }
  };

  // File a reviewed row: create the meeting, its agenda items, and actions.
  const fileOne = async (row) => {
    const r = row.result;
    if (!r?.meeting_date) { patchRow(row.id, { error: 'Set the date of the meeting before filing it.' }); return; }
    patchRow(row.id, { status: 'filing', error: '' });
    try {
      const { data: meeting, error: mErr } = await supabase
        .from('meetings')
        .insert({
          practice_id: practiceId,
          title: r.title?.trim() || 'Imported meeting',
          meeting_type: r.meeting_type,
          meeting_date: r.meeting_date,
          status: 'minuted',
          created_by: userId,
        })
        .select('id')
        .single();
      if (mErr) throw mErr;

      if (r.agenda_items.length) {
        const items = r.agenda_items.map((it, idx) => ({
          meeting_id: meeting.id,
          practice_id: practiceId,
          position: idx,
          title: (it.title || `Item ${idx + 1}`).slice(0, 300),
          minute_note: it.minute_note || null,
          outcome: ['decision', 'noted', 'deferred', 'action'].includes(it.outcome) ? it.outcome : null,
        }));
        const { error: iErr } = await supabase.from('agenda_items').insert(items);
        if (iErr) throw iErr;
      }

      if (r.actions.length) {
        const acts = r.actions.map((a) => ({
          practice_id: practiceId,
          meeting_id: meeting.id,
          description: (a.description || '').slice(0, 2000),
          assignee_name: a.assignee_name || null,
          created_by: userId,
        })).filter((a) => a.description);
        if (acts.length) {
          const { error: aErr } = await supabase.from('meeting_actions').insert(acts);
          if (aErr) throw aErr;
        }
      }

      patchRow(row.id, { status: 'done' });
      toast('Meeting filed', 'success');
      if (onFiled) onFiled();
    } catch (e) {
      patchRow(row.id, { status: 'review', error: `The meeting could not be filed: ${e?.message || 'the request failed'}` });
    }
  };

  const updateResult = (id, patch) =>
    setRows((r) => r.map((row) => (row.id === id ? { ...row, result: { ...row.result, ...patch } } : row)));

  return (
    <Panel
      title="Import"
      sub="Past agendas and minutes, as Word or PDF files"
      right={<>
        <button type="button" className="sl-btn" onClick={() => fileRef.current?.click()}>Choose files</button>
        <input ref={fileRef} type="file" accept=".docx,.pdf" multiple onChange={onPick} className="hidden" aria-label="Agendas and minutes to import" tabIndex={-1} />
      </>}
    >
      <div style={{ padding: '12px 20px 14px' }}>
        <p className="sl-d" style={{ fontSize: 13, margin: 0, maxWidth: '70ch', lineHeight: 1.45 }}>
          Choose past agendas or minutes (.docx or .pdf). Each one is read automatically. Check the date and details, then file it. Nothing is saved until you file it.
        </p>

        {rows.length === 0 && (
          <Empty title="No files yet" style={{ marginTop: 12, border: '1px dashed var(--sl-btn-bd)', borderRadius: 12 }}>
            Press Choose files and pick the agendas and minutes to bring in. Each becomes a closed meeting with its agenda items and actions.
          </Empty>
        )}

        <div className="flex flex-col gap-3" style={{ marginTop: rows.length ? 12 : 0 }}>
          {rows.map((row) => (
            <UploadRow
              key={row.id}
              row={row}
              onFile={() => fileOne(row)}
              onRetry={() => extractOne(row)}
              onChange={(patch) => updateResult(row.id, patch)}
            />
          ))}
        </div>
      </div>
    </Panel>
  );
}

const CONFIDENCE = { high: 'sure of the date', medium: 'fairly sure of the date', low: 'unsure of the date' };

function UploadRow({ row, onFile, onRetry, onChange }) {
  const { status, result, error, name } = row;
  const id = useId();
  const busy = status === 'pending' || status === 'extracting' || status === 'filing';

  return (
    <div className="sl-in" style={{ overflow: 'hidden' }}>
      <div className="sl-sb flex-wrap" style={{ padding: '12px 16px', minHeight: 44 }}>
        <div className="min-w-0" style={{ flex: '1 1 200px', lineHeight: 1.35 }}>
          <b className="block" title={name} style={{ fontWeight: 600, color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{name}</b>
          <span className="sl-d block" style={{ fontSize: 13 }} aria-live="polite">
            {status === 'pending' && 'Waiting to be read'}
            {status === 'extracting' && 'Reading the document…'}
            {status === 'review' && result && `Read: ${CONFIDENCE[result.confidence] || `confidence ${result.confidence}`}. Check the details below.`}
            {status === 'filing' && 'Filing…'}
            {status === 'done' && 'Filed as a closed meeting, with its agenda items and actions'}
            {status === 'error' && <span role="alert" style={{ color: 'var(--sl-short-fg)' }}>Not read: {error}</span>}
          </span>
        </div>
        {busy && <Chip tone="mute">{status === 'filing' ? 'Filing' : status === 'pending' ? 'Waiting' : 'Reading'}</Chip>}
        {status === 'done' && <Chip tone="ok">Filed</Chip>}
        {status === 'error' && <button type="button" className="sl-btn sl-btn-sm" onClick={onRetry} aria-label={`Retry ${name}`}>Retry</button>}
        {status === 'review' && <button type="button" className="sl-btn sl-btn-sm" onClick={onFile} aria-label={`File the meeting from ${name}`}>File meeting</button>}
      </div>

      {status === 'review' && result && (
        <div style={{ padding: '0 16px 14px', borderTop: '1px solid var(--sl-line)' }}>
          <ErrorNote style={{ marginTop: 12 }}>{error}</ErrorNote>
          {result.confidence === 'low' && (
            <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: 'var(--sl-tight-soft)', color: 'var(--sl-tight-fg)', fontSize: 13 }}>
              {result.meeting_date ? 'The date could not be read with confidence. Check it carefully before filing.' : 'No date was found in this document. Set the date of the meeting before filing it.'}
            </div>
          )}
          <div className="flex gap-3 flex-wrap mt-3">
            <div style={{ flex: '1 1 150px' }}>
              <Label htmlFor={`${id}-date`}>Date</Label>
              <input id={`${id}-date`} style={field} type="date" value={result.meeting_date} onChange={(e) => onChange({ meeting_date: e.target.value })} />
            </div>
            <div style={{ flex: '1 1 150px' }}>
              <Label htmlFor={`${id}-type`}>Type</Label>
              <select id={`${id}-type`} style={{ ...field, cursor: 'pointer' }} value={result.meeting_type} onChange={(e) => onChange({ meeting_type: e.target.value })}>
                {MEETING_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div style={{ flex: '2 1 220px' }}>
              <Label htmlFor={`${id}-title`}>Title</Label>
              <input id={`${id}-title`} style={field} value={result.title} onChange={(e) => onChange({ title: e.target.value })} />
            </div>
          </div>
          <div className="mt-3 sl-d" style={{ fontSize: 13 }}>
            {result.agenda_items.length} agenda item{result.agenda_items.length === 1 ? '' : 's'}
            {result.actions.length > 0 && ` and ${result.actions.length} action${result.actions.length === 1 ? '' : 's'}`} found.
            {result.agenda_items.length + result.actions.length > 0 ? ' They will be filed with the meeting.' : ' Only the meeting itself will be filed.'}
          </div>
        </div>
      )}
    </div>
  );
}
