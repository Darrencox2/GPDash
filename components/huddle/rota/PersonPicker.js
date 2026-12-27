'use client';
// Whose rota: a button in the page top that opens a searchable list.
import { useEffect, useRef, useState } from 'react';
import { Sq } from '@/components/ui/slate';
import { personName } from './helpers';

const GROUP_DOT = { gp: '#6366f1', nursing: '#10b981', allied: '#8b5cf6' };

export default function PersonPicker({ clinicians, selected, onSelect }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const inputRef = useRef(null);
  const close = () => { setOpen(false); setSearch(''); };

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); setSearch(''); } };
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey); };
  }, [open]);

  const q = search.trim().toLowerCase();
  const list = q ? clinicians.filter((c) => c.name.toLowerCase().includes(q) || (c.initials || '').toLowerCase().includes(q)) : clinicians;

  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className="sl-btn" aria-haspopup="listbox" aria-expanded={open} title="Choose whose rota to show" onClick={() => (open ? close() : setOpen(true))} style={{ maxWidth: '100%' }}>
        <span className="truncate">{selected ? personName(selected) : 'Select clinician...'}</span>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', opacity: 0.7 }}><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <>
          <div aria-hidden="true" onClick={close} style={{ position: 'fixed', inset: 0, zIndex: 39 }} />
          <div className="sl-panel left-0 md:left-auto md:right-0" style={{ position: 'absolute', top: 'calc(100% + 6px)', zIndex: 40, width: 320, maxWidth: 'calc(100vw - 24px)', boxShadow: '0 16px 40px rgba(0,0,0,0.45)' }}>
            <div style={{ padding: 8, borderBottom: '1px solid var(--sl-line)' }}>
              <input
                ref={inputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && list.length > 0) { onSelect(list[0]); close(); } }}
                placeholder="Type to search..."
                aria-label="Search clinicians"
                className="w-full focus:outline-none"
                style={{ minHeight: 40, padding: '0 10px', borderRadius: 8, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }}
              />
            </div>
            <div role="listbox" aria-label="Clinicians" style={{ maxHeight: 320, overflowY: 'auto', padding: 4 }}>
              {list.map((c) => (
                <button key={c.id} type="button" role="option" aria-selected={c.id === selected?.id} onClick={() => { onSelect(c); close(); }} className="w-full text-left sl-r" style={{ minHeight: 44, padding: '4px 8px', borderRadius: 8, border: 0, cursor: 'pointer', background: c.id === selected?.id ? 'var(--sl-mute-soft)' : 'transparent', color: 'var(--g-text-hi)' }}>
                  <Sq size={28} colour={GROUP_DOT[c.group] || null}>{c.initials}</Sq>
                  <span className="truncate" style={{ flex: 1, fontSize: 14 }}>{c.name}</span>
                  <span className="sl-d truncate" style={{ fontSize: 12, maxWidth: 120 }}>{c.role}</span>
                </button>
              ))}
              {list.length === 0 && <div className="sl-d" style={{ padding: 12, textAlign: 'center', fontSize: 13 }}>No matches</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
