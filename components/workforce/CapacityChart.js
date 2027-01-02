'use client';
// ═══════════════════════════════════════════════════════════════════════════
// CapacityChart — the line above the Staff Changes grid
// ═══════════════════════════════════════════════════════════════════════════
// Two views of the same measure (total sessions a week for whoever the role
// filter leaves in), and a ribbon naming the person behind every step:
//
//   level — where capacity sits, on a scale with numbers on it
//   delta — the same series minus where the period on view STARTS, so zero
//           is "what we began the year with" and every point reads as up
//           or down on that. It used to be minus today, which put the start
//           of the year at +6 and left nobody sure what zero was.
//
// It renders INSIDE the grid's scroll container, on the grid's own column
// track (200px gutter + 13 equal months), so a step in the line sits directly
// above the month square that caused it. Everything the eye must read stays
// HTML at real pixels; only the marks are SVG.
import { useEffect, useMemo, useRef, useState } from 'react';
import { monthLabel, monthFraction } from '@/lib/staff-plan';
import { toLocalIso } from '@/lib/data';

// Shared with the grid below, so a chip means the same thing in both places.
// `tone` is the matching Slate chip; bg / bd / fg are the same state for the
// marks the chart draws itself. All theme tokens, so both themes hold.
const tone = (t) => ({ tone: t, bg: `var(--sl-${t}-soft)`, bd: `color-mix(in srgb, var(--sl-${t}) 45%, transparent)`, fg: `var(--sl-${t}-fg)` });
export const EVENT_TONE = {
  join: tone('ok'),
  return: tone('ok'),
  leave: tone('short'),
  temp_leave: tone('tight'),
  change: tone('over'),
};
// The one definition of the track the chart AND the grid rows sit on -
// StaffChanges imports it, so the step-over-its-month alignment cannot be
// broken by editing one copy.
export const GRID_COLS = '200px repeat(13, minmax(0, 1fr))';
const H = 186;            // plot height; month names come from the grid header
const PT = 16, PB = 10;
const CHIP_W = 78;        // ribbon chips are packed into lanes at this width
const MINUS = '\u2212';   // a real minus, matching the chips
const GROUP_ROWS = [['gp', 'GPs'], ['nursing', 'Nursing'], ['hca', 'HCAs'], ['other', 'Other']];

