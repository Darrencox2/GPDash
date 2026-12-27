'use client';
// Whose rota: a button in the page top that opens a searchable list.
// Keyboard: type to filter, Up and Down move through the list, Enter picks,
// Escape closes and hands focus back to the button.
import { useEffect, useRef, useState } from 'react';
import { Sq } from '@/components/ui/slate';
import { personName } from './helpers';

const GROUP_DOT = { gp: '#6366f1', nursing: '#10b981', allied: '#8b5cf6' };

export default function PersonPicker({ clinicians, selected, onSelect }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const close = (refocus = true) => { setOpen(false); setSearch(''); if (refocus) buttonRef.current?.focus(); };

  const q = search.trim().toLowerCase();
  const list = q ? clinicians.filter((c) => c.name.toLowerCase().includes(q) || (c.initials || '').toLowerCase().includes(q)) : clinicians;
  const at = Math.min(active, Math.max(0, list.length - 1));

  const show = () => {
    setActive(Math.max(0, clinicians.findIndex((c) => c.id === selected?.id)));
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open]);
  // Keep the highlighted person in view as the arrows move.
  useEffect(() => {
    if (open) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, at, q]);

  const pick = (c) => { onSelect(c); close(); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(list.length - 1, at + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, at - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(list.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (list[at]) pick(list[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close(false);
  };

  return (
    <div style={{ position: 'relative', maxWidth: '100%' }}>
      <button ref={buttonRef} type="button" className="sl-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`Whose rota: ${selected ? personName(selected) : 'nobody chosen'}`} title="Choose whose rota to show" onClick={() => (open ? close() : show())} style={{ maxWidth: '100%' }}>
        <span className="truncate">{selected ? personName(selected) : 'Choose a person'}</span>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', opacity: 0.7 }}><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <>
          <div aria-hidden="true" onClick={() => close(false)} style={{ position: 'fixed', inset: 0, zIndex: 39 }} />
          <div className="sl-panel left-0 md:left-auto md:right-0" style={{ position: 'absolute', top: 'calc(100% + 6px)', zIndex: 40, width: 320, maxWidth: 'calc(100vw - 24px)', boxShadow: '0 16px 40px rgba(0,0,0,0.45)' }}>
            <div style={{ padding: 8, borderBottom: '1px solid var(--sl-line)' }}>
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls="rota-person-list"
                aria-autocomplete="list"
                aria-activedescendant={list[at] ? `rota-person-${list[at].id}` : undefined}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setActive(0); }}
                onKeyDown={onKey}
                placeholder="Search by name or initials"
                aria-label="Search people"
                className="w-full"
                style={{ minHeight: 44, padding: '0 12px', borderRadius: 10, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }}
              />
            </div>
            <div ref={listRef} id="rota-person-list" role="listbox" aria-label="People" style={{ maxHeight: 320, overflowY: 'auto', padding: 4 }}>
              {list.map((c, i) => {
                const isSel = c.id === selected?.id;
                return (
                  <div key={c.id} id={`rota-person-${c.id}`} role="option" aria-selected={isSel} data-active={i === at} onClick={() => pick(c)} onMouseMove={() => { if (i !== at) setActive(i); }} className="sl-r" style={{ minHeight: 44, padding: '4px 8px', borderRadius: 8, cursor: 'pointer', background: i === at ? 'var(--sl-mute-soft)' : 'transparent', color: 'var(--g-text-hi)' }}>
                    <Sq size={28} colour={GROUP_DOT[c.group] || null}>{c.initials}</Sq>
                    <span className="truncate" style={{ flex: 1, fontSize: 14, fontWeight: isSel ? 600 : 400, color: isSel ? 'var(--g-text-max)' : undefined }} title={c.name}>{c.name}</span>
                    <span className="sl-d truncate" style={{ fontSize: 12, maxWidth: 120 }} title={c.role}>{c.role}</span>
                    {isSel && <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d="M20 6L9 17l-5-5" /></svg>}
                  </div>
                );
              })}
              {list.length === 0 && <div className="sl-d" role="status" style={{ padding: 12, textAlign: 'center', fontSize: 13 }}>Nobody matches &quot;{search.trim()}&quot;.</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
