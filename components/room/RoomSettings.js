'use client';
import React, { useState, useMemo, useCallback } from 'react';
import { confirmDialog, promptDialog } from '@/components/ui';
import { GRID_SIZES, getRoomTypes, SITE_COLOUR_PRESETS } from '@/lib/roomAllocation';
import { canEditPracticeData } from '@/lib/permissions';
import { PageTop, Panel, Seg, Chip, useShell } from '@/components/ui/slate';
import { FIELD, LABEL, Modal, TypeDots, TypeToggle, layoutRooms, plural, siteInk, ROOM_CSS } from './parts';

const COLOUR_NAMES = { '#8b5cf6': 'Violet', '#06b6d4': 'Cyan', '#f97316': 'Orange', '#ec4899': 'Pink', '#84cc16': 'Lime', '#3b82f6': 'Blue', '#14b8a6': 'Teal', '#a855f7': 'Purple', '#eab308': 'Yellow', '#64748b': 'Slate' };
const SMALL_FIELD = { ...FIELD, minHeight: 36, padding: '0 8px', fontSize: 13 };

function Swatches({ value, onPick, label }) {
  return (
    <div role="group" aria-label={label} className="flex items-center flex-wrap" style={{ gap: 6 }}>
      {SITE_COLOUR_PRESETS.map(c => (
        <button key={c} type="button" className="rm-swatch" aria-label={COLOUR_NAMES[c] || c} title={COLOUR_NAMES[c] || c} aria-pressed={value === c} onClick={() => onPick(c)}
          style={{ width: 36, height: 36, borderRadius: 99, background: c, border: '2px solid var(--g-panel)', boxShadow: value === c ? '0 0 0 2px var(--g-text-max)' : '0 0 0 1px var(--sl-btn-bd)', cursor: 'pointer', color: '#fff', fontSize: 14, fontWeight: 700, lineHeight: 1, padding: 0 }}>
          {value === c ? <span aria-hidden="true">✓</span> : null}
        </button>
      ))}
      <input type="color" className="rm-swatch" aria-label={`${label}: any other colour`} title="Any other colour" value={value || '#8b5cf6'} onChange={e => onPick(e.target.value)} style={{ width: 40, height: 36, padding: 0, border: '1px solid var(--sl-btn-bd)', borderRadius: 8, background: 'var(--g-field)', cursor: 'pointer' }} />
    </div>
  );
}

