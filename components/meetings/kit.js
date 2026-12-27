'use client';
// Small pieces the Meetings views share: the form controls, the error note,
// the empty block and the tick box. Layout comes from the Slate kit.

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

export function Label({ children }) {
  return <label style={labelStyle}>{children}</label>;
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
export function Check({ done, onClick, size = 28 }) {
  const label = done ? 'Mark as not done' : 'Mark as done';
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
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
