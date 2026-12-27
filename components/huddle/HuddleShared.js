'use client';
// The capacity charts and the slot panels they open, shared by the Today
// overview: the bar strip on each capacity card, the day-by-day routine
// chart, and the two side panels (a day's clinicians, one clinician's slots).
import { useState, useMemo } from 'react';
import { getHuddleCapacity, getNDayAvailability, parseHuddleDateStr, getSlotRowsForClinicianDate } from '@/lib/huddle';
import { matchesStaffMember } from '@/lib/data';
import { Chip } from '@/components/ui/slate';
import SidePanel from './SidePanel';

// The capacity-card palette. The key is what a card stores; the hex is the
// colour of its available bars.
export const ACCENT_BAR_COLOURS = {
  violet: '#8b5cf6', sky: '#0ea5e9', rose: '#f43f5e', indigo: '#6366f1',
  amber: '#f59e0b', lime: '#84cc16', fuchsia: '#d946ef', cyan: '#06b6d4',
  emerald: '#10b981', teal: '#14b8a6',
};

// A card colour as text: pulled towards the page ink so it stays readable
// on a white card as well as a dark one.
const inkOf = (colour) => `color-mix(in srgb, ${colour} 55%, var(--g-text-max))`;
const EMB = 'var(--sl-tight)';
// Booked is hatched as well as red, so it does not rest on colour alone.
const BOOKED = 'repeating-linear-gradient(55deg, transparent, transparent 2px, rgba(255,255,255,0.45) 2px, rgba(255,255,255,0.45) 3px), var(--sl-short)';
const NODATA = 'var(--sl-track)';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const niceDateOf = (dateStr, opts) => {
  try { return parseHuddleDateStr(dateStr).toLocaleDateString('en-GB', opts); } catch { return dateStr; }
};
const LONG = { weekday: 'long', day: 'numeric', month: 'long' };

function Legend({ available }) {
  const item = (fill, name) => (
    <span className="sl-r" style={{ gap: 6 }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: fill, flex: 'none' }} />{name}</span>
  );
  return (
    <div className="sl-r sl-d" style={{ flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--sl-line)' }}>
      {item(available, 'Available')}{item(EMB, 'Embargoed')}{item(BOOKED, 'Booked')}
    </div>
  );
}

// The small card that follows the pointer or the keyboard along a chart.
// `edge` keeps it inside the chart at either end.
function BarTip({ title, avail, emb, book, total, edge }) {
  const pos = edge === 'start' ? { left: 0 } : edge === 'end' ? { right: 0 } : { left: '50%', transform: 'translateX(-50%)' };
  const line = (name, n, colour) => (
    <div className="sl-sb" style={{ gap: 14 }}><span className="sl-d">{name}</span><b style={{ color: colour }}>{n}</b></div>
  );
  return (
    <div role="presentation" className="sl-in" style={{ position: 'absolute', bottom: '100%', marginBottom: 6, zIndex: 20, padding: '8px 12px', minWidth: 132, whiteSpace: 'nowrap', pointerEvents: 'none', fontSize: 13, textAlign: 'left', boxShadow: '0 12px 28px -12px rgba(0,0,0,0.55)', ...pos }}>
      <div style={{ fontWeight: 600, color: 'var(--g-text-max)', marginBottom: 3 }}>{title}</div>
      {line('Available', avail, 'var(--g-text-max)')}
      {emb > 0 && line('Embargoed', emb, 'var(--sl-tight-fg)')}
      {book > 0 && line('Booked', book, 'var(--sl-short-fg)')}
      {total != null && <div className="sl-sb" style={{ gap: 14, marginTop: 3, paddingTop: 3, borderTop: '1px solid var(--sl-line)' }}><span className="sl-d">Total</span><b style={{ color: 'var(--g-text-max)' }}>{total}</b></div>}
    </div>
  );
}

const barButton = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', position: 'relative', minWidth: 0, padding: 0, border: 0, background: 'none', color: 'inherit', font: 'inherit' };

