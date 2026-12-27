'use client';
import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { autoAllocateRooms, getRoomTypes, GRID_SIZES, RECURRENCE_LABELS, DAY_LABELS, describeRecurrence, matchesRecurrence } from '@/lib/roomAllocation';
import { matchesStaffMember, toLocalIso, toHuddleDateStr } from '@/lib/data';
import { getCliniciansForSession } from '@/lib/huddle';
import { predictDemand } from '@/lib/demandPredictor';
import { canEditPracticeData } from '@/lib/permissions';
import { confirmDialog } from '@/components/ui';
import { ClosedDayIcon } from '@/components/ui/ClosedDay';
import { PageTop, Panel, Seg, Sq, Chip } from '@/components/ui/slate';
import { FIELD, LABEL, Modal, TypeDots, TypeToggle, layoutRooms, shortDate, plural, siteInk, ROOM_CSS } from './parts';

const EMPTY = { assignments: {}, conflicts: [], flags: [] };
const GROUPS = [
  { id: 'gp', label: 'GPs' },
  { id: 'nursing', label: 'Nursing' },
  { id: 'allied', label: 'Allied health' },
  { id: 'other', label: 'Other' },
  { id: 'booking', label: 'Bookings' },
];
const SOURCE_LABEL = { recurring: 'Recurring', adhoc: 'One-off' };
const noon = (d) => { const x = new Date(d); x.setHours(12, 0, 0, 0); return x; };
// The allocator writes its reasons with a long dash; the page shows a colon.
const tidy = (s) => String(s || '').replace(/\s+—\s+/g, ': ');

// Print: white paper, dark ink, no shadows, whatever the theme on screen.
const PRINT_CSS = `
.rm-print-only { display: none; }
@media print {
  :root { --app-bg: #fff; }
  html, body, main, #main-content { background: #fff !important; }
  [role="status"], footer { display: none !important; }
  .rm-root { --g-panel: #fff; --g-tile: #fff; --g-field: #fff; --g-text-max: #000; --g-text-hi: #111; --g-text-soft: #222; --g-text-mid: #444;
    --sl-line: #d4d4d4; --sl-edge: #bbb; --sl-btn-bd: #999; --sl-shadow: none; --sl-mute-soft: #eee;
    --sl-ok-fg: #065f46; --sl-short-fg: #991b1b; --sl-tight-fg: #7c4a03; --sl-over-fg: #1e40af;
    --sl-ok-soft: #e6f4ee; --sl-short-soft: #fbe9e9; --sl-tight-soft: #fbf1dc; --sl-over-soft: #e6eefb;
    color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .rm-root .sl-panel { box-shadow: none; break-inside: avoid; }
  .rm-print-only { display: block; }
  .rm-plan { min-width: 0 !important; }
  .rm-scroll { overflow: visible !important; }
}
.rm-tile { container-type: inline-size; }
@container (max-width: 112px) { .rm-tile .sl-sq { display: none; } }
`;

