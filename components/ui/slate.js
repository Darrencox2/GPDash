'use client';
// The Slate kit: the handful of pieces every page is built from. The CSS
// lives in app/globals.css (.sl-*); these are the React wrappers plus the
// two drawn pieces (gauge and ring) that carry a number.
import { createContext, useContext } from 'react';
import { tabsFor } from '@/components/SectionTabs';

// The page shell hands every page its place in the site, so the page's
// own top row can draw the tabs for that place beside its headline.
export const ShellContext = createContext({ activeSection: null, navigate: null, data: null });
export const useShell = () => useContext(ShellContext);

// ─── Page top ────────────────────────────────────────────────────
// One row: the sentence the page opens with and a line of context on the
// left; the views of this place and the page's actions on the right.
// `headline` is a string or the { state, title, detail } from lib/headline.
// `lead` is a control that sits before the sentence (Today's date stepper).
export function PageTop({ headline, sub, actions = null, lead = null, tabs = true, className = '' }) {
  const { activeSection, navigate, data } = useShell();
  const title = typeof headline === 'string' ? headline : headline?.title;
  const detail = typeof headline === 'string' ? null : headline?.detail;
  const state = typeof headline === 'string' ? null : headline?.state;
  const list = tabs && activeSection ? tabsFor(activeSection, data) : [];
  return (
    <div className={`flex items-center justify-between gap-x-5 gap-y-3 flex-wrap mb-4 ${className}`} data-headline={state || undefined}>
      <div className={`flex gap-x-4 gap-y-2 min-w-0 ${lead ? 'flex-col items-start sm:flex-row sm:items-center' : 'items-center'}`} style={{ flex: '1 1 320px' }}>
        {lead}
        <div className="min-w-0">
          <h1 className="sl-h" style={{ fontSize: 26, fontWeight: 500, letterSpacing: '-0.01em', lineHeight: 1.15, color: 'var(--g-text-max)', margin: 0 }}>{title}</h1>
          {(sub || detail) && <p className="sl-d" style={{ fontSize: 14, margin: '3px 0 0', lineHeight: 1.4 }}>{[sub, detail].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ' · '}{x}</span>)}</p>}
        </div>
      </div>
      {(list.length > 1 || actions) && (
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          {list.length > 1 && (
            <div role="tablist" aria-label="Views" className="sl-seg">
              {list.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={t.id === activeSection} onClick={() => navigate?.(t.id)}>{t.label}</button>
              ))}
            </div>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

// ─── Segmented control ───────────────────────────────────────────
export function Seg({ options, value, onChange, label = 'Options', small = false }) {
  return (
    <div role="group" aria-label={label} className="sl-seg" style={small ? { padding: 3 } : undefined}>
      {options.map((o) => {
        const id = o.id ?? o.value ?? o;
        return (
          <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)} style={small ? { minHeight: 32, padding: '0 11px', fontSize: 13 } : undefined}>{o.label ?? o}</button>
        );
      })}
    </div>
  );
}

// ─── Panel ───────────────────────────────────────────────────────
// A card with an optional header band. `right` sits at the end of the band.
export function Panel({ title, sub, right, children, className = '', style, pad = false, tone = null, ...rest }) {
  const edge = tone === 'tight' ? 'var(--sl-tight)' : tone === 'short' ? 'var(--sl-short)' : null;
  return (
    <section className={`sl-panel ${className}`} style={{ ...(edge ? { borderColor: edge } : {}), ...style }} {...rest}>
      {(title || right) && (
        <div className="sl-head">
          <div className="min-w-0 flex items-baseline gap-x-3 gap-y-0 flex-wrap">
            {title && <h2 className="sl-title">{title}</h2>}
            {sub && <span className="sl-d" style={{ fontSize: 13 }}>{sub}</span>}
          </div>
          {right && <div className="flex items-center gap-2 flex-wrap sl-d" style={{ fontSize: 13 }}>{right}</div>}
        </div>
      )}
      {pad ? <div style={{ padding: pad === true ? '14px 20px 18px' : pad }}>{children}</div> : children}
    </section>
  );
}

