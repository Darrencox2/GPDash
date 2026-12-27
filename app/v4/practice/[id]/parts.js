'use client';

// The pieces every editor in Practice settings is laid out with, so the
// whole of Settings reads as one design: a form row (label left, control
// right, stacking on a phone), a note, a switch, a save state, and a dialog.
// Built from the Slate kit's classes and tokens; nothing here stores data.

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// A text input, select or textarea in the kit's control style.
export const FIELD = {
  minHeight: 44, padding: '0 12px', fontSize: 14, borderRadius: 10, width: '100%', boxSizing: 'border-box',
  background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)', fontFamily: 'inherit',
};
export const FIELD_MONO = { ...FIELD, fontFamily: 'var(--font-mono)' };
// A short numeric control (a count, a weight).
export const FIELD_NUM = { ...FIELD, width: 96, textAlign: 'center', fontVariantNumeric: 'tabular-nums' };

// The body of a panel.
export const PAD = { padding: '14px 20px 18px' };
// Running text is capped so a wide screen does not give 200-character lines.
export const PROSE = { margin: 0, lineHeight: 1.55, maxWidth: '70ch' };

// ─── Form row ────────────────────────────────────────────────────
// Label on the left, the control and its help text on the right. The two
// wrap onto separate lines when the panel is narrow (a phone).
export function Row({ label, htmlFor, help, error, children, top = false }) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="sl-row" style={{ flexWrap: 'wrap', alignItems: top ? 'flex-start' : 'center', gap: '8px 24px', padding: '14px 0' }}>
      <Label htmlFor={htmlFor} style={{ flex: '1 1 200px', maxWidth: 300, minWidth: 0, fontWeight: 500, color: 'var(--g-text-hi)', lineHeight: 1.4, paddingTop: top ? 11 : 0 }}>
        {label}
      </Label>
      <div style={{ flex: '2 1 260px', minWidth: 0 }}>
        {children}
        {help && <div className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 6, maxWidth: '70ch' }}>{help}</div>}
        {error && <FieldError>{error}</FieldError>}
      </div>
    </div>
  );
}

// A validation message under a control.
export function FieldError({ children, id }) {
  return <div id={id} role="alert" style={{ fontSize: 13, lineHeight: 1.45, marginTop: 6, color: 'var(--sl-short-fg)' }}>{children}</div>;
}

// ─── Note ────────────────────────────────────────────────────────
// tone: short (an error), tight (a warning), ok (it worked), mute (for
// information). An error is announced; the rest are polite.
export function Note({ tone = 'mute', children, style, title = null }) {
  const soft = tone === 'mute' ? 'var(--g-tile)' : `var(--sl-${tone}-soft)`;
  const ink = tone === 'mute' ? 'var(--g-text-soft)' : `var(--sl-${tone}-fg)`;
  return (
    <div role={tone === 'short' ? 'alert' : 'status'}
      style={{ background: soft, color: ink, border: `1px solid ${tone === 'mute' ? 'var(--sl-line)' : 'transparent'}`, borderRadius: 12, padding: '10px 14px', fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere', ...style }}>
      {title && <strong style={{ fontWeight: 600 }}>{title} </strong>}
      {children}
    </div>
  );
}

// ─── Save state ──────────────────────────────────────────────────
// 'saving' | 'saved' | null, said quietly at the end of a panel's header.
export function SaveState({ state }) {
  if (!state) return null;
  return (
    <span role="status" style={{ fontSize: 13, color: state === 'saved' ? 'var(--sl-ok-fg)' : 'var(--g-text-mid)' }}>
      {state === 'saving' ? 'Saving…' : 'Saved'}
    </span>
  );
}

// ─── Switch ──────────────────────────────────────────────────────
// A real button with role="switch"; the word beside it says the state so
// colour is never the only signal.
export function Switch({ checked, onChange, disabled = false, label, onWord = 'On', offWord = 'Off' }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => onChange(!checked)}
      className="sl-r"
      style={{ minHeight: 44, padding: '0 4px', gap: 10, background: 'transparent', border: 0, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, color: 'var(--g-text-soft)', fontSize: 14, fontFamily: 'inherit', flex: 'none' }}>
      <span aria-hidden="true">{checked ? onWord : offWord}</span>
      <SwitchTrack checked={checked} />
    </button>
  );
}
export function SwitchTrack({ checked }) {
  return (
    <span aria-hidden="true" style={{
      flex: 'none', width: 40, height: 24, borderRadius: 12, boxSizing: 'border-box', padding: '0 3px',
      display: 'flex', alignItems: 'center', justifyContent: checked ? 'flex-end' : 'flex-start',
      background: checked ? 'var(--accent-2)' : 'var(--sl-mute-soft)',
      border: checked ? '1px solid transparent' : '1px solid var(--sl-btn-bd)',
    }}>
      <span style={{ width: 16, height: 16, borderRadius: '50%', background: checked ? '#ffffff' : 'var(--g-text-mid)' }} />
    </span>
  );
}

