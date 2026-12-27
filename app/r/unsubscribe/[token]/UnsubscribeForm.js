'use client';
// The interactive half of the unsubscribe page.
//
// Nothing happens on load. The opt-out is a POST triggered by a button,
// because a link that acts on GET would be fired by mail scanners and Safe
// Links without anyone choosing to click it.
//
// After it succeeds, an Undo stays on screen. A misclick in an email footer
// is common and, without an undo, the only way back is to email the practice
// and ask an administrator to re-add you.

import { useState } from 'react';
import { Notice } from '@/app/_lib/public-ui';

const H1 = { fontFamily: 'var(--font-heading)', margin: '0 0 12px', fontSize: 24, fontWeight: 500, color: 'var(--g-text-max)', lineHeight: 1.2 };
const P = { margin: '0 0 14px', fontSize: 15, lineHeight: 1.6, color: 'var(--g-text-soft)' };
const SMALL = { margin: '16px 0 0', fontSize: 13, lineHeight: 1.55, color: 'var(--g-text-mid)' };
const STRONG = { color: 'var(--g-text-max)', fontWeight: 600, overflowWrap: 'anywhere' };
const LINK = { fontSize: 'inherit', display: 'inline', textAlign: 'left' };

export default function UnsubscribeForm({ token, email, practiceName, reportNames, cadence, alreadyOff }) {
  const [state, setState] = useState(alreadyOff ? 'done' : 'idle');
  const [scope, setScope] = useState(null);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const what = reportNames.length === 0 ? 'a report'
    : reportNames.length === 1 ? reportNames[0]
    : `${reportNames.slice(0, -1).join(', ')} and ${reportNames[reportNames.length - 1]}`;

  // `busy` is separate from which screen is showing, so pressing a button
  // on the "unsubscribed" screen does not flick back to the question while
  // the request is in flight, and a failure leaves the screen where it was.
  const post = async (chosenScope) => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/v4/public/unsubscribe/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: chosenScope }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || `the server answered ${res.status}`);
      setScope(chosenScope); setPaused(!!json.paused); setState('done');
    } catch (err) {
      const why = err.message || 'the server could not be reached';
      setError(state === 'done'
        ? `The other reports were not stopped: ${why}. Try again in a moment.`
        : `You have not been unsubscribed: ${why}. Try again in a moment.`);
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/v4/public/unsubscribe/${encodeURIComponent(token)}/undo`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || `the server answered ${res.status}`);
      setState('idle'); setScope(null); setPaused(false);
    } catch (err) {
      setError(`That could not be undone: ${err.message || 'the server could not be reached'}. You are still unsubscribed.`);
    } finally {
      setBusy(false);
    }
  };

  const working = busy;


  if (state === 'done') {
    return (
      <>
        <h1 style={H1}>You have been unsubscribed</h1>
        <p style={P}>
          {scope === 'practice'
            ? <>We will stop sending <strong style={STRONG}>all</strong> report emails from {practiceName} to <strong style={STRONG}>{email}</strong>.</>
            : <>We will stop sending {what} to <strong style={STRONG}>{email}</strong>.</>}
        </p>
        {paused && (
          <Notice tone="mute" style={{ marginBottom: 14 }}>
            You were the last person on that schedule, so it has been switched off.
          </Notice>
        )}
        {error && <Notice tone="short" style={{ marginBottom: 14 }}>{error}</Notice>}
        {scope !== 'practice' && (
          <>
            <p style={P}>If {practiceName} sends you other reports, those will still arrive.</p>
            <button type="button" onClick={() => post('practice')} disabled={working} className="sl-btn w-full" style={{ whiteSpace: 'normal', padding: '8px 14px', lineHeight: 1.3 }}>
              Stop all report emails from {practiceName}
            </button>
          </>
        )}
        <p style={SMALL}>
          Changed your mind?{' '}
          <button type="button" onClick={undo} disabled={working} className="sl-link" style={LINK}>
            Undo and start receiving it again
          </button>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 style={H1}>Stop sending this to you?</h1>
      <p style={P}>
        <strong style={STRONG}>{email}</strong> currently receives {what} from <strong style={STRONG}>{practiceName}</strong>
        {cadence === 'daily' ? ' every day' : cadence === 'weekly' ? ' every week'
          : cadence === 'fortnightly' ? ' every two weeks' : cadence ? ' every month' : ''}.
      </p>
      <p style={P}>Nothing has changed yet. Press a button to stop it.</p>

      {error && <Notice tone="short" style={{ marginBottom: 14 }}>{error}</Notice>}

      <button type="button" onClick={() => post('schedule')} disabled={working} aria-busy={working || undefined} className="sl-btn sl-btn-primary w-full">
        {working ? 'Working…' : 'Stop sending this'}
      </button>
      <button type="button" onClick={() => post('practice')} disabled={working} className="sl-btn w-full" style={{ marginTop: 10, whiteSpace: 'normal', padding: '8px 14px', lineHeight: 1.3 }}>
        Stop all reports from {practiceName}
      </button>

      <p style={SMALL}>
        Whoever set this report up will be told that you opted out, so they know the list changed.
        Your address is not shared with anyone else.
      </p>
    </>
  );
}