// ── A day's capacity: who has what ───────────────────────────────
// Opens from a bar on any capacity chart. A clinician row opens that
// clinician's slots for the day; Back returns here, Close closes both.
export function CapacityDayPanel({ dateStr, huddleData, huddleSettings, overrides, teamClinicians, onClose, accent = 'var(--accent-2)' }) {
  const [drillClinician, setDrillClinician] = useState(null);

  if (!dateStr || !huddleData) return null;
  const cap = getHuddleCapacity(huddleData, dateStr, huddleSettings, overrides);

  // Morning and afternoon rows merged into one row per clinician.
  const merged = {};
  [...cap.am.byClinician, ...cap.pm.byClinician].forEach(c => {
    if (!merged[c.name]) merged[c.name] = { name: c.name, available: 0, embargoed: 0, booked: 0 };
    merged[c.name].available += c.available || 0;
    merged[c.name].embargoed += c.embargoed || 0;
    merged[c.name].booked += c.booked || 0;
  });
  const allClinicians = Object.values(merged).sort((a, b) =>
    (b.available + b.embargoed + b.booked) - (a.available + a.embargoed + a.booked)
  );

  const totalAvail = allClinicians.reduce((s, c) => s + c.available, 0);
  const totalEmb = allClinicians.reduce((s, c) => s + c.embargoed, 0);
  const totalBooked = allClinicians.reduce((s, c) => s + c.booked, 0);
  const slotTypes = cap.bySlotType.filter(s => (s.total || 0) + (s.totalEmb || 0) + (s.totalBook || 0) > 0);

  const stat = (label, n, colour) => (
    <div className="sl-in" style={{ padding: '8px 10px', textAlign: 'center', lineHeight: 1.25 }}>
      <div className="sl-d" style={{ fontSize: 12 }}>{label}</div>
      <div className="sl-h" style={{ fontSize: 22, fontWeight: 500, color: colour }}>{n}</div>
    </div>
  );
  const num = { width: 44, textAlign: 'right', flex: 'none' };

  return (
    <>
      <SidePanel open={!drillClinician} onClose={onClose} title={niceDateOf(dateStr, LONG)}
        subtitle={`${totalAvail + totalEmb} available · ${totalBooked} booked`} accent={accent} width="md">
        <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, padding: '14px 20px' }}>
          {stat('Available', totalAvail, 'var(--g-text-max)')}
          {stat('Embargoed', totalEmb, 'var(--sl-tight-fg)')}
          {stat('Booked', totalBooked, 'var(--sl-short-fg)')}
        </div>

        <div style={{ padding: '0 20px 14px' }}>
          <div className="sl-r sl-k" style={{ gap: 8, padding: '0 12px 6px' }}>
            <span style={{ flex: 1 }}>Clinician</span>
            <span style={num} title="Available">Avail</span>
            <span style={num} title="Embargoed">Emb</span>
            <span style={num} title="Booked">Bkd</span>
          </div>
          {allClinicians.length === 0 && <p className="sl-d" style={{ margin: 0, padding: '18px 12px', textAlign: 'center' }}>Nobody has slots of these types on this day.</p>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {allClinicians.map((c) => {
              const matched = (teamClinicians || []).find(tc => matchesStaffMember(c.name, tc));
              const displayName = `${matched?.title ? `${matched.title} ` : ''}${matched?.name || c.name}`;
              return (
                <button key={c.name} type="button" onClick={() => setDrillClinician(c.name)}
                  aria-label={`${displayName}: ${c.available} available, ${c.embargoed} embargoed, ${c.booked} booked. Open their slots.`}
                  className="sl-in sl-r text-left" style={{ gap: 8, padding: '8px 12px', minHeight: 48, width: '100%', cursor: 'pointer', color: 'inherit', font: 'inherit' }}>
                  <span style={{ flex: 1, minWidth: 0, lineHeight: 1.3 }}>
                    <span className="truncate" style={{ display: 'block', fontWeight: 600, color: 'var(--g-text-max)' }}>{displayName}</span>
                    {matched?.role && <span className="sl-d truncate" style={{ display: 'block', fontSize: 13 }}>{matched.role}</span>}
                  </span>
                  <b style={{ ...num, color: 'var(--g-text-max)' }}>{c.available}</b>
                  <b style={{ ...num, color: 'var(--sl-tight-fg)' }}>{c.embargoed}</b>
                  <b style={{ ...num, color: 'var(--sl-short-fg)' }}>{c.booked}</b>
                </button>
              );
            })}
          </div>
        </div>

        {slotTypes.length > 0 && (
          <div style={{ padding: '14px 20px', borderTop: '1px solid var(--sl-line)' }}>
            <div className="sl-sb sl-k" style={{ marginBottom: 6 }}><span>By slot type</span><span>Available · booked</span></div>
            {slotTypes.map((s) => (
              <div key={s.name} className="sl-sb" style={{ padding: '5px 0', fontSize: 13 }}>
                <span className="sl-d truncate" title={s.name} style={{ minWidth: 0 }}>{s.name}</span>
                <span style={{ flex: 'none' }}><b style={{ color: 'var(--g-text-max)' }}>{(s.total || 0) + (s.totalEmb || 0)}</b><span className="sl-d"> · {s.totalBook || 0}</span></span>
              </div>
            ))}
          </div>
        )}
      </SidePanel>

      {drillClinician && (
        <ClinicianDayPanel
          clinicianName={drillClinician}
          dateStr={dateStr}
          huddleData={huddleData}
          huddleSettings={huddleSettings}
          overrides={overrides}
          teamClinicians={teamClinicians}
          onBack={() => setDrillClinician(null)}
          onClose={() => { setDrillClinician(null); onClose?.(); }}
          accent={accent}
        />
      )}
    </>
  );
}

