'use client';
// The 8am sheet. Everything the huddle reads aloud, on one screen, and on
// one sheet of A4 via the Print button. On screen it follows the app theme;
// in print it deliberately flips to ink-on-paper.
import { useMemo } from 'react';
import { assembleBriefing } from '@/lib/briefing';
import { useDemandInputs } from '@/components/huddle/useDemandInputs';
import { todayHeadline } from '@/lib/headline';
import { ClosedDayIcon } from '@/components/ui/ClosedDay';
import { PageTop, Panel, Chip, Sq, Tile } from '@/components/ui/slate';

const STATE = { Short: 'short', Tight: 'tight', Good: 'ok', Over: 'over' };
const WORD = { Short: 'short', Tight: 'tight', Good: 'on target', Over: 'over target' };
const initialsOf = (c) => c.initials || String(c.name || '').replace(/^(Dr|Mr|Mrs|Ms|Miss)\.?\s+/i, '').split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 2);

// A session against its target, as a chip: the gap when there is one,
// otherwise the band in a word.
function gapChip(u) {
  if (!u || !(u.target > 0)) return null;
  const tone = STATE[u.band.label] || 'mute';
  const gap = u.target - u.slots;
  if (gap > 0) return <Chip tone={tone}>{gap} short</Chip>;
  return <Chip tone={tone}>{u.band.label === 'Over' ? `${u.slots - u.target} over` : 'On target'}</Chip>;
}

// One line of a panel: a bold lead, a quiet line under it, something at the end.
function Row({ lead, sub, right, first }) {
  return (
    <div className="sl-sb print-rule" style={{ minHeight: 44, padding: '4px 0', borderTop: first ? undefined : '1px solid var(--sl-line)' }}>
      <span style={{ flex: 1, minWidth: 0, lineHeight: 1.3 }}>
        <b style={{ color: 'var(--g-text-max)', fontWeight: 600 }}>{lead}</b>
        {sub && <><br /><span className="sl-d" style={{ fontSize: 12 }}>{sub}</span></>}
      </span>
      {right}
    </div>
  );
}
const Rows = ({ children, pad = '6px 16px' }) => <div style={{ padding: pad, display: 'flex', flexDirection: 'column', gap: 8 }}>{children}</div>;
const Star = () => <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="var(--sl-tight)" style={{ flex: 'none' }}><path d="M12 2l3 6.5 7 .9-5 4.9 1.3 7L12 17.8 5.7 21.3 7 14.3 2 9.4l7-.9z" /></svg>;

