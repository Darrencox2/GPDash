'use client';
// Capacity planning, Clinicians: routine slots per clinician over the next
// 28 days. Everyone ranked by what they have free; pick one person for
// their next free slots, their weeks, and how they sit against the practice.
import { useState, useMemo } from 'react';
import { Sq, Stat, Chip, DateBlock } from '@/components/ui/slate';
import { getHuddleCapacity, getSiteColour, getCliniciansForDate } from '@/lib/huddle';
import { matchesStaffMember, toHuddleDateStr } from '@/lib/data';

export default function ClinicianCapacity({ data, huddleData, routineOverrides }) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const hs = useMemo(() => data?.huddleSettings || {}, [data?.huddleSettings]);
  const sites = useMemo(() => data?.roomAllocation?.sites || [], [data?.roomAllocation?.sites]);
  const siteCol = (name) => getSiteColour(name, sites);

  const ensureArray = (val) => { if (!val) return []; if (Array.isArray(val)) return val; return Object.values(val); };
  const clinicians = useMemo(() => ensureArray(data?.clinicians).filter(c => c.status !== 'left' && c.status !== 'administrative'), [data?.clinicians]);
  const selected = clinicians.find(c => c.id === selectedId);

  // Build 28 days of per-clinician routine data
  const clinicianData = useMemo(() => {
    if (!huddleData) return {};
    const result = {};
    const today = new Date(); today.setHours(0, 0, 0, 0);

    for (let i = 0; i < 28; i++) {
      const d = new Date(today); d.setDate(d.getDate() + i);
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      const dateStr = toHuddleDateStr(d);
      const cap = getHuddleCapacity(huddleData, dateStr, hs, routineOverrides);
      if (!cap) continue;

      const dayName = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
      const isoKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const weekNum = Math.floor(i / 7);
      const locMap = {};
      try {
        const locs = huddleData?.locationData?.[dateStr];
        if (locs) Object.entries(locs).forEach(([idx, locData]) => {
          const name = huddleData.clinicians[parseInt(idx)];
          if (name) {
            let maxLoc = null, maxCount = 0;
            Object.entries(locData).forEach(([loc, count]) => { if (count > maxCount) { maxLoc = loc; maxCount = count; } });
            if (maxLoc) locMap[name] = maxLoc;
          }
        });
      } catch { /* no location data for the day: slots are listed without a site */ }

      ['am', 'pm'].forEach(session => {
        (cap[session]?.byClinician || []).forEach(c => {
          const matched = clinicians.find(tc => matchesStaffMember(c.name, tc));
          if (!matched) return;
          if (!result[matched.id]) result[matched.id] = { days: [], weeks: [0, 0, 0, 0], weeksEmb: [0, 0, 0, 0], total: 0, totalEmb: 0, totalBooked: 0, nextSlots: [] };
          const entry = result[matched.id];

          if (c.available > 0 || c.embargoed > 0) {
            const loc = locMap[c.name] || null;
            // Find slot types for this clinician on this date/session
            let slotTypes = [];
            try {
              const stores = [huddleData.dateData, huddleData.embargoedData];
              stores.forEach(store => {
                const sd = store?.[dateStr]?.[session];
                if (!sd) return;
                Object.entries(sd).forEach(([idx, slots]) => {
                  if (huddleData.clinicians[parseInt(idx)] !== c.name) return;
                  Object.entries(slots).forEach(([st, count]) => {
                    if (count > 0 && routineOverrides && routineOverrides[st]) slotTypes.push(st);
                    else if (count > 0 && !routineOverrides) slotTypes.push(st);
                  });
                });
              });
            } catch { /* slot type unknown: listed as Routine */ }
            const topSlotType = slotTypes[0] || 'Routine';

            if (entry.nextSlots.length < 6) {
              if (c.available > 0) entry.nextSlots.push({ date: d, dayName, session, loc, slotType: topSlotType, type: 'available', count: c.available });
              if (c.embargoed > 0) entry.nextSlots.push({ date: d, dayName, session, loc, slotType: topSlotType, type: 'embargoed', count: c.embargoed });
            }
          }

          entry.total += c.available || 0;
          entry.totalEmb += c.embargoed || 0;
          entry.totalBooked += c.booked || 0;
          if (weekNum < 4) {
            entry.weeks[weekNum] += c.available || 0;
            entry.weeksEmb[weekNum] += c.embargoed || 0;
          }
        });
      });
    }
    return result;
  }, [huddleData, hs, routineOverrides, clinicians]);

  // Compute practice averages and rankings
  const comparison = useMemo(() => {
    const entries = clinicians
      .map(c => {
        const d = clinicianData[c.id];
        return d ? { id: c.id, initials: c.initials, name: c.name, total: d.total, totalEmb: d.totalEmb, totalBooked: d.totalBooked } : null;
      })
      .filter(c => c && (c.total > 0 || c.totalEmb > 0 || c.totalBooked > 0))
      .sort((a, b) => b.total - a.total);
    const avg = entries.length > 0 ? Math.round(entries.reduce((s, c) => s + c.total, 0) / entries.length) : 0;
    const max = entries.length > 0 ? Math.max(...entries.map(c => c.total)) : 1;
    return { entries, avg, max };
  }, [clinicians, clinicianData]);

  const filtered = search.length > 0 ? clinicians.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || (c.initials && c.initials.toLowerCase().includes(search.toLowerCase()))).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const showList = search.length > 0 && !selected && filtered.length > 0;

  const selectClinician = (c) => { setSelectedId(c.id); setSearch(''); };
  const clearSelection = () => { setSelectedId(null); setSearch(''); };

  const cd = selected ? clinicianData[selected.id] : null;
  const totalSlots = cd ? cd.total + cd.totalEmb + cd.totalBooked : 0;
  const bookingRate = totalSlots > 0 ? Math.round((cd.totalBooked / totalSlots) * 100) : 0;
  const rank = selected ? comparison.entries.findIndex(e => e.id === selected.id) + 1 : 0;
  // Derived from cd alone. Keying this on nextAvail/nextEmb would not memoise
  // anything — those are themselves fresh arrays on every render.
  const nextAll = useMemo(() => {
    if (!cd) return [];
    const avail = cd.nextSlots.filter(s => s.type === 'available').slice(0, 3);
    const emb = cd.nextSlots.filter(s => s.type === 'embargoed').slice(0, 3);
    return [...avail, ...emb].sort((a, b) => a.date - b.date).slice(0, 3);
  }, [cd]);

  // Weekly chart scale
  const weekMax = cd ? Math.max(...cd.weeks.map((w, i) => w + cd.weeksEmb[i]), 1) : 1;

  // Insight text
  const insight = useMemo(() => {
    if (!cd || !selected) return null;
    const parts = [];
    const diff = comparison.avg > 0 ? Math.round(((cd.total - comparison.avg) / comparison.avg) * 100) : 0;
    if (diff > 5) parts.push({ text: `${diff}% above average`, colour: 'var(--sl-ok-fg)' });
    else if (diff < -5) parts.push({ text: `${Math.abs(diff)}% below average`, colour: 'var(--sl-short-fg)' });
    else parts.push({ text: 'Near average', colour: 'var(--g-text-mid)' });

    parts.push({ text: `Booking rate ${bookingRate}%`, colour: bookingRate > 85 ? 'var(--sl-short-fg)' : bookingRate > 70 ? 'var(--sl-tight-fg)' : 'var(--sl-ok-fg)' });

    const minWeek = cd.weeks.indexOf(Math.min(...cd.weeks));
    if (cd.weeks[minWeek] < cd.total / 6) parts.push({ text: `Week ${minWeek + 1} has fewest slots`, colour: 'var(--sl-tight-fg)' });

    if (nextAll.length > 0) {
      const first = nextAll[0];
      const isToday = first.date.toDateString() === new Date().toDateString();
      const isTomorrow = (() => { const t = new Date(); t.setDate(t.getDate() + 1); return first.date.toDateString() === t.toDateString(); })();
      const when = isToday ? 'today' : isTomorrow ? 'tomorrow' : first.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
      parts.push({ text: `Next slot: ${when}`, colour: first.type === 'available' ? 'var(--sl-ok-fg)' : 'var(--sl-tight-fg)' });
    }
    return parts;
  }, [cd, selected, comparison, bookingRate, nextAll]);

  if (!huddleData) return null;

  const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
  const rateFg = bookingRate > 85 ? 'var(--sl-short-fg)' : bookingRate > 70 ? 'var(--sl-tight-fg)' : 'var(--sl-over-fg)';
  const siteOf = (c) => (c?.site ? siteCol(c.site) : null);
  const avgW = comparison.max > 0 ? (comparison.avg / comparison.max) * 100 : 0;

  // Everyone with routine slots in the window, most available first. It is
  // the page's resting state (pick a person from it) and, with someone
  // picked, the comparison that person is read against.
  const ranking = (
    <div>
      {comparison.entries.map((e, i) => {
        const isSel = e.id === selectedId;
        const above = e.total >= comparison.avg;
        const barW = comparison.max > 0 ? (e.total / comparison.max) * 100 : 0;
        const person = clinicians.find((c) => c.id === e.id);
        return (
          <button key={e.id} type="button" onClick={() => selectClinician(person)} aria-pressed={isSel} aria-label={`${e.name}: ${e.total} available, ${above ? 'at or above' : 'below'} the practice average. Open.`}
            className="sl-row w-full text-left" style={{ padding: '7px 8px', minHeight: 44, borderRadius: 8, background: isSel ? 'var(--accent-soft)' : 'transparent', cursor: 'pointer', color: 'var(--g-text-hi)', font: 'inherit', borderLeft: 0, borderRight: 0, borderTop: 0 }}>
            <span className="sl-d" style={{ width: 20, flex: 'none', fontSize: 12, textAlign: 'right' }}>{i + 1}</span>
            <Sq colour={siteOf(person)} size={30}>{e.initials}</Sq>
            <span className="truncate" style={{ flex: '0 1 170px', minWidth: 0 }}>{e.name}</span>
            <span style={{ flex: 1, minWidth: 40, height: 8, borderRadius: 4, background: 'var(--sl-track)', position: 'relative' }}>
              <span style={{ display: 'block', width: `${barW}%`, height: '100%', borderRadius: 4, background: above ? 'var(--sl-ok)' : 'var(--sl-tight)' }} />
              <span aria-hidden="true" style={{ position: 'absolute', top: -3, bottom: -3, width: 2, left: `${avgW}%`, background: 'var(--g-text-max)' }} />
            </span>
            <span style={{ width: 34, flex: 'none', textAlign: 'right', fontWeight: 600, color: above ? 'var(--sl-ok-fg)' : 'var(--sl-tight-fg)' }}>{e.total}</span>
          </button>
        );
      })}
      <div className="sl-d flex items-center flex-wrap" style={{ gap: '4px 14px', fontSize: 12, marginTop: 8 }}>
        <span className="sl-r" style={{ gap: 6 }}><span style={{ width: 2, height: 12, background: 'var(--g-text-max)' }} />Practice average ({comparison.avg})</span>
        <span className="sl-r" style={{ gap: 6 }}><span className="sl-tile sl-ok" style={{ width: 12, height: 12, borderRadius: 3 }} />At or above average</span>
        <span className="sl-r" style={{ gap: 6 }}><span className="sl-tile sl-tight" style={{ width: 12, height: 12, borderRadius: 3 }} />Below average</span>
      </div>
    </div>
  );

  return (
    <div style={{ padding: '14px 18px 18px' }}>
      {/* Search */}
      <div className="relative" style={{ zIndex: 20, maxWidth: 420, marginBottom: 14 }}>
        <input
          type="search" value={search} aria-label="Search for a clinician"
          onChange={e => { setSearch(e.target.value); setSelectedId(null); }}
          placeholder="Search for a clinician"
          style={{ width: '100%', minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }}
        />
        {showList && (
          <div className="absolute left-0 right-0 top-full mt-1 overflow-y-auto" style={{ maxHeight: 260, borderRadius: 12, background: 'var(--surface-solid)', border: '1px solid var(--sl-edge)', boxShadow: 'var(--sl-shadow)', zIndex: 50 }}>
            {filtered.map(c => {
              const d = clinicianData[c.id];
              return (
                <button key={c.id} type="button" onClick={() => selectClinician(c)} className="w-full text-left sl-row" style={{ padding: '8px 12px', minHeight: 44, background: 'none', cursor: 'pointer', color: 'var(--g-text-hi)', font: 'inherit', borderLeft: 0, borderRight: 0, borderTop: 0 }}>
                  <Sq colour={siteOf(c)} size={30}>{c.initials}</Sq>
                  <span style={{ flex: 1, minWidth: 0, lineHeight: 1.3 }}>
                    <span className="truncate" style={{ display: 'block' }}>{c.name}</span>
                    <span className="sl-d" style={{ fontSize: 12 }}>{c.role}</span>
                  </span>
                  {d && <span className="text-right" style={{ flex: 'none', lineHeight: 1.2 }}>
                    <span style={{ display: 'block', fontWeight: 600, color: 'var(--sl-ok-fg)' }}>{d.total}</span>
                    <span className="sl-d" style={{ fontSize: 12 }}>available</span>
                  </span>}
                </button>
              );
            })}
          </div>
        )}
        {search.length > 0 && !selected && filtered.length === 0 && <p className="sl-d" style={{ fontSize: 13, margin: '6px 0 0' }}>Nobody on the register matches that.</p>}
      </div>

      {!selected && (
        comparison.entries.length === 0
          ? <p className="sl-d" style={{ margin: 0 }}>No routine slots found for anyone on the register in the next 28 days. Search a clinician above to check one person.</p>
          : (
            <div>
              <h3 className="sl-k" style={{ marginBottom: 6 }}>Available routine slots, next 28 days</h3>
              {ranking}
            </div>
          )
      )}

      {selected && !cd && (
        <div className="sl-in sl-sb" style={{ padding: '12px 14px', flexWrap: 'wrap' }}>
          <span><strong style={{ color: 'var(--g-text-max)' }}>{selected.title ? `${selected.title} ${selected.name}` : selected.name}</strong> <span className="sl-d">has no routine slots on the export in the next 28 days.</span></span>
          <button type="button" onClick={clearSelection} className="sl-btn sl-btn-sm">Back to everyone</button>
        </div>
      )}

      {selected && cd && (
        <div className="flex flex-col" style={{ gap: 14 }}>
          <div className="sl-r" style={{ gap: 12, flexWrap: 'wrap' }}>
            <Sq colour={siteOf(selected)} size={44}>{selected.initials}</Sq>
            <div style={{ flex: '1 1 180px', minWidth: 0 }}>
              <div className="sl-h" style={{ fontSize: 20, fontWeight: 500, color: 'var(--g-text-max)', lineHeight: 1.2 }}>{selected.title ? `${selected.title} ${selected.name}` : selected.name}</div>
              <div className="sl-d" style={{ fontSize: 13 }}>{selected.role}{selected.sessions ? ` · ${selected.sessions} ${selected.sessions === 1 ? 'session' : 'sessions'} a week` : ''}</div>
            </div>
            <button type="button" onClick={clearSelection} className="sl-btn">Back to everyone</button>
          </div>

          {insight && (
            <div className="flex flex-wrap" style={{ gap: 6 }}>
              {insight.map((p, i) => (
                <span key={i} className="sl-chip sl-chip-mute" style={{ color: p.colour }}>{p.text}</span>
              ))}
            </div>
          )}

          <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: 10 }}>
            <Stat label="Available" value={cd.total} tone="ok" sub="routine slots, 28 days" />
            <Stat label="Embargoed" value={cd.totalEmb} tone="tight" sub="routine slots, 28 days" />
            <div className="sl-in" style={{ padding: '14px 16px' }}>
              <div className="sl-d" style={{ fontSize: 13 }}>Booking rate</div>
              <div className="sl-h" style={{ fontSize: 26, fontWeight: 500, lineHeight: 1.2, marginTop: 2, color: rateFg }}>{bookingRate}%</div>
              <div className="sl-d" style={{ fontSize: 13, marginTop: 1 }}>{cd.totalBooked} of {totalSlots} filled</div>
            </div>
          </div>

          <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 14 }}>
            <section>
              <h3 className="sl-k" style={{ marginBottom: 6 }}>Next available routine slots</h3>
              {nextAll.length === 0 && <p className="sl-d" style={{ margin: 0, padding: '10px 0' }}>No free or embargoed routine slots in the next 28 days.</p>}
              {nextAll.map((slot, i) => (
                <div key={i} className="sl-row" style={{ padding: '9px 0' }}>
                  <DateBlock day={slot.date.getDate()} month={slot.date.toLocaleDateString('en-GB', { month: 'short' })} size={44} />
                  <span style={{ flex: 1, minWidth: 0, lineHeight: 1.35 }}>
                    <span style={{ display: 'block', color: 'var(--g-text-max)' }}>{slot.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                    <span className="sl-d" style={{ fontSize: 13 }}>{slot.slotType} · {slot.session.toUpperCase()}{slot.loc ? ` · ${slot.loc}` : ''}</span>
                  </span>
                  <Chip tone={slot.type === 'available' ? 'ok' : 'tight'}>{slot.count} {slot.type === 'available' ? 'available' : 'embargoed'}</Chip>
                </div>
              ))}

              <h3 className="sl-k" style={{ margin: '16px 0 6px' }}>Weekly availability</h3>
              <div className="sl-in" style={{ padding: '12px 14px' }}>
                <div className="flex items-end" style={{ gap: 10, height: 96 }}>
                  {cd.weeks.map((avail, i) => {
                    const emb = cd.weeksEmb[i];
                    const total = avail + emb;
                    const h = weekMax > 0 ? (total / weekMax) * 100 : 0;
                    return (
                      <div key={i} className="flex flex-col items-center" style={{ flex: 1, height: '100%' }} title={`Week ${i + 1}: ${avail} available, ${emb} embargoed`}>
                        <span style={{ fontSize: 12, color: 'var(--g-text-soft)' }}>{total}</span>
                        <div className="flex flex-col justify-end" style={{ flex: 1, width: '100%', maxWidth: 56 }}>
                          <div style={{ height: `${h}%`, minHeight: total > 0 ? 3 : 0, borderRadius: 6, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                            {emb > 0 && <div style={{ flex: emb, background: 'var(--sl-tight)' }} />}
                            {avail > 0 && <div style={{ flex: avail, background: 'var(--sl-ok)' }} />}
                          </div>
                        </div>
                        <span className="sl-d" style={{ fontSize: 12, marginTop: 4 }}>Wk {i + 1}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="sl-d flex justify-center" style={{ gap: 14, fontSize: 12, marginTop: 8 }}>
                  <span className="sl-r" style={{ gap: 6 }}><span className="sl-tile sl-ok" style={{ width: 12, height: 12, borderRadius: 3 }} />Available</span>
                  <span className="sl-r" style={{ gap: 6 }}><span className="sl-tile sl-tight" style={{ width: 12, height: 12, borderRadius: 3 }} />Embargoed</span>
                </div>
              </div>
            </section>

            <section>
              <h3 className="sl-k" style={{ marginBottom: 6 }}>Compared to practice</h3>
              {rank > 0 && (
                <p style={{ margin: '0 0 8px' }}>
                  Ranked <span className="sl-h" style={{ fontSize: 20, fontWeight: 500, color: 'var(--sl-ok-fg)' }}>{ordinal(rank)}</span>{' '}
                  <span className="sl-d">of {comparison.entries.length} clinicians by routine availability</span>
                </p>
              )}
              {ranking}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
