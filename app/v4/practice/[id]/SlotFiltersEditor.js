'use client';

// Slot filters: which EMIS slot types count as urgent on the day and which
// as routine. The same two lists the cog on Today and Capacity planning
// edits (huddle_settings.savedSlotFilters.urgent / .routine), laid out as
// one row and one switch per slot type.

import { useEffect, useMemo, useState } from 'react';
import { loadHuddleSettings, saveHuddleSettings } from './settingsStore';

const LISTS = [
  { key: 'urgent', title: 'Urgent on the day' },
  { key: 'routine', title: 'Routine' },
];

export default function SlotFiltersEditor({ practiceId, practiceSlug, initialHuddleSettings }) {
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
      if (err) setError(`Could not load the current slot filters: ${err}`);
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
    const flip = (current) => {
      const before = current?.savedSlotFilters?.[key];
      // First change to a list: start it with every known type off, as the
      // cog on the dashboard does.
      const map = before ? { ...before } : Object.fromEntries(types.map((s) => [s, false]));
      map[slot] = !map[slot];
      return { ...current, savedSlotFilters: { ...(current?.savedSlotFilters || {}), [key]: map } };
    };
    setHs(flip);
    setError('');
    setBusy((n) => n + 1);
    const { hs: stored, error: err } = await saveHuddleSettings(practiceId, flip);
    setBusy((n) => n - 1);
    if (err) {
      setError(`Could not save: ${err}`);
      const fresh = await loadHuddleSettings(practiceId);
      if (!fresh.error) setHs(fresh.hs);
      return;
    }
    setHs(stored);
  }

  if (types.length === 0) {
    return (
      <section className="sl-panel" style={{ padding: '16px 20px' }}>
        {error && <ErrorNote>{error}</ErrorNote>}
        <p style={{ margin: 0, lineHeight: 1.5 }}>No slot types yet.</p>
        <p className="sl-d" style={{ margin: '4px 0 12px', lineHeight: 1.5 }}>
          The list fills in from the EMIS appointment report. Once a report has been uploaded, every slot type in it appears here to be counted or left out.
        </p>
        <a className="sl-btn" href={`/v4/practice/${practiceSlug}?tab=resources`}>TeamNet and imports</a>
      </section>
    );
  }

  return (
    <>
      {error && <ErrorNote>{error}</ErrorNote>}
      {types.length > 10 && (
        <div className="sl-r" style={{ flexWrap: 'wrap' }}>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a slot type"
            aria-label="Find a slot type"
            className="sl-in"
            style={{ flex: '1 1 240px', maxWidth: 360, minHeight: 44, padding: '0 14px', fontSize: 14, color: 'var(--g-text-hi)', outline: 'none' }}
          />
          <span className="sl-d" role="status" style={{ fontSize: 13 }}>
            {busy > 0 ? 'Saving…' : search ? `${types.filter(matches).length} of ${types.length} slot types` : `${types.length} slot types seen in EMIS reports`}
          </span>
        </div>
      )}
      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', alignItems: 'start' }}>
        {LISTS.map(({ key, title }) => {
          const map = saved[key] || null;
          const on = types.filter((s) => map?.[s]).length;
          const shown = ordered(key);
          return (
            <section key={key} className="sl-panel" aria-label={title}>
              <div className="sl-head" style={{ background: 'linear-gradient(180deg, var(--sl-mute-soft), transparent)' }}>
                <span style={{ lineHeight: 1.3 }}>
                  <h3 className="sl-title">{title}</h3>
                  <span className="sl-d" style={{ fontSize: 13 }}>
                    {map ? `${on} of ${types.length} slot types counted` : 'No list saved yet'}
                  </span>
                </span>
              </div>
              <div style={{ padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {shown.length === 0 && <span className="sl-d" style={{ padding: '6px 4px' }}>No slot type matches "{search}".</span>}
                {shown.map((slot) => {
                  const checked = !!map?.[slot];
                  return (
                    <button
                      key={slot}
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      onClick={() => toggle(key, slot)}
                      className="sl-in sl-r"
                      style={{ minHeight: 46, padding: '6px 12px', width: '100%', textAlign: 'left', cursor: 'pointer', color: 'var(--g-text-hi)', fontSize: 14 }}
                    >
                      <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{slot}</span>
                      <span className="sl-d" style={{ fontSize: 12, flex: 'none' }}>{checked ? 'Counted' : 'Not counted'}</span>
                      <span aria-hidden="true" style={{
                        flex: 'none', width: 38, height: 22, borderRadius: 11, boxSizing: 'border-box', padding: '0 3px',
                        display: 'flex', alignItems: 'center', justifyContent: checked ? 'flex-end' : 'flex-start',
                        background: checked ? 'var(--accent-2)' : 'var(--sl-mute-soft)',
                        border: checked ? '1px solid transparent' : '1px solid var(--sl-line)',
                      }}>
                        <span style={{ width: 16, height: 16, borderRadius: '50%', background: checked ? '#ffffff' : 'var(--g-text-mid)' }} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <p className="sl-d" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
        These are the same two lists as the cog on Today and Capacity planning. The duty doctor slot type is still chosen from the cog on{' '}
        <a className="sl-link" href={`/p/${practiceSlug}?section=huddle-today`}>Today</a>.
      </p>
    </>
  );
}

function ErrorNote({ children }) {
  return (
    <div role="alert" style={{ background: 'var(--sl-short-soft)', border: '1px solid var(--sl-short)', color: 'var(--sl-short-fg)', padding: '10px 14px', borderRadius: 12, fontSize: 14, marginBottom: 4 }}>
      {children}
    </div>
  );
}
