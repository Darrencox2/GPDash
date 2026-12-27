'use client';
// The drawn pieces of the wall board. The board is read from across a
// room, so nothing here has a fixed size: every length is a multiple of
// one unit (--wu, set on the board from its own width and
// height) and so the whole board grows and shrinks with the screen.
import { useState, useEffect, useRef, memo } from 'react';

// A length from the design (drawn at 1440 x 900, where one unit is 14.4px),
// scaled to this screen, never below `min` px.
export const u = (px, min = 11) => `max(${min}px, calc(var(--wu) * ${(px / 14.4).toFixed(3)}))`;

// A wall cannot be scrolled. useFit watches one box and, while what is in
// it is taller than the box, hands back a smaller factor (1 down to 0.45)
// for the caller to draw its contents by. It starts again from 1 when
// the contents (`signature`) or the screen change.
export function useFit(signature) {
  const ref = useRef(null);
  const [fit, setFit] = useState({ k: 1, sig: signature });
  const k = fit.sig === signature ? fit.k : 1;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollHeight > el.clientHeight + 1 && k > 0.45) setFit({ k: Math.max(0.45, +(k - 0.05).toFixed(2)), sig: signature });
    else if (fit.sig !== signature) setFit({ k, sig: signature });
  }, [k, signature, fit.sig]);
  useEffect(() => {
    const again = () => setFit((f) => ({ k: 1, sig: f.sig }));
    window.addEventListener('resize', again);
    return () => window.removeEventListener('resize', again);
  }, []);
  return [ref, k];
}

// Written out in full so the stylesheet build can see them.
export const STATE_FILL = { ok: 'var(--sl-ok)', tight: 'var(--sl-tight)', short: 'var(--sl-short)', over: 'var(--sl-over)', none: 'var(--g-text-faint)' };
export const STATE_INK = { ok: 'var(--sl-ok-fg)', tight: 'var(--sl-tight-fg)', short: 'var(--sl-short-fg)', over: 'var(--sl-over-fg)', none: 'var(--g-text-mid)' };
export const BAND_STATE = { Short: 'short', Tight: 'tight', Good: 'ok', Over: 'over' };

export const initialsOf = (name) => String(name || '').split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2);

export const Star = ({ size = 16 }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="var(--sl-tight)" style={{ flex: 'none', width: u(size, 12), height: u(size, 12) }}><path d="M12 2l3 6.5 7 .9-5 4.9 1.3 7L12 17.8 5.7 21.3 7 14.3 2 9.4l7-.9z" /></svg>
);

// A solid chip in the state colour: the one thing on a card that must be
// read first.
export function SolidChip({ state = 'none', children, size = 18 }) {
  const solid = state !== 'none';
  return (
    <span style={{ borderRadius: u(8, 6), padding: `${u(4, 2)} ${u(12, 8)}`, fontSize: u(size), fontWeight: 600, whiteSpace: 'nowrap', background: solid ? STATE_FILL[state] : 'var(--sl-mute-soft)', color: solid ? 'var(--sl-tile-ink)' : 'var(--g-text-soft)' }}>{children}</span>
  );
}

// An initials square tinted by site, at board scale.
export function WallSq({ children, colour = null, size = 44, min = 22, title }) {
  const style = colour
    ? { background: `color-mix(in srgb, ${colour} 22%, var(--g-tile))`, border: `1px solid color-mix(in srgb, ${colour} 55%, transparent)`, color: `color-mix(in srgb, ${colour} 70%, var(--g-text-max))` }
    : { background: 'var(--sl-mute-soft)', border: '1px solid var(--sl-line)', color: 'var(--g-text-soft)' };
  return <span aria-hidden="true" title={title} className="sl-sq" style={{ width: u(size, min), height: u(size, min), fontSize: u(size * 0.3, 10), borderRadius: u(size * 0.22, 5), ...style }}>{children}</span>;
}

// ── The clock, on its own so its tick redraws nothing else ──────
export const LiveClock = memo(function LiveClock() {
  const [time, setTime] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setTime(new Date()), 1000); return () => clearInterval(t); }, []);
  return <span className="sl-h" style={{ fontSize: u(30, 16), fontWeight: 300, color: 'var(--g-text-hi)', fontVariantNumeric: 'tabular-nums' }}>{time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>;
});

// ── The big half-circle ─────────────────────────────────────────
export function WallGauge({ pct, state = 'none', caption }) {
  const len = Math.PI * 100;
  const known = Number.isFinite(pct);
  const p = Math.max(0, Math.min(100, known ? pct : 0));
  const d = 'M20 124 A100 100 0 0 1 220 124';
  const col = STATE_FILL[state] || STATE_FILL.none;
  return (
    <svg role="img" aria-label={known ? `${Math.round(pct)}% ${caption}` : caption} viewBox="0 0 240 140" style={{ display: 'block', overflow: 'visible', width: '100%', maxWidth: `min(${u(440, 200)}, calc(var(--wh) * 44))` }}>
      <defs><filter id="wbGlow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7" /></filter></defs>
      <path d={d} fill="none" stroke="var(--sl-track)" strokeWidth="16" strokeLinecap="round" />
      {known && p > 0 && state !== 'none' && <path d={d} fill="none" stroke={col} strokeWidth="16" strokeLinecap="round" strokeDasharray={`${(p / 100) * len} ${len}`} filter="url(#wbGlow)" opacity="0.5" />}
      {known && p > 0 && <path d={d} fill="none" stroke={col} strokeWidth="16" strokeLinecap="round" strokeDasharray={`${(p / 100) * len} ${len}`} />}
      <text x="120" y="104" textAnchor="middle" fill="var(--g-text-max)" style={{ fontFamily: 'var(--font-heading)', fontSize: 54, fontWeight: 300, letterSpacing: -2 }}>{known ? `${Math.round(pct)}%` : '–'}</text>
      <text x="120" y="128" textAnchor="middle" fill="var(--g-text-mid)" style={{ fontSize: 13 }}>{caption}</text>
    </svg>
  );
}