// ─── Dialog ──────────────────────────────────────────────────────
// A modal panel: focus moves in, Tab stays inside, Escape and the
// backdrop close it (unless `busy`), and focus goes back to whatever
// opened it. `footer` is the row of buttons.
export function Dialog({ title, onClose, children, footer, tone = null, width = 520, busy = false }) {
  const titleId = useId();
  const boxRef = useRef(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!mounted) return undefined;
    const opener = document.activeElement;
    const box = boxRef.current;
    const first = box?.querySelector('[data-autofocus]') || box?.querySelector('input, select, textarea, button');
    first?.focus();
    return () => { if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus(); };
  }, [mounted]);

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !boxRef.current) return;
    const items = [...boxRef.current.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled);
    if (!items.length) return;
    const first = items[0]; const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  if (!mounted) return null;
  return createPortal(
    <div className="sl-page" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(2,6,23,0.62)', padding: 16 }}>
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}
        style={{ width: `min(${width}px, 100%)`, maxHeight: 'calc(100dvh - 32px)', display: 'flex', flexDirection: 'column', background: 'var(--g-panel)', border: `1px solid ${tone === 'short' ? 'var(--sl-short)' : 'var(--sl-edge)'}`, borderRadius: 16, boxShadow: '0 24px 64px -16px rgba(0,0,0,0.6)' }}>
        <div className="sl-sb" style={{ padding: '16px 12px 12px 22px', alignItems: 'flex-start' }}>
          <h2 id={titleId} className="sl-h" style={{ margin: 0, paddingTop: 6, fontSize: 20, fontWeight: 500, lineHeight: 1.25, color: tone === 'short' ? 'var(--sl-short-fg)' : 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{title}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="sl-btn" style={{ width: 44, padding: 0, flex: 'none', border: 0, background: 'transparent' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div style={{ padding: '0 22px', overflowY: 'auto', minHeight: 0 }}>{children}</div>
        <div className="flex gap-2 justify-end flex-wrap" style={{ padding: '18px 22px' }}>{footer}</div>
      </div>
    </div>,
    document.body
  );
}

// A destructive button: solid red once armed, as the confirm dialog draws it.
export const DANGER_BTN = { background: '#dc2626', borderColor: '#dc2626', color: '#ffffff', fontWeight: 600 };
// A quiet destructive button inside a row (Remove, Revoke).
export const DANGER_QUIET = { color: 'var(--sl-short-fg)' };

// ─── Facts ───────────────────────────────────────────────────────
// A short list of name and value pairs. items: [[label, value], ...];
// a pair whose value is null or undefined is left out.
export function Facts({ items, style }) {
  const rows = items.filter((it) => it && it[1] != null && it[1] !== false);
  if (!rows.length) return null;
  return (
    <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 200px) minmax(0, 1fr)', gap: '6px 16px', margin: 0, fontSize: 14, lineHeight: 1.45, ...style }}>
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: 'contents' }}>
          <dt className="sl-d">{label}</dt>
          <dd style={{ margin: 0, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// Dates and times in the house style: "16 Dec 2026", "16 Dec 2026, 09:12".
export function fmtDate(value) {
  if (!value) return '';
  const d = new Date(String(value).length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
export function fmtDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${fmtDate(d)}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
// "just now", "5 min ago", "3 h ago", "2 days ago", then the date.
export function fmtAgo(value) {
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return '';
  const min = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} h ago`;
  const day = Math.round(hr / 24);
  if (day < 7) return `${day} ${day === 1 ? 'day' : 'days'} ago`;
  return fmtDate(value);
}
