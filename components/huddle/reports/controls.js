'use client';
// The small controls the reports landing page, the report builder and the
// schedule dialog share, drawn with the Slate kit classes so all three read
// as one design.
import { useState, useEffect, useRef, useId } from 'react';

export const FIELD_STYLE = { minHeight: 40, padding: '0 10px', fontSize: 14, color: 'var(--g-text-hi)' };

// The few rules the kit has no class for: hover on a tile that is a door,
// the card whose whole face is one button with a second button on top of
// it, and the 44px touch size on a phone. Scoped by the rp- prefix.
const CSS = `
.rp-door { display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; text-align: left; width: 100%; height: 100%; padding: 14px 16px; cursor: pointer; color: inherit; font: inherit; }
.rp-door, .rp-card { transition: border-color 0.12s, background-color 0.12s; }
.rp-door:hover, .rp-card:hover { border-color: var(--sl-btn-bd); background: color-mix(in srgb, var(--g-tile) 94%, var(--g-text-max)); }
.rp-chev { flex: none; color: var(--g-text-mid); transition: transform 0.12s, color 0.12s; }
.rp-door:hover .rp-chev, .rp-door:focus-visible .rp-chev, .rp-card:hover .rp-chev { color: var(--g-text-max); transform: translateX(2px); }
.rp-card { position: relative; }
.rp-main { background: none; border: 0; padding: 0; margin: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; min-width: 0; }
.rp-main:not(.rp-stretch):hover b { text-decoration: underline; text-underline-offset: 3px; }
.rp-stretch::after { content: ''; position: absolute; inset: 0; border-radius: 12px; }
.rp-stretch:focus-visible { outline: none; }
.rp-stretch:focus-visible::after { outline: 2px solid var(--accent, #6366f1); outline-offset: 2px; }
.rp-over { position: relative; z-index: 1; }
.rp-star { flex: none; width: 36px; height: 36px; margin: -8px; display: inline-flex; align-items: center; justify-content: center; background: none; border: 0; border-radius: 8px; cursor: pointer; }
.rp-star:hover { background: var(--sl-hover); }
.rp-icon { flex: none; min-width: 32px; min-height: 32px; display: inline-flex; align-items: center; justify-content: center; background: none; border: 0; border-radius: 8px; cursor: pointer; color: var(--g-text-mid); padding: 0; }
.rp-icon:hover:not(:disabled) { background: var(--sl-hover); color: var(--g-text-max); }
.rp-icon:disabled { opacity: 0.3; cursor: default; }
.rp-seg > button { min-height: 32px; padding: 0 10px; font-size: 13px; }
.rp-seg > button:disabled { opacity: 0.4; cursor: not-allowed; }
.rp-pick { min-height: 32px; padding: 0 10px; font-size: 13px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.rp-fold { min-height: 36px; }
.rp-bar { display: block; width: 100%; padding: 0; border: 0; background: none; cursor: pointer; border-radius: 6px; }
.rp-bar:hover .rp-fill, .rp-segm:hover { filter: brightness(1.12); }
.rp-segm { height: 100%; padding: 0; border: 0; cursor: pointer; }
.rp-rowbtn { background: none; border: 0; padding: 0; font: inherit; color: var(--g-text-hi); cursor: pointer; text-align: left; text-decoration: underline; text-decoration-color: var(--sl-btn-bd); text-underline-offset: 3px; }
.rp-rowbtn:hover { text-decoration-color: currentColor; }
.rp-tr { cursor: pointer; }
.rp-tr:hover > * { background: var(--sl-hover); }
.rp-pt { cursor: pointer; outline: none; }
.rp-pt:focus-visible circle { stroke: var(--accent, #6366f1); stroke-width: 3; }
.rp-sheet { max-height: var(--rp-sheet-h, 94vh); }
@media (max-width: 767px) {
  .rp-scope .sl-btn-sm, .rp-seg > button, .rp-pick, .rp-fold { min-height: 44px; }
  .rp-scope .sl-link { min-height: 44px; display: inline-flex; align-items: center; }
  .rp-star { width: 44px; height: 44px; margin: -10px; }
  .rp-icon { min-width: 44px; min-height: 44px; }
  .rp-backdrop { padding: 0 !important; }
  .rp-sheet { max-height: none; height: 100dvh; max-width: none !important; border-radius: 0 !important; border: 0 !important; }
}
`;
export function ReportStyles() {
  return <style>{CSS}</style>;
}

// A dialog's manners: focus moves into it, Tab stays inside it, Escape
// closes it, and focus goes back to whatever opened it. Returns the ref to
// put on the element with role="dialog".
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
export function useDialog(onClose) {
  const ref = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const opener = document.activeElement;
    const list = () => Array.from(el.querySelectorAll(FOCUSABLE)).filter((n) => n.offsetParent !== null);
    if (!el.contains(document.activeElement)) (el.querySelector('[data-autofocus]') || list()[0] || el).focus();
    const onKey = (e) => {
      // A confirmation opened from this dialog sits on top of it and owns
      // the keyboard until it is answered.
      if (Array.from(document.querySelectorAll('[aria-modal="true"]')).some((d) => d !== el && !el.contains(d) && !d.contains(el))) return;
      if (e.key === 'Escape') { e.preventDefault(); close.current?.(); return; }
      if (e.key !== 'Tab') return;
      const f = list();
      if (!f.length) { e.preventDefault(); return; }
      const first = f[0], last = f[f.length - 1], inside = el.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
  }, []);
  return ref;
}

