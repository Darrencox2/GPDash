'use client';
// Pieces the Rooms page and its setup page share: the dialog shell, the
// form control style, the floor-plan geometry and the date wording.
import { useEffect, useRef } from 'react';

export const FIELD = {
  background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)',
  borderRadius: 10, minHeight: 44, padding: '0 12px', fontSize: 14, boxSizing: 'border-box',
  fontFamily: 'inherit', width: '100%',
};
export const LABEL = { display: 'block', fontSize: 13, color: 'var(--g-text-mid)', marginBottom: 5 };

// A site colour used as ink has to stay readable on both themes, so it is
// mixed toward the theme's strongest text colour, the way the kit's
// initials square does it.
export const siteInk = (colour) => `color-mix(in srgb, ${colour || '#6366f1'} 62%, var(--g-text-max))`;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Wed 16 Dec" (or "Wed 16 Dec 2026"), from a Date or a yyyy-mm-dd string.
export function shortDate(d, withYear = false) {
  const date = typeof d === 'string' ? new Date(`${d}T12:00:00`) : d;
  if (!date || Number.isNaN(date.getTime())) return typeof d === 'string' ? d : '';
  return `${DAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}${withYear ? ` ${date.getFullYear()}` : ''}`;
}

// Touch screens get full-size targets for the small buttons used in dense rows.
export const ROOM_CSS = `
@media (pointer: coarse), (max-width: 767px) {
  .rm-root .sl-btn-sm, .rm-root .sl-link, .rm-root .rm-swatch { min-height: 44px !important; }
  .rm-root .rm-swatch { min-width: 44px; }
}
@media (prefers-reduced-motion: reduce) { .rm-root * { transition: none !important; } }
`;

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Where each room is drawn. A clinical room one square wide is drawn two
// squares wide when the square beside it is free, so a name fits in it.
export function layoutRooms(rooms = [], gridCols = 12) {
  const occupied = new Set();
  const nonClinical = new Set();
  rooms.forEach((r) => {
    for (let dx = 0; dx < (r.w || 1); dx++) for (let dy = 0; dy < (r.h || 1); dy++) {
      occupied.add(`${r.x + dx},${r.y + dy}`);
      if (r.isClinical === false) nonClinical.add(`${r.x + dx},${r.y + dy}`);
    }
  });
  const MIN = 2;
  return rooms.map((room) => {
    const w = room.w || 1, h = room.h || 1, nc = room.isClinical === false;
    let visW = w, visX = room.x;
    if (!nc && w < MIN) {
      const need = MIN - w;
      const ncLeft = nonClinical.has(`${room.x - 1},${room.y}`);
      const ncRight = nonClinical.has(`${room.x + w},${room.y}`);
      let right = 0, left = 0;
      for (let dx = 1; dx <= need; dx++) { if (!occupied.has(`${room.x + w + dx - 1},${room.y}`) && room.x + w + dx - 1 < gridCols) right++; else break; }
      for (let dx = 1; dx <= need; dx++) { if (!occupied.has(`${room.x - dx},${room.y}`) && room.x - dx >= 0) left++; else break; }
      if (ncLeft && right >= need) visW = MIN;
      else if (ncRight && left >= need) { visW = MIN; visX = room.x - need; }
      else if (right >= need) visW = MIN;
      else if (left >= need) { visW = MIN; visX = room.x - need; }
    }
    return { room, nc, w, h, visW, visX };
  });
}

// The dots that say what a room is suitable for. Each carries its name for
// a pointer and for a screen reader; the legend under the plan spells them out.
export function TypeDots({ types }) {
  if (!types.length) return null;
  return (
    <span className="flex items-center flex-none" style={{ gap: 3 }} role="img" aria-label={`Suitable for ${types.map((t) => t.label).join(', ')}`} title={`Suitable for ${types.map((t) => t.label).join(', ')}`}>
      {types.map((rt) => <span key={rt.id} aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 99, background: rt.colour }} />)}
    </span>
  );
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// One dialog shell: a dimmed page and a panel. Escape and a click outside
// close it, Tab stays inside it, and focus goes back where it came from.
export function Modal({ title, kicker, onClose, onSubmit, width = 440, children, footer }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    const el = ref.current;
    const first = el?.querySelector('[data-autofocus]') || el?.querySelector(FOCUSABLE);
    first?.focus();
    const onKey = (e) => {
      // A confirmation opened from this dialog sits above it and owns the keys.
      const open = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      if (open.length > 1 && open[open.length - 1] !== el) return;
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !el) return;
      const items = Array.from(el.querySelectorAll(FOCUSABLE));
      if (items.length === 0) return;
      const a = items[0], z = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === a || !el.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && (document.activeElement === z || !el.contains(document.activeElement))) { e.preventDefault(); a.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); if (before && typeof before.focus === 'function') before.focus(); };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center print:hidden" style={{ background: 'rgba(0,0,0,0.6)', padding: 12 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form ref={ref} role="dialog" aria-modal="true" aria-label={title} className="sl-panel" noValidate
        onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}
        style={{ width, maxWidth: '100%', maxHeight: '100%', overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          {kicker && <div className="sl-k" style={{ marginBottom: 4 }}>{kicker}</div>}
          <h2 className="sl-title">{title}</h2>
        </div>
        {children}
        {footer && <div className="flex items-center justify-between gap-2 flex-wrap" style={{ paddingTop: 14, borderTop: '1px solid var(--sl-line)' }}>{footer}</div>}
      </form>
    </div>
  );
}

// A toggle button for "this room type applies", coloured by the type.
export function TypeToggle({ type, on, onClick }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className="sl-btn sl-btn-sm" style={{ minHeight: 40, borderColor: on ? type.colour : undefined, background: on ? `color-mix(in srgb, ${type.colour} 20%, var(--g-tile))` : undefined, color: on ? 'var(--g-text-max)' : 'var(--g-text-soft)' }}>
      <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 99, background: type.colour, opacity: on ? 1 : 0.55 }} />
      {type.label}
      {on && <span aria-hidden="true">✓</span>}
    </button>
  );
}