// ─── Stat tile ───────────────────────────────────────────────────
const TONE_FG = { ok: 'var(--sl-ok-fg)', tight: 'var(--sl-tight-fg)', short: 'var(--sl-short-fg)', over: 'var(--sl-over-fg)' };
export function Stat({ label, value, sub, tone = null, right = null, onClick, title }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="sl-in text-left" onClick={onClick} title={title} style={{ padding: '14px 16px', display: 'block', width: '100%', cursor: onClick ? 'pointer' : undefined }}>
      <div className="sl-sb"><span className="sl-d" style={{ fontSize: 13 }}>{label}</span>{right}</div>
      <div className="sl-h" style={{ fontSize: 26, fontWeight: 500, lineHeight: 1.2, color: TONE_FG[tone] || 'var(--g-text-max)', marginTop: 2 }}>{value}</div>
      {sub && <div className="sl-d" style={{ fontSize: 13, marginTop: 1 }}>{sub}</div>}
    </Tag>
  );
}
// A row of stats inside one panel, as every summary strip is drawn.
export function StatRow({ children, min = 180, className = '' }) {
  return (
    <div className={`sl-panel ${className}`} style={{ padding: 14 }}>
      <div className="sl-grid" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 10 }}>{children}</div>
    </div>
  );
}

// ─── Solid state tile (a session's slot count) ───────────────────
// state: 'over' | 'ok' | 'tight' | 'short' | 'none'
export function Tile({ n, label, state = 'none', w = 64, h = 40, size = 17, title, onClick, style }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`sl-tile sl-${state}`} title={title} onClick={onClick} style={{ width: w, minHeight: h, border: 0, cursor: onClick ? 'pointer' : undefined, ...style }}>
      <span className="sl-h" style={{ fontSize: size, fontWeight: 600 }}>{n}</span>
      {label && <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.04em' }}>{label}</span>}
    </Tag>
  );
}

// ─── Initials square, tinted by site ─────────────────────────────
// `colour` is the site colour (or any hex). Without one it is neutral.
export function Sq({ children, colour = null, size = 36, title }) {
  const style = colour
    ? { background: `color-mix(in srgb, ${colour} 22%, var(--g-tile))`, border: `1px solid color-mix(in srgb, ${colour} 55%, transparent)`, color: `color-mix(in srgb, ${colour} 70%, var(--g-text-max))` }
    : { background: 'var(--sl-mute-soft)', border: '1px solid var(--sl-line)', color: 'var(--g-text-soft)' };
  return <span className="sl-sq" title={title} style={{ width: size, height: size, fontSize: size < 32 ? 10.5 : 12, borderRadius: size < 32 ? 7 : 9, ...style }}>{children}</span>;
}

// ─── Status chip ─────────────────────────────────────────────────
// tone: ok | tight | short | over | mute, or solid-tight | solid-short | solid-ok
export function Chip({ tone = 'mute', children, title, style }) {
  return <span className={`sl-chip sl-chip-${tone}`} title={title} style={style}>{children}</span>;
}

// ─── Site heading (a coloured bar and the site name) ─────────────
export function SiteLabel({ name, colour, right = null }) {
  return (
    <div className="sl-sb" style={{ margin: '12px 0 6px' }}>
      <span className="sl-r" style={{ gap: 8 }}>
        <span aria-hidden="true" style={{ width: 3, height: 14, borderRadius: 2, background: colour || 'var(--g-text-mid)' }} />
        <span className="sl-k" style={{ color: colour || undefined }}>{name}</span>
      </span>
      {right && <span className="sl-d" style={{ fontSize: 13 }}>{right}</span>}
    </div>
  );
}