// ── The bar strip on a capacity card ─────────────────────────────
// One bar a day for the card's period (7, 14, 21 or 28 days): available in
// the card's colour, then embargoed, then booked. A bar opens that day.
export function SevenDayStrip({ huddleData, huddleSettings, overrides, accent = 'teal', teamClinicians, hasFilter = true, days: dayCount = 14 }) {
  const days = useMemo(() => getNDayAvailability(huddleData, huddleSettings, dayCount, overrides), [huddleData, huddleSettings, overrides, dayCount]);
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [selectedDay, setSelectedDay] = useState(null);
  if (!hasFilter) return (
    <div style={{ padding: '32px 24px', textAlign: 'center' }}>
      <h3 className="sl-title" style={{ fontSize: 16, marginBottom: 4 }}>No slot types chosen yet</h3>
      <p className="sl-d" style={{ margin: 0 }}>Open the settings cog above and tick the slot types this card should count.</p>
    </div>
  );
  const maxVal = Math.max(...days.map(d => (d.available || 0) + (d.embargoed || 0) + (d.booked || 0)), 1);
  const availColour = ACCENT_BAR_COLOURS[accent] || ACCENT_BAR_COLOURS.emerald;
  const totals = days.reduce((acc, d) => ({ avail: acc.avail + (d.available || 0), emb: acc.emb + (d.embargoed || 0), book: acc.book + (d.booked || 0) }), { avail: 0, emb: 0, book: 0 });
  // Past a fortnight the per-day figures would only be noise; the totals
  // above and the card that follows the pointer carry them instead.
  const showCounts = dayCount <= 14;

  return (
    <div style={{ padding: '14px 16px 14px' }}>
      <div className="sl-sb" style={{ alignItems: 'baseline', marginBottom: 12, flexWrap: 'wrap', gap: '0 10px' }}>
        <span>
          <span className="sl-h" style={{ fontSize: 26, fontWeight: 500, color: inkOf(availColour) }}>{totals.avail + totals.emb}</span>
          <span className="sl-d" style={{ fontSize: 13 }}> available{totals.emb > 0 ? ` (${totals.emb} embargoed)` : ''} · {totals.book} booked</span>
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', height: 126, gap: dayCount > 14 ? 2 : 5 }}>
        {days.map((d, i) => {
          const isToday = i === 0;
          const hasData = d.available !== null;
          const avail = d.available || 0, emb = d.embargoed || 0, book = d.booked || 0;
          const total = avail + emb + book;
          const open = hasData && total > 0;
          const isHovered = hoveredIdx === i;
          // Mondays anchor a long range; a short one names every day.
          const showDayLabel = dayCount <= 14 || d.dayName === 'Mon' || isToday;
          const full = niceDateOf(d.date, { weekday: 'short', day: 'numeric', month: 'short' });
          return (
            <button key={d.date} type="button" disabled={!open} onClick={() => setSelectedDay(d.date)}
              onMouseEnter={() => setHoveredIdx(i)} onMouseLeave={() => setHoveredIdx(null)} onFocus={() => setHoveredIdx(i)} onBlur={() => setHoveredIdx(null)}
              aria-label={open ? `${full}: ${avail + emb} available, ${book} booked. Open the day.` : `${full}: ${d.isWeekend ? 'weekend' : 'no appointments'}`}
              style={{ ...barButton, flex: 1, gap: 2, cursor: open ? 'pointer' : 'default' }}>
              {showCounts && open && (
                <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.2, whiteSpace: 'nowrap', color: isToday || isHovered ? 'var(--g-text-max)' : 'var(--g-text-soft)' }}>
                  {avail + emb}<span className={dayCount > 7 ? 'hidden sm:inline' : undefined} style={{ color: 'var(--sl-short-fg)', fontWeight: 500, fontSize: 11 }}>+{book}</span>
                </span>
              )}
              <span aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', width: '100%', flex: 'none', height: open ? Math.max(8, Math.round((total / maxVal) * 72)) : 4, borderRadius: '5px 5px 2px 2px', overflow: 'hidden', background: open ? undefined : NODATA, outline: isToday || isHovered ? `2px solid ${isHovered ? 'var(--g-text-max)' : availColour}` : 'none', outlineOffset: 1 }}>
                {open && <>
                  {avail > 0 && <span style={{ flex: avail, background: availColour }} />}
                  {emb > 0 && <span style={{ flex: emb, background: EMB }} />}
                  {book > 0 && <span style={{ flex: book, background: BOOKED }} />}
                </>}
              </span>
              <span style={{ height: 30, marginTop: 3, textAlign: 'center', whiteSpace: 'nowrap', lineHeight: 1.2, fontSize: 12, color: isToday ? 'var(--g-text-max)' : 'var(--g-text-mid)', fontWeight: isToday ? 700 : 400 }}>
                {showDayLabel && (dayCount <= 14
                  ? <><span style={{ display: 'block' }}>{d.dayName?.charAt(0)}</span><span style={{ display: 'block' }}>{d.dayNum}</span></>
                  : <span style={{ display: 'block' }}>{isToday ? 'Today' : `${d.dayNum} ${d.monthShort || ''}`}</span>)}
              </span>
              {isHovered && open && <BarTip title={full} avail={avail} emb={emb} book={book} edge={i < 3 ? 'start' : i > days.length - 4 ? 'end' : 'mid'} />}
            </button>
          );
        })}
      </div>
      <Legend available={availColour} />
      {selectedDay && <CapacityDayPanel dateStr={selectedDay} huddleData={huddleData} huddleSettings={huddleSettings} overrides={overrides} teamClinicians={teamClinicians} onClose={() => setSelectedDay(null)} accent={availColour} />}
    </div>
  );
}

