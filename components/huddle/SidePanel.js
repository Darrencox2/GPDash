'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// SidePanel: the right-side slide-out used across the dashboard (clinician
// slots, a day's capacity, Who's in settings, Buddy cover history).
//
// Rendered through a portal into document.body so `position: fixed` is
// measured from the viewport, whatever the panel was opened from.
//
// It is a modal dialog: focus moves into it when it opens, Tab stays inside
// it, Escape or a click on the scrim closes it, and focus goes back to
// whatever opened it.
//
// Props:
//  - open: boolean
//  - onClose: () => void
//  - onBack: () => void (optional). Shows a back arrow before the title, for
//    a panel that is one step into a stack. Close still closes everything.
//  - title: string | node
//  - subtitle: string | node (optional)
//  - accent: colour of the stripe down the panel's leading edge
//  - width: 'sm' | 'md' | 'lg' (320 / 400 / 480px, never wider than the screen)
//  - children: the body, which scrolls

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

const iconBtn = { width: 44, minWidth: 44, padding: 0, flex: 'none' };

// What makes an overlay a modal dialog, for the side panel and for any
// small dialog beside it: focus moves in when it opens, Tab stays inside,
// Escape closes, the page behind does not scroll, and focus goes back to
// whatever opened it. `ref` is the dialog element (tabIndex -1).
export function useModalFocus(ref, open, onClose) {
  // The latest onClose, read by the key handler. Callers pass a new arrow
  // each render; keying the effect on it re-ran the focus move on every
  // render and pulled focus out of whatever was being typed in.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    const onKey = (e) => {
      // A confirmation opened from inside the dialog sits on top of it and
      // owns the keyboard until it is answered.
      if (document.querySelector('[data-ui-dialog]')) return;
      if (e.key === 'Escape') { closeRef.current?.(); return; }
      if (e.key !== 'Tab') return;
      const root = ref.current;
      if (!root) return;
      const items = Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) { e.preventDefault(); root.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      const inside = root.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => { if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus(); }, 50);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    };
  }, [ref, open]);
}

export default function SidePanel({ open, onClose, onBack, title, subtitle, accent = 'var(--accent-2)', width = 'md', children }) {
  const panelRef = useRef(null);
  // Portals can only render after mount (there is no document.body on the
  // server). This flips on the first client-side effect.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  useModalFocus(panelRef, open && mounted, onClose);

  if (!open || !mounted) return null;

  const widthPx = width === 'sm' ? 320 : width === 'lg' ? 480 : 400;

  const panel = (
    <div className="fixed inset-0 z-50 flex justify-end sl-page" style={{ animation: 'sp-fade-in 0.15s ease-out' }}>
      {/* Scrim: click anywhere outside to close */}
      <div className="flex-1" style={{ background: 'rgba(2,6,23,0.55)' }} onClick={onClose} />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Details'}
        className="flex flex-col h-full outline-none relative"
        style={{
          width: widthPx,
          maxWidth: '100vw',
          background: 'var(--g-panel)',
          borderLeft: '1px solid var(--sl-edge)',
          boxShadow: '-16px 0 40px -12px rgba(0,0,0,0.45)',
          animation: 'sp-slide-in 0.2s cubic-bezier(0.32, 0.72, 0, 1)',
        }}
      >
        {/* The accent links the panel back to the thing that was clicked. */}
        <div aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: accent }} />

        <div className="flex items-center flex-shrink-0" style={{ gap: 10, padding: '12px 14px 12px 20px', borderBottom: '1px solid var(--sl-line)' }}>
          {onBack && (
            <button type="button" onClick={onBack} className="sl-btn" style={{ ...iconBtn, marginLeft: -6 }} aria-label="Back" title="Back">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
            </button>
          )}
          <div className="min-w-0 flex-1" style={{ lineHeight: 1.3 }}>
            {typeof title === 'string' ? <h2 className="sl-title truncate" title={title}>{title}</h2> : title}
            {subtitle && (typeof subtitle === 'string'
              ? <div className="sl-d" style={{ fontSize: 13, marginTop: 1 }}>{subtitle}</div>
              : <div style={{ marginTop: 1 }}>{subtitle}</div>)}
          </div>
          <button type="button" onClick={onClose} className="sl-btn" style={iconBtn} aria-label="Close" title="Close (Esc)">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto" style={{ scrollbarWidth: 'thin' }}>
          {children}
        </div>
      </div>
      <style>{`
        @keyframes sp-slide-in { from { transform: translateX(100%); } to { transform: translateX(0); } }
        @keyframes sp-fade-in { from { opacity: 0; } to { opacity: 1; } }
      `}</style>
    </div>
  );

  return createPortal(panel, document.body);
}
