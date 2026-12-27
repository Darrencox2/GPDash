'use client';

// PracticeSetupForm — the Details setting: which practice this is (found
// by name in NHS data), its list size, postcode and web address. The
// postcode is looked up live (postcodes.io) to show the local authority,
// region and school holiday calendar. Each field saves when you leave it.
// Clearing the practice sits apart at the bottom, in a red-edged panel.

import { useState, useEffect, useRef } from 'react';
import { confirmDialog } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { lookupPostcode, isValidPostcodeFormat, formatPostcode } from '@/lib/postcode-lookup';
import { getSchoolHolidaysForLEA } from '@/lib/school-holidays-by-lea';
import SlugEditor from '../SlugEditor';
import { markSaved, NOT_ALLOWED } from '../settingsStore';
import { DANGER_QUIET, FIELD, FIELD_MONO, Facts, Note, PAD, PROSE, Row, SaveState } from '../parts';

// (Online consultation tool field was removed — it wasn't actually used
// for any logic, only stored. Demand upload always shows the AskMyGP
// flow regardless. The column is still in the schema but no longer
// surfaced in the UI.)

export default function PracticeSetupForm({ practiceId, practiceSlug, initial }) {
  const router = useRouter();
  const supabase = createClient();

  const [name, setName] = useState(initial.name);
  const [odsCode, setOdsCode] = useState(initial.odsCode);
  const [postcode, setPostcode] = useState(initial.postcode);
  const [listSize, setListSize] = useState(initial.listSize);
  const [region, setRegion] = useState(initial.region);
  const [lookup, setLookup] = useState(null); // postcodes.io result
  const [lookupBusy, setLookupBusy] = useState(false);
  // Practice name-search (separate from postcode lookup)
  const [practiceQuery, setPracticeQuery] = useState('');
  const [practiceCandidates, setPracticeCandidates] = useState([]);
  const [practiceMatchBusy, setPracticeMatchBusy] = useState(false);
  const [practiceMatchDebug, setPracticeMatchDebug] = useState(null);
  const [nhsSeedResult, setNhsSeedResult] = useState(null);
  // Show the search input only when no practice is currently selected, or
  // when the user clicks "Change practice"
  const [showSearch, setShowSearch] = useState(!initial.odsCode);
  // Extra context fetched from nhs_oc_baseline once we have an ODS code:
  // PCN/ICB/region/supplier — used in the rich "Your practice" display
  const [nhsDetails, setNhsDetails] = useState(null);
  // What is stored now, so leaving a box only saves a real change.
  const stored = useRef({ postcode: initial.postcode || '', listSize: String(initial.listSize || '') });
  const [savingField, setSavingField] = useState(null);
  const [savedField, setSavedField] = useState(null);
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState(!!initial.setupCompletedAt);

  // ─── Fetch NHS context (PCN/ICB/supplier) when ODS code is set ──
  useEffect(() => {
    if (!odsCode) {
      setNhsDetails(null);
      return;
    }
    (async () => {
      const { data } = await supabase
        .from('nhs_oc_baseline')
        .select('practice_name, supplier, pcn_name, icb_name, region_name, total, days_with_data, month')
        .eq('ods_code', odsCode)
        .order('month', { ascending: false })
        .limit(1)
        .maybeSingle();
      setNhsDetails(data || null);
    })();
  }, [odsCode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Postcode lookup (only postcodes.io for region/LEA) ──────────
  const lookupTimer = useRef(null);
  useEffect(() => {
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    if (!postcode || !isValidPostcodeFormat(postcode)) {
      setLookup(null);
      return;
    }
    lookupTimer.current = setTimeout(async () => {
      setLookupBusy(true);
      const result = await lookupPostcode(postcode);
      setLookupBusy(false);
      setLookup(result);
      if (result?.region && !region) setRegion(result.region);
    }, 400);
    return () => clearTimeout(lookupTimer.current);
  }, [postcode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Practice name search via OpenPrescribing ────────────────────
  const practiceSearchTimer = useRef(null);
  useEffect(() => {
    if (practiceSearchTimer.current) clearTimeout(practiceSearchTimer.current);
    if (!practiceQuery || practiceQuery.trim().length < 2) {
      setPracticeCandidates([]);
      return;
    }
    practiceSearchTimer.current = setTimeout(async () => {
      setPracticeMatchBusy(true);
      const res = await fetch(
        `/api/practice-lookup?q=${encodeURIComponent(practiceQuery.trim())}&currentPracticeId=${encodeURIComponent(practiceId)}`
      ).then(r => r.ok ? r.json() : null).catch(() => null);
      setPracticeMatchBusy(false);
      setPracticeCandidates(res?.practices || []);
      setPracticeMatchDebug(res?.debug || null);
    }, 350);
    return () => clearTimeout(practiceSearchTimer.current);
  }, [practiceQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Save helpers ─────────────────────────────────────────────────
  async function saveField(fieldKey, dbColumn, value) {
    setSavingField(fieldKey);
    setError('');
    const { data, error: err } = await supabase
      .from('practices')
      .update({ [dbColumn]: value })
      .eq('id', practiceId)
      .select('id');
    setSavingField(null);
    if (err || !data || data.length === 0) {
      setError(`The ${fieldKey} was not saved. ${err ? err.message : NOT_ALLOWED}`);
      return false;
    }
    markSaved();
    setSavedField(fieldKey);
    setTimeout(() => setSavedField(null), 1500);
    return true;
  }

  async function savePostcode() {
    const formatted = formatPostcode(postcode);
    setPostcode(formatted);
    if ((formatted || '') === stored.current.postcode) return;
    if (formatted && !isValidPostcodeFormat(formatted)) return; // said beside the box
    if (!(await saveField('postcode', 'postcode', formatted || null))) return;
    stored.current.postcode = formatted || '';
    if (lookup?.region && lookup.region !== region) {
      setRegion(lookup.region);
      await saveField('region', 'region', lookup.region);
    }
    // Also persist the geographic context derived from the postcode lookup —
    // these are needed by the demand predictor (weather location) and the
    // school holiday lookup. Saved once during setup so the dashboard
    // doesn't need to re-fetch postcodes.io on every load.
    if (lookup) {
      const updates = {};
      if (lookup.latitude != null) updates.latitude = lookup.latitude;
      if (lookup.longitude != null) updates.longitude = lookup.longitude;
      if (lookup.admin_district) updates.admin_district = lookup.admin_district;
      if (Object.keys(updates).length > 0) {
        await supabase
          .from('practices')
          .update(updates)
          .eq('id', practiceId);
      }
    }
  }

  async function saveListSize() {
    const n = parseInt(listSize, 10);
    if (Number.isNaN(n) || n <= 0) return; // said beside the box
    if (String(n) === stored.current.listSize) return;
    if (await saveField('list size', 'list_size', n)) stored.current.listSize = String(n);
  }

  // Apply NHS practice details to the form fields. One click = name + ODS +
  // list size (if available) all at once. User can still edit any of them
  // afterwards.
  async function selectPractice(p) {
    setSavingField('practice');
    setError('');
    const updates = {
      name: p.name,
      ods_code: p.odsCode,
    };
    if (p.listSize != null) updates.list_size = p.listSize;
    const { error: err } = await supabase
      .from('practices')
      .update(updates)
      .eq('id', practiceId);
    setSavingField(null);
    if (err) {
      setError(`The practice was not changed. ${err.message}`);
      return;
    }
    setName(p.name);
    setOdsCode(p.odsCode);
    if (p.listSize != null) { setListSize(p.listSize); stored.current.listSize = String(p.listSize); }
    markSaved();
    setSavedField('practice');
    setShowSearch(false); // hide search now that one is selected
    setPracticeQuery('');
    setPracticeCandidates([]);
    setTimeout(() => setSavedField(null), 1500);

    // Try to pre-seed demand predictions from NHS data (fire-and-forget —
    // no need to block the UI; result shows up in the demand banner below)
    fetch('/api/v4/seed-demand-from-nhs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ practiceId }),
    })
      .then(r => r.json())
      .then(result => {
        if (result.seeded) {
          setNhsSeedResult(result);
        } else if (result.reason && result.reason !== 'existing_settings_not_overwritten') {
          setNhsSeedResult({ seeded: false, reason: result.reason, message: result.message });
        }
      })
      .catch(e => console.warn('NHS seed call failed:', e));

    // Auto-fill postcode from OpenPrescribing's location data + postcodes.io
    // reverse-geocoding. Best-effort — falls back to manual entry if either
    // hop fails. Skip if we already have a postcode (don't trample existing).
    if (!postcode) {
      fetch(`/api/v4/lookup-practice-postcode?ods=${encodeURIComponent(p.odsCode)}`)
        .then(r => r.json())
        .then(async result => {
          if (result?.postcode) {
            // Save to DB and update local state — postcodes.io useEffect will
            // then run and populate the LEA / region info panel below.
            const { error: pcErr } = await supabase
              .from('practices')
              .update({ postcode: result.postcode })
              .eq('id', practiceId);
            if (!pcErr) {
              setPostcode(result.postcode);
              stored.current.postcode = result.postcode;
            }
          }
        })
        .catch(e => console.warn('Postcode auto-fill failed:', e));
    }

    router.refresh();
  }

  /**
   * Clear all practice-identifying data (ODS, name, list size, demand seed).
   * Used when the user wants to pick a different practice.
   */
  async function clearPractice() {
    if (!(await confirmDialog({
      title: 'Clear the practice details?',
      message: 'The name, ODS code and list size are removed, and so is the demand model that was built from NHS data. You will need to find the practice again. The postcode, the team and everything else stay as they are.',
      confirmLabel: 'Clear details',
      danger: true,
    }))) {
      return;
    }
    setSavingField('practice');
    setError('');
    // Clear practice fields (keep postcode/region — those are still useful)
    const { error: err1 } = await supabase
      .from('practices')
      .update({ name: '', ods_code: null, list_size: null })
      .eq('id', practiceId);
    if (err1) {
      setError(`The practice details were not cleared. ${err1.message}`);
      setSavingField(null);
      return;
    }
    // Also clear any NHS-seeded demand_settings so the next pick re-seeds
    await supabase
      .from('practice_settings')
      .update({ demand_settings: null })
      .eq('practice_id', practiceId);

    setName('');
    setOdsCode('');
    setListSize('');
    stored.current.listSize = '';
    markSaved();
    setNhsSeedResult(null);
    setShowSearch(true);
    setPracticeQuery('');
    setPracticeCandidates([]);
    setSavingField(null);
    router.refresh();
  }

  async function markComplete() {
    setSavingField('done');
    setError('');
    const { error: err } = await supabase
      .from('practices')
      .update({ setup_completed_at: new Date().toISOString() })
      .eq('id', practiceId);
    setSavingField(null);
    if (err) {
      setError(`Setup was not marked complete. ${err.message}`);
      return;
    }
    setCompleted(true);
    router.push(`/p/${practiceSlug}`);
  }

  // ─── Render ───────────────────────────────────────────────────────
  // Name, postcode and list size are the minimum for setup to count as
  // complete. The wizard at /v4/onboarding/setup/[id] is the first-time
  // flow; this is where the same details are looked after later.
  const allRequired = name && postcode && listSize;
  const holidays = lookup?.admin_district ? getSchoolHolidaysForLEA(lookup.admin_district) : null;
  const picked = odsCode && !showSearch;
  const postcodeWrong = !!postcode && !isValidPostcodeFormat(postcode) && !lookupBusy;
  const listWrong = listSize !== '' && listSize != null && !(parseInt(listSize, 10) > 0);

  // Postcode, list size and web address: the same rows whether or not a
  // practice has been picked.
  const detailRows = (
    <>
      <Row label="Patient list size" htmlFor="pd-list" top
        help="The registered list. It scales the demand prediction until there is enough of your own history to calibrate from."
        error={listWrong ? 'Enter a whole number above zero.' : null}>
        <div className="sl-r">
          <input id="pd-list" type="number" inputMode="numeric" min={1} max={199999} value={listSize ?? ''}
            onChange={(e) => setListSize(e.target.value)} onBlur={saveListSize}
            placeholder="e.g. 11000" aria-invalid={listWrong}
            style={{ ...FIELD, width: 160, fontVariantNumeric: 'tabular-nums' }} />
          <SaveState state={fieldStatus('list size', savingField, savedField)} />
        </div>
      </Row>
      <Row label="Postcode" htmlFor="pd-postcode" top
        help="Sets the school holiday calendar and the weather the demand model uses."
        error={postcodeWrong ? 'That does not look like a UK postcode.' : null}>
        <div className="sl-r">
          <input id="pd-postcode" type="text" value={postcode || ''} maxLength={10} autoComplete="postal-code"
            onChange={(e) => setPostcode(e.target.value.toUpperCase())} onBlur={savePostcode}
            placeholder="e.g. BS25 1HZ" aria-invalid={postcodeWrong}
            style={{ ...FIELD_MONO, width: 160 }} />
          <SaveState state={fieldStatus('postcode', savingField, savedField) || fieldStatus('region', savingField, savedField)} />
        </div>
        {lookupBusy && <div className="sl-d" role="status" style={{ fontSize: 13, marginTop: 8 }}>Looking up the postcode…</div>}
        {lookup && !lookupBusy && (
          <Facts style={{ marginTop: 10, fontSize: 13 }} items={[
            ['Local authority', lookup.admin_district || 'Not found'],
            ['NHS region', lookup.region || 'Not found'],
            ['Holiday calendar', holidays ? `${holidays.name}${holidays.isFallback ? ' (the England average: there is no calendar for this authority)' : ''}` : null],
          ]} />
        )}
      </Row>
      <Row label="Web address" htmlFor="practice-slug" top>
        <SlugEditor practiceId={practiceId} currentSlug={practiceSlug} canEdit={true} />
      </Row>
    </>
  );

  return (
    <>
      {error && <Note tone="short">{error}</Note>}

      {picked ? (
        <section className="sl-panel">
          <div className="sl-head">
            <span style={{ lineHeight: 1.3, minWidth: 0 }}>
              <h3 className="sl-title" style={{ overflowWrap: 'anywhere' }}>{name || 'No name yet'}</h3>
              <span className="sl-d" style={{ fontSize: 13 }}>ODS code <span className="sl-m" style={{ color: 'var(--g-text-hi)' }}>{odsCode}</span></span>
            </span>
            <span className="sl-r" style={{ flexWrap: 'wrap' }}>
              <SaveState state={fieldStatus('practice', savingField, savedField)} />
              <button type="button" className="sl-btn" onClick={() => setShowSearch(true)}>Change practice</button>
            </span>
          </div>
          <div style={{ ...PAD, paddingTop: 2, paddingBottom: 6 }}>
            {detailRows}
            {nhsDetails && (
              <Row label="NHS England data" top help={`From the ${formatMonthYear(nhsDetails.month)} online consultation figures.`}>
                <Facts style={{ paddingTop: 11 }} items={[
                  ['PCN', nhsDetails.pcn_name || null],
                  ['ICB', nhsDetails.icb_name || null],
                  ['Submissions', nhsDetails.total != null ? `${nhsDetails.total.toLocaleString('en-GB')} over ${nhsDetails.days_with_data} ${nhsDetails.days_with_data === 1 ? 'day' : 'days'}` : null],
                ]} />
              </Row>
            )}
          </div>
        </section>
      ) : (
        <section className="sl-panel">
          <div className="sl-head">
            <h3 className="sl-title">Find your practice</h3>
            <SaveState state={fieldStatus('practice', savingField, savedField)} />
          </div>
          <div style={PAD}>
            <label htmlFor="pd-search" className="sl-d" style={{ ...PROSE, display: 'block', marginBottom: 10 }}>
              Type part of the practice name. Picking it from NHS data fills in its official name, ODS code and list size in one go.
            </label>
            <input id="pd-search" type="search" value={practiceQuery} onChange={(e) => setPracticeQuery(e.target.value)}
              placeholder="e.g. Winscombe" autoFocus={showSearch && !!odsCode} style={{ ...FIELD, maxWidth: 520 }} />
            {practiceMatchBusy && <div className="sl-d" role="status" style={{ marginTop: 10 }}>Searching…</div>}
            {!practiceMatchBusy && practiceQuery.trim().length >= 2 && practiceCandidates.length === 0 && (
              <>
                <p className="sl-d" role="status" style={{ ...PROSE, marginTop: 10 }}>
                  Nothing found. Try another word from the name: a practice listed as &ldquo;Banwell&rdquo; will not be found by &ldquo;Winscombe&rdquo;.
                </p>
                {practiceMatchDebug?.attempts?.length > 0 && (
                  <details className="sl-d" style={{ marginTop: 8, fontSize: 13 }}>
                    <summary className="cursor-pointer" style={{ minHeight: 32 }}>What was searched</summary>
                    <div className="sl-in sl-m" style={{ marginTop: 6, padding: 10, whiteSpace: 'pre-wrap', fontSize: 12, overflowWrap: 'anywhere' }}>
                      {practiceMatchDebug.attempts.map((a, i) => (
                        <div key={i} style={{ marginBottom: 6 }}>
                          <div>{a.url}</div>
                          <div>status: {a.status ?? 'fetch failed'}, matches: {a.matchCount ?? 'n/a'}</div>
                          {a.contentType && <div>content-type: {a.contentType}</div>}
                          {a.bodyPreview && <div>body: {a.bodyPreview}</div>}
                          {a.errorBody && <div style={{ color: 'var(--sl-short-fg)' }}>error body: {a.errorBody}</div>}
                          {a.fetchError && <div style={{ color: 'var(--sl-short-fg)' }}>fetch error: {a.fetchError}</div>}
                          {a.parseError && <div style={{ color: 'var(--sl-short-fg)' }}>parse error: {a.parseError}</div>}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </>
            )}
            {!practiceMatchBusy && practiceCandidates.length > 0 && (
              <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {practiceCandidates.map((p) => {
                  const isSelected = odsCode && p.odsCode === odsCode;
                  const unavailable = p.unavailable && !isSelected;
                  return (
                    <li key={p.odsCode}>
                      <button type="button" className="sl-in sl-r"
                        onClick={() => !isSelected && !unavailable && selectPractice(p)}
                        disabled={isSelected || unavailable || savingField === 'practice'}
                        style={{ width: '100%', textAlign: 'left', padding: '10px 14px', gap: 12, flexWrap: 'wrap', fontFamily: 'inherit', fontSize: 14, color: 'var(--g-text-hi)', cursor: isSelected || unavailable ? 'not-allowed' : 'pointer' }}>
                        <span style={{ flex: '1 1 220px', minWidth: 0, lineHeight: 1.4, opacity: unavailable ? 0.7 : 1 }}>
                          <span style={{ display: 'block', fontWeight: 500, overflowWrap: 'anywhere' }}>{p.name}</span>
                          <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>
                            <span className="sl-m">{p.odsCode}</span>
                            {p.listSize != null
                              ? <>, {p.listSize.toLocaleString('en-GB')} patients{p.listSizeAsOf && <> (NHS Digital, {formatMonthYear(p.listSizeAsOf)})</>}</>
                              : ', no list size on record'}
                          </span>
                        </span>
                        <span className={`sl-chip ${isSelected ? 'sl-chip-ok' : unavailable ? 'sl-chip-tight' : 'sl-chip-mute'}`}>
                          {isSelected ? 'Current' : unavailable ? 'Already on GPDash' : 'Choose'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {odsCode && (
              <button type="button" className="sl-btn" style={{ marginTop: 14 }}
                onClick={() => { setShowSearch(false); setPracticeQuery(''); setPracticeCandidates([]); }}>
                Cancel and keep {name || 'the current practice'}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Shown once a practice has just been picked and NHS data seeded the model */}
      {nhsSeedResult?.seeded && (
        <Note tone="ok" title="Demand model started from NHS data.">
          This practice&apos;s {nhsSeedResult.sourceMonth?.slice(0, 7)} figures gave a baseline of {Math.round(nhsSeedResult.summary?.baseline)} requests
          each weekday, with its own weekday pattern. Upload your own history under Targets and demand model to refine it.
        </Note>
      )}
      {nhsSeedResult && nhsSeedResult.seeded === false && (
        <Note tone="tight" title="The demand model was not started from NHS data.">
          {nhsSeedResult.message || nhsSeedResult.reason}
        </Note>
      )}

      {/* With no practice picked, the same detail rows stand in a panel of their own */}
      {!picked && (
        <section className="sl-panel">
          <div className="sl-head"><h3 className="sl-title">Practice details</h3></div>
          <div style={{ ...PAD, paddingTop: 2, paddingBottom: 6 }}>{detailRows}</div>
        </section>
      )}

      {/* Finishing first-time setup: only while it is unfinished */}
      {!completed && (
        <section className="sl-panel">
          <div className="sl-head">
            <span style={{ lineHeight: 1.3 }}>
              <h3 className="sl-title">Finish setup</h3>
              <span className="sl-d" style={{ fontSize: 13 }}>
                {allRequired ? 'The name, postcode and list size are in.' : 'Needs a name, a postcode and a list size first.'}
              </span>
            </span>
            <span className="sl-r" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="sl-btn" onClick={() => router.push(`/p/${practiceSlug}`)}>Skip for now</button>
              <button type="button" className="sl-btn sl-btn-primary" onClick={markComplete} disabled={!allRequired || savingField === 'done'}>
                {savingField === 'done' ? 'Saving…' : 'Mark setup complete'}
              </button>
            </span>
          </div>
        </section>
      )}

      {/* Destructive, so apart from the rest */}
      {odsCode && (
        <section className="sl-panel" style={{ borderColor: 'var(--sl-short)' }}>
          <div className="sl-head" style={{ borderBottom: 0 }}>
            <span style={{ lineHeight: 1.4, flex: '1 1 300px', minWidth: 0 }}>
              <h3 className="sl-title">Clear the practice details</h3>
              <span className="sl-d" style={{ fontSize: 13, display: 'block', maxWidth: '70ch' }}>
                Removes the name, ODS code and list size, and the demand model built from NHS data, so a different practice can be picked. The team and everything else stay.
              </span>
            </span>
            <button type="button" className="sl-btn" style={DANGER_QUIET} onClick={clearPractice} disabled={savingField === 'practice'}>
              Clear details
            </button>
          </div>
        </section>
      )}
    </>
  );
}

// ─── Helpers ────────────────────────────────────────────────────────
function fieldStatus(field, savingField, savedField) {
  if (savingField === field) return 'saving';
  if (savedField === field) return 'saved';
  return null;
}

// "2025-03-01" → "March 2025"
function formatMonthYear(dateStr) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  } catch {
    return dateStr;
  }
}
