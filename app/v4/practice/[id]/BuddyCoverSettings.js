'use client';

// BuddyCoverSettings — the public buddy page switch and the two workload
// weights of the buddy-cover algorithm.
//
// The weights live in practice_settings.buddy_settings, a JSON object the
// dashboard also writes other keys into. So a save reads the column
// fresh, changes its one key and writes it back, rather than writing the
// copy this page loaded with. The public switch is a column on the
// practices row. Both saves ask for the changed row back: the database
// answers a change it will not allow with "nothing updated", not an error.

import { useEffect, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { markSaved, NOT_ALLOWED } from './settingsStore';
import { FIELD_NUM, Note, PAD, PROSE, Row, SaveState, Switch } from './parts';

const supabase = createClient();

export default function BuddyCoverSettings({ practiceId, practiceSlug, initialSettings, initialPublic }) {
  const [settings, setSettings] = useState(initialSettings || {});
  const [savingField, setSavingField] = useState(null);
  const [savedField, setSavedField] = useState(null);
  const [error, setError] = useState('');
  const [publicEnabled, setPublicEnabled] = useState(!!initialPublic);
  // The address is built from where the page is being viewed, which is
  // only known in the browser.
  const [origin, setOrigin] = useState('');
  useEffect(() => { setOrigin(window.location.origin); }, []);

  const flashSaved = (field) => {
    markSaved();
    setSavedField(field);
    setTimeout(() => setSavedField((f) => (f === field ? null : f)), 1500);
  };

  async function saveSetting(field, value) {
    const was = settings;
    setSettings({ ...settings, [field]: value });
    // Both weights share the one status in the panel's header.
    setSavingField('weights');
    setError('');
    const fail = (message) => { setSavingField(null); setSettings(was); setError(`The weight was not saved. ${message}`); };
    const { data: row, error: readErr } = await supabase
      .from('practice_settings')
      .select('buddy_settings')
      .eq('practice_id', practiceId)
      .maybeSingle();
    if (readErr) { fail(readErr.message); return; }
    if (!row) { fail(NOT_ALLOWED); return; }
    const next = { ...(row.buddy_settings || {}), [field]: value };
    const { data, error: err } = await supabase
      .from('practice_settings')
      .update({ buddy_settings: next })
      .eq('practice_id', practiceId)
      .select('practice_id');
    if (err) { fail(err.message); return; }
    if (!data || data.length === 0) { fail(NOT_ALLOWED); return; }
    setSavingField(null);
    setSettings(next);
    flashSaved('weights');
  }

  // The public flag is on the practices row itself (it affects routing).
  async function togglePublic(next) {
    setPublicEnabled(next); // shown at once; put back if the save fails
    setSavingField('public');
    setError('');
    const { data, error: err } = await supabase
      .from('practices')
      .update({ buddy_cover_public: next })
      .eq('id', practiceId)
      .select('id');
    setSavingField(null);
    if (err || !data || data.length === 0) {
      setPublicEnabled(!next);
      setError(`The public page was not switched ${next ? 'on' : 'off'}. ${err ? err.message : NOT_ALLOWED}`);
      return;
    }
    flashSaved('public');
  }

  const absentWeight = settings.absentWeight ?? 2;
  const dayOffWeight = settings.dayOffWeight ?? 1;
  const publicUrl = practiceSlug ? `${origin}/buddy/${practiceSlug}` : '';
  const stateOf = (field) => (savingField === field ? 'saving' : savedField === field ? 'saved' : null);

  return (
    <>
      {error && <Note tone="short">{error}</Note>}

      <section className="sl-panel">
        <div className="sl-head">
          <h3 className="sl-title">Public buddy page</h3>
          <SaveState state={stateOf('public')} />
        </div>
        <div style={{ ...PAD, paddingTop: 4 }}>
          <Row label="Viewable without signing in"
            help={publicEnabled
              ? 'Anyone with the address can see today\'s buddy cover.'
              : 'Only signed-in members of this practice can see buddy cover.'}>
            <Switch checked={publicEnabled} onChange={togglePublic} disabled={savingField === 'public'}
              label="Public buddy page" onWord="On" offWord="Off" />
          </Row>
          {publicEnabled && publicUrl && (
            <Row label="Address" help="Paste this into EMIS so staff can open today's cover from there.">
              <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="sl-in sl-m"
                style={{ display: 'block', padding: '11px 12px', fontSize: 13, color: 'var(--g-text-hi)', textDecoration: 'underline', textUnderlineOffset: 2, overflowWrap: 'anywhere' }}>
                {publicUrl}
              </a>
            </Row>
          )}
          <Note tone="tight" style={{ marginTop: 12 }} title="What it shows.">
            Your clinicians&apos; names, initials and roles, who is in or away today, and who is covering whom.
            No patient data, ever. Switch it off and the address stops working at once.
          </Note>
        </div>
      </section>

      <section className="sl-panel">
        <div className="sl-head">
          <h3 className="sl-title">Workload weights</h3>
          <SaveState state={stateOf('weights')} />
        </div>
        <div style={PAD}>
          <p className="sl-d" style={PROSE}>
            How much each kind of cover counts towards a clinician&apos;s load when cover is shared out.
            A higher number makes that kind of cover weigh more.
          </p>
          <Weight id="bw-absent" label="Covering someone absent" description="File and action: the buddy acts on the absent clinician's results."
            value={absentWeight} onChange={(v) => saveSetting('absentWeight', v)} />
          <Weight id="bw-dayoff" label="Covering a day off" description="View only: the buddy keeps an eye on a colleague's results on their day off."
            value={dayOffWeight} onChange={(v) => saveSetting('dayOffWeight', v)} />
        </div>
      </section>

      <section className="sl-panel">
        <div className="sl-head"><h3 className="sl-title">How cover is shared out</h3></div>
        <div style={PAD}>
          <p style={PROSE}>
            <strong style={{ fontWeight: 600 }}>One each first.</strong> Everyone gets one person to cover before anyone gets two.
            The first-choice buddy is tried first, then the second choice, then anyone eligible.
          </p>
          <p style={{ ...PROSE, marginTop: 10 }}>
            <strong style={{ fontWeight: 600 }}>Then the lightest load.</strong> When several clinicians are covering the same number of people,
            the one with the lowest weighted load takes the next.
          </p>
          <div className="sl-in sl-m" style={{ marginTop: 14, padding: '11px 14px', fontSize: 13, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>
            load = (absent × {absentWeight}) + (day off × {dayOffWeight})
          </div>
        </div>
      </section>
    </>
  );
}

function Weight({ id, label, description, value, onChange }) {
  const min = 0.5; const max = 10;
  return (
    <Row label={label} htmlFor={id} help={description}>
      <div className="sl-r">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={0.5}
          value={value}
          onChange={(e) => onChange(Math.min(max, parseFloat(e.target.value) || min))}
          style={FIELD_NUM}
        />
        <span className="sl-d" style={{ fontSize: 13 }}>times each session covered</span>
      </div>
    </Row>
  );
}