// ── A ring: the share of a stretch of days still free ───────────
export const WallRing = memo(function WallRing({ pct, state, label }) {
  const r = 50, c = 2 * Math.PI * r;
  return (
    <div style={{ textAlign: 'center', minWidth: 0 }}>
      <svg viewBox="0 0 130 130" role="img" aria-label={`${label}: ${pct}% available`} style={{ width: 'clamp(70px, calc(var(--wh) * 15), 220px)', height: 'clamp(70px, calc(var(--wh) * 15), 220px)', maxWidth: '100%' }}>
        <circle cx="65" cy="65" r={r} fill="none" stroke="var(--sl-track)" strokeWidth="10" />
        {pct > 0 && <circle cx="65" cy="65" r={r} fill="none" stroke={STATE_FILL[state]} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 65 65)" />}
        <text x="65" y="66" textAnchor="middle" fill="var(--g-text-max)" style={{ fontFamily: 'var(--font-heading)', fontSize: 28, fontWeight: 500 }}>{pct}%</text>
        <text x="65" y="84" textAnchor="middle" fill="var(--g-text-mid)" style={{ fontSize: 12 }}>available</text>
      </svg>
      <div className="sl-d" style={{ fontSize: u(16, 11), marginTop: 2, whiteSpace: 'nowrap' }}>{label}</div>
    </div>
  );
});

// ── Notices ─────────────────────────────────────────────────────
// A wall cannot be scrolled, so when there are more notices than fit the
// panel shows them a page at a time and turns the page every minute.
export const WallNotices = memo(function WallNotices({ messages, perPage = 3 }) {
  const pages = Math.max(1, Math.ceil(messages.length / perPage));
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (pages <= 1) return;
    const t = setInterval(() => setPage((i) => (i + 1) % pages), 60000);
    return () => clearInterval(t);
  }, [pages]);
  const at = page % pages;
  const shown = messages.slice(at * perPage, at * perPage + perPage);
  return (
    <section className="sl-panel" style={{ padding: `${u(22, 12)} ${u(24, 14)}`, display: 'flex', flexDirection: 'column', gap: u(12, 6), flex: 'none' }}>
      <span className="sl-sb">
        <span className="sl-h" style={{ fontSize: u(26, 16), fontWeight: 500, color: 'var(--g-text-max)' }}>Notices</span>
        {pages > 1 && <span className="sl-d" style={{ fontSize: u(18, 12) }}>{at + 1} of {pages}</span>}
      </span>
      {messages.length === 0 && <span className="sl-d" style={{ fontSize: u(20, 13) }}>No notices today.</span>}
      {shown.map((m, i) => (
        <span key={`${at}-${i}`} style={{ fontSize: u(22, 14), lineHeight: 1.4, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>
          {m.text}
          {(m.author || m.time) && <span className="sl-d" style={{ fontSize: u(15, 11), whiteSpace: 'nowrap' }}> · {[m.author, m.time].filter(Boolean).join(' ')}</span>}
        </span>
      ))}
    </section>
  );
});

// ── Who else has urgent slots this session ──────────────────────
// One line each: where they are (the square's colour), who, how many
// slots, and a bar of free against booked. Drawn smaller when there are
// more people than the card has room for.
export function WallClinicians({ clinicians, state, siteCol }) {
  const [ref, k] = useFit(clinicians.length);
  if (clinicians.length === 0) return null;
  const most = Math.max(1, ...clinicians.map((c) => c.total));
  return (
    <div ref={ref} className="wb-scroll" style={{ flex: 1, marginTop: u(8, 4), paddingTop: u(8, 4), borderTop: '1px solid var(--sl-line)', display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${u(160 * k, 120)}, 1fr))`, gap: `${u(6 * k, 3)} ${u(16 * k, 8)}`, alignContent: 'start' }}>
      {clinicians.map((c, i) => (
        <div key={i} title={[c.role, c.location].filter(Boolean).join(' · ') || undefined} style={{ minWidth: 0 }}>
          <div className="sl-sb" style={{ gap: u(8 * k, 4) }}>
            <span className="sl-r" style={{ gap: u(8 * k, 4), minWidth: 0 }}>
              <WallSq colour={c.location ? siteCol(c.location) : null} size={26 * k} min={18}>{initialsOf(c.displayName)}</WallSq>
              <span style={{ fontSize: u(15 * k, 11), color: 'var(--g-text-hi)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title ? `${c.title} ` : ''}{c.displayName}</span>
            </span>
            <span className="sl-h" style={{ fontSize: u(16 * k, 11), fontWeight: 600, color: 'var(--g-text-max)' }}>{c.total}</span>
          </div>
          <div aria-hidden="true" style={{ height: u(4, 3), borderRadius: 99, marginTop: u(3 * k, 1), overflow: 'hidden', display: 'flex', width: `${Math.max(8, (c.total / most) * 100)}%` }}>
            {c.avail > 0 && <span style={{ flex: c.avail, background: STATE_FILL[state === 'none' ? 'ok' : state] }} />}
            {c.booked > 0 && <span style={{ flex: c.booked, background: 'var(--sl-track)' }} />}
          </div>
        </div>
      ))}
    </div>
  );
}
