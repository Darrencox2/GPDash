'use client';

// Slot filters: which EMIS slot types count as urgent on the day and which
// as routine. The same two lists the cog on Today and Capacity planning
// edits (huddle_settings.savedSlotFilters.urgent / .routine), laid out as
// one row and one switch per slot type.
//
// The database lets only an admin member of the practice change these
// (`canEdit`). Anyone else sees the lists without switches. A save that
// fails says why and the switch goes back to where it was.

import { useEffect, useMemo, useState } from 'react';
import { loadHuddleSettings, saveHuddleSettings } from './settingsStore';
import { FIELD, Note, SwitchTrack } from './parts';

const LISTS = [
  { key: 'urgent', title: 'Urgent on the day' },
  { key: 'routine', title: 'Routine' },
];

export default function SlotFiltersEditor({ practiceId, practiceSlug, initialHuddleSettings, canEdit = true }) {
  const [hs, setHs] = useState(initialHuddleSettings || {});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(0);
  const [search, setSearch] = useState('');

  // The copy the page loaded with may be behind (a change made on Today, or
  // on this page before switching away and back), so read it again.
  useEffect(() => {
    let live = true;
    loadHuddleSettings(practiceId).then(({ hs: fresh, error: err }) => {
      if (!live) return;
      if (err) setError(`Could not load the current slot filters. ${err}`);
      else { setHs(fresh); setOrderFrom(fresh?.savedSlotFilters || {}); }
    });
    return () => { live = false; };
  }, [practiceId]);

  const saved = hs?.savedSlotFilters || {};
  const types = useMemo(() => {
    const set = new Set(hs?.knownSlotTypes || []);
    LISTS.forEach(({ key }) => Object.keys(hs?.savedSlotFilters?.[key] || {}).forEach((s) => set.add(s)));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [hs]);
  const matches = (s) => !search || s.toLowerCase().includes(search.toLowerCase());
  // Each list shows the types it counts first. The order is taken when the
  // settings are read, not on every click, so a row does not jump away
  // from under the pointer as it is switched.
  const [orderFrom, setOrderFrom] = useState(initialHuddleSettings?.savedSlotFilters || {});
  const ordered = (key) => {
    const was = orderFrom?.[key] || {};
    return types.filter(matches).sort((a, b) => (was[b] ? 1 : 0) - (was[a] ? 1 : 0));
  };

  async function toggle(key, slot) {
    if (!canEdit) return;
    const flip = (current) => {
      const before = current?.savedSlotFilters?.[key];
      // First change to a list: start it with every known type off, as the
      // cog on the dashboard does.
      const map = before ? { ...before } : Object.fromEntries(types.map((s) => [s, false]));
      map[slot] = !map[slot];
      return { ...current, savedSlotFilters: { ...(current?.savedSlotFilters || {}), [key]: map } };
    };
    const was = hs;
    setHs(flip);
    setError('');
    setBusy((n) => n + 1);
    const { hs: stored, error: err } = await saveHuddleSettings(practiceId, flip);
    setBusy((n) => n - 1);
    if (err) {
      setError(`"${slot}" was not changed. ${err}`);
      // Back to what is stored; if that cannot be read either, back to
      // what was on screen before the click.
      const fresh = await loadHuddleSettings(practiceId);
      setHs(fresh.error ? was : fresh.hs);
      return;
    }
    setHs(stored);
  }

  if (types.length === 0) {
    return (
      <section className="sl-panel" style={{ padding: '16px 20px' }}>
        {error && <Note tone="short" style={{ marginBottom: 12 }}>{error}</Note>}
        <p style={{ margin: 0, lineHeight: 1.5 }}>No slot types yet.</p>
        <p className="sl-d" style={{ margin: '4px 0 12px', lineHeight: 1.5, maxWidth: '70ch' }}>
          The list fills in from the EMIS appointment report. Once a report has been uploaded, every slot type in it appears here to be counted or left out.
        </p>
        <a className="sl-btn" href={`/v4/practice/${practiceSlug}?tab=resources`}>TeamNet and imports</a>
      </section>
    );
  }

  const shownCount = types.filter(matches).length;
  return (
    <>
      {error && <Note tone="short">{error}</Note>}
      {!canEdit && (
        <Note tone="tight">
          You can see these lists but not change them: only an owner, partner, practice manager or admin who is a member of this practice can.
        </Note>
      )}
      <div className="sl-r" style={{ flexWrap: 'wrap', minHeight: 24 }}>
        {types.length > 10 && (
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a slot type"
            aria-label="Find a slot type"
            style={{ ...FIELD, flex: '1 1 240px', maxWidth: 360 }}
          />
        )}
        <span className="sl-d" role="status" style={{ fontSize: 13 }}>
          {busy > 0 ? 'Saving…' : search ? `${shownCount} of ${types.length} slot types` : `${types.length} slot ${types.length === 1 ? 'type' : 'types'} seen in EMIS reports. Changes save as you make them.`}
        </span>
      </div>
      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', alignItems: 'start' }}>
        {LISTS.map(({ key, title }) => {
          const map = saved[key] || null;
          const on = types.filter((s) => map?.[s]).length;
          const shown = ordered(key);
          return (
            <section key={key} className="sl-panel" aria-label={title}>
              <div className="sl-head">
                <span style={{ lineHeight: 1.3 }}>
                  <h3 className="sl-title">{title}</h3>
                  <span className="sl-d" style={{ fontSize: 13 }}>
                    {map ? `${on} of ${types.length} slot types counted` : (key === 'routine' ? 'No list saved yet. Until one is, the routine charts on Today count every slot type.' : 'No list saved yet')}
                  </span>
                </span>
              </div>
              <div style={{ padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {shown.length === 0 && <span className="sl-d" style={{ padding: '6px 4px' }}>No slot type matches &ldquo;{search}&rdquo;.</span>}
                {shown.map((slot) => {
                  const checked = !!map?.[slot];
                  const inner = (
                    <>
                      <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{slot}</span>
                      <span className="sl-d" style={{ fontSize: 13, flex: 'none' }}>{checked ? 'Counted' : 'Not counted'}</span>
                    </>
                  );
                  const rowStyle = { minHeight: 46, padding: '6px 12px', width: '100%', textAlign: 'left', color: 'var(--g-text-hi)', fontSize: 14, fontFamily: 'inherit' };
                  if (!canEdit) return <div key={slot} className="sl-in sl-r" style={rowStyle}>{inner}</div>;
                  return (
                    <button
                      key={slot}
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={`${slot}, ${title}`}
                      onClick={() => toggle(key, slot)}
                      className="sl-in sl-r"
                      style={{ ...rowStyle, cursor: 'pointer' }}
                    >
                      {inner}
                      <SwitchTrack checked={checked} />
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <p className="sl-d" style={{ margin: 0, fontSize: 13, lineHeight: 1.5, maxWidth: '70ch' }}>
        These are the same two lists as the cog on Today and Capacity planning. The duty doctor slot type is still chosen from the cog on{' '}
        <a className="sl-link" href={`/p/${practiceSlug}?section=huddle-today`}>Today</a>.
      </p>
    </>
  );
}
