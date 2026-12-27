'use client';
// A tick-box dropdown, in the shape the report builder established:
// summary button with a count, a search box, Clear, and a scrolling list
// of options. Lifted into ui/ so other sections use the same control
// rather than inventing another filter idiom.
//
// Keyboard: Enter, Space or Down on the button opens it. Up and Down move
// through the options, Home and End jump, Space or Enter ticks one. With
// no search box, typing a letter jumps to the next option that starts
// with it. Escape closes and hands focus back to the button.
//
// The list is drawn on top of the page (a portal, placed from the button's
// position) so a panel that clips its contents cannot cut it off, and it
// opens upward when there is no room below.
import { useState, useRef, useEffect, useLayoutEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';

const Tick = ({ on }) => (
  <span aria-hidden="true" style={{ flex: 'none', width: 18, height: 18, borderRadius: 5, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', border: `1.5px solid ${on ? 'var(--accent-2)' : 'var(--g-text-mid)'}`, background: on ? 'var(--accent-2)' : 'transparent', color: '#ffffff' }}>
    {on && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>}
  </span>
);

export default function MultiSelect({
  label, options, selected, onChange,
  allLabel = 'All', presets = null, searchable = true, width = 210, hintLabel = null,
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const button = useRef(null);
  const list = useRef(null);
  const search = useRef(null);
  const pop = useRef(null);
  const [pos, setPos] = useState(null);
  const listId = useId();
  const sel = selected || [];
  const opts = options || [];

  const close = (refocus) => { setOpen(false); setQ(''); if (refocus) button.current?.focus(); };

  // Click-away closes it: a filter left hanging open covers the thing you
  // were filtering.
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!box.current?.contains(e.target) && !pop.current?.contains(e.target)) { setOpen(false); setQ(''); } };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  // Where the list goes: under the button, or above it when the space
  // below is short (a phone keeps its bottom bar clear). Sizes are in CSS
  // pixels, so the page zoom is divided out of what the browser measures.
  const place = useCallback(() => {
    const b = button.current;
    if (!b) return;
    const z = b.currentCSSZoom || 1;
    const r = b.getBoundingClientRect();
    const vw = window.innerWidth / z, vh = window.innerHeight / z;
    const reserve = window.innerWidth < 768 ? 84 : 12;
    const w = Math.min(Math.max(r.width / z, 240), vw - 16);
    const left = Math.max(8, Math.min(r.left / z, vw - w - 8));
    const below = vh - reserve - r.bottom / z - 6;
    const above = r.top / z - 14;
    const up = below < 260 && above > below;
    const next = { left, width: w, top: up ? null : r.bottom / z + 6, bottom: up ? vh - r.top / z + 6 : null, maxHeight: Math.max(160, Math.min(440, up ? above : below)) };
    setPos((prev) => (prev && Object.keys(next).every((k) => prev[k] === next[k]) ? prev : next));
  }, []);
  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined; }
    place();
    const move = (e) => { if (!pop.current?.contains(e.target)) place(); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', move, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', move, true); };
  }, [open, place]);
  // Once placed, focus goes to the search box, or the list when there is none.
  const placed = !!pos;
  useEffect(() => {
    if (!open || !placed) return;
    if (searchable) search.current?.focus({ preventScroll: true });
    else list.current?.querySelector('[data-active="true"]')?.focus({ preventScroll: true });
  }, [open, placed, searchable]);

  const filtered = q ? opts.filter(o => String(o.label).toLowerCase().includes(q.toLowerCase())) : opts;
  const at = Math.min(active, Math.max(0, filtered.length - 1));
  const toggle = (id) => {
    const s = new Set(sel);
    if (s.has(id)) s.delete(id); else s.add(id);
    onChange(Array.from(s));
  };
  const summary = sel.length === 0 ? allLabel
    : sel.length === 1 ? (opts.find(o => o.id === sel[0])?.label || '1 selected')
    : `${sel.length} selected`;

  const focusOption = (i) => {
    const n = Math.max(0, Math.min(filtered.length - 1, i));
    setActive(n);
    list.current?.querySelectorAll('[role="option"]')[n]?.focus();
  };
  const onButtonKey = (e) => {
    if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); }
  };
  const onPanelKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    // Tabbing off either end closes it and carries on from the button.
    if (e.key !== 'Tab' || !pop.current) return;
    const items = Array.from(pop.current.querySelectorAll('input, button, [role="option"][tabindex="0"]'));
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement === edge) { e.preventDefault(); close(true); }
  };
  const onSearchKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); focusOption(0); }
    else if (e.key === 'Enter' && filtered.length === 1) { e.preventDefault(); toggle(filtered[0].id); }
  };
  const onOptionKey = (e, i, o) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); focusOption(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (i === 0 && searchable) search.current?.focus(); else focusOption(i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusOption(0); }
    else if (e.key === 'End') { e.preventDefault(); focusOption(filtered.length - 1); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(o.id); }
    else if (!searchable && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const ch = e.key.toLowerCase();
      const order = [...filtered.keys()].map((k) => (i + 1 + k) % filtered.length);
      const hit = order.find((k) => String(filtered[k].label).toLowerCase().startsWith(ch));
      if (hit != null) focusOption(hit);
    }
  };

  return (
    <div className="relative" ref={box} style={{ width, maxWidth: '100%' }}>
      <button ref={button} type="button" onClick={() => (open ? close(false) : setOpen(true))} onKeyDown={onButtonKey}
        aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? listId : undefined}
        aria-label={`${label}: ${summary}`}
        className="sl-btn sl-btn-sm w-full min-h-[44px] md:min-h-[36px]"
        style={{ justifyContent: 'space-between', padding: '0 10px 0 12px', fontWeight: 400, borderColor: sel.length ? 'var(--accent-2)' : undefined }}>
        <span className="truncate" title={sel.length > 1 ? sel.map(id => opts.find(o => o.id === id)?.label || id).join(', ') : undefined}><span className="sl-d">{label}: </span><span style={{ fontWeight: 500 }}>{summary}</span></span>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', opacity: 0.7, transform: open ? 'rotate(180deg)' : undefined }}><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && pos && createPortal(
        <div ref={pop} onKeyDown={onPanelKey} className="sl-page"
          style={{ position: 'fixed', zIndex: 1200, left: pos.left, width: pos.width, top: pos.top ?? undefined, bottom: pos.bottom ?? undefined, maxHeight: pos.maxHeight, boxSizing: 'border-box', padding: 8, display: 'flex', flexDirection: 'column', gap: 6, borderRadius: 12, background: 'var(--g-panel)', border: '1px solid var(--sl-btn-bd)', boxShadow: '0 16px 40px rgba(0,0,0,0.45)', textAlign: 'left' }}>
          {(searchable || sel.length > 0) && (
            <div className="flex items-center" style={{ gap: 6 }}>
              {searchable && (
                <input ref={search} value={q} onChange={e => { setQ(e.target.value); setActive(0); }} onKeyDown={onSearchKey}
                  placeholder="Search" aria-label={`Search ${label}`} aria-controls={listId}
                  className="flex-1 min-w-0"
                  style={{ minHeight: 36, padding: '0 10px', borderRadius: 8, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }} />
              )}
              {sel.length > 0 && <button type="button" onClick={() => onChange([])} className="sl-link" style={{ minHeight: 36, padding: '0 6px', marginLeft: searchable ? 0 : 'auto' }}>Clear</button>}
            </div>
          )}
          {presets && presets.length > 0 && (
            <div className="flex flex-wrap" role="group" aria-label="Quick picks" style={{ gap: 6, paddingBottom: 8, borderBottom: '1px solid var(--sl-line)' }}>
              {presets.map(p => (
                <button key={p.label} type="button" onClick={() => onChange(p.ids)} className="sl-btn sl-btn-sm" style={{ minHeight: 30, padding: '0 9px', fontSize: 12 }}>{p.label}</button>
              ))}
            </div>
          )}
          {hintLabel && (
            <div className="sl-k" style={{ fontSize: 11, textAlign: 'right', padding: '0 6px' }}>{hintLabel}</div>
          )}
          <div ref={list} id={listId} role="listbox" aria-multiselectable="true" aria-label={label} style={{ flex: '1 1 auto', minHeight: 0, maxHeight: 280, overflowY: 'auto' }}>
            {filtered.map((o, i) => {
              const on = sel.includes(o.id);
              return (
                <div key={o.id} role="option" aria-selected={on} data-active={i === at} tabIndex={i === at ? 0 : -1}
                  onClick={() => { setActive(i); toggle(o.id); }} onKeyDown={(e) => onOptionKey(e, i, o)}
                  className="sl-r min-h-[44px] md:min-h-[34px] hover:bg-[var(--sl-hover)]"
                  style={{ gap: 8, padding: '2px 6px', borderRadius: 7, cursor: 'pointer', fontSize: 13, color: 'var(--g-text-hi)' }}>
                  <Tick on={on} />
                  <span className="truncate flex-1" title={o.label}>{o.label}</span>
                  {o.hint != null && <span className="sl-m sl-d" style={{ fontSize: 11, flex: 'none' }}>{o.hint}</span>}
                </div>
              );
            })}
            {filtered.length === 0 && <div className="sl-d" role="status" style={{ fontSize: 13, padding: '6px' }}>{q ? `Nothing matches "${q}".` : 'Nothing to choose from.'}</div>}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
