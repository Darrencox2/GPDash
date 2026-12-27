// app/_lib/public-ui.js
//
// The pieces every page outside the signed-in dashboard is built from:
// sign in, sign up, reset, two-step codes, invites, the practice list,
// legal pages, platform admin, error and not-found pages.
//
// Everything here reads the theme tokens, so these pages follow the
// reader's saved theme exactly as the dashboard does (the root layout sets
// data-theme before first paint on every route). No hooks and no client
// state: safe to import from server and client components alike.

import Link from 'next/link';
import BrandHeader from '@/app/v4/_lib/BrandHeader';

// ─── Page grounds ────────────────────────────────────────────────

// Footer shared by every signed-out page. The legal index (/legal) is
// deliberately unlisted, so it is not linked here.
export function PublicFooter({ links = true, style }) {
  return (
    <footer style={{ fontSize: 13, color: 'var(--g-text-mid)', display: 'flex', gap: '6px 14px', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', ...style }}>
      <span>GPDash</span>
      {links && (
        <>
          <Link href="/privacy" className="sl-link" style={footLink}>Privacy notice</Link>
          <Link href="/privacy/processors" className="sl-link" style={footLink}>Sub-processors</Link>
        </>
      )}
    </footer>
  );
}
const footLink = { display: 'inline-flex', alignItems: 'center', minHeight: 44 };

// One calm centred column: logo, one panel, footer. Used by every
// single-task screen (sign in, codes, invites, messages).
export function CentredPage({ children, width = 420, brandHref = '/v4', footer = true }) {
  return (
    <main className="sl-page min-h-screen" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 20, padding: '32px 16px', boxSizing: 'border-box', background: 'var(--app-bg)' }}>
      <BrandHeader href={brandHref} />
      <div style={{ width: '100%', maxWidth: width }}>{children}</div>
      {footer && <PublicFooter />}
    </main>
  );
}