// Ticks a person would choose. Aims for a readable gridline every few
// sessions rather than the three it used to draw: on a 13-session year a
// step of 5 gave you 145/150/155 and nothing to measure a 2-session move
// against. Sessions are whole numbers, so their steps are too - half a
// session is not a thing anyone counts in.
function niceTicks(lo, hi, integer) {
  const span = Math.max(hi - lo, 1e-9);
  const mag = Math.pow(10, Math.floor(Math.log10(span / 6)));
  const bases = integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  let step = bases[bases.length - 1] * mag;
  for (const b of bases) {
    const s = b * mag;
    if (integer && s < 1) continue;
    if (span / s <= 10) { step = s; break; }
  }
  const first = Math.ceil(lo / step) * step;
  const out = [];
  for (let v = first; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

export default function CapacityChart({
  months, todayMk, timeline, per1000, listSizeAt, view, onViewChange, goalAt = null, goalDates = [], goalLabel = '', goalAction = null, measure = 'Sessions', legendElsewhere = false }) {
  const plotRef = useRef(null);
  const [W, setW] = useState(760);
  const [hover, setHover] = useState(null);      // month index under the pointer
  const [openRibbon, setOpenRibbon] = useState(false);

  // The plot is a grid cell, so its width is whatever the track gives it.
  useEffect(() => {
    const node = plotRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, e.contentRect.width)));
    ro.observe(node);
    setW(Math.max(320, node.clientWidth));
    return () => ro.disconnect();
  }, []);

  const todayIso = useMemo(() => toLocalIso(new Date()), []);   // local day, the app's convention
  const steps = timeline.steps;
  // Paged to a year that does not contain today? Then there is no "today"
  // on this axis: the delta view would baseline against the window edge and
  // call it today, which is a lie. Level view only, and the gutter split is
  // labelled for what it shows.
  const todayInWindow = todayIso >= `${months[0]}-01` && todayIso.slice(0, 7) <= months[months.length - 1];

  // Per 1,000 patients divides by the list size in force on that date; the
  // NHS-published sizes are sparse, so listSizeAt carries the last one on.
  const val = useMemo(() => (v, date) => {
    if (!per1000) return v;
    const size = listSizeAt?.(date);
    return size ? Math.round((v / (size / 1000)) * 10) / 10 : null;
  }, [per1000, listSizeAt]);

  const { nowValue, nowGroups } = useMemo(() => {
    let at = steps[0];
    for (const s of steps) if (s.date <= todayIso) at = s;
    return { nowValue: at?.value ?? 0, nowGroups: at?.byGroup || {} };
  }, [steps, todayIso]);

  // The goal in force on a date, in the unit on view. It can change over
  // the year, so it is a function of the date and not one number.
  const goalOn = useMemo(() => (date) => {
    const g = goalAt ? goalAt(date) : null;
    return g == null ? null : val(g, date);
  }, [goalAt, val]);
  const goalV = goalOn(todayIso);
  const mode = view === 'goal' && goalV != null ? 'goal' : view === 'delta' ? 'delta' : 'level';
  const isDelta = mode !== 'level';

  // In the goal view the line is measured from the goal, so a day the goal
  // changes is a day the line moves, and needs a point of its own.
  const winStart = `${months[0]}-01`;
  const goalSteps = useMemo(() => (goalDates || []).filter((d) => d > winStart && d.slice(0, 7) <= months[months.length - 1]), [goalDates, winStart, months]);
  const series = useMemo(() => {
    const out = steps.map((s) => ({ ...s, v: val(s.value, s.date) })).filter((s) => s.v != null);
    if (mode !== 'goal') return out;
    for (const d of goalSteps) {
      if (out.some((s) => s.date === d)) continue;
      let at = null;
      for (const s of steps) if (s.date <= d) at = s;
      const v = at ? val(at.value, d) : null;
      if (v != null) out.push({ ...at, date: d, x: monthFraction(d, months), v });
    }
    return out.sort((x, y) => x.date.localeCompare(y.date));
  }, [steps, val, mode, goalSteps, months]);
  const startValue = series[0]?.v ?? 0;
  const baseAt = (date) => (mode === 'goal' ? (goalOn(date) ?? 0) : mode === 'delta' ? startValue : 0);
  const r1 = (n) => Math.round(n * 10) / 10;
  // The goal as a stepped line, for the views where it is not the zero line.
  const goalLine = goalV == null || mode === 'goal' ? [] : [winStart, ...goalSteps].map((d) => ({ x: d === winStart ? 0 : monthFraction(d, months), y: r1(goalOn(d) - baseAt(d)), v: goalOn(d) })).filter((p) => Number.isFinite(p.y));
  const nowV = val(nowValue, todayIso);
  const gap = goalV == null || nowV == null ? null : r1(nowV - goalV);
  const startLabel = `the start of ${monthLabel(months[0])}`;
  const plotted = series.map((s) => ({ ...s, y: r1(s.v - baseAt(s.date)) }));

  const vals = plotted.map((s) => s.y);
  const empty = vals.length === 0;
  const rawLo = empty ? 0 : Math.min(...vals, isDelta ? 0 : Infinity, ...goalLine.map((p) => p.y));
  const rawHi = empty ? 1 : Math.max(...vals, isDelta ? 0 : -Infinity, ...goalLine.map((p) => p.y));
  const pad = Math.max((rawHi - rawLo) * 0.22, per1000 ? 0.3 : 2);
  const lo = rawLo - pad, hi = rawHi + pad;

  const X = (x) => (W * x) / 13;
  const Y = (v) => PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo || 1));
  const todayX = X(monthFraction(todayIso, months));
  const unit = per1000 ? '/1k' : '/wk';

  // Step-after: a value holds until the next breakpoint.
  const linePath = (() => {
    if (!plotted.length) return '';
    let d = `M ${X(plotted[0].x)} ${Y(plotted[0].y)}`;
    for (let i = 1; i < plotted.length; i++) d += ` L ${X(plotted[i].x)} ${Y(plotted[i - 1].y)} L ${X(plotted[i].x)} ${Y(plotted[i].y)}`;
    return `${d} L ${X(13)} ${Y(plotted[plotted.length - 1].y)}`;
  })();
  const areaPath = linePath ? `${linePath} L ${X(13)} ${Y(0)} L ${X(plotted[0].x)} ${Y(0)} Z` : '';

  const valueAt = (date) => {
    let v = plotted[0];
    for (const s of plotted) if (s.date <= date) v = s;
    return v;
  };
  const low = plotted.reduce((a, b) => (b.y < a.y ? b : a), plotted[0] || { y: 0, x: 0 });
  const endY = plotted.length ? plotted[plotted.length - 1].y : 0;

  // Ribbon: chips packed into lanes so two people moving days apart both show.
  const lanes = (() => {
    const ends = [];
    return timeline.marks.map((m) => {
      const left = Math.max(0, Math.min(W - CHIP_W, X(m.x) - CHIP_W / 2));
      let lane = ends.findIndex((r) => r <= left - 3);
      if (lane < 0) { lane = ends.length; ends.push(0); }
      ends[lane] = left + CHIP_W;
      return { m, left, lane };
    });
  })();
  const laneCount = lanes.reduce((n, l) => Math.max(n, l.lane + 1), 0);

  const hoverInfo = hover == null ? null : {
    mk: months[hover],
    marks: timeline.marks.filter((m) => m.date.slice(0, 7) === months[hover]),
    start: valueAt(`${months[hover]}-01`),
    end: valueAt(`${months[hover]}-31`),
  };

  return (
    <div>
      {/* ── chart row: gutter carries the reading, plot sits on the months ── */}
      <div style={{ display: 'grid', gridTemplateColumns: GRID_COLS, borderBottom: '1px solid var(--sl-line)' }}>
        <div className="px-3 py-2 flex flex-col justify-center gap-1.5"
          style={{ borderRight: '1px solid var(--sl-line)', position: 'relative', paddingRight: 40 }}>
          {/* A real y-axis, sitting in the gutter rather than over the plot.
              Drawn as HTML so the numbers hold their size at any width, and
              so a gridline value can never be crossed by the line it
              describes - which is what happened when they lived inside. */}
          {!empty && niceTicks(lo, hi, !per1000).map((t) => (
            <span key={t} className="sl-m sl-d" aria-hidden="true"
              style={{ position: 'absolute', right: 6, top: Y(t) - 8, fontSize: 12, lineHeight: '16px', whiteSpace: 'nowrap' }}>
              {isDelta && t > 0 ? `+${t}` : String(t).replace('-', MINUS)}
            </span>
          ))}
          <div className="sl-seg" role="group" aria-label="What the line shows" style={{ padding: 2, borderRadius: 9, width: 'fit-content', gap: goalV != null ? 0 : undefined }}>
            {[['level', 'Sessions'], ['delta', 'Change'], ...(goalV != null ? [['goal', 'Goal']] : [])].map(([k, label]) => (
              <button key={k} type="button" onClick={() => onViewChange(k)} aria-pressed={mode === k}
                title={k === 'goal' ? `Sessions a week above or below the goal of ${goalV}${unit}, which is the zero line` : k === 'delta' ? `Sessions a week above or below ${startLabel}, which is the zero line` : 'Total sessions a week'}
                style={{ minHeight: 32, padding: goalV != null ? '0 4px' : '0 8px', fontSize: goalV != null ? 11.5 : 12.5, letterSpacing: goalV != null ? '-0.01em' : undefined, borderRadius: 7, flex: 'none' }}>{label}</button>
            ))}
          </div>
          {/* Hovering swaps this panel to that month's detail. The readout
              used to float over the plot, hiding the very line it was
              describing; the gutter is the chart's own reading space and
              covers nothing. */}
          {hoverInfo ? (
            <div>
              <div className="sl-k">
                {monthLabel(hoverInfo.mk)} {hoverInfo.mk.slice(0, 4)}
              </div>
              <div className="sl-m" style={{ fontSize: 17, fontWeight: 700, color: 'var(--g-text-max)', lineHeight: 1.25 }}>
                {hoverInfo.end ? `${isDelta && hoverInfo.end.y > 0 ? '+' : ''}${String(hoverInfo.end.y).replace('-', MINUS)}` : '–'}
                <span className="sl-d" style={{ fontSize: 12, fontWeight: 400 }}> {unit}</span>
              </div>
              {hoverInfo.start && hoverInfo.end && hoverInfo.start.y !== hoverInfo.end.y && (
                <div className="sl-d" style={{ fontSize: 12, lineHeight: 1.3 }}>
                  from {String(hoverInfo.start.y).replace('-', MINUS)} on the 1st
                </div>
              )}
              {hoverInfo.marks.slice(0, 3).map((m, i) => (
                <div key={i} className="truncate" style={{ fontSize: 12, color: (EVENT_TONE[m.type] || EVENT_TONE.change).fg, lineHeight: 1.45 }}
                  title={`${m.name}${m.code ? ` · ${m.code}` : ''} ${m.delta > 0 ? '+' : MINUS}${Math.abs(m.delta)} on ${Number(m.date.slice(8, 10))} ${monthLabel(m.date.slice(0, 7))}`}>
                  {Number(m.date.slice(8, 10))} {m.tag}{m.code ? ` ${m.code}` : ''}{' '}
                  <b style={{ fontFamily: 'var(--font-mono)' }}>{m.delta > 0 ? '+' : MINUS}{Math.abs(m.delta)}</b>
                </div>
              ))}
              {hoverInfo.marks.length > 3 && (
                <div className="sl-d" style={{ fontSize: 12 }}>and {hoverInfo.marks.length - 3} more</div>
              )}
            </div>
          ) : (
            <>
              {/* What the axis is counting - it had no unit anywhere except
                  the end-of-line label. */}
              <div className="sl-k">
                {per1000 ? `${measure} per 1,000 patients` : `${measure} a week`}
              </div>
              {/* The goal and how far off it today is - the comparison the
                  chart exists to make, said in words as well as drawn. */}
              {goalV != null ? (
                <div style={{ fontSize: 12.5, lineHeight: 1.5 }} title={goalLabel ? `The goal is ${goalLabel}` : undefined}>
                  <div className="flex justify-between gap-2 sl-d">
                    <span>Today <b className="sl-m" style={{ color: 'var(--g-text-hi)' }}>{nowV ?? '–'}</b></span>
                    <span>Goal <b className="sl-m" style={{ color: 'var(--g-text-hi)' }}>{goalV}</b></span>
                  </div>
                  {gap != null && (
                    <div className="sl-m" style={{ fontWeight: 700, color: gap < 0 ? 'var(--sl-short-fg)' : 'var(--sl-ok-fg)' }}>
                      {gap === 0 ? 'On the goal' : `${Math.abs(gap)} ${gap < 0 ? 'below' : 'above'} goal`}
                    </div>
                  )}
                  {goalAction}
                </div>
              ) : goalAction}
              {/* The split today (or at the start of a paged-away year), which
                  the line itself cannot show: it is what says a dip is GPs
                  rather than the practice as a whole. */}
              <div className="sl-d" style={{ fontSize: 12.5, lineHeight: 1.6 }} title={todayInWindow ? 'Sessions a week today, by staff group' : 'Sessions a week at the start of this year, by staff group'}>
                {GROUP_ROWS.filter(([k]) => nowGroups[k]).map(([k, label]) => (
                  <div key={k} className="flex justify-between gap-2">
                    <span>{label}</span>
                    <span className="sl-m" style={{ color: 'var(--g-text-hi)', fontWeight: 700 }}>{val(nowGroups[k], todayIso) ?? '–'}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div ref={plotRef} style={{ gridColumn: '2 / -1', position: 'relative' }}
          onMouseLeave={() => setHover(null)}>
          {empty ? (
            <div className="flex items-center justify-center sl-d" style={{ height: H, fontSize: 14 }}>
              Per 1,000 needs a list size and none is recorded for this practice yet.
            </div>
          ) : (
          <svg width={W} height={H} style={{ display: 'block' }} role="img"
            aria-label={isDelta
              ? `Sessions a week above or below ${mode === 'goal' ? `the goal of ${goalV}` : `the ${startValue} at ${startLabel}`}, across ${monthLabel(months[0])} to ${monthLabel(months[months.length - 1])}`
              : `Total sessions a week from ${monthLabel(months[0])} to ${monthLabel(months[12])}, currently ${val(nowValue, todayIso)}`}>
            <defs>
              <clipPath id="cc-up"><rect x="0" y="0" width={W} height={Math.max(Y(0), 0)} /></clipPath>
              <clipPath id="cc-down"><rect x="0" y={Y(0)} width={W} height={Math.max(H - Y(0), 0)} /></clipPath>
              <clipPath id="cc-past"><rect x="0" y="0" width={Math.max(todayX, 0)} height={H} /></clipPath>
              <clipPath id="cc-future"><rect x={todayX} y="0" width={Math.max(W - todayX, 0)} height={H} /></clipPath>
            </defs>

            {/* month bands, so the eye can drop from a step to its square */}
            {months.map((mk, i) => (
              <rect key={mk} x={X(i)} y="0" width={X(1)} height={H}
                fill={hover === i ? 'var(--g-tile)' : mk === todayMk ? 'var(--sl-hover)' : 'transparent'} />
            ))}
            {months.map((mk, i) => i === 0 ? null : (
              <line key={mk} x1={X(i)} x2={X(i)} y1="0" y2={H} stroke="var(--sl-line)" />
            ))}

            {niceTicks(lo, hi, !per1000).map((t) => (
              <line key={t} x1="0" x2={W} y1={Y(t)} y2={Y(t)} stroke="var(--sl-line)" />
            ))}

            {isDelta ? (
              <>
                <path d={areaPath} fill="var(--sl-ok-soft)" clipPath="url(#cc-up)" />
                <path d={areaPath} fill="var(--sl-short-soft)" clipPath="url(#cc-down)" />
                <line x1="0" x2={W} y1={Y(0)} y2={Y(0)} stroke="var(--g-text-mid)" strokeWidth="1.5" />
                <text x="6" y={Y(0) - 5} fontSize="12" fill="var(--g-text-mid)">{mode === 'goal' ? (goalSteps.length ? '0 = the goal in force at the time' : `0 = the goal of ${goalV}${unit}`) : `0 = ${startValue}${unit} at ${startLabel}`}</text>
              </>
            ) : null}

            <path d={linePath} fill="none" strokeWidth="2.5" strokeLinejoin="round"
              stroke={isDelta ? 'var(--g-text-hi)' : 'var(--accent-2)'} clipPath="url(#cc-past)" />
            <path d={linePath} fill="none" strokeWidth="2.5" strokeLinejoin="round" strokeDasharray="5 4"
              stroke={isDelta ? 'var(--g-text-hi)' : 'var(--accent-2)'} clipPath="url(#cc-future)" />

            {goalLine.length > 0 && (
              <>
                <path d={goalLine.map((p, i) => `${i ? `L ${X(p.x)} ${Y(goalLine[i - 1].y)} L` : 'M'} ${X(p.x)} ${Y(p.y)}`).join(' ') + ` L ${W} ${Y(goalLine[goalLine.length - 1].y)}`}
                  fill="none" stroke="var(--sl-ok)" strokeWidth="1.5" strokeDasharray="6 5" />
                {goalLine.map((p, i) => (
                  <text key={p.x} x={X(p.x) + 6} y={Y(p.y) - 5} fontSize="12" fill="var(--sl-ok-fg)" stroke="var(--g-panel)" strokeWidth="3.5" paintOrder="stroke">{i ? `Goal ${p.v}` : `Goal ${p.v}${unit}`}</text>
                ))}
              </>
            )}
            {todayInWindow && (
              <>
                <line x1={todayX} x2={todayX} y1="0" y2={H} stroke="var(--sl-ok)" strokeOpacity="0.6" />
                <text x={Math.min(todayX + 5, W - 44)} y={PT - 3} fontSize="12" fill="var(--sl-ok-fg)" fontFamily="var(--font-mono)">Today</text>
              </>
            )}

            {/* one dot per step, so a return is as visible as a departure */}
            {timeline.marks.map((m, i) => {
              const at = valueAt(m.date);
              if (!at) return null;
              return <circle key={i} cx={X(m.x)} cy={Y(at.y)} r="3.5"
                fill={(EVENT_TONE[m.type] || EVENT_TONE.change).fg} stroke="var(--g-panel)" strokeWidth="1.5" />;
            })}

            {/* two direct labels only: the low point and where the year ends */}
            {plotted.length > 1 && low && low.y < endY && (
              <text x={Math.min(X(low.x) + 6, W - 46)} y={Y(low.y) + 16} fontSize="12" fontWeight="700"
                fill="var(--sl-tight-fg)" fontFamily="var(--font-mono)"
                stroke="var(--g-panel)" strokeWidth="3.5" paintOrder="stroke">
                {isDelta && low.y > 0 ? '+' : ''}{String(low.y).replace('-', MINUS)}
              </text>
            )}
            <text x={W - 4} y={Y(endY) - 8} fontSize="13" fontWeight="700" textAnchor="end"
              fill="var(--g-text-hi)" fontFamily="var(--font-mono)"
              stroke="var(--g-panel)" strokeWidth="4" paintOrder="stroke">
              {isDelta && endY > 0 ? '+' : ''}{String(endY).replace('-', MINUS)}{unit}
            </text>

            {months.map((mk, i) => (
              <rect key={mk} x={X(i)} y="0" width={X(1)} height={H} fill="transparent"
                onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} style={{ cursor: 'crosshair' }} />
            ))}
          </svg>
          )}

        </div>
      </div>

      {/* ── the ribbon: folded away until asked for ─────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: GRID_COLS, borderBottom: '1px solid var(--sl-line)' }}>
        <div className="px-3 py-1.5" style={{ borderRight: '1px solid var(--sl-line)' }}>
          <button type="button" onClick={() => setOpenRibbon((v) => !v)} aria-expanded={openRibbon}
            className="sl-d flex items-center gap-1.5" style={{ fontSize: 13, minHeight: 32, background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left' }}>
            <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
              style={{ flex: 'none', transform: openRibbon ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><path d="M9 6l6 6-6 6" /></svg>
            What moves the line
            <span className="sl-m">{timeline.marks.length}</span>
          </button>
        </div>
        <div style={{ gridColumn: '2 / -1', position: 'relative', minHeight: 44, height: openRibbon ? Math.max(44, laneCount * 38 + 8) : undefined }}>
          {openRibbon ? lanes.map(({ m, left, lane }, i) => {
            const tone = EVENT_TONE[m.type] || EVENT_TONE.change;
            return (
              <div key={i} title={`${m.name} · ${Number(m.date.slice(8, 10))} ${monthLabel(m.date.slice(0, 7))} ${m.date.slice(0, 4)}`}
                style={{
                  position: 'absolute', left, top: lane * 38 + 4, width: CHIP_W,
                  background: tone.bg, border: `1px solid ${tone.bd}`, color: tone.fg,
                  borderRadius: 6, padding: '2px 3px 3px', textAlign: 'center', fontFamily: 'var(--font-mono)',
                }}>
                <span style={{ display: 'block', fontSize: 12, lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {m.tag}{m.code ? ` ${m.code}` : ''}
                </span>
                <span style={{ display: 'block', fontSize: 13, fontWeight: 700, lineHeight: 1.2 }}>
                  {m.delta > 0 ? '+' : MINUS}{Math.abs(m.delta)}
                </span>
              </div>
            );
          }) : (
            <div className="sl-d sl-r" style={{ padding: '6px 12px', minHeight: 44, fontSize: 13, gap: '4px 16px', flexWrap: 'wrap' }}>
              {!legendElsewhere && <LineLegend />}
              <span>{timeline.marks.length === 0 ? 'Nothing is recorded in this year.' : 'Point at a month for its figures, or open this row to see each change.'}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// The key to the line. The page puts it beside the key to the grid squares,
// so there is one legend to read, not two.
export function LineLegend() {
  return (
    <>
              <span className="sl-r" style={{ gap: 6 }}><svg aria-hidden="true" width="26" height="6"><line x1="0" x2="26" y1="3" y2="3" stroke="var(--accent-2)" strokeWidth="2.5" /></svg>So far</span>
              <span className="sl-r" style={{ gap: 6 }}><svg aria-hidden="true" width="26" height="6"><line x1="0" x2="26" y1="3" y2="3" stroke="var(--accent-2)" strokeWidth="2.5" strokeDasharray="5 4" /></svg>Planned</span>
              <span className="sl-r" style={{ gap: 6 }}><svg aria-hidden="true" width="10" height="10"><circle cx="5" cy="5" r="3.5" fill="var(--g-text-mid)" /></svg>A change, on the day it lands</span>
    </>
  );
}
