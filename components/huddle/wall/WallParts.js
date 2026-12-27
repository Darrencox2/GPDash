'use client';
// The drawn pieces of the wall board. The board is read from across a
// room, so nothing here has a fixed size: every length is a multiple of
// one unit (--wu, set on the board from its own width and
// height) and so the whole board grows and shrinks with the screen.
import { useState, useEffect, useLayoutEffect, useRef, memo } from 'react';

// A length from the design (drawn at 1440 x 900, where one unit is 14.4px),
// scaled to this screen, never below `min` px.
export const u = (px, min = 11) => `max(${min}px, calc(var(--wu) * ${(px / 14.4).toFixed(3)}))`;

// The same, for the contents of a box that useFit shrinks to fit.
export const fu = (px, min = 11) => `max(${min}px, calc(var(--wu) * var(--fit, 1) * ${(px / 14.4).toFixed(3)}))`;

// A wall cannot be scrolled. useFit watches one box and, while what is in
// it is taller than the box, draws its contents smaller: lengths written
// with fu() follow the --fit it sets on the box (1 down to 0.45), and
// anything marked .wb-extra (a second line the board can live without) is
// dropped first. It measures and sets in one pass before the screen is
// painted, so nothing is ever seen at the wrong size, and it measures again
// whenever the board redraws, the box changes size or a font arrives.
function fitBox(el) {
  el.style.setProperty('--fit', '1');
  el.removeAttribute('data-tight');
  const over = () => el.scrollHeight > el.clientHeight + 1;
  if (!over()) return;
  el.setAttribute('data-tight', '');
  // Halve the gap between the largest size known to fit and the smallest
  // known not to, seven times: to within half a percent.
  let fits = 0.45, tooBig = 1;
  for (let i = 0; i < 7; i++) {
    const k = (fits + tooBig) / 2;
    el.style.setProperty('--fit', k.toFixed(3));
    if (over()) tooBig = k; else fits = k;
  }
  el.style.setProperty('--fit', fits.toFixed(3));
}
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
export function useFit() {
  const ref = useRef(null);
  // No dependency list on purpose: measuring is cheap and what is in the
  // box can change on any redraw.
  useIsoLayoutEffect(() => { if (ref.current) fitBox(ref.current); });
  useEffect(() => {
    const again = () => { if (ref.current) fitBox(ref.current); };
    // The box itself only: its own size never depends on --fit, so
    // refitting inside the callback cannot loop.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(again) : null;
    if (ro && ref.current) ro.observe(ref.current);
    window.addEventListener('resize', again);
    document.fonts?.addEventListener?.('loadingdone', again);
    return () => { ro?.disconnect(); window.removeEventListener('resize', again); document.fonts?.removeEventListener?.('loadingdone', again); };
  }, []);
  return ref;
}

// Written out in full so the stylesheet build can see them.
export const STATE_FILL = { ok: 'var(--sl-ok)', tight: 'var(--sl-tight)', short: 'var(--sl-short)', over: 'var(--sl-over)', none: 'var(--g-text-faint)' };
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

// An initials square tinted by site, at board scale. `fit` for one inside
// a box that useFit shrinks.
export function WallSq({ children, colour = null, size = 44, min = 22, fit = false }) {
  const len = fit ? fu : u;
  const style = colour
    ? { background: `color-mix(in srgb, ${colour} 22%, var(--g-tile))`, border: `1px solid color-mix(in srgb, ${colour} 55%, transparent)`, color: `color-mix(in srgb, ${colour} 70%, var(--g-text-max))` }
    : { background: 'var(--sl-mute-soft)', border: '1px solid var(--sl-line)', color: 'var(--g-text-soft)' };
  return <span aria-hidden="true" className="sl-sq" style={{ width: len(size, min), height: len(size, min), fontSize: len(size * 0.3, 10), borderRadius: len(size * 0.22, 5), ...style }}>{children}</span>;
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
      <svg viewBox="0 0 130 130" role="img" aria-label={`${label}: ${pct}% available`} style={{ width: 'clamp(64px, calc(var(--wh) * var(--fit, 1) * 15), 220px)', height: 'clamp(64px, calc(var(--wh) * var(--fit, 1) * 15), 220px)', maxWidth: '100%' }}>
        <circle cx="65" cy="65" r={r} fill="none" stroke="var(--sl-track)" strokeWidth="10" />
        {pct > 0 && <circle cx="65" cy="65" r={r} fill="none" stroke={STATE_FILL[state]} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 65 65)" />}
        <text x="65" y="66" textAnchor="middle" fill="var(--g-text-max)" style={{ fontFamily: 'var(--font-heading)', fontSize: 28, fontWeight: 500 }}>{pct}%</text>
        <text x="65" y="85" textAnchor="middle" fill="var(--g-text-mid)" style={{ fontSize: 14 }}>available</text>
      </svg>
      <div className="sl-d" style={{ fontSize: fu(16, 11), marginTop: 2, whiteSpace: 'nowrap' }}>{label}</div>
    </div>
  );
});

