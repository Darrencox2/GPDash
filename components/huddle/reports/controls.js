'use client';
// The small controls the report builder and the schedule dialog share,
// drawn with the Slate kit classes so both read as one design.
import { useState } from 'react';

export const FIELD_STYLE = { minHeight: 40, padding: '0 10px', fontSize: 14, color: 'var(--g-text-hi)', outline: 'none' };

// A caption above a control.
export function Label({ children, style }) {
  return <div className="sl-d" style={{ fontSize: 13, ...style }}>{children}</div>;
}

// One choice of several. Wraps rather than scrolls, because it sits in a
// narrow column; a disabled option stays visible so the reason can be read.
export function Segmented({ options, value, onChange, disabledIds = [], label = 'Options' }) {
  return (
    <div role="group" aria-label={label} className="sl-seg" style={{ flexWrap: 'wrap', padding: 3, alignSelf: 'flex-start' }}>
      {options.map((o) => {
        const disabled = disabledIds.includes(o.id);
        return (
          <button key={o.id} type="button" disabled={disabled} aria-pressed={value === o.id} onClick={() => !disabled && onChange(o.id)}
            style={{ minHeight: 32, padding: '0 10px', fontSize: 13, opacity: disabled ? 0.4 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }}>{o.label}</button>
        );
      })}
    </div>
  );
}

// Any number of several, each with its own colour dot. An empty selection
// means "all", which is what the first chip says.
export function ChipGroup({ options, selected, onChange, allLabel = 'Any', allowAll = true }) {
  const toggle = (id) => {
    const set = new Set(selected || []);
    if (set.has(id)) set.delete(id); else set.add(id);
    onChange(Array.from(set));
  };
  const none = !selected || selected.length === 0;
  const base = { minHeight: 32, padding: '0 10px', fontSize: 13, borderRadius: 8, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' };
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {allowAll && (
        <button type="button" aria-pressed={none} onClick={() => onChange([])}
          style={{ ...base, background: none ? 'var(--sl-seg-on-bg)' : 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: none ? 'var(--sl-seg-on-fg)' : 'var(--g-text-soft)', fontWeight: none ? 600 : 400 }}>{allLabel}</button>
      )}
      {options.map((o) => {
        const on = (selected || []).includes(o.id);
        return (
          <button key={o.id} type="button" aria-pressed={on} onClick={() => toggle(o.id)}
            style={{ ...base, background: on ? `color-mix(in srgb, ${o.colour || 'var(--accent-2)'} 20%, var(--g-tile))` : 'var(--g-tile)', border: `1px solid ${on ? `color-mix(in srgb, ${o.colour || 'var(--accent-2)'} 60%, transparent)` : 'var(--sl-btn-bd)'}`, color: on ? 'var(--g-text-max)' : 'var(--g-text-soft)' }}>
            {o.colour && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, background: o.colour, opacity: on ? 1 : 0.45 }} />}{o.label}
          </button>
        );
      })}
    </div>
  );
}

// A numbered step of the builder.
export function Step({ n, title, children, right }) {
  return (
    <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--sl-line)' }}>
      <div className="sl-sb" style={{ marginBottom: 10 }}>
        <span className="sl-r" style={{ gap: 8 }}>
          <span className="sl-m" aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 7, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, background: 'var(--sl-mute-soft)', color: 'var(--g-text-soft)' }}>{n}</span>
          <span className="sl-h" style={{ fontSize: 16, fontWeight: 500, color: 'var(--g-text-max)' }}>{title}</span>
        </span>
        {right}
      </div>
      <div className="flex flex-col" style={{ gap: 8 }}>{children}</div>
    </div>
  );
}

// A group of controls that stays folded until it is wanted.
export function Disclosure({ title, badge, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="sl-r w-full"
        style={{ gap: 8, minHeight: 36, background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--g-text-hi)', fontSize: 14, fontWeight: 500 }}>
        <span aria-hidden="true" className="sl-d" style={{ width: 12 }}>{open ? '▾' : '▸'}</span><span>{title}</span>
        {badge ? <span className="sl-chip sl-chip-over">{badge}</span> : null}
      </button>
      {open && <div className="flex flex-col" style={{ gap: 8, padding: '4px 0 8px 20px' }}>{children}</div>}
    </div>
  );
}

// A tick box with its label, and an optional line of explanation.
export function Check({ label, hint, checked, onChange, disabled }) {
  return (
    <label className="flex items-start" style={{ gap: 10, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1, minHeight: 28 }}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="accent-indigo-500" style={{ width: 16, height: 16, flex: 'none', marginTop: 2 }} />
      <span className="min-w-0">
        <span className="block" style={{ fontSize: 14, color: 'var(--g-text-hi)' }}>{label}</span>
        {hint && <span className="block sl-d" style={{ fontSize: 12, lineHeight: 1.35, marginTop: 1 }}>{hint}</span>}
      </span>
    </label>
  );
}
