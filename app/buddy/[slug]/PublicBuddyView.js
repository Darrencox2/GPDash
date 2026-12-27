'use client';

// PublicBuddyView: what the whole team sees at /buddy/[slug], on their
// phones and on a shared screen. No sign-in.
//
// It reads /api/v4/public/buddy/[slug] on mount and again every 2 minutes.
// That endpoint sends only what this page draws, and this page draws only
// who covers whom: never why someone is not in, never a wind-down, a staff
// note, or who changed anything. If a field of that kind ever does arrive
// (a stored cover entry carries its hand-reassignment reasons), it is not
// read here.

import { useState, useEffect, useMemo } from 'react';
import { groupAllocationsByCovering, toLocalIso, computeDayStatus, isCpdOn } from '@/lib/data';
import { buddyHeadline, notInBreakdown } from '@/lib/headline';
import { APP_VERSION } from '@/lib/version';

const POLL_MS = 120000;
const WINDOW_DAYS = 14;          // the endpoint sends cover for 14 days either side of today
const clock = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const ensureArray = (val) => { if (!val) return []; if (Array.isArray(val)) return val; return Object.values(val); };

export default function PublicBuddyView({ slug, practiceName }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const fetchData = async () => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/v4/public/buddy/${slug}`, { cache: 'no-store' });
      if (res.status === 404) { setError('not-found'); return; }
      if (!res.ok) {
        // Surface the server's own message if it sent one.
        const body = await res.json().catch(() => ({}));
        setError(body?.error || `HTTP ${res.status}`);
        return;
      }
      setData(await res.json());
      setLastRefresh(new Date());
      setError('');
    } catch (e) {
      console.error('Failed to fetch buddy data:', e);
      setError(`Network error: ${e?.message || 'fetch failed'}`);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
    const t = setInterval(fetchData, POLL_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  if (loading) return <Message busy title="Loading buddy cover" />;
  if (error === 'not-found') {
    return <Message title="Buddy cover is not available here" body="This practice has not switched on its public buddy cover page, or the address is wrong. Ask your practice manager for the right link." />;
  }
  // Plain-language, cause-aware error with a next step. This page is read by
  // clinicians, so the headline stays non-technical; the raw detail stays
  // visible, small, for whoever investigates.
  const friendly = !error ? null
    : /not configured|SERVICE_ROLE/i.test(error)
      ? { head: 'This page cannot start because part of the site setup is incomplete', next: 'Ask your GPDash administrator to check the server key settings for this environment.' }
      : /too many|429/i.test(error)
        ? { head: 'Paused briefly: too many refreshes in a short time', next: 'Nothing to do. The page tries again by itself every couple of minutes.' }
        : /network/i.test(error)
          ? { head: 'No connection to GPDash right now', next: 'Check the internet connection on this device. The page keeps trying by itself.' }
          : { head: 'Buddy cover could not load', next: 'The page tries again by itself every couple of minutes. If this carries on, tell your GPDash administrator.' };
  // Nothing loaded yet: the error is the page. Once something has loaded,
  // a failed refresh keeps the last good cover on screen and says how old it is.
  if (friendly && !data) return <Message title={friendly.head} body={friendly.next} detail={error} onRetry={fetchData} retrying={refreshing} />;

  return <BuddyCoverView data={data} practiceName={practiceName || data?.practiceName} lastRefresh={lastRefresh} onRefresh={fetchData} refreshing={refreshing} stale={friendly ? { ...friendly, detail: error } : null} />;
}

// The page frame: one centred column, scaled up on a wall screen so it
// reads from across a room.
function Frame({ children }) {
  return (
    <div className="sl-page min-h-screen min-[1700px]:[zoom:1.3] min-[2400px]:[zoom:1.75]">
      <div style={{ maxWidth: 1120, margin: '0 auto', padding: 'clamp(14px, 3vw, 28px) clamp(12px, 3vw, 28px) 28px' }}>{children}</div>
    </div>
  );
}

function Message({ title, body, detail, busy = false, onRetry, retrying }) {
  return (
    <Frame>
      <div className="flex items-center justify-center" style={{ minHeight: '70vh' }}>
        <div className="sl-panel text-center" role={busy ? 'status' : detail ? 'alert' : undefined} aria-busy={busy || undefined} style={{ padding: '28px 24px', maxWidth: 460, width: '100%' }}>
          <h1 className="sl-title" style={{ fontSize: 20 }}>{title}</h1>
          {body && <p className="sl-d" style={{ margin: '8px 0 0', lineHeight: 1.5 }}>{body}</p>}
          {onRetry && <button type="button" className="sl-btn" style={{ marginTop: 16 }} onClick={onRetry} disabled={retrying}>{retrying ? 'Trying...' : 'Try again'}</button>}
          {detail && <p className="sl-d sl-m" style={{ margin: '14px 0 0', fontSize: 12, overflowWrap: 'anywhere' }}>Detail: {detail}</p>}
        </div>
      </div>
    </Frame>
  );
}

// Initials square, neutral: the public data carries no sites.
function Tag({ children }) {
  return <span className="sl-sq" style={{ width: 34, height: 34, background: 'var(--sl-mute-soft)', border: '1px solid var(--sl-line)', color: 'var(--g-text-soft)' }}>{children}</span>;
}
function Person({ c, strong = false, note = null }) {
  return (
    <span className="sl-r min-w-0" style={{ gap: 8 }}>
      <Tag>{c.initials || '??'}</Tag>
      <span className="min-w-0" style={{ lineHeight: 1.3 }}>
        <span style={{ fontWeight: strong ? 600 : 400, color: strong ? 'var(--g-text-max)' : 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{c.name}</span>
        {note && <span className="sl-chip sl-chip-tight" style={{ marginLeft: 6, fontSize: 12 }}>{note}</span>}
      </span>
    </span>
  );
}

function BuddyCoverView({ data, practiceName, lastRefresh, onRefresh, refreshing, stale }) {
  const realToday = useMemo(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }, []);
  const [viewDate, setViewDate] = useState(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; });
  const offset = Math.round((viewDate.getTime() - realToday.getTime()) / 86400000);
  const navigateDay = (dir) => { const d = new Date(viewDate); d.setDate(d.getDate() + dir); setViewDate(d); };
  const isViewingToday = offset === 0;

  const dateKey = toLocalIso(viewDate);
  const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][viewDate.getDay()];
  const dateDisplay = viewDate.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '');
  const shortDisplay = viewDate.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

  const clinicians = useMemo(() => ensureArray(data.clinicians), [data.clinicians]);
  const byId = useMemo(() => new Map(clinicians.map((c) => [String(c.id), c])), [clinicians]);
  const get = (id) => byId.get(String(id));

  const closedReason = data.closedDays?.[dateKey];
  const isClosed = closedReason !== undefined && closedReason !== null && closedReason !== false;
  const isWeekend = viewDate.getDay() === 0 || viewDate.getDay() === 6;
  const shut = isClosed || isWeekend;

  // Who is in and out comes from the stored cover for the day when there
  // is one: that is what the cover was built from, and the dashboard builds
  // it from EMIS. This page has no EMIS upload of its own, so working it
  // out again here could disagree with the cover shown beside it.
  const alloc = data.allocationHistory?.[dateKey] || null;
  const status = useMemo(() => {
    if (shut) return null;
    if (alloc && Array.isArray(alloc.presentIds)) return { present: alloc.presentIds, absent: alloc.absentIds || [], dayOff: alloc.dayOffIds || [] };
    return computeDayStatus(data, dateKey, dayName);
  }, [data, alloc, dateKey, dayName, shut]);

  const people = (ids) => ensureArray(ids).map(get).filter(Boolean);
  const present = status ? people(status.present) : [];
  const away = status ? people(status.absent) : [];
  const dayOff = status ? people(status.dayOff) : [];

  const allocations = alloc?.allocations || {};
  const dayOffAllocations = alloc?.dayOffAllocations || {};
  const generated = !!alloc && (Object.keys(allocations).length > 0 || Object.keys(dayOffAllocations).length > 0 || Array.isArray(alloc.presentIds));
  const grouped = generated ? groupAllocationsByCovering(allocations, dayOffAllocations, alloc.presentIds || []) : {};

  // One row per person who is covering someone, in the order the cover was built.
  const coverers = generated ? ensureArray(alloc.presentIds).map((id) => {
    const c = get(id); const t = grouped[id] || { absent: [], dayOff: [] };
    return c ? { c, file: people(t.absent), view: people(t.dayOff) } : null;
  }).filter((r) => r && (r.file.length > 0 || r.view.length > 0)) : [];
  const free = generated ? present.filter((c) => !coverers.some((r) => r.c.id === c.id)) : [];
  const uncovered = generated ? [...away.filter((c) => !allocations[c.id]), ...dayOff.filter((c) => !dayOffAllocations[c.id])] : [];

  const headline = shut
    ? { title: isClosed ? 'Closed.' : 'Weekend.', state: 'none' }
    : buddyHeadline({ absentIds: away.map((c) => c.id), dayOffIds: dayOff.map((c) => c.id), allocations, dayOffAllocations, generated, past: offset < 0 });
  const counts = status ? [`${present.length} in`, notInBreakdown(away.length, dayOff.length)].filter(Boolean).join(' \u00b7 ') : null;
  const cpd = (c) => (isCpdOn(data, c.id, dateKey) ? 'CPD' : null);

  const coverList = (list, kind) => (list.length === 0 ? <span className="sl-d">Nobody</span> : (
    <span className="flex flex-col" style={{ gap: 6 }}>
      {list.map((c) => <Person key={c.id} c={c} note={kind === 'view' ? cpd(c) : null} />)}
    </span>
  ));

  return (
    <Frame>
      <header className="flex items-end justify-between flex-wrap" style={{ gap: '12px 20px', marginBottom: 16 }}>
        <div className="min-w-0" style={{ flex: '1 1 300px' }}>
          {practiceName && <div className="sl-k" style={{ marginBottom: 4 }}>{practiceName}</div>}
          <h1 className="sl-h" data-headline={headline.state} style={{ fontSize: 'clamp(22px, 5.4vw, 28px)', fontWeight: 500, letterSpacing: '-0.01em', lineHeight: 1.15, color: 'var(--g-text-max)', margin: 0 }}>Buddy cover. {headline.title}</h1>
          <p className="sl-d" style={{ margin: '4px 0 0', lineHeight: 1.4 }}>{[dateDisplay, shut ? null : counts].filter(Boolean).join(' \u00b7 ')}</p>
        </div>
        <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
          <div className="sl-seg" role="group" aria-label="Day">
            <button type="button" aria-label="Previous day" title="Previous day" disabled={offset <= -WINDOW_DAYS} onClick={() => navigateDay(-1)} style={{ minWidth: 44, minHeight: 44, opacity: offset <= -WINDOW_DAYS ? 0.4 : 1 }}>&#9664;</button>
            <span className="sl-r" aria-live="polite" style={{ justifyContent: 'center', minWidth: 104, padding: '0 6px', fontWeight: 500, color: 'var(--g-text-hi)', whiteSpace: 'nowrap' }}>{isViewingToday ? 'Today' : shortDisplay}</span>
            <button type="button" aria-label="Next day" title="Next day" disabled={offset >= WINDOW_DAYS} onClick={() => navigateDay(1)} style={{ minWidth: 44, minHeight: 44, opacity: offset >= WINDOW_DAYS ? 0.4 : 1 }}>&#9654;</button>
          </div>
          {!isViewingToday && <button type="button" className="sl-btn" onClick={() => setViewDate(new Date(realToday))}>Back to today</button>}
          <button type="button" className="sl-btn" onClick={onRefresh} disabled={refreshing} title="This page also refreshes by itself every 2 minutes">{refreshing ? 'Refreshing...' : 'Refresh'}</button>
        </div>
      </header>

      <div className="flex flex-col" style={{ gap: 14 }}>
        {stale && (
          <section className="sl-panel" role="alert" style={{ padding: '12px 16px', borderColor: 'var(--sl-tight)' }}>
            <b style={{ fontWeight: 600, color: 'var(--sl-tight-fg)' }}>{stale.head}.</b>{' '}
            <span>Showing buddy cover as it was at {lastRefresh ? clock(lastRefresh) : 'the last refresh'}. {stale.next}</span>
            <span className="sl-d sl-m" style={{ display: 'block', fontSize: 12, marginTop: 4, overflowWrap: 'anywhere' }}>Detail: {stale.detail}</span>
          </section>
        )}

        {shut ? (
          <section className="sl-panel text-center" style={{ padding: '40px 20px' }}>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="var(--g-text-mid)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ margin: '0 auto 10px', display: 'block' }}>
              <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><path d="M9 22V12h6v10" />
            </svg>
            <h2 className="sl-title">Practice closed</h2>
            <p className="sl-d" style={{ margin: '4px 0 0' }}>{isClosed ? (typeof closedReason === 'string' && closedReason ? closedReason : 'Closed') : 'Weekend'}. No buddy cover is needed.</p>
          </section>
        ) : (
          <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 5fr) minmax(0, 3fr)', alignItems: 'start' }}>
            <section className="sl-panel" aria-labelledby="pb-cover">
              <div className="sl-head">
                <div className="min-w-0 flex items-baseline gap-x-3 flex-wrap">
                  <h2 id="pb-cover" className="sl-title">Who covers whose results</h2>
                  <span className="sl-d" style={{ fontSize: 13 }}>{dayName}</span>
                </div>
              </div>

              {!generated ? (
                <div style={{ padding: '18px 20px 20px' }}>
                  <div style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>{offset < 0 ? `No cover was recorded for ${dayName}.` : `Cover for ${isViewingToday ? 'today' : dayName} has not been worked out yet.`}</div>
                  {offset >= 0 && <p className="sl-d" style={{ margin: '6px 0 0', lineHeight: 1.5, maxWidth: '60ch' }}>It appears here as soon as the practice team has set who is in. This page checks every 2 minutes.</p>}
                </div>
              ) : away.length + dayOff.length === 0 ? (
                <div className="sl-d" style={{ padding: '18px 20px 20px' }}>Everyone is in, so nobody needs their results covered.</div>
              ) : (
                <>
                  {uncovered.length > 0 && (
                    <div role="alert" style={{ margin: '14px 20px 0', padding: '10px 12px', borderRadius: 10, background: 'var(--sl-short-soft)', color: 'var(--sl-short-fg)', lineHeight: 1.45 }}>
                      <b style={{ fontWeight: 600 }}>Nobody is covering {uncovered.map((c) => c.name).join(', ')}.</b> Tell the practice team.
                    </div>
                  )}
                  {/* Phone: one block per person covering. */}
                  <ul className="md:hidden" style={{ listStyle: 'none', margin: 0, padding: '2px 14px 6px' }}>
                    {coverers.map((r) => (
                      <li key={r.c.id} className="sl-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                        <Person c={r.c} strong />
                        {r.file.length > 0 && <div><div className="sl-k" style={{ color: 'var(--sl-short-fg)', marginBottom: 6 }}>File and action</div>{coverList(r.file, 'file')}</div>}
                        {r.view.length > 0 && <div><div className="sl-k" style={{ marginBottom: 6 }}>View only</div>{coverList(r.view, 'view')}</div>}
                      </li>
                    ))}
                  </ul>
                  <div className="hidden md:block" style={{ padding: '4px 20px 8px' }}>
                    <table className="sl-table">
                      <thead><tr>
                        <th scope="col" style={{ width: '34%' }}>Covering</th>
                        <th scope="col" style={{ width: '33%' }}><span style={{ color: 'var(--sl-short-fg)' }}>File and action</span></th>
                        <th scope="col" style={{ width: '33%' }}>View only</th>
                      </tr></thead>
                      <tbody>
                        {coverers.map((r) => (
                          <tr key={r.c.id}>
                            <th scope="row" style={{ verticalAlign: 'top' }}><Person c={r.c} strong /></th>
                            <td style={{ verticalAlign: 'top' }}>{coverList(r.file, 'file')}</td>
                            <td style={{ verticalAlign: 'top' }}>{coverList(r.view, 'view')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="sl-d" style={{ margin: 0, padding: '10px 20px 16px', borderTop: '1px solid var(--sl-line)', fontSize: 13, lineHeight: 1.5 }}>
                    <b style={{ fontWeight: 600, color: 'var(--g-text-soft)' }}>File and action:</b> the person is away, so deal with their results as your own.{' '}
                    <b style={{ fontWeight: 600, color: 'var(--g-text-soft)' }}>View only:</b> they are on a day off, so look for anything that cannot wait.
                  </p>
                </>
              )}
            </section>

            <section className="sl-panel" aria-labelledby="pb-att">
              <div className="sl-head">
                <h2 id="pb-att" className="sl-title">Attendance</h2>
                <span className="sl-d" style={{ fontSize: 13 }}>{counts}</span>
              </div>
              <div style={{ padding: '12px 16px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                {[
                  { key: 'away', label: 'Away', tone: 'short', list: away, none: 'Nobody is away.' },
                  { key: 'off', label: 'On a day off', tone: 'mute', list: dayOff, none: 'Nobody is on a day off.' },
                  { key: 'in', label: generated && free.length !== present.length ? 'In, nobody to cover' : 'In', tone: 'ok', list: generated ? free : present, none: generated && present.length ? 'Everyone who is in is covering someone.' : 'Nobody is in.' },
                ].map((g) => (
                  <div key={g.key}>
                    <div className="sl-r" style={{ gap: 8, marginBottom: 8 }}>
                      <span className={`sl-chip sl-chip-${g.tone}`} style={{ fontWeight: 600 }}>{g.label}</span>
                      <span className="sl-d" style={{ fontSize: 13 }}>{g.list.length}</span>
                    </div>
                    {g.list.length === 0 ? <div className="sl-d" style={{ fontSize: 13 }}>{g.none}</div> : (
                      <ul className="flex flex-col" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 6 }}>
                        {g.list.map((c) => <li key={c.id}><Person c={c} /></li>)}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        <footer className="sl-d text-center" style={{ fontSize: 13, paddingTop: 6, lineHeight: 1.6 }}>
          <span role="status">{lastRefresh ? `Updated ${clock(lastRefresh)}` : 'Not updated yet'}</span> &middot; refreshes every 2 minutes &middot; GPDash {APP_VERSION}
        </footer>
      </div>
    </Frame>
  );
}
