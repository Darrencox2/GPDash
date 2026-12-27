'use client';
export const dynamic = 'force-dynamic';

// /v4/onboarding/create-practice
//
// Smoother create-practice flow. The user either:
//   1. Types their practice name → live search via OpenPrescribing
//   2. Pastes their ODS code → direct lookup
//
// On selection we check the practices table (via the
// check_practice_exists_by_ods RPC, which bypasses RLS so the user
// learns about practices they're not a member of). If the practice
// is already on GPDash, we show "Contact your practice owner" and
// don't allow creation. Otherwise we auto-fill name + ODS + list size
// and one-click create.
//
// Region field has been dropped — it's not on the form because we
// don't have a reliable way to derive it cheaply, and it isn't used
// for any product feature except as a label. The setup wizard can
// fill it later if the user cares.

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/utils/supabase/client';
import { AuthCard, primaryButton, quietButton } from '../../_lib/auth-ui';
import { Notice, Spinner, TextField, plural } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';
import { Seg } from '@/components/ui/slate';

export default function CreatePracticePage() {
  const router = useRouter();
  const supabase = createClient();
  const [mode, setMode] = useState('name'); // 'name' | 'ods' | 'manual'
  const [error, setError] = useState('');
  const errorRef = useErrorFocus(error);
  // Asking to join a practice that already exists.
  const [joinState, setJoinState] = useState(null); // null | 'requested' | 'already_pending' | 'already_member'
  const [joinMessage, setJoinMessage] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState('');

  const askToJoin = async () => {
    setJoinBusy(true); setJoinError('');
    const { data, error: err } = await supabase.rpc('request_to_join_practice', {
      p_practice_id: dupCheck?.practice_id,
      p_message: joinMessage.trim() || null,
    });
    setJoinBusy(false);
    if (err) { setJoinError(err.message ? `The request could not be sent: ${err.message}` : 'The request could not be sent. Try again in a moment.'); return; }
    setJoinState(data?.status || 'requested');
  };

  // Search-by-name state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);

  // Search-by-ODS state (single result, lookup on submit)
  const [odsInput, setOdsInput] = useState('');
  const [odsLookupBusy, setOdsLookupBusy] = useState(false);

  // Manual-entry state — the fallback when the NHS lookup is unavailable
  // or a practice cannot be found. Name is required; ODS code and list
  // size are optional (the setup wizard can fill the rest later).
  const [manualName, setManualName] = useState('');
  const [manualOds, setManualOds] = useState('');
  const [manualListSize, setManualListSize] = useState('');

  // Selected practice (after the user picks one from results or
  // completes an ODS lookup). null = nothing picked yet.
  const [picked, setPicked] = useState(null);
  // Result of the duplicate check on the picked practice. null means
  // "haven't checked yet" or "no practice picked"; { exists: bool, ... }
  // when we have a result.
  const [dupCheck, setDupCheck] = useState(null);
  const [dupCheckBusy, setDupCheckBusy] = useState(false);

  // Final create state
  const [creating, setCreating] = useState(false);

  // ─── Live search by name ─────────────────────────────────────────────
  // Debounced — fires 300ms after the user stops typing. < 2 chars is
  // a no-op since the API rejects short queries anyway.
  const searchTimer = useRef(null);
  useEffect(() => {
    if (mode !== 'name') return;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (!query || query.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    searchTimer.current = setTimeout(async () => {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 12000);
      try {
        const res = await fetch(`/api/practice-lookup?q=${encodeURIComponent(query.trim())}`, { signal: ctrl.signal });
        const json = await res.json();
        setSearchResults(json.practices || []);
        setError('');
      } catch (e) {
        setSearchResults([]);
        setError(e?.name === 'AbortError'
          ? 'The NHS practice lookup is taking too long to respond. Try again in a moment, or look the practice up by its ODS code.'
          : 'The NHS practice lookup could not be reached. Try again in a moment, or enter the details yourself.');
      } finally {
        clearTimeout(to);
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(searchTimer.current);
  }, [query, mode]);

  // ─── ODS direct lookup ───────────────────────────────────────────────
  // Hits the practice-lookup API, which tries OpenPrescribing first and
  // falls back to NHS ODS (which resolves the code exactly, not by substring).
  // The API treats ODS codes as a substring search (the user might type
  // "L83012" and we'd match practices whose code contains that string),
  // so we filter for an exact match below.
  const lookupByOds = async () => {
    const code = odsInput.trim().toUpperCase();
    if (!code) return;
    setError('');
    setOdsLookupBusy(true);
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(`/api/practice-lookup?q=${encodeURIComponent(code)}`, { signal: ctrl.signal });
      const json = await res.json();
      const exact = (json.practices || []).find(p => p.odsCode?.toUpperCase() === code);
      if (!exact) {
        setError(`No NHS practice has the ODS code ${code}. Check the code, or search by name instead.`);
      } else {
        await pickPractice(exact);
      }
    } catch (e) {
      setError(e?.name === 'AbortError'
        ? 'The NHS practice lookup is taking too long to respond. Try again in a moment.'
        : 'The NHS practice lookup could not be reached. Try again in a moment, or search by name.');
    } finally {
      clearTimeout(to);
      setOdsLookupBusy(false);
    }
  };

  // Postcode lookup state. Runs in parallel with the duplicate check —
  // the user can hit Create as soon as the dup check returns; we'll
  // include whichever postcode we have at that moment (or null if it
  // hasn't returned yet, which is fine because the setup wizard will
  // still ask).
  const [postcodeLookup, setPostcodeLookup] = useState(null); // null = not started, '' = none found, 'BS25 1AA' = found
  const [postcodeBusy, setPostcodeBusy] = useState(false);

  // ─── User picks a practice from results ──────────────────────────────
  // Triggers TWO server-side calls in parallel:
  //   1. Duplicate check via check_practice_exists_by_ods (RLS-bypassing
  //      so the user learns about practices they're not a member of).
  //   2. Postcode reverse-geocode via /api/v4/lookup-practice-postcode
  //      (ODS → lat/lng via OpenPrescribing → postcode via postcodes.io).
  //      Spares the user from typing a postcode the system can already
  //      derive. Fails gracefully — we just create with postcode=null
  //      and the setup wizard asks like before.
  const pickPractice = async (practice) => {
    setPicked(practice);
    setError('');
    setDupCheck(null);
    setPostcodeLookup(null);
    if (!practice.odsCode) {
      setDupCheck({ exists: false });
      return;
    }

    // Fire both lookups in parallel and update state independently.
    setDupCheckBusy(true);
    setPostcodeBusy(true);

    // 1. Duplicate check
    supabase.rpc('check_practice_exists_by_ods', { ods: practice.odsCode })
      .then(({ data, error: err }) => {
        setDupCheckBusy(false);
        if (err) { setError(`Could not check whether this practice is already on GPDash: ${err.message}`); return; }
        setDupCheck(data || { exists: false });
      });

    // 2. Postcode lookup (best-effort, never blocks creation)
    fetch(`/api/v4/lookup-practice-postcode?ods=${encodeURIComponent(practice.odsCode)}`)
      .then(r => r.ok ? r.json() : null)
      .then(json => {
        setPostcodeBusy(false);
        setPostcodeLookup(json?.postcode || '');
      })
      .catch(() => {
        setPostcodeBusy(false);
        setPostcodeLookup('');
      });
  };

  // ─── Manual entry ────────────────────────────────────────────────────
  // Fallback path: the user types their own details, and we hand them to
  // the same pickPractice flow. If they supply an ODS code we still run
  // the duplicate check and best-effort postcode lookup; without one we
  // skip both (pickPractice handles that) and the setup wizard asks later.
  const submitManual = () => {
    const name = manualName.trim();
    if (!name) { setError('Enter your practice name.'); return; }
    const ods = manualOds.trim().toUpperCase();
    const sizeNum = parseInt(manualListSize.replace(/[^0-9]/g, ''), 10);
    setError('');
    pickPractice({
      name,
      odsCode: ods || null,
      listSize: Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : null,
      existsInDatabase: false,
      manualEntry: true,
    });
  };

  const reset = () => {
    setPicked(null);
    setDupCheck(null);
    setPostcodeLookup(null);
    setError('');
  };

  // ─── Create ──────────────────────────────────────────────────────────
  const create = async () => {
    if (!picked || !dupCheck || dupCheck.exists) return;
    setCreating(true);
    setError('');
    const { data: practiceId, error: err } = await supabase.rpc('create_practice_with_owner', {
      practice_name: picked.name,
      ods_code: picked.odsCode || null,
      region: null, // dropped from this form — setup wizard fills later if needed
      // Postcode reverse-geocoded from ODS via /api/v4/lookup-practice-postcode.
      // Empty string from the lookup means "tried but couldn't find" — pass null
      // so the setup wizard knows to ask.
      postcode: postcodeLookup || null,
      list_size: picked.listSize ?? null,
      online_consult_tool: null,
    });
    if (err) {
      setError(`The practice could not be created: ${err.message}`);
      setCreating(false);
      return;
    }
    // New practices land in the setup wizard rather than the dashboard.
    // The wizard walks them through TeamNet, EMIS/CSV, demand, and
    // invites — only when they finish does it set setup_completed_at
    // and redirect them through to /p/<slug>. (The /p/[slug] server
    // component also enforces this redirect for owners/admins, so
    // even if they navigate away mid-wizard they'll be brought back.)
    router.push(`/v4/onboarding/setup/${practiceId}`);
    router.refresh();
  };

  // ─── Render: nothing picked yet → show search ────────────────────────
  if (!picked) {
    return (
      <AuthCard
        title="Find your practice"
        subtitle="We match it against the NHS list of practices so you do not have to type the details in."
        width={480}
      >
        {error && <Notice tone="short" id="practice-error" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}

        <div style={{ marginBottom: 16 }}>
          <Seg
            label="How to find your practice" value={mode} onChange={setMode}
            options={[{ id: 'name', label: 'By name' }, { id: 'ods', label: 'By ODS code' }, { id: 'manual', label: 'Enter it myself' }]}
          />
        </div>

        {mode === 'name' && (
          <div>
            <TextField
              id="practice-search" label="Practice name" type="search" autoComplete="off"
              value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="For example, Winscombe" autoFocus style={{ marginBottom: 0 }}
              describedBy="practice-search-status"
            />
            <div id="practice-search-status" role="status" className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, marginTop: 8, minHeight: 20 }}>
              {searching && 'Searching the NHS list…'}
              {!searching && query.trim().length >= 2 && searchResults.length === 0 && !error && (
                <>
                  No NHS practice matches &ldquo;{query}&rdquo;. Try a different spelling, or{' '}
                  <button type="button" className="sl-link" onClick={() => { setManualName(query.trim()); setMode('manual'); }}>enter the details yourself</button>.
                </>
              )}
              {!searching && searchResults.length > 0 && `${plural(Math.min(searchResults.length, 8), 'match', 'matches')}${searchResults.length > 8 ? ', keep typing to narrow it down' : ''}`}
            </div>
            {searchResults.length > 0 && (
              <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {searchResults.slice(0, 8).map(p => (
                  <li key={p.odsCode}><ResultButton practice={p} onClick={() => pickPractice(p)} /></li>
                ))}
              </ul>
            )}
          </div>
        )}

        {mode === 'ods' && (
          <form onSubmit={(e) => { e.preventDefault(); lookupByOds(); }}>
            <TextField
              id="practice-ods" label="ODS code" type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              value={odsInput} onChange={(e) => setOdsInput(e.target.value.toUpperCase())}
              placeholder="For example, L83012" maxLength={10} autoFocus
              inputStyle={{ fontFamily: 'var(--font-mono)' }}
              hint={<>Not sure of it? Search by name instead, or look it up on the <a href="https://www.odsportal.digital.nhs.uk/" target="_blank" rel="noopener noreferrer" className="sl-link">NHS ODS Portal</a> (opens in a new tab).</>}
            />
            <button type="submit" disabled={!odsInput.trim() || odsLookupBusy} aria-busy={odsLookupBusy || undefined} className={primaryButton}>
              {odsLookupBusy ? 'Looking up…' : 'Look up practice'}
            </button>
          </form>
        )}

        {mode === 'manual' && (
          <form onSubmit={(e) => { e.preventDefault(); submitManual(); }}>
            <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.5, margin: '0 0 16px' }}>
              Use this if the NHS lookup cannot find your practice or is not responding. Only the
              name is needed now; you can add or correct the rest later in Practice settings.
            </p>
            <TextField
              id="practice-manual-name" label="Practice name" type="text" required autoComplete="organization"
              value={manualName} onChange={(e) => setManualName(e.target.value)}
              placeholder="For example, Winscombe & Banwell Family Practice" autoFocus
            />
            <TextField
              id="practice-manual-ods" label="ODS code" optional type="text" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              value={manualOds} onChange={(e) => setManualOds(e.target.value.toUpperCase())}
              placeholder="For example, L83012" maxLength={10} inputStyle={{ fontFamily: 'var(--font-mono)' }}
            />
            <TextField
              id="practice-manual-size" label="List size" optional type="text" inputMode="numeric" autoComplete="off"
              value={manualListSize} onChange={(e) => setManualListSize(e.target.value)}
              placeholder="For example, 11000" hint="The number of registered patients."
            />
            <button type="submit" disabled={!manualName.trim()} className={primaryButton}>Continue</button>
          </form>
        )}

        <div style={{ textAlign: 'center', marginTop: 8 }}>
          <Link href="/v4/dashboard" className="sl-link" style={linkRow}>Back to your practices</Link>
        </div>
      </AuthCard>
    );
  }

  // ─── Render: practice picked → show confirm or duplicate warning ─────
  const asked = joinState === 'requested' || joinState === 'already_pending';
  return (
    <AuthCard title={dupCheck?.exists ? 'This practice is already on GPDash' : 'Is this your practice?'} width={480}>
      {error && <Notice tone="short" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}

      {/* Practice card */}
      <div className="sl-in" style={{ padding: '12px 14px', marginBottom: 16 }}>
        <div style={{ fontSize: 16, color: 'var(--g-text-max)', fontWeight: 500, overflowWrap: 'anywhere' }}>{picked.name}</div>
        {(picked.pcnName || picked.icbName) && (
          <div style={{ fontSize: 13, color: 'var(--g-text-soft)', marginTop: 4 }}>
            {[picked.pcnName, picked.icbName].filter(Boolean).join(', ')}
          </div>
        )}
        {picked.odsCode && (
          <div className="sl-d" style={{ fontSize: 13, marginTop: 4 }}>
            ODS code <span className="sl-m" style={{ color: 'var(--g-text-hi)' }}>{picked.odsCode}</span>
            {picked.listSize ? `, ${picked.listSize.toLocaleString('en-GB')} patients` : null}
          </div>
        )}
        {/* Postcode auto-lookup result. We don't block creation on it —
            it's purely informational: lets the user see the system
            already knows where they are, so the setup wizard won't
            need to ask. Space is reserved so the card does not jump. */}
        {picked.odsCode && (
          <div className="sl-d" role="status" style={{ fontSize: 13, marginTop: 4, minHeight: 20 }}>
            {postcodeBusy && 'Looking up the postcode…'}
            {!postcodeBusy && postcodeLookup && <>Postcode <span className="sl-m" style={{ color: 'var(--g-text-hi)' }}>{postcodeLookup}</span></>}
          </div>
        )}
      </div>

      {dupCheckBusy && (
        <div className="sl-r sl-d" role="status" style={{ marginBottom: 16, minHeight: 44 }}>
          <Spinner size={18} label="Checking" /> Checking whether this practice is already on GPDash…
        </div>
      )}

      {!dupCheckBusy && dupCheck?.exists && (
        // Duplicate: explain and do not allow creation. Show the owner's
        // name so the user knows who will see the request.
        <div style={{ marginBottom: 16 }}>
          {asked ? (
            <Notice tone="ok" title={joinState === 'already_pending' ? 'You have already asked to join' : 'Request sent'}>
              Your request to join has gone{dupCheck.owner_name ? <> to <strong>{dupCheck.owner_name}</strong></> : ' to the people who run this practice'}.
              They will see it on their Users page, and the practice will appear in your list once they approve it.
            </Notice>
          ) : joinState === 'already_member' ? (
            <Notice tone="over" title="You are already a member">
              This practice is already in your list. <Link href="/v4/dashboard" className="sl-link">Go to your practices</Link>.
            </Notice>
          ) : (
            <>
              <p style={{ fontSize: 14, color: 'var(--g-text-soft)', lineHeight: 1.55, margin: '0 0 14px' }}>
                {dupCheck.owner_name
                  ? <>It is run by <strong style={{ color: 'var(--g-text-max)' }}>{dupCheck.owner_name}</strong>. Ask to join and they can approve you from the practice&rsquo;s Users page.</>
                  : <>Ask to join and whoever set it up can approve you from the practice&rsquo;s Users page.</>}
              </p>
              {/* Asking used to be impossible from here: the screen told
                  people to go and find the owner themselves, with no way
                  to make contact and nothing on the owner's side to see. */}
              {dupCheck.practice_id ? (
                <form onSubmit={(e) => { e.preventDefault(); askToJoin(); }}>
                  <TextField
                    id="join-message" label="Message" optional textarea rows={2}
                    value={joinMessage} onChange={(e) => setJoinMessage(e.target.value)}
                    placeholder="Say who you are, for example: new salaried GP starting in October"
                    error={joinError || undefined}
                  />
                  <button type="submit" disabled={joinBusy} aria-busy={joinBusy || undefined} className={primaryButton}>
                    {joinBusy ? 'Sending…' : 'Ask to join this practice'}
                  </button>
                </form>
              ) : (
                <Notice tone="tight">
                  Ask whoever set it up to invite you from the practice&rsquo;s Users page. They will need the email address you signed up with.
                </Notice>
              )}
            </>
          )}
        </div>
      )}

      {!dupCheckBusy && dupCheck && !dupCheck.exists && (
        // New practice: confirm and create
        <>
          <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.5, margin: '0 0 14px' }}>
            You will be its owner on GPDash. Next you are taken through setting it up.
          </p>
          <button type="button" onClick={create} disabled={creating} aria-busy={creating || undefined} className={primaryButton} style={{ marginBottom: 10 }}>
            {creating ? 'Creating…' : 'Create this practice'}
          </button>
        </>
      )}

      <button type="button" onClick={reset} className={quietButton}>Pick a different practice</button>
    </AuthCard>
  );
}