// A reading or working column under a brand strip. `actions` sits at the
// end of the strip (Sign out, Back).
export function ColumnPage({ children, width = 720, actions = null, brandHref = '/v4', footer = true }) {
  return (
    <div className="sl-page min-h-screen" style={{ background: 'var(--app-bg)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ width: '100%', maxWidth: width, margin: '0 auto', padding: '24px 16px 48px', boxSizing: 'border-box', flex: 1 }}>
        <div className="sl-sb" style={{ marginBottom: 24, flexWrap: 'wrap' }}>
          <BrandHeader href={brandHref} />
          {actions && <div className="sl-r" style={{ flexWrap: 'wrap' }}>{actions}</div>}
        </div>
        {children}
      </div>
      {footer && <PublicFooter style={{ padding: '0 16px 28px' }} />}
    </div>
  );
}

// ─── Panel and headings ──────────────────────────────────────────

// A panel with an optional header band. `tone="short"` draws the red edge
// used for destructive areas.
export function Card({ title, sub, right, children, pad = '16px 20px 20px', tone = null, style, id }) {
  const edge = tone === 'short' ? 'var(--sl-short)' : tone === 'tight' ? 'var(--sl-tight)' : null;
  return (
    <section id={id} className="sl-panel" style={{ ...(edge ? { borderColor: edge } : {}), ...style }}>
      {(title || right) && (
        <div className="sl-head">
          <div style={{ minWidth: 0, display: 'flex', alignItems: 'baseline', gap: '0 12px', flexWrap: 'wrap' }}>
            {title && <h2 className="sl-title">{title}</h2>}
            {sub && <span className="sl-d" style={{ fontSize: 13 }}>{sub}</span>}
          </div>
          {right && <div className="sl-r sl-d" style={{ fontSize: 13, flexWrap: 'wrap' }}>{right}</div>}
        </div>
      )}
      {pad ? <div style={{ padding: pad }}>{children}</div> : children}
    </section>
  );
}

export function PageTitle({ children, sub, actions = null, style }) {
  return (
    <div className="sl-sb" style={{ flexWrap: 'wrap', gap: '12px 20px', marginBottom: 16, ...style }}>
      <div style={{ minWidth: 0, flex: '1 1 280px' }}>
        <h1 className="sl-h" style={{ fontSize: 26, fontWeight: 500, letterSpacing: '-0.01em', lineHeight: 1.15, color: 'var(--g-text-max)', margin: 0 }}>{children}</h1>
        {sub && <p className="sl-d" style={{ fontSize: 14, margin: '4px 0 0', lineHeight: 1.5, maxWidth: '70ch' }}>{sub}</p>}
      </div>
      {actions && <div className="sl-r" style={{ flexWrap: 'wrap' }}>{actions}</div>}
    </div>
  );
}

// ─── Messages ────────────────────────────────────────────────────

const TONES = {
  short: { bg: 'var(--sl-short-soft)', fg: 'var(--sl-short-fg)', word: 'Error' },
  tight: { bg: 'var(--sl-tight-soft)', fg: 'var(--sl-tight-fg)', word: 'Note' },
  ok:    { bg: 'var(--sl-ok-soft)',    fg: 'var(--sl-ok-fg)',    word: 'Done' },
  over:  { bg: 'var(--sl-over-soft)',  fg: 'var(--sl-over-fg)',  word: 'Note' },
  mute:  { bg: 'var(--sl-mute-soft)',  fg: 'var(--g-text-soft)', word: 'Note' },
};

// A message box. tone: short (error) | tight (warning) | ok (success) |
// over (information) | mute. Errors announce themselves (role="alert") and
// can take focus, so a failed submit can move the reader to the message.
export function Notice({ tone = 'mute', title, children, id, style, ref }) {
  const t = TONES[tone] || TONES.mute;
  const isError = tone === 'short';
  return (
    <div
      id={id}
      ref={ref}
      role={isError ? 'alert' : 'status'}
      tabIndex={isError ? -1 : undefined}
      style={{
        padding: '10px 14px', borderRadius: 10, background: t.bg, color: 'var(--g-text-hi)',
        borderLeft: `3px solid ${t.fg}`, fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere', ...style,
      }}
    >
      {title && <div style={{ fontWeight: 600, color: t.fg, marginBottom: children ? 2 : 0 }}>{title}</div>}
      {children}
    </div>
  );
}

// ─── Form pieces ─────────────────────────────────────────────────

export const labelStyle = { display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--g-text-soft)', marginBottom: 6 };
// 16px text: anything smaller makes iOS zoom the page on focus.
export const inputStyle = {
  width: '100%', minHeight: 44, padding: '0 12px', fontSize: 16, boxSizing: 'border-box',
  color: 'var(--g-text-hi)', background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)',
  borderRadius: 10, fontFamily: 'inherit',
};
export const textareaStyle = { ...inputStyle, padding: '10px 12px', minHeight: 72, resize: 'vertical', lineHeight: 1.45 };
// The dark theme forces input borders with !important, so an invalid field
// is marked with a ring (a shadow) rather than a border colour.
export const invalidRing = { boxShadow: '0 0 0 2px var(--sl-short)' };
export const hintStyle = { fontSize: 13, color: 'var(--g-text-mid)', margin: '6px 0 0', lineHeight: 1.45 };
export const fieldErrorStyle = { fontSize: 13, color: 'var(--sl-short-fg)', margin: '6px 0 0', lineHeight: 1.45 };

// Label + input + hint + error, wired together: the label names the input,
// the hint and the error describe it, and an error marks it invalid.
// `describedBy` adds the id of a message elsewhere on the form (a form-level
// error) to the things that describe this input.
// `invalid` marks the input as the one at fault when the message itself is
// shown elsewhere.
export function TextField({ id, label, hint, error, optional = false, style, inputStyle: extra, textarea = false, describedBy: also, invalid = false, ...props }) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null, also || null].filter(Boolean).join(' ') || undefined;
  const Tag = textarea ? 'textarea' : 'input';
  return (
    <div style={{ marginBottom: 16, minWidth: 0, ...style }}>
      <label htmlFor={id} style={labelStyle}>
        {label}{optional && <span style={{ fontWeight: 400, color: 'var(--g-text-mid)' }}> (optional)</span>}
      </label>
      <Tag
        id={id}
        aria-invalid={error || invalid ? 'true' : undefined}
        aria-describedby={describedBy}
        style={{ ...(textarea ? textareaStyle : inputStyle), ...(error || invalid ? invalidRing : {}), ...extra }}
        {...props}
      />
      {hint && <p id={`${id}-hint`} style={hintStyle}>{hint}</p>}
      {error && <p id={`${id}-error`} style={fieldErrorStyle}>{error}</p>}
    </div>
  );
}

