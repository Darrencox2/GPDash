'use client';
// ─────────────────────────────────────────────────────────────────
// GPDash design system. One vocabulary for the whole app:
//   · Neutrals come from the --g-* theme tokens (flip light/dark).
//   · Shape comes from the --r-* scale (6 / 8 / 12 / pill).
//   · Type: Outfit = headings, DM Sans = body, Space Mono = data.
//   · Colour roles: emerald = act, indigo = selected, red = danger,
//     amber = warning. Everything else is neutral.
// Components here are the canonical versions — prefer these over
// bespoke inline styles in new or edited code.
// ─────────────────────────────────────────────────────────────────
import { useState, useEffect, useRef, createContext, useContext, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { onKeyActivate } from '@/lib/a11y';

const HEAD = "'Outfit', sans-serif";
const MONO = "'Space Mono', monospace";

const TOAST_INK = { success: '#34d399', error: '#f87171', warning: '#fbbf24' };

// ─── Toast System ────────────────────────────────────────────────
const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const addToast = useCallback((message, type = 'success', duration = 3000) => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), duration);
  }, []);

  // Portal straight onto document.body so toasts can never be clipped
  // by an ancestor's overflow/transform/backdrop-filter.
  const toastLayer = (
    <div role="status" aria-live="polite" aria-atomic="false" style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 2147483647, display: 'flex', flexDirection: 'column', gap: 8, pointerEvents: 'none', maxWidth: 'min(420px, calc(100vw - 32px))' }}>
      {toasts.map(t => (
        <div key={t.id} role={t.type === 'error' ? 'alert' : undefined} className="pointer-events-auto animate-slide-up" style={{
          display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', maxWidth: 420,
          borderRadius: 12, wordBreak: 'break-word', fontSize: 14, fontWeight: 500, lineHeight: 1.4,
          color: '#f8fafc', background: '#0b1220',
          border: '1px solid rgba(148,163,184,0.28)', boxShadow: '0 12px 32px -8px rgba(0,0,0,0.55)',
          borderLeft: `3px solid ${TOAST_INK[t.type] || TOAST_INK.success}`,
        }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={TOAST_INK[t.type] || TOAST_INK.success} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', marginTop: 1 }}>
            {t.type === 'error' ? <path d="M18 6L6 18M6 6l12 12" /> : t.type === 'warning' ? <path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /> : <path d="M20 6L9 17l-5-5" />}
          </svg>
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );

  return (
    <ToastContext.Provider value={addToast}>
      {children}
      {mounted && typeof document !== 'undefined' ? createPortal(toastLayer, document.body) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

// ─── Button ──────────────────────────────────────────────────────
// Variants are colour ROLES, not decorations:
//   primary  = the main action on the screen (indigo, one per screen)
//   success  = a positive confirm (green)
//   secondary= neutral action on a panel
//   ghost    = quiet/inline action
//   danger   = destructive
const BTN_VARIANTS = {
  primary:   { background: '#6366f1', color: '#fff', border: '1px solid #6366f1', fontWeight: 600 },
  success:   { background: '#059669', color: '#fff', border: '1px solid rgba(16,185,129,0.4)' },
  secondary: { background: 'var(--sl-btn-bg)', color: 'var(--g-text-hi)', border: '1px solid var(--sl-btn-bd)' },
  ghost:     { background: 'transparent', color: 'var(--g-text-mid)', border: '1px solid transparent' },
  danger:    { background: '#dc2626', color: '#fff', border: '1px solid rgba(239,68,68,0.4)' },
  accent:    { background: '#6366f1', color: '#fff', border: '1px solid #6366f1', fontWeight: 600 },
  // legacy aliases used by the CSV upload flow
  upload_fresh: { background: '#059669', color: '#fff', border: '1px solid rgba(16,185,129,0.4)' },
  upload_stale: { background: '#dc2626', color: '#fff', border: '1px solid rgba(239,68,68,0.4)' },
};
const BTN_SIZES = {
  xs: { padding: '0 9px',  minHeight: 28, fontSize: 12, gap: 4, borderRadius: 7 },
  sm: { padding: '0 12px', minHeight: 36, fontSize: 13, gap: 6, borderRadius: 8 },
  md: { padding: '0 14px', minHeight: 44, fontSize: 14, gap: 8, borderRadius: 10 },
  lg: { padding: '0 18px', minHeight: 48, fontSize: 15, gap: 8, borderRadius: 10 },
};

export function Button({ children, variant = 'primary', size = 'md', className = '', disabled, style, ...props }) {
  const v = BTN_VARIANTS[variant] || BTN_VARIANTS.primary;
  const s = BTN_SIZES[size] || BTN_SIZES.md;
  return (
    <button
      className={`inline-flex items-center justify-center font-medium transition-all duration-150 hover:brightness-110 active:brightness-95 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:brightness-100 ${className}`}
      style={{ ...v, ...s, cursor: disabled ? 'not-allowed' : 'pointer', ...style }}
      disabled={disabled}
      {...props}
    >{children}</button>
  );
}

// ─── Card ────────────────────────────────────────────────────────
export function Card({ children, className = '', padding = true, style, ...props }) {
  return (
    <div className={`${padding ? 'p-5' : ''} ${className}`} style={{ background: 'var(--g-panel)', border: '1px solid var(--sl-edge)', borderRadius: 16, boxShadow: 'var(--sl-shadow)', overflow: 'hidden', ...style }} {...props}>
      {children}
    </div>
  );
}

// Card header band. accent='ink' gives the signature gradient band used
// on Buddy/Rota cards; coloured accents stay for semantic headers.
export function CardHeader({ children, className = '', accent, style }) {
  const accents = {
    ink:    {},
    red:    { boxShadow: 'inset 3px 0 0 var(--sl-short)' },
    blue:   { boxShadow: 'inset 3px 0 0 var(--sl-over)' },
    amber:  { boxShadow: 'inset 3px 0 0 var(--sl-tight)' },
    purple: { boxShadow: 'inset 3px 0 0 #818cf8' },
  };
  return (
    <div className={className} style={{ padding: '14px 20px', borderBottom: '1px solid var(--sl-line)', ...(accents[accent] || {}), ...style }}>
      {children}
    </div>
  );
}

export function CardTitle({ children, sub }) {
  return (
    <div>
      <div style={{ fontFamily: HEAD, fontSize: 18, fontWeight: 500, color: 'var(--g-text-max)', lineHeight: 1.25 }}>{children}</div>
      {sub && <div style={{ fontSize: 13, color: 'var(--g-text-mid)', marginTop: 1 }}>{sub}</div>}
    </div>
  );
}

// ─── Page Header ─────────────────────────────────────────────────
// The one page-level header: Outfit title, muted subtitle, actions right.
export function PageHeader({ title, subtitle, actions, children, className = '' }) {
  return (
    <div className={`flex items-center justify-between gap-x-4 gap-y-2 flex-wrap mb-4 ${className}`}>
      <div className="min-w-0">
        <h1 style={{ fontFamily: HEAD, fontSize: 26, fontWeight: 500, letterSpacing: '-0.01em', color: 'var(--g-text-max)', margin: 0, lineHeight: 1.15 }}>{title}</h1>
        {subtitle && <p style={{ fontSize: 14, color: 'var(--g-text-mid)', margin: '3px 0 0', lineHeight: 1.4, maxWidth: 720 }}>{subtitle}</p>}
      </div>
      {(actions || children) && <div className="flex items-center gap-2 flex-wrap">{actions}{children}</div>}
    </div>
  );
}
// The one-sentence answer a page opens with. `h` comes from lib/headline.js:
// { state, title, detail }. The dot carries the state colour; the sentence
// itself stays ink so it reads as a statement, not an alarm.
const HEADLINE_DOT = { short: 'var(--state-short)', tight: 'var(--state-tight)', ok: 'var(--state-ok)', over: 'var(--state-over)', none: 'var(--g-text-faint)' };
export function Headline({ h, className = '', action = null }) {
  if (!h) return null;
  return (
    <div className={`flex items-baseline gap-x-3 gap-y-1 flex-wrap ${className}`} data-headline={h.state}>
      <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 999, background: HEADLINE_DOT[h.state] || HEADLINE_DOT.none, flexShrink: 0, alignSelf: 'center' }} />
      <p style={{ fontFamily: HEAD, fontSize: 22, fontWeight: 600, lineHeight: 1.25, color: 'var(--g-text-hi)', margin: 0 }}>{h.title}</p>
      {h.detail && <p style={{ fontSize: 13, color: 'var(--g-text-mid)', margin: 0 }}>{h.detail}</p>}
      {action && <a href={action.href} style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-text)', textDecoration: 'underline' }}>{action.label}</a>}
    </div>
  );
}
// Back-compat alias (older pages import SectionHeading).
export function SectionHeading({ title, subtitle, children }) {
  return <PageHeader title={title} subtitle={subtitle}>{children}</PageHeader>;
}

// ─── Loading Skeleton ────────────────────────────────────────────
export function Skeleton({ className = '', variant = 'text', style }) {
  const variants = {
    text:    { height: 14, borderRadius: 'var(--r-sm)' },
    heading: { height: 22, width: 190, borderRadius: 'var(--r-sm)' },
    card:    { height: 128, borderRadius: 'var(--r-lg)' },
    circle:  { height: 40, width: 40, borderRadius: '50%' },
    button:  { height: 34, width: 96, borderRadius: 'var(--r-md)' },
  };
  return <div className={`animate-pulse ${className}`} style={{ background: 'var(--g-tile-3)', ...(variants[variant] || variants.text), ...style }} />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-6 animate-in">
      <div className="flex items-center justify-between">
        <div className="space-y-2"><Skeleton variant="heading" /><Skeleton style={{ width: 130 }} /></div>
        <Skeleton variant="button" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Skeleton variant="card" style={{ height: 190 }} />
        <Skeleton variant="card" style={{ height: 190 }} />
      </div>
      <Skeleton variant="card" style={{ height: 260 }} />
    </div>
  );
}

// ─── Empty State ─────────────────────────────────────────────────
// Same shape everywhere: icon, one-line title, short hint, ONE action.
// Emoji-to-line-icon map. Call sites pass emoji (a long-standing API);
// rendering them literally put coloured emoji in an otherwise line-icon
// interface. The API is unchanged — the glyphs now draw in the house style.
const EMPTY_ICONS = {
  '📊': <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 3v18h18"/><path d="M7 15v3M12 10v8M17 6v12"/></svg>,
  '📈': <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="M6 15l4-4 3 3 5-6"/></svg>,
  '🔍': <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3" strokeLinecap="round"/></svg>,
  '🕐': <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>,
  '📋': <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6"/></svg>,
};

export function EmptyState({ icon, title, description, action, onAction, actionVariant = 'secondary', compact = false }) {
  return (
    <div className="text-center" style={{ padding: compact ? '26px 18px' : '44px 22px' }}>
      {icon && <div style={{ marginBottom: 10, color: 'var(--meta)', display: 'flex', justifyContent: 'center' }}>{EMPTY_ICONS[icon] || <span style={{ fontSize: compact ? 26 : 36, opacity: 0.85 }}>{icon}</span>}</div>}
      <div style={{ fontFamily: HEAD, fontSize: compact ? 16 : 18, fontWeight: 500, color: 'var(--g-text-max)', marginBottom: 5 }}>{title}</div>
      {description && <p style={{ fontSize: 14, color: 'var(--g-text-mid)', maxWidth: 460, margin: '0 auto', lineHeight: 1.55 }}>{description}</p>}
      {action && <div className="mt-3.5"><Button size="md" variant={actionVariant} onClick={onAction}>{action}</Button></div>}
    </div>
  );
}

// ─── Pill Toggle ─────────────────────────────────────────────────
export function PillToggle({ options, selected, onChange, size = 'sm' }) {
  return (
    <div role="group" className="sl-seg" data-small={size === 'sm' ? '' : undefined}>
      {options.map(o => {
        const val = typeof o === 'string' ? o : o.value;
        const label = typeof o === 'string' ? o : o.label;
        const on = selected === val;
        return (
          <button key={val} type="button" aria-pressed={on} onClick={() => onChange(val)} style={size === 'sm' ? { minHeight: 32, padding: '0 11px', fontSize: 13 } : undefined}>{label}</button>
        );
      })}
    </div>
  );
}

// ─── Stat Card ───────────────────────────────────────────────────
export function StatCard({ label, value, accent, sub }) {
  const accentColor = { emerald: 'var(--state-ok)', amber: 'var(--state-tight)', red: 'var(--state-short)', blue: 'var(--state-over)', purple: '#8b5cf6', cyan: '#06b6d4' }[accent];
  return (
    <div className="sl-in" style={{ padding: '14px 16px' }}>
      <div style={{ fontSize: 13, color: 'var(--g-text-mid)' }}>{label}</div>
      <div style={{ fontFamily: HEAD, fontSize: 26, fontWeight: 500, color: accentColor || 'var(--g-text-max)', lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub && <div className="text-meta text-mid">{sub}</div>}
    </div>
  );
}

// ─── Badge ───────────────────────────────────────────────────────
export function Badge({ children, variant = 'default', className = '' }) {
  const variants = {
    default: { background: 'var(--sl-mute-soft)', color: 'var(--g-text-soft)' },
    success: { background: 'var(--sl-ok-soft)', color: 'var(--sl-ok-fg)' },
    warning: { background: 'var(--sl-tight-soft)', color: 'var(--sl-tight-fg)' },
    danger:  { background: 'var(--sl-short-soft)', color: 'var(--sl-short-fg)' },
    info:    { background: 'var(--sl-over-soft)', color: 'var(--sl-over-fg)' },
    accent:  { background: 'rgba(99,102,241,0.14)', color: 'var(--accent-text)', border: '1px solid rgba(99,102,241,0.35)' },
  };
  return <span className={`inline-flex items-center gap-1 ${className}`} style={{ fontSize: 13, fontWeight: 500, padding: '3px 9px', borderRadius: 6, whiteSpace: 'nowrap', ...(variants[variant] || variants.default) }}>{children}</span>;
}

// ─── Inputs ──────────────────────────────────────────────────────
const FIELD_BASE = {
  background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)',
  borderRadius: 10, width: '100%', boxSizing: 'border-box',
};
const FIELD_SIZES = {
  sm: { padding: '0 10px', minHeight: 36, fontSize: 13 },
  md: { padding: '0 12px', minHeight: 44, fontSize: 14 },
};

export function Input({ className = '', size = 'md', style, ...props }) {
  return <input className={className} style={{ ...FIELD_BASE, ...(FIELD_SIZES[size] || FIELD_SIZES.md), ...style }} {...props} />;
}

export function Select({ className = '', size = 'md', children, style, ...props }) {
  return (
    <select className={className} style={{ ...FIELD_BASE, ...(FIELD_SIZES[size] || FIELD_SIZES.md), ...style }} {...props}>
      {children}
    </select>
  );
}

// Label + control wrapper so forms line up everywhere.
export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      {label && <span style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--g-text-soft)', marginBottom: 6 }}>{label}</span>}
      {children}
      {hint && <span className="block text-meta text-faint mt-1">{hint}</span>}
    </label>
  );
}