export default function RoomSettings({ data, saveData, toast, huddleData }) {
  const { navigate } = useShell();
  const canEdit = canEditPracticeData(data);
  const ra = data?.roomAllocation || {};
  const sites = ra.sites || [];
  const [selectedSiteId, setSelectedSiteId] = useState(sites[0]?.id || null);
  const [editingRoom, setEditingRoom] = useState(null);
  const [dragStart, setDragStart] = useState(null);
  const [dragCurrent, setDragCurrent] = useState(null);
  const [showAddSite, setShowAddSite] = useState(false);
  const [dragPriorityId, setDragPriorityId] = useState(null);
  const selectedSite = sites.find(s => s.id === selectedSiteId) || sites[0] || null;
  const csvLocations = useMemo(() => {
    if (!huddleData) return [];
    const locs = new Set();
    Object.values(huddleData.locationData || {}).forEach(dateData => {
      Object.values(dateData || {}).forEach(clinLocs => {
        Object.keys(clinLocs || {}).forEach(loc => { if (loc) locs.add(loc); });
      });
    });
    return Array.from(locs).filter(Boolean).sort();
  }, [huddleData]);
  const save = (newRA) => saveData({ ...data, roomAllocation: newRA });
  const addSite = (name, colour, gridSize) => {
    const id = 'site_' + Date.now();
    save({ ...ra, sites: [...sites, { id, name, colour, gridSize: gridSize || 'small', rooms: [] }] });
    setSelectedSiteId(id); setShowAddSite(false); toast(`${name} added`, 'success');
  };
  const updateSite = (siteId, updates) => save({ ...ra, sites: sites.map(s => s.id === siteId ? { ...s, ...updates } : s) });
  const deleteSite = async (site) => {
    const n = (site.rooms || []).length;
    if (!(await confirmDialog({ title: `Delete ${site.name}?`, message: `The site${n > 0 ? ` and its ${plural(n, 'room', 'rooms')}` : ''} will be removed. Room preferences and bookings for it will no longer apply.`, confirmLabel: 'Delete site', danger: true }))) return;
    save({ ...ra, sites: sites.filter(s => s.id !== site.id) });
    setSelectedSiteId(sites.find(s => s.id !== site.id)?.id || null); toast(`${site.name} deleted`, 'success');
  };
  const convertGridSize = (siteId, newSize) => {
    const site = sites.find(s => s.id === siteId); if (!site) return;
    const newGrid = GRID_SIZES[newSize]; const rooms = site.rooms || [];
    if (rooms.length === 0) { updateSite(siteId, { gridSize: newSize }); return; }
    const minX = Math.min(...rooms.map(r => r.x)), maxX = Math.max(...rooms.map(r => r.x + (r.w || 1) - 1));
    const minY = Math.min(...rooms.map(r => r.y)), maxY = Math.max(...rooms.map(r => r.y + (r.h || 1) - 1));
    if (maxX - minX + 1 > newGrid.cols || maxY - minY + 1 > newGrid.rows) { toast('The rooms do not fit on that grid size', 'error'); return; }
    const offsetX = Math.floor((newGrid.cols - (maxX - minX + 1)) / 2) - minX;
    const offsetY = Math.floor((newGrid.rows - (maxY - minY + 1)) / 2) - minY;
    updateSite(siteId, { gridSize: newSize, rooms: rooms.map(r => ({ ...r, x: r.x + offsetX, y: r.y + offsetY })) });
    toast('Grid resized', 'success');
  };
  const siteRooms = useMemo(() => selectedSite?.rooms || [], [selectedSite]);
  const saveRoom = (room) => { if (!selectedSite) return; const existing = siteRooms.find(r => r.id === room.id); updateSite(selectedSite.id, { rooms: existing ? siteRooms.map(r => r.id === room.id ? room : r) : [...siteRooms, room] }); setEditingRoom(null); toast(existing ? `${room.name} saved` : `${room.name} added`, 'success'); };
  const deleteRoom = async (room) => {
    if (!selectedSite) return;
    if (!(await confirmDialog({ title: `Delete ${room.name}?`, message: 'The room comes off the floor plan. Anyone who prefers it, and any booking that asks for it, will be given another room.', confirmLabel: 'Delete room', danger: true }))) return;
    updateSite(selectedSite.id, { rooms: siteRooms.filter(r => r.id !== room.id) }); setEditingRoom(null); toast(`${room.name} deleted`, 'success');
  };
  const grid = selectedSite ? GRID_SIZES[selectedSite.gridSize] || GRID_SIZES.small : GRID_SIZES.small;
  const isCellOccupied = useCallback((x, y, excludeId) => siteRooms.some(r => r.id !== excludeId && x >= r.x && x < r.x + (r.w || 1) && y >= r.y && y < r.y + (r.h || 1)), [siteRooms]);
  const canPlaceRoom = useCallback((x, y, w, h, excludeId) => {
    for (let cx = x; cx < x + w; cx++) for (let cy = y; cy < y + h; cy++) { if (cx < 0 || cy < 0 || cx >= grid.cols || cy >= grid.rows || isCellOccupied(cx, cy, excludeId)) return false; }
    return true;
  }, [grid, isCellOccupied]);
  const moveRoom = (roomId, newX, newY) => {
    const room = siteRooms.find(r => r.id === roomId);
    if (!room) return;
    if (!canPlaceRoom(newX, newY, room.w || 1, room.h || 1, roomId)) { toast(`${room.name} does not fit there`, 'error'); return; }
    updateSite(selectedSite.id, { rooms: siteRooms.map(r => r.id === roomId ? { ...r, x: newX, y: newY } : r) });
  };
  const getRoomAt = (x, y) => siteRooms.find(r => x >= r.x && x < r.x + (r.w || 1) && y >= r.y && y < r.y + (r.h || 1));
  const handleGridMouseDown = (x, y, e) => { if (!selectedSite) return; e.preventDefault(); const existing = getRoomAt(x, y); if (existing) { setDragStart({ roomId: existing.id, x, y, mode: 'move' }); setDragCurrent({ x, y }); } else { setDragStart({ x, y, mode: 'create' }); setDragCurrent({ x, y }); } };
  const handleGridMouseMove = (x, y) => { if (dragStart) setDragCurrent({ x, y }); };
  const handleGridMouseUp = (x, y) => {
    if (!dragStart) return;
    if (dragStart.mode === 'create') {
      const x1 = Math.min(dragStart.x, x), y1 = Math.min(dragStart.y, y);
      const w = Math.max(dragStart.x, x) - x1 + 1, h = Math.max(dragStart.y, y) - y1 + 1;
      if (canPlaceRoom(x1, y1, w, h, null)) setEditingRoom({ id: 'room_' + Date.now(), name: 'Room ' + (siteRooms.length + 1), x: x1, y: y1, w, h, types: [], isClinical: true });
      else toast('That overlaps another room', 'error');
    } else if (dragStart.mode === 'move') {
      const room = siteRooms.find(r => r.id === dragStart.roomId);
      if (room && x === dragStart.x && y === dragStart.y) setEditingRoom(room);
      else if (room) moveRoom(room.id, x - (dragStart.x - room.x), y - (dragStart.y - room.y));
    }
    setDragStart(null); setDragCurrent(null);
  };
  const allStaff = useMemo(() => (Array.isArray(data?.clinicians) ? data.clinicians : Object.values(data?.clinicians || {})).filter(c => c.status !== 'left'), [data?.clinicians]);
  const priorityOrder = ra.clinicianPriority || allStaff.map(c => c.id);
  const sortedPriority = [...allStaff].sort((a, b) => { const ai = priorityOrder.indexOf(a.id), bi = priorityOrder.indexOf(b.id); return (ai < 0 ? 9999 : ai) - (bi < 0 ? 9999 : bi); });
  const movePriority = (id, toIndex) => {
    const list = sortedPriority.map(c => c.id); const fi = list.indexOf(id);
    if (fi < 0 || toIndex < 0 || toIndex >= list.length || fi === toIndex) return;
    list.splice(fi, 1); list.splice(toIndex, 0, id);
    save({ ...ra, clinicianPriority: list });
  };
  const handlePriorityDrop = (targetId) => {
    if (dragPriorityId && dragPriorityId !== targetId) movePriority(dragPriorityId, sortedPriority.findIndex(c => c.id === targetId));
    setDragPriorityId(null);
  };
  const roomTypes = getRoomTypes(ra);
  const addRoomType = async () => {
    const name = await promptDialog({ title: 'New room type', label: 'Name', placeholder: 'For example: Treatment room' });
    if (!name?.trim()) return;
    const id = name.trim().toLowerCase().replace(/\s+/g, '_');
    if (roomTypes.some(t => t.id === id)) { toast(`There is already a room type called ${name.trim()}`, 'error'); return; }
    const colour = SITE_COLOUR_PRESETS[Math.floor(Math.random() * SITE_COLOUR_PRESETS.length)];
    save({ ...ra, roomTypes: [...roomTypes, { id, label: name.trim(), colour }] });
    toast('Room type added', 'success');
  };
  const updateRoomType = (i, patch) => { const types = [...roomTypes]; types[i] = { ...types[i], ...patch }; save({ ...ra, roomTypes: types }); };
  const deleteRoomType = async (rt) => {
    if (!(await confirmDialog({ title: `Delete ${rt.label || 'this room type'}?`, message: 'Rooms and bookings marked with it will no longer match on it, so some people may be given a different room.', confirmLabel: 'Delete type', danger: true }))) return;
    save({ ...ra, roomTypes: roomTypes.filter(x => x.id !== rt.id) }); toast('Room type deleted', 'success');
  };

  const totalRooms = sites.reduce((n, s) => n + (s.rooms || []).filter(r => r.isClinical !== false).length, 0);
  const back = navigate ? <button type="button" className="sl-btn" onClick={() => navigate('room-dashboard')}><span aria-hidden="true">←</span> Rooms</button> : null;

  if (!canEdit) return (
    <div>
      <PageTop tabs={false} headline="Room setup." sub="Sites, floor plans, room types and who gets which room first" actions={back} />
      <Panel><p style={{ margin: 0, padding: '28px 20px' }}>Room setup can only be changed by someone who manages the practice. You can still see who is in which room on the Rooms page.</p></Panel>
    </div>
  );

  const placed = layoutRooms(siteRooms, grid.cols);
  const sc = selectedSite?.colour || '#8b5cf6';
  const staffForPrefs = allStaff.filter(c => c.group !== 'admin' && c.status !== 'administrative');
  const allSlots = [...new Set([...(huddleData?.allSlotTypes || []), ...(data?.huddleSettings?.knownSlotTypes || [])])].sort();
  const procSelected = ra.procedureSlotTypes || [];
  const procAvailable = allSlots.filter(s => !procSelected.includes(s));
  const moving = dragStart?.mode === 'move' && dragCurrent && (dragCurrent.x !== dragStart.x || dragCurrent.y !== dragStart.y) ? siteRooms.find(r => r.id === dragStart.roomId) : null;
  const ghost = moving ? { x: dragCurrent.x - (dragStart.x - moving.x), y: dragCurrent.y - (dragStart.y - moving.y), w: moving.w || 1, h: moving.h || 1 } : null;
  const ghostOk = ghost ? canPlaceRoom(ghost.x, ghost.y, ghost.w, ghost.h, moving.id) : false;

  return (
    <div className="rm-root">
      <style>{ROOM_CSS}</style>
      <PageTop tabs={false}
        headline={sites.length === 0 ? 'Room setup. No sites yet.' : `Room setup. ${plural(sites.length, 'site', 'sites')}, ${plural(totalRooms, 'clinical room', 'clinical rooms')}.`}
        sub="Sites, floor plans, room types and who gets which room first"
        actions={<>{back}<button type="button" className={`sl-btn ${sites.length === 0 ? 'sl-btn-primary' : ''}`} onClick={() => setShowAddSite(true)}>Add site</button></>} />

      <div className="sl-grid">
        {/* FLOOR PLANS */}
        <Panel title="Floor plans" sub={selectedSite ? `${selectedSite.name}: ${plural(siteRooms.length, 'space', 'spaces')} drawn` : undefined}
          right={sites.length > 1 ? <Seg label="Site" value={selectedSite?.id} onChange={setSelectedSiteId} options={sites.map(s => ({ id: s.id, label: <span className="inline-flex items-center" style={{ gap: 7 }}><span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 99, background: s.colour || '#94a3b8' }} />{s.name}</span> }))} /> : null}>
          {!selectedSite ? (
            <div style={{ padding: '44px 20px', textAlign: 'center' }}>
              <h3 className="sl-title">Add your first site</h3>
              <p className="sl-d" style={{ margin: '6px auto 16px', maxWidth: '56ch', lineHeight: 1.5 }}>A site is one building. Give it the name the appointment export uses for it, then draw its rooms on a grid.</p>
              <button type="button" onClick={() => setShowAddSite(true)} className="sl-btn sl-btn-primary">Add site</button>
            </div>
          ) : (
            <div style={{ padding: '14px 20px 18px' }}>
              <div className="flex items-end flex-wrap" style={{ gap: '12px 24px', marginBottom: 14 }}>
                <div>
                  <div style={LABEL}>Site colour</div>
                  <Swatches label="Site colour" value={selectedSite.colour} onPick={(c) => updateSite(selectedSite.id, { colour: c })} />
                </div>
                <div>
                  <label style={LABEL} htmlFor="rm-grid-size">Grid size</label>
                  <select id="rm-grid-size" value={selectedSite.gridSize || 'small'} onChange={e => convertGridSize(selectedSite.id, e.target.value)} style={{ ...FIELD, width: 'auto' }}>{Object.entries(GRID_SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
                </div>
                <button type="button" onClick={() => deleteSite(selectedSite)} className="sl-btn" style={{ marginLeft: 'auto', color: 'var(--sl-short-fg)' }}>Delete site</button>
              </div>
              <p className="sl-d" style={{ margin: '0 0 10px', maxWidth: '70ch', fontSize: 13 }}>Drag across empty squares to draw a room. Click a room to rename it or say what it is suitable for. Drag a room to move it.</p>
              <div style={{ overflowX: 'auto' }}>
                <div className="relative" onMouseLeave={() => { setDragStart(null); setDragCurrent(null); }}
                  style={{ minWidth: grid.cols * 44, maxWidth: grid.cols * 76, margin: '0 auto', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--sl-btn-bd)', background: 'var(--g-tile)', userSelect: 'none' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${grid.cols}, 1fr)` }}>
                    {Array.from({ length: grid.rows * grid.cols }).map((_, i) => {
                      const x = i % grid.cols, y = Math.floor(i / grid.cols);
                      const inDraw = dragStart?.mode === 'create' && dragCurrent && x >= Math.min(dragStart.x, dragCurrent.x) && x <= Math.max(dragStart.x, dragCurrent.x) && y >= Math.min(dragStart.y, dragCurrent.y) && y <= Math.max(dragStart.y, dragCurrent.y);
                      const inGhost = ghost && x >= ghost.x && x < ghost.x + ghost.w && y >= ghost.y && y < ghost.y + ghost.h;
                      return <div key={i} onMouseDown={e => handleGridMouseDown(x, y, e)} onMouseMove={() => handleGridMouseMove(x, y)} onMouseUp={() => handleGridMouseUp(x, y)}
                        style={{ aspectRatio: '1', cursor: getRoomAt(x, y) ? (dragStart?.mode === 'move' ? 'grabbing' : 'grab') : 'crosshair', boxShadow: 'inset -1px -1px 0 var(--sl-line)',
                          background: inDraw ? `color-mix(in srgb, ${sc} 30%, transparent)` : inGhost ? (ghostOk ? `color-mix(in srgb, ${sc} 30%, transparent)` : 'var(--sl-short-soft)') : 'transparent' }} />;
                    })}
                  </div>
                  {placed.map(({ room, nc, w, h, visW, visX }) => {
                    const lifted = moving?.id === room.id;
                    const types = nc ? [] : (room.types || []).map(t => roomTypes.find(rt => rt.id === t)).filter(Boolean);
                    const box = { position: 'absolute', pointerEvents: 'none', left: `${(nc ? room.x : visX) / grid.cols * 100}%`, top: `${room.y / grid.rows * 100}%`, width: `${(nc ? w : visW) / grid.cols * 100}%`, height: `${h / grid.rows * 100}%`, padding: 2, boxSizing: 'border-box', opacity: lifted ? 0.35 : 1 };
                    if (nc) return (
                      <div key={room.id} style={box}>
                        <div className="flex items-center justify-center text-center" style={{ height: '100%', borderRadius: 10, background: 'var(--sl-mute-soft)', color: 'var(--g-text-mid)', fontSize: 12, fontWeight: 500, lineHeight: 1.2, padding: 4, overflow: 'hidden' }}>{room.name}</div>
                      </div>
                    );
                    return (
                      <div key={room.id} style={box}>
                        <div style={{ height: '100%', display: 'flex', flexDirection: 'column', borderRadius: 10, overflow: 'hidden', boxSizing: 'border-box', background: 'var(--g-panel)', border: `1.5px solid color-mix(in srgb, ${sc} 55%, transparent)` }}>
                          <div className="flex items-center" style={{ gap: 5, padding: '4px 8px', background: `color-mix(in srgb, ${sc} 14%, transparent)`, borderBottom: '1px solid var(--sl-line)' }}>
                            <span className="truncate flex-1" style={{ fontSize: 12, fontWeight: 600, color: siteInk(sc) }}>{room.name}</span>
                            <TypeDots types={types} />
                          </div>
                          <div className="flex items-center justify-center text-center sl-d" style={{ flex: 1, minHeight: 0, fontSize: 12, lineHeight: 1.25, padding: '2px 6px', overflow: 'hidden' }}>
                            {types.length > 0 ? types.map(t => t.label).join(', ') : 'No room type yet'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              {siteRooms.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div className="sl-k" style={{ marginBottom: 6 }}>Rooms at {selectedSite.name}</div>
                  <div className="flex flex-wrap" style={{ gap: 6 }}>
                    {siteRooms.map(r => <button key={r.id} type="button" className="sl-btn sl-btn-sm" style={{ minHeight: 40 }} onClick={() => setEditingRoom(r)} aria-label={`Edit ${r.name}`}>{r.name}{r.isClinical === false && <span className="sl-d" style={{ fontWeight: 400 }}>non-clinical</span>}</button>)}
                  </div>
                </div>
              )}
              <div className="flex items-center flex-wrap sl-d" style={{ gap: '6px 14px', marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--sl-line)', fontSize: 13 }}>
                <span>Suitable for:</span>
                {roomTypes.map(rt => <span key={rt.id} className="inline-flex items-center" style={{ gap: 5 }}><span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 99, background: rt.colour }} />{rt.label}</span>)}
              </div>
            </div>
          )}
        </Panel>

        <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', alignItems: 'start' }}>
          {/* ROOM TYPES */}
          <Panel title="Room types" sub="What a room can be suitable for" right={<button type="button" className="sl-btn sl-btn-sm" onClick={addRoomType}>Add type</button>}>
            <div style={{ padding: '4px 20px 8px' }}>
              {roomTypes.length === 0 && <p className="sl-d" style={{ margin: '14px 0' }}>No room types. Add one so rooms can be matched to the people who need them.</p>}
              {roomTypes.map((rt, i) => (
                <div key={rt.id} className="sl-row" style={{ gap: 10, padding: '8px 0' }}>
                  <input type="color" className="rm-swatch" aria-label={`Colour for ${rt.label || rt.id}`} value={rt.colour} onChange={e => updateRoomType(i, { colour: e.target.value })} style={{ width: 40, height: 40, padding: 0, border: '1px solid var(--sl-btn-bd)', borderRadius: 8, background: 'var(--g-field)', cursor: 'pointer', flex: 'none' }} />
                  <input type="text" aria-label={`Name of room type ${rt.id}`} value={rt.label} onChange={e => updateRoomType(i, { label: e.target.value })} style={{ ...FIELD, flex: 1, minWidth: 0, fontWeight: 500 }} />
                  <button type="button" className="sl-btn sl-btn-sm" style={{ minHeight: 40 }} aria-label={`Delete room type ${rt.label || rt.id}`} onClick={() => deleteRoomType(rt)}>Delete</button>
                </div>
              ))}
            </div>
          </Panel>

          {/* PROCEDURE SLOT TYPES */}
          <Panel title="Procedure slot types" sub="A nurse with one of these needs a procedure room">
            <div style={{ padding: '14px 20px 18px' }}>
              {procSelected.length === 0 ? (
                <p className="sl-d" style={{ margin: '0 0 12px' }}>None chosen, so no nurse is treated as needing a procedure room.</p>
              ) : (
                <ul className="flex flex-wrap" style={{ gap: 8, margin: '0 0 14px', padding: 0, listStyle: 'none' }}>
                  {procSelected.map((st, i) => (
                    <li key={st} className="sl-in inline-flex items-center" style={{ gap: 4, padding: '0 4px 0 12px', minHeight: 40 }}>
                      <span style={{ fontWeight: 500, color: 'var(--g-text-hi)' }}>{st}</span>
                      <button type="button" aria-label={`Remove ${st}`} title={`Remove ${st}`} onClick={() => { save({ ...ra, procedureSlotTypes: procSelected.filter((_, j) => j !== i) }); toast(`${st} removed`, 'success'); }}
                        style={{ width: 36, height: 36, borderRadius: 8, background: 'none', border: 0, color: 'var(--g-text-mid)', cursor: 'pointer', fontSize: 18, lineHeight: 1 }}><span aria-hidden="true">×</span></button>
                    </li>
                  ))}
                </ul>
              )}
              {procAvailable.length > 0 ? (<>
                <label style={LABEL} htmlFor="rm-proc-add">Add a slot type</label>
                <select id="rm-proc-add" value="" onChange={e => { if (!e.target.value) return; save({ ...ra, procedureSlotTypes: [...procSelected, e.target.value] }); toast(`${e.target.value} added`, 'success'); }} style={FIELD}>
                  <option value="">Choose a slot type</option>
                  {procAvailable.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </>) : allSlots.length === 0 ? (
                <p className="sl-d" style={{ margin: 0 }}>Slot types appear here once an appointment report has been uploaded on Today.</p>
              ) : <p className="sl-d" style={{ margin: 0 }}>Every slot type in the appointment report is already chosen.</p>}
            </div>
          </Panel>
        </div>

        {/* ROOM PREFERENCES */}
        {sites.length > 0 && staffForPrefs.length > 0 && (
          <Panel title="Room preferences" sub="Each person's first and second choice of room at each site">
            <div style={{ padding: '0 20px 10px', overflowX: 'auto' }}>
              <table className="sl-table" style={{ minWidth: 220 + sites.length * 250 }}>
                <thead>
                  <tr>
                    <th scope="col" rowSpan={2} style={{ verticalAlign: 'bottom' }}>Person</th>
                    {sites.map(s => (
                      <th key={s.id} scope="colgroup" colSpan={2} style={{ borderBottom: 0, paddingBottom: 2 }}>
                        <span className="inline-flex items-center" style={{ gap: 7 }}><span aria-hidden="true" style={{ width: 3, height: 13, borderRadius: 2, background: s.colour || 'var(--g-text-mid)' }} />{s.name}</span>
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {sites.map(s => (
                      <React.Fragment key={s.id}>
                        <th scope="col" style={{ paddingTop: 2, textTransform: 'none', letterSpacing: 0, fontSize: 13 }}>Preferred</th>
                        <th scope="col" style={{ paddingTop: 2, textTransform: 'none', letterSpacing: 0, fontSize: 13 }}>Second choice</th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {staffForPrefs.map(c => (
                    <tr key={c.id}>
                      <th scope="row" style={{ padding: '8px 12px 8px 0' }}>
                        <div style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{c.name}</div>
                        <div className="sl-d" style={{ fontSize: 12 }}>{c.role}</div>
                      </th>
                      {sites.map(s => {
                        const rooms = (s.rooms || []).filter(r => r.isClinical !== false);
                        const prefs = c.roomPreferences?.[s.id] || {};
                        const updatePref = (field, val) => {
                          const newPrefs = { ...(c.roomPreferences || {}), [s.id]: { ...prefs, [field]: val || null } };
                          const clinicians = (Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians || {})).map(cl => cl.id === c.id ? { ...cl, roomPreferences: newPrefs } : cl);
                          saveData({ ...data, clinicians });
                        };
                        return (
                          <React.Fragment key={s.id}>
                            <td style={{ padding: '6px 8px 6px 0' }}><select aria-label={`${c.name}: preferred room at ${s.name}`} value={prefs.preferred || ''} onChange={e => updatePref('preferred', e.target.value)} style={SMALL_FIELD}><option value="">None</option>{rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
                            <td style={{ padding: '6px 12px 6px 0' }}><select aria-label={`${c.name}: second choice at ${s.name}`} value={prefs.secondary || ''} onChange={e => updatePref('secondary', e.target.value)} style={SMALL_FIELD}><option value="">None</option>{rooms.filter(r => r.id !== prefs.preferred).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></td>
                          </React.Fragment>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}

        {/* PRIORITY */}
        <Panel title="Who chooses first" sub="When two people want the same room, the one higher up gets it">
          <div style={{ padding: '10px 20px 16px' }}>
            {sortedPriority.length === 0 ? <p className="sl-d" style={{ margin: '4px 0' }}>Nobody in the team list yet.</p> : (
              <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 6, maxWidth: 640 }}>
                {sortedPriority.map((c, i) => (
                  <li key={c.id} draggable onDragStart={() => setDragPriorityId(c.id)} onDragEnd={() => setDragPriorityId(null)} onDragOver={e => e.preventDefault()} onDrop={() => handlePriorityDrop(c.id)}
                    className="sl-in flex items-center" style={{ gap: 10, padding: '4px 6px 4px 12px', minHeight: 48, cursor: 'grab', borderColor: dragPriorityId === c.id ? 'var(--accent, #6366f1)' : undefined }}>
                    <span className="sl-m sl-d" style={{ width: 22, fontSize: 13, textAlign: 'right' }}>{i + 1}</span>
                    <div className="min-w-0 flex-1 flex items-baseline flex-wrap" style={{ columnGap: 10 }}>
                      <span style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{c.name}</span>
                      <span className="sl-d" style={{ fontSize: 13 }}>{c.role}</span>
                    </div>
                    <button type="button" className="sl-btn sl-btn-sm" style={{ width: 40, minHeight: 40, padding: 0 }} disabled={i === 0} aria-label={`Move ${c.name} up`} onClick={() => movePriority(c.id, i - 1)}><span aria-hidden="true">↑</span></button>
                    <button type="button" className="sl-btn sl-btn-sm" style={{ width: 40, minHeight: 40, padding: 0 }} disabled={i === sortedPriority.length - 1} aria-label={`Move ${c.name} down`} onClick={() => movePriority(c.id, i + 1)}><span aria-hidden="true">↓</span></button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Panel>
      </div>

      {showAddSite && <AddSiteDialog csvLocations={csvLocations} existingSites={sites} onSave={addSite} onCancel={() => setShowAddSite(false)} />}
      {editingRoom && <RoomEditDialog key={editingRoom.id} room={editingRoom} site={selectedSite} roomTypes={roomTypes} onSave={saveRoom} onDelete={deleteRoom} onCancel={() => setEditingRoom(null)} />}
    </div>
  );
}

function AddSiteDialog({ csvLocations, existingSites, onSave, onCancel }) {
  const [name, setName] = useState('');
  const [colour, setColour] = useState(() => SITE_COLOUR_PRESETS.find(c => !existingSites.some(s => s.colour === c)) || SITE_COLOUR_PRESETS[0]);
  const [gridSize, setGridSize] = useState('small');
  const [tried, setTried] = useState(false);
  const suggestions = csvLocations.filter(l => !existingSites.some(s => s.name === l));
  const clean = name.trim();
  const problem = !clean ? 'Give the site a name.' : existingSites.some(s => (s.name || '').toLowerCase() === clean.toLowerCase()) ? `There is already a site called ${clean}.` : null;
  return (
    <Modal title="Add site" kicker="Room setup" onClose={onCancel} onSubmit={() => { setTried(true); if (!problem) onSave(clean, colour, gridSize); }}
      footer={<><span /><span className="flex" style={{ gap: 8 }}><button type="button" onClick={onCancel} className="sl-btn">Cancel</button><button type="submit" className="sl-btn sl-btn-primary">Add site</button></span></>}>
      <div>
        <label style={LABEL} htmlFor="rm-site-name">Site name</label>
        <input id="rm-site-name" data-autofocus type="text" value={name} onChange={e => setName(e.target.value)} placeholder="For example: Winscombe" style={FIELD} autoComplete="off" />
        <p className="sl-d" style={{ margin: '6px 0 0', fontSize: 13 }}>Use the name exactly as the appointment export has it, so people are placed at the right site.</p>
        {suggestions.length > 0 && (
          <div className="flex items-center flex-wrap" style={{ gap: 6, marginTop: 8 }}>
            <span className="sl-d" style={{ fontSize: 13 }}>In the export:</span>
            {suggestions.map(s => <button key={s} type="button" onClick={() => setName(s)} aria-pressed={name === s} className="sl-btn sl-btn-sm" style={{ minHeight: 40 }}>{s}</button>)}
          </div>
        )}
      </div>
      <div><div style={LABEL}>Colour</div><Swatches label="Colour" value={colour} onPick={setColour} /></div>
      <div><label style={LABEL} htmlFor="rm-site-grid">Grid size</label><select id="rm-site-grid" value={gridSize} onChange={e => setGridSize(e.target.value)} style={FIELD}>{Object.entries(GRID_SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
      {tried && problem && <p role="alert" style={{ margin: 0, color: 'var(--sl-short-fg)', fontSize: 14 }}>{problem}</p>}
    </Modal>
  );
}

function RoomEditDialog({ room, site, roomTypes, onSave, onDelete, onCancel }) {
  const [name, setName] = useState(room.name || '');
  const [types, setTypes] = useState(room.types || []);
  const [isClinical, setIsClinical] = useState(room.isClinical !== false);
  const [tried, setTried] = useState(false);
  const toggleType = (t) => setTypes(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);
  const exists = !!site?.rooms?.find(r => r.id === room.id);
  const problem = !name.trim() ? 'Give the room a name.' : null;
  return (
    <Modal title={exists ? 'Edit room' : 'Add room'} kicker={site?.name} onClose={onCancel} onSubmit={() => { setTried(true); if (!problem) onSave({ ...room, name: name.trim(), types: isClinical ? types : [], isClinical }); }}
      footer={<>
        {exists ? <button type="button" onClick={() => onDelete(room)} className="sl-btn" style={{ color: 'var(--sl-short-fg)' }}>Delete room</button> : <span />}
        <span className="flex" style={{ gap: 8 }}><button type="button" onClick={onCancel} className="sl-btn">Cancel</button><button type="submit" className="sl-btn sl-btn-primary">{exists ? 'Save room' : 'Add room'}</button></span>
      </>}>
      <div><label style={LABEL} htmlFor="rm-room-name">Room name</label><input id="rm-room-name" data-autofocus type="text" value={name} onChange={e => setName(e.target.value)} style={FIELD} autoComplete="off" /></div>
      <label className="flex items-center" style={{ gap: 10, minHeight: 44, cursor: 'pointer' }}>
        <input type="checkbox" checked={!isClinical} onChange={e => setIsClinical(!e.target.checked)} style={{ width: 20, height: 20, accentColor: '#6366f1', flex: 'none' }} />
        <span>
          <span style={{ color: 'var(--g-text-hi)', fontWeight: 500 }}>Non-clinical space</span>
          <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>Reception, a corridor, a store: drawn on the plan, never given to anyone</span>
        </span>
      </label>
      {isClinical && (
        <div role="group" aria-label="Suitable for">
          <div style={LABEL}>Suitable for</div>
          <div className="flex flex-wrap" style={{ gap: 8 }}>{roomTypes.map(rt => <TypeToggle key={rt.id} type={rt} on={types.includes(rt.id)} onClick={() => toggleType(rt.id)} />)}</div>
          {types.length === 0 && <p className="sl-d" style={{ margin: '8px 0 0', fontSize: 13 }}>With nothing chosen, only someone who prefers this room will be put in it.</p>}
        </div>
      )}
      <div className="sl-d" style={{ fontSize: 13 }}>Size on the plan: {room.w || 1} by {room.h || 1} {(room.w || 1) * (room.h || 1) === 1 ? 'square' : 'squares'}</div>
      {tried && problem && <p role="alert" style={{ margin: 0, color: 'var(--sl-short-fg)', fontSize: 14 }}>{problem}</p>}
    </Modal>
  );
}