export default function RoomDashboard({ data, saveData, huddleData, toast, setActiveSection }) {
  const canEdit = canEditPracticeData(data);
  const ra = useMemo(() => data?.roomAllocation || {}, [data?.roomAllocation]);
  const sites = useMemo(() => ra.sites || [], [ra.sites]);
  const [selectedSiteId, setSelectedSiteId] = useState(sites[0]?.id || null);
  const [session, setSession] = useState('am');
  const [editMode, setEditMode] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [viewingDate, setViewingDate] = useState(() => noon(new Date()));

  // Drag state
  const [dragPerson, setDragPerson] = useState(null);
  const [dragPos, setDragPos] = useState({ x: 0, y: 0 });
  const [hoveredRoom, setHoveredRoom] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const roomRefs = useRef({});

  // A site that has been deleted elsewhere falls back to the first one.
  const selectedSite = sites.find(s => s.id === selectedSiteId) || sites[0] || null;
  const siteId = selectedSite?.id || null;
  const dateStr = toLocalIso(viewingDate);
  const pred = predictDemand(viewingDate, null);
  const isBH = pred?.isBankHoliday || false;
  const isToday = dateStr === toLocalIso(new Date());
  const sessionWord = session === 'am' ? 'morning' : 'afternoon';
  const sessionTag = session.toUpperCase();

  const navigateDay = (dir) => {
    const d = noon(viewingDate); d.setDate(d.getDate() + dir);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + dir);
    setViewingDate(d);
  };

  const csvDateStr = useMemo(() => toHuddleDateStr(new Date(dateStr + 'T12:00:00')), [dateStr]);

  const allClinicians = useMemo(() => Array.isArray(data?.clinicians) ? data.clinicians : Object.values(data?.clinicians || {}), [data?.clinicians]);
  const clinById = useMemo(() => new Map(allClinicians.map(c => [c.id, c])), [allClinicians]);

  // The allocation check: every name in the export for this date, who it
  // matched, where they are, and whether they count for this site and session.
  const debugInfo = useMemo(() => {
    if (!huddleData || !showDebug) return [];
    const info = [];
    (huddleData.clinicians || []).forEach((csvName, idx) => {
      const clin = allClinicians.find(c => matchesStaffMember(csvName, c));
      const amSlots = {}, pmSlots = {};
      let amTotal = 0, pmTotal = 0;
      ['dateData','bookedData','embargoedData'].forEach(storeName => {
        const store = huddleData[storeName];
        if (!store?.[csvDateStr]) return;
        ['am','pm'].forEach(sess => {
          const d = store[csvDateStr]?.[sess]?.[idx];
          if (!d) return;
          const target = sess === 'am' ? amSlots : pmSlots;
          Object.entries(d).forEach(([st, count]) => {
            target[`${storeName.replace('Data','')}: ${st}`] = (target[`${storeName.replace('Data','')}: ${st}`] || 0) + count;
            if (sess === 'am') amTotal += count; else pmTotal += count;
          });
        });
      });
      if (amTotal > 0 || pmTotal > 0) {
        const locData = huddleData.locationData?.[csvDateStr]?.[idx];
        const sorted = locData ? Object.entries(locData).sort((a,b) => b[1]-a[1]) : [];
        info.push({ csvName, matchedTo: clin?.name || null, isAdmin: clin ? (clin.status === 'administrative' || clin.group === 'admin') : false, location: sorted[0]?.[0] || null, locations: sorted.map(([l,c]) => `${l} (${c})`).join(', '), amTotal, pmTotal, amSlots, pmSlots });
      }
    });
    return info;
  }, [huddleData, csvDateStr, allClinicians, showDebug]);

  // Who is in this session, site by site (strict location matching), and
  // which nurses have a slot type that needs a procedure room.
  const peopleBySite = useMemo(() => {
    const out = {};
    const csvClinicians = huddleData ? getCliniciansForSession(huddleData, csvDateStr, session) : [];
    const locData = huddleData?.locationData?.[csvDateStr] || {};
    const hasAnyLocationData = Object.keys(locData).length > 0;
    const procSlots = ra.procedureSlotTypes || [];
    sites.forEach(site => {
      const people = [];
      csvClinicians.forEach(csvName => {
        const clin = allClinicians.find(c => matchesStaffMember(csvName, c));
        if (!clin || clin.status === 'administrative' || clin.group === 'admin') return;
        const clinIdx = huddleData.clinicians.indexOf(csvName);
        const clinLocations = locData[clinIdx];
        if (clinLocations) {
          if (Object.keys(clinLocations).includes(site.name)) people.push({ id: clin.id, csvName });
        } else if (!hasAnyLocationData) {
          people.push({ id: clin.id, csvName });
        }
      });
      const flags = {}; // { clinicianId: [matchingSlotType, ...] }
      if (procSlots.length > 0) people.forEach(c => {
        const clin = clinById.get(c.id);
        if (!clin || clin.group !== 'nursing') return;
        const clinIdx = huddleData.clinicians.indexOf(c.csvName);
        if (clinIdx < 0) return;
        const matchedSlots = [];
        [huddleData.dateData, huddleData.bookedData, huddleData.embargoedData].forEach(store => {
          const sessData = store?.[csvDateStr]?.[session]?.[clinIdx];
          if (!sessData) return;
          Object.keys(sessData).forEach(st => { if (procSlots.some(ps => st.toLowerCase().includes(ps.toLowerCase())) && !matchedSlots.includes(st)) matchedSlots.push(st); });
        });
        if (matchedSlots.length > 0) flags[c.id] = matchedSlots;
      });
      out[site.id] = { people, flags };
    });
    return out;
  }, [huddleData, csvDateStr, session, sites, allClinicians, clinById, ra.procedureSlotTypes]);

  const recurringBookings = useMemo(() => ra.recurringBookings || [], [ra.recurringBookings]);
  const adHocBookings = useMemo(() => ra.adHocBookings || [], [ra.adHocBookings]);

  // Every site's allocation for this date and session. Today is always
  // worked out fresh; a past or future date uses what was saved for it.
  const bySite = useMemo(() => {
    const out = {};
    sites.forEach(site => {
      const { people, flags } = peopleBySite[site.id] || { people: [], flags: {} };
      let allocation = EMPTY;
      if (!isBH) {
        const saved = !isToday ? ra.allocationHistory?.[`${dateStr}-${session}-${site.id}`] : null;
        allocation = saved || autoAllocateRooms(site, session, people, recurringBookings, adHocBookings, dateStr, allClinicians, ra.clinicianPriority || [], ra.dailyOverrides || {}, flags);
      }
      const bookings = isBH ? [] : [
        ...recurringBookings.filter(b => b.siteId === site.id && b.session === session && matchesRecurrence(b.recurrence, dateStr)).map(b => ({ id: `rec_${b.id}`, name: b.name, initials: (b.name || '').slice(0, 2).toUpperCase(), source: 'recurring', preferredRoom: b.preferredRoom })),
        ...adHocBookings.filter(b => b.siteId === site.id && b.session === session && b.date === dateStr && !b.removed).map(b => ({ id: `adhoc_${b.id}`, name: b.name, initials: (b.name || '').slice(0, 2).toUpperCase(), source: 'adhoc', preferredRoom: b.preferredRoom })),
      ];
      const clinicalRooms = (site.rooms || []).filter(r => r.isClinical !== false);
      const roomOf = {};
      clinicalRooms.forEach(r => { const a = allocation.assignments?.[r.id]; if (a?.id) roomOf[a.id] = r; });
      const noRoom = [
        ...people.filter(p => !roomOf[p.id]).map(p => clinById.get(p.id)?.name).filter(Boolean),
        ...bookings.filter(b => !roomOf[b.id]).map(b => b.name),
      ];
      out[site.id] = { people, flags, allocation, bookings, roomOf, noRoom, total: clinicalRooms.length, used: Object.keys(roomOf).length, present: people.length + bookings.length };
    });
    return out;
  }, [sites, peopleBySite, isBH, isToday, ra.allocationHistory, ra.clinicianPriority, ra.dailyOverrides, dateStr, session, recurringBookings, adHocBookings, allClinicians, clinById]);

  const here = (siteId && bySite[siteId]) || { people: [], flags: {}, allocation: EMPTY, bookings: [], roomOf: {}, noRoom: [], total: 0, used: 0, present: 0 };
  const cliniciansAtSite = here.people;
  const procedureFlags = here.flags;
  const allocation = here.allocation;
  const assignments = allocation.assignments || {};
  const conflicts = allocation.conflicts || [];
  const flagNotes = allocation.flags || [];

  const historyKey = `${dateStr}-${session}-${siteId}`;
  const overrideKey = `${dateStr}-${session}`;

  // Auto-save today's allocation
  useEffect(() => {
    if (!canEdit || !isToday || !selectedSite || isBH) return;
    if (Object.keys(assignments).length === 0 && conflicts.length === 0) return;
    const existing = ra.allocationHistory?.[historyKey];
    if (existing && JSON.stringify(existing.assignments) === JSON.stringify(assignments)) return;
    saveData({ ...data, roomAllocation: { ...ra, allocationHistory: { ...(ra.allocationHistory || {}), [historyKey]: allocation } } }, false);
    // Same shape as the huddle autosave: this effect writes through saveData,
    // so listing data / ra / saveData would loop. The guard above already
    // makes it a no-op when the stored allocation matches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyKey, allocation]);

  const siteColour = selectedSite?.colour || '#6366f1';
  const roomTypes = getRoomTypes(ra);
  const grid = selectedSite ? GRID_SIZES[selectedSite.gridSize] || GRID_SIZES.small : GRID_SIZES.small;

  // The plan is cropped to the rooms plus one square of margin.
  const crop = useMemo(() => {
    if (!selectedSite || !selectedSite.rooms?.length) return { x: 0, y: 0, w: grid.cols, h: grid.rows };
    const rooms = selectedSite.rooms;
    const minX = Math.max(0, Math.min(...rooms.map(r => r.x)) - 1);
    const minY = Math.max(0, Math.min(...rooms.map(r => r.y)) - 1);
    const maxX = Math.min(grid.cols - 1, Math.max(...rooms.map(r => r.x + (r.w || 1) - 1)) + 1);
    const maxY = Math.min(grid.rows - 1, Math.max(...rooms.map(r => r.y + (r.h || 1) - 1)) + 1);
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }, [selectedSite, grid]);
  const placed = useMemo(() => layoutRooms(selectedSite?.rooms || [], grid.cols), [selectedSite, grid.cols]);

  // ── Pointer-based drag ──────────────────────────────────────
  const startDrag = useCallback((person, e) => {
    if (!canEdit) return;  // read-only for non-admin users
    if (e.button > 0) return;
    if (!editMode) setEditMode(true);
    e.preventDefault();
    setDragPerson(person);
    setDragPos({ x: e.clientX, y: e.clientY });
    setIsDragging(true);
    setHoveredRoom(null);
  }, [editMode, canEdit]);

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e) => {
      setDragPos({ x: e.clientX, y: e.clientY });
      // Hit-test rooms
      let found = null;
      Object.entries(roomRefs.current).forEach(([roomId, el]) => {
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) found = roomId;
      });
      setHoveredRoom(found);
    };
    const end = () => { setIsDragging(false); setDragPerson(null); setHoveredRoom(null); };
    const onUp = () => {
      if (hoveredRoom === '__unallocate__') {
        doUnallocate();
      } else if (hoveredRoom && dragPerson) {
        doPlace(hoveredRoom);
      }
      end();
    };
    const onKey = (e) => { if (e.key === 'Escape') end(); };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    // A touch the browser turns into a scroll never sends pointerup; without
    // this the drag would stay stuck to the finger's last position.
    document.addEventListener('pointercancel', end);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointermove', onMove); document.removeEventListener('pointerup', onUp); document.removeEventListener('pointercancel', end); document.removeEventListener('keydown', onKey); };
    // doPlace and doUnallocate are declared below this effect and rebuilt on
    // every render. Depending on them would tear down and re-register the
    // pointer listeners mid-drag, which drops the drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDragging, hoveredRoom, dragPerson]);

  // Compute natural allocation (without overrides) for override comparison
  const naturalAllocation = useMemo(() => {
    if (!selectedSite || isBH) return { assignments: {} };
    return autoAllocateRooms(selectedSite, session, cliniciansAtSite, recurringBookings, adHocBookings, dateStr, allClinicians, ra.clinicianPriority || [], {}, procedureFlags);
  }, [selectedSite, session, cliniciansAtSite, recurringBookings, adHocBookings, dateStr, allClinicians, ra.clinicianPriority, isBH, procedureFlags]);

  const doPlace = (roomId) => {
    if (!dragPerson || !selectedSite) return;
    const cur = { ...assignments };
    Object.keys(cur).forEach(rId => { if (cur[rId]?.id === dragPerson.id) delete cur[rId]; });
    // Check if this is where auto-allocation would have put them
    const naturalRoom = Object.entries(naturalAllocation.assignments).find(([, a]) => a?.id === dragPerson.id)?.[0];
    const isBackToNatural = naturalRoom === roomId;
    cur[roomId] = { ...dragPerson, isOverride: !isBackToNatural };
    const newOverrides = { ...ra.dailyOverrides, [selectedSite.id]: { ...(ra.dailyOverrides?.[selectedSite.id] || {}), [overrideKey]: cur } };
    const newHistory = { ...(ra.allocationHistory || {}), [historyKey]: { ...allocation, assignments: cur } };
    saveData({ ...data, roomAllocation: { ...ra, dailyOverrides: newOverrides, allocationHistory: newHistory } });
    const roomName = selectedSite.rooms?.find(r => r.id === roomId)?.name;
    toast(roomName ? `${dragPerson.name} moved to ${roomName}` : 'Room assigned', 'success');
  };

  const doUnallocate = () => {
    if (!dragPerson || !selectedSite) return;
    const cur = { ...assignments };
    Object.keys(cur).forEach(rId => { if (cur[rId]?.id === dragPerson.id) delete cur[rId]; });
    const newOverrides = { ...ra.dailyOverrides, [selectedSite.id]: { ...(ra.dailyOverrides?.[selectedSite.id] || {}), [overrideKey]: cur } };
    const newHistory = { ...(ra.allocationHistory || {}), [historyKey]: { ...allocation, assignments: cur } };
    saveData({ ...data, roomAllocation: { ...ra, dailyOverrides: newOverrides, allocationHistory: newHistory } });
    toast(`${dragPerson.name} taken out of their room`, 'success');
  };

  const dateLabel = shortDate(viewingDate, true);

  // Reset overrides — all sites for this date+session
  const resetAll = async () => {
    const ok = await confirmDialog({ title: 'Reset the rooms?', message: `Everyone goes back to the room the automatic allocation gives them. The moves made by hand for ${dateLabel}, ${sessionTag}, at every site will be lost.`, confirmLabel: 'Reset all', danger: true });
    if (!ok) return;
    const newOverrides = { ...ra.dailyOverrides };
    const newHistory = { ...(ra.allocationHistory || {}) };
    sites.forEach(s => {
      if (newOverrides[s.id]) { const copy = { ...newOverrides[s.id] }; delete copy[overrideKey]; newOverrides[s.id] = copy; }
      delete newHistory[`${dateStr}-${session}-${s.id}`];
    });
    saveData({ ...data, roomAllocation: { ...ra, dailyOverrides: newOverrides, allocationHistory: newHistory } });
    toast('Rooms reset to the automatic allocation', 'success');
  };

  // Bookings management
  const [editBooking, setEditBooking] = useState(null);
  const save = (newRA) => saveData({ ...data, roomAllocation: newRA });
  const saveBooking = (b) => {
    if (b.type === 'recurring') { const list = recurringBookings.find(x => x.id === b.id) ? recurringBookings.map(x => x.id === b.id ? b : x) : [...recurringBookings, { ...b, id: 'rec_' + Date.now() }]; save({ ...ra, recurringBookings: list }); }
    else { const list = adHocBookings.find(x => x.id === b.id) ? adHocBookings.map(x => x.id === b.id ? b : x) : [...adHocBookings, { ...b, id: 'adhoc_' + Date.now() }]; save({ ...ra, adHocBookings: list }); }
    setEditBooking(null); toast('Booking saved', 'success');
  };
  const deleteBooking = async (b, type) => {
    const when = type === 'recurring' ? describeRecurrence(b.recurrence) : shortDate(b.date, true);
    if (!(await confirmDialog({ title: `Remove ${b.name}?`, message: `This ${type === 'recurring' ? 'recurring' : 'one-off'} booking (${when}, ${String(b.session).toUpperCase()}) will no longer be given a room.`, confirmLabel: 'Remove', danger: true }))) return;
    save(type === 'recurring' ? { ...ra, recurringBookings: recurringBookings.filter(x => x.id !== b.id) } : { ...ra, adHocBookings: adHocBookings.filter(x => x.id !== b.id) });
    toast('Booking removed', 'success');
  };

  const hasAnyOverrides = sites.some(s => ra.dailyOverrides?.[s.id]?.[overrideKey]);

  if (sites.length === 0) return (
    <div>
      <PageTop headline="Rooms. No sites or rooms set up yet." sub="Draw each site as a floor plan and the page gives everyone a room, session by session" />
      <Panel>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <h2 className="sl-title">Start by adding a site</h2>
          <p className="sl-d" style={{ margin: '6px auto 0', maxWidth: '56ch', lineHeight: 1.5 }}>
            {canEdit
              ? 'Add a site, draw its rooms on the grid and say what each room is suitable for. The people in the appointment export are then placed automatically.'
              : 'Nobody has set up the rooms for this practice yet. Someone who manages the practice can do it.'}
          </p>
          {setActiveSection && canEdit && <button type="button" onClick={() => setActiveSection('room-settings')} className="sl-btn sl-btn-primary" style={{ marginTop: 16 }}>Set up rooms</button>}
        </div>
      </Panel>
    </div>
  );

  // ── The sentence the page opens with ────────────────────────
  const declaredClosed = data?.closedDays?.[dateStr] || null;
  const totals = sites.reduce((t, s) => { const x = bySite[s.id]; return { used: t.used + x.used, total: t.total + x.total, present: t.present + x.present, noRoom: [...t.noRoom, ...x.noRoom] }; }, { used: 0, total: 0, present: 0, noRoom: [] });
  const closed = isBH || (!!declaredClosed && totals.present === 0);
  const closedReason = isBH ? 'Bank holiday' : declaredClosed;
  const when = isToday ? `this ${sessionWord}` : `on ${shortDate(viewingDate)}, ${sessionTag}`;
  let headline;
  if (closed) headline = { state: 'none', title: `Rooms. Closed ${isToday ? 'today' : `on ${shortDate(viewingDate)}`}.` };
  else if (totals.present === 0) headline = { state: 'none', title: `Rooms. Nobody is booked in ${when}.` };
  else if (totals.noRoom.length > 0) headline = { state: 'short', title: `Rooms. ${totals.noRoom.length === 1 ? '1 person has' : `${totals.noRoom.length} people have`} no room ${when}.` };
  else headline = { state: 'ok', title: `Rooms. Everyone has a room ${when}.` };
  const sub = closed ? closedReason
    : totals.noRoom.length > 0 ? `Without a room: ${totals.noRoom.slice(0, 4).join(', ')}${totals.noRoom.length > 4 ? ` and ${totals.noRoom.length - 4} more` : ''}`
    : [`${totals.used} of ${plural(totals.total, 'room', 'rooms')} in use`, ...(sites.length > 1 ? sites.map(s => `${s.name} ${bySite[s.id].used} of ${bySite[s.id].total}`) : [])].join(' · ');

  // People listed beside the plan, grouped by role, then the bookings.
  const listed = [
    ...cliniciansAtSite.map(c => {
      const clin = clinById.get(c.id);
      if (!clin) return null;
      const group = ['gp', 'nursing', 'allied'].includes(clin.group) ? clin.group : 'other';
      return { id: c.id, name: clin.name, initials: clin.initials, detail: clin.role, group, drag: { id: c.id, name: clin.name, initials: clin.initials, source: 'csv' } };
    }).filter(Boolean),
    ...here.bookings.map(b => ({ id: b.id, name: b.name, initials: b.initials, detail: `${SOURCE_LABEL[b.source]} booking`, group: 'booking', drag: null })),
  ];
  const hasPreference = (a) => {
    if (a.source === 'csv') return !!clinById.get(a.id)?.roomPreferences?.[siteId]?.preferred;
    return !!here.bookings.find(b => b.id === a.id)?.preferredRoom;
  };
  const noData = !closed && listed.length === 0 && Object.keys(assignments).length === 0 && conflicts.length === 0;

  return (
    <div className="rm-root">
      <style>{ROOM_CSS + PRINT_CSS}</style>
      <PageTop headline={headline} sub={sub} className="print:hidden" actions={<>
        <button type="button" onClick={() => window.print()} className="sl-btn">Print</button>
        {canEdit && hasAnyOverrides && <button type="button" onClick={resetAll} className="sl-btn">Reset all</button>}
        {canEdit && !closed && <button type="button" onClick={() => { setEditMode(!editMode); setDragPerson(null); }} aria-pressed={editMode} className={`sl-btn ${editMode ? '' : 'sl-btn-primary'}`}>{editMode ? 'Done' : 'Move people'}</button>}
      </>} />

      {/* What a printed sheet is headed with */}
      <div className="rm-print-only" style={{ marginBottom: 12 }}>
        <div className="sl-h" style={{ fontSize: 22, fontWeight: 500, color: 'var(--g-text-max)' }}>{selectedSite?.name} rooms</div>
        <div style={{ fontSize: 14 }}>{dateLabel} · {session === 'am' ? 'Morning' : 'Afternoon'} · {here.used} of {plural(here.total, 'room', 'rooms')} in use</div>
      </div>

      <div className="sl-grid">
        {/* Date, site and session */}
        <div className="sl-panel print:hidden" style={{ padding: '10px 14px' }}>
          <div className="flex items-center justify-between flex-wrap" style={{ gap: 10 }}>
            <div className="flex items-center" style={{ gap: 6 }}>
              <button type="button" onClick={() => navigateDay(-1)} className="sl-btn" style={{ width: 44, padding: 0 }} aria-label="Previous working day"><span aria-hidden="true" style={{ fontSize: 22, lineHeight: 1 }}>‹</span></button>
              <div aria-live="polite" style={{ minWidth: 150, textAlign: 'center', fontWeight: 600, color: 'var(--g-text-max)' }}>{dateLabel}</div>
              <button type="button" onClick={() => navigateDay(1)} className="sl-btn" style={{ width: 44, padding: 0 }} aria-label="Next working day"><span aria-hidden="true" style={{ fontSize: 22, lineHeight: 1 }}>›</span></button>
              {!isToday && <button type="button" onClick={() => setViewingDate(noon(new Date()))} className="sl-btn">Back to today</button>}
            </div>
            <div className="flex items-center flex-wrap" style={{ gap: 10 }}>
              {sites.length > 1 && <Seg label="Site" value={siteId} onChange={setSelectedSiteId} options={sites.map(s => ({ id: s.id, label: (
                <span className="inline-flex items-center" style={{ gap: 7 }}>
                  <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 99, background: s.colour || '#6366f1' }} />
                  {s.name}
                  {bySite[s.id].noRoom.length > 0 && <span className="sl-chip sl-chip-solid-short" style={{ padding: '0 6px', fontSize: 12 }} title={`${plural(bySite[s.id].noRoom.length, 'person', 'people')} without a room`}>{bySite[s.id].noRoom.length}<span className="sr-only"> without a room</span></span>}
                </span>
              ) }))} />}
              <Seg label="Session" value={session} onChange={setSession} options={[{ id: 'am', label: 'AM' }, { id: 'pm', label: 'PM' }]} />
            </div>
          </div>
        </div>

        {closed ? (
          <Panel>
            <div style={{ padding: '48px 20px', textAlign: 'center' }}>
              <div className="flex justify-center" style={{ marginBottom: 10 }}><ClosedDayIcon color="var(--g-text-mid)" /></div>
              <h2 className="sl-title">Practice closed</h2>
              <p className="sl-d" style={{ margin: '4px 0 0' }}>{closedReason}. No rooms are allocated.</p>
            </div>
          </Panel>
        ) : (
          <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: listed.length > 0 ? 'minmax(0, 1fr) 320px' : 'minmax(0, 1fr)', alignItems: 'start' }}>
            {/* The floor plan */}
            <Panel
              title={<span className="inline-flex items-center" style={{ gap: 9 }}><span aria-hidden="true" style={{ width: 4, height: 18, borderRadius: 2, background: siteColour }} />{selectedSite.name}</span>}
              sub={`${here.used} of ${plural(here.total, 'room', 'rooms')} in use`}
              right={declaredClosed ? <Chip tone="tight" title={declaredClosed}>Marked closed: {declaredClosed}</Chip> : !isToday && ra.allocationHistory?.[historyKey] ? <Chip tone="mute" title="This is the allocation that was saved for this date, not a fresh one">Saved allocation</Chip> : null}
            >
              <div style={{ padding: 14 }}>
                {editMode && (
                  <div ref={el => { roomRefs.current['__unallocate__'] = el; }} className="print:hidden"
                    style={{ marginBottom: 10, minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '6px 12px', borderRadius: 10, fontSize: 13,
                      border: `1.5px dashed ${hoveredRoom === '__unallocate__' ? 'var(--sl-short)' : 'var(--sl-btn-bd)'}`,
                      background: hoveredRoom === '__unallocate__' ? 'var(--sl-short-soft)' : 'transparent',
                      color: hoveredRoom === '__unallocate__' ? 'var(--sl-short-fg)' : 'var(--g-text-mid)', fontWeight: hoveredRoom === '__unallocate__' ? 600 : 400 }}>
                    {isDragging ? 'Drop here to take them out of their room' : 'Drag a person onto a room. Drop them here to take them out of their room.'}
                  </div>
                )}

                {(selectedSite.rooms || []).length === 0 ? (
                  <div style={{ padding: '36px 12px', textAlign: 'center' }}>
                    <div style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>{selectedSite.name} has no rooms yet</div>
                    <p className="sl-d" style={{ margin: '4px 0 0' }}>{canEdit ? 'Draw them on the grid in room setup.' : 'Someone who manages the practice can add them.'}</p>
                    {canEdit && setActiveSection && <button type="button" className="sl-btn" style={{ marginTop: 12 }} onClick={() => setActiveSection('room-settings')}>Room setup</button>}
                  </div>
                ) : (
                  <div className="rm-scroll" style={{ overflowX: 'auto' }}>
                    <div className="rm-plan" role="group" aria-label={`${selectedSite.name} floor plan, ${dateLabel}, ${sessionTag}`}
                      style={{ position: 'relative', width: '100%', minWidth: crop.w * 56, maxWidth: crop.w * 104, margin: '0 auto', aspectRatio: `${crop.w} / ${crop.h}`,
                        background: 'var(--g-tile)', border: '1px solid var(--sl-line)', borderRadius: 12, overflow: 'hidden',
                        backgroundImage: 'linear-gradient(var(--sl-line) 1px, transparent 1px), linear-gradient(90deg, var(--sl-line) 1px, transparent 1px)',
                        backgroundSize: `${100 / crop.w}% ${100 / crop.h}%` }}>
                      {placed.map(({ room, nc, w, h, visW, visX }) => {
                        const box = { position: 'absolute', left: `${((nc ? room.x : visX) - crop.x) / crop.w * 100}%`, top: `${(room.y - crop.y) / crop.h * 100}%`, width: `${(nc ? w : visW) / crop.w * 100}%`, height: `${h / crop.h * 100}%`, padding: 2, boxSizing: 'border-box' };
                        if (nc) return (
                          <div key={room.id} style={box}>
                            <div className="flex items-center justify-center text-center" style={{ height: '100%', borderRadius: 10, background: 'var(--sl-mute-soft)', color: 'var(--g-text-mid)', fontSize: 12, fontWeight: 500, lineHeight: 1.2, padding: 4, overflow: 'hidden' }}>{room.name}</div>
                          </div>
                        );
                        const assigned = assignments[room.id];
                        const isOv = assigned?.isOverride;
                        const types = (room.types || []).map(t => roomTypes.find(rt => rt.id === t)).filter(Boolean);
                        const isHovered = hoveredRoom === room.id;
                        const lifted = isDragging && assigned && dragPerson?.id === assigned.id;
                        const shown = assigned && !lifted;
                        const procSlots = assigned ? procedureFlags[assigned.id] : null;
                        const notPreferred = assigned && assigned.isPreferred === false && hasPreference(assigned);
                        const canDrag = canEdit && editMode && assigned;
                        const summary = shown ? `${room.name}: ${assigned.name}${isOv ? ', moved by hand' : ''}${procSlots ? `, procedure room needed for ${procSlots.join(', ')}` : ''}${notPreferred ? ', not their preferred room' : ''}${SOURCE_LABEL[assigned.source] ? `, ${SOURCE_LABEL[assigned.source].toLowerCase()} booking` : ''}` : `${room.name}: vacant`;
                        return (
                          <div key={room.id} style={box}>
                            <div ref={el => { roomRefs.current[room.id] = el; }} className="rm-tile"
                              role="group" aria-label={summary} title={summary}
                              onPointerDown={canDrag ? (e) => startDrag(assigned, e) : undefined}
                              style={{ height: '100%', display: 'flex', flexDirection: 'column', borderRadius: 10, overflow: 'hidden', boxSizing: 'border-box',
                                background: shown ? 'var(--g-panel)' : 'transparent',
                                border: isOv && shown ? '1.5px solid var(--sl-tight)' : shown ? `1.5px solid color-mix(in srgb, ${siteColour} 55%, transparent)` : '1.5px dashed var(--sl-btn-bd)',
                                outline: isHovered ? '2px solid var(--accent, #6366f1)' : undefined, outlineOffset: 1,
                                opacity: lifted ? 0.45 : 1, cursor: canDrag ? 'grab' : undefined, touchAction: canDrag ? 'none' : undefined, userSelect: editMode ? 'none' : undefined,
                                transition: 'outline-color 0.12s, opacity 0.12s' }}>
                              <div className="flex items-center" style={{ gap: 5, padding: '4px 8px', background: shown ? `color-mix(in srgb, ${siteColour} 14%, transparent)` : undefined, borderBottom: '1px solid var(--sl-line)' }}>
                                <span className="truncate flex-1" style={{ fontSize: 12, fontWeight: 600, color: shown ? siteInk(siteColour) : 'var(--g-text-mid)' }}>{room.name}</span>
                                <TypeDots types={types} />
                              </div>
                              <div className="flex items-center" style={{ flex: 1, minHeight: 0, gap: 8, padding: '3px 8px' }}>
                                {shown ? (<>
                                  {h > 1 && <Sq colour={siteColour} size={30}>{assigned.initials || '?'}</Sq>}
                                  <div className="min-w-0 flex-1">
                                    <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2, color: 'var(--g-text-max)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: h > 1 ? 2 : 1, WebkitBoxOrient: 'vertical', overflowWrap: 'anywhere' }}>{assigned.name}</div>
                                    {h > 1 && (isOv || procSlots || notPreferred || SOURCE_LABEL[assigned.source]) && (
                                      <div className="flex flex-wrap" style={{ gap: 3, marginTop: 3 }}>
                                        {isOv && <span className="sl-chip sl-chip-tight" style={{ fontSize: 11, padding: '0 6px' }}>Moved</span>}
                                        {procSlots && <span className="sl-chip sl-chip-over" style={{ fontSize: 11, padding: '0 6px' }}>Procedure</span>}
                                        {notPreferred && <span className="sl-chip sl-chip-mute" style={{ fontSize: 11, padding: '0 6px' }}>Not preferred</span>}
                                        {SOURCE_LABEL[assigned.source] && <span className="sl-chip sl-chip-mute" style={{ fontSize: 11, padding: '0 6px' }}>{SOURCE_LABEL[assigned.source]}</span>}
                                      </div>
                                    )}
                                  </div>
                                </>) : (
                                  <span className="sl-d w-full text-center" style={{ fontSize: 12 }}>{isDragging ? 'Drop here' : 'Vacant'}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {noData && (selectedSite.rooms || []).length > 0 && (
                  <p className="sl-d" style={{ margin: '12px 0 0', textAlign: 'center' }}>
                    Nobody is booked in at {selectedSite.name} {when}. {huddleData ? 'The appointment export has no sessions here for this date.' : 'There is no appointment export loaded yet: upload one on Today.'}
                  </p>
                )}

                {/* People the allocator could not place */}
                {conflicts.length > 0 && (
                  <div role="alert" style={{ marginTop: 12, padding: '10px 12px', borderRadius: 12, background: 'var(--sl-short-soft)', border: '1px solid color-mix(in srgb, var(--sl-short) 45%, transparent)' }}>
                    <div style={{ fontWeight: 600, color: 'var(--sl-short-fg)', marginBottom: 4 }}>{conflicts.length === 1 ? '1 person has no room' : `${conflicts.length} people have no room`}</div>
                    <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                      {conflicts.map((c, i) => (
                        <li key={c.id || i} className="flex items-center flex-wrap" style={{ gap: 8, padding: '4px 0', fontSize: 14 }}>
                          <Sq size={26}>{c.initials || '?'}</Sq>
                          <span style={{ color: 'var(--g-text-max)', fontWeight: 500 }}>{c.name}</span>
                          <span style={{ color: 'var(--g-text-soft)' }}>{tidy(c.message)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {flagNotes.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <div className="sl-k" style={{ marginBottom: 4 }}>Why people are where they are</div>
                    <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 13, lineHeight: 1.5, color: 'var(--g-text-soft)' }}>
                      {flagNotes.map((f, i) => <li key={i}><span style={{ color: 'var(--g-text-hi)', fontWeight: 600 }}>{f.name}:</span> {tidy(f.message)}</li>)}
                    </ul>
                  </div>
                )}

                <div className="flex items-center flex-wrap sl-d" style={{ gap: '6px 14px', marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--sl-line)', fontSize: 13 }}>
                  <span>Suitable for:</span>
                  {roomTypes.map(rt => <span key={rt.id} className="inline-flex items-center" style={{ gap: 5 }}><span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 99, background: rt.colour }} />{rt.label}</span>)}
                  {canEdit && (
                    <span className="flex items-center print:hidden" style={{ gap: 14, marginLeft: 'auto' }}>
                      {setActiveSection && <button type="button" className="sl-link" style={{ minHeight: 32 }} onClick={() => setActiveSection('room-settings')}>Room setup</button>}
                      <button type="button" className="sl-link" style={{ minHeight: 32 }} aria-expanded={showDebug} onClick={() => setShowDebug(!showDebug)}>{showDebug ? 'Hide allocation check' : 'Allocation check'}</button>
                    </span>
                  )}
                </div>
              </div>
            </Panel>

            {/* Who is in this session */}
            {listed.length > 0 && (
              <Panel title={`In ${sessionWord === 'morning' ? 'the morning' : 'the afternoon'}`} sub={`${plural(listed.length, 'person', 'people')}${here.noRoom.length > 0 ? `, ${here.noRoom.length} without a room` : ''}`}>
                <div style={{ padding: '6px 14px 14px' }}>
                  {GROUPS.map(g => {
                    const members = listed.filter(p => p.group === g.id);
                    if (members.length === 0) return null;
                    return (
                      <div key={g.id}>
                        <div className="sl-k" style={{ margin: '10px 0 6px' }}>{g.label}</div>
                        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 6 }}>
                          {members.map(p => {
                            const room = here.roomOf[p.id];
                            const lifted = isDragging && dragPerson?.id === p.id;
                            const procSlots = procedureFlags[p.id];
                            const canDrag = canEdit && !!p.drag;
                            return (
                              <li key={p.id}
                                onPointerDown={canDrag ? (e) => startDrag(p.drag, e) : undefined}
                                title={canDrag ? 'Drag onto a room to move them' : undefined}
                                className="sl-in flex items-center"
                                style={{ gap: 10, padding: '8px 10px', minHeight: 52, opacity: lifted ? 0.4 : 1, cursor: canDrag ? 'grab' : undefined, userSelect: canDrag ? 'none' : undefined, touchAction: canDrag && editMode ? 'none' : undefined,
                                  borderColor: room ? undefined : 'color-mix(in srgb, var(--sl-short) 50%, transparent)' }}>
                                <Sq colour={siteColour} size={32}>{p.initials || '?'}</Sq>
                                <div className="min-w-0" style={{ flex: '1 1 96px' }}>
                                  <div style={{ fontWeight: 600, color: 'var(--g-text-max)', lineHeight: 1.25, overflowWrap: 'break-word' }}>{p.name}</div>
                                  {p.detail && <div className="sl-d" style={{ fontSize: 12 }}>{p.detail}</div>}
                                </div>
                                <div className="flex flex-col items-end" style={{ gap: 3, maxWidth: '50%' }}>
                                  {room ? <Chip tone="ok" style={{ whiteSpace: 'normal', textAlign: 'right', lineHeight: 1.3, paddingBlock: 3 }}>{room.name}</Chip> : <Chip tone="solid-short">No room</Chip>}
                                  {procSlots && <Chip tone="over" title={`Procedure room needed: ${procSlots.join(', ')}`} style={{ fontSize: 12 }}>Procedure</Chip>}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </Panel>
            )}
          </div>
        )}

        {/* Floating drag element */}
        {isDragging && dragPerson && (
          <div className="fixed z-50 pointer-events-none" style={{ left: dragPos.x - 30, top: dragPos.y - 22 }}>
            <div className="flex items-center" style={{ gap: 8, padding: '6px 12px 6px 6px', borderRadius: 12, background: 'var(--g-panel)', border: '1px solid var(--accent, #6366f1)', boxShadow: '0 16px 32px -12px rgba(0,0,0,0.6)' }}>
              <Sq colour={siteColour} size={32}>{dragPerson.initials || '?'}</Sq>
              <span style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{dragPerson.name}</span>
            </div>
          </div>
        )}

        {/* Allocation check */}
        {showDebug && canEdit && (
          <Panel className="print:hidden" title="Allocation check" sub={`What the appointment export says for ${csvDateStr}, judged for ${selectedSite?.name} ${sessionTag}`}
            right={<button type="button" className="sl-btn sl-btn-sm" onClick={() => setShowDebug(false)}>Close</button>}>
            <div style={{ padding: '4px 20px 14px', overflowX: 'auto' }}>
              {debugInfo.length === 0 ? <p className="sl-d" style={{ margin: '14px 0 4px' }}>The appointment export has nobody with slots on this date.</p> : (
                <table className="sl-table" style={{ minWidth: 860, fontSize: 13 }}>
                  <thead><tr>
                    <th scope="col">Name in export</th>
                    <th scope="col">Matched to</th>
                    <th scope="col">Sites (slots)</th>
                    <th scope="col" style={{ textAlign: 'right' }}>AM</th>
                    <th scope="col" style={{ textAlign: 'right' }}>PM</th>
                    <th scope="col">AM slots</th>
                    <th scope="col">PM slots</th>
                    <th scope="col">Result</th>
                  </tr></thead>
                  <tbody>{debugInfo.map((d, i) => {
                    const inSession = session === 'am' ? d.amTotal > 0 : d.pmTotal > 0;
                    const matchesSite = d.location && d.location === selectedSite?.name;
                    const detail = (slots) => Object.entries(slots).map(([k, v]) => `${k}: ${v}`).join(', ') || '–';
                    return (
                      <tr key={i}>
                        <th scope="row" className="sl-m" style={{ fontSize: 12, color: 'var(--g-text-hi)' }}>{d.csvName}</th>
                        <td>{d.matchedTo || <Chip tone="short">Not matched</Chip>}</td>
                        <td>{d.locations || '–'}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: d.amTotal > 0 ? 'var(--g-text-max)' : 'var(--g-text-mid)' }}>{d.amTotal}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: d.pmTotal > 0 ? 'var(--g-text-max)' : 'var(--g-text-mid)' }}>{d.pmTotal}</td>
                        <td className="sl-d" style={{ fontSize: 12 }}>{detail(d.amSlots)}</td>
                        <td className="sl-d" style={{ fontSize: 12 }}>{detail(d.pmSlots)}</td>
                        <td>
                          {d.isAdmin ? <Chip tone="mute">Admin, not roomed</Chip>
                          : !d.matchedTo ? <Chip tone="short">Not in the team list</Chip>
                          : !inSession ? <Chip tone="mute">No {sessionTag} slots</Chip>
                          : !d.location ? <Chip tone="tight">No site in export</Chip>
                          : matchesSite ? <Chip tone="ok">At {selectedSite?.name}</Chip>
                          : <Chip tone="mute">At {d.location}</Chip>}
                        </td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              )}
            </div>
          </Panel>
        )}

        {/* Bookings */}
        <Panel className="print:hidden" title="Room bookings" sub={`${recurringBookings.length} recurring, ${adHocBookings.length} one-off`}
          right={canEdit ? <>
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => setEditBooking({ type: 'recurring', siteId: siteId || '', name: '', session: 'am', roomTypes: [], preferredRoom: null, recurrence: { frequency: 'weekly', day: 1 } })}>Add recurring</button>
            <button type="button" className="sl-btn sl-btn-sm" onClick={() => setEditBooking({ type: 'adhoc', siteId: siteId || '', name: '', session: 'am', roomTypes: [], preferredRoom: null, date: toLocalIso(new Date()) })}>Add one-off</button>
          </> : null}>
          <div style={{ padding: '2px 20px 6px' }}>
            {recurringBookings.length === 0 && adHocBookings.length === 0 && (
              <p className="sl-d" style={{ margin: '14px 0', maxWidth: '70ch' }}>No bookings yet. A booking holds a room for someone who is not in the appointment export, such as a visiting midwife or a counsellor.{canEdit ? ' Add a recurring one for a regular clinic, or a one-off for a single date.' : ''}</p>
            )}
            {[...recurringBookings.map(b => ({ b, type: 'recurring' })), ...adHocBookings.map(b => ({ b, type: 'adhoc' }))].map(({ b, type }) => {
              const site = sites.find(s => s.id === b.siteId);
              const room = site?.rooms?.find(r => r.id === b.preferredRoom);
              return (
                <div key={`${type}-${b.id}`} className="sl-row flex-wrap" style={{ rowGap: 6 }}>
                  <span aria-hidden="true" style={{ width: 4, height: 30, borderRadius: 2, background: site?.colour || 'var(--g-text-mid)', flex: 'none' }} />
                  <div className="min-w-0" style={{ flex: '1 1 180px' }}>
                    <div style={{ fontWeight: 600, color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{b.name}</div>
                    <div className="sl-d" style={{ fontSize: 13 }}>{site?.name || 'Site removed'}{room ? ` · ${room.name}` : ''}</div>
                  </div>
                  <span style={{ flex: '1 1 150px', color: 'var(--g-text-soft)' }}>{type === 'recurring' ? describeRecurrence(b.recurrence) : shortDate(b.date, true)}</span>
                  <Chip tone="mute">{String(b.session).toUpperCase()}</Chip>
                  <Chip tone={type === 'recurring' ? 'over' : 'tight'}>{SOURCE_LABEL[type]}</Chip>
                  {canEdit && <span className="flex" style={{ gap: 6 }}>
                    <button type="button" className="sl-btn sl-btn-sm" aria-label={`Edit ${b.name}`} onClick={() => setEditBooking({ ...b, type })}>Edit</button>
                    <button type="button" className="sl-btn sl-btn-sm" aria-label={`Remove ${b.name}`} onClick={() => deleteBooking(b, type)}>Remove</button>
                  </span>}
                </div>
              );
            })}
          </div>
        </Panel>
      </div>

      {editBooking && <BookingEditModal booking={editBooking} sites={sites} roomTypes={roomTypes} onSave={saveBooking} onCancel={() => setEditBooking(null)} />}
    </div>
  );
}

function BookingEditModal({ booking, sites, roomTypes, onSave, onCancel }) {
  const [b, setB] = useState(booking);
  const [tried, setTried] = useState(false);
  const update = (k, v) => setB(prev => ({ ...prev, [k]: v }));
  const updateRec = (k, v) => setB(prev => ({ ...prev, recurrence: { ...prev.recurrence, [k]: v } }));
  const toggleType = (t) => setB(prev => ({ ...prev, roomTypes: (prev.roomTypes || []).includes(t) ? prev.roomTypes.filter(x => x !== t) : [...(prev.roomTypes || []), t] }));
  const selectedSite = sites.find(s => s.id === b.siteId);
  const rooms = selectedSite ? (selectedSite.rooms || []).filter(r => r.isClinical !== false) : [];
  const isNew = !booking.id;
  const freq = b.recurrence?.frequency || 'weekly';
  const rec = b.recurrence || {};
  const problem = !b.name.trim() ? 'Give the booking a name.'
    : !b.siteId ? 'Choose a site.'
    : b.type === 'adhoc' && !b.date ? 'Choose the date.'
    : b.type === 'recurring' && rec.startDate && rec.endDate && rec.endDate < rec.startDate ? 'The end date is before the start date.'
    : null;
  const submit = () => {
    setTried(true);
    if (problem) return;
    // The pickers show a first choice before one is made; save what is shown.
    const out = { ...b, name: b.name.trim() };
    if (b.type === 'recurring') {
      const r = { ...rec, frequency: freq };
      if (['weekly', 'biweekly', 'monthly_day'].includes(freq) && !(r.day >= 1)) r.day = 1;
      if (freq === 'monthly_day' && !(r.nth >= 1)) r.nth = 1;
      if (freq === 'monthly_date') r.dateOfMonth = Math.min(31, Math.max(1, parseInt(r.dateOfMonth, 10) || 1));
      out.recurrence = r;
    }
    onSave(out);
  };
  const id = (s) => `rm-booking-${s}`;
  return (
    <Modal title={`${isNew ? 'Add' : 'Edit'} ${b.type === 'recurring' ? 'recurring booking' : 'one-off booking'}`} kicker="Room bookings" onClose={onCancel} onSubmit={submit} width={460}
      footer={<><span /><span className="flex" style={{ gap: 8 }}><button type="button" onClick={onCancel} className="sl-btn">Cancel</button><button type="submit" className="sl-btn sl-btn-primary">Save booking</button></span></>}>
      <div><label style={LABEL} htmlFor={id('name')}>Name</label><input id={id('name')} data-autofocus type="text" value={b.name} onChange={e => update('name', e.target.value)} style={FIELD} placeholder="For example: Podiatry" autoComplete="off" /></div>
      <div className="grid grid-cols-2" style={{ gap: 12 }}>
        <div><label style={LABEL} htmlFor={id('site')}>Site</label><select id={id('site')} value={b.siteId || ''} onChange={e => setB(prev => ({ ...prev, siteId: e.target.value, preferredRoom: null }))} style={FIELD}><option value="">Choose a site</option>{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label style={LABEL} htmlFor={id('session')}>Session</label><select id={id('session')} value={b.session} onChange={e => update('session', e.target.value)} style={FIELD}><option value="am">AM</option><option value="pm">PM</option></select></div>
      </div>
      {b.type === 'adhoc' && <div><label style={LABEL} htmlFor={id('date')}>Date</label><input id={id('date')} type="date" value={b.date || ''} onChange={e => update('date', e.target.value)} style={FIELD} /></div>}
      {b.type === 'recurring' && <>
        <div><label style={LABEL} htmlFor={id('freq')}>How often</label><select id={id('freq')} value={freq} onChange={e => updateRec('frequency', e.target.value)} style={FIELD}>{Object.entries(RECURRENCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        {(['weekly','biweekly','monthly_day'].includes(freq) || freq === 'monthly_date') && (
          <div className="grid grid-cols-2" style={{ gap: 12 }}>
            {freq === 'monthly_day' && <div><label style={LABEL} htmlFor={id('nth')}>Which week</label><select id={id('nth')} value={rec.nth ?? 1} onChange={e => updateRec('nth', parseInt(e.target.value, 10))} style={FIELD}>{[1,2,3,4].map(n => <option key={n} value={n}>{['','1st','2nd','3rd','4th'][n]}</option>)}</select></div>}
            {['weekly','biweekly','monthly_day'].includes(freq) && <div><label style={LABEL} htmlFor={id('day')}>Day</label><select id={id('day')} value={rec.day ?? 1} onChange={e => updateRec('day', parseInt(e.target.value, 10))} style={FIELD}>{[1,2,3,4,5].map(d => <option key={d} value={d}>{DAY_LABELS[d]}</option>)}</select></div>}
            {freq === 'monthly_date' && <div><label style={LABEL} htmlFor={id('dom')}>Day of the month</label><input id={id('dom')} type="number" inputMode="numeric" min={1} max={31} value={rec.dateOfMonth ?? 1} onChange={e => updateRec('dateOfMonth', e.target.value === '' ? '' : parseInt(e.target.value, 10))} style={FIELD} /></div>}
          </div>
        )}
        <div className="grid grid-cols-2" style={{ gap: 12 }}>
          <div><label style={LABEL} htmlFor={id('start')}>Starts (optional)</label><input id={id('start')} type="date" value={rec.startDate || ''} onChange={e => updateRec('startDate', e.target.value || undefined)} style={FIELD} /></div>
          <div><label style={LABEL} htmlFor={id('end')}>Ends (optional)</label><input id={id('end')} type="date" value={rec.endDate || ''} onChange={e => updateRec('endDate', e.target.value || undefined)} style={FIELD} /></div>
        </div>
        {freq === 'biweekly' && !rec.startDate && <p className="sl-d" style={{ margin: 0, fontSize: 13 }}>Without a start date this applies every week: the start date says which weeks count.</p>}
      </>}
      <div><label style={LABEL} htmlFor={id('room')}>Preferred room</label><select id={id('room')} value={b.preferredRoom || ''} onChange={e => update('preferredRoom', e.target.value || null)} style={FIELD} disabled={!selectedSite}><option value="">Any suitable room</option>{rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      <div role="group" aria-label="Room types that would do instead">
        <div style={LABEL}>If that room is taken, use a room suitable for</div>
        <div className="flex flex-wrap" style={{ gap: 8 }}>{roomTypes.map(rt => <TypeToggle key={rt.id} type={rt} on={(b.roomTypes || []).includes(rt.id)} onClick={() => toggleType(rt.id)} />)}</div>
        {!b.preferredRoom && (b.roomTypes || []).length === 0 && <p className="sl-d" style={{ margin: '8px 0 0', fontSize: 13 }}>With no preferred room and no room type chosen, this booking cannot be given a room.</p>}
      </div>
      {tried && problem && <p role="alert" style={{ margin: 0, color: 'var(--sl-short-fg)', fontSize: 14 }}>{problem}</p>}
    </Modal>
  );
}
