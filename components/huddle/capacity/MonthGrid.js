'use client';
// The six-week grid: one row per week, five day cells, and the week's
// routine offer at the end of the row. Each day cell carries the date, the
// predicted demand, and a solid tile for each session's urgent slots.
//
// One layout serves desktop and phone. On a phone the week label and the
// routine figures sit on their own lines above and below the five cells,
// so the page never scrolls sideways.
import { matchesStaffMember } from '@/lib/data';
import { sessionState, demandChipStyle, STATE_FG, STATE_FILL } from './bands';

const ROW = 'grid grid-cols-5 lg:grid-cols-[96px_repeat(5,minmax(0,1fr))_170px] gap-x-1.5 lg:gap-x-2 gap-y-1.5';
const sign = (n) => `${n > 0 ? '+' : ''}${Math.round(n)}`;

// The two or three things pushing a day's prediction, for the chip's tooltip.
function demandTip(d) {
  const f = d.pred?.factors;
  if (!f) return `Predicted ${d.predicted}`;
  const drivers = [];
  if (f.dayOfWeek?.effect) drivers.push([f.dayOfWeek.day || 'Day of week', f.dayOfWeek.effect]);
  if (f.schoolHoliday) drivers.push(['School holiday', f.schoolHoliday]);
  if (f.firstWeekBack) drivers.push(['First week back', f.firstWeekBack]);
  if (f.firstDayBack) drivers.push(['First day back', f.firstDayBack]);
  if (f.nearBankHoliday?.effect) drivers.push(['Near BH', f.nearBankHoliday.effect]);
  if (f.weather?.effect) drivers.push([f.weather.label || 'Weather', f.weather.effect]);
  if (f.month?.effect) drivers.push(['Time of year', f.month.effect]);
  drivers.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  return `Predicted ${d.predicted} (${d.dc.label})\n${drivers.slice(0, 3).map(([l, e]) => `${l} ${sign(e)}`).join(' \u00b7 ')}`;
}

