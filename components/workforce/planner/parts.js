'use client';
// The planner's small pieces: the dialog shell, the side popout, the
// contract mini-week, the segmented choice, a labelled number row and the
// add-a-person dialog. All presentational; the planner owns the state.
import { useEffect, useId, useRef, useState } from 'react';
import { WF_DAYS, WF_DAY_NAMES, WF_SESSIONS } from '@/lib/workforce';

const SESSION_LABEL = { am: 'AM', pm: 'PM' };
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const fieldStyle = { width: '100%', minHeight: 44, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', borderRadius: 10, color: 'var(--g-text-hi)', padding: '0 12px', fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' };
const labelStyle = { display: 'block', fontSize: 13, color: 'var(--g-text-mid)', margin: '14px 0 6px' };

export function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M2 2l10 10M12 2L2 12" />
    </svg>
  );
}

// A quiet square icon button (close, remove). `label` is what it is called.
export function IconButton({ label, onClick, children, size = 32, style }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="max-sm:!min-w-[44px] max-sm:!min-h-[44px]"
      style={{ width: size, height: size, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 0, borderRadius: 8, color: 'var(--g-text-mid)', cursor: 'pointer', padding: 0, ...style }}>
      {children}
    </button>
  );
}

// A modal dialog: named by its title, closes on Escape or a click outside,
// keeps Tab inside itself and hands focus back to whatever opened it.
export function Dialog({ title, onClose, children, width = 400 }) {
  const ref = useRef(null);
  const titleId = useId();
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement;
    const box = ref.current;
    const first = box?.querySelector('[data-autofocus]') || box?.querySelector(FOCUSABLE);
    first?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current?.(); return; }
      if (e.key !== 'Tab' || !box) return;
      const items = [...box.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const firstEl = items[0], lastEl = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === firstEl || !box.contains(document.activeElement))) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && (document.activeElement === lastEl || !box.contains(document.activeElement))) { e.preventDefault(); firstEl.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); if (opener && typeof opener.focus === 'function') opener.focus(); };
  }, []);
  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.6)', zIndex: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} className="sl-panel"
        style={{ width, maxWidth: '100%', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', boxShadow: '0 20px 60px rgba(2,6,23,0.5)' }}>
        <div className="sl-head" style={{ padding: '12px 12px 12px 20px' }}>
          <h2 id={titleId} className="sl-title">{title}</h2>
          <IconButton label="Close" onClick={onClose} size={36}><CloseIcon /></IconButton>
        </div>
        <div style={{ padding: '4px 20px 18px' }}>{children}</div>
      </div>
    </div>
  );
}

// A side panel that floats over the page. Not modal: the board stays usable
// behind it (people are dragged between the two). Escape closes it.
export function Popout({ title, sub, onClose, children, highlight }) {
  const titleId = useId();
  const ref = useRef(null);
  // Opening one moves the keyboard into it; closing hands focus back.
  useEffect(() => {
    const opener = document.activeElement;
    ref.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => { if (opener && document.contains(opener) && typeof opener.focus === 'function') opener.focus({ preventScroll: true }); };
  }, []);
  return (
    <section ref={ref} className="sl-panel" aria-labelledby={titleId}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
      style={{ overflow: 'visible', flexShrink: 0, boxShadow: '0 12px 40px rgba(2,6,23,0.45)', borderColor: highlight ? 'var(--accent-2)' : 'var(--sl-btn-bd)', background: highlight ? 'color-mix(in srgb, var(--accent-2) 10%, var(--g-panel))' : undefined }}>
      <div className="sl-head" style={{ padding: '10px 10px 10px 16px' }}>
        <div className="min-w-0">
          <h2 id={titleId} className="sl-title" style={{ fontSize: 16 }}>{title}</h2>
          {sub && <div className="sl-d" style={{ fontSize: 12 }}>{sub}</div>}
        </div>
        <IconButton label={`Close ${title}`} onClick={onClose} size={36}><CloseIcon /></IconButton>
      </div>
      <div style={{ padding: '12px 16px 16px' }}>{children}</div>
    </section>
  );
}