// ── Notices ─────────────────────────────────────────────────────
// A wall cannot be scrolled, so when there are more notices than fit the
// panel shows them a page at a time and turns the page every minute. The
// panel may take so much of the column and no more (.wb-notices); if a
// page of long notices is taller than that, fewer go on each page.
export const WallNotices = memo(function WallNotices({ messages, perPage = 3 }) {
  const ref = useRef(null);
  const sig = `${perPage}:${messages.length}:${messages.map((m) => String(m.text || '').length).join(',')}`;
  const [cap, setCap] = useState({ n: perPage, sig });
  const per = Math.max(1, cap.sig === sig ? cap.n : perPage);
  const pages = Math.max(1, Math.ceil(messages.length / per));
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (pages <= 1) return;
    const t = setInterval(() => setPage((i) => (i + 1) % pages), 60000);
    return () => clearInterval(t);
  }, [pages]);
  const at = page % pages;
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (el && per > 1 && el.scrollHeight > el.clientHeight + 1) setCap({ n: per - 1, sig });
  }, [per, sig, at]);
  // When the board changes size there may be room for more: start again
  // from the full page.
  useEffect(() => {
    const board = ref.current?.closest('.wb-root');
    if (!board || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setCap((c) => (c.n === perPage ? c : { n: perPage, sig: c.sig })));
    ro.observe(board);
    return () => ro.disconnect();
  }, [perPage]);
  const shown = messages.slice(at * per, at * per + per);
  return (
    <section ref={ref} aria-label="Notices" className="sl-panel wb-notices wb-scroll" style={{ padding: `${u(18, 12)} ${u(24, 14)}`, display: 'flex', flexDirection: 'column', gap: u(10, 6), flex: 'none' }}>
      <span className="sl-sb">
        <span className="sl-h" style={{ fontSize: u(26, 16), fontWeight: 500, color: 'var(--g-text-max)' }}>Notices</span>
        {pages > 1 && <span className="sl-d" style={{ fontSize: u(18, 12) }}>Page {at + 1} of {pages}</span>}
      </span>
      {messages.length === 0 && <span className="sl-d" style={{ fontSize: u(20, 13) }}>No notices today.</span>}
      {shown.map((m, i) => (
        <span key={`${at}-${i}`} style={{ fontSize: u(21, 14), lineHeight: 1.35, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>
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
  return clinicians.length === 0 ? null : <ClinicianGrid clinicians={clinicians} state={state} siteCol={siteCol} />;
}
function ClinicianGrid({ clinicians, state, siteCol }) {
  const ref = useFit();
  const most = Math.max(1, ...clinicians.map((c) => c.total));
  return (
    <div ref={ref} className="wb-scroll" style={{ flex: 1, marginTop: u(8, 4), paddingTop: u(8, 4), borderTop: '1px solid var(--sl-line)', display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${fu(170, 130)}, 1fr))`, gap: `${fu(8, 3)} ${fu(18, 8)}`, alignContent: 'start' }}>
      {clinicians.map((c, i) => {
        const name = `${c.title ? `${c.title} ` : ''}${c.displayName}`;
        return (
          <div key={i} title={[name, c.role, c.location].filter(Boolean).join(' · ')} style={{ minWidth: 0 }}>
            <div className="sl-sb" style={{ gap: fu(8, 4) }}>
              <span className="sl-r" style={{ gap: fu(8, 4), minWidth: 0 }}>
                <WallSq fit colour={c.location ? siteCol(c.location) : null} size={28} min={18}>{initialsOf(c.displayName)}</WallSq>
                <span style={{ fontSize: fu(17, 12), lineHeight: 1.15, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{name}</span>
              </span>
              <span className="sl-h" style={{ fontSize: fu(18, 12), fontWeight: 600, color: 'var(--g-text-max)', fontVariantNumeric: 'tabular-nums' }}>{c.total}</span>
            </div>
            <div aria-hidden="true" style={{ height: u(4, 3), borderRadius: 99, marginTop: fu(3, 1), overflow: 'hidden', display: 'flex', width: `${Math.max(8, (c.total / most) * 100)}%` }}>
              {c.avail > 0 && <span style={{ flex: c.avail, background: STATE_FILL[state === 'none' ? 'ok' : state] }} />}
              {c.booked > 0 && <span style={{ flex: c.booked, background: 'var(--sl-track)' }} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}