// ── One clinician's slots for a day ──────────────────────────────
// Opens from a clinician anywhere on Today (the duty doctor, Who's in, a
// day's capacity). EMIS row times are session buckets ("Before 12:59",
// "After or At 13:00"), not clocks, so the rows are grouped by session and
// carry no time. Data parsed before per-slot rows existed falls back to the
// session counts.
const STATUS = {
  available: { tone: 'ok', label: 'Available', rank: 0 },
  embargoed: { tone: 'tight', label: 'Embargoed', rank: 1 },
  booked: { tone: 'short', label: 'Booked', rank: 2 },
  blocked: { tone: 'mute', label: 'Blocked', rank: 3 },
};
const sessionOf = (timeStr) => {
  if (!timeStr) return 'am';
  const t = timeStr.toLowerCase();
  if (t.includes('before')) return 'am';
  if (t.includes('after')) return 'pm';
  const m = timeStr.match(/(\d{1,2}):/);
  if (m) return parseInt(m[1], 10) >= 13 ? 'pm' : 'am';
  return 'am';
};
// What can be booked first, then what is coming free, then what is taken.
const sortRows = (rows) => rows.slice().sort((a, b) => {
  const rA = STATUS[a.status]?.rank ?? 9, rB = STATUS[b.status]?.rank ?? 9;
  if (rA !== rB) return rA - rB;
  return (a.slotType || '').localeCompare(b.slotType || '');
});
const sectionStyle = { padding: '14px 20px', borderBottom: '1px solid var(--sl-line)' };