// Line icons, drawn rather than typed so they look the same everywhere.
const ICONS = {
  chevron: 'M9 6l6 6-6 6',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  pause: 'M9 5v14M15 5v14',
  play: 'M8 5l11 7-11 7z',
  bin: 'M4 7h16M10 11v6M14 11v6M6 7l1 12h10l1-12M9 7V4h6v3',
};
export function Icon({ name, size = 16 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}>
      <path d={ICONS[name]} />
    </svg>
  );
}

// A caption above a control. With `htmlFor` it is the control's label.
export function Label({ children, style, htmlFor }) {
  const Tag = htmlFor ? 'label' : 'div';
  return <Tag htmlFor={htmlFor} className="sl-d" style={{ display: 'block', fontSize: 13, ...style }}>{children}</Tag>;
}

// One choice of several. Wraps rather than scrolls, because it sits in a
// narrow column; a disabled option stays visible, with the reason as its
// tooltip when one is given ({ id: reason } in `disabledWhy`).
export function Segmented({ options, value, onChange, disabledIds = [], disabledWhy = {}, label = 'Options' }) {
  return (
    <div role="group" aria-label={label} className="sl-seg rp-seg" style={{ flexWrap: 'wrap', padding: 3, alignSelf: 'flex-start' }}>
      {options.map((o) => {
        const disabled = disabledIds.includes(o.id);
        return (
          <button key={o.id} type="button" disabled={disabled} aria-pressed={value === o.id} title={disabled ? disabledWhy[o.id] : undefined} onClick={() => onChange(o.id)}>{o.label}</button>
        );
      })}
    </div>
  );
}

// Any number of several, each with its own colour dot. An empty selection
// means "all", which is what the first chip says.
export function ChipGroup({ options, selected, onChange, allLabel = 'Any', label }) {
  const toggle = (id) => {
    const set = new Set(selected || []);
    if (set.has(id)) set.delete(id); else set.add(id);
    onChange(Array.from(set));
  };
  const none = !selected || selected.length === 0;
  return (
    <div role="group" aria-label={label} className="flex items-center flex-wrap" style={{ gap: 6 }}>
      <button type="button" className="rp-pick" aria-pressed={none} onClick={() => onChange([])}
        style={{ background: none ? 'var(--sl-seg-on-bg)' : 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: none ? 'var(--sl-seg-on-fg)' : 'var(--g-text-soft)', fontWeight: none ? 600 : 400 }}>{allLabel}</button>
      {options.map((o) => {
        const on = (selected || []).includes(o.id);
        const tint = o.colour || 'var(--accent-2)';
        return (
          <button key={o.id} type="button" className="rp-pick" aria-pressed={on} onClick={() => toggle(o.id)}
            style={{ background: on ? `color-mix(in srgb, ${tint} 20%, var(--g-tile))` : 'var(--g-tile)', border: `1px solid ${on ? `color-mix(in srgb, ${tint} 60%, transparent)` : 'var(--sl-btn-bd)'}`, color: on ? 'var(--g-text-max)' : 'var(--g-text-soft)', fontWeight: on ? 600 : 400 }}>
            {o.colour && <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, background: o.colour, opacity: on ? 1 : 0.45 }} />}{o.label}
          </button>
        );
      })}
    </div>
  );
}

// A numbered step of the builder or the schedule dialog.
export function Step({ n, title, children }) {
  return (
    <section style={{ padding: '14px 16px', borderBottom: '1px solid var(--sl-line)' }}>
      <h3 className="sl-r" style={{ gap: 8, margin: '0 0 10px' }}>
        <span className="sl-m" aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 7, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, background: 'var(--sl-mute-soft)', color: 'var(--g-text-soft)' }}>{n}</span>
        <span className="sl-h" style={{ fontSize: 16, fontWeight: 500, color: 'var(--g-text-max)' }}>{title}</span>
      </h3>
      <div className="flex flex-col" style={{ gap: 8 }}>{children}</div>
    </section>
  );
}

// A group of controls that stays folded until it is wanted.
export function Disclosure({ title, badge, badgeLabel, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} className="sl-r w-full rp-fold"
        style={{ gap: 8, background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--g-text-hi)', fontSize: 14, fontWeight: 500 }}>
        <span className="sl-d" style={{ display: 'inline-flex', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.12s' }}><Icon name="chevron" size={14} /></span><span>{title}</span>
        {badge ? <span className="sl-chip sl-chip-over" aria-label={badgeLabel}>{badge}</span> : null}
      </button>
      {open && <div id={id} className="flex flex-col" style={{ gap: 8, padding: '4px 0 8px 22px' }}>{children}</div>}
    </div>
  );
}

// A tick box with its label, and an optional line of explanation.
export function Check({ label, hint, checked, onChange, disabled }) {
  return (
    <label className="flex items-start" style={{ gap: 10, cursor: disabled ? 'default' : 'pointer', minHeight: 28 }}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} style={{ width: 18, height: 18, flex: 'none', marginTop: 1, accentColor: '#6366f1' }} />
      <span className="min-w-0">
        <span className="block" style={{ fontSize: 14, color: disabled ? 'var(--g-text-mid)' : 'var(--g-text-hi)' }}>{label}</span>
        {hint && <span className="block sl-d" style={{ fontSize: 12, lineHeight: 1.35, marginTop: 1 }}>{hint}</span>}
      </span>
    </label>
  );
}
