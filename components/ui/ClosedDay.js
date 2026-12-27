// The one closed-day treatment, shared.
//
// Before this existed the concept had four dialects: a house icon on Today,
// an emoji then a house on Buddy, an amber dashed box on Capacity, and
// amber text in Rooms. Same fact, four languages. Every surface that says
// "the practice is closed" renders one of these two.

export function ClosedDayIcon({ size = 30, color = 'var(--g-text-mid)' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
      <path d="M9 22V12h6v10" />
    </svg>
  );
}

// Full-size card for a page or panel body.
export function ClosedDayCard({ reason, children, className = '' }) {
  return (
    <div className={`sl-panel ${className}`} role="status" style={{ padding: '32px 20px', textAlign: 'center' }}>
      <div className="flex justify-center" style={{ marginBottom: 10 }}><ClosedDayIcon /></div>
      <div className="sl-h" style={{ fontSize: 20, fontWeight: 500, lineHeight: 1.25, color: 'var(--g-text-max)' }}>Practice closed</div>
      {reason && <div className="sl-d" style={{ fontSize: 14, marginTop: 4, overflowWrap: 'anywhere' }}>{reason}</div>}
      {children}
    </div>
  );
}

// Compact inline strip for tiles and rows.
export function ClosedDayInline({ label = 'Bank holiday' }) {
  return (
    <span className="inline-flex items-center sl-d" style={{ gap: 6, fontSize: 14 }}>
      <ClosedDayIcon size={14} />
      <span>{label}</span>
    </span>
  );
}
