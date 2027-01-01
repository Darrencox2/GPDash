'use client';
import { useState, useEffect } from 'react';
import { confirmDialog, Input } from '@/components/ui';
import { Seg, Chip } from '@/components/ui/slate';
import SidePanel from './SidePanel';

// SlotFilter: a cog and the side panel it opens, for choosing which
// appointment slot types count towards a figure (urgent on the day, routine
// capacity, one capacity card). The urgent one also names the slot types
// that mark the duty doctor; a capacity card's also holds the card's own
// settings.

const COG = 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 00-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1112 8.4a3.6 3.6 0 010 7.2z';

// ── The cog ──────────────────────────────────────────────────────────────
// Carries the number of slot types ticked, so a filter that is in force
// shows without opening it.
export function SlotFilterButton({ overrides, setOverrides, knownSlotTypes, show, setShow, initialOverrides, title }) {
  const selectedCount = overrides ? Object.values(overrides).filter(Boolean).length : 0;
  const name = title || 'Slot filter';
  return (
    <button
      type="button"
      onClick={() => {
        if (!show && !overrides) {
          if (initialOverrides) {
            setOverrides(initialOverrides);
          } else {
            const o = {}; (knownSlotTypes || []).forEach(s => { o[s] = false; }); setOverrides(o);
          }
        }
        setShow(!show);
      }}
      className="sl-btn sl-btn-sm max-sm:!min-h-[44px] max-sm:!min-w-[44px]"
      style={{ padding: selectedCount > 0 ? '0 9px' : 0, minWidth: 34, gap: 6, flex: 'none' }}
      aria-haspopup="dialog"
      aria-expanded={show}
      aria-label={`${name}${selectedCount > 0 ? `, ${selectedCount} slot type${selectedCount === 1 ? '' : 's'} selected` : ''}`}
      title={`${name}${selectedCount > 0 ? ` (${selectedCount} selected)` : ''}`}
    >
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d={COG} /></svg>
      {selectedCount > 0 && <span aria-hidden="true" style={{ fontSize: 12, fontWeight: 600, color: 'var(--g-text-soft)' }}>{selectedCount}</span>}
    </button>
  );
}

const blockStyle = { padding: '14px 20px', borderBottom: '1px solid var(--sl-line)', display: 'flex', flexDirection: 'column', gap: 12 };
const rowStyle = (on) => ({ display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, padding: '4px 10px', borderRadius: 8, cursor: 'pointer', background: on ? 'var(--sl-mute-soft)' : 'transparent', color: on ? 'var(--g-text-max)' : 'var(--g-text-soft)' });
const boxStyle = { width: 18, height: 18, flex: 'none', cursor: 'pointer', accentColor: '#6366f1' };

// ── The panel ────────────────────────────────────────────────────────────
// `cardSettings` ({ card, palette, onChange, onDelete }, palette being
// [{ key, label, hex }]) adds the card's own settings above the slot types:
// title, colour, period, full width, remove.
// A whole-number percentage box that saves when left or on Enter, so a
// half-typed figure is never saved and the box can be cleared to retype.
function PctBox({ value, onCommit, label, disabled }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    if (text.trim() === '' || !Number.isFinite(n)) { setText(String(value)); return; }
    const v = Math.min(100, Math.max(0, n));
    setText(String(v));
    if (v !== value) onCommit(v);
  };
  return (
    <span className="sl-r" style={{ gap: 4 }}>
      <input type="number" inputMode="numeric" min="0" max="100" step="1" value={text} disabled={disabled} aria-label={label}
        onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        style={{ width: 64, minHeight: 40, padding: '0 8px', borderRadius: 8, fontSize: 14, textAlign: 'right', background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-max)' }} />
      <span className="sl-d">%</span>
    </span>
  );
}

