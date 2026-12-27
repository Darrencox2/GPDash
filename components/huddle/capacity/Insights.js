'use client';
// What sits under the six-week grid: a strip of five figures that sum the
// grid up, and a panel that opens any of them into the days or weeks behind
// it. The figures are all taken from the grid's own weeks.
import { Panel, Seg } from '@/components/ui/slate';
import { sessionState, demandChipStyle, STATE_FG, STATE_FILL } from './bands';

const TONE = { ok: 'var(--sl-ok-fg)', tight: 'var(--sl-tight-fg)', short: 'var(--sl-short-fg)', over: 'var(--sl-over-fg)' };

function Figure({ label, value, sub, tone, onClick, title }) {
  return (
    <button type="button" onClick={onClick} title={title} className="sl-panel text-left"
      style={{ flex: '1 1 180px', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 2, cursor: 'pointer', color: 'var(--g-text-hi)', font: 'inherit' }}>
      <span className="sl-d" style={{ fontSize: 12 }}>{label}</span>
      <span className="sl-h" style={{ fontSize: 22, fontWeight: 500, lineHeight: 1.15, color: TONE[tone] || 'var(--g-text-max)' }}>{value}</span>
      <span className="sl-d" style={{ fontSize: 12 }}>{sub}</span>
    </button>
  );
}

export function StatStrip({ figures, topDemand, wait, breaches, staffingError, minimumsSet, hasSites, onOpen, onStaffing, onFilters }) {
  const { judged, below, mostly, tightest } = figures;
  const top = topDemand[0];
  const w = wait?.tenth;
  const breachSub = breaches.length
    ? `${breaches.slice(0, 2).join(', ')}${breaches.length > 2 ? ` and ${breaches.length - 2} more` : ''}`
    : 'every day meets its minimum';
  return (
    <div className="flex flex-wrap" style={{ gap: 12 }}>
      <Figure label="Sessions below demand" onClick={() => onOpen('short')} title="Sessions drawn tight or short against their urgent target, from today on"
        value={judged > 0 ? `${below} of ${judged}` : '\u2013'} tone={judged > 0 ? (below > 0 ? 'tight' : 'ok') : null}
        sub={judged === 0 ? 'no urgent target set' : below === 0 ? 'all on or over target' : mostly ? `mostly ${mostly}` : 'tight or short against target'} />
      <Figure label="Highest demand" onClick={() => onOpen('demand')}
        value={top ? `${top.dayShort} ${top.dayNum} ${top.monthStr}` : '\u2013'}
        sub={top ? `${top.predicted} requests predicted` : 'no prediction yet'} />
      <Figure label="Tightest week" onClick={() => onOpen('trend')}
        value={tightest ? tightest.ws.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : '\u2013'}
        tone={tightest && tightest.state !== 'none' ? tightest.state : null}
        sub={tightest ? `${tightest.slots} of ${tightest.target} urgent slots` : 'no urgent target set'} />
      <Figure label="Routine wait" onClick={() => onOpen('routine')} title="Working days until the tenth free routine GP slot"
        value={!wait ? '\u2013' : !w ? 'Over 60 days' : w.days === 0 ? 'Today' : `${w.days} ${w.days === 1 ? 'day' : 'days'}`}
        tone={!wait ? null : !w ? 'short' : w.days <= 3 ? 'ok' : w.days <= 7 ? 'tight' : 'short'}
        sub={!wait ? 'no GP routine slots found' : w ? `to the 10th free GP slot, ${w.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}` : 'fewer than 10 free GP slots'} />
      {hasSites && (
        <Figure label="Site minimums" onClick={minimumsSet ? onStaffing : onFilters} title={minimumsSet ? 'Show site staffing in each day' : 'Set a minimum clinician count per site'}
          value={staffingError ? 'Not counted' : !minimumsSet ? 'Not set' : `${breaches.length} ${breaches.length === 1 ? 'breach' : 'breaches'}`}
          tone={staffingError ? 'short' : !minimumsSet ? null : breaches.length ? 'tight' : 'ok'}
          sub={staffingError ? `could not be worked out: ${staffingError}` : !minimumsSet ? 'no minimum clinician count yet' : breachSub} />
      )}
    </div>
  );
}

