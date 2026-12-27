'use client';
// The small pieces the Team editors share: the dialog behaviour (focus kept
// inside, Escape, focus handed back), one form-control style, a switch and
// the autosave note. Kept beside the Team pages because the kit in
// components/ui/slate.js has no form controls of its own.
import { Children, cloneElement, useEffect, useId, useRef, useState } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
// Dialogs can stack (details over the table, a confirmation over either).
// Only the one on top answers the keyboard.
const stack = [];

// const ref = useDialog(onClose): put ref on the dialog element.
export function useDialog(onClose) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Read during the first render, before autoFocus moves the focus.
  const [opener] = useState(() => (typeof document !== 'undefined' ? document.activeElement : null));
  useEffect(() => {
    const node = ref.current;
    const token = {};
    stack.push(token);
    const items = () => (node ? [...node.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0) : []);
    if (node && !node.contains(document.activeElement)) (items()[0] || node).focus?.();
    const onKey = (e) => {
      if (stack[stack.length - 1] !== token) return;
      // The app's own confirmation sits above everything and has its own keys.
      if (document.querySelector('[data-ui-dialog]')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current?.(); return; }
      if (e.key !== 'Tab' || !node) return;
      const list = items();
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      const at = document.activeElement;
      if (!node.contains(at)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = stack.indexOf(token);
      if (i >= 0) stack.splice(i, 1);
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
  }, [opener]);
  return ref;
}

// One look for every text box and dropdown in the Team editors.
export const FIELD = {
  background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)',
  borderRadius: 10, minHeight: 44, padding: '0 12px', fontSize: 14, boxSizing: 'border-box',
  fontFamily: 'inherit', width: '100%', minWidth: 0,
};
// The same control inside a dense table row.
export const FIELD_SM = { ...FIELD, minHeight: 36, padding: '0 10px', borderRadius: 8 };

// A label above its one control, tied to it by id.
export function Labelled({ label, hint, children, style }) {
  const id = useId();
  const child = Children.only(children);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, ...style }}>
      <label htmlFor={child.props.id || id} style={{ fontSize: 13, fontWeight: 500, color: 'var(--g-text-soft)' }}>{label}</label>
      {child.props.id ? child : cloneElement(child, { id })}
      {hint && <span className="sl-d" style={{ fontSize: 13, lineHeight: 1.45 }}>{hint}</span>}
    </div>
  );
}

// On or off. The knob's side says which, so colour is not the only signal.
export function Switch({ on, onChange, label, disabled = false, title }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} title={title} disabled={disabled}
      onClick={() => onChange(!on)}
      style={{
        position: 'relative', width: 46, height: 26, padding: 0, flex: 'none', borderRadius: 999,
        background: on ? 'var(--accent-2, #6366f1)' : 'var(--sl-track)',
        border: `1px solid ${on ? 'var(--accent-2, #6366f1)' : 'var(--sl-btn-bd)'}`,
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.4 : 1,
        transition: 'background-color 0.15s, border-color 0.15s',
      }}>
      <span aria-hidden="true" style={{
        position: 'absolute', top: 2, left: on ? 22 : 2, width: 20, height: 20, borderRadius: '50%',
        background: '#ffffff', boxShadow: '0 0 0 1px rgba(15,23,42,0.18), 0 1px 2px rgba(0,0,0,0.35)', transition: 'left 0.15s',
      }} />
    </button>
  );
}

// Where an autosaving editor says how the last save went.
// state: 'idle' | 'dirty' | 'saving' | 'saved' | 'error'
export function SaveNote({ state, error, onRetry, idle = 'Changes save as you make them' }) {
  const failed = state === 'error';
  const text = failed ? (error || 'The change was not saved.')
    : state === 'saving' || state === 'dirty' ? 'Saving…'
    : state === 'saved' ? 'All changes saved' : idle;
  return (
    <span role={failed ? 'alert' : 'status'} className="sl-r" style={{ gap: 8, fontSize: 13, minWidth: 0, flexWrap: 'wrap', color: failed ? 'var(--sl-short-fg)' : state === 'saved' ? 'var(--sl-ok-fg)' : 'var(--g-text-mid)' }}>
      <span>{text}</span>
      {failed && onRetry && <button type="button" className="sl-btn sl-btn-sm" onClick={onRetry}>Try again</button>}
    </span>
  );
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