function SlotSession({ label, rows }) {
  if (rows.length === 0) return null;
  return (
    <div style={sectionStyle}>
      <div className="sl-sb" style={{ marginBottom: 8 }}>
        <span className="sl-k">{label}</span>
        <span className="sl-d" style={{ fontSize: 13 }}>{plural(rows.reduce((s, r) => s + r.count, 0), 'slot', 'slots')}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {rows.map((row, i) => {
          const st = STATUS[row.status] || STATUS.available;
          return (
            <div key={i} className="sl-in sl-r" style={{ gap: 8, padding: '7px 12px', fontSize: 13 }}>
              <span className="truncate" title={row.slotType} style={{ flex: 1, minWidth: 0, color: 'var(--g-text-hi)' }}>{row.slotType}</span>
              {row.count > 1 && <span className="sl-d" style={{ flex: 'none' }}>×{row.count}</span>}
              <Chip tone={st.tone} style={{ fontSize: 12, padding: '0 7px', flex: 'none' }}>{st.label}</Chip>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SessionCounts({ label, row }) {
  if (!row) return null;
  const t = (row.available || 0) + (row.embargoed || 0) + (row.booked || 0);
  if (t === 0) return null;
  const cell = (name, n, colour) => (
    <div className="sl-in" style={{ padding: '6px 8px', textAlign: 'center', lineHeight: 1.25 }}>
      <div className="sl-d" style={{ fontSize: 12 }}>{name}</div>
      <b style={{ fontSize: 16, color: colour }}>{n}</b>
    </div>
  );
  return (
    <div style={sectionStyle}>
      <div className="sl-sb" style={{ marginBottom: 8 }}><span className="sl-k">{label}</span><span className="sl-d" style={{ fontSize: 13 }}>{plural(t, 'slot', 'slots')}</span></div>
      <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {cell('Available', row.available || 0, 'var(--g-text-max)')}
        {cell('Embargoed', row.embargoed || 0, 'var(--sl-tight-fg)')}
        {cell('Booked', row.booked || 0, 'var(--sl-short-fg)')}
      </div>
    </div>
  );
}

export function ClinicianDayPanel({ clinicianName, dateStr, huddleData, huddleSettings, overrides, teamClinicians, onClose, onBack, accent = 'var(--accent-2)' }) {
  if (!clinicianName || !dateStr || !huddleData) return null;
  const cap = getHuddleCapacity(huddleData, dateStr, huddleSettings, overrides);

  const amRow = cap.am.byClinician.find(c => c.name === clinicianName) || null;
  const pmRow = cap.pm.byClinician.find(c => c.name === clinicianName) || null;
  const totalAvail = (amRow?.available || 0) + (pmRow?.available || 0);
  const totalEmb = (amRow?.embargoed || 0) + (pmRow?.embargoed || 0);
  const totalBooked = (amRow?.booked || 0) + (pmRow?.booked || 0);

  const matched = (teamClinicians || []).find(tc => matchesStaffMember(clinicianName, tc));
  const displayName = matched?.name || clinicianName;

  const slotRows = getSlotRowsForClinicianDate(huddleData, dateStr, clinicianName);
  const hasRows = slotRows.length > 0;
  // The same shape of filter the rest of the page uses: { [slotType]: bool }.
  // With none, or with nothing ticked, every row is shown.
  const filtered = overrides && Object.values(overrides).some(Boolean);
  const filteredRows = filtered ? slotRows.filter(r => overrides[r.slotType]) : slotRows;
  const amRows = sortRows(filteredRows.filter(r => sessionOf(r.time) === 'am'));
  const pmRows = sortRows(filteredRows.filter(r => sessionOf(r.time) === 'pm'));

  return (
    <SidePanel open onClose={onClose} onBack={onBack} title={`${matched?.title ? `${matched.title} ` : ''}${displayName}`}
      subtitle={[niceDateOf(dateStr, LONG), matched?.role].filter(Boolean).join(' · ')} accent={accent} width="md">
      <div className="sl-sb" style={{ ...sectionStyle, alignItems: 'baseline' }}>
        <span>
          <span className="sl-h" style={{ fontSize: 30, fontWeight: 500, color: 'var(--g-text-max)' }}>{totalAvail + totalEmb}</span>
          <span className="sl-d"> available{totalEmb > 0 ? ` (${totalEmb} embargoed)` : ''}</span>
        </span>
        <span className="sl-d">{totalBooked} booked</span>
      </div>
      {filtered && <p className="sl-d" style={{ margin: 0, padding: '8px 20px', fontSize: 13, borderBottom: '1px solid var(--sl-line)' }}>Only the slot types in the filter you came from are shown.</p>}

      {hasRows ? (
        filteredRows.length === 0 ? (
          <p className="sl-d" style={{ margin: 0, padding: '32px 20px', textAlign: 'center' }}>None of this clinician&apos;s slots on this day are of the slot types in the filter.</p>
        ) : (
          <>
            <SlotSession label="Morning" rows={amRows} />
            <SlotSession label="Afternoon" rows={pmRows} />
          </>
        )
      ) : (
        <>
          <SessionCounts label="Morning" row={amRow} />
          <SessionCounts label="Afternoon" row={pmRow} />
          {(amRow || pmRow)
            ? <p className="sl-d" style={{ margin: 0, padding: '12px 20px', fontSize: 13 }}>Each slot is listed here after the next EMIS export is uploaded.</p>
            : <p className="sl-d" style={{ margin: 0, padding: '32px 20px', textAlign: 'center' }}>No slots for this clinician on this day.</p>}
        </>
      )}
    </SidePanel>
  );
}

// ── Routine capacity, day by day ─────────────────────────────────
// The next 28 days, weekends drawn as narrow gaps, with a marker at 3, 7,
// 14 and 21 days out. A bar opens that day.
export function TwentyEightDayChart({ huddleData, huddleSettings, overrides, teamClinicians }) {
  const days = useMemo(() => getNDayAvailability(huddleData, huddleSettings, 28, overrides), [huddleData, huddleSettings, overrides]);
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [selectedDay, setSelectedDay] = useState(null);
  const maxVal = Math.max(...days.map(d => (d.available || 0) + (d.embargoed || 0) + (d.booked || 0)), 1);
  const totalAvail = days.reduce((sum, d) => sum + (d.available || 0), 0);
  const totalEmb = days.reduce((sum, d) => sum + (d.embargoed || 0), 0);
  const totalBooked = days.reduce((sum, d) => sum + (d.booked || 0), 0);
  const THRESHOLDS = [3, 7, 14, 21];
  const flexOf = (d) => (d.isWeekend ? 0.3 : 1);
  const totalFlex = days.reduce((s, d) => s + flexOf(d), 0) || 1;

  return (
    <div style={{ padding: '4px 16px 16px' }}>
      <div className="sl-sb sl-d" style={{ fontSize: 13, flexWrap: 'wrap', gap: '2px 12px', marginBottom: 24 }}>
        <span>Each bar is a working day. Select one to see who has the slots.</span>
        <span><b style={{ color: 'var(--g-text-max)' }}>{totalAvail}</b> available{totalEmb > 0 && <> · <b style={{ color: 'var(--sl-tight-fg)' }}>{totalEmb}</b> embargoed</>} · <b style={{ color: 'var(--sl-short-fg)' }}>{totalBooked}</b> booked</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1, height: 140, position: 'relative' }}>
        {THRESHOLDS.map((t) => {
          if (t >= days.length) return null;
          const pct = (days.slice(0, t).reduce((s, d) => s + flexOf(d), 0) / totalFlex) * 100;
          return (
            <div key={t} aria-hidden="true" style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct}%`, pointerEvents: 'none', zIndex: 1 }}>
              <div style={{ position: 'absolute', top: 0, bottom: 0, width: 1, background: 'var(--sl-btn-bd)' }} />
              <div className="sl-d" style={{ position: 'absolute', top: -18, left: 0, transform: 'translateX(-50%)', fontSize: 12, whiteSpace: 'nowrap' }}>{t}d</div>
            </div>
          );
        })}
        {days.map((d, i) => {
          if (d.isWeekend) return <div key={d.date} style={{ flex: 0.3 }} />;
          const isToday = i === 0;
          const hasData = d.available !== null;
          const avail = d.available || 0, emb = d.embargoed || 0, book = d.booked || 0;
          const total = avail + emb + book;
          const open = hasData && total > 0;
          const isHovered = hoveredIdx === i;
          const full = niceDateOf(d.date, { weekday: 'short', day: 'numeric', month: 'short' });
          return (
            <button key={d.date} type="button" disabled={!open} onClick={() => setSelectedDay(d.date)}
              onMouseEnter={() => setHoveredIdx(i)} onMouseLeave={() => setHoveredIdx(null)} onFocus={() => setHoveredIdx(i)} onBlur={() => setHoveredIdx(null)}
              aria-label={open ? `${full}: ${avail} available, ${emb} embargoed, ${book} booked. Open the day.` : `${full}: no appointments`}
              style={{ ...barButton, flex: 1, cursor: open ? 'pointer' : 'default', zIndex: isHovered ? 3 : 2 }}>
              {open && (
                <span className="hidden md:block" style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.2, whiteSpace: 'nowrap', color: isToday || isHovered ? 'var(--g-text-max)' : 'var(--g-text-soft)' }}>{avail + emb}</span>
              )}
              <span aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', width: '100%', flex: 'none', height: open ? Math.max(6, Math.round((total / maxVal) * 118)) : 4, borderRadius: '4px 4px 1px 1px', overflow: 'hidden', background: open ? undefined : NODATA, outline: isToday || isHovered ? '2px solid var(--g-text-max)' : 'none', outlineOffset: 1 }}>
                {open && <>
                  {avail > 0 && <span style={{ flex: avail, background: 'var(--sl-ok)' }} />}
                  {emb > 0 && <span style={{ flex: emb, background: EMB }} />}
                  {book > 0 && <span style={{ flex: book, background: BOOKED }} />}
                </>}
              </span>
              {isHovered && open && <BarTip title={full} avail={avail} emb={emb} book={book} total={total} edge={i < 5 ? 'start' : i > days.length - 6 ? 'end' : 'mid'} />}
            </button>
          );
        })}
      </div>
      <div aria-hidden="true" style={{ display: 'flex', gap: 1, marginTop: 5 }}>
        {days.map((d, i) => {
          if (d.isWeekend) return <div key={d.date} style={{ flex: 0.3 }} />;
          const isToday = i === 0;
          return (
            <div key={d.date} style={{ flex: 1, minWidth: 0, textAlign: 'center', lineHeight: 1.2, fontSize: 12, color: isToday ? 'var(--g-text-max)' : 'var(--g-text-mid)', fontWeight: isToday ? 700 : 400 }}>
              <div>{d.dayName?.charAt(0)}</div>
              <div className={isToday || d.isMonday ? undefined : 'hidden md:block'}>{d.dayNum}</div>
            </div>
          );
        })}
      </div>
      <Legend available="var(--sl-ok)" />
      {selectedDay && <CapacityDayPanel dateStr={selectedDay} huddleData={huddleData} huddleSettings={huddleSettings} overrides={overrides} teamClinicians={teamClinicians} onClose={() => setSelectedDay(null)} accent="var(--sl-ok)" />}
    </div>
  );
}
