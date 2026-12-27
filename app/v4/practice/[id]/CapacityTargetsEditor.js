'use client';

// CapacityTargetsEditor — urgent expected slots per session per weekday +
// routine weekly target. Lives in the Demand model tab on the Practice page
// because these targets calibrate what "enough" capacity looks like, which
// is conceptually the demand side.
//
// Persists into practice_settings.huddle_settings JSONB:
//   { expectedCapacity: { Monday: { am, pm }, Tuesday: ... }, routineWeeklyTarget }

import { useEffect, useState } from 'react';
import { loadHuddleSettings, saveHuddleSettings } from './settingsStore';
import { FIELD_NUM, Note, PAD, PROSE, Row, SaveState } from './parts';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

export default function CapacityTargetsEditor({ practiceId, initialHuddleSettings, canEdit = true }) {
  const [hs, setHs] = useState(initialHuddleSettings || {});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  // The copy the page loaded with may be behind (slot filters changed on
  // this page, or anything changed on the dashboard), so read it again.
  useEffect(() => {
    let live = true;
    loadHuddleSettings(practiceId).then(({ hs: fresh, error: err }) => {
      if (!live) return;
      if (err) setError(`Could not load the current targets. ${err}`);
      else setHs(fresh);
    });
    return () => { live = false; };
  }, [practiceId]);

  // `change` takes the stored settings and returns them with this editor's
  // keys altered. It is applied to a fresh read, so nothing else stored in
  // huddle_settings is overwritten.
  async function persist(change) {
    if (!canEdit) return;
    const was = hs;
    setHs(change);
    setSaving(true);
    setError('');
    const { error: err } = await saveHuddleSettings(practiceId, change);
    setSaving(false);
    if (err) {
      // Show what is stored again, not the value that was refused.
      setError(`That change was not saved. ${err}`);
      const fresh = await loadHuddleSettings(practiceId);
      setHs(fresh.error ? was : fresh.hs);
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  function updateExpected(day, session, value) {
    persist((cur) => {
      const newExpected = { ...(cur.expectedCapacity || {}) };
      newExpected[day] = { ...(newExpected[day] || {}), [session]: parseInt(value) || 0 };
      return { ...cur, expectedCapacity: newExpected };
    });
  }

  function updateRoutine(value) {
    persist((cur) => ({ ...cur, routineWeeklyTarget: parseInt(value) || 0 }));
  }

  function updateConvRate(value) {
    persist((cur) => ({ ...cur, demandCapacity: { ...(cur.demandCapacity || {}), conversionRate: parseFloat(value) } }));
  }

  const convRate = hs?.demandCapacity?.conversionRate ?? 0.25;
  // A worked example so the slider's effect can be seen
  const sampleDemand = 130;
  const sampleTarget = Math.round(sampleDemand * convRate);
  const state = saving ? 'saving' : saved ? 'saved' : null;

  return (
    <>
      {error && <Note tone="short">{error}</Note>}
      {!canEdit && (
        <Note tone="tight">
          You can see these targets but not change them: only an owner, partner, practice manager or admin who is a member of this practice can.
        </Note>
      )}

      <section className="sl-panel">
        <div className="sl-head">
          <h3 className="sl-title">Urgent target on Today</h3>
          <SaveState state={state} />
        </div>
        <div style={PAD}>
          <p className="sl-d" style={PROSE}>
            The urgent gauge on Today is held against a target worked out from that day&apos;s predicted demand.
            This sets what share of requests usually need an urgent slot.
          </p>
          <Row label="Share of demand that is urgent" htmlFor="ct-ratio"
            help={`For example: ${sampleDemand} predicted requests at ${convRate.toFixed(2)} gives a target of ${sampleTarget} urgent slots.`}>
            <div className="sl-r" style={{ gap: 12 }}>
              <input
                id="ct-ratio"
                type="range"
                min={0.05}
                max={0.60}
                step={0.01}
                value={convRate}
                disabled={!canEdit}
                onChange={(e) => updateConvRate(e.target.value)}
                style={{ flex: 1, minWidth: 0, minHeight: 44, accentColor: 'var(--accent-2)' }}
              />
              <output htmlFor="ct-ratio" className="sl-in sl-m" style={{ flex: 'none', minWidth: 64, padding: '9px 12px', textAlign: 'center', fontWeight: 700, color: 'var(--g-text-hi)' }}>
                {convRate.toFixed(2)}
              </output>
            </div>
          </Row>
        </div>
      </section>

      <section className="sl-panel">
        <div className="sl-head">
          <h3 className="sl-title">Urgent slots expected each session</h3>
          <SaveState state={state} />
        </div>
        <div style={PAD}>
          <p className="sl-d" style={PROSE}>
            A fixed number for each weekday session. Capacity planning holds each session against it, and Today falls back to it
            when there is no prediction. A session at 90% or more of its number is on target, 80 to 89% is tight, and below 80% is short.
          </p>
          <div style={{ overflowX: 'auto', marginTop: 10 }}>
            <table className="sl-table" style={{ minWidth: 460 }}>
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">Session</span></th>
                  {DAYS.map((d) => <th key={d} scope="col" style={{ textAlign: 'center' }}><abbr title={d} style={{ textDecoration: 'none' }}>{d.slice(0, 3)}</abbr></th>)}
                </tr>
              </thead>
              <tbody>
                {['am', 'pm'].map((session) => {
                  const name = session === 'am' ? 'Morning' : 'Afternoon';
                  return (
                    <tr key={session}>
                      <th scope="row" style={{ whiteSpace: 'nowrap', fontWeight: 500 }}>{name}</th>
                      {DAYS.map((d) => (
                        <td key={d} style={{ textAlign: 'center', padding: '8px 4px' }}>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={999}
                            value={hs.expectedCapacity?.[d]?.[session] ?? ''}
                            disabled={!canEdit}
                            onChange={(e) => updateExpected(d, session, e.target.value)}
                            placeholder="0"
                            aria-label={`${d} ${name.toLowerCase()}, urgent slots expected`}
                            style={{ ...FIELD_NUM, width: 68, padding: '0 4px' }}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="sl-panel">
        <div className="sl-head">
          <h3 className="sl-title">Routine target</h3>
          <SaveState state={state} />
        </div>
        <div style={{ ...PAD, paddingTop: 4, paddingBottom: 6 }}>
          <Row label="Routine slots each week" htmlFor="ct-routine"
            help="The routine appointment slots you aim to offer in a week. Capacity planning judges each week's routine total against it; a week with a bank holiday is judged against a pro-rated figure.">
            <input
              id="ct-routine"
              type="number"
              inputMode="numeric"
              min={0}
              max={9999}
              value={hs.routineWeeklyTarget || ''}
              disabled={!canEdit}
              onChange={(e) => updateRoutine(e.target.value)}
              placeholder="e.g. 200"
              style={{ ...FIELD_NUM, width: 120 }}
            />
          </Row>
        </div>
      </section>
    </>
  );
}
