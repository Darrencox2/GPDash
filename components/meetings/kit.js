'use client';
// Small pieces the Meetings views share: the form controls, the error note,
// the empty block and the tick box. Layout comes from the Slate kit.
import { useEffect, useRef, useState } from 'react';

export const MEETING_TYPES = [
  { id: 'partners', label: 'Partners' },
  { id: 'practice', label: 'Practice' },
  { id: 'clinical_governance', label: 'Clinical governance' },
  { id: 'plt', label: 'PLT / learning time' },
  { id: 'other', label: 'Other' },
];
export const typeLabel = (id) => MEETING_TYPES.find((t) => t.id === id)?.label || id || 'Meeting';

// A text field, select or date input at the kit's control height.
export const field = {
  width: '100%', minHeight: 44, padding: '0 12px', borderRadius: 10, fontSize: 14, boxSizing: 'border-box',
  background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)',
};
// The same control at the small size used inside a row.
export const fieldSm = { ...field, minHeight: 34, padding: '0 10px', borderRadius: 8, fontSize: 13, width: 'auto', maxWidth: '100%' };
export const labelStyle = { fontSize: 13, fontWeight: 500, color: 'var(--g-text-mid)', marginBottom: 5, display: 'block' };

export function Label({ children, htmlFor }) {
  return <label htmlFor={htmlFor} style={labelStyle}>{children}</label>;
}

// The two things the kit has no class for: 44px touch targets on a phone,
// and the agenda row, whose title and Minute button share a line at any
// width while its chips drop underneath.
const CSS = `
.mt-item { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; column-gap: 10px; row-gap: 6px; align-items: start; padding: 10px 0; }
.mt-item > .mt-tags { grid-column: 2 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mt-title { display: block; width: 100%; min-height: 34px; padding: 6px 0; margin: 0; font: inherit; font-size: 15px; font-weight: 600; line-height: 1.35; color: var(--g-text-max); resize: none; overflow: hidden; border-radius: 6px; }
.mt-rowbtn { transition: background-color 0.12s; border-radius: 8px; }
.mt-rowbtn:hover b { text-decoration: underline; text-underline-offset: 3px; }
@media (max-width: 767px) {
  .mt-scope .sl-btn-sm { min-height: 44px; }
  .mt-scope .sl-link { min-height: 44px; display: inline-flex; align-items: center; }
  .mt-scope .sl-seg > button { min-height: 44px !important; }
  .mt-scope .mt-field-sm { min-height: 44px !important; }
  .mt-filters { max-width: 100%; }
  .mt-filters .sl-seg { flex-wrap: wrap; }
}
`;
export function MeetingStyles() {
  return <style>{CSS}</style>;
}

// A title edited in place that reads as a heading: it wraps like text, so
// a long one is never cut off, and saves when focus leaves it or Enter is
// pressed. The theme boxes every textarea with !important rules, so the
// bare look is set the same way.
export function TitleField({ value, onSave, label, fallback = 'Untitled' }) {
  const [draft, setDraft] = useState(value || '');
  const ref = useRef(null);
  useEffect(() => { setDraft(value || ''); }, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('background', 'transparent', 'important');
    el.style.setProperty('border-color', 'transparent', 'important');
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);
  const commit = () => {
    const next = draft.trim() || fallback;
    setDraft(next);
    if (next !== value) onSave(next);
  };
  return (
    <textarea
      ref={ref}
      rows={1}
      className="mt-title"
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } if (e.key === 'Escape') { setDraft(value || ''); } }}
    />
  );
}

// An error always says what went wrong, in place.
export function ErrorNote({ children, style }) {
  if (!children) return null;
  return (
    <div role="alert" style={{ padding: '10px 14px', borderRadius: 10, background: 'var(--sl-short-soft)', color: 'var(--sl-short-fg)', fontSize: 13, ...style }}>
      {children}
    </div>
  );
}

export function Empty({ title, children, style }) {
  return (
    <div style={{ padding: '28px 20px', textAlign: 'center', ...style }}>
      {title && <div className="sl-h" style={{ fontSize: 16, fontWeight: 500, color: 'var(--g-text-max)', marginBottom: 4 }}>{title}</div>}
      <div className="sl-d" style={{ fontSize: 13 }}>{children}</div>
    </div>
  );
}

// The tick box that completes (or reopens) an action.
export function Check({ done, onClick, size = 28, name = '' }) {
  const label = `${done ? 'Mark as not done' : 'Mark as done'}${name ? `: ${name}` : ''}`;
  return (
    <button
      type="button"
      onClick={onClick}
      title={done ? 'Mark as not done' : 'Mark as done'}
      aria-label={label}
      aria-pressed={done}
      style={{
        flex: 'none', width: size, height: size, borderRadius: 8, cursor: 'pointer', padding: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: done ? 'var(--sl-ok)' : 'transparent',
        border: `2px solid ${done ? 'var(--sl-ok)' : 'var(--g-text-mid)'}`,
      }}
    >
      {done && <svg aria-hidden="true" width={size / 2} height={size / 2} viewBox="0 0 24 24" fill="none" stroke="var(--sl-tile-ink)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>}
    </button>
  );
}

// A small toggle button that lights up in a state colour when on.
// tone: ok | tight | short | over | mute
export function ToneToggle({ on, tone = 'tight', onClick, children, title }) {
  const soft = tone === 'mute' ? 'var(--sl-mute-soft)' : `var(--sl-${tone}-soft)`;
  const fg = tone === 'mute' ? 'var(--g-text-max)' : `var(--sl-${tone}-fg)`;
  return (
    <button
      type="button"
      className="sl-btn sl-btn-sm"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      style={on ? { background: soft, color: fg, borderColor: 'transparent', fontWeight: 600 } : { color: 'var(--g-text-soft)' }}
    >{children}</button>
  );
}