export default function MorningBriefing({ data, huddleData, huddleMessages }) {
  // On a closed day the useful briefing is the NEXT open day: a bank
  // holiday evening glance wants tomorrow's sheet, not an empty card.
  const { options: predictionOptions, weather } = useDemandInputs(data);
  const { b, skippedFrom } = useMemo(() => {
    let cursor = new Date();
    let first = assembleBriefing({ data, huddleData, huddleMessages, date: cursor, predictionOptions, weather });
    if (!first.closed) return { b: first, skippedFrom: null };
    const from = first;
    for (let i = 0; i < 7; i++) {
      cursor = new Date(cursor); cursor.setDate(cursor.getDate() + 1);
      const next = assembleBriefing({ data, huddleData, huddleMessages, date: cursor, predictionOptions, weather });
      if (!next.closed) return { b: next, skippedFrom: from };
    }
    return { b: first, skippedFrom: null };
  }, [data, huddleData, huddleMessages, predictionOptions, weather]);

  const dateLine = b.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  if (b.closed) {
    return (
      <div>
        <PageTop headline="Morning briefing. Closed." sub={dateLine} />
        <Panel style={{ maxWidth: 640 }}>
          <div style={{ padding: '32px 20px', textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}><ClosedDayIcon color="var(--g-text-mid)" /></div>
            <div className="sl-h" style={{ fontSize: 18, fontWeight: 500, color: 'var(--g-text-max)' }}>The practice is closed</div>
            <div className="sl-d" style={{ marginTop: 4 }}>{b.closedReason ? `${b.closedReason}. ` : ''}No open day in the next week to brief for.</div>
          </div>
        </Panel>
      </div>
    );
  }

  // The sentence: the same one Today opens with, from the same four numbers.
  const h = b.hasCsv
    ? todayHeadline({ urgentAm: b.urgent.am.slots, urgentPm: b.urgent.pm.slots, expectedAm: b.urgent.am.target, expectedPm: b.urgent.pm.target })
    : { state: 'none', title: 'No appointment report loaded.', detail: null };
  const headline = { state: h.state, title: `Morning briefing. ${h.title.replace(/\. (\d)/, ', $1')}`, detail: h.detail };
  const sub = skippedFrom
    ? `${dateLine} · today is closed${skippedFrom.closedReason ? ` (${skippedFrom.closedReason.toLowerCase()})` : ''}, so this is the next open day`
    : dateLine;

  // Urgent capacity, whole day, for the chip in the panel's header.
  const dayTarget = b.urgent.am.target + b.urgent.pm.target;
  const dayGap = Math.max(0, b.urgent.am.target - b.urgent.am.slots) + Math.max(0, b.urgent.pm.target - b.urgent.pm.slots);

  // Buddy cover, one line per person away: who they are, why, and who
  // picks up their results. The cover pairs are keyed by coverer; turn
  // them round so the sheet reads by the person who is missing.
  const covererOf = (id, kind) => b.coverPairs.find((p) => p[kind].some((c) => c.id === id))?.coverer || null;
  const listed = new Set();
  const coverRows = [];
  b.absent.forEach((c) => { listed.add(c.id); coverRows.push({ c, why: c.reason, coverer: covererOf(c.id, 'absent'), kind: 'absent' }); });
  const uncoveredDayOff = [];
  b.dayOff.forEach((c) => {
    const coverer = covererOf(c.id, 'dayOff');
    listed.add(c.id);
    if (coverer) coverRows.push({ c, why: 'Day off', coverer, kind: 'dayOff' });
    else uncoveredDayOff.push(c);
  });
  // Anyone the cover record names who the attendance rule no longer lists.
  b.coverPairs.forEach((p) => {
    p.absent.forEach((c) => { if (!listed.has(c.id)) { listed.add(c.id); coverRows.push({ c, why: 'Absent', coverer: p.coverer, kind: 'absent' }); } });
    p.dayOff.forEach((c) => { if (!listed.has(c.id)) { listed.add(c.id); coverRows.push({ c, why: 'Day off', coverer: p.coverer, kind: 'dayOff' }); } });
  });

  // The week ahead: the first day that is not comfortable.
  const nextBad = b.outlook.find((o) => !o.isBankHoliday && o.band && (o.band.label === 'Short' || o.band.label === 'Tight'));
  const judged = b.outlook.some((o) => o.band);
  const away = b.absent.length + b.dayOff.length;

  return (
    <div className="briefing-sheet">
      {/* print isolation + paper styles */}
      <style>{`
        .briefing-sheet .print-only { display: none; }
        @media print {
          body * { visibility: hidden !important; }
          .briefing-sheet, .briefing-sheet * { visibility: visible !important; }
          .briefing-sheet { position: absolute; top: 0; left: 0; right: 0; margin: 0 !important; max-width: none !important;
            background: #fff !important; color: #111 !important; padding: 0 !important; }
          .briefing-sheet * { background: transparent !important; color: #111 !important;
            border-color: #bbb !important; box-shadow: none !important; }
          .briefing-sheet .no-print, .briefing-sheet [role="tablist"] { display: none !important; }
          .briefing-sheet .print-only { display: inline !important; }
          .briefing-sheet .print-rule { border-color: #999 !important; min-height: 0 !important; padding: 3px 0 !important; }
          .briefing-sheet .sl-head { padding: 7px 14px !important; }
          /* Paper keeps the three columns of the screen: the narrowest is 60mm. */
          .briefing-sheet .briefing-cols { display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 3mm !important; }
          .briefing-sheet .briefing-col { gap: 3mm !important; }
          .briefing-sheet .briefing-col > * { break-inside: avoid; }
          .briefing-sheet .briefing-day { flex: 1 1 40% !important; padding: 5px 7px !important; }
          .briefing-sheet .sl-tile { border: 1px solid #777 !important; }
          .briefing-sheet .sl-sq { border: 1px solid #999 !important; }
          .briefing-sheet svg { fill: #111 !important; }
          @page { size: A4 portrait; margin: 10mm; }
        }
      `}</style>

      <PageTop
        headline={headline}
        sub={sub}
        actions={<button type="button" onClick={() => window.print()} className="sl-btn sl-btn-primary no-print" title="Print for the huddle">Print</button>}
      />

      {!b.hasCsv && (
        <div role="status" className="sl-panel print-rule" style={{ padding: '12px 16px', marginBottom: 14, borderColor: 'var(--sl-tight)', color: 'var(--sl-tight-fg)' }}>
          No appointment report is loaded. Duty, capacity and wait figures fill in once today&rsquo;s report is uploaded.
        </div>
      )}

      <div className="sl-grid sl-stack-lg briefing-cols" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', alignItems: 'start' }}>
        {/* ── Column 1: duty, urgent, routine ── */}
        <div className="briefing-col" style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Panel title="Duty doctor">
            <Rows>
              {[['am', 'Morning'], ['pm', 'Afternoon']].map(([s, label], i) => {
                const d = b.duty[s];
                return <Row key={s} first={i === 0} lead={label} sub={d ? [d.name, d.location].filter(Boolean).join(', ') : b.hasCsv ? 'No duty doctor found' : 'Not known without the report'} right={d ? <Star /> : null} />;
              })}
            </Rows>
          </Panel>

          <Panel
            title="Urgent capacity"
            right={b.hasCsv && dayTarget > 0 ? (dayGap > 0 ? <Chip tone={h.state === 'short' ? 'short' : 'tight'}>{dayGap} short</Chip> : <Chip tone={h.state === 'over' ? 'over' : 'ok'}>{h.state === 'over' ? 'Over target' : 'On target'}</Chip>) : null}
          >
            <Rows>
              {[['am', 'Morning'], ['pm', 'Afternoon']].map(([s, label], i) => {
                const u = b.urgent[s];
                return <Row key={s} first={i === 0} lead={label} sub={!b.hasCsv ? (u.target > 0 ? `Target ${u.target}, slots not known without the report` : 'Slots not known without the report')
                  : u.target > 0 ? `${u.slots} ${u.slots === 1 ? 'slot' : 'slots'} against a target of ${u.target}` : `${u.slots} ${u.slots === 1 ? 'slot' : 'slots'} · no target set`} right={b.hasCsv ? gapChip(u) : null} />;
              })}
              {b.predicted != null && <Row lead={skippedFrom ? 'Requests expected' : 'Requests expected today'} sub="Predicted demand for the whole day" right={<span className="sl-h" style={{ fontSize: 20, color: 'var(--g-text-max)' }}>~{b.predicted}</span>} />}
            </Rows>
          </Panel>

          <Panel title="Routine wait">
            <Rows>
              {b.routineWait ? (
                <Row
                  first
                  lead="Next routine GP appointment"
                  sub={`${b.routineWait.available} available that day`}
                  right={<span className="sl-h" style={{ fontSize: 20, color: 'var(--g-text-max)', whiteSpace: 'nowrap' }}>{b.routineWait.days === 0 ? 'Today' : `${b.routineWait.days} day${b.routineWait.days === 1 ? '' : 's'}`}</span>}
                />
              ) : <Row first lead={b.hasCsv ? 'No routine availability in the next 28 days.' : 'Not known without the report.'} />}
            </Rows>
          </Panel>
        </div>

        {/* ── Column 2: who is in, who is covered ── */}
        <div className="briefing-col" style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Panel title="Today&rsquo;s team" sub="in buddy cover" right={<span style={{ whiteSpace: 'nowrap' }}>{b.present.length} in, {away} away</span>}>
            <Rows pad="12px 16px">
              {b.teamBySite.length === 0 && <span className="sl-d">Nobody is recorded as in.</span>}
              {b.teamBySite.map((grp, gi) => (
                <div key={gi}>
                  <span className="sl-k" style={{ color: grp.site ? `color-mix(in srgb, ${grp.colour} 75%, var(--g-text-max))` : undefined }}>{grp.site || 'Site not set'} <span style={{ opacity: 0.75 }}>{grp.members.length}</span></span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingTop: 6 }}>
                    {grp.members.map((c, i) => (
                      <span key={c.id || i} className="sl-in sl-r" style={{ gap: 8, padding: '4px 10px 4px 4px' }}>
                        <Sq colour={grp.site ? grp.colour : null} size={28}>{initialsOf(c)}</Sq>
                        <span style={{ minWidth: 0 }}>
                          {c.name}
                          {c.split && <span className="sl-d" style={{ fontSize: 12 }}> (am {c.siteAm} / pm {c.sitePm})</span>}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </Rows>
          </Panel>

          <Panel title="Buddy cover" right={away > 0 ? <span>{b.absent.length} away, {b.dayOff.length} on a day off</span> : null}>
            <Rows>
              {coverRows.length === 0 && uncoveredDayOff.length === 0 && <Row first lead="Nobody is away." sub="No cover is needed" />}
              {coverRows.map((r, i) => (
                <Row
                  key={`${r.kind}${r.c.id || i}`}
                  first={i === 0}
                  lead={`${r.c.name}, ${String(r.why).replace(' — ', ', ').toLowerCase()}`}
                  sub={r.coverer
                    ? `${r.coverer.name} ${r.kind === 'absent' ? 'files and actions their results' : 'has view only'}`
                    : 'No cover allocated'}
                  right={r.kind === 'absent' && !r.coverer ? <Chip tone="short">No cover</Chip> : null}
                />
              ))}
              {uncoveredDayOff.length > 0 && (
                <Row first={coverRows.length === 0} lead={`Day off: ${uncoveredDayOff.map((c) => c.name).join(', ')}`} sub="No cover allocated" />
              )}
            </Rows>
          </Panel>
        </div>

        {/* ── Column 3: notices, the week ahead ── */}
        <div className="briefing-col" style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Panel title="Notices">
            <Rows>
              {b.notices.length === 0
                ? <Row first lead="No notices today." />
                : b.notices.slice(0, 4).map((n, i) => <Row key={i} first={i === 0} lead={n.text} sub={n.author || null} />)}
              {b.notices.length > 4 && <span className="sl-d" style={{ fontSize: 12, paddingBottom: 6 }}>and {b.notices.length - 4} more on Today</span>}
            </Rows>
          </Panel>

          <Panel title="The week ahead" right={<span>Urgent slots</span>}>
            <Rows pad="12px 16px">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {b.outlook.map((o, i) => (
                  <div key={i} className="sl-in briefing-day" style={{ flex: '1 1 104px', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                    <b style={{ color: 'var(--g-text-max)', fontWeight: 600 }}>{o.dayName.slice(0, 3)} {o.date.getDate()}</b>
                    {o.isBankHoliday ? (
                      <span className="sl-d" style={{ fontSize: 12, minHeight: 34, display: 'flex', alignItems: 'center' }}>Closed</span>
                    ) : (
                      <>
                        <span className="sl-r" style={{ gap: 4 }}>
                          {[['am', 'AM'], ['pm', 'PM']].map(([s, label]) => {
                            const x = o[s];
                            const state = x && x.target > 0 ? (STATE[x.band.label] || 'none') : 'none';
                            return <Tile key={s} n={x ? x.slots : '–'} label={label} state={state} w={40} h={34} size={16}
                              title={x ? (x.target > 0 ? `${label}: ${x.slots} urgent slots against a target of ${x.target}` : `${label}: ${x.slots} urgent slots, no target set`) : 'No appointment report covers this day'} />;
                          })}
                        </span>
                        <span className="sl-d" style={{ fontSize: 12, lineHeight: 1.35 }}>
                          <span title="Requests expected">{o.predicted != null ? `${o.predicted} expected` : 'No forecast'}</span>
                          <br />
                          <span title="Routine slots on EMIS">{o.routineSlots != null ? `${o.routineSlots} routine` : 'No routine figure'}</span>
                          {o.band?.label && <span className="print-only"><br />Urgent {WORD[o.band.label]}</span>}
                        </span>
                      </>
                    )}
                  </div>
                ))}
              </div>
              <span className="sl-d" style={{ fontSize: 13, lineHeight: 1.45 }}>
                {nextBad
                  ? `${nextBad.dayName} ${nextBad.date.getDate()} is the next ${nextBad.band.label.toLowerCase()} day: ${nextBad.urgentSlots} urgent slots against a target of ${nextBad.target}${nextBad.predicted != null ? `, ${nextBad.predicted} requests predicted` : ''}.`
                  : judged ? 'No short or tight days in the next five working days.' : 'No urgent target or appointment report covers the days ahead yet.'}
              </span>
              <span className="sl-d no-print" style={{ fontSize: 12, display: 'flex', flexWrap: 'wrap', gap: '4px 12px', paddingTop: 2 }}>
                {[['sl-short', 'Short'], ['sl-tight', 'Tight'], ['sl-ok', 'Good'], ['sl-over', 'Over']].map(([cls, l]) => (
                  <span key={cls} className="sl-r" style={{ gap: 5 }}><span aria-hidden="true" className={cls} style={{ width: 10, height: 10, borderRadius: 3, display: 'inline-block' }} />{l}</span>
                ))}
              </span>
            </Rows>
          </Panel>
        </div>
      </div>
    </div>
  );
}
