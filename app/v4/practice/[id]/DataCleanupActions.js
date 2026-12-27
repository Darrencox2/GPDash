'use client';

// DataCleanupActions — clears one kind of stored data at a time, without
// deleting the practice. Lives in the Danger zone. Each action asks first
// and says what will be lost.
//
// The database only lets an admin member of the practice change these
// rows and answers a refused change with "nothing updated", so each write
// asks for the changed row back and an empty answer is reported as a
// failure instead of as "cleared".

import { useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { createClient } from '@/utils/supabase/client';
import { useRouter } from 'next/navigation';
import { markSaved, NOT_ALLOWED } from './settingsStore';
import { DANGER_QUIET, Note } from './parts';

const supabase = createClient();

export default function DataCleanupActions({ practiceId }) {
  const router = useRouter();
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const start = (key) => { setBusy(key); setError(''); setResult(null); };
  const fail = (what, message) => { setBusy(null); setError(`${what} was not cleared. ${message}`); };
  const done = (message) => { setBusy(null); markSaved(); setResult(message); router.refresh(); };

  // Read one JSON column of practice_settings, change it, write it back.
  async function rewriteColumn(column, what, change) {
    const { data, error: readErr } = await supabase
      .from('practice_settings')
      .select(column)
      .eq('practice_id', practiceId)
      .maybeSingle();
    if (readErr) { fail(what, readErr.message); return false; }
    if (!data) { fail(what, NOT_ALLOWED); return false; }
    const { data: rows, error: writeErr } = await supabase
      .from('practice_settings')
      .update({ [column]: change(data[column] || {}) })
      .eq('practice_id', practiceId)
      .select('practice_id');
    if (writeErr) { fail(what, writeErr.message); return false; }
    if (!rows || rows.length === 0) { fail(what, NOT_ALLOWED); return false; }
    return true;
  }

  async function clearRoomHistory() {
    if (!(await confirmDialog({
      title: 'Clear the room allocation history?',
      message: 'Every saved room allocation for past dates, and every one-day change to a room, is removed. The rooms themselves and who prefers which are kept. This cannot be undone.',
      confirmLabel: 'Clear room history',
      danger: true,
    }))) return;
    start('rooms');
    if (await rewriteColumn('room_allocation', 'The room allocation history', (ra) => ({ ...ra, allocationHistory: {}, dailyOverrides: {} }))) {
      done('The room allocation history has been cleared.');
    }
  }

  async function clearHuddleCsv() {
    if (!(await confirmDialog({
      title: 'Clear the EMIS appointment data?',
      message: 'Today, Capacity planning and Week review will be empty until a new EMIS report is uploaded on Today. This cannot be undone.',
      confirmLabel: 'Clear appointment data',
      danger: true,
    }))) return;
    start('csv');
    const { data, error: err } = await supabase
      .from('huddle_csv_data')
      .delete()
      .eq('practice_id', practiceId)
      .select('practice_id');
    if (err) { fail('The appointment data', err.message); return; }
    done(data && data.length > 0
      ? 'The EMIS appointment data has been cleared. Upload a new report on Today.'
      : 'Nothing was removed: either there was no appointment data, or the database did not allow it (only an admin member of the practice can clear it).');
  }

  async function clearBuddyHistory() {
    if (!(await confirmDialog({
      title: 'Clear the buddy cover history?',
      message: 'Every past day of buddy cover is removed, so Buddy cover and its reports start again from today. Buddy pairings and rules are kept. This cannot be undone.',
      confirmLabel: 'Clear buddy history',
      danger: true,
    }))) return;
    start('buddy');
    if (await rewriteColumn('extras', 'The buddy cover history', (extras) => ({ ...extras, allocationHistory: {} }))) {
      done('The buddy cover history has been cleared.');
    }
  }

  return (
    <div>
      {error && <Note tone="short" style={{ margin: '12px 0 4px' }}>{error}</Note>}
      {result && <Note tone="ok" style={{ margin: '12px 0 4px' }}>{result}</Note>}

      <CleanupRow
        title="Room allocation history"
        description="Saved room allocations for past dates and one-day room changes."
        busy={busy === 'rooms'} disabled={!!busy}
        onClick={clearRoomHistory}
      />
      <CleanupRow
        title="EMIS appointment data"
        description="The uploaded appointment report. Today and Capacity planning need a fresh upload afterwards."
        busy={busy === 'csv'} disabled={!!busy}
        onClick={clearHuddleCsv}
      />
      <CleanupRow
        title="Buddy cover history"
        description="Who covered whom on past days."
        busy={busy === 'buddy'} disabled={!!busy}
        onClick={clearBuddyHistory}
      />
    </div>
  );
}

function CleanupRow({ title, description, busy, disabled, onClick }) {
  return (
    <div className="sl-row" style={{ flexWrap: 'wrap', gap: '8px 16px' }}>
      <div style={{ flex: '1 1 240px', minWidth: 0, lineHeight: 1.4 }}>
        <div style={{ fontWeight: 500, color: 'var(--g-text-hi)' }}>{title}</div>
        <div className="sl-d" style={{ fontSize: 13 }}>{description}</div>
      </div>
      <button type="button" className="sl-btn" style={DANGER_QUIET} onClick={onClick} disabled={disabled} aria-label={`Clear: ${title}`}>
        {busy ? 'Clearing…' : 'Clear'}
      </button>
    </div>
  );
}