const dayLabel = (d) => `${d.dayShort} ${d.dayNum} ${d.monthStr}`;
const Empty = ({ children }) => <p className="sl-d text-center" style={{ margin: 0, padding: '18px 0' }}>{children}</p>;
const Bar = ({ pct, fill }) => (
  <span style={{ flex: 1, minWidth: 30, height: 6, borderRadius: 3, background: 'var(--sl-track)', overflow: 'hidden' }}>
    <span style={{ display: 'block', width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', background: fill }} />
  </span>
);
const ROW = { padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, color: 'var(--g-text-hi)', font: 'inherit', width: '100%' };
const GRID2 = { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 };

const SEVERITY = {
  high: { label: 'High', chip: 'sl-chip-solid-short', edge: 'var(--sl-short)' },
  medium: { label: 'Medium', chip: 'sl-chip-solid-tight', edge: 'var(--sl-tight)' },
};

export function InsightPanel({ selected, onSelect, weeks, shortDays, topDemand, patterns, rTarget, onPickDay }) {
  const urgentWeeks = weeks.filter((w) => w.wU > 0);
  const routineWeeks = weeks.filter((w) => w.wR > 0);
  const highCount = patterns.filter((p) => p.severity === 'high').length;
  const options = [
    { id: 'short', label: `Below target \u00b7 ${shortDays.length}` },
    { id: 'demand', label: `Highest demand \u00b7 ${topDemand.length}` },
    { id: 'routine', label: 'Routine by week' },
    { id: 'trend', label: 'Week on week' },
    { id: 'patterns', label: `Patterns \u00b7 ${patterns.length}${highCount ? ` (${highCount} high)` : ''}` },
  ];
  return (
    <Panel title="Look closer" sub={selected ? null : 'The days and weeks behind the figures above'}
      right={<Seg small label="What to look at" options={options} value={selected} onChange={(id) => onSelect(selected === id ? null : id)} />}>
      {selected && (
        <div style={{ padding: '14px 18px 16px' }}>
          {selected === 'short' && (shortDays.length === 0
            ? <Empty>All days are meeting their urgent capacity target.</Empty>
            : (
              <div className="sl-grid sl-stack-md" style={GRID2}>
                {shortDays.map((d) => {
                  const u = d.amS + d.pmS, t = d.amT + d.pmT;
                  return (
                    <button key={d.isoKey} type="button" onClick={() => onPickDay(d.isoKey)} className="sl-in text-left" style={{ ...ROW, cursor: 'pointer' }}>
                      <span style={{ fontWeight: 600, width: 88, flex: 'none' }}>{dayLabel(d)}</span>
                      <Bar pct={(u / t) * 100} fill="var(--sl-short)" />
                      <span style={{ fontWeight: 600, color: 'var(--sl-short-fg)' }}>{u}</span>
                      <span className="sl-d" style={{ fontSize: 13 }}>of {t}</span>
                    </button>
                  );
                })}
              </div>
            ))}

          {selected === 'demand' && (topDemand.length === 0
            ? <Empty>No demand prediction data yet.</Empty>
            : (
              <div className="sl-grid sl-stack-md" style={GRID2}>
                {topDemand.map((d) => {
                  const u = d.amS + d.pmS;
                  const cov = d.needed > 0 ? Math.round((u / d.needed) * 100) : 100;
                  const tone = cov >= 90 ? 'ok' : cov >= 80 ? 'tight' : 'short';
                  return (
                    <button key={d.isoKey} type="button" onClick={() => onPickDay(d.isoKey)} className="sl-in text-left" style={{ ...ROW, cursor: 'pointer' }}>
                      <span style={{ fontWeight: 600, width: 88, flex: 'none' }}>{dayLabel(d)}</span>
                      <span style={{ fontSize: 12, borderRadius: 5, padding: '0 6px', flex: 'none', ...demandChipStyle(d.dc) }}>{d.dc.mark && <>{d.dc.mark} </>}{d.predicted}</span>
                      <span className="sl-d" style={{ fontSize: 13, flex: 1 }}>needs {d.needed} urgent</span>
                      {d.hasData ? (
                        <span className="text-right" style={{ flex: 'none', lineHeight: 1.25 }}>
                          <span style={{ display: 'block', fontWeight: 600, color: TONE[tone] }}>{tone === 'ok' ? 'OK' : tone === 'tight' ? 'Tight' : 'Short'}</span>
                          <span className="sl-d" style={{ fontSize: 12 }}>{u} of {d.needed}</span>
                        </span>
                      ) : <span className="sl-d" style={{ flex: 'none', fontSize: 12 }}>not exported yet</span>}
                    </button>
                  );
                })}
              </div>
            ))}

          {selected === 'routine' && (rTarget <= 0
            ? <Empty>Set a weekly routine target under Filters and targets to judge each week against it.</Empty>
            : routineWeeks.length === 0
              ? <Empty>No routine slot data uploaded yet.</Empty>
              : (
                <div className="sl-grid sl-stack-md" style={GRID2}>
                  {routineWeeks.map((w) => {
                    const st = sessionState(w.wR, rTarget);
                    return (
                      <div key={w.label} className="sl-in" style={ROW}>
                        <span style={{ fontWeight: 600, width: 88, flex: 'none' }}>Wk {weeks.indexOf(w) + 1} <span className="sl-d" style={{ fontWeight: 400, fontSize: 12 }}>{w.label}</span></span>
                        <Bar pct={(w.wR / rTarget) * 100} fill={STATE_FILL[st]} />
                        <span style={{ fontWeight: 600, color: STATE_FG[st] }}>{w.wR}</span>
                        <span className="sl-d" style={{ fontSize: 13 }}>of {rTarget}</span>
                      </div>
                    );
                  })}
                </div>
              ))}

          {selected === 'trend' && (urgentWeeks.length === 0
            ? <Empty>No urgent data uploaded yet.</Empty>
            : (
              <div className="sl-grid sl-stack-md" style={GRID2}>
                {urgentWeeks.map((w, i, arr) => {
                  const delta = i > 0 ? w.wU - arr[i - 1].wU : 0;
                  return (
                    <div key={w.label} className="sl-in" style={ROW}>
                      <span style={{ fontWeight: 600, width: 88, flex: 'none' }}>Wk {weeks.indexOf(w) + 1} <span className="sl-d" style={{ fontWeight: 400, fontSize: 12 }}>{w.label}</span></span>
                      <span><span style={{ fontWeight: 600 }}>{w.wU}</span> <span className="sl-d" style={{ fontSize: 13 }}>urgent{w.wT > 0 ? ` of ${w.wT}` : ''}</span></span>
                      <span><span style={{ fontWeight: 600 }}>{w.wR}</span> <span className="sl-d" style={{ fontSize: 13 }}>routine</span></span>
                      {delta !== 0 && <span style={{ marginLeft: 'auto', fontWeight: 600, color: delta > 0 ? 'var(--sl-ok-fg)' : 'var(--sl-short-fg)', whiteSpace: 'nowrap' }}>{delta > 0 ? '\u2191' : '\u2193'}{Math.abs(delta)} urgent</span>}
                    </div>
                  );
                })}
              </div>
            ))}

          {selected === 'patterns' && (patterns.length === 0
            ? (
              <div className="text-center" style={{ padding: '14px 0' }}>
                <div style={{ color: 'var(--g-text-max)', marginBottom: 6 }}>Nothing flagged.</div>
                <div className="sl-d" style={{ fontSize: 13, maxWidth: 520, margin: '0 auto', lineHeight: 1.5 }}>No recurring capacity issues detected in the current data. Patterns become more reliable once you have several weeks of CSV uploads: the detector looks across all available data to spot weekday-level imbalances, single-clinician concentration risk, routine target streaks, and a handful of other things.</div>
              </div>
            )
            : (
              <div className="flex flex-col" style={{ gap: 10 }}>
                {patterns.map((p) => {
                  const sev = SEVERITY[p.severity] || { label: 'Info', chip: 'sl-chip-mute', edge: 'var(--sl-line)' };
                  return (
                    <article key={p.id} className="sl-in" style={{ borderColor: sev.edge, overflow: 'hidden' }}>
                      <div className="flex items-start" style={{ gap: 12, padding: '12px 14px', borderBottom: '1px solid var(--sl-line)' }}>
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--g-text-mid)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', marginTop: 3 }}><path d={p.icon} /></svg>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <span className={`sl-chip ${sev.chip}`} style={{ fontSize: 12 }}>{sev.label}</span>
                          <div style={{ fontWeight: 600, color: 'var(--g-text-max)', marginTop: 4, lineHeight: 1.35 }}>{p.title}</div>
                        </div>
                        {p.affectedDates.length > 0 && <button type="button" onClick={() => onPickDay(p.affectedDates[0])} className="sl-btn sl-btn-sm" style={{ flex: 'none' }}>See day</button>}
                      </div>
                      <div className="flex flex-col" style={{ padding: '12px 14px', gap: 10 }}>
                        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--g-text-soft)' }}>{p.detail}</p>
                        {p.evidence && p.evidence.length > 0 && (
                          <div>
                            <div className="sl-k" style={{ marginBottom: 4 }}>Evidence</div>
                            {p.evidence.map((ev, j) => (
                              <div key={j} className="sl-row" style={{ padding: '6px 0', fontSize: 13 }}>
                                <span className="sl-d" style={{ flex: 'none' }}>{ev.label}</span>
                                <span className="text-right" style={{ marginLeft: 'auto', fontWeight: 500 }}>{ev.value}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        {p.suggestion && (
                          <div style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--sl-mute-soft)', borderLeft: '2px solid var(--accent-2)' }}>
                            <div className="sl-k" style={{ marginBottom: 2 }}>Suggestion</div>
                            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--g-text-soft)' }}>{p.suggestion}</p>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ))}
        </div>
      )}
    </Panel>
  );
}
