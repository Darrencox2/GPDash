'use client';

// TeamNetUrlEditor — the TeamNet calendar address and a "Sync now" button.
// The calendar feeds planned leave to Today, Buddy cover, Capacity planning
// and the rest, so it sits with the imports and not inside one feature.
// Drawn as the body of a panel; SettingsBody supplies the panel.

import { useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { markSaved, NOT_ALLOWED } from './settingsStore';
import { FIELD, Note, Row, SaveState, fmtDateTime } from './parts';

const supabase = createClient();

const looksLikeUrl = (v) => { try { return /^https?:$/.test(new URL(v).protocol); } catch { return false; } };

export default function TeamNetUrlEditor({ practiceId, initialUrl, lastSyncTime, plannedAbsenceCount }) {
  const [url, setUrl] = useState(initialUrl || '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null); // { tone, text }
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState('');
  // What is stored now, so leaving the box only saves a real change.
  const stored = useRef(initialUrl || '');

  async function saveUrl() {
    const value = url.trim();
    if (value !== url) setUrl(value);
    if (value === stored.current) return;
    if (value && !looksLikeUrl(value)) {
      setInvalid('That does not look like a web address. It should start with https://');
      return;
    }
    setSaving(true);
    setError('');
    const { data, error: err } = await supabase
      .from('practice_settings')
      .update({ teamnet_url: value || null })
      .eq('practice_id', practiceId)
      .select('practice_id');
    setSaving(false);
    if (err || !data || data.length === 0) {
      setError(`The address was not saved. ${err ? err.message : NOT_ALLOWED}`);
      return;
    }
    stored.current = value;
    markSaved();
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  async function syncNow() {
    if (!url) {
      setError('Enter a TeamNet calendar address first.');
      return;
    }
    setSyncing(true);
    setSyncStatus(null);
    setError('');
    try {
      const r = await fetch(`/api/v4/sync-teamnet?practice=${practiceId}`, {
        method: 'POST',
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`);
      if ((json.imported || 0) === 0) {
        const ev = json.eventsParsed ?? null;
        const cl = json.cliniciansConsidered ?? null;
        let why = '';
        if (ev === 0) why = ' The calendar returned no events, so the address may be wrong or expired.';
        else if (cl === 0) why = ' There are no clinicians on the team list to match against.';
        else if (ev != null) why = ` ${ev} calendar ${ev === 1 ? 'event was' : 'events were'} found, but none matched a clinician's name.`;
        setSyncStatus({ tone: 'tight', text: `Synced, but no leave was imported.${why}` });
      } else {
        setSyncStatus({ tone: 'ok', text: `Synced. ${json.imported} ${json.imported === 1 ? 'absence' : 'absences'} imported.` });
      }
    } catch (err) {
      setSyncStatus({ tone: 'short', text: `The sync failed. ${err.message}` });
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div>
      {error && <Note tone="short" style={{ marginBottom: 4 }}>{error}</Note>}
      <Row label="Calendar address" htmlFor="teamnet-url" top
        help="In TeamNet, open Diary, then Sync, and copy the calendar address. Planned leave is then read from it whenever the app is opened. It saves when you leave the box."
        error={invalid || null}>
        <div className="sl-r" style={{ flexWrap: 'wrap' }}>
          <input
            id="teamnet-url"
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setInvalid(''); }}
            onBlur={saveUrl}
            placeholder="https://teamnet.clarity.co.uk/Diary/Sync/..."
            aria-invalid={!!invalid}
            style={{ ...FIELD, flex: '1 1 260px', width: 'auto' }}
          />
          <SaveState state={saving ? 'saving' : saved ? 'saved' : null} />
        </div>
      </Row>
      <Row label="Sync"
        help={[
          lastSyncTime ? `Last synced ${fmtDateTime(lastSyncTime)}.` : 'Not synced yet.',
          plannedAbsenceCount > 0 ? `${plannedAbsenceCount} upcoming ${plannedAbsenceCount === 1 ? 'absence' : 'absences'}.` : null,
        ].filter(Boolean).join(' ')}>
        <button type="button" className="sl-btn" onClick={syncNow} disabled={!url || syncing}>
          {syncing ? 'Syncing…' : 'Sync now'}
        </button>
      </Row>
      {syncStatus && <Note tone={syncStatus.tone} style={{ marginTop: 8 }}>{syncStatus.text}</Note>}
    </div>
  );
}
