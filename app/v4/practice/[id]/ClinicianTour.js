'use client';

// The first-visit tour of the team table. It rings the next thing to do
// and puts a small note beside it, and never blocks the page: every click
// still reaches the control underneath. The table owns which step is
// showing and hands over the elements to point at; this only draws the
// note for that step, measured live so it follows its target on scroll.
//
// Props:
//   step       'quick' | 'sort' | 'days' | 'buddy' | null
//   targets    { quick, days, grid, buddy } refs to the elements
//   stepIndex  the N in "Step N of 4"
//   totalSteps
//   primaryLabel / onPrimary  the main button
//   onSkip     dismiss the whole tour

import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';

const COPY = {
  quick: {
    title: 'Start here: give everyone a role',
    body: 'Most of the team arrives from EMIS without a role. Quick role setup goes through them a role at a time, so the whole list is sorted in a few clicks.',
    place: 'below',
  },
  sort: {
    title: 'Finish the rest',
    body: 'A few people still need a role. Choose one in the Role column of each marked row, or tick several rows and set them together.',
    place: 'above',
  },
  days: {
    title: 'Check their working days',
    body: 'Everyone has a role. Open Working days to confirm who works which sessions. Buddy cover is worked out from it.',
    place: 'below',
  },
  buddy: {
    title: 'Confirm who is in buddy cover',
    body: 'Last thing: switch Buddy cover on for the clinicians who receive results. They are the ones who need cover when they are away.',
    place: 'above',
  },
};

export default function ClinicianTour({ step, targets, stepIndex, totalSteps, primaryLabel, onPrimary, onSkip }) {
  const [rect, setRect] = useState(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const measure = useCallback(() => {
    const ref = step && targets[targetKey(step)];
    const node = ref && ref.current;
    if (!node) { setRect(null); return; }
    const r = node.getBoundingClientRect();
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [step, targets]);

  useEffect(() => {
    if (!step) return;
    // Bring the target into view, then measure (and keep measuring on
    // scroll/resize so the ring + callout track the target).
    const ref = targets[targetKey(step)];
    if (ref && ref.current) {
      try { ref.current.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
    }
    measure();
    const t1 = setTimeout(measure, 120);
    const t2 = setTimeout(measure, 420);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(t1); clearTimeout(t2);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [step, measure, targets]);

  if (!mounted || !step || !rect || typeof document === 'undefined') return null;
  const copy = COPY[step];
  if (!copy) return null;

  // Callout placement: below or above the target, clamped to the viewport.
  const calloutW = 340;
  const gap = 14;
  let calloutLeft = rect.left + rect.width / 2 - calloutW / 2;
  calloutLeft = Math.max(12, Math.min(calloutLeft, window.innerWidth - calloutW - 12));
  const below = copy.place === 'below';
  const calloutTop = below ? rect.top + rect.height + gap : null;
  const calloutBottom = below ? null : window.innerHeight - rect.top + gap;

  const layer = (
    <>
      <style>{'@keyframes ctRing { 0%,100% { box-shadow: 0 0 0 2px var(--accent-2, #6366f1), 0 0 0 5px rgba(99,102,241,0.35); } 50% { box-shadow: 0 0 0 2px var(--accent-2, #6366f1), 0 0 0 10px rgba(99,102,241,0); } }'}</style>

      {/* The ring round the target. It takes no clicks, so they reach the
          real control underneath. */}
      <div aria-hidden="true"
        style={{
          position: 'fixed', zIndex: 1200, pointerEvents: 'none',
          top: rect.top - 5, left: rect.left - 5, width: rect.width + 10, height: rect.height + 10,
          borderRadius: 12, animation: 'ctRing 1.8s ease-in-out infinite',
        }}
      />

      <div role="dialog" aria-label={`Tour, step ${stepIndex} of ${totalSteps}: ${copy.title}`} className="sl-panel sl-page"
        style={{
          position: 'fixed', zIndex: 1201, width: calloutW, maxWidth: 'calc(100vw - 24px)', left: calloutLeft,
          ...(below ? { top: calloutTop } : { bottom: calloutBottom }),
          background: 'var(--g-panel)', borderColor: 'var(--accent-2, #6366f1)', padding: '14px 16px',
        }}>
        <div className="sl-k" style={{ marginBottom: 4 }}>Step {stepIndex} of {totalSteps}</div>
        <div className="sl-h" style={{ fontSize: 16, fontWeight: 500, color: 'var(--g-text-max)', marginBottom: 4 }}>{copy.title}</div>
        <p style={{ margin: '0 0 12px', lineHeight: 1.5, color: 'var(--g-text-soft)' }}>{copy.body}</p>
        <div className="sl-sb">
          {onPrimary ? <button type="button" className="sl-btn sl-btn-sm sl-btn-primary" onClick={onPrimary}>{primaryLabel}</button> : <span />}
          <button type="button" className="sl-link" onClick={onSkip}>Skip the tour</button>
        </div>
      </div>
    </>
  );

  return createPortal(layer, document.body);
}

function targetKey(step) {
  if (step === 'quick') return 'quick';
  if (step === 'sort') return 'grid';
  if (step === 'days') return 'days';
  if (step === 'buddy') return 'buddy';
  return 'quick';
}