// ─── Save Status ─────────────────────────────────────────────────
// The planner's indicator, generalised: pass state = 'idle' | 'saving'
// | 'saved' | 'error'. Renders nothing when idle.
export function SaveStatus({ state, savedLabel = 'Saved' }) {
  if (!state || state === 'idle') return null;
  const map = {
    saving: { text: 'Saving…', color: 'var(--c-amber-2)' },
    saved:  { text: savedLabel, color: 'var(--c-green-2)' },
    error:  { text: 'Save failed', color: 'var(--c-red-2)' },
  };
  const m = map[state] || map.saving;
  return <span style={{ fontSize: 13, color: m.color, minWidth: 58, display: 'inline-block' }}>{m.text}</span>;
}

// ─── Theme hook ──────────────────────────────────────────────────
// True when the light theme is active; updates live when the user
// toggles. Use this to rebuild canvas charts (canvas cannot resolve
// CSS variables, so colours must be re-read on theme change).
export function useIsLight() {
  const [light, setLight] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const update = () => setLight(el.getAttribute('data-theme') === 'light');
    update();
    const mo = new MutationObserver(update);
    mo.observe(el, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);
  return light;
}

// Resolve a CSS custom property to its current concrete value (for
// canvas drawing). Returns the fallback during SSR.
export function cssVar(name, fallback = '') {
  if (typeof window === 'undefined' || typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

// ─── Confirm Dialog ──────────────────────────────────────────────
// Imperative, awaitable replacement for window.confirm():
//   const ok = await confirmDialog({ title, message, confirmLabel, danger });
// ConfirmHost is mounted once in the root layout. If somehow unmounted,
// falls back to the native confirm so callers never break.
let _openConfirm = null;

export function confirmDialog(opts = {}) {
  if (typeof opts === 'string') opts = { message: opts };
  if (!_openConfirm) {
    return Promise.resolve(typeof window !== 'undefined' ? window.confirm(opts.message || opts.title || 'Are you sure?') : false);
  }
  return _openConfirm(opts);
}

// Imperative, awaitable replacement for window.prompt():
//   const v = await promptDialog({ title, message, label, type: 'number'|'date'|'text', defaultValue, validate });
// Resolves with the string entered, or null if cancelled. `validate(v)`
// returns an error message to block submit, or nothing to allow it.
export function promptDialog(opts = {}) {
  if (typeof opts === 'string') opts = { title: opts };
  if (!_openConfirm) {
    if (typeof window === 'undefined') return Promise.resolve(null);
    const v = window.prompt(opts.message || opts.title || '', opts.defaultValue ?? '');
    return Promise.resolve(v == null ? null : String(v));
  }
  return _openConfirm({ ...opts, input: true });
}

export function ConfirmHost() {
  const [req, setReq] = useState(null); // { opts, resolve }
  const openerRef = useRef(null);
  const [mounted, setMounted] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { setValue(req?.opts?.defaultValue != null ? String(req.opts.defaultValue) : ''); setError(''); }, [req]);

  useEffect(() => {
    _openConfirm = (opts) => new Promise(resolve => {
      // If a dialog is already open, resolve it as cancelled first.
      // Remember what had focus before the dialog takes it.
      if (!openerRef.current) openerRef.current = document.activeElement;
      setReq(prev => { prev?.resolve(false); return { opts, resolve }; });
    });
    return () => { _openConfirm = null; };
  }, []);

  const close = useCallback((val) => {
    setReq(prev => { prev?.resolve(val); return null; });
  }, []);
  // For an input dialog, "confirm" means submit the value; cancel is null.
  const submit = useCallback(() => {
    setReq(prev => {
      if (!prev) return null;
      if (!prev.opts?.input) { prev.resolve(true); return null; }
      const v = String(value ?? '').trim();
      const err = prev.opts.validate ? prev.opts.validate(v) : (prev.opts.required !== false && !v ? 'Please enter a value.' : '');
      if (err) { setError(err); return prev; }
      prev.resolve(v); return null;
    });
  }, [value]);
  const cancel = useCallback(() => close(req?.opts?.input ? null : false), [close, req]);

  useEffect(() => {
    if (!req) return;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      // Enter on a focused button presses that button (so Cancel cancels).
      if (e.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); submit(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [req, cancel, submit]);

  // Keep Tab inside the dialog and hand focus back to where it came from.
  const trapRef = useRef(null);
  useEffect(() => {
    if (req) return undefined;
    const el = openerRef.current; openerRef.current = null;
    if (el && typeof el.focus === 'function' && document.contains(el)) el.focus();
    return undefined;
  }, [req]);
  const onTrapKey = (e) => {
    if (e.key !== 'Tab' || !trapRef.current) return;
    const items = trapRef.current.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])');
    if (!items.length) return;
    const first = items[0]; const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  if (!mounted || !req || typeof document === 'undefined') return null;
  const isInput = !!req.opts?.input;
  const { title = isInput ? 'Enter a value' : 'Are you sure?', message = '', confirmLabel = isInput ? 'Save' : 'Confirm', cancelLabel = 'Cancel', danger = false, label = '', type = 'text', placeholder = '' } = req.opts || {};

  return createPortal(
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }} style={{ position: 'fixed', inset: 0, zIndex: 2147483600, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(2,6,23,0.62)', padding: 16, animation: 'uiFadeIn 0.12s ease-out' }}>
      <style>{`@keyframes uiFadeIn { from { opacity: 0 } to { opacity: 1 } } @keyframes uiPopIn { from { opacity: 0; transform: scale(0.97) translateY(4px) } to { opacity: 1; transform: none } } @media (prefers-reduced-motion: reduce) { [data-ui-dialog] { animation: none !important } }`}</style>
      <div ref={trapRef} data-ui-dialog role={danger ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby="ui-dialog-title" aria-describedby={message ? 'ui-dialog-message' : undefined} onKeyDown={onTrapKey} style={{
        width: 'min(460px, 100%)', background: 'var(--g-panel)', border: '1px solid var(--sl-edge)',
        borderRadius: 16, padding: '22px 22px 18px', boxShadow: '0 24px 64px -16px rgba(0,0,0,0.6)',
        animation: 'uiPopIn 0.14s ease-out',
      }}>
        <div id="ui-dialog-title" style={{ fontFamily: HEAD, fontSize: 20, fontWeight: 500, color: 'var(--g-text-max)', lineHeight: 1.25 }}>{title}</div>
        {message && <div id="ui-dialog-message" style={{ fontSize: 14, color: 'var(--g-text-soft)', lineHeight: 1.55, marginTop: 8, whiteSpace: 'pre-line', wordBreak: 'break-word' }}>{message}</div>}
        {isInput && (
          <div style={{ marginTop: 14 }}>
            {label && <label htmlFor="ui-prompt-input" style={{ display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--g-text-soft)', marginBottom: 6 }}>{label}</label>}
            <input id="ui-prompt-input" autoFocus type={type} value={value} placeholder={placeholder} onChange={(e) => { setValue(e.target.value); setError(''); }}
              aria-label={label ? undefined : title} aria-invalid={!!error} aria-describedby={error ? 'ui-prompt-error' : undefined}
              style={{ width: '100%', boxSizing: 'border-box', minHeight: 44, padding: '0 12px', fontSize: 14, borderRadius: 10, background: 'var(--g-field)', color: 'var(--g-text-hi)', border: `1px solid ${error ? 'var(--sl-short)' : 'var(--sl-btn-bd)'}` }} />
            {error && <div id="ui-prompt-error" role="alert" style={{ fontSize: 13, color: 'var(--sl-short-fg)', marginTop: 6 }}>{error}</div>}
          </div>
        )}
        <div className="flex gap-2 justify-end flex-wrap" style={{ marginTop: 20 }}>
          <Button variant="secondary" size="md" onClick={cancel} autoFocus={!isInput && danger}>{cancelLabel}</Button>
          <Button variant={danger ? 'danger' : 'primary'} size="md" onClick={submit} autoFocus={!isInput && !danger}>{confirmLabel}</Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