// Mon to Fri by AM and PM, one toggle per session. `who` names the person
// for the screen reader ("Alice Blackwell, Monday AM").
// `cell` is the square's size in px; without one it is 32px, and 44px on a phone.
export function MiniWeek({ pattern, onToggle, who = '', cell = null }) {
  return (
    <div role="group" aria-label={`Contracted sessions${who ? `, ${who}` : ''}`} className={cell ? undefined : '[--c:32px] max-sm:[--c:44px]'}
      style={{ ...(cell ? { '--c': `${cell}px` } : {}), display: 'grid', gridTemplateColumns: 'auto repeat(5, var(--c))', gap: 4, alignItems: 'center', justifyContent: 'start' }}>
      <span />
      {WF_DAYS.map((d) => <span key={d} aria-hidden="true" style={{ fontSize: 12, color: 'var(--g-text-mid)', textAlign: 'center' }}>{WF_DAY_NAMES[d].slice(0, 3)}</span>)}
      {WF_SESSIONS.map((s) => (
        <FragmentRow key={s}>
          <span aria-hidden="true" style={{ fontSize: 12, color: 'var(--g-text-mid)', paddingRight: 4 }}>{SESSION_LABEL[s]}</span>
          {WF_DAYS.map((d) => {
            const on = pattern?.[d]?.[s] === 'in';
            return (
              <button key={d} type="button" aria-pressed={on} onClick={() => onToggle(d, s)}
                aria-label={`${WF_DAY_NAMES[d]} ${SESSION_LABEL[s]}`} title={`${WF_DAY_NAMES[d]} ${SESSION_LABEL[s]}: ${on ? 'contracted' : 'not contracted'}`}
                style={{ width: 'var(--c)', height: 'var(--c)', borderRadius: 6, padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  background: on ? 'var(--accent)' : 'var(--g-tile)', border: `1px solid ${on ? 'var(--accent-2)' : 'var(--sl-btn-bd)'}`, color: '#fff' }}>
                {on && <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 6.5l2.5 2.5 4.5-5.5" /></svg>}
              </button>
            );
          })}
        </FragmentRow>
      ))}
    </div>
  );
}
function FragmentRow({ children }) { return <>{children}</>; }

// One choice of several, drawn as a row of buttons.
export function Choice({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1.5 flex-wrap">
      {options.map(([v, l]) => {
        const on = value === v;
        return (
          <button key={v} type="button" aria-pressed={on} onClick={() => onChange(v)}
            style={{ flex: '1 1 0', minHeight: 44, padding: '0 8px', fontSize: 13, whiteSpace: 'nowrap', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', fontWeight: on ? 600 : 400,
              border: `1px solid ${on ? 'var(--accent-2)' : 'var(--sl-btn-bd)'}`, background: on ? 'var(--accent-soft)' : 'var(--g-tile)', color: on ? 'var(--accent-text)' : 'var(--g-text-soft)' }}>{l}</button>
        );
      })}
    </div>
  );
}

// A labelled number, with an optional colour key before the label.
export function NumRow({ label, value, onChange, colour, min = 0, suffix }) {
  return (
    <label className="flex items-center gap-2" style={{ minHeight: 44 }}>
      {colour && <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 3, background: colour, flexShrink: 0 }} />}
      <span style={{ flex: 1, fontSize: 13, color: 'var(--g-text-soft)' }}>{label}</span>
      <input type="number" min={min} value={value} onChange={(e) => onChange(e.target.value)} className="sl-m"
        style={{ ...fieldStyle, width: 72, minHeight: 40, padding: '0 8px', textAlign: 'right' }} />
      {suffix && <span className="sl-d" style={{ fontSize: 12 }}>{suffix}</span>}
    </label>
  );
}

// Add someone who is not on the staff register (a hire being weighed up, a
// locum). Planner only; nothing is written to the live records.
export function AddStaffDialog({ roles, onClose, onAdd }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState(roles[0] || 'GP');
  const [pattern, setPattern] = useState(() => { const p = {}; for (const d of WF_DAYS) p[d] = { am: 'off', pm: 'off' }; return p; });
  const toggle = (d, s) => setPattern((prev) => ({ ...prev, [d]: { ...prev[d], [s]: prev[d][s] === 'in' ? 'off' : 'in' } }));
  const nameId = useId(), roleId = useId();
  const count = WF_DAYS.reduce((n, d) => n + WF_SESSIONS.filter((s) => pattern[d][s] === 'in').length, 0);
  const submit = (e) => { e.preventDefault(); if (name.trim()) onAdd(name.trim(), role.trim() || 'Other', pattern); };
  return (
    <Dialog title="Add a person to the plan" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="sl-d" style={{ fontSize: 13, margin: '8px 0 0', lineHeight: 1.45 }}>For trying out a hire or a locum. They exist only in the planner, not on the staff register.</p>
        <label htmlFor={nameId} style={labelStyle}>Name</label>
        <input id={nameId} data-autofocus type="text" value={name} placeholder="Dr New Partner" onChange={(e) => setName(e.target.value)} style={fieldStyle} />
        <label htmlFor={roleId} style={labelStyle}>Role</label>
        <select id={roleId} value={role} onChange={(e) => setRole(e.target.value)} style={{ ...fieldStyle, cursor: 'pointer' }}>
          {roles.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <div style={labelStyle}>Contracted sessions</div>
        <MiniWeek pattern={pattern} onToggle={toggle} who={name.trim() || 'new person'} cell={44} />
        <p className="sl-d" style={{ fontSize: 12, margin: '8px 0 0', lineHeight: 1.45 }}>
          {count === 0 ? 'None chosen: they start on the bench as ad hoc cover, to be dragged in where needed.' : `${count} session${count === 1 ? '' : 's'} a week. They are placed on the board in those sessions.`}
        </p>
        <div className="flex justify-end gap-2" style={{ marginTop: 16 }}>
          <button type="button" className="sl-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="sl-btn sl-btn-primary" disabled={!name.trim()}>Add person</button>
        </div>
      </form>
    </Dialog>
  );
}