// One-time code entry: one large numeric field, so a pasted code and the
// phone keyboard's "from Messages / authenticator" suggestion both land
// whole. Digits only; never stored anywhere but the caller's state.
// The length limit is applied after stripping non-digits rather than with
// the input's own maxLength, which would cut a code pasted as "123 456"
// down to "123 45" before the space could be removed.
export function CodeField({ id, label, value, onChange, maxLength = 6, hint, error, style, ...props }) {
  return (
    <TextField
      id={id}
      label={label}
      hint={hint}
      error={error}
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      spellCheck={false}
      autoCorrect="off"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, maxLength))}
      style={style}
      inputStyle={{ fontFamily: 'var(--font-mono)', fontSize: 24, minHeight: 56, letterSpacing: '0.3em', textAlign: 'center', padding: '0 8px' }}
      {...props}
    />
  );
}

// A definition row: quiet label on the left, value on the right.
export function Row({ label, children }) {
  return (
    <div className="sl-row" style={{ justifyContent: 'space-between', alignItems: 'baseline', padding: '10px 0', flexWrap: 'wrap', gap: '2px 16px' }}>
      <span className="sl-d" style={{ fontSize: 13, flex: 'none' }}>{label}</span>
      <span style={{ fontSize: 14, color: 'var(--g-text-hi)', minWidth: 0, overflowWrap: 'anywhere', textAlign: 'right' }}>{children}</span>
    </div>
  );
}

export const NotSet = ({ children = 'Not set' }) => <span className="sl-d">{children}</span>;

// Small spinner for loading states. Honours reduced motion through the
// global rule in globals.css.
export function Spinner({ size = 28, label = 'Loading' }) {
  return (
    <span role="status" aria-label={label} className="animate-spin" style={{ display: 'inline-block', width: size, height: size, borderRadius: '50%', border: '3px solid var(--sl-track)', borderTopColor: 'var(--accent-2)' }} />
  );
}

// ─── Dates, in the house style ───────────────────────────────────
// "16 Dec 2026" · "16 December 2026" · "16 Dec 2026, 09:12" (24 hour).
const safe = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d; };
export function fmtDate(iso, fallback = 'Never') {
  const d = iso ? safe(iso) : null;
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' }) : fallback;
}
export function fmtLongDate(iso, fallback = 'Never') {
  const d = iso ? safe(iso) : null;
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' }) : fallback;
}
export function fmtDateTime(iso, fallback = 'Never') {
  const d = iso ? safe(iso) : null;
  return d ? d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/London' }) : fallback;
}
export const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-GB')} ${Number(n) === 1 ? one : many}`;

// Role names, as the sidebar and the Users page show them.
const ROLE_NAMES = { owner: 'Owner', partner: 'Partner', practice_manager: 'Practice manager', admin: 'Admin', user: 'User', clinician: 'Clinician', receptionist: 'Receptionist' };
export const roleName = (role) => ROLE_NAMES[role] || (role ? String(role) : 'Member');

// Shown by server pages when the site has no database settings at all.
// It names the problem; nothing else on the page can work without them.
export function ConfigError() {
  return (
    <CentredPage width={480}>
      <section className="sl-panel" style={{ padding: 24 }}>
        <h1 className="sl-h" style={{ fontSize: 22, fontWeight: 500, color: 'var(--g-text-max)', margin: '0 0 10px' }}>GPDash is not set up on this server</h1>
        <Notice tone="short">
          The site is missing its database settings (the Supabase environment variables), so nothing can be loaded.
          If you run this site, check the deployment settings. Otherwise, tell the person who does.
        </Notice>
      </section>
    </CentredPage>
  );
}
