// app/v4/_lib/SectionStatus.js
//
// Server-component-safe primitives for surfacing setup-completion at a
// glance:
//
//   <SectionStatusStripe complete hint="…" />
//     A 2px coloured bar that sits at the top of a section's content
//     pane. Green when complete, amber when not. Hint text shown below.
//
//   <TabStatusDot complete />
//     A small coloured dot for use inside a tab label. Green/amber.
//     Two pixels tall, four wide — visible but not obtrusive.
//
//   <DashboardCompletenessStrip statuses={...} />
//     Five-segment strip showing each section's state at a glance.
//     Used at the top of the main dashboard so the user can see "what
//     still needs my attention" without clicking through each tab.
//     Clickable — jumps to the relevant tab.
//
// All are pure SVG/divs, no hooks. Safe in both server and client
// components.

import Link from 'next/link';

const GREEN = '#10b981';
const AMBER = '#f59e0b';

// Per-state chip for the completeness strip: the state is said in words
// as well as shown in colour.
const STATE_CHIP = {
  done:     { tone: 'ok',    word: 'Done' },
  todo:     { tone: 'tight', word: 'To do' },
  optional: { tone: 'mute',  word: 'Optional' },
};

/* ─── Per-section header stripe ──────────────────────────────────────── */

export function SectionStatusStripe({ complete, hint, label }) {
  return (
    <div className="mb-5">
      <div
        role="status"
        aria-label={complete ? `${label || 'Section'} complete` : `${label || 'Section'} needs attention`}
        style={{
          height: 3,
          background: complete ? GREEN : AMBER,
          borderRadius: 2,
          boxShadow: `0 0 12px ${complete ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'}`,
          opacity: 0.85,
        }}
      />
      {hint && (
        <div style={{
          fontSize: 13,
          color: complete ? 'var(--sl-ok-fg)' : 'var(--sl-tight-fg)',
          marginTop: 8,
          lineHeight: 1.4,
        }}>
          {complete ? 'Done. ' : 'Needs attention. '}{hint}
        </div>
      )}
    </div>
  );
}

/* ─── Small dot for inside a tab label ───────────────────────────────── */

export function TabStatusDot({ complete }) {
  return (
    <span
      aria-hidden
      style={{
        display: 'inline-block',
        width: 6,
        height: 6,
        borderRadius: '50%',
        background: complete ? GREEN : AMBER,
        marginRight: 6,
        verticalAlign: 'middle',
        boxShadow: `0 0 6px ${complete ? 'rgba(16,185,129,0.45)' : 'rgba(245,158,11,0.45)'}`,
      }}
    />
  );
}

/* ─── Dashboard-top "setup completeness" strip ───────────────────────── */

/**
 * @param {Object} props
 * @param {Object} props.statuses — output of getSectionStatuses()
 * @param {string} props.practicePath — e.g. "/v4/practice/<id>" for click-to-jump links
 */
export function DashboardCompletenessStrip({ statuses, practicePath }) {
  if (!statuses) return null;

  // Order matches the natural setup flow + the practice management tab order
  const items = [
    { key: 'details',    tab: 'details',     ...statuses.details },
    { key: 'clinicians', tab: 'clinicians',  ...statuses.clinicians },
    { key: 'teamnet',    tab: 'resources',   ...statuses.teamnet },
    { key: 'demand',     tab: 'demand',      ...statuses.demand },
    { key: 'team',       tab: 'users',       ...statuses.team },
  ];

  const todoCount = items.filter(i => i.state === 'todo').length;

  // Hide the strip once nothing needs attention (all required sections
  // done). Optional-and-empty sections never count as "to do", so they
  // don't keep the strip alive or nag the user.
  if (todoCount === 0) return null;

  return (
    <section className="sl-panel" aria-label="Setup still to finish" style={{ marginBottom: 20, borderColor: 'var(--sl-tight)' }}>
      <div className="sl-head">
        <h2 className="sl-title">Setup: {todoCount} {todoCount === 1 ? 'thing' : 'things'} to finish</h2>
      </div>
      <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, padding: 14 }}>
        {items.map((it) => {
          const chip = STATE_CHIP[it.state] || STATE_CHIP.optional;
          const inner = (
            <div className="sl-in" style={{ padding: '10px 12px', height: '100%' }}>
              <div className="sl-sb" style={{ gap: 8, marginBottom: it.hint ? 4 : 0 }}>
                <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--g-text-max)', minWidth: 0 }}>{it.label}</span>
                <span className={`sl-chip sl-chip-${chip.tone}`}>{chip.word}</span>
              </div>
              {it.hint && <div className="sl-d" style={{ fontSize: 13, lineHeight: 1.35 }}>{it.hint}</div>}
            </div>
          );
          if (!practicePath) return <div key={it.key}>{inner}</div>;
          return (
            <Link key={it.key} href={`${practicePath}?tab=${it.tab}`} className="hover:brightness-110" style={{ textDecoration: 'none', display: 'block' }}>
              {inner}
            </Link>
          );
        })}
      </div>
    </section>
  );
}