// ─── Half-circle gauge ───────────────────────────────────────────
// pct is 0..100+ (clamped for the arc). state colours the arc.
const STATE_HEX = { ok: 'var(--sl-ok)', tight: 'var(--sl-tight)', short: 'var(--sl-short)', over: 'var(--sl-over)', none: 'var(--g-text-faint)' };
export function Gauge({ pct = 0, state = 'none', label, width = 220, big = false }) {
  const r = 84, cx = 100, cy = 100, len = Math.PI * r;
  const p = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  const d = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  return (
    <div style={{ position: 'relative', width, maxWidth: '100%', margin: '0 auto' }}>
      <svg viewBox="0 0 200 112" width="100%" role="img" aria-label={`${Math.round(pct)} percent ${label || ''}`} style={{ display: 'block', overflow: 'visible' }}>
        <path d={d} fill="none" stroke="var(--sl-track)" strokeWidth="13" strokeLinecap="round" />
        <path d={d} fill="none" stroke={STATE_HEX[state] || STATE_HEX.none} strokeWidth="13" strokeLinecap="round" strokeDasharray={`${(p / 100) * len} ${len}`} style={{ filter: state !== 'none' ? `drop-shadow(0 0 ${big ? 12 : 8}px color-mix(in srgb, ${STATE_HEX[state]} 45%, transparent))` : undefined }} />
      </svg>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, textAlign: 'center' }}>
        <div className="sl-h" style={{ fontSize: width * 0.235, fontWeight: 300, lineHeight: 1, color: 'var(--g-text-max)' }}>{Number.isFinite(pct) ? `${Math.round(pct)}%` : '–'}</div>
        {label && <div className="sl-d" style={{ fontSize: Math.max(12, width * 0.06), marginTop: 2 }}>{label}</div>}
      </div>
    </div>
  );
}

// ─── Ring (a share of something) ─────────────────────────────────
export function Ring({ pct = 0, state = 'ok', size = 84, caption = 'available' }) {
  const r = 34, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  return (
    <div style={{ position: 'relative', width: size, height: size, margin: '0 auto' }}>
      <svg viewBox="0 0 84 84" width={size} height={size} role="img" aria-label={`${Math.round(p)} percent ${caption}`}>
        <circle cx="42" cy="42" r={r} fill="none" stroke="var(--sl-track)" strokeWidth="6" />
        <circle cx="42" cy="42" r={r} fill="none" stroke={STATE_HEX[state] || STATE_HEX.ok} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(p / 100) * c} ${c}`} transform="rotate(-90 42 42)" />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span className="sl-h" style={{ fontSize: size * 0.25, fontWeight: 500, lineHeight: 1, color: 'var(--g-text-max)' }}>{Math.round(p)}%</span>
        <span className="sl-d" style={{ fontSize: 11 }}>{caption}</span>
      </div>
    </div>
  );
}

// ─── Bars (a small column chart) ─────────────────────────────────
// items: [{ label, value, top?, state? | colour? }]
export function Bars({ items = [], height = 150, colour = 'var(--accent-2)', barWidth = 46 }) {
  const max = Math.max(1, ...items.map((i) => i.value || 0));
  return (
    <div className="flex items-end justify-around gap-3" style={{ height: height + 44 }}>
      {items.map((it, i) => (
        <div key={i} className="flex flex-col items-center" style={{ minWidth: 0 }}>
          <span style={{ fontSize: 12, color: 'var(--g-text-soft)', marginBottom: 4 }}>{it.top ?? it.value}</span>
          <div title={it.title} style={{ width: barWidth, maxWidth: '100%', height: Math.max(3, ((it.value || 0) / max) * height), borderRadius: 6, background: it.state ? STATE_HEX[it.state] : (it.colour || colour) }} />
          <span className="sl-d" style={{ fontSize: 12, marginTop: 6, whiteSpace: 'nowrap' }}>{it.label}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Date block (number over month) ──────────────────────────────
export function DateBlock({ day, month, size = 52 }) {
  return (
    <div className="sl-in flex flex-col items-center justify-center" style={{ width: size, height: size, flex: 'none' }}>
      <span className="sl-h" style={{ fontSize: size * 0.36, fontWeight: 500, lineHeight: 1, color: 'var(--g-text-max)' }}>{day}</span>
      <span className="sl-d" style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', marginTop: 2 }}>{month}</span>
    </div>
  );
}
