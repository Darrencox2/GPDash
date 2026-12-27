'use client';
// One week of capacity planning, laid out as site rows by session columns
// (Mon AM, Mon PM, Tue AM ...), reading left to right the way the week is
// worked. Every site owns a row, so "is Banwell fine all week?" is one
// horizontal glance.
//
// It answers the question a GP asks about next week: can we function,
// session by session. Who is offering appointments, who is duty, and where
// it is thin. So:
//   - each session shows how many clinicians offer bookable slots, as a
//     solid tile in the session's state, with the urgent and routine totals
//   - names are listed under it: duty first, then everyone offering, then
//     anyone present with nothing bookable (struck through)
//   - picking a name (pointer, keyboard or touch) fills the strip above the
//     grid with the slot types that person is running
//   - days beyond the EMIS export fall back to the session rota, marked as a
//     projection rather than actuals
import { useState, useMemo, Fragment } from 'react';
import { getCliniciansForDate, getDutyDoctor } from '@/lib/huddle';
import { toHuddleDateStr, toLocalIso, getScheduledSessions, matchesStaffMember, titleCaseName, findCoveringAbsence } from '@/lib/data';
import { getWeekDayDetail, classifyStaffRole, getRoutineTypeSet, getUrgentTypeSet } from '@/lib/site-staffing';
import { predictDemand } from '@/lib/demandPredictor';
import StaffFilter, { staffRoleOptions, usePersistedRoles } from '@/components/ui/StaffFilter';

// The duty badge, in tokens so it reads in both themes.
const DUTY = { bg: 'var(--duty-bg)', bd: 'var(--duty-bd)', fg: 'var(--duty-fg)' };

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const ROLE_FILTER_KEY = 'gpdash-capacity-week-roles';

// Full names read far faster than initials when there is room for them.
// Prefer the register's own spelling; otherwise tidy the EMIS form
// ("COX, Darren (Dr)" -> "Darren Cox").
function displayName(csvName, clinicians) {
  const match = (clinicians || []).find((x) => matchesStaffMember(csvName, x));
  if (match?.name) return match.name;
  return titleCaseName(String(csvName || '').replace(/\s*\([^)]*\)\s*$/, '').trim()) || csvName;
}
// Ten session columns leave about 110px for a name at 1440. "Benedict
// Okonkwo" needs 124 and "Meera Patel-Hughes" 135, so at any legible size
// the long ones wrapped onto a second line and the grid grew ragged. No
// font size fixes that - 10px still overflows - so the long ones give up
// their forename instead: the surname is what identifies the person, and
// "B Okonkwo" is a form every practice already writes. Short names are
// untouched, and the detail strip always shows the full name. The cut is
// 13 rather than 15 because the duty badge carries bold text plus its own
// padding, which is what pushed a 15-character name over on its own.
const NAME_FITS = 13;
function gridName(full) {
  const s = String(full || '').trim();
  if (s.length <= NAME_FITS) return s;
  const i = s.indexOf(' ');
  if (i < 1) return s;
  return `${s[0]} ${s.slice(i + 1)}`;
}
const SESSION_LABELS = { am: 'AM', pm: 'PM', eve: 'EVE' };

function mondayOf(d) {
  const x = new Date(d);
  x.setHours(12, 0, 0, 0);
  const wd = x.getDay();
  x.setDate(x.getDate() - ((wd + 6) % 7));
  return x;
}

