// The branded splash shown while the server prepares a page: the logo, a
// spinner and one line saying what is happening. Streams instantly.
//
// It reads the theme tokens (the root layout sets data-theme before first
// paint), each with a fallback value, so it is never a blank or black
// screen even if the stylesheet is late. The spinner ring is high-contrast
// on purpose: an earlier skeleton of near-black tiles on a black ground read
// as a frozen screen on phones.

const TILE = { g: '#10b981', a: '#f59e0b', r: '#ef4444', s: '#334155' };

// The app icon: a fixed dark tile in both themes.
export function LogoTile({ size = 56 }) {
  const s = size, rad = s * 0.21, pad = s * 0.125, gap = s * 0.04;
  const tile = (s - pad * 2 - gap * 2) / 3;
  const pos = (i) => pad + i * (tile + gap);
  const cells = [
    [0, 0, TILE.g, 1], [1, 0, TILE.g, 0.7], [2, 0, TILE.s, 1],
    [0, 1, TILE.g, 0.7], [1, 1, TILE.a, 1], [2, 1, TILE.s, 1],
    [0, 2, TILE.r, 1], [1, 2, TILE.a, 0.5], [2, 2, TILE.s, 1],
  ];
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden="true">
      <rect width={s} height={s} rx={rad} fill="#1e293b" stroke="#334155" strokeWidth="0.5" />
      {cells.map(([x, y, fill, op], i) => (
        <rect key={i} x={pos(x)} y={pos(y)} width={tile} height={tile} rx={rad * 0.4} fill={fill} opacity={op} />
      ))}
    </svg>
  );
}

export default function LaunchSplash({ message = 'Loading your practice…', children = null }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        minHeight: '100dvh',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: 20, padding: 24, boxSizing: 'border-box',
        background: 'var(--app-bg, #0f172a)', color: 'var(--g-text-hi, #e2e8f0)',
      }}
    >
      <style>{`@keyframes gpdash-spin { to { transform: rotate(360deg); } }`}</style>
      <LogoTile size={56} />
      <div style={{ display: 'flex', alignItems: 'baseline', lineHeight: 1, fontFamily: "var(--font-mono, 'Space Mono', ui-monospace, monospace)", fontSize: 22 }} aria-label="GPDash">
        <span aria-hidden="true" style={{ color: 'var(--state-ok, #10b981)', opacity: 0.5 }}>[</span>
        <span aria-hidden="true" style={{ fontWeight: 700, color: 'var(--g-text-max, #ffffff)' }}>GP</span>
        <span aria-hidden="true" style={{ color: 'var(--state-ok, #10b981)', opacity: 0.5 }}>]</span>
        <span aria-hidden="true" style={{ fontFamily: "var(--font-heading, 'Outfit', sans-serif)", fontSize: 23, fontWeight: 200, color: 'var(--state-ok, #10b981)', letterSpacing: '3px', marginLeft: 2 }}>DASH</span>
      </div>
      <div
        className="gpdash-spinner"
        aria-hidden="true"
        style={{
          width: 34, height: 34, borderRadius: '50%',
          border: '3px solid var(--sl-track, rgba(148,163,184,0.25))', borderTopColor: 'var(--accent-2, #818cf8)',
          animation: 'gpdash-spin 0.8s linear infinite',
        }}
      />
      {message && <div style={{ fontSize: 14, color: 'var(--g-text-mid, #94a3b8)', fontFamily: "'DM Sans', system-ui, sans-serif" }}>{message}</div>}
      {children}
    </div>
  );
}
