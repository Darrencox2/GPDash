'use client';
// The four ways the report builder draws a result (bars, stacked, trend,
// table) and the list of records behind one bar. All four take the result
// of runReport and draw nothing the result does not hold.
import { useEffect, useRef, useState } from 'react';
import { REPORT_PALETTE as PALETTE, REPORT_SINGLE as SINGLE } from '@/lib/workload-report';
import { useDialog } from './controls';

// A round-numbered axis that reaches `max`: where it ends and where its
// gridlines fall. A percentage that fits in 100 always runs 0 to 100.
export function axisScale(max, isRatio) {
  if (isRatio && max <= 100) return { top: 100, ticks: [0, 25, 50, 75, 100] };
  const raw = Math.max(max, 1) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  let step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  if (!isRatio) step = Math.max(1, Math.round(step));
  const count = Math.max(1, Math.ceil(max / step));
  return { top: step * count, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}
const tickText = (v, isRatio) => (isRatio ? `${Math.round(v)}%` : Math.round(v).toLocaleString('en-GB'));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const GRID = { display: 'grid', gridTemplateColumns: 'fit-content(clamp(84px, 30%, 176px)) minmax(0, 1fr) max-content', columnGap: 12, rowGap: 6, alignItems: 'center' };
const LABEL = { fontSize: 14, fontWeight: 500, color: 'var(--g-text-soft)', textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
const VALUE = { fontSize: 14, fontWeight: 600, color: 'var(--g-text-max)', textAlign: 'right', whiteSpace: 'nowrap' };

function Legend({ series, line = false }) {
  return (
    <ul className="flex flex-wrap" style={{ gap: '4px 14px', margin: '0 0 12px', padding: 0, listStyle: 'none' }}>
      {series.map((s, i) => (
        <li key={s.key} className="sl-r" style={{ gap: 6, fontSize: 13, color: 'var(--g-text-soft)' }}>
          <span aria-hidden="true" style={{ width: line ? 14 : 10, height: line ? 3 : 10, borderRadius: 2, background: PALETTE[i % PALETTE.length] }} />{s.label}
        </li>
      ))}
    </ul>
  );
}

// The gridlines behind the bars, the reference line in front of them and
// the scale underneath, all in the middle column of the chart's grid.
function Axis({ scale, isRatio, rows, refValue, refLabel }) {
  const at = (v) => `${(v / scale.top) * 100}%`;
  return (<>
    <div aria-hidden="true" style={{ gridColumn: 2, gridRow: `1 / span ${rows}`, alignSelf: 'stretch', position: 'relative', pointerEvents: 'none' }}>
      {scale.ticks.map((t) => <span key={t} style={{ position: 'absolute', top: 0, bottom: 0, left: at(t), width: 1, background: 'var(--sl-line)' }} />)}
    </div>
    {refValue != null && refValue <= scale.top && (
      <div aria-hidden="true" title={refLabel} style={{ gridColumn: 2, gridRow: `1 / span ${rows}`, alignSelf: 'stretch', position: 'relative', pointerEvents: 'none', zIndex: 1 }}>
        <span style={{ position: 'absolute', top: -2, bottom: -2, left: at(refValue), borderLeft: '2px dashed var(--g-marker)', marginLeft: -1 }} />
      </div>
    )}
    <div aria-hidden="true" className="sl-d" style={{ gridColumn: 2, gridRow: rows + 1, position: 'relative', height: 18, fontSize: 12 }}>
      {scale.ticks.map((t, i) => (
        <span key={t} className={scale.ticks.length > 3 && i % 2 === 1 ? 'hidden sm:inline' : undefined} style={{ position: 'absolute', top: 2, left: at(t), transform: i === 0 ? 'none' : i === scale.ticks.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)', whiteSpace: 'nowrap' }}>{tickText(t, isRatio)}</span>
      ))}
    </div>
  </>);
}

function Footnote({ refValue, refLabel, count }) {
  return (
    <p className="sl-r sl-d flex-wrap" style={{ gap: 8, fontSize: 13, margin: '10px 0 0', paddingTop: 10, borderTop: '1px solid var(--sl-line)' }}>
      {refValue != null && <><span aria-hidden="true" style={{ height: 12, borderLeft: '2px dashed var(--g-marker)' }} /><span>{refLabel} ·</span></>}
      <span>{plural(count, 'group')} · choose a bar to see the records behind it</span>
    </p>
  );
}

// ── Bars ────────────────────────────────────────────────────────────────
export function BarsView({ result, fmt, maxVal, isRatio, refValue, refLabel, onPick, colourFor }) {
  const multi = result.hasSplit && result.series.length > 1;
  const scale = axisScale(maxVal, isRatio);
  const w = (v) => `${Math.max((v / scale.top) * 100, 0.6)}%`;
  const per = multi ? result.series.length : 1;
  const rows = result.groups.length * per;
  return (
    <div>
      {multi && <Legend series={result.series} />}
      <div style={GRID}>
        {result.groups.flatMap((g, gi) => {
          const gap = multi && gi > 0 ? 8 : 0;
          return multi ? (
            [
              <span key={`${g.key}-l`} title={g.label} style={{ ...LABEL, gridColumn: 1, gridRow: `${gi * per + 1} / span ${per}`, marginTop: gap }}>{g.label}</span>,
              ...result.series.flatMap((s, si) => {
                const v = g.cells[s.key]?.value || 0;
                const row = gi * per + si + 1;
                return [
                  <button key={`${g.key}-${s.key}-b`} type="button" className="rp-bar" onClick={() => onPick(g.key, g.label, s.key, s.label)}
                    aria-label={`${g.label}, ${s.label}: ${fmt(v)}. Show the records`} title={`${s.label}: ${fmt(v)}`}
                    style={{ gridColumn: 2, gridRow: row, height: 16, marginTop: si === 0 ? gap : 0 }}>
                    <span className="rp-fill" style={{ display: 'block', height: '100%', width: w(v), background: PALETTE[si % PALETTE.length], borderRadius: 4 }} />
                  </button>,
                  <span key={`${g.key}-${s.key}-v`} style={{ ...VALUE, fontSize: 13, lineHeight: '16px', gridColumn: 3, gridRow: row, marginTop: si === 0 ? gap : 0 }}>{fmt(v)}</span>,
                ];
              }),
            ]
          ) : (
            [
              <span key={`${g.key}-l`} title={g.label} style={{ ...LABEL, gridColumn: 1, gridRow: gi + 1 }}>{g.label}</span>,
              <button key={`${g.key}-b`} type="button" className="rp-bar" onClick={() => onPick(g.key, g.label)}
                aria-label={`${g.label}: ${fmt(g.value)}${isRatio ? `, ${g.numerator} of ${g.denominator}` : ''}. Show the records`} title={isRatio ? `${fmt(g.value)} (${g.numerator} of ${g.denominator})` : fmt(g.value)}
                style={{ gridColumn: 2, gridRow: gi + 1, height: 28 }}>
                <span className="rp-fill" style={{ display: 'block', height: '100%', width: w(g.value), background: colourFor(g.value, gi), borderRadius: 6 }} />
              </button>,
              <span key={`${g.key}-v`} style={{ ...VALUE, gridColumn: 3, gridRow: gi + 1 }}>
                {fmt(g.value)}{isRatio && <span className="hidden sm:inline sl-d" style={{ fontSize: 12, fontWeight: 400, marginLeft: 6 }}>{g.numerator}/{g.denominator}</span>}
              </span>,
            ]
          );
        })}
        <Axis scale={scale} isRatio={isRatio} rows={rows} refValue={multi ? null : refValue} refLabel={refLabel} />
      </div>
      <Footnote refValue={multi ? null : refValue} refLabel={refLabel} count={result.groups.length} />
    </div>
  );
}

// ── Stacked ─────────────────────────────────────────────────────────────
export function StackedView({ result, fmt, isRatio, onPick }) {
  const totals = result.groups.map((g) => result.series.reduce((s, ser) => s + (g.cells[ser.key]?.value || 0), 0));
  const scale = axisScale(Math.max(...totals, 1), false);
  return (
    <div>
      <Legend series={result.series} />
      <div style={GRID}>
        {result.groups.flatMap((g, gi) => [
          <span key={`${g.key}-l`} title={g.label} style={{ ...LABEL, gridColumn: 1, gridRow: gi + 1 }}>{g.label}</span>,
          <div key={`${g.key}-b`} className="flex" style={{ gridColumn: 2, gridRow: gi + 1, height: 28, borderRadius: 6, overflow: 'hidden', width: `${Math.max((totals[gi] / scale.top) * 100, 0.6)}%` }}>
            {result.series.map((s, si) => {
              const v = g.cells[s.key]?.value || 0;
              if (v <= 0) return null;
              return <button key={s.key} type="button" className="rp-segm" onClick={() => onPick(g.key, g.label, s.key, s.label)}
                aria-label={`${g.label}, ${s.label}: ${fmt(v)}. Show the records`} title={`${s.label}: ${fmt(v)}`}
                style={{ flex: `${v} 0 0`, minWidth: 2, background: PALETTE[si % PALETTE.length] }} />;
            })}
          </div>,
          <span key={`${g.key}-v`} style={{ ...VALUE, gridColumn: 3, gridRow: gi + 1 }}>{fmt(totals[gi])}</span>,
        ])}
        <Axis scale={scale} isRatio={isRatio} rows={result.groups.length} />
      </div>
      <Footnote count={result.groups.length} />
    </div>
  );
}

// ── Trend ───────────────────────────────────────────────────────────────
// Drawn at the real width of its box, so the axis text is 12px on a phone
// and on a wide screen alike; when the points would crowd it scrolls
// sideways inside the box instead.
export function TrendView({ result, fmt, isRatio, refValue, refLabel, maxVal, onPick, colourFor }) {
  const box = useRef(null);
  const [boxW, setBoxW] = useState(740);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth || 740));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const groups = result.groups;
  const multi = result.hasSplit && result.series.length > 1;
  const turned = groups.length > 8;
  const W = Math.max(boxW, 320, groups.length * 38);
  const H = 280, padL = 48, padR = 20, padT = 22, padB = turned ? 58 : 34;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const peak = Math.max(maxVal, ...groups.flatMap((g) => (multi ? result.series.map((s) => g.cells[s.key]?.value || 0) : [g.value])));
  const scale = axisScale(peak, isRatio);
  const x = (i) => padL + (groups.length === 1 ? innerW / 2 : (i / (groups.length - 1)) * innerW);
  const y = (v) => padT + innerH - (v / scale.top) * innerH;
  const lineFor = (valFn) => groups.map((g, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(valFn(g)).toFixed(1)}`).join(' ');
  // With many points a figure over every one is a smear: label every other.
  const labelEvery = groups.length > 12 ? 2 : 1;
  const key = (e, fn) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
  const text = { fontSize: 12, fill: 'var(--g-text-mid)' };
  return (
    <div>
      {multi && <Legend series={result.series} line />}
      <div ref={box} style={{ overflowX: 'auto' }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Trend chart. Each point opens the records behind it." style={{ display: 'block' }}>
          <defs><linearGradient id="rp-trendfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={SINGLE} stopOpacity="0.26" /><stop offset="100%" stopColor={SINGLE} stopOpacity="0.02" /></linearGradient></defs>
          {scale.ticks.map((t) => (
            <g key={t}>
              <line x1={padL} y1={y(t)} x2={W - padR} y2={y(t)} style={{ stroke: 'var(--sl-line)' }} />
              <text x={padL - 8} y={y(t) + 4} textAnchor="end" style={text}>{tickText(t, isRatio)}</text>
            </g>
          ))}
          {refValue != null && refValue <= scale.top && (
            <g>
              <line x1={padL} y1={y(refValue)} x2={W - padR} y2={y(refValue)} style={{ stroke: 'var(--g-marker)' }} strokeWidth="1.5" strokeDasharray="5 4" />
            </g>
          )}
          {multi ? result.series.map((s, si) => (
            <g key={s.key}>
              <path d={lineFor((g) => g.cells[s.key]?.value || 0)} fill="none" stroke={PALETTE[si % PALETTE.length]} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              {groups.map((g, i) => {
                const v = g.cells[s.key]?.value || 0;
                const pick = () => onPick(g.key, g.label, s.key, s.label);
                return (
                  <g key={g.key} className="rp-pt" role="button" tabIndex={0} aria-label={`${g.label}, ${s.label}: ${fmt(v)}. Show the records`} onClick={pick} onKeyDown={(e) => key(e, pick)}>
                    <title>{`${g.label}, ${s.label}: ${fmt(v)}`}</title>
                    <circle cx={x(i)} cy={y(v)} r="10" fill="transparent" stroke="none" />
                    <circle cx={x(i)} cy={y(v)} r="3.5" fill={PALETTE[si % PALETTE.length]} style={{ stroke: 'var(--g-panel)' }} strokeWidth="1.5" />
                  </g>
                );
              })}
            </g>
          )) : (
            <g>
              <path d={`${lineFor((g) => g.value)} L ${x(groups.length - 1).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${x(0).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`} fill="url(#rp-trendfill)" />
              <path d={lineFor((g) => g.value)} fill="none" stroke={SINGLE} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              {groups.map((g, i) => {
                const pick = () => onPick(g.key, g.label);
                return (
                  <g key={g.key} className="rp-pt" role="button" tabIndex={0} aria-label={`${g.label}: ${fmt(g.value)}. Show the records`} onClick={pick} onKeyDown={(e) => key(e, pick)}>
                    <title>{`${g.label}: ${fmt(g.value)}`}</title>
                    <circle cx={x(i)} cy={y(g.value)} r="12" fill="transparent" stroke="none" />
                    <circle cx={x(i)} cy={y(g.value)} r="4.5" fill={colourFor(g.value, i)} style={{ stroke: 'var(--g-panel)' }} strokeWidth="2" />
                    {i % labelEvery === 0 && <text x={x(i)} y={y(g.value) - 11} textAnchor={groups.length > 1 && i === 0 ? 'start' : groups.length > 1 && i === groups.length - 1 ? 'end' : 'middle'} style={{ fontSize: 12, fontWeight: 600, fill: 'var(--g-text-hi)' }}>{fmt(g.value)}</text>}
                  </g>
                );
              })}
            </g>
          )}
          {groups.map((g, i) => {
            const ly = H - padB + 18;
            return <text key={g.key} x={x(i)} y={ly} textAnchor={turned ? 'end' : 'middle'} style={text} transform={turned ? `rotate(-35 ${x(i)} ${ly})` : undefined}>{g.label.replace('w/c ', '')}</text>;
          })}
        </svg>
      </div>
      <p className="sl-r sl-d flex-wrap" style={{ gap: 8, fontSize: 13, margin: '10px 0 0', paddingTop: 10, borderTop: '1px solid var(--sl-line)' }}>
        {refValue != null && <><span aria-hidden="true" style={{ width: 16, borderTop: '2px dashed var(--g-marker)' }} /><span>{refLabel} ·</span></>}
        <span>{plural(groups.length, 'point')} · choose a point to see the records behind it</span>
      </p>
    </div>
  );
}

// ── Table ───────────────────────────────────────────────────────────────
const NUM = { textAlign: 'right', paddingRight: 0, paddingLeft: 12, whiteSpace: 'nowrap' };
export function TableView({ result, groupLabel, fmt, onPick }) {
  const multi = result.hasSplit && result.series.length > 1;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="sl-table">
        <thead>
          <tr>
            <th scope="col">{groupLabel}</th>
            {multi ? result.series.map((s) => <th key={s.key} scope="col" style={NUM}>{s.label}</th>) : (<>
              {result.isRatio && <th scope="col" style={NUM}>Counted</th>}
              {result.isRatio && <th scope="col" style={NUM}>Out of</th>}
              <th scope="col" style={NUM}>{result.isRatio ? 'Percentage' : 'Count'}</th>
            </>)}
          </tr>
        </thead>
        <tbody>
          {result.groups.map((g) => (
            <tr key={g.key} className="rp-tr" onClick={() => onPick(g.key, g.label)}>
              <th scope="row"><button type="button" className="rp-rowbtn" onClick={(e) => { e.stopPropagation(); onPick(g.key, g.label); }} title="Show the records behind this row">{g.label}</button></th>
              {multi ? result.series.map((s) => <td key={s.key} style={{ ...NUM, color: 'var(--g-text-max)' }}>{fmt(g.cells[s.key]?.value || 0)}</td>) : (<>
                {result.isRatio && <td className="sl-d" style={NUM}>{g.numerator}</td>}
                {result.isRatio && <td className="sl-d" style={NUM}>{g.denominator}</td>}
                <td style={{ ...NUM, fontWeight: 600, color: 'var(--g-text-max)' }}>{fmt(g.value)}</td>
              </>)}
            </tr>
          ))}
        </tbody>
        {!multi && (
          <tfoot>
            <tr>
              <th scope="row" style={{ fontWeight: 600, borderBottom: 0, borderTop: '1px solid var(--sl-btn-bd)' }}>Overall</th>
              {result.isRatio && <td style={{ ...NUM, borderBottom: 0, borderTop: '1px solid var(--sl-btn-bd)' }}>{result.totalNum}</td>}
              {result.isRatio && <td style={{ ...NUM, borderBottom: 0, borderTop: '1px solid var(--sl-btn-bd)' }}>{result.totalDenom}</td>}
              <td style={{ ...NUM, fontWeight: 600, color: 'var(--g-text-max)', borderBottom: 0, borderTop: '1px solid var(--sl-btn-bd)' }}>{fmt(result.totalValue)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

// ── The records behind one bar ──────────────────────────────────────────
export function DrillModal({ drill, isSession, onClose }) {
  const ref = useDialog(onClose);
  const { groupLabel, seriesLabel, facts } = drill;
  const totalCount = facts.reduce((s, f) => s + (f.count || 0), 0);
  const byDate = {};
  facts.forEach((f) => { (byDate[f.iso] = byDate[f.iso] || []).push(f); });
  const dates = Object.keys(byDate).sort();
  const heading = `${groupLabel}${seriesLabel ? `, ${seriesLabel}` : ''}`;
  return (
    <div className="rp-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(2,6,23,0.72)' }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={`Records behind ${heading}`} tabIndex={-1} className="sl-panel sl-page rp-scope rp-sheet w-full flex flex-col" style={{ maxWidth: 560, '--rp-sheet-h': '80vh' }}>
        <div className="sl-head" style={{ flexWrap: 'nowrap', flex: 'none' }}>
          <div className="min-w-0">
            <h2 className="sl-title" style={{ overflowWrap: 'anywhere' }}>{heading}</h2>
            <span className="sl-d" style={{ fontSize: 13 }}>{plural(totalCount, isSession ? 'session' : 'slot')} across {plural(dates.length, 'day')}</span>
          </div>
          <button type="button" data-autofocus onClick={onClose} className="sl-btn sl-btn-sm" style={{ flex: 'none' }}>Close</button>
        </div>
        <div className="overflow-y-auto flex flex-col" style={{ padding: 16, gap: 8 }}>
          {dates.length === 0 && <p className="sl-d" style={{ textAlign: 'center', padding: '24px 0', margin: 0 }}>There are no records behind this figure.</p>}
          {dates.map((iso) => {
            const d = new Date(`${iso}T00:00:00`);
            return (
              <div key={iso} className="sl-in" style={{ padding: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--g-text-soft)', marginBottom: 6 }}>{d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '')}</div>
                <div className="flex flex-wrap" style={{ gap: 5 }}>
                  {byDate[iso].map((f, i) => (
                    <span key={i} className="sl-chip sl-chip-mute" style={{ whiteSpace: 'normal' }}>
                      {[String(f.session || '').toUpperCase(), f.clinicianName, ...(isSession ? [f.isBusiestUrgent ? 'most urgent' : null, f.urgentCount ? `${f.urgentCount} urgent` : null] : [f.slotType, f.status])].filter(Boolean).join(' · ')}
                      {!isSession && f.count > 1 ? ` ×${f.count}` : ''}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