// One session's urgent slots. A session with NO urgent slots on EMIS at all
// is not short: it has not been templated yet, so there is nothing to judge.
// Those get a dashed outline; every session with any slots offered gets its
// state at any distance.
function SessionTile({ label, slots, target, duty }) {
  const state = sessionState(slots, target);
  const ghost = slots === 0 && state === 'short';
  const tip = ghost ? `${label}: no urgent sessions on EMIS yet` : `${label} urgent \u00b7 ${slots}${target > 0 ? ' / ' + target : ''}${duty ? '\nDuty: ' + duty : ''}`;
  if (ghost) {
    return (
      <span title={tip} className="sl-tile" style={{ flex: 1, minWidth: 0, height: 40, background: 'transparent', border: '1.5px dashed var(--sl-btn-bd)', color: 'var(--g-text-mid)' }}>
        <span className="text-[14px] lg:text-[16px]">{'\u2014'}</span>
        <span style={{ fontSize: 10, fontWeight: 600 }}>{label}</span>
      </span>
    );
  }
  const deficit = state === 'short' && target > slots ? target - slots : 0;
  return (
    <span title={tip} className={`sl-tile sl-${state}`} style={{ flex: 1, minWidth: 0, height: 40 }}>
      <span className="text-[14px] lg:text-[16px]">{slots}</span>
      <span style={{ fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap' }}>{label}{deficit > 0 && <span className="hidden xl:inline"> {'\u2212'}{deficit}</span>}</span>
    </span>
  );
}

// Per-site clinician counts inside a day cell, when the staffing layer is on.
// Each site is one small chip: its letter, then how many clinicians have
// routine slots there in the day's thinnest session, against the minimum.
// Only a site below its minimum is filled, so a month with many short days
// still reads as a list of exceptions rather than a wall of colour.
const STAFF_INK = { short: 'var(--sl-short-fg)', tight: 'var(--sl-tight-fg)', ok: 'var(--g-text-soft)', none: 'var(--g-text-mid)' };
const STAFF_WORD = { short: 'below the minimum', tight: 'exactly on the minimum', ok: 'above the minimum', none: 'no minimum set' };
function StaffChip({ entry, label, n, setStaffTip, wide = false }) {
  const short = entry.state === 'short';
  const tipOn = (ev) => {
    const r = ev.currentTarget.getBoundingClientRect();
    setStaffTip({ x: r.left + r.width / 2, y: r.top, entry });
  };
  return (
    <span onMouseEnter={tipOn} onMouseLeave={() => setStaffTip(null)} className="sl-r"
      aria-label={`${entry.site.name}: ${n}${entry.threshold != null ? ` of ${entry.threshold}` : ''}, ${STAFF_WORD[entry.state] || STAFF_WORD.none}`}
      style={{ flex: wide ? 'none' : '1 1 0', minWidth: 0, gap: 4, justifyContent: wide ? 'space-between' : 'center', padding: '1px 5px', borderRadius: 5, fontSize: 12, lineHeight: '18px', whiteSpace: 'nowrap',
        background: short ? 'var(--sl-short-soft)' : 'transparent', border: `1px solid ${short ? 'transparent' : 'var(--sl-line)'}`,
        borderLeft: `3px solid ${entry.isTotal ? 'var(--g-text-mid)' : entry.site.colour || 'var(--g-text-mid)'}`, color: STAFF_INK[entry.state] || STAFF_INK.none }}>
      <span style={{ fontWeight: 600 }}>{label}</span>
      <span style={{ fontWeight: short ? 700 : 500 }}>{n}{entry.threshold != null && <span style={{ fontWeight: 400 }}>/{entry.threshold}</span>}</span>
    </span>
  );
}
function StaffingRows({ entries, setStaffTip }) {
  if (!entries.length) return null;
  const tot = entries.find((e) => e.isTotal);
  const rest = entries.filter((e) => !e.isTotal);
  return (
    <span className="flex flex-col" style={{ gap: 3 }}>
      {tot && <StaffChip entry={tot} label="All" n={tot.counted.length} setStaffTip={setStaffTip} wide />}
      <span className="flex flex-col lg:flex-row" style={{ gap: 3 }}>
        {rest.map((e) => <StaffChip key={e.site.name} entry={e} label={e.letter} n={e.worstCount ?? e.counted.length} setStaffTip={setStaffTip} />)}
      </span>
    </span>
  );
}

// The week's routine offer: how many slots are out there, how many of them
// nobody has booked yet, and where that sits against the weekly target.
function RoutineCell({ wk, rTarget }) {
  const offered = wk.wR || 0;
  const booked = wk.wRB || 0;
  const target = wk.effTarget || rTarget || 0;
  const shortWeek = wk.openDays < 5;
  const box = 'col-span-5 lg:col-span-1 min-w-0 flex lg:flex-col items-center lg:items-stretch lg:justify-center gap-x-3 gap-y-[5px] lg:pl-[14px] lg:ml-[6px] lg:border-l';
  if (offered <= 0) {
    return <div className={box} style={{ borderColor: 'var(--sl-line)' }}><span className="sl-d" style={{ fontSize: 12 }}>No routine slots on EMIS</span></div>;
  }
  const freePct = Math.round(((offered - booked) / offered) * 100);
  const fillPct = Math.round((booked / offered) * 100);
  const state = target > 0 ? sessionState(offered, target) : 'none';
  const delta = offered - target;
  const tip = target > 0
    ? `Routine: ${offered} offered against a target of ${target}, ${delta >= 0 ? '+' : '\u2212'}${Math.abs(delta)} (comfort \u00b110%: ${Math.round(target * 0.9)}\u2013${Math.round(target * 1.1)}) \u00b7 ${booked} booked (${fillPct}% fill)${shortWeek ? ' \u00b7 short week, target pro-rated' : ''}`
    : `Routine: ${offered} slots offered, ${booked} booked (${fillPct}% fill)`;
  return (
    <div className={box} style={{ borderColor: 'var(--sl-line)' }} title={tip}>
      <span style={{ whiteSpace: 'nowrap' }}>
        <span className="sl-h" style={{ fontSize: 22, fontWeight: 600, color: STATE_FG[state] }}>{offered}</span>{' '}
        <span className="sl-d" style={{ fontSize: 12 }}>{target > 0 ? `of ${target} offered` : 'offered'}</span>
      </span>
      <div role="img" aria-label={`${freePct}% free`} className="flex-1 lg:flex-none" style={{ minWidth: 40, height: 6, borderRadius: 3, background: 'var(--sl-track)', overflow: 'hidden' }}>
        <div style={{ width: `${freePct}%`, height: '100%', background: state === 'none' ? 'var(--sl-ok)' : STATE_FILL[state] }} />
      </div>
      <span className="sl-d" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
        {freePct}% still free{target > 0 && shortWeek && <> {'\u00b7'} short week</>}
      </span>
    </div>
  );
}

export default function MonthGrid({
  weeks, blankFrom, lastExported, selectedDay, onToggleDay, onOpenWeek, onUpload,
  annotations, showStaffing, staffingFor, setStaffTip, sites = [], teamClin, rTarget, reviews, onOpenReview,
}) {
  const dutyLabel = (duty) => {
    if (!duty) return null;
    const m = teamClin.find((tc) => matchesStaffMember(duty.name, tc));
    return m?.name || duty.name;
  };
  return (
    <div style={{ padding: '10px 18px 12px' }} className="flex flex-col">
      <div className={ROW} style={{ paddingBottom: 6, alignItems: 'center' }}>
        <span className="hidden lg:block" />
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => (
          <span key={d} className="sl-h text-center" style={{ fontSize: 15, color: 'var(--g-text-soft)' }}>{d}</span>
        ))}
        <span className="sl-k hidden lg:block" style={{ paddingLeft: 20 }}>Routine</span>
      </div>

      {weeks.map((wk, wi) => {
        if (blankFrom >= 0 && wi > blankFrom) return null;
        if (wi === blankFrom) {
          const n = weeks.length - blankFrom;
          const reach = lastExported ? lastExported.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : null;
          return (
            <div key="blank" style={{ padding: '10px 0 4px' }}>
              <div className="flex items-center gap-3 flex-wrap" style={{ border: '1px dashed var(--sl-btn-bd)', borderRadius: 12, padding: '12px 16px' }}>
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <div style={{ fontWeight: 500, color: 'var(--g-text-max)' }}>
                    {reach ? `The EMIS export runs to ${reach}` : 'No EMIS export loaded for these weeks'}
                  </div>
                  <div className="sl-d" style={{ fontSize: 13, marginTop: 2 }}>
                    {n === 1 ? `Week ${blankFrom + 1} is` : `Weeks ${blankFrom + 1} to ${weeks.length} are`} not exported yet. Slot numbers appear here when the next export is uploaded; the weekly view shows who the rota says is in until then.
                  </div>
                </div>
                <button type="button" onClick={onUpload} className="sl-btn">Upload an export</button>
                <button type="button" onClick={() => onOpenWeek(blankFrom)} className="sl-link" style={{ minHeight: 44 }}>Show the rota projection</button>
              </div>
            </div>
          );
        }
        const review = reviews ? reviews[wk.mondayIso] : undefined;
        const hasExport = wk.days.some((d) => d.hasData);
        return (
          <div key={wi} className={ROW} style={{ padding: '5px 0', alignItems: 'stretch' }}>
            {/* The week label opens that week day by day; its review status
                opens the review of the same week. */}
            <div className="col-span-5 lg:col-span-1 flex lg:flex-col items-center lg:items-start lg:justify-center gap-x-3" style={{ lineHeight: 1.3, minWidth: 0 }}>
              <button type="button" onClick={() => onOpenWeek(wi)} title={`Open week ${wi + 1} (${wk.label}) in day-by-day detail`}
                className="text-left hover:underline min-h-[44px] lg:min-h-0" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--g-text-hi)', font: 'inherit', whiteSpace: 'nowrap' }}>
                <span style={{ fontWeight: 600 }}>Wk {wi + 1}</span> <span className="sl-d">{wk.label}</span>
              </button>
              {reviews && hasExport && (
                <button type="button" onClick={() => onOpenReview?.()} title="Open Week review" className="hover:underline min-h-[44px] lg:min-h-0"
                  style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', fontSize: 12, textAlign: 'left', color: review?.reviewed_at ? 'var(--sl-ok-fg)' : 'var(--g-text-mid)' }}>
                  {review?.reviewed_at ? 'Reviewed' : 'Not yet reviewed'}
                </button>
              )}
            </div>

            {wk.days.map((d) => {
              if (d.isBH) {
                return (
                  <div key={d.isoKey} className="sl-in flex flex-col items-center justify-center text-center" style={{ padding: '7px 4px', gap: 4, minHeight: 74, background: 'transparent', borderStyle: 'dashed' }}>
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--g-text-mid)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><path d="M9 22V12h6v10" /></svg>
                    <span className="sl-d" style={{ fontSize: 11, lineHeight: 1.2 }}>{d.dayNum} {'\u00b7'} Bank holiday</span>
                  </div>
                );
              }
              if (!d.hasData) {
                return (
                  <div key={d.isoKey} className="sl-in flex flex-col items-center justify-center text-center" style={{ padding: '7px 4px', gap: 2, minHeight: 74, background: 'transparent', borderStyle: 'dashed' }}>
                    <span style={{ fontWeight: 600, color: 'var(--g-text-mid)' }}>{d.dayNum}</span>
                    <span className="sl-d" style={{ fontSize: 11 }}>No data</span>
                  </div>
                );
              }
              const sel = selectedDay === d.isoKey;
              const ring = sel ? '0 0 0 2px var(--accent-2)' : d.isToday ? '0 0 0 2px var(--accent-text)' : undefined;
              return (
                <button key={d.isoKey} type="button" data-day={d.isoKey} onClick={() => onToggleDay(d.isoKey)} aria-pressed={sel}
                  aria-label={`${d.dayName} ${d.dayNum} ${d.monthStr}: ${d.amS} urgent slots in the morning, ${d.pmS} in the afternoon. Open the day.`}
                  className="sl-in text-left flex flex-col p-[5px] lg:px-2 lg:py-[7px]"
                  style={{ gap: 6, cursor: 'pointer', boxShadow: ring, background: sel ? 'var(--accent-soft)' : undefined, opacity: d.isPast ? 0.55 : 1, color: 'var(--g-text-hi)', font: 'inherit' }}>
                  <span className="flex items-center justify-between flex-wrap" style={{ gap: '2px 4px' }}>
                    <span style={{ fontWeight: 600, color: d.isToday ? 'var(--accent-text)' : undefined, whiteSpace: 'nowrap' }}>
                      {d.dayNum}{d.isToday && <span style={{ fontSize: 11, fontWeight: 500 }}> today</span>}
                    </span>
                    <span className="flex items-center" style={{ gap: 4 }}>
                      {annotations[d.isoKey] && (
                        <svg role="img" aria-label="Has a note" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--sl-tight-fg)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><title>{annotations[d.isoKey].note}</title><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5" /></svg>
                      )}
                      {d.predicted && (
                        <span title={demandTip(d)} style={{ fontSize: 12, borderRadius: 5, padding: '0 6px', whiteSpace: 'nowrap', ...demandChipStyle(d.dc) }}>
                          {d.dc.mark && <>{d.dc.mark} </>}{d.predicted}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="flex" style={{ gap: 4, marginTop: 'auto' }}>
                    <SessionTile label="AM" slots={d.amS} target={d.amT} duty={dutyLabel(d.amDuty)} />
                    <SessionTile label="PM" slots={d.pmS} target={d.pmT} duty={dutyLabel(d.pmDuty)} />
                  </span>
                  {showStaffing && <StaffingRows entries={staffingFor(d.isoKey)} setStaffTip={setStaffTip} />}
                </button>
              );
            })}

            <RoutineCell wk={wk} rTarget={rTarget} />
          </div>
        );
      })}

      <div className="sl-r" style={{ flexWrap: 'wrap', gap: '6px 16px', fontSize: 12, paddingTop: 8 }}>
        <span className="sl-d">Urgent slots, am and pm:</span>
        {[['over', 'Over'], ['ok', 'On target'], ['tight', 'Tight'], ['short', 'Short']].map(([s, l]) => (
          <span key={s} className="sl-r" style={{ gap: 6 }}><span className={`sl-tile sl-${s}`} style={{ width: 12, height: 12, borderRadius: 3 }} />{l}</span>
        ))}
        <span className="sl-r" style={{ gap: 6 }}><span style={{ width: 12, height: 12, borderRadius: 3, border: '1.5px dashed var(--sl-btn-bd)', boxSizing: 'border-box' }} />No sessions on EMIS yet</span>
        <span className="sl-r" style={{ gap: 6 }}><span className="sl-tile sl-none" style={{ width: 12, height: 12, borderRadius: 3 }} />No target set</span>
        <span className="sl-d">The chip top right is predicted demand: {'\u2191'} above a typical day, {'\u2191\u2191'} well above, {'\u2193'} quieter. A short tile also shows how many slots it is under.</span>
      </div>
      {showStaffing && sites.length > 0 && (
        <div className="sl-r" style={{ flexWrap: 'wrap', gap: '6px 14px', fontSize: 12, paddingTop: 6 }}>
          <span className="sl-d">Site staffing, clinicians with bookable slots in the thinnest session against the minimum:</span>
          {sites.map((st) => (
            <span key={st.name} className="sl-r" style={{ gap: 6 }}>
              <span aria-hidden="true" style={{ width: 3, height: 12, borderRadius: 2, background: st.colour || 'var(--g-text-mid)' }} />
              <b style={{ fontWeight: 600 }}>{(st.name || '?').trim().charAt(0).toUpperCase()}</b> {st.name}
            </span>
          ))}
          <span className="sl-r" style={{ gap: 6 }}><span style={{ padding: '0 5px', borderRadius: 4, background: 'var(--sl-short-soft)', color: 'var(--sl-short-fg)', fontWeight: 700 }}>1/2</span>Below the minimum</span>
          <span className="sl-r" style={{ gap: 6 }}><span style={{ color: 'var(--sl-tight-fg)', fontWeight: 500 }}>1/1</span>Exactly on it</span>
          <span className="sl-d">Open a day for the names.</span>
        </div>
      )}
    </div>
  );
}