// `ringSettings` ({ windows: [{ label, ok, tight }], isDefault, onChange(i,
// patch), onReset }) adds the colour marks of the routine capacity rings.
export function SlotFilterPanel({ overrides, setOverrides, knownSlotTypes, activeSlotTypes, show, setShow, title, dutyDoctorSlot, setDutyDoctorSlot, cardSettings, ringSettings, readOnly = false }) {
  const [search, setSearch] = useState('');

  if (!show || !overrides) return null;

  const slots = (knownSlotTypes || []).slice().sort();
  const filteredSlots = search ? slots.filter(s => s.toLowerCase().includes(search.toLowerCase())) : slots;
  const selectedCount = Object.values(overrides).filter(Boolean).length;
  const totalCount = slots.length;

  // activeSlotTypes holds the slot types that have counts in the current
  // upload. knownSlotTypes is every slot type ever seen, so a name EMIS has
  // since renamed stays in it. One that is known but not active is stale:
  // it can be ticked, and ticking it does nothing.
  const activeSet = activeSlotTypes instanceof Set ? activeSlotTypes : new Set(activeSlotTypes || []);
  const hasActiveInfo = activeSet.size > 0;
  const isStale = (s) => hasActiveInfo && !activeSet.has(s);

  const dutyList = Array.isArray(dutyDoctorSlot) ? dutyDoctorSlot : (dutyDoctorSlot ? [dutyDoctorSlot] : []);
  const dutySelectedSet = new Set(dutyList);
  // The usual cause of "duty doctor not detected": a saved duty slot type
  // that the current upload no longer contains.
  const staleSelectedDuty = hasActiveInfo ? dutyList.filter(s => !activeSet.has(s)) : [];

  const setAll = (value) => { const o = {}; slots.forEach(s => { o[s] = value; }); setOverrides(o); };
  const staleTag = <Chip tone="mute" title="Not in the current EMIS export. Ticking it has no effect." style={{ fontSize: 12, padding: '0 6px' }}>not in export</Chip>;

  return (
    <SidePanel open onClose={() => setShow(false)} title={title || 'Slot filter'}
      subtitle={cardSettings ? 'The card and the slot types it counts' : ringSettings ? 'The ring colours and the slot types that count' : 'Tick the slot types that count here'} width="md">
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
        {readOnly && (
          <p className="sl-d" style={{ margin: 0, padding: '10px 20px', borderBottom: '1px solid var(--sl-line)', fontSize: 13 }}>You can look at this filter. Only people who can edit the practice can change it.</p>
        )}

        {cardSettings && (
          <div style={blockStyle}>
            <label style={{ display: 'block' }}>
              <span className="sl-k" style={{ display: 'block', marginBottom: 6 }}>Title</span>
              <Input type="text" value={cardSettings.card.title} onChange={e => cardSettings.onChange({ title: e.target.value })} />
            </label>

            <div role="group" aria-label="Card colour">
              <div className="sl-k" style={{ marginBottom: 6 }}>Colour</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {cardSettings.palette.map(c => {
                  const isActive = cardSettings.card.colour === c.key;
                  return (
                    <button key={c.key} type="button" onClick={() => cardSettings.onChange({ colour: c.key })} title={c.label} aria-label={c.label} aria-pressed={isActive}
                      style={{ width: 30, height: 30, borderRadius: 8, border: 0, cursor: 'pointer', background: c.hex, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#04130d', boxShadow: isActive ? '0 0 0 2px var(--g-panel), 0 0 0 4px var(--g-text-max)' : 'none' }}>
                      {isActive && <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="sl-k" style={{ marginBottom: 6 }}>Period</div>
              <Seg label="Period" options={[7, 14, 21, 28].map(d => ({ id: d, label: `${d} days` }))} value={cardSettings.card.days || 14} onChange={(d) => cardSettings.onChange({ days: d })} />
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', minHeight: 44 }}>
              <span style={{ flex: 1, lineHeight: 1.35 }}>
                <span style={{ display: 'block', color: 'var(--g-text-hi)' }}>Full width</span>
                <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>The card takes the whole row instead of half.</span>
              </span>
              <input type="checkbox" checked={!!cardSettings.card.fullWidth} onChange={e => cardSettings.onChange({ fullWidth: e.target.checked })} style={boxStyle} />
            </label>

            {cardSettings.onDelete && (
              <button type="button" className="sl-btn" style={{ color: 'var(--sl-short-fg)', alignSelf: 'flex-start' }}
                onClick={async () => {
                  if (await confirmDialog({ title: `Remove the ${cardSettings.card.title} card?`, message: 'The card and its slot type selection are removed from Today for everyone. The appointments themselves are not touched.', confirmLabel: 'Remove card', danger: true })) {
                    cardSettings.onDelete();
                    setShow(false);
                  }
                }}>
                Remove card
              </button>
            )}
          </div>
        )}

        {ringSettings && (
          <div style={{ ...blockStyle, gap: 8 }}>
            <div>
              <div className="sl-k" style={{ marginBottom: 4 }}>Ring colours</div>
              <p className="sl-d" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>Each ring is coloured by the share of its routine slots still free: green at or above the first figure, red below the second, amber between. Nearer weeks are always fuller, so each has its own.</p>
            </div>
            <div role="group" aria-label="Ring colours" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto', gap: '6px 14px', alignItems: 'center' }}>
              <span />
              <span className="sl-d" style={{ fontSize: 12 }}>Green from</span>
              <span className="sl-d" style={{ fontSize: 12 }}>Red below</span>
              {ringSettings.windows.map((w, i) => (
                <div key={w.label} style={{ display: 'contents' }}>
                  <span style={{ color: 'var(--g-text-hi)' }}>{w.label}</span>
                  <PctBox value={w.ok} disabled={readOnly} label={`${w.label}: green from this percentage free`} onCommit={(v) => ringSettings.onChange(i, { ok: v, tight: Math.min(w.tight, v) })} />
                  <PctBox value={w.tight} disabled={readOnly} label={`${w.label}: red below this percentage free`} onCommit={(v) => ringSettings.onChange(i, { tight: Math.min(v, w.ok) })} />
                </div>
              ))}
            </div>
            {!readOnly && !ringSettings.isDefault && (
              <button type="button" className="sl-link" style={{ alignSelf: 'flex-start' }} onClick={ringSettings.onReset}>Put back the standard figures</button>
            )}
          </div>
        )}

        {setDutyDoctorSlot && (
          <div style={{ ...blockStyle, gap: 8 }}>
            <div className="sl-sb">
              <span className="sl-r" style={{ gap: 8 }}>
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="var(--sl-tight)"><path d="M12 2l3 6.5 7 .9-5 4.9 1.3 7L12 17.8 5.7 21.3 7 14.3 2 9.4l7-.9z" /></svg>
                <span className="sl-k">Duty doctor slot types</span>
              </span>
              <span className="sl-d" style={{ fontSize: 13 }}>{dutySelectedSet.size} selected</span>
            </div>
            <p className="sl-d" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>Whoever holds one of these in a session is shown as that session&apos;s duty doctor.</p>

            {staleSelectedDuty.length > 0 && (
              <div role="alert" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--sl-short-soft)', color: 'var(--sl-short-fg)', fontSize: 13, lineHeight: 1.45 }}>
                <b>A selected duty slot type is not in the current export.</b>
                <div>Not found: <span className="sl-m" style={{ fontSize: 12 }}>{staleSelectedDuty.map(s => `"${s}"`).join(', ')}</span></div>
                <div>The duty doctor will not be detected from it. Untick it and choose a slot type that is in the export.</div>
              </div>
            )}

            <div style={{ maxHeight: 176, overflowY: 'auto', scrollbarWidth: 'thin', margin: '0 -10px' }}>
              {slots.length === 0 && <p className="sl-d" style={{ margin: '0 10px', fontSize: 13 }}>No slot types yet. They appear once an EMIS export has been uploaded.</p>}
              {slots.map(s => {
                const selected = dutySelectedSet.has(s);
                const stale = isStale(s);
                return (
                  <label key={s} style={rowStyle(selected)}>
                    <input type="checkbox" checked={selected} disabled={readOnly} style={boxStyle}
                      onChange={e => setDutyDoctorSlot(e.target.checked ? [...dutyList, s] : dutyList.filter(x => x !== s))} />
                    <span className="truncate" title={s} style={{ flex: 1, minWidth: 0 }}>{s}</span>
                    {stale && staleTag}
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ ...blockStyle, gap: 10, borderBottom: 0, paddingBottom: 6 }}>
          <div className="sl-sb" style={{ flexWrap: 'wrap' }}>
            <span className="sl-r" style={{ gap: 8 }}>
              <span className="sl-k">Slot types</span>
              <span className="sl-d" style={{ fontSize: 13 }} aria-live="polite">{selectedCount} of {totalCount} selected</span>
            </span>
            {!readOnly && totalCount > 0 && (
              <span className="sl-r" style={{ gap: 14 }}>
                <button type="button" className="sl-link" style={{ minHeight: 28 }} onClick={() => setAll(true)}>Select all</button>
                <button type="button" className="sl-link" style={{ minHeight: 28 }} onClick={() => setAll(false)}>Clear</button>
              </span>
            )}
          </div>
          {slots.length > 8 && (
            <Input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search slot types" aria-label="Search slot types" />
          )}
        </div>

        <div style={{ flex: 1, padding: '0 10px 10px' }}>
          {filteredSlots.length === 0 && (
            <p className="sl-d" style={{ margin: 0, padding: '18px 10px', textAlign: 'center' }}>
              {search ? `No slot types match "${search}".` : 'No slot types yet. They appear once an EMIS export has been uploaded.'}
            </p>
          )}
          {filteredSlots.map(slot => {
            const checked = !!overrides[slot];
            return (
              <label key={slot} style={rowStyle(checked)}>
                <input type="checkbox" checked={checked} disabled={readOnly} style={boxStyle}
                  onChange={e => setOverrides({ ...overrides, [slot]: e.target.checked })} />
                <span className="truncate" title={slot} style={{ flex: 1, minWidth: 0 }}>{slot}</span>
                {isStale(slot) && staleTag}
              </label>
            );
          })}
        </div>

        <div className="sl-sb" style={{ position: 'sticky', bottom: 0, padding: '12px 20px', borderTop: '1px solid var(--sl-line)', background: 'var(--g-panel)' }}>
          {!readOnly
            ? <button type="button" className="sl-link" style={{ minHeight: 28 }} title="Remove this selection and go back to the starting state" onClick={() => { setOverrides(null); setShow(false); }}>Reset filter</button>
            : <span />}
          <button type="button" className="sl-btn sl-btn-primary" onClick={() => setShow(false)}>Done</button>
        </div>
      </div>
    </SidePanel>
  );
}

// ── The cog and its panel together ───────────────────────────────────────
export default function SlotFilter({ overrides, setOverrides, knownSlotTypes, activeSlotTypes, title, initialOverrides, dutyDoctorSlot, setDutyDoctorSlot, readOnly, cardSettings, ringSettings, openRequest }) {
  const [show, setShow] = useState(false);
  // A nonce from a deep link (Settings, Page settings) opens the panel.
  useEffect(() => { if (openRequest) setShow(true); }, [openRequest]);
  const noop = () => {};
  const setOverridesGated = readOnly ? noop : setOverrides;
  const setDutyDoctorSlotGated = readOnly ? noop : setDutyDoctorSlot;
  const cardSettingsGated = readOnly ? null : cardSettings;
  return (
    <>
      <SlotFilterButton
        overrides={overrides}
        setOverrides={setOverridesGated}
        knownSlotTypes={knownSlotTypes}
        show={show}
        setShow={setShow}
        initialOverrides={initialOverrides}
        title={title}
      />
      <SlotFilterPanel
        overrides={overrides || {}}
        setOverrides={setOverridesGated}
        knownSlotTypes={knownSlotTypes}
        activeSlotTypes={activeSlotTypes}
        show={show}
        setShow={setShow}
        title={title}
        dutyDoctorSlot={dutyDoctorSlot}
        setDutyDoctorSlot={setDutyDoctorSlotGated}
        cardSettings={cardSettingsGated}
        ringSettings={ringSettings}
        readOnly={!!readOnly}
      />
    </>
  );
}
