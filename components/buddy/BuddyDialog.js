'use client';
// The dialog shell for Buddy cover: the reassign dialog (centred) and the
// change history (a drawer on the right). One behaviour for both: drawn on
// document.body so no panel can clip it, focus moves in and stays in, Escape
// and a click outside close it, and focus goes back to the button that
// opened it.
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function BuddyDialog({ open, onClose, title, sub = null, side = false, locked = false, footer = null, children }) {
  const boxRef = useRef(null);
  const openerRef = useRef(null);
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  // Latest onClose / locked without re-running the open effect, which would
  // steal focus back to the first field on every parent render.
  const live = useRef({ onClose, locked });
  live.current = { onClose, locked };

  useEffect(() => {
    if (!open || !mounted) return undefined;
    openerRef.current = document.activeElement;
    const box = boxRef.current;
    const first = box?.querySelector('[data-autofocus]') || box?.querySelector(FOCUSABLE) || box;
    first?.focus?.();
    const onKey = (e) => {
      if (e.key === 'Escape') { if (!live.current.locked) { e.stopPropagation(); live.current.onClose?.(); } return; }
      if (e.key !== 'Tab' || !box) return;
      const items = [...box.querySelectorAll(FOCUSABLE)];
      if (!items.length) { e.preventDefault(); return; }
      const firstItem = items[0]; const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === firstItem || document.activeElement === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); firstItem.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      const el = openerRef.current; openerRef.current = null;
      if (el && typeof el.focus === 'function' && document.contains(el)) el.focus();
    };
  }, [open, mounted]);

  if (!open || !mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && !locked) onClose?.(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 1200, display: 'flex', background: 'rgba(2,6,23,0.62)',
        justifyContent: side ? 'flex-end' : 'center', alignItems: side ? 'stretch' : 'center', padding: side ? 0 : 16,
      }}
    >
      <style>{'@keyframes bdIn { from { opacity: 0 } to { opacity: 1 } } [data-buddy-dialog] { animation: bdIn 0.14s ease-out } @media (prefers-reduced-motion: reduce) { [data-buddy-dialog] { animation: none } }'}</style>
      <div
        ref={boxRef} data-buddy-dialog role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        className="sl-page"
        style={{
          display: 'flex', flexDirection: 'column', background: 'var(--g-panel)', outline: 'none',
          boxShadow: '0 24px 64px -16px rgba(0,0,0,0.6)',
          ...(side
            ? { width: 'min(440px, 100%)', height: '100%', borderLeft: '1px solid var(--sl-edge)' }
            : { width: 'min(480px, 100%)', maxHeight: 'calc(100dvh - 32px)', border: '1px solid var(--sl-edge)', borderRadius: 16 }),
        }}
      >
        <div className="sl-sb" style={{ alignItems: 'flex-start', padding: '18px 20px 14px', borderBottom: '1px solid var(--sl-line)', flex: 'none' }}>
          <div className="min-w-0">
            <h2 id={titleId} className="sl-title" style={{ fontSize: 20 }}>{title}</h2>
            {sub && <div className="sl-d" style={{ fontSize: 13, marginTop: 3, lineHeight: 1.45 }}>{sub}</div>}
          </div>
          <button type="button" aria-label="Close" onClick={() => { if (!locked) onClose?.(); }} disabled={locked}
            className="sl-btn" style={{ minHeight: 44, width: 44, padding: 0, flex: 'none', margin: '-6px -8px 0 0', background: 'transparent', border: 0 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto' }}>{children}</div>
        {footer && <div className="sl-r" style={{ justifyContent: 'flex-end', gap: 8, padding: '14px 20px 18px', flex: 'none', flexWrap: 'wrap' }}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
