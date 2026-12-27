// Shared UI for the sign-in family of pages: sign in, sign up, reset,
// two-step codes, create practice. One calm centred column (logo, one
// panel, one primary button), drawn from the Slate tokens so it follows the
// reader's saved theme like the rest of the site.
//
// No hooks here, so both server and client components can use it. The form
// pieces themselves live in app/_lib/public-ui.js.

import { CentredPage, inputStyle, labelStyle } from '@/app/_lib/public-ui';

export function AuthCard({ title, subtitle, children, width = 420 }) {
  return (
    <CentredPage width={width}>
      <section className="sl-panel" style={{ padding: '26px 24px 24px' }}>
        <div style={{ marginBottom: 20 }}>
          <h1 className="sl-h" style={{ fontSize: 24, fontWeight: 500, lineHeight: 1.2, letterSpacing: '-0.01em', color: 'var(--g-text-max)', margin: 0 }}>{title}</h1>
          {subtitle && <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.5, margin: '6px 0 0', overflowWrap: 'anywhere' }}>{subtitle}</p>}
        </div>
        {children}
      </section>
    </CentredPage>
  );
}

// Full-width button classes for the one action a sign-in screen has, and
// the quieter alternative beside it.
export const primaryButton = 'sl-btn sl-btn-primary w-full';
export const quietButton = 'sl-btn w-full';

// Style objects kept for callers that spread them onto plain elements
// (the invite form in practice settings does). Token-based, so they work
// in both themes.
export const formStyles = {
  field: { marginBottom: 16 },
  label: labelStyle,
  input: inputStyle,
  button: {
    width: '100%', minHeight: 44, padding: '0 14px', fontSize: 14, fontWeight: 600,
    color: '#ffffff', background: '#6366f1', border: '1px solid #6366f1', borderRadius: 10,
    cursor: 'pointer', fontFamily: 'inherit',
  },
  buttonDisabled: { opacity: 0.45, cursor: 'not-allowed' },
  errorBox: {
    padding: '10px 14px', background: 'var(--sl-short-soft)', borderLeft: '3px solid var(--sl-short-fg)',
    borderRadius: 10, fontSize: 14, lineHeight: 1.5, color: 'var(--g-text-hi)', marginBottom: 16,
  },
  successBox: {
    padding: '10px 14px', background: 'var(--sl-ok-soft)', borderLeft: '3px solid var(--sl-ok-fg)',
    borderRadius: 10, fontSize: 14, lineHeight: 1.5, color: 'var(--g-text-hi)', marginBottom: 16,
  },
  footerLink: { display: 'block', marginTop: 16, fontSize: 14, color: 'var(--g-text-mid)', textAlign: 'center' },
  link: { color: 'var(--g-text-soft)', textDecoration: 'underline', textUnderlineOffset: 2, display: 'inline-block', padding: '10px 4px', margin: '-10px -4px' },
  linkMuted: { color: 'var(--g-text-mid)', textDecoration: 'underline', textUnderlineOffset: 2, display: 'inline-block', padding: '10px 4px', margin: '-10px -4px' },
};

// ─── Password validation ──────────────────────────────────────────────
//
// THIS LIST MUST MIRROR THE SUPABASE PROJECT POLICY (Authentication →
// Providers → Email → Password Requirements). It did not, and that
// silently broke sign-up: the project requires lower + upper + digit +
// symbol, while this file asked only for a letter and a digit. A new
// user ticked all three boxes green, pressed Create account, and the
// server rejected the password - so no account was created and no
// verification email was ever sent. They were left waiting for a code
// that could not arrive. Proven against the live API on 31 Aug 2026:
// "Winscombe1" is refused, "Winscombe1!" is accepted.
//
// The looser policy this file used to describe is the better one on the
// evidence (length beats character classes, which push people towards
// "Password1!" and post-it notes). If the project policy is relaxed to
// match, relax these rules in the same commit - never leave the two
// out of step again, because the user only ever sees this side.
const SYMBOLS = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/;

export function validatePassword(pw) {
  const v = pw || '';
  return {
    longEnough: v.length >= 8,
    hasLower: /[a-z]/.test(v),
    hasUpper: /[A-Z]/.test(v),
    hasDigit: /[0-9]/.test(v),
    hasSymbol: SYMBOLS.test(v),
  };
}

export function isPasswordValid(pw) {
  const v = validatePassword(pw);
  return v.longEnough && v.hasLower && v.hasUpper && v.hasDigit && v.hasSymbol;
}

// One sentence saying the whole rule, for error messages and hints.
export const PASSWORD_RULE_TEXT =
  'Passwords need at least 8 characters, a lower-case and an upper-case letter, a number, and a symbol such as ! or ?';

// PasswordChecklist: the requirements under a new-password field. Each rule
// is marked met or not met by a tick and by words (for screen readers), not
// by colour alone. Used on sign up and reset.
export function PasswordChecklist({ password, id }) {
  const v = validatePassword(password);
  const Item = ({ ok, label }) => (
    <li style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, lineHeight: 1.5, color: ok ? 'var(--sl-ok-fg)' : 'var(--g-text-mid)' }}>
      <span aria-hidden="true" style={{ display: 'inline-block', width: 14, textAlign: 'center', fontWeight: 700 }}>{ok ? '\u2713' : '\u2022'}</span>
      <span>{label}<span className="sr-only">{ok ? ' (met)' : ' (not met yet)'}</span></span>
    </li>
  );
  return (
    <ul id={id} className="sl-in" style={{ margin: '8px 0 0', padding: '10px 12px', listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Item ok={v.longEnough} label="At least 8 characters" />
      <Item ok={v.hasLower && v.hasUpper} label="Upper and lower case letters" />
      <Item ok={v.hasDigit} label="A number" />
      <Item ok={v.hasSymbol} label="A symbol, such as ! ? or #" />
    </ul>
  );
}