export default function CapacityWeek({ data, hs, huddleData, sites, capacityStaffing, teamClin, initialOffset = 0 }) {
  // initialOffset lets the 6-week grid deep-link a specific week (the parent
  // remounts with key={offset}, so useState's one-shot init is safe here).
  const [offset, setOffsetRaw] = useState(initialOffset);
  // Which staff count towards the session. Defaults to whatever site
  // staffing is configured with, so the view opens agreeing with the
  // minimums; widening it is a question ("what if nursing counted?")
  // rather than a silent change, so the header says when it differs.
  const configuredGroups = useMemo(() => (
    Array.isArray(capacityStaffing?.groups) && capacityStaffing.groups.length ? capacityStaffing.groups : ['gp']
  ), [capacityStaffing?.groups]);
  // Every role on the register is selectable; the configured groups are the
  // starting point, so the view opens agreeing with the minimums it draws
  // against, and widening past them says so.
  const roleOptions = useMemo(() => staffRoleOptions(teamClin || []), [teamClin]);
  const configuredRoles = useMemo(
    () => roleOptions.filter((o) => configuredGroups.includes(o.group)).map((o) => o.id),
    [roleOptions, configuredGroups]
  );
  // The filter is remembered per screen, so the week opens the way it was
  // left. With nothing stored it follows the configured groups, which is
  // what makes the view agree with the minimums it draws against.
  const roleIds = useMemo(() => roleOptions.map((o) => o.id), [roleOptions]);
  const [roles, setRoles] = usePersistedRoles(ROLE_FILTER_KEY, { available: roleIds, fallback: configuredRoles });
  // Who is picked. The strip above the grid is always there, and pointing
  // at, tabbing to or tapping a name fills it. It is deliberately sticky: it
  // keeps the last person picked rather than emptying when the pointer drifts.
  const [peek, setPeek] = useState(null);              // { c, site, day, session, key }
  // A name picked in one week says nothing about the next.
  const setOffset = (next) => { setPeek(null); setOffsetRaw(next); };
  const activeRoles = roles.length ? roles : configuredRoles;
  const monday = useMemo(() => {
    const m = mondayOf(new Date());
    m.setDate(m.getDate() + offset * 7);
    return m;
  }, [offset]);
  const todayIso = toLocalIso(new Date());

  const days = useMemo(() => {
    const dutySlots = hs?.dutyDoctorSlot;
    return DAY_NAMES.map((dayName, i) => {
      const dt = new Date(monday);
      dt.setDate(dt.getDate() + i);
      const iso = toLocalIso(dt);
      const csvStr = toHuddleDateStr(dt);
      const hasData = huddleData ? getCliniciansForDate(huddleData, csvStr).length > 0 : false;
      let detail = [];
      if (hasData) {
        const dutyByName = {};
        if (dutySlots) {
          for (const sess of ['am', 'pm']) {
            const duty = getDutyDoctor(huddleData, csvStr, sess, dutySlots, teamClin);
            if (duty?.name) dutyByName[sess] = duty.name;
          }
        }
        detail = getWeekDayDetail(huddleData, csvStr, {
          sites, huddleSettings: hs, capacityStaffing, clinicians: teamClin, dutyByName,
          includeEmpty: true, includeRoles: activeRoles,
        });
      }
      // Rota projection for days without export data: which GPs are
      // scheduled per session. No sites, no slot counts - the rota does
      // not know those, and pretending otherwise would be invented data.
      let projection = null;
      if (!hasData) {
        const bySession = { M: [], A: [], E: [] };
        for (const c of teamClin || []) {
          if (classifyStaffRole(c.role) !== 'gp') continue;
          // The rota alone does not know who is away. Leave out anyone
          // with recorded absence on the day (leave, long-term absence,
          // study) and anyone past their leaving date; a half-day entry
          // removes only that session.
          if (c.status === 'left' || c.longTermAbsent) continue;
          if (c.windDown?.type === 'left' && c.windDown.endDate && iso > c.windDown.endDate) continue;
          const away = findCoveringAbsence(data, c.id, iso);
          const awayKey = away?.session === 'am' ? 'M' : away?.session === 'pm' ? 'A' : away ? 'ALL' : null;
          if (awayKey === 'ALL') continue;
          const sess = getScheduledSessions(data, c.id, dayName) || [];
          for (const s of sess) {
            const key = String(s).toUpperCase().charAt(0);
            if (key === awayKey) continue;
            if (bySession[key]) bySession[key].push(c.name);
          }
        }
        if (bySession.M.length || bySession.A.length || bySession.E.length) projection = bySession;
      }
      // A closed day has nobody in it by definition. Saying "nobody here"
      // once per site invites the reader to hunt for a problem that is
      // not there.
      const pred = predictDemand(dt, null, undefined);
      const declared = data?.closedDays?.[iso] || null;
      const closed = !!pred?.isBankHoliday || !!declared;
      const closedReason = declared || (pred?.isBankHoliday ? 'Bank holiday' : null);
      return { dayName, dt, iso, csvStr, hasData, detail, projection, closed, closedReason, isToday: iso === todayIso };
    });
  }, [monday, huddleData, sites, hs, capacityStaffing, activeRoles, teamClin, data, todayIso]);

  // Which sessions the week actually uses. Evenings are rare, so a fixed
  // three-per-day would spend a third of the width on empty columns.
  const sessionKeys = useMemo(() => {
    const used = new Set(['am', 'pm']);
    for (const d of days) for (const e of d.detail) for (const k of Object.keys(e.sessions || {})) used.add(k);
    for (const d of days) if (d.projection?.E?.length) used.add('eve');
    return ['am', 'pm', 'eve'].filter((k) => used.has(k));
  }, [days]);

  // The minimum is a property of the site, but it is carried on each day's
  // entry - so read it off whichever day actually reported one.
  const thresholdFor = (site) => {
    for (const d of days) {
      const e = d.detail.find((x) => x.site.name === site.name);
      if (e && e.threshold != null) return e.threshold;
    }
    return null;
  };

  const routineSet = useMemo(() => getRoutineTypeSet(hs), [hs]);
  const urgentSet = useMemo(() => getUrgentTypeSet(hs), [hs]);

  // A week the export does not reach at all: the site rows would be nothing
  // but dashes, so they stand down and the rota projection speaks alone.
  const noExport = days.every((d) => !d.hasData);
  const weekLabel = `${monday.getDate()} ${monday.toLocaleDateString('en-GB', { month: 'short' })}`;
  const cols = days.length * sessionKeys.length;
  // Two sites over ten columns left the grid a thin strip across the top of
  // a tall page. Rows now claim a real height, which also gives the name
  // lists room to separate who is offering from who is not.
  const rowMin = Math.max(104, Math.min(200, Math.round(560 / Math.max(sites.length, 1))));
  // No minWidth: the week must fit the page. A horizontal scrollbar hides
  // Friday behind an edge, and Friday is the session people plan for.
  // The label column, the gaps and the cell padding are all as narrow as
  // they can be without crowding: every pixel they give up is a pixel of
  // name, and a name that fits on one line is the difference between
  // reading a session and parsing it.
  // The site name stays in view while the sessions scroll under it on a phone.
  const STICKY = { position: 'sticky', left: 0, zIndex: 1, background: 'var(--g-panel)' };
  const GRID = { display: 'grid', gridTemplateColumns: `112px repeat(${cols}, minmax(0, 1fr))`, gap: 4 };

  // ── the detail strip ──────────────────────────────────────────────────
  // Full width above the grid, always present, covering nothing: it shows
  // what the picked person is running that session, by slot type.
  const types = peek ? Object.entries(peek.c.types || {}).sort((a, b) => b[1] - a[1]) : [];
  const detailPanel = (
    <div className="sl-in flex items-center gap-x-4 gap-y-2 flex-wrap" aria-live="polite"
      style={{ padding: '10px 14px', marginBottom: 12, minHeight: 58 }}>
      {!peek ? (
        <div className="sl-d" style={{ fontSize: 13 }}>
          <span className="sl-k" style={{ marginRight: 8 }}>Clinician detail</span>
          Pick a name below to see the slot types they are running that session.
        </div>
      ) : (
        <>
          <div style={{ flex: '0 1 auto', minWidth: 0 }}>
            <div className="sl-k">
              {peek.day} {peek.session} · {peek.site}
            </div>
            <div className="text-[15px] font-semibold leading-tight flex items-center gap-2" style={{ color: peek.c.duty ? DUTY.fg : 'var(--g-text-max)' }}>
              {displayName(peek.c.name, teamClin)}
              {peek.c.duty && (
                <span className="text-[11px] font-bold rounded px-1.5"
                  style={{ background: DUTY.bg, border: `1px solid ${DUTY.bd}`, color: DUTY.fg }}>duty</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap" style={{ flex: '1 1 240px', minWidth: 0, borderLeft: '1px solid var(--sl-line)', paddingLeft: 12 }}>
            {types.map(([type, n]) => {
              const kind = urgentSet.has(type) ? 'urgent' : routineSet.has(type) ? 'routine' : 'other';
              const col = kind === 'urgent' ? 'var(--sl-short-fg)' : kind === 'routine' ? 'var(--sl-ok-fg)' : 'var(--g-text-mid)';
              return (
                <span key={type} className="sl-chip sl-chip-mute" title={kind === 'other' ? 'Not on the urgent or routine lists' : `Counts as ${kind}`}
                  style={{ fontSize: 12, maxWidth: '100%', whiteSpace: 'normal', color: kind === 'other' ? 'var(--g-text-mid)' : 'var(--g-text-hi)' }}>
                  {type}
                  <span style={{ fontWeight: 700, color: col }}>{n}</span>
                </span>
              );
            })}
            {!types.length && <span className="sl-d" style={{ fontSize: 13 }}>No slots recorded.</span>}
          </div>
          <div className="text-right" style={{ flex: 'none' }}>
            <div className="sl-d" style={{ fontSize: 12 }}>bookable</div>
            <div className="sl-h text-[20px] font-medium leading-tight" style={{ color: peek.c.offering ? 'var(--sl-ok-fg)' : 'var(--sl-tight-fg)' }}>
              {peek.c.urgent + peek.c.routine}
            </div>
          </div>
          {!peek.c.offering && (
            <div style={{ fontSize: 12, color: 'var(--sl-tight-fg)', maxWidth: 220, lineHeight: 1.4, flex: 'none' }}>
              Here, but nothing bookable{peek.c.other > 0 ? ': none of these slot types are on the urgent or routine lists' : ''}
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div style={{ padding: '14px 18px 16px' }}>
      {/* Week stepper, staff filter and the key. */}
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous week" onClick={() => setOffset(o => o - 1)} className="sl-btn" style={{ padding: '0 14px', fontSize: 18 }}>&#8249;</button>
          <button type="button" onClick={() => setOffset(0)} aria-pressed={offset === 0} className="sl-btn" style={offset === 0 ? { borderColor: 'var(--accent-2)', background: 'var(--accent-soft)', color: 'var(--accent-text)' } : undefined}>This week</button>
          <button type="button" aria-label="Next week" onClick={() => setOffset(o => o + 1)} className="sl-btn" style={{ padding: '0 14px', fontSize: 18 }}>&#8250;</button>
        </div>
        <span className="sl-h" style={{ fontSize: 16, color: 'var(--g-text-max)' }}>Week of {weekLabel}</span>
        <StaffFilter options={roleOptions} selected={activeRoles}
          onChange={(next) => setRoles(next.length ? next : configuredRoles)}
          allLabel="Counting all staff" width={230} hintLabel="people" />
      </div>
      <div className="sl-d flex items-center flex-wrap" style={{ fontSize: 12, gap: '4px 14px', marginBottom: 12 }}>
        <span>Each session shows how many clinicians offer bookable slots:</span>
        <span className="flex items-center gap-1.5">
          <span className="sl-tile sl-ok" style={{ width: 12, height: 12, borderRadius: 3 }} />Meets the site minimum
        </span>
        <span className="flex items-center gap-1.5">
          <span className="sl-tile sl-short" style={{ width: 12, height: 12, borderRadius: 3 }} />Short, with how many under
        </span>
        <span className="flex items-center gap-1.5">
          <span className="px-1 rounded" style={{ background: DUTY.bg, border: `1px solid ${DUTY.bd}`, color: DUTY.fg, fontWeight: 700 }}>Name</span>Duty doctor
        </span>
        <span className="flex items-center gap-1.5">
          <span style={{ fontStyle: 'italic', textDecoration: 'line-through' }}>Name</span>Here, but no bookable slots
        </span>
        <span>4u 2r: 4 urgent and 2 routine slots</span>
      </div>

      {detailPanel}

      {sites.length === 0 && (
        <p className="sl-d" style={{ margin: '0 0 12px' }}>
          No sites are set up for this practice, so there are no site rows to show. Add sites on the Rooms tab.
        </p>
      )}
      {noExport && sites.length > 0 && (
        <p className="sl-d" style={{ margin: '0 0 12px', maxWidth: '70ch', lineHeight: 1.5 }}>
          The EMIS export does not reach this week, so there are no slot numbers yet. Until the next upload, the rota shows which GPs are scheduled each session.
        </p>
      )}
      {/* On a phone ten session columns cannot fit, so the grid scrolls
          inside its own strip there; from a laptop up it fits the page. */}
      <div style={{ overflowX: 'auto' }} role="region" aria-label={`Week of ${weekLabel}, by site and session`}>
      <div style={GRID} className="min-w-[1180px] lg:min-w-0">

        {/* day header, each spanning its own sessions */}
        <div />
        {days.map((d) => (
          <div key={`d-${d.iso}`} className="text-center pb-1"
            style={{ gridColumn: `span ${sessionKeys.length}`, borderBottom: d.isToday ? '2px solid var(--accent-2)' : '1px solid var(--sl-line)' }}>
            <div className="sl-h" style={{ fontSize: 15, color: d.isToday ? 'var(--accent-text)' : 'var(--g-text-soft)' }}>
              {d.dayName} <span className="sl-d" style={{ fontSize: 13 }}>{d.dt.getDate()} {d.dt.toLocaleDateString('en-GB', { month: 'short' })}{d.isToday ? ' \u00b7 today' : ''}</span>
            </div>
            {d.closed && <div className="sl-d" style={{ fontSize: 12 }}>{d.closedReason || 'Closed'}</div>}
          </div>
        ))}

        {/* session header, the column the grid is actually keyed on */}
        <div />
        {days.map((d) => sessionKeys.map((k) => (
          <div key={`s-${d.iso}-${k}`} className="text-center sl-k pb-1"
            style={{ fontSize: 11, color: d.isToday ? 'var(--accent-text)' : undefined }}>
            {SESSION_LABELS[k]}
          </div>
        )))}

        {/* one row per configured site */}
        {!noExport && sites.map((site) => (
          <Fragment key={site.name}>
            <div className="flex items-stretch gap-2 py-1" style={STICKY}>
              {/* The site's colour as a full-height strip. */}
              <span style={{ width: 4, borderRadius: 3, background: site.colour || 'var(--g-text-mid)', flex: 'none' }} />
              <div className="min-w-0 pt-1">
                <div className="text-[14px] font-semibold leading-tight" style={{ color: 'var(--g-text-max)' }}>{site.name}</div>
                {thresholdFor(site) != null && (
                  <div className="sl-d" style={{ fontSize: 12 }}>minimum {thresholdFor(site)}</div>
                )}
              </div>
            </div>
            {days.map((d) => {
              // A closed day is one statement across its sessions, not the
              // same dash repeated per column.
              if (d.closed) {
                return (
                  <div key={`${site.name}-${d.iso}-closed`} className="sl-in sl-d text-[12px] text-center py-2 flex items-center justify-center"
                    style={{ gridColumn: `span ${sessionKeys.length}`, background: 'transparent', borderStyle: 'dashed', borderRadius: 10 }}>
                    {d.closedReason || 'Closed'}
                  </div>
                );
              }
              const entry = d.detail.find((e) => e.site.name === site.name);
              return sessionKeys.map((k) => {
                const ses = entry?.sessions?.[k];
                const min = entry?.threshold ?? null;
                if (!ses) {
                  return (
                    <div key={`${site.name}-${d.iso}-${k}`} title="Nobody at this site this session" className="sl-in sl-d text-[12px] text-center py-2"
                      style={{ background: 'transparent', borderStyle: 'dashed', borderRadius: 10 }}>
                      &ndash;
                    </div>
                  );
                }
                const short = ses.state === 'short';
                const deficit = short && min != null ? min - ses.offering : 0;
                const fill = short ? 'var(--sl-short)' : 'var(--sl-ok)';
                const pct = min ? Math.max(6, Math.min(100, (ses.offering / Math.max(min, ses.offering)) * 100)) : 100;
                // The engine returns anyone offering first, so the first
                // non-offering name is where the quiet half begins.
                const firstDim = ses.clins.findIndex((c) => !c.offering);
                return (
                  <div key={`${site.name}-${d.iso}-${k}`} className="sl-in flex flex-col"
                    style={{ minHeight: rowMin, padding: 4, borderRadius: 10, borderColor: short ? 'var(--sl-short)' : undefined }}>
                    {/* How many are offering bookable slots, as a solid tile in
                        the session's state; urgent and routine slots beside it. */}
                    <div className="flex items-center gap-1.5">
                      <span className={`sl-tile ${short ? 'sl-short' : min != null ? 'sl-ok' : 'sl-none'}`}
                        title={min != null ? `${ses.offering} offering bookable slots, minimum ${min}` : `${ses.offering} offering bookable slots (no minimum set)`}
                        style={{ flexDirection: 'row', gap: 3, minWidth: 26, height: 24, padding: '0 6px', fontSize: 13, borderRadius: 6 }}>
                        {ses.offering}{deficit > 0 && <span style={{ fontSize: 11 }}>{'\u2212'}{deficit}</span>}
                      </span>
                      <span className="ml-auto sl-d text-[11px]" title={`${ses.urgent} urgent and ${ses.routine} routine slots`} style={{ whiteSpace: 'nowrap' }}>{ses.urgent}u {ses.routine}r</span>
                    </div>
                    <div className="mt-0.5 flex-1">
                      {ses.clins.map((c, i) => (
                        <Fragment key={c.name + i}>
                          {i === firstDim && i > 0 && (
                            <div style={{ borderTop: '1px dashed var(--sl-btn-bd)', margin: '3px 0 2px' }} />
                          )}
                          {(() => {
                            const pick = () => setPeek({ c, site: site.name, day: d.dayName, session: SESSION_LABELS[k], key: `${site.name}-${d.iso}-${k}-${c.name}` });
                            const picked = peek?.key === `${site.name}-${d.iso}-${k}-${c.name}`;
                            const full = displayName(c.name, teamClin);
                            return (
                              <button type="button" onMouseEnter={pick} onFocus={pick} onClick={pick} aria-pressed={picked}
                                aria-label={`${full}${c.duty ? ', duty doctor' : ''}${c.offering ? '' : ', no bookable slots'}. Show slot types.`}
                                className="block w-full text-left text-[11.5px] leading-snug min-h-[28px] lg:min-h-0"
                                style={{ font: 'inherit', fontSize: 11.5, cursor: 'pointer', borderRadius: 4, padding: c.duty ? '0 3px' : 0, margin: 0, background: 'none', border: c.duty ? '1px solid transparent' : 0,
                                  ...(c.duty
                                    ? { background: DUTY.bg, borderColor: DUTY.bd, color: DUTY.fg, fontWeight: 700 }
                                    : c.offering
                                      ? { color: 'var(--g-text-soft)' }
                                      // Faint and struck through, so "offering nothing" reads without colour.
                                      : { color: 'var(--g-text-mid)', fontStyle: 'italic', textDecoration: 'line-through', textDecorationThickness: '1px' }),
                                  ...(picked ? { outline: '1px solid var(--accent-2)', outlineOffset: 0 } : {}) }}>
                                {gridName(full)}
                              </button>
                            );
                          })()}
                        </Fragment>
                      ))}
                    </div>
                    {min != null && (
                      <div style={{ height: 4, borderRadius: 999, background: 'var(--sl-track)', marginTop: 4, overflow: 'hidden', flex: 'none' }}>
                        <div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: fill }} />
                      </div>
                    )}
                  </div>
                );
              });
            })}
          </Fragment>
        ))}

        {/* rota projection, only when some day has no export yet */}
        {days.some((d) => !d.closed && !d.hasData) && (
          <Fragment>
            <div className="flex items-stretch gap-2 py-1" style={STICKY}>
              <span style={{ width: 4, borderRadius: 3, border: '1px dashed var(--g-text-mid)', flex: 'none' }} />
              <div className="sl-d text-[13px] font-semibold leading-tight pt-1">
                Rota projection
                <div className="font-normal text-[12px]">GPs on the rota, less recorded absence</div>
              </div>
            </div>
            {days.map((d) => {
              if (d.closed || d.hasData || !d.projection) {
                return (
                  <div key={`proj-${d.iso}`} title={d.closed ? (d.closedReason || 'Closed') : d.hasData ? 'This day is on the export, shown above' : 'Nobody on the rota'} className="sl-in sl-d text-[12px] text-center py-2"
                    style={{ gridColumn: `span ${sessionKeys.length}`, background: 'transparent', borderStyle: 'dashed', borderRadius: 10 }}>
                    &ndash;
                  </div>
                );
              }
              const KEY = { am: 'M', pm: 'A', eve: 'E' };
              return sessionKeys.map((k) => (
                <div key={`proj-${d.iso}-${k}`} className="sl-in"
                  style={{ padding: 5, background: 'transparent', borderStyle: 'dashed', borderRadius: 10 }}>
                  {(d.projection[KEY[k]] || []).map((nm, i) => (
                    <div key={nm + i} className="sl-d text-[12px] leading-snug">
                      {gridName(displayName(nm, teamClin))}
                    </div>
                  ))}
                </div>
              ));
            })}
          </Fragment>
        )}
      </div>
      </div>
    </div>
  );
}