const linkRow = { display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 14 };

// ─── Small helpers ────────────────────────────────────────────────────
function ResultButton({ practice, onClick }) {
  // Practices already on GPDash can still be chosen: choosing one leads
  // to the "ask to join" screen.

  // Disambiguation line — handles the case where multiple practices
  // share a name (e.g. several "Horizon Health Centre"s across the
  // country). PCN is the most specific; ICB is broader; region broadest.
  // Show whichever is available, prefer PCN.
  const contextBits = [];
  if (practice.pcnName) contextBits.push(practice.pcnName);
  else if (practice.icbName) contextBits.push(practice.icbName);
  if (practice.regionName && !contextBits.length) contextBits.push(practice.regionName);

  return (
    <button type="button" onClick={onClick} className="sl-in hover:brightness-110" style={{ display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', cursor: 'pointer', color: 'var(--g-text-hi)', fontSize: 14, fontFamily: 'inherit' }}>
      <span style={{ display: 'block', fontWeight: 500, color: 'var(--g-text-max)', overflowWrap: 'anywhere' }}>{practice.name}</span>
      {contextBits.length > 0 && (
        <span style={{ display: 'block', fontSize: 13, color: 'var(--g-text-soft)', marginTop: 2 }}>{contextBits.join(', ')}</span>
      )}
      <span className="sl-d" style={{ display: 'flex', alignItems: 'center', gap: '4px 8px', flexWrap: 'wrap', fontSize: 13, marginTop: 4 }}>
        <span>ODS code <span className="sl-m">{practice.odsCode}</span>{practice.listSize ? `, ${practice.listSize.toLocaleString('en-GB')} patients` : null}</span>
        {practice.existsInDatabase && <span className="sl-chip sl-chip-tight">Already on GPDash</span>}
      </span>
    </button>
  );
}
