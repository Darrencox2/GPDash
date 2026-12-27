'use client';

// SetupWizard — first-time setup of a practice, one step at a time. A new
// owner lands here straight after creating the practice, and it can be
// opened again later from Practice settings, Details.
//
// How it is built:
//   - The step being shown lives in this component. On a wide screen the
//     steps are listed by name down the left; on a narrow one they are a
//     row of bars. Either way any step can be opened at any time.
//   - Each step saves as it is changed. Moving between steps never waits
//     for a save; the top row says Saving, Saved, or names the error.
//   - Two steps are needed (the practice details and the appointment
//     report). Continue is held on a needed step until it is done, and
//     says what is missing. The rest can be skipped.
//   - Setup is marked complete by itself the moment the needed steps have
//     data; the last step only reviews what is set and leaves for Today.
//   - Nothing records which step someone was on: it opens at step 1 with
//     everything already saved filled in.
//
// The steps are in STEPS below, in order.

import { useState, useRef, useEffect, useCallback, useMemo, createContext, useContext } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import BrandHeader from '../../../_lib/BrandHeader';
import EmisReportCard from '@/components/EmisReportCard';
import DemandUpload from '@/app/v4/practice/[id]/DemandUpload';
import QuickSetupTable from '@/app/v4/practice/[id]/QuickSetupTable';
import { parseHuddleCSV } from '@/lib/huddle';
import { guessGroupFromRole, buddyDefaultsForRole, canonicaliseRole } from '@/lib/data';
import { FIELD, FIELD_MONO, FIELD_NUM, Note, PROSE, Row, SaveState, Switch } from '@/app/v4/practice/[id]/parts';
import { suggestSlotCategoryWithConfidence, suggestSlotCategory, suggestDuty, computeExpectedUrgentFromCsv, isCliniciansReviewed } from '@/lib/setup-suggestions';

// Steps are declared up here so the progress indicator can render them
// before the content. `optional: true` means Continue can advance even
// without action; `required: true` means setup can't complete without it.
const STEPS = [
  { id: 'details',    title: 'Your practice',            subtitle: 'Postcode and list size', required: true },
  { id: 'emis',       title: 'Appointment data',         subtitle: 'The EMIS report that builds your team', required: true },
  { id: 'slots',      title: 'Slot types',               subtitle: 'Which are routine, urgent and duty doctor', optional: true },
  { id: 'capacity',   title: 'Urgent capacity',          subtitle: 'The urgent slots you expect each session', optional: true },
  { id: 'clinicians', title: 'Your clinicians',          subtitle: 'Confirm roles and working days', optional: true },
  { id: 'teamnet',    title: 'TeamNet calendar',         subtitle: 'Read planned leave from TeamNet', optional: true },
  { id: 'sites',      title: 'Practice sites',           subtitle: 'A colour for each site', optional: true },
  { id: 'demand',     title: 'Demand history',           subtitle: 'Calibrate the demand prediction', optional: true },
  { id: 'invites',    title: 'Invite your team',         subtitle: 'Give colleagues access', optional: true },
  { id: 'publicbuddy',title: 'Buddy cover link for EMIS', subtitle: 'A link staff can open without signing in', optional: true },
  { id: 'review',     title: 'Review and finish',        subtitle: 'Check what is set up, then finish' },
];

// Default colours for sites — picked from the standard practice palette
// (lib/roomAllocation.js SITE_COLOUR_PRESETS). Keeping them duplicated
// here so the wizard doesn't have to import from a v3-era module.
const SITE_COLOUR_PRESETS = [
  '#8b5cf6', '#06b6d4', '#f97316', '#ec4899', '#84cc16',
  '#3b82f6', '#14b8a6', '#a855f7', '#eab308', '#64748b',
];

// ─── Save tracker context ─────────────────────────────────────────────
// Each step's save function calls trackSave(promise) so the global save
// indicator in the header can show "Saving…" while any save is in
// flight and "✓ Saved" briefly after the last one settles. Each step
// also keeps its own inline feedback (which is more specific —
// "Saving postcode…" etc) but the header gives an at-a-glance read so
// the user knows they can safely navigate away.
const SaveContext = createContext({ trackSave: (p) => p });

// Hook for step components. Wraps a promise (or a function returning
// one) and reports start/end to the shared tracker. Returns the
// awaited result so existing code can be wrapped with minimal change:
//   const ok = await trackSave(supabase.from(...).upsert(...));
function useTrackedSave() {
  const { trackSave } = useContext(SaveContext);
  return trackSave;
}

// ───────────────────────────────────────────────────────────────────────
export default function SetupWizard({
  practice,
  teamnetUrl: initialTeamnetUrl,
  hasClinicians: initialHasClinicians,
  hasDemandData: initialHasDemandData,
  hasInvites: initialHasInvites,
  buddyCoverPublic: initialBuddyCoverPublic = false,
  // Server has already marked setup_completed_at — skip the client-side
  // write. Acts as the initial value of autoMarkedAt so we don't re-fire.
  autoCompleted = false,
  // Pre-loaded by server component so new slot/site steps render with
  // existing state on first paint. Each is small enough to ship in HTML.
  initialHuddleSettings = {},
  initialSites = [],
  initialCsvData = null,
}) {
  const router = useRouter();
  const supabase = createClient();

  // Step state. Animation key is bumped on every step change so the
  // content remounts and the CSS keyframes replay.
  //
  // Always start at step 0 (Details). Onboarding should begin by confirming
  // the practice details and walking through the optional intro steps
  // (TeamNet etc.) rather than jumping ahead to the first technically-
  // incomplete step — that previously skipped people past details and the
  // TeamNet calendar when those were pre-filled at creation. Returning users
  // can jump to any step via the progress dots, and every step auto-saves,
  // so nothing is lost by starting at the beginning.
  const [currentStep, setCurrentStep] = useState(0);
  const [animKey, setAnimKey] = useState(0);

  // Per-step persisted state. Source of truth for the wizard, mirrored
  // back to the database via the relevant API on edits.
  const [postcode, setPostcode] = useState(practice.postcode || '');
  const [listSize, setListSize] = useState(practice.list_size || '');
  const [region, setRegion] = useState(practice.region || '');
  const [teamnetUrl, setTeamnetUrl] = useState(initialTeamnetUrl);
  const [hasClinicians, setHasClinicians] = useState(initialHasClinicians);
  const [clinicianCountAdded, setClinicianCountAdded] = useState(0);
  const [hasDemandData, setHasDemandData] = useState(initialHasDemandData);
  const [hasInvites, setHasInvites] = useState(initialHasInvites);
  const [buddyCoverPublic, setBuddyCoverPublic] = useState(initialBuddyCoverPublic);
  // Tracks whether the clinicians step has been "sorted" — i.e. all
  // active clinicians have working patterns assigned. Lazy state: the
  // ClinicianRolesStep checks the DB on mount and reports back.
  const [cliniciansSorted, setCliniciansSorted] = useState(false);
  const [expectedCapacitySet, setExpectedCapacitySet] = useState(false);

  // ─── CSV data + derived setup ─────────────────────────────────────
  // The EMIS step parses the CSV and pushes the rich data up to the
  // wizard so the slot-types + sites steps can read its allSlotTypes
  // and locationData. Initialised from the server-pre-loaded blob so
  // those steps work even on a fresh page load after upload.
  const [parsedCsv, setParsedCsv] = useState(initialCsvData);

  // Slot-type filters live in huddle_settings.savedSlotFilters
  // (routine + urgent) and huddle_settings.dutyDoctorSlot. Both are
  // editable via Practice settings later — wizard just provides a
  // first-pass starting set.
  //
  // SHAPE: v3 stores each filter as an OBJECT mapping slot name to a
  // boolean ({ "Telephone": true, "Booked": false }) NOT as an array.
  // The dashboard's SlotFilter component reads from this shape, so the
  // wizard has to write the same shape — anything else breaks v3 reads.
  // We also tolerate arrays in case a previous wizard version wrote
  // them (convert: ["A","B"] → { A: true, B: true }).
  const normaliseSlotMap = (v) => {
    if (!v) return {};
    if (Array.isArray(v)) {
      const o = {};
      for (const name of v) if (name) o[name] = true;
      return o;
    }
    if (typeof v === 'object') return v;
    return {};
  };
  const normaliseDutySlot = (v) => {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    return [String(v)]; // legacy: single string
  };
  const [slotFilters, setSlotFilters] = useState({
    routine: normaliseSlotMap(initialHuddleSettings?.savedSlotFilters?.routine),
    urgent:  normaliseSlotMap(initialHuddleSettings?.savedSlotFilters?.urgent),
    dutyDoctorSlot: normaliseDutySlot(initialHuddleSettings?.dutyDoctorSlot),
  });

  // Sites are stored as practice_settings.room_allocation.sites — an
  // array of { id, name, colour, gridSize, rooms } objects. The
  // wizard only configures name+colour; rooms get added via the v3
  // Room Allocation page later.
  const [sites, setSites] = useState(initialSites);

  const [globalError, setGlobalError] = useState('');

  // ─── Auto-complete + navigation ──────────────────────────────────────
  // The system knows when setup is "done" — all required steps have data.
  // No need for an explicit "Complete setup" click. We fire the DB
  // update in the background the first time canComplete becomes true,
  // which unlocks /p/<slug> for the owner. The user still chooses when
  // to navigate away via the "Go to dashboard" button (jarring to
  // auto-redirect mid-flight while they might be filling in optional
  // steps).
  // ─── Welcome screen (item 7) ─────────────────────────────────────────
  // Fresh-practice intro shown before step 0 when there's clearly no
  // setup work yet (no postcode/list size set, no clinicians). Sets
  // expectations: "this is ~10 minutes; required = details + EMIS data;
  // optional steps add demand forecasting, team invites, etc." Returning
  // users who have any data skip straight past it.
  //
  // Dismissed via a single "Let's go" button. No localStorage — the
  // welcome appears once per page load, which is fine: once the user
  // has saved anything (postcode, listSize), they're not "fresh" any
  // more and won't see it again on revisit.
  const isFreshPractice = !practice.postcode && !practice.list_size && !initialHasClinicians;
  const [showWelcome, setShowWelcome] = useState(isFreshPractice);

  // ─── Global save tracker (item 4) ────────────────────────────────────
  // saveInFlightCount: number of in-flight save promises (0 = all settled)
  // lastSavedAt: timestamp of the most recent successful save, used to
  // briefly show "✓ Saved" after activity stops. Steps wrap their save
  // calls with trackSave() — the hook just maintains the counter and
  // timestamp, all UI lives in <GlobalSaveIndicator> in the top strip.
  const [saveInFlightCount, setSaveInFlightCount] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const trackSave = useCallback(async (promise) => {
    setSaveInFlightCount(c => c + 1);
    setSaveError(null);
    try {
      const result = await promise;
      // Treat both {error} responses (Supabase) and thrown errors as
      // failures; we want a single error UI regardless of which shape.
      if (result && typeof result === 'object' && result.error) {
        setSaveError(result.error.message || 'The database gave no reason.');
      } else {
        setLastSavedAt(new Date());
      }
      return result;
    } catch (e) {
      setSaveError(e?.message || 'The database gave no reason.');
      throw e;
    } finally {
      setSaveInFlightCount(c => c - 1);
    }
  }, []);
  const saveCtxValue = useMemo(() => ({ trackSave }), [trackSave]);

  const [autoMarkedAt, setAutoMarkedAt] = useState(autoCompleted ? new Date() : null);
  const [autoMarkInFlight, setAutoMarkInFlight] = useState(false);
  const [navigating, setNavigating] = useState(false);
  // ─── Unsaved-input warning (item 10) ─────────────────────────────────
  // dirtyRef tracks "user has typed something we haven't persisted yet".
  // Steps with debounced auto-save have a tiny window where this might
  // be true; the InvitesStep textarea is the main case (no auto-save —
  // emails only persist after Send is clicked). Browser-level navigation
  // (close tab, refresh, type new URL) triggers a confirmation prompt
  // via beforeunload; in-app router.push() doesn't fire beforeunload so
  // the wizard's own buttons remain frictionless.
  const dirtyRef = useRef(false);
  const setDirty = useCallback((d) => { dirtyRef.current = !!d; }, []);
  useEffect(() => {
    const handler = (e) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = ''; // legacy Chrome
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  // ─── Completion celebration (item 9) ─────────────────────────────────
  // When the user clicks "Go to dashboard", show a brief celebration
  // overlay before the route change. Just a moment to acknowledge that
  // they've finished — without it the wizard ends with a button click
  // that silently navigates, which feels anticlimactic. ~1.8s is short
  // enough not to be annoying on repeat visits but long enough to read.
  const [celebrating, setCelebrating] = useState(false);

  const goToDashboard = async () => {
    // Clear the dirty flag so beforeunload doesn't fire on the
    // router.push (though router.push doesn't actually trigger
    // beforeunload — being explicit anyway in case state's been
    // touched right before the click).
    dirtyRef.current = false;
    setCelebrating(true);
    // Brief celebration window, then navigate. We don't fight the user
    // here — if they click anywhere during the celebration, that's their
    // choice. The setTimeout fires regardless.
    setTimeout(() => {
      setNavigating(true);
      router.push(`/p/${practice.slug}`);
      router.refresh();
    }, 1800);
  };

  // Per-step "is this done" derivations — drive the progress indicator
  // (filled vs hollow dots), the colored top border on each step card,
  // and the auto-complete trigger.
  const slotsConfigured = !!(
    Object.values(slotFilters.routine || {}).some(Boolean) ||
    Object.values(slotFilters.urgent || {}).some(Boolean) ||
    (slotFilters.dutyDoctorSlot || []).length > 0
  );
  const sitesConfigured = (sites?.length || 0) > 0;
  // Details count as done only with a real postcode and a list size above zero.
  const detailsOk = /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s*\d[A-Za-z]{2}$/.test(String(postcode || '').trim()) && parseInt(listSize, 10) > 0;
  const stepDone = [
    detailsOk,                           // 0: details
    hasClinicians,                                      // 1: emis
    slotsConfigured,                                    // 2: slots (optional)
    expectedCapacitySet,                                // 3: urgent capacity (optional)
    cliniciansSorted,                                   // 4: clinicians (optional)
    teamnetUrl.length > 0,                              // 5: teamnet (optional, tick if set)
    sitesConfigured,                                    // 6: sites (optional)
    hasDemandData,                                      // 7: demand
    hasInvites,                                         // 8: invites
    buddyCoverPublic,                                   // 9: public buddy URL
    // 10: review — "done" once the required steps (details + emis) are in,
    // i.e. the practice is genuinely ready to finish. Mirrors canComplete,
    // computed inline because canComplete is derived further down.
    detailsOk && hasClinicians,
  ];

  // ─── Live subtitle per step ──────────────────────────────────────────
  // When a step is done, show a concise summary of what's set instead
  // of the generic STEPS[i].subtitle. Helps when scrolling back
  // through completed steps — at-a-glance "TeamNet ✓ Synced" is more
  // useful than "Optional · sync absences". Falls back to the
  // hardcoded subtitle when the step isn't done yet (no useful state
  // to summarise).
  const slotCount = (
    Object.values(slotFilters.routine || {}).filter(Boolean).length +
    Object.values(slotFilters.urgent || {}).filter(Boolean).length
  );
  const dutyCount = (slotFilters.dutyDoctorSlot || []).length;
  const liveSubtitles = [
    // 0: details
    detailsOk
      ? `${postcode}, ${Number(listSize).toLocaleString('en-GB')} patients${region ? `, ${region}` : ''}`
      : STEPS[0].subtitle,
    // 1: emis (count not easily available client-side — use a generic done line)
    hasClinicians ? 'Team built from the appointment report' : STEPS[1].subtitle,
    // 2: slots
    slotsConfigured
      ? `${slotCount} slot ${slotCount === 1 ? 'type' : 'types'} counted${dutyCount > 0 ? ', duty doctor set' : ''}`
      : STEPS[2].subtitle,
    // 3: urgent capacity
    expectedCapacitySet ? 'Expected urgent slots set' : STEPS[3].subtitle,
    // 4: clinicians (the actual count needs a fetch the step does
    //    internally; just show "✓ Reviewed" when sorted)
    cliniciansSorted ? 'Roles and working days checked' : STEPS[4].subtitle,
    // 5: teamnet
    teamnetUrl ? 'Calendar address saved' : STEPS[5].subtitle,
    // 6: sites
    sitesConfigured
      ? `${sites.length} ${sites.length === 1 ? 'site' : 'sites'} set up`
      : STEPS[6].subtitle,
    // 7: demand
    hasDemandData ? 'Demand history uploaded' : STEPS[7].subtitle,
    // 8: invites
    hasInvites ? 'Invites sent' : STEPS[8].subtitle,
    // 9: public buddy URL — surfaces the practice's choice
    buddyCoverPublic ? 'Viewable without signing in' : STEPS[9].subtitle,
    // 10: review
    STEPS[10].subtitle,
  ];

  const requiredIncomplete = STEPS
    .map((s, i) => s.required && !stepDone[i] ? s : null)
    .filter(Boolean);
  const canComplete = requiredIncomplete.length === 0;

  // Fire-once auto-mark: when canComplete first becomes true, write
  // setup_completed_at in the background. Subsequent renders don't
  // re-fire — autoMarkedAt acts as the latch. If the write fails the
  // user can keep using the wizard; we surface the error and they'll
  // get redirected back from /p/<slug> until it succeeds.
  useEffect(() => {
    if (!canComplete) return;
    if (autoMarkedAt) return;
    if (autoMarkInFlight) return;
    let cancelled = false;
    (async () => {
      setAutoMarkInFlight(true);
      const { error } = await supabase
        .from('practices')
        .update({ setup_completed_at: new Date().toISOString() })
        .eq('id', practice.id);
      if (cancelled) return;
      setAutoMarkInFlight(false);
      if (error) {
        setGlobalError(`Setup could not be marked complete, so the dashboard may send you back here. Your changes are saved. Reload the page to try again. ${error.message || ''}`.trim());
        return;
      }
      setAutoMarkedAt(new Date());
    })();
    return () => { cancelled = true; };
  }, [canComplete, autoMarkedAt, autoMarkInFlight, supabase, practice.id]);

  // Navigation helpers. Forward nav is unrestricted — the user can
  // preview later steps. The per-card colored top border + amber
  // banner on missing-required steps tells them what still needs doing.
  const goNext = useCallback(() => {
    if (currentStep < STEPS.length - 1) {
      setCurrentStep(s => s + 1);
      setAnimKey(k => k + 1);
    }
  }, [currentStep]);
  const goBack = useCallback(() => {
    if (currentStep > 0) {
      setCurrentStep(s => s - 1);
      setAnimKey(k => k + 1);
    }
  }, [currentStep]);
  const goToStep = useCallback((idx) => {
    setCurrentStep(idx);
    setAnimKey(k => k + 1);
  }, []);

  // Moving between steps puts the keyboard and screen reader at the new
  // step's heading instead of leaving them on the button just pressed.
  const firstStepShown = useRef(true);
  useEffect(() => {
    if (firstStepShown.current) { firstStepShown.current = false; return; }
    document.getElementById('wz-step-title')?.focus();
  }, [animKey]);

  // ─── Render ──────────────────────────────────────────────────────────
  const step = STEPS[currentStep];
  const isLast = currentStep === STEPS.length - 1;
  const blocked = !!step.required && !stepDone[currentStep];
  const stateOf = (i) => (stepDone[i] ? 'done' : STEPS[i].required ? 'todo' : i === STEPS.length - 1 ? 'last' : 'optional');
  const stateWord = { done: 'done', todo: 'needed', optional: 'optional', last: '' };

  return (
    <SaveContext.Provider value={saveCtxValue}>
    <main className="sl-page" style={{ minHeight: '100vh', background: 'var(--app-bg)', padding: '20px 16px 48px', boxSizing: 'border-box' }}>
      <div style={{ maxWidth: 1080, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>

        {/* Top row: the brand, where you are, and whether it is saved */}
        <header className="sl-r" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px 16px' }}>
          <BrandHeader />
          <div className="sl-r" style={{ flexWrap: 'wrap', gap: 10 }}>
            <GlobalSaveIndicator inFlight={saveInFlightCount > 0} lastSavedAt={lastSavedAt} error={saveError} />
            {canComplete && (
              <button type="button" className="sl-btn" onClick={goToDashboard} disabled={navigating}>
                {navigating ? 'Opening…' : 'Leave setup'}
              </button>
            )}
          </div>
        </header>

        {showWelcome ? (
          /* First visit to a new practice: what setup involves, before step 1 */
          <section className="sl-panel" style={{ maxWidth: 720, width: '100%', margin: '24px auto 0' }}>
            <div style={{ padding: '24px 24px 22px' }}>
              <div className="sl-k" style={{ marginBottom: 8 }}>Welcome to GPDash</div>
              <h1 className="sl-h" style={{ fontSize: 26, fontWeight: 500, color: 'var(--g-text-max)', lineHeight: 1.2, margin: '0 0 10px', overflowWrap: 'anywhere' }}>
                Set up {practice.name || 'your practice'}
              </h1>
              <p style={{ ...PROSE, marginBottom: 16 }}>
                {STEPS.length} short steps, about ten minutes. Two are needed before the dashboard opens; the rest add detail
                and can be done later from Practice settings. Everything saves as you go, so you can leave and come back.
              </p>
              <div className="sl-grid sl-stack-md" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginBottom: 20 }}>
                <div className="sl-in" style={{ padding: '12px 16px' }}>
                  <div className="sl-k" style={{ marginBottom: 6 }}>Needed</div>
                  <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
                    {STEPS.filter((s) => s.required).map((s) => <li key={s.id}>{s.title}</li>)}
                  </ul>
                </div>
                <div className="sl-in" style={{ padding: '12px 16px' }}>
                  <div className="sl-k" style={{ marginBottom: 6 }}>Optional</div>
                  <ul className="sl-d" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
                    {STEPS.filter((s) => s.optional).map((s) => <li key={s.id}>{s.title}</li>)}
                  </ul>
                </div>
              </div>
              <div className="flex justify-end">
                <button type="button" className="sl-btn sl-btn-primary" autoFocus onClick={() => setShowWelcome(false)}>Start setup</button>
              </div>
            </div>
          </section>
        ) : (
          <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: '248px minmax(0, 1fr)', alignItems: 'start' }}>

            {/* Progress on a wide screen: every step by name */}
            <nav aria-label="Setup steps" className="sl-panel hidden lg:block" style={{ padding: '10px 8px' }}>
              <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
                {STEPS.map((s, i) => {
                  const on = i === currentStep;
                  const st = stateOf(i);
                  return (
                    <li key={s.id}>
                      <button type="button" onClick={() => goToStep(i)} aria-current={on ? 'step' : undefined} className={on ? '' : 'wz-item'}
                        style={{ width: '100%', minHeight: 44, display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px', borderRadius: 9, border: 0, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', fontSize: 14, lineHeight: 1.3,
                          background: on ? 'var(--sl-mute-soft)' : 'transparent', boxShadow: on ? 'inset 3px 0 0 var(--accent-2)' : 'none',
                          color: on ? 'var(--g-text-max)' : 'var(--g-text-soft)', fontWeight: on ? 500 : 400 }}>
                        <StepMark n={i + 1} state={st} />
                        <span style={{ flex: 1, minWidth: 0 }}>{s.title}</span>
                        {st === 'todo' && <span className="sl-chip sl-chip-tight" style={{ fontSize: 12 }}>Needed</span>}
                        <span className="sr-only">{st === 'done' ? ', done' : st === 'optional' ? ', optional' : ''}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>

            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Progress on a narrow screen: one bar per step */}
              <nav aria-label="Setup steps" className="sl-panel flex lg:hidden" style={{ padding: '4px 12px', alignItems: 'center', gap: 12 }}>
                <span className="sl-d" style={{ flex: 'none', fontSize: 13 }}>Step {currentStep + 1} of {STEPS.length}</span>
                <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', gap: 3, flex: 1, minWidth: 0 }}>
                  {STEPS.map((s, i) => {
                    const st = stateOf(i);
                    return (
                      <li key={s.id} style={{ flex: 1, minWidth: 0 }}>
                        <button type="button" onClick={() => goToStep(i)} aria-current={i === currentStep ? 'step' : undefined}
                          aria-label={`Step ${i + 1}: ${s.title}${stateWord[st] ? `, ${stateWord[st]}` : ''}`}
                          style={{ width: '100%', minHeight: 44, padding: 0, border: 0, background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                          <span style={{ display: 'block', width: '100%', height: i === currentStep ? 10 : 6, borderRadius: 5,
                            background: st === 'done' ? 'var(--sl-ok)' : st === 'todo' ? 'var(--sl-tight)' : 'var(--sl-track)',
                            boxShadow: i === currentStep ? '0 0 0 2px var(--accent-2)' : 'none' }} />
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </nav>

              {/* The step itself */}
              <section key={animKey} className="sl-panel wz-step" aria-labelledby="wz-step-title">
                <div className="sl-head">
                  <span style={{ lineHeight: 1.35, minWidth: 0, flex: '1 1 260px' }}>
                    <span className="sl-k" style={{ display: 'block', marginBottom: 2 }}>Step {currentStep + 1} of {STEPS.length}</span>
                    <h1 id="wz-step-title" className="sl-h" tabIndex={-1} style={{ fontSize: 22, fontWeight: 500, color: 'var(--g-text-max)', margin: 0, lineHeight: 1.25 }}>{step.title}</h1>
                    <span className="sl-d" style={{ display: 'block' }}>{liveSubtitles[currentStep] || step.subtitle}</span>
                  </span>
                  {stepDone[currentStep] && !isLast
                    ? <span className="sl-chip sl-chip-ok">Done</span>
                    : step.required ? <span className="sl-chip sl-chip-tight">Needed to finish</span>
                      : step.optional ? <span className="sl-chip sl-chip-mute">Optional</span> : null}
                </div>

                <div style={{ padding: '16px 20px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {currentStep === 0 && (
                    <DetailsStep
                      practiceId={practice.id}
                      practiceOdsCode={practice.ods_code}
                      postcode={postcode}
                      setPostcode={setPostcode}
                      listSize={listSize}
                      setListSize={setListSize}
                      region={region}
                      setRegion={setRegion}
                    />
                  )}
                  {currentStep === 1 && (
                    <EmisStep
                      practiceId={practice.id}
                      hasClinicians={hasClinicians}
                      setHasClinicians={setHasClinicians}
                      setClinicianCountAdded={setClinicianCountAdded}
                      clinicianCountAdded={clinicianCountAdded}
                      setParsedCsv={setParsedCsv}
                    />
                  )}
                  {currentStep === 2 && (
                    <SlotTypesStep
                      practiceId={practice.id}
                      parsedCsv={parsedCsv}
                      slotFilters={slotFilters}
                      setSlotFilters={setSlotFilters}
                    />
                  )}
                  {currentStep === 3 && (
                    <CapacityStep
                      practiceId={practice.id}
                      parsedCsv={parsedCsv}
                      slotFilters={slotFilters}
                      onSetChange={setExpectedCapacitySet}
                    />
                  )}
                  {currentStep === 4 && (
                    <ClinicianRolesStep
                      practiceId={practice.id}
                      onSortedChange={setCliniciansSorted}
                    />
                  )}
                  {currentStep === 5 && (
                    <TeamNetStep
                      practiceId={practice.id}
                      teamnetUrl={teamnetUrl}
                      setTeamnetUrl={setTeamnetUrl}
                    />
                  )}
                  {currentStep === 6 && (
                    <SitesStep
                      practiceId={practice.id}
                      parsedCsv={parsedCsv}
                      sites={sites}
                      setSites={setSites}
                    />
                  )}
                  {currentStep === 7 && (
                    <DemandStep
                      practiceId={practice.id}
                      hasDemandData={hasDemandData}
                      setHasDemandData={setHasDemandData}
                    />
                  )}
                  {currentStep === 8 && (
                    <InvitesStep
                      practiceId={practice.id}
                      hasInvites={hasInvites}
                      setHasInvites={setHasInvites}
                      setDirty={setDirty}
                    />
                  )}
                  {currentStep === 9 && (
                    <PublicBuddyStep
                      practiceId={practice.id}
                      practiceSlug={practice.slug}
                      buddyCoverPublic={buddyCoverPublic}
                      setBuddyCoverPublic={setBuddyCoverPublic}
                    />
                  )}
                  {currentStep === 10 && (
                    <ReviewStep
                      steps={STEPS}
                      stepDone={stepDone}
                      canComplete={canComplete}
                      requiredIncomplete={requiredIncomplete}
                      goToStep={goToStep}
                    />
                  )}

                  {globalError && <Note tone="short">{globalError}</Note>}
                </div>

                {/* Back and next */}
                <div className="sl-r" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px 12px', padding: '12px 20px', borderTop: '1px solid var(--sl-line)' }}>
                  <button type="button" className="sl-btn" onClick={goBack} disabled={currentStep === 0}>Back</button>
                  <div className="sl-r" style={{ flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end', flex: '1 1 200px' }}>
                    {blocked && !isLast && (
                      <span id="wz-blocked" className="sl-d" style={{ fontSize: 13 }}>{NEEDS[step.id] || 'Finish this step to continue.'}</span>
                    )}
                    {!isLast ? (
                      <>
                        {step.optional && !stepDone[currentStep] && (
                          <button type="button" className="sl-btn" onClick={goNext}>Skip for now</button>
                        )}
                        <button type="button" className="sl-btn sl-btn-primary" onClick={goNext} disabled={blocked} aria-describedby={blocked ? 'wz-blocked' : undefined}>
                          Continue
                        </button>
                      </>
                    ) : (
                      // The last step. Setup is marked complete by itself the
                      // moment the needed steps have data; this only leaves.
                      <button type="button" className="sl-btn sl-btn-primary" onClick={goToDashboard} disabled={!canComplete || navigating}>
                        {navigating ? 'Opening…' : 'Finish and open Today'}
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <p className="sl-d" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>
                {canComplete
                  ? 'The needed steps are done, so you can leave setup at any point. Changes save as you make them.'
                  : 'Changes save as you make them. You can leave and come back at any time.'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* The moment between finishing and Today opening */}
      {celebrating && (
        <div role="status" className="wz-done" style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'var(--app-bg)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24, textAlign: 'center' }}>
          <span style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--sl-ok-soft)', color: 'var(--sl-ok-fg)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12l6 6L20 6" /></svg>
          </span>
          <div className="sl-h" style={{ fontSize: 26, fontWeight: 500, color: 'var(--g-text-max)' }}>Setup is complete</div>
          <div className="sl-d">Opening Today…</div>
        </div>
      )}

      <style>{`
        .wz-item:hover { background: var(--sl-mute-soft) !important; color: var(--g-text-hi) !important; }
        @keyframes wzIn { from { transform: translateX(16px); opacity: 0; } to { transform: none; opacity: 1; } }
        @keyframes wzFade { from { opacity: 0; } to { opacity: 1; } }
        .wz-step { animation: wzIn 220ms ease-out; }
        .wz-done { animation: wzFade 250ms ease-out; }
        @media (prefers-reduced-motion: reduce) { .wz-step, .wz-done { animation: none; } }
      `}</style>
    </main>
    </SaveContext.Provider>
  );
}

// What a needed step is still waiting for, said beside its Continue button.
const NEEDS = {
  details: 'Add a postcode and a list size to continue.',
  emis: 'Upload the appointment report to continue.',
};

// The number of a step in the list, or a tick once it is done.
function StepMark({ n, state }) {
  const done = state === 'done';
  return (
    <span aria-hidden="true" style={{ flex: 'none', width: 24, height: 24, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600,
      background: done ? 'var(--sl-ok-soft)' : 'transparent', color: done ? 'var(--sl-ok-fg)' : 'var(--g-text-mid)', border: done ? '1px solid transparent' : '1px solid var(--sl-btn-bd)' }}>
      {done ? <Tick size={12} /> : n}
    </span>
  );
}

function Tick({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12l6 6L20 6" /></svg>
  );
}

// A disclosure: a button that opens the help beneath it.
function Disclosure({ title, open, onClick, id, children }) {
  return (
    <div>
      <button type="button" className="sl-link" onClick={onClick} aria-expanded={open} aria-controls={id}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, fontSize: 14 }}>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', transform: open ? 'rotate(90deg)' : undefined }}><path d="M9 18l6-6-6-6" /></svg>
        {title}
      </button>
      {open && <div id={id} className="sl-in" style={{ marginTop: 4, padding: '12px 16px', lineHeight: 1.55 }}>{children}</div>}
    </div>
  );
}
const STEP_LIST = { margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, listStyle: 'decimal' };

// Saving state in the top row, fed by every step's saves: saving, the
// error by name if the last save failed, or "Saved" for a few seconds.
function GlobalSaveIndicator({ inFlight, lastSavedAt, error }) {
  const [showRecent, setShowRecent] = useState(false);
  useEffect(() => {
    if (!lastSavedAt) return;
    setShowRecent(true);
    const t = setTimeout(() => setShowRecent(false), 4000);
    return () => clearTimeout(t);
  }, [lastSavedAt]);

  // While a new save is in flight "Saving" wins, so quick edits do not
  // flicker between the two.
  const showSaved = showRecent && !inFlight && !error;
  if (!inFlight && !showSaved && !error) return null;
  if (error && !inFlight) {
    return <span role="alert" className="sl-chip sl-chip-short" style={{ whiteSpace: 'normal' }}>Not saved. {error}</span>;
  }
  return (
    <span role="status" className={`sl-chip ${inFlight ? 'sl-chip-mute' : 'sl-chip-ok'}`}>{inFlight ? 'Saving…' : 'Saved'}</span>
  );
}

// ─── Step 1: Practice details ──────────────────────────────────────────
function DetailsStep({ practiceId, practiceOdsCode, postcode, setPostcode, listSize, setListSize, region, setRegion }) {
  const supabase = createClient();
  const trackSave = useTrackedSave();
  const [savingField, setSavingField] = useState('');
  const [error, setError] = useState('');
  const lookupTimer = useRef(null);
  const [pcTouched, setPcTouched] = useState(false);

  // Save a field with optimistic UI. Errors revert by surfacing the
  // error message; we don't try to undo the local state change since
  // that's more confusing than a visible warning + retry.
  const saveField = async (column, value) => {
    setSavingField(column);
    setError('');
    const result = await trackSave(
      supabase
        .from('practices')
        .update({ [column]: value || null })
        .eq('id', practiceId)
    );
    setSavingField('');
    if (result?.error) setError(result.error.message);
  };

  // Postcode lookup via postcodes.io (free, no auth) — fills region.
  const lookupPostcode = async (pc) => {
    const cleaned = (pc || '').replace(/\s+/g, '').toUpperCase();
    if (cleaned.length < 5) return;
    try {
      const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(cleaned)}`);
      if (!res.ok) return;
      const json = await res.json();
      if (json?.result?.region) {
        setRegion(json.result.region);
        await saveField('region', json.result.region);
      }
    } catch (e) {
      // Silent failure — user can type region manually.
    }
  };

  // Save postcode immediately on change but debounce the upstream lookup
  // so we don't hammer the API while they're still typing.
  const onPostcodeChange = (v) => {
    setPostcode(v);
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    lookupTimer.current = setTimeout(() => {
      saveField('postcode', v);
      lookupPostcode(v);
    }, 600);
  };

  const pcClean = (postcode || '').replace(/\s+/g, '');
  const pcWrong = pcTouched && pcClean.length > 0 && !/^[A-Za-z]{1,2}\d[A-Za-z\d]?\d[A-Za-z]{2}$/.test(pcClean);
  const listWrong = listSize !== '' && listSize != null && !(parseInt(listSize, 10) > 0);

  return (
    <>
      <p style={PROSE}>
        The postcode sets the school holiday calendar and the local weather that the demand prediction uses.
        The list size scales the prediction to your practice.
      </p>
      <div>
        <Row label="Postcode" htmlFor="wz-postcode" top
          help={region ? `NHS region: ${region}` : 'The postcode of the main surgery.'}
          error={pcWrong ? 'That does not look like a UK postcode.' : null}>
          <input id="wz-postcode" type="text" value={postcode} maxLength={10} autoComplete="postal-code"
            onChange={(e) => onPostcodeChange(e.target.value)} onBlur={() => setPcTouched(true)}
            placeholder="e.g. BS25 1AB" aria-invalid={pcWrong} style={{ ...FIELD_MONO, width: 170 }} />
        </Row>
        <Row label="Patient list size" htmlFor="wz-list" top
          help="The number of patients registered at the practice."
          error={listWrong ? 'Enter a whole number above zero.' : null}>
          <input id="wz-list" type="number" inputMode="numeric" min="1" value={listSize}
            onChange={(e) => setListSize(e.target.value)}
            onBlur={() => { if (!listWrong) saveField('list_size', listSize ? parseInt(listSize, 10) : null); }}
            placeholder="e.g. 11000" aria-invalid={listWrong} style={{ ...FIELD, width: 170, fontVariantNumeric: 'tabular-nums' }} />
        </Row>
        {practiceOdsCode && (
          <Row label="ODS code" help="From the practice you chose when creating it.">
            <span className="sl-m">{practiceOdsCode}</span>
          </Row>
        )}
      </div>
      {savingField && <div className="sl-d" role="status" style={{ fontSize: 13 }}>Saving…</div>}
      {error && <Note tone="short">That was not saved. {error}</Note>}
    </>
  );
}

// ─── Step 2: TeamNet calendar sync ─────────────────────────────────────
function TeamNetStep({ practiceId, teamnetUrl, setTeamnetUrl }) {
  const supabase = createClient();
  const trackSave = useTrackedSave();
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [error, setError] = useState('');
  const [showHowTo, setShowHowTo] = useState(false);
  // Sync state — pressing "Sync now" hits the same /api/v4/sync-teamnet
  // endpoint the standalone editor on the practice management page uses.
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);
  const saveTimer = useRef(null);
  // Tracks the last value we successfully persisted, so the onBlur save
  // doesn't re-write/re-sync an unchanged URL.
  const savedUrlRef = useRef(teamnetUrl);

  // Refetch the URL on mount. The wizard's initial prop is captured at
  // server-render time, but the URL can change between visits (e.g. user
  // sets it via the Practice → Resources tab, then revisits the wizard).
  // Without this refetch the field would show blank on return even though
  // a URL is saved in the DB. Same pattern as WorkingDaysGrid's mount
  // refetch fix from v4.18.0.
  //
  // Guard: only refetch when the current state is empty. If the user has
  // already started typing, we don't want to clobber their input with
  // whatever's in the DB.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (teamnetUrl) return; // Don't clobber user input
      const { data } = await supabase
        .from('practice_settings')
        .select('teamnet_url')
        .eq('practice_id', practiceId)
        .maybeSingle();
      if (cancelled) return;
      if (data?.teamnet_url && data.teamnet_url !== teamnetUrl) {
        setTeamnetUrl(data.teamnet_url);
        savedUrlRef.current = data.teamnet_url;
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // mount only

  // ─── URL validation ──────────────────────────────────────────────────
  // Quick regex sanity check on the URL format before we bother saving
  // and trying to sync. Three states:
  //   bad-protocol  — empty/non-https; sync would 404 immediately
  //   unusual-host  — https but doesn't mention teamnet/clarity/diary
  //                   (could still work — TeamNet URLs vary — but worth a
  //                   heads-up about typos)
  //   looks-good    — passes both checks; auto-sync once saved
  const urlState = useMemo(() => {
    const v = (teamnetUrl || '').trim();
    if (!v) return null;
    if (!/^https:\/\//i.test(v)) return { kind: 'bad-protocol', text: 'The address should start with https://' };
    if (!/teamnet|clarity\.co\.uk|diary|ics|webcal/i.test(v)) {
      return { kind: 'unusual-host', text: 'This does not look like a TeamNet calendar address. Check it was copied in full.' };
    }
    return { kind: 'looks-good' };
  }, [teamnetUrl]);

  // TeamNet URL lives on practice_settings (one row per practice). Upsert
  // because a brand-new practice might not have the settings row yet.
  const save = async (url) => {
    setSaving(true);
    setError('');
    const result = await trackSave(
      supabase
        .from('practice_settings')
        .upsert({ practice_id: practiceId, teamnet_url: url || null }, { onConflict: 'practice_id' })
    );
    setSaving(false);
    if (result?.error) {
      setError(result.error.message);
      return false;
    }
    setSavedAt(new Date());
    savedUrlRef.current = url || '';
    return true;
  };

  const onChange = (v) => {
    setTeamnetUrl(v);
    setSavedAt(null);     // re-edit clears the "Saved" indicator
    setSyncStatus(null);  // ...and the previous sync result
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const ok = await save(v);
      // Auto-fire a sync after save if URL looks plausible. This is the
      // "live test" — confirms the URL is reachable + the calendar
      // parses, without the user having to click Sync now manually. We
      // only auto-fire on https URLs (skip the bad-protocol case where
      // it's guaranteed to fail).
      if (ok && v && /^https:\/\//i.test(v)) {
        syncNow();
      }
    }, 600);
  };

  // Trigger an immediate calendar sync. Useful so users can confirm
  // their URL works without waiting for the daily cron — and the
  // "X absences imported" feedback gives instant confidence.
  const syncNow = async () => {
    setSyncing(true);
    setSyncStatus(null);
    setError('');
    try {
      const r = await fetch(`/api/v4/sync-teamnet?practice=${practiceId}`, { method: 'POST' });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`);
      if ((json.imported || 0) === 0) {
        // Explain the zero rather than just reporting it.
        const ev = json.eventsParsed ?? null;
        const cl = json.cliniciansConsidered ?? null;
        let why = '';
        if (ev === 0) why = ' The calendar had no events in it: the address may be wrong or out of date.';
        else if (cl === 0) why = ' There are no clinicians yet: upload the appointment report first.';
        else why = ` ${ev} calendar ${ev === 1 ? 'event was' : 'events were'} found but none matched a clinician by name.`;
        setSyncStatus({ ok: false, text: `The calendar was read, but no leave was imported.${why}` });
      } else {
        setSyncStatus({
          ok: true,
          text: `It works. ${json.imported} ${json.imported === 1 ? 'absence' : 'absences'} imported.`,
        });
      }
    } catch (err) {
      setSyncStatus({ ok: false, text: `The calendar could not be read. ${err.message}` });
    } finally {
      setSyncing(false);
    }
  };

  const urlTone = urlState?.kind === 'bad-protocol' ? 'short' : urlState?.kind === 'unusual-host' ? 'tight' : null;

  return (
    <>
      <p style={PROSE}>
        If the practice keeps its diary in TeamNet, paste the calendar address here and GPDash reads planned leave from it.
        You can skip this and add it later; closed days are still worked out from the appointment report.
      </p>

      <div>
        <Row label="TeamNet calendar address" htmlFor="wz-teamnet" top
          help={urlTone ? null : (saving ? 'Saving…' : savedAt ? 'Saved.' : 'Saves as you type.')}
          error={urlTone === 'short' ? urlState.text : null}>
          <input
            id="wz-teamnet"
            type="url"
            value={teamnetUrl}
            onChange={(e) => onChange(e.target.value)}
            onBlur={() => {
              // Save at once on leaving the box (for example by choosing
              // Continue) so the address is never lost to the short wait.
              if (saveTimer.current) clearTimeout(saveTimer.current);
              if (teamnetUrl && teamnetUrl !== savedUrlRef.current) save(teamnetUrl);
            }}
            placeholder="https://teamnet.clarity.co.uk/Diary/Sync/..."
            aria-invalid={urlTone === 'short'}
            style={FIELD}
          />
          {urlTone === 'tight' && (
            <div role="status" style={{ fontSize: 13, lineHeight: 1.45, marginTop: 6, color: 'var(--sl-tight-fg)' }}>{urlState.text}</div>
          )}
        </Row>
        <Row label="Check it works" top help="Reads the calendar now. After that it is read once a day.">
          <button type="button" className="sl-btn" onClick={syncNow} disabled={!teamnetUrl || syncing}>
            {syncing ? 'Reading the calendar…' : 'Sync now'}
          </button>
        </Row>
      </div>

      {syncStatus && <Note tone={syncStatus.ok ? 'ok' : 'tight'}>{syncStatus.text}</Note>}
      {error && <Note tone="short">The address was not saved. {error}</Note>}

      <Disclosure title="Where to find the address in TeamNet" open={showHowTo} onClick={() => setShowHowTo((s) => !s)} id="wz-teamnet-how">
        <ol style={STEP_LIST}>
          <li>Open <strong>TeamNet</strong> and go to <strong>Diary</strong>.</li>
          <li>Make sure <strong>My items only</strong> is <strong>unticked</strong>: you want the whole practice diary, not only yours.</li>
          <li>Choose <strong>Add to external calendar</strong>.</li>
          <li>Copy the link TeamNet gives you and paste it into the box above.</li>
        </ol>
        <p className="sl-d" style={{ margin: '10px 0 0', fontSize: 13 }}>
          Planned leave from TeamNet then appears in Buddy cover and on Today by itself.
        </p>
      </Disclosure>
    </>
  );
}

// ─── Step 3: EMIS report + first CSV upload ────────────────────────────
function EmisStep({ practiceId, hasClinicians, setHasClinicians, setClinicianCountAdded, clinicianCountAdded, setParsedCsv }) {
  const supabase = createClient();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  // Summary panel: structured replacement for the old success string.
  // null when nothing's been uploaded this session; populated after a
  // successful parse with counts the user actually cares about.
  // Shape: { clinicians, locations, dates, patternsGenerated,
  //          patternsAlreadyExisted, totalClinicians }
  const [summary, setSummary] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef(null);

  // Clinician extraction logic — same TITLE_LIKE rule we use elsewhere
  // so a CSV name like "Smith, Jane (Mrs)" doesn't store "Mrs" as the
  // role. Title-like parens are dropped; the user picks a real role
  // later via the Clinicians tab.
  const TITLE_LIKE = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'doctor', 'prof', 'professor', 'rev', 'reverend', 'sir', 'dame', 'lord', 'lady']);

  const handleFile = async (file) => {
    setError('');
    setSummary(null);
    setUploading(true);
    try {
      const text = await file.text();
      const parsed = parseHuddleCSV(text);
      const csvNames = parsed.clinicians || [];
      if (csvNames.length === 0) {
        throw new Error('No clinicians were found in that file. Check it is the CSV exported from the EMIS appointment report.');
      }

      // Count unique site/location names across the parsed data. The
      // locationData shape is { date: { clinIdx: { locationName: count } } },
      // so walk all three levels and collect distinct location strings.
      // Used in the post-upload summary so the user knows whether the
      // upcoming Sites step has anything to configure.
      const uniqueLocations = new Set();
      for (const dateMap of Object.values(parsed.locationData || {})) {
        for (const clinMap of Object.values(dateMap || {})) {
          for (const loc of Object.keys(clinMap || {})) {
            if (loc && loc.trim()) uniqueLocations.add(loc.trim());
          }
        }
      }
      const dateCount = Object.keys(parsed.dateData || {}).length;

      // Generate initials for the batch. Two CSV name formats are common:
      //   "SURNAME, Forename"  → forename-then-surname initials: 'MB'
      //   "Forename Surname"   → same shape: 'MB'
      // Single-letter initials (just the surname's first letter, as the old
      // wizard did) collide constantly — every B-surname conflicted with
      // every other, and the database unique index
      // (practice_id, lower(initials)) WHERE status='active'
      // rejected 25+ of every 40-clinician import.
      //
      // Even two-letter initials can collide ("Michelle Balson" and
      // "Mark Banwell" both → 'MB'), so we dedupe within the batch by
      // appending a number ('MB', 'MB2', 'MB3'). The user can pick
      // meaningful initials in Quick Setup afterwards; this just makes
      // sure the import doesn't lose data.
      const baseInitialsFor = (csvName) => {
        const clean = csvName.replace(/\s*\([^)]*\)\s*$/, '').trim();
        // "SURNAME, Forename" → forename first
        if (clean.includes(',')) {
          const [surname, forename] = clean.split(',').map(s => s.trim());
          if (surname && forename) {
            return (forename.charAt(0) + surname.charAt(0)).toUpperCase();
          }
        }
        // "Forename Surname" or just "Surname"
        const parts = clean.split(/\s+/).filter(Boolean);
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
      };
      const usedInitials = new Set();
      const assignInitials = (csvName) => {
        const base = baseInitialsFor(csvName) || '';
        if (!base) return null; // empty → let it be NULL (DB skips uniqueness on null)
        let candidate = base;
        let n = 2;
        while (usedInitials.has(candidate)) {
          candidate = base + n;
          n++;
        }
        usedInitials.add(candidate);
        return candidate;
      };

      // Build clinician records — strip any parens that just contain
      // a title; let the user fix initials/role on the Clinicians tab.
      const newClinicians = csvNames.map((csvName) => {
        const cleanRaw = csvName.replace(/\s*\([^)]*\)\s*$/, '').trim();
        // EMIS CSVs use "Surname, Firstname" order; flip to
        // "Firstname Surname" so downstream matching (teamnet, room
        // allocator, buddy cover) treats the surname as the actual
        // surname rather than the first name. Without this flip, two
        // clinicians sharing a first name (Katie Ellison + Katie
        // Parkhouse) both get surname="Katie" and the teamnet matcher
        // collides.
        let flipped = cleanRaw;
        if (cleanRaw.includes(',')) {
          const parts = cleanRaw.split(',').map(s => s.trim());
          if (parts.length === 2 && parts[0] && parts[1]) {
            flipped = `${parts[1]} ${parts[0]}`;
          }
        }
        // Title-case any all-caps words (CSVs commonly have
        // "ELLISON, Katie" — surname uppercase, firstname mixed).
        const cleanName = flipped.split(/\s+/).map(w => {
          if (w.length > 1 && w === w.toUpperCase() && !/^(DR\.?|MR\.?|MRS\.?|MS\.?)$/i.test(w)) {
            return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
          }
          return w;
        }).join(' ');
        const roleMatch = csvName.match(/\(([^)]+)\)/);
        const rawRole = roleMatch ? roleMatch[1].trim() : '';
        // Canonicalise: maps "PracticeNurse" → "Practice Nurse", drops
        // titles (Dr, Mrs) and junk (Unknow) to no-role, keeps genuine
        // custom roles. (In this EMIS export the parenthetical is the
        // title, so most resolve to no role and the user assigns it.)
        const role = canonicaliseRole(rawRole);
        const guessedGroup = guessGroupFromRole(role) || 'admin';
        // Role-based buddy defaults: GP Partners and Salaried GPs default
        // in AND can cover; Registrars and ANPs default in but can't
        // cover; everyone else off. See buddyDefaultsForRole in lib/data.js
        // for the full table. Users still override per-clinician.
        const buddyDefaults = buddyDefaultsForRole(role);
        return {
          id: crypto.randomUUID(),
          name: cleanName,
          title: '',
          initials: assignInitials(csvName),
          role,
          group: guessedGroup,
          status: 'active',
          sessions: 0,
          ...buddyDefaults,
          showWhosIn: true,
          // Keep the raw CSV name as an alias so future appointment
          // imports (which use the original format) still match.
          aliases: [csvName],
        };
      });

      const res = await fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinicians: newClinicians }),
      });
      const body = await res.json().catch(() => ({}));
      // res.ok is true for 207 (Multi-Status) too. The API returns 207
      // when SOME inserts succeeded and others failed (e.g. on a unique
      // constraint). Treat that as a partial failure here so the user
      // can see what went wrong rather than getting a green tick while
      // half their team is silently missing.
      if (!res.ok || body?.ok === false) {
        const detail = Array.isArray(body?.errors) && body.errors.length > 0
          ? `${body.errors.length} clinician${body.errors.length === 1 ? '' : 's'} failed to save: ${body.errors.slice(0, 3).join('; ')}${body.errors.length > 3 ? '…' : ''}`
          : (body?.error || `Save failed (${res.status})`);
        throw new Error(detail);
      }

      setHasClinicians(true);
      setClinicianCountAdded(newClinicians.length);
      setSummary({
        clinicians: newClinicians.length,
        locations: uniqueLocations.size,
        dates: dateCount,
        // Pattern counts populated below if the auto-gen runs
        patternsGenerated: 0,
        patternsAlreadyExisted: 0,
        totalClinicians: newClinicians.length,
      });

      // Push parsed CSV up so the slot-types + sites steps can use it
      // immediately (no need to navigate away and back). Also save the
      // parsed blob to huddle_csv_data so it persists across reloads —
      // direct Supabase write rather than via the API to avoid Vercel's
      // 4.5MB function body limit (parsed CSV can be several MB).
      setParsedCsv?.(parsed);
      try {
        await supabase
          .from('huddle_csv_data')
          .upsert({ practice_id: practiceId, data: parsed }, { onConflict: 'practice_id' });
      } catch (e) {
        // Non-fatal: clinicians are saved, slot/site steps may need
        // a re-upload but the user has what they came for. Log + carry on.
        console.warn('Could not persist parsed CSV to huddle_csv_data:', e);
      }

      // ─── Auto-generate working patterns from CSV ───────────────────
      // For each clinician we just saved, look back at the recent CSV
      // history (the parsed blob we just stored) to infer their AM/PM
      // working pattern. Only clinicians WITHOUT an existing
      // working_patterns row get one — we never overwrite manual edits.
      try {
        const { inferAmPmPatterns } = await import('@/lib/auto-rota');
        // Fetch the inserted clinicians back to get their UUIDs (the
        // /api/v4/data response is { ok: true } without IDs). We need
        // them for the working_patterns foreign key.
        const { data: savedClinicians } = await supabase
          .from('clinicians')
          .select('id, name, initials, role, status, buddy_cover, aliases, metadata')
          .eq('practice_id', practiceId);
        if (savedClinicians && savedClinicians.length > 0) {
          // Skip clinicians who already have a pattern (don't overwrite).
          const ids = savedClinicians.map(c => c.id);
          const { data: existing } = await supabase
            .from('working_patterns')
            .select('clinician_id')
            .in('clinician_id', ids)
            .is('effective_to', null);
          const alreadyHasPattern = new Set((existing || []).map(r => r.clinician_id));
          const targets = savedClinicians
            .filter(c => !alreadyHasPattern.has(c.id))
            .map(c => ({
              id: c.id,
              name: c.name,
              initials: c.initials,
              role: c.role,
              status: c.status,
              buddyCover: !!c.buddy_cover,
              aliases: c.aliases || [],
            }));
          if (targets.length > 0) {
            const { patterns } = inferAmPmPatterns({
              huddleData: parsed,
              clinicians: targets,
              includeOnlyBuddyCover: false,
            });
            if (patterns && patterns.length > 0) {
              const today = new Date().toISOString().slice(0, 10);
              const inserts = patterns.map(p => ({
                clinician_id: p.clinicianId,
                effective_from: today,
                effective_to: null,
                pattern: p.pattern,
              }));
              const { error: wpErr } = await supabase
                .from('working_patterns')
                .insert(inserts);
              if (wpErr) {
                console.warn('Working pattern auto-generation failed:', wpErr);
              } else {
                setSummary(prev => prev ? {
                  ...prev,
                  patternsGenerated: patterns.length,
                  patternsAlreadyExisted: alreadyHasPattern.size,
                  totalClinicians: savedClinicians.length,
                } : prev);
              }
            }
          }
        }
      } catch (e) {
        console.warn('Auto-generate working patterns: error', e);
        // Non-fatal — user can fill the grid manually
      }
    } catch (e) {
      setError(e.message || 'The file could not be read as a CSV.');
    } finally {
      setUploading(false);
    }
  };

  const pick = (files) => { if (files?.[0] && !uploading) handleFile(files[0]); };

  return (
    <>
      <p style={PROSE}>
        GPDash reads appointments from an EMIS report. Download the report file, import it into EMIS and run it,
        then upload the CSV it produces. Your team is built from the clinicians in it.
      </p>

      <Note tone="mute" title="One report does it all.">
        This is the same CSV you upload each day from now on. Saved in EMIS, it takes about 30 seconds to run,
        and each upload refreshes the dashboard and adds any new clinicians.
      </Note>

      <div className="sl-in" style={{ padding: '14px 16px' }}>
        <div className="sl-k" style={{ marginBottom: 8 }}>1. Get the report into EMIS</div>
        <EmisReportCard variant="inline" />
      </div>

      <div className="sl-in" style={{ padding: '14px 16px' }}>
        <div className="sl-k" style={{ marginBottom: 8 }}>2. Upload the CSV it produces</div>
        <input ref={fileRef} id="wz-emis-file" type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-hidden="true"
          disabled={uploading} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
        {hasClinicians ? (
          <div className="sl-r" style={{ flexWrap: 'wrap', gap: '8px 14px' }}>
            <span className="sl-chip sl-chip-ok">Team ready</span>
            <span style={{ flex: '1 1 220px', minWidth: 0, lineHeight: 1.4 }}>
              {clinicianCountAdded > 0
                ? `${clinicianCountAdded} ${clinicianCountAdded === 1 ? 'clinician' : 'clinicians'} found in the report.`
                : 'Your team has been built from the report.'}
              <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>Roles and initials can be checked in the Your clinicians step, and later under Team, People.</span>
            </span>
            <button type="button" className="sl-btn" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? 'Reading the CSV…' : 'Upload again'}
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files); }}
            style={{ display: 'block', width: '100%', padding: '26px 16px', textAlign: 'center', cursor: uploading ? 'wait' : 'pointer', fontFamily: 'inherit', fontSize: 14, lineHeight: 1.5,
              borderRadius: 12, border: `2px dashed ${dragOver ? 'var(--accent-2)' : 'var(--sl-btn-bd)'}`, background: dragOver ? 'var(--sl-mute-soft)' : 'var(--g-field)', color: 'var(--g-text-hi)' }}>
            <span style={{ display: 'block', fontWeight: 500 }}>{uploading ? 'Reading the CSV…' : 'Drop the CSV here, or choose a file'}</span>
            <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>The file ends in .csv and comes from the EMIS report above.</span>
          </button>
        )}

        {summary && (
          <div role="status" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--sl-line)' }}>
            <div className="sl-r" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <span className="sl-chip sl-chip-ok">Imported</span>
              <span className="sl-chip sl-chip-mute">{summary.clinicians} {summary.clinicians === 1 ? 'clinician' : 'clinicians'}</span>
              <span className="sl-chip sl-chip-mute">{summary.locations} {summary.locations === 1 ? 'site' : 'sites'}</span>
              {summary.dates > 0 && <span className="sl-chip sl-chip-mute">{summary.dates} {summary.dates === 1 ? 'day' : 'days'} of appointments</span>}
            </div>
            {(summary.patternsGenerated > 0 || summary.patternsAlreadyExisted > 0) && (
              <p className="sl-d" style={{ ...PROSE, fontSize: 13 }}>
                {summary.patternsGenerated > 0 && (
                  <>Working days were worked out for {summary.patternsGenerated} of {summary.totalClinicians} clinicians{summary.patternsAlreadyExisted > 0 && <> ({summary.patternsAlreadyExisted} already had them)</>}. Check them in the Your clinicians step.</>
                )}
                {summary.patternsGenerated === 0 && summary.patternsAlreadyExisted > 0 && (
                  <>All {summary.patternsAlreadyExisted} existing working patterns were kept. Check or change them in the Your clinicians step.</>
                )}
              </p>
            )}
            {summary.locations > 1 && (
              <p className="sl-d" style={{ ...PROSE, fontSize: 13, marginTop: 4 }}>
                More than one site was found. The Practice sites step lets you choose a colour for each.
              </p>
            )}
          </div>
        )}
        {error && <Note tone="short" style={{ marginTop: 12 }}>The report was not imported. {error}</Note>}
      </div>
    </>
  );
}

// ─── Slot types and sites: shared ─────────────────────────────────────
// Both steps need the uploaded report. Arriving without one, say so
// instead of showing an empty list that looks broken.
function UploadFirstPrompt({ message }) {
  return (
    <Note tone="tight" title="Upload the appointment report first.">
      {message} Go back to the Appointment data step to upload it.
    </Note>
  );
}

// ─── Step 3: Slot types ────────────────────────────────────────────────
// Classify each slot type from the uploaded CSV.
//
// Three categories (mutually exclusive):
//   - Routine: bookable, not on-the-day (the bulk of demand)
//   - Urgent:  same-day / acute work
//   - Other:   not included in the routine/urgent capacity model
//             (admin, blocked, nursing, vaccinations, etc.) — the default
//
// Duty doctor is a SEPARATE, independent flag. A slot can be marked
// urgent AND duty doctor (typical) or routine AND duty doctor, or
// neither.
//
// Defaults: nothing is set until the user reviews. Slots default to
// "Other" so they don't inadvertently pollute the demand model.
// Heuristic suggestions are shown as hints — the user must explicitly
// pick to commit, or click "Apply suggestions" to commit all at once.
//
// Storage:
//   huddle_settings.savedSlotFilters.routine = { slotName: true, ... }
//   huddle_settings.savedSlotFilters.urgent  = { slotName: true, ... }
//   huddle_settings.dutyDoctorSlot           = [slotName, ...]
// Only true entries are written; slots not in either map are "Other".
// Compute average urgent OFFERED slots per weekday + session from the
// uploaded appointment CSV, using the urgent slot types the user just
// categorised. Returns { Monday: { am, pm }, ... } — a sensible starting
// point for expected urgent capacity that the practice can then tweak.

// ─── Step 4: Expected urgent capacity ──────────────────────────────────
// Its own step (was previously tucked under slot types). Lets the practice
// set how many urgent slots they aim to offer per session — autofilled from
// their appointment data, entered by hand, or skipped.
function CapacityStep({ practiceId, parsedCsv, slotFilters, onSetChange }) {
  return (
    <>
      <p style={PROSE}>
        How many urgent, same-day slots you expect to offer each morning and afternoon. Capacity planning holds each
        session against its number, and Today falls back to it when there is no demand prediction. Fill it in from
        your appointment report, enter it by hand, or skip it and set it later under Practice settings, Targets and demand model.
      </p>
      <UrgentCapacitySection
        practiceId={practiceId}
        parsedCsv={parsedCsv}
        slotFilters={slotFilters}
        onSet={onSetChange}
      />
    </>
  );
}

// Optional expected-urgent-capacity controls. Self-contained: reads + writes
// huddle_settings.expectedCapacity itself. Three paths — autofill from the
// appointment data, enter manually, or skip for now.
function UrgentCapacitySection({ practiceId, parsedCsv, slotFilters, onSet }) {
  const supabase = createClient();
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const [expected, setExpected] = useState(null);
  const [mode, setMode] = useState('closed');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [error, setError] = useState('');
  const loadedRef = useRef(false);

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    (async () => {
      const { data } = await supabase.from('practice_settings').select('huddle_settings').eq('practice_id', practiceId).maybeSingle();
      const ec = data?.huddle_settings?.expectedCapacity;
      if (ec && Object.keys(ec).length > 0) { setExpected(ec); setMode('set'); onSet?.(true); }
    })();
  }, [practiceId, supabase, onSet]);

  const persist = async (ec) => {
    setSaving(true);
    const { data: existing } = await supabase.from('practice_settings').select('huddle_settings').eq('practice_id', practiceId).maybeSingle();
    const merged = { ...(existing?.huddle_settings || {}), expectedCapacity: ec };
    setError('');
    const { error: err } = await supabase.from('practice_settings').upsert({ practice_id: practiceId, huddle_settings: merged }, { onConflict: 'practice_id' });
    setSaving(false);
    if (err) { setError(`The numbers were not saved. ${err.message}`); return; }
    setSavedAt(new Date());
    onSet?.(true);
  };

  const autofill = () => {
    const computed = computeExpectedUrgentFromCsv(parsedCsv, slotFilters);
    const filled = {};
    for (const d of DAYS) filled[d] = { am: computed[d]?.am ?? 0, pm: computed[d]?.pm ?? 0 };
    setExpected(filled);
    setMode('set');
    persist(filled);
  };
  const startManual = () => {
    const blank = {};
    for (const d of DAYS) blank[d] = { am: expected?.[d]?.am ?? '', pm: expected?.[d]?.pm ?? '' };
    setExpected(blank);
    setMode('manual');
  };
  const updateCell = (day, session, value) => {
    setExpected(prev => {
      const next = { ...(prev || {}) };
      next[day] = { ...(next[day] || {}), [session]: value === '' ? '' : (parseInt(value) || 0) };
      return next;
    });
  };
  const saveManual = () => {
    const clean = {};
    for (const d of DAYS) clean[d] = { am: parseInt(expected?.[d]?.am) || 0, pm: parseInt(expected?.[d]?.pm) || 0 };
    setExpected(clean);
    setMode('set');
    persist(clean);
  };

  const hasUrgent = slotFilters?.urgent && Object.values(slotFilters.urgent).some(Boolean);

  return (
    <>
      {mode === 'closed' && (
        <div>
          <div className="sl-r" style={{ flexWrap: 'wrap', gap: 10 }}>
            <button type="button" className="sl-btn" onClick={autofill} disabled={!hasUrgent} aria-describedby={hasUrgent ? undefined : 'wz-cap-why'}>
              Fill in from my appointment report
            </button>
            <button type="button" className="sl-btn" onClick={startManual}>Enter by hand</button>
          </div>
          {!hasUrgent && (
            <p id="wz-cap-why" className="sl-d" style={{ margin: '8px 0 0', fontSize: 13 }}>
              Filling in from the report needs at least one slot type marked as urgent in the Slot types step.
            </p>
          )}
        </div>
      )}

      {(mode === 'manual' || mode === 'set') && expected && (
        <div>
          <div style={{ overflowX: 'auto' }}>
            <table className="sl-table" style={{ width: '100%', minWidth: 420 }}>
              <caption className="sr-only">Urgent slots expected each session</caption>
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">Session</span></th>
                  {DAYS.map((d) => <th key={d} scope="col" style={{ textAlign: 'center' }}><abbr title={d} style={{ textDecoration: 'none' }}>{d.slice(0, 3)}</abbr></th>)}
                </tr>
              </thead>
              <tbody>
                {['am', 'pm'].map((session) => {
                  const word = session === 'am' ? 'Morning' : 'Afternoon';
                  return (
                    <tr key={session}>
                      <th scope="row" style={{ textAlign: 'left', fontWeight: 500 }}>{word}</th>
                      {DAYS.map((d) => (
                        <td key={d} style={{ textAlign: 'center' }}>
                          {mode === 'manual' ? (
                            <input type="number" inputMode="numeric" min={0} max={999} value={expected[d]?.[session] ?? ''}
                              onChange={(e) => updateCell(d, session, e.target.value)} aria-label={`${d} ${word.toLowerCase()}`}
                              style={{ ...FIELD_NUM, width: 68 }} />
                          ) : (
                            <span className="sl-m">{expected[d]?.[session] ?? 0}</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="sl-r" style={{ flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
            {mode === 'manual'
              ? <button type="button" className="sl-btn" style={{ fontWeight: 600 }} onClick={saveManual} disabled={saving}>{saving ? 'Saving…' : 'Save these numbers'}</button>
              : (
                <>
                  <button type="button" className="sl-btn" onClick={startManual}>Change</button>
                  <button type="button" className="sl-btn" onClick={autofill} disabled={!hasUrgent}>Fill in again from the report</button>
                </>
              )}
            <SaveState state={saving ? 'saving' : savedAt ? 'saved' : null} />
          </div>
        </div>
      )}
      {error && <Note tone="short">{error}</Note>}
    </>
  );
}

function SlotTypesStep({ practiceId, parsedCsv, slotFilters, setSlotFilters }) {
  const supabase = createClient();
  const trackSave = useTrackedSave();
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [error, setError] = useState('');
  const saveTimer = useRef(null);
  // Set of slot names the user has explicitly clicked. Slots NOT in this
  // set whose current category matches a suggestion are visually marked
  // as "auto-filled" — once the user interacts with them (clicks the
  // picker or duty toggle), they're treated as confirmed and the
  // "Suggested" badge goes away.
  const [userTouched, setUserTouched] = useState(() => new Set());
  // Latch so the auto-apply effect fires exactly once per mount even if
  // slotFilters changes in the meantime.
  const autoAppliedRef = useRef(false);

  const slotTypes = useMemo(() => {
    const list = parsedCsv?.allSlotTypes || [];
    return [...list].sort((a, b) => a.localeCompare(b));
  }, [parsedCsv]);

  const categoryOf = (name) => {
    if (slotFilters.urgent && slotFilters.urgent[name]) return 'urgent';
    if (slotFilters.routine && slotFilters.routine[name]) return 'routine';
    return 'other';
  };
  const isDuty = (name) => (slotFilters.dutyDoctorSlot || []).includes(name);

  const saveToDb = async (next) => {
    setSaving(true);
    setError('');
    const { data: existing } = await supabase
      .from('practice_settings')
      .select('huddle_settings')
      .eq('practice_id', practiceId)
      .maybeSingle();
    const merged = {
      ...(existing?.huddle_settings || {}),
      savedSlotFilters: {
        ...(existing?.huddle_settings?.savedSlotFilters || {}),
        routine: next.routine,
        urgent: next.urgent,
      },
      dutyDoctorSlot: next.dutyDoctorSlot,
    };
    const result = await trackSave(
      supabase
        .from('practice_settings')
        .upsert({ practice_id: practiceId, huddle_settings: merged }, { onConflict: 'practice_id' })
    );
    setSaving(false);
    if (result?.error) {
      setError(result.error.message);
      return;
    }
    setSavedAt(new Date());
  };

  const debouncedSave = (next) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveToDb(next), 500);
  };

  // ─── Auto-apply suggestions on first mount ───────────────────────────
  // If the user lands on this step for a brand-new practice (no slot
  // filters saved yet, no duty doctor flags), pre-fill the categories
  // using the heuristic suggestions. The user then confirms or
  // overrides — much faster than picking each slot from scratch.
  //
  // Only fires when the filters are completely empty; if there's any
  // existing classification the user has already reviewed the step and
  // we don't want to clobber their decisions. Latch via
  // autoAppliedRef so it runs at most once per mount.
  useEffect(() => {
    if (autoAppliedRef.current) return;
    if (!slotTypes || slotTypes.length === 0) return;
    const hasAnyClassification = (
      Object.values(slotFilters.routine || {}).some(Boolean)
      || Object.values(slotFilters.urgent || {}).some(Boolean)
      || (slotFilters.dutyDoctorSlot || []).length > 0
    );
    if (hasAnyClassification) {
      autoAppliedRef.current = true;
      return; // existing user-saved data; don't overwrite
    }
    // Build a fresh classification from suggestions
    const nextRoutine = {};
    const nextUrgent = {};
    const nextDuty = [];
    let appliedAny = false;
    for (const slot of slotTypes) {
      const sug = suggestSlotCategoryWithConfidence(slot);
      if (sug?.category === 'routine') {
        nextRoutine[slot] = true;
        appliedAny = true;
      } else if (sug?.category === 'urgent') {
        nextUrgent[slot] = true;
        appliedAny = true;
      }
    }
    if (!appliedAny) {
      autoAppliedRef.current = true;
      return;
    }
    const next = {
      routine: nextRoutine,
      urgent: nextUrgent,
      dutyDoctorSlot: nextDuty,
    };
    setSlotFilters(next);
    debouncedSave(next);
    autoAppliedRef.current = true;
    // ESLint: intentionally only depend on slotTypes — we don't want to
    // re-run if the user edits filters after first mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotTypes]);

  const setCategory = (slotName, category) => {
    // Strip slot from both maps first, then add to the chosen one
    // (if not "other"). Keeping only `true` entries means the dashboard's
    // urgent/routine check `urgentOverrides[name] === true` works without
    // surprise — "Other" is the absence of an entry, not a `false` value.
    const stripFromMap = (m) => {
      if (!m) return {};
      const next = { ...m };
      delete next[slotName];
      return next;
    };
    const next = {
      routine: stripFromMap(slotFilters.routine),
      urgent: stripFromMap(slotFilters.urgent),
      dutyDoctorSlot: slotFilters.dutyDoctorSlot || [],
    };
    if (category === 'routine') next.routine[slotName] = true;
    if (category === 'urgent') next.urgent[slotName] = true;
    setSlotFilters(next);
    // Explicit user pick → confirmed. Removes the "Suggested" badge so
    // the user can scan for slots they haven't yet looked at.
    setUserTouched(prev => {
      const out = new Set(prev);
      out.add(slotName);
      return out;
    });
    debouncedSave(next);
  };

  const toggleDuty = (slotName) => {
    const cur = (slotFilters.dutyDoctorSlot || []);
    const has = cur.includes(slotName);
    const nextDuty = has ? cur.filter(s => s !== slotName) : [...cur, slotName];
    const next = {
      routine: slotFilters.routine || {},
      urgent: slotFilters.urgent || {},
      dutyDoctorSlot: nextDuty,
    };
    setSlotFilters(next);
    setUserTouched(prev => {
      const out = new Set(prev);
      out.add(slotName);
      return out;
    });
    debouncedSave(next);
  };

  // "Apply suggestions" — commit every slot that has a confident suggestion
  // and isn't already classified. Slots without a suggestion stay in
  // "Other". Doesn't touch duty doctor flags — that's a separate
  // "Apply duty suggestions" action below.
  const applyCategorySuggestions = () => {
    const nextRoutine = { ...(slotFilters.routine || {}) };
    const nextUrgent = { ...(slotFilters.urgent || {}) };
    for (const slot of slotTypes) {
      const cur = categoryOf(slot);
      if (cur !== 'other') continue; // user already picked
      const suggested = suggestSlotCategory(slot);
      if (suggested === 'routine') nextRoutine[slot] = true;
      else if (suggested === 'urgent') nextUrgent[slot] = true;
    }
    const next = {
      routine: nextRoutine,
      urgent: nextUrgent,
      dutyDoctorSlot: slotFilters.dutyDoctorSlot || [],
    };
    setSlotFilters(next);
    debouncedSave(next);
  };

  if (!parsedCsv || slotTypes.length === 0) {
    return <UploadFirstPrompt message="Every slot type in the EMIS appointment report is listed here once it has been uploaded." />;
  }

  // Count by category for the summary line
  const summary = slotTypes.reduce((acc, s) => {
    acc[categoryOf(s)]++;
    if (isDuty(s)) acc.duty++;
    return acc;
  }, { routine: 0, urgent: 0, other: 0, duty: 0 });

  // Are there pending suggestions the user hasn't acted on?
  const pendingCategorySuggestions = slotTypes.some(s => categoryOf(s) === 'other' && suggestSlotCategory(s) !== null);

  const dutySlots = slotFilters.dutyDoctorSlot || [];
  const CATEGORIES = [['routine', 'Routine'], ['urgent', 'Urgent'], ['other', 'Other']];

  return (
    <>
      <p style={PROSE}>
        Say which slot types are <strong>routine</strong> GP appointments (booked ahead) and which are <strong>urgent</strong> (same day).
        Everything else stays as <strong>Other</strong> and is left out of the capacity figures: nurse and HCA clinics, blood tests,
        vaccinations, procedures and admin. A first pass has been made from the slot names; anything marked Check this is a guess worth a look.
      </p>

      {/* Duty doctor: usually one or two slot types, so chosen apart from the list */}
      <div className="sl-in" style={{ padding: '12px 16px' }}>
        <label htmlFor="wz-duty" style={{ display: 'block', fontWeight: 500, color: 'var(--g-text-hi)' }}>Duty doctor slot types</label>
        <p className="sl-d" style={{ margin: '2px 0 8px', fontSize: 13, lineHeight: 1.5 }}>
          The slot types that mean the duty or on-call doctor. Usually one or two. Today shows who holds them.
        </p>
        {dutySlots.length > 0 && (
          <ul style={{ listStyle: 'none', margin: '0 0 8px', padding: 0 }}>
            {dutySlots.map((slot) => (
              <li key={slot} className="sl-row" style={{ padding: '4px 0', flexWrap: 'wrap' }}>
                <span className="sl-m" style={{ flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>{slot}</span>
                <button type="button" className="sl-link" style={{ minHeight: 44 }} onClick={() => toggleDuty(slot)} aria-label={`Remove ${slot} from the duty doctor slot types`}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <select id="wz-duty" value="" onChange={(e) => { if (e.target.value) toggleDuty(e.target.value); }} style={{ ...FIELD, maxWidth: 420, cursor: 'pointer' }}>
          <option value="">Add a duty doctor slot type</option>
          {slotTypes.filter((s) => !dutySlots.includes(s)).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      <div className="sl-r" style={{ flexWrap: 'wrap', gap: 6 }}>
        <span className="sl-chip sl-chip-mute">{summary.routine} routine</span>
        <span className="sl-chip sl-chip-mute">{summary.urgent} urgent</span>
        <span className="sl-chip sl-chip-mute">{summary.other} other</span>
        <span className="sl-chip sl-chip-mute">{summary.duty} duty doctor</span>
        <span style={{ marginLeft: 'auto' }}>
          {saving || savedAt
            ? <SaveState state={saving ? 'saving' : 'saved'} />
            : <span className="sl-d" style={{ fontSize: 13 }}>Saves as you choose</span>}
        </span>
      </div>

      {pendingCategorySuggestions && (
        <div className="sl-in sl-r" style={{ padding: '10px 14px', flexWrap: 'wrap', gap: '8px 14px' }}>
          <span style={{ flex: '1 1 260px', minWidth: 0, lineHeight: 1.45 }}>
            Some slot types still marked Other have a suggested category from their name.
          </span>
          <button type="button" className="sl-btn" onClick={applyCategorySuggestions}>Use the suggestions</button>
        </div>
      )}

      <ul className="sl-in" style={{ listStyle: 'none', margin: 0, padding: '0 14px' }}>
        {slotTypes.map((slot) => {
          const cat = categoryOf(slot);
          const sug = suggestSlotCategoryWithConfidence(slot);
          const suggested = sug?.category || null;
          const confidence = sug?.confidence || null;
          const touched = userTouched.has(slot);
          const isAutoApplied = !touched && suggested && cat === suggested && cat !== 'other';
          const showCategorySuggestion = cat === 'other' && suggested !== null;
          return (
            <li key={slot} className="sl-row" style={{ flexWrap: 'wrap', gap: '6px 12px', padding: '8px 0' }}>
              <span style={{ flex: '1 1 220px', minWidth: 0, lineHeight: 1.4 }}>
                <span className="sl-m" style={{ overflowWrap: 'anywhere' }}>{slot}</span>
                {/* How the category got there, until the practice chooses for itself */}
                {isAutoApplied && confidence === 'high' && (
                  <span className="sl-chip sl-chip-ok" style={{ marginLeft: 8 }} title="Filled in from the slot name, with confidence">Filled in</span>
                )}
                {isAutoApplied && confidence === 'medium' && (
                  <span className="sl-chip sl-chip-tight" style={{ marginLeft: 8 }} title="A guess from the slot name: worth checking">Check this</span>
                )}
                {showCategorySuggestion && (
                  <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>
                    Suggested: {suggested}{confidence === 'medium' ? ' (a guess)' : ''}
                  </span>
                )}
              </span>
              <span role="group" aria-label={`Category for ${slot}`} className="sl-seg" style={{ flex: 'none' }}>
                {CATEGORIES.map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={cat === id} onClick={() => setCategory(slot, id)}>{label}</button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>

      {error && <Note tone="short">The slot types were not saved. {error}</Note>}

      <p className="sl-d" style={{ margin: 0, fontSize: 13 }}>
        These can be changed at any time under Practice settings, Slot filters.
      </p>
    </>
  );
}

function ReviewStep({ steps, stepDone, canComplete, requiredIncomplete, goToStep }) {
  const rows = steps.slice(0, -1).map((s, i) => ({ s, i, done: !!stepDone[i] }));
  return (
    <>
      <p style={PROSE}>
        {canComplete
          ? 'This is everything. Finish now and open Today, or go back to any optional step first. All of it can be changed later in Practice settings.'
          : `Nearly there. ${requiredIncomplete.map((s) => s.title).join(' and ')} still ${requiredIncomplete.length === 1 ? 'needs' : 'need'} finishing before setup can be completed.`}
      </p>
      <ul className="sl-in" style={{ listStyle: 'none', margin: 0, padding: '0 14px' }}>
        {rows.map(({ s, i, done }) => {
          const state = done ? 'done' : (s.required ? 'todo' : 'optional');
          return (
            <li key={s.id} className="sl-row" style={{ flexWrap: 'wrap', gap: '6px 12px', padding: '8px 0' }}>
              <span style={{ flex: '1 1 200px', minWidth: 0, color: 'var(--g-text-hi)' }}>{i + 1}. {s.title}</span>
              <span className={`sl-chip ${state === 'done' ? 'sl-chip-ok' : state === 'todo' ? 'sl-chip-tight' : 'sl-chip-mute'}`}>
                {state === 'done' ? 'Done' : state === 'todo' ? 'Needed' : 'Not set up'}
              </span>
              <button type="button" className="sl-btn" style={{ minWidth: 92 }} onClick={() => goToStep(i)} aria-label={`${done ? 'Review' : 'Go to'} step ${i + 1}, ${s.title}`}>
                {done ? 'Review' : state === 'todo' ? 'Finish it' : 'Set up'}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function ClinicianRolesStep({ practiceId, onSortedChange }) {
  const supabase = createClient();
  const [initialClinicians, setInitialClinicians] = useState(null);
  const [initialPatterns, setInitialPatterns] = useState({});
  const [sites, setSites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // ─── Initial load ────────────────────────────────────────────────
  // Mirrors what app/v4/practice/[id]/CliniciansTab.js does on the
  // server — fetch clinicians + working_patterns + sites in parallel,
  // adapt snake_case → v3-shape camelCase. We're a client component
  // (we have to be — we're inside the wizard's client SetupWizard)
  // so the fetch is on mount rather than at server-render time.
  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    const [
      { data: rows, error: cliErr },
      { data: patterns },
      { data: settingsRow },
    ] = await Promise.all([
      supabase
        .from('clinicians')
        .select('id, name, title, initials, role, group_id, status, sessions, buddy_cover, can_provide_cover, show_whos_in, aliases, linked_user_id, metadata, created_at')
        .eq('practice_id', practiceId)
        .order('name', { ascending: true }),
      supabase
        .from('working_patterns')
        .select('id, clinician_id, pattern, clinicians!inner(practice_id)')
        .eq('clinicians.practice_id', practiceId)
        .is('effective_to', null),
      supabase
        .from('practice_settings')
        .select('room_allocation')
        .eq('practice_id', practiceId)
        .maybeSingle(),
    ]);
    if (cliErr) {
      setError(cliErr.message);
      setLoading(false);
      return;
    }
    const patternByClinician = {};
    for (const wp of patterns || []) {
      patternByClinician[wp.clinician_id] = { id: wp.id, pattern: wp.pattern || {} };
    }
    // Adapt snake_case → v3-shape camelCase. Same logic as CliniciansTab.
    const adapted = (rows || []).map(c => {
      const meta = c.metadata || {};
      return {
        id: c.id,
        name: c.name,
        title: c.title,
        initials: c.initials,
        role: c.role,
        group: c.group_id,
        status: c.status,
        sessions: c.sessions || 0,
        buddyCover: !!c.buddy_cover,
        canProvideCover: c.can_provide_cover !== false,
        showWhosIn: c.show_whos_in !== false,
        aliases: c.aliases || [],
        linkedUserId: c.linked_user_id,
        primaryBuddy: meta.primaryBuddy || null,
        secondaryBuddy: meta.secondaryBuddy || null,
        roomPreferences: meta.roomPreferences || {},
        notes: meta.notes || '',
      };
    });
    setInitialClinicians(adapted);
    setInitialPatterns(patternByClinician);
    setSites(settingsRow?.room_allocation?.sites || []);
    setLoading(false);
    // Report "reviewed" status — the core task of this step is assigning a
    // role to every active clinician (which also drives their buddy-cover
    // defaults). Working patterns are a bonus set elsewhere, so we don't
    // gate completion on them. This is recomputed live as the user edits,
    // via onCliniciansChange below.
    onSortedChange?.(isCliniciansReviewed(adapted));
  }, [practiceId, supabase, onSortedChange]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (loading) {
    return <p className="sl-d" role="status" style={PROSE}>Loading your team…</p>;
  }

  if (error) {
    return <Note tone="short">The team could not be loaded. {error}</Note>;
  }

  if (!initialClinicians || initialClinicians.length === 0) {
    return (
      <Note tone="tight" title="No clinicians yet.">
        Go back to the Appointment data step and upload the EMIS CSV: the team is built from the clinicians in it.
      </Note>
    );
  }

  return (
    <>
      <p style={PROSE}>
        This is your team as read from the appointment report. Check each person&apos;s role, then choose Working days
        in the toolbar to set who works which mornings and afternoons. The same list is under Team, People afterwards.
      </p>
      <QuickSetupTable
        practiceId={practiceId}
        initialClinicians={initialClinicians}
        initialPatterns={initialPatterns}
        sites={sites}
        onCliniciansChange={(list) => onSortedChange?.(isCliniciansReviewed(list))}
      />
    </>
  );
}

// ─── Step 5: Practice sites ────────────────────────────────────────────
// Multi-site practices show appointments in different locations across
// the CSV. The dashboard uses site colours throughout (room allocation,
// Who's In legend, slot-type stacked bars) so picking colours early is
// useful — defaults are fine for single-site practices and they can
// skip this step.
//
// Storage: practice_settings.room_allocation.sites = [{ id, name, colour, gridSize, rooms }]
// The wizard only sets id/name/colour. Rooms get added later in v3
// Room Settings.
function SitesStep({ practiceId, parsedCsv, sites, setSites }) {
  const supabase = createClient();
  const trackSave = useTrackedSave();
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [error, setError] = useState('');
  const saveTimer = useRef(null);

  // Extract unique location names from the parsed CSV. locationData
  // shape: { date: { clinIdx: { locationName: count } } }
  const csvLocations = useMemo(() => {
    const seen = new Set();
    const ld = parsedCsv?.locationData || {};
    for (const date of Object.keys(ld)) {
      for (const idx of Object.keys(ld[date] || {})) {
        for (const loc of Object.keys(ld[date][idx] || {})) {
          if (loc && loc.trim()) seen.add(loc.trim());
        }
      }
    }
    return Array.from(seen).sort((a, b) => a.localeCompare(b));
  }, [parsedCsv]);

  // Merge CSV locations with existing configured sites so the user
  // sees BOTH (a) what's already configured and (b) any new
  // locations the CSV mentions that aren't yet sites. New ones get
  // a default colour from the rotation.
  const displayedSites = useMemo(() => {
    const existing = new Map(sites.map(s => [s.name, s]));
    const out = [...sites];
    csvLocations.forEach((loc, i) => {
      if (!existing.has(loc)) {
        out.push({
          id: `site-${Date.now()}-${i}`,
          name: loc,
          colour: SITE_COLOUR_PRESETS[(sites.length + i) % SITE_COLOUR_PRESETS.length],
          gridSize: 'small',
          rooms: [],
        });
      }
    });
    return out;
  }, [csvLocations, sites]);

  const saveToDb = async (nextSites) => {
    setSaving(true);
    setError('');
    const { data: existing } = await supabase
      .from('practice_settings')
      .select('room_allocation')
      .eq('practice_id', practiceId)
      .maybeSingle();
    const merged = {
      ...(existing?.room_allocation || {}),
      sites: nextSites,
    };
    const result = await trackSave(
      supabase
        .from('practice_settings')
        .upsert({ practice_id: practiceId, room_allocation: merged }, { onConflict: 'practice_id' })
    );
    setSaving(false);
    if (result?.error) {
      setError(result.error.message);
      return;
    }
    setSavedAt(new Date());
  };

  const updateColour = (siteId, colour) => {
    const next = displayedSites.map(s => s.id === siteId ? { ...s, colour } : s);
    setSites(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveToDb(next), 500);
  };

  const removeSite = (siteId) => {
    const next = displayedSites.filter(s => s.id !== siteId);
    setSites(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveToDb(next), 500);
  };

  if (!parsedCsv) {
    return <UploadFirstPrompt message="Sites are read from the locations in the EMIS appointment report." />;
  }

  if (displayedSites.length === 0) {
    return (
      <p style={PROSE}>
        No site or location names were found in the report, which is usual for a practice with one site.
        There is nothing to set here. Sites can be added later under Rooms.
      </p>
    );
  }

  return (
    <>
      <p style={PROSE}>
        {displayedSites.length === 1 ? 'One site was' : `${displayedSites.length} sites were`} found in the appointment report.
        Each has a colour that marks it across the dashboard: who is in, the capacity bars and the rooms. Choose one for each, or leave them as they are.
      </p>

      <ul className="sl-in" style={{ listStyle: 'none', margin: 0, padding: '0 14px' }}>
        {displayedSites.map((site) => (
          <li key={site.id} className="sl-row" style={{ flexWrap: 'wrap', gap: '8px 14px', padding: '10px 0' }}>
            <span className="sl-r" style={{ flex: '1 1 180px', minWidth: 0, gap: 10 }}>
              <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 6, background: site.colour, flex: 'none' }} />
              <span style={{ fontWeight: 500, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{site.name}</span>
            </span>
            <ColourPicker value={site.colour} onChange={(c) => updateColour(site.id, c)} name={site.name} />
            <button type="button" className="sl-btn" onClick={() => removeSite(site.id)} aria-label={`Remove ${site.name}`}>Remove</button>
          </li>
        ))}
      </ul>

      <div className="sl-r" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <span className="sl-d" style={{ fontSize: 13 }}>Rooms at each site are added later under Rooms.</span>
        {saving || savedAt
          ? <SaveState state={saving ? 'saving' : 'saved'} />
          : <span className="sl-d" style={{ fontSize: 13 }}>Saves as you choose</span>}
      </div>

      {error && <Note tone="short">The sites were not saved. {error}</Note>}
    </>
  );
}

const SITE_COLOUR_NAMES = ['Violet', 'Cyan', 'Orange', 'Pink', 'Lime', 'Blue', 'Teal', 'Purple', 'Yellow', 'Grey'];

function ColourPicker({ value, onChange, name }) {
  return (
    <span role="group" aria-label={`Colour for ${name}`} className="sl-r" style={{ flexWrap: 'wrap', gap: 4 }}>
      {SITE_COLOUR_PRESETS.map((c, i) => {
        const active = c.toLowerCase() === (value || '').toLowerCase();
        return (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-pressed={active}
            aria-label={SITE_COLOUR_NAMES[i]}
            title={SITE_COLOUR_NAMES[i]}
            style={{ width: 32, height: 32, padding: 0, borderRadius: 8, cursor: 'pointer', background: c, color: '#0b1220', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              border: active ? '2px solid var(--g-text-max)' : '1px solid var(--sl-btn-bd)' }}
          >
            {active && <Tick size={14} />}
          </button>
        );
      })}
    </span>
  );
}

// ─── Step 6: Demand history (optional) ─────────────────────────────────
function DemandStep({ practiceId, hasDemandData, setHasDemandData }) {
  const supabase = createClient();
  const [howToOpen, setHowToOpen] = useState(null); // 'askmygp' | 'anima' | null
  const [addingMore, setAddingMore] = useState(false);
  // History summary per source. Fetched on mount + refetched after upload
  // so the "what's unlocked" panel updates immediately.
  // Shape: [{ source, row_count, earliest_date, latest_date }]
  const [historySummary, setHistorySummary] = useState([]);

  const loadHistory = useCallback(async () => {
    const { data } = await supabase
      .from('demand_history_summary')
      .select('source, row_count, earliest_date, latest_date')
      .eq('practice_id', practiceId);
    setHistorySummary(data || []);
  }, [practiceId, supabase]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  // Compute total span across all sources + total rows. Used to drive
  // the feature-unlock checklist. Thresholds mirror the ones in
  // lib/demand-recalibration.js:
  //   MIN_SAMPLE_FOR_DOW       = 20 rows
  //   MIN_SPAN_DAYS_FOR_TREND  = 90 days
  //   MIN_SPAN_DAYS_FOR_MONTHS = 270 days
  const { totalRows, totalSpanDays, earliest, latest } = useMemo(() => {
    if (historySummary.length === 0) return { totalRows: 0, totalSpanDays: 0, earliest: null, latest: null };
    let rows = 0;
    let earliestStr = null;
    let latestStr = null;
    for (const h of historySummary) {
      rows += (h.row_count || 0);
      if (h.earliest_date && (!earliestStr || h.earliest_date < earliestStr)) earliestStr = h.earliest_date;
      if (h.latest_date && (!latestStr || h.latest_date > latestStr)) latestStr = h.latest_date;
    }
    let span = 0;
    if (earliestStr && latestStr) {
      span = Math.round((new Date(latestStr) - new Date(earliestStr)) / 86400000);
    }
    return { totalRows: rows, totalSpanDays: span, earliest: earliestStr, latest: latestStr };
  }, [historySummary]);
  const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <>
      <p style={PROSE}>
        GPDash predicts how many patient requests to expect on any day from your own history: the day of the week,
        school holidays, the weather and so on. Upload an export from <strong>AskMyGP</strong> or <strong>Anima</strong> to
        calibrate it to your practice. The kind of file is worked out for you. You can skip this and add it later.
      </p>

      {hasDemandData ? (
        <div className="sl-in" style={{ padding: '14px 16px' }}>
          <div className="sl-r" style={{ flexWrap: 'wrap', gap: '6px 12px', marginBottom: totalSpanDays > 0 ? 12 : 0 }}>
            <span className="sl-chip sl-chip-ok">Demand history uploaded</span>
            <span className="sl-d" style={{ fontSize: 13 }}>
              {totalRows > 0
                ? <>{totalRows.toLocaleString('en-GB')} {totalRows === 1 ? 'day' : 'days'} of data{earliest && latest && <>, {day(earliest)} to {day(latest)}</>}</>
                : 'The model has been calibrated.'}
            </span>
          </div>
          {totalSpanDays > 0 && (
            <>
              <div className="sl-k" style={{ marginBottom: 4 }}>What the model can now use</div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                <FeatureRow on={totalRows >= 1} label="Baseline demand" hint="The average number of requests a day." />
                <FeatureRow on={totalRows >= 20} label="Day of the week"
                  hint={totalRows >= 20 ? 'Mondays against Fridays, from your own numbers.' : `Needs 20 days of data; there are ${totalRows}.`} />
                <FeatureRow on={totalSpanDays >= 90} label="Growth over time"
                  hint={totalSpanDays >= 90 ? 'The trend across 90 days or more.' : `Needs 90 days of history; there are ${totalSpanDays}.`} />
                <FeatureRow on={totalSpanDays >= 270} label="Time of year"
                  hint={totalSpanDays >= 270 ? 'School holidays and winter pressure across the year.' : `Needs 270 days of history; there are ${totalSpanDays}.`} />
              </ul>
            </>
          )}
          <p className="sl-d" style={{ margin: '12px 0 10px', fontSize: 13, lineHeight: 1.5, maxWidth: '70ch' }}>
            {totalSpanDays >= 270
              ? 'There is enough history for every part of the model. More can be added at any time.'
              : 'More history lets the model use more. Add it now, or later under Practice settings, Targets and demand model.'}
          </p>
          {!addingMore
            ? <button type="button" className="sl-btn" onClick={() => setAddingMore(true)}>Add more history</button>
            : (
              <DemandUpload
                practiceId={practiceId}
                demandSettings={null}
                history={[]}
                onUploadSuccess={() => { loadHistory(); setAddingMore(false); }}
              />
            )}
        </div>
      ) : (
        <DemandUpload
          practiceId={practiceId}
          demandSettings={null}
          history={[]}
          onUploadSuccess={() => { setHasDemandData(true); loadHistory(); }}
        />
      )}

      {/* The two tools export differently, so each has its own steps */}
      <div>
        <Disclosure title="How to export from AskMyGP" id="wz-how-askmygp" open={howToOpen === 'askmygp'} onClick={() => setHowToOpen(howToOpen === 'askmygp' ? null : 'askmygp')}>
          <ol style={STEP_LIST}>
            <li>Sign in to AskMyGP and open <strong>Reports</strong>.</li>
            <li>Choose <strong>Crosstab, Demand data</strong> from the standard reports.</li>
            <li>Pick the dates you want. Twelve months gives the best calibration.</li>
            <li>Choose <strong>Export</strong> and save the CSV.</li>
            <li>Drop it onto the upload area above.</li>
          </ol>
        </Disclosure>
        <Disclosure title="How to export from Anima" id="wz-how-anima" open={howToOpen === 'anima'} onClick={() => setHowToOpen(howToOpen === 'anima' ? null : 'anima')}>
          <ol style={STEP_LIST}>
            <li>In Anima, go to <strong>Admin</strong>, then <strong>Audit results</strong>.</li>
            <li>Filter by the event <strong>patientReviewSubmit</strong> across the dates you want.</li>
            <li>Choose <strong>Export</strong>. The file is named <span className="sl-m">ExportedAuditResults_*.csv</span>.</li>
            <li>Drop it onto the upload area above.</li>
          </ol>
          <p className="sl-d" style={{ margin: '10px 0 0', fontSize: 13 }}>
            Requests sent in by patients and those entered by staff on a patient&apos;s behalf both count, as they do for AskMyGP.
          </p>
        </Disclosure>
      </div>
    </>
  );
}

// One part of the demand model: whether there is enough history for it.
function FeatureRow({ on, label, hint }) {
  return (
    <li className="sl-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: '2px 12px', padding: '8px 0' }}>
      <span className={`sl-chip ${on ? 'sl-chip-ok' : 'sl-chip-mute'}`} style={{ flex: 'none', minWidth: 68, justifyContent: 'center' }}>{on ? 'Ready' : 'Not yet'}</span>
      <span style={{ flex: '1 1 220px', minWidth: 0, lineHeight: 1.4 }}>
        <span style={{ display: 'block', color: 'var(--g-text-hi)', fontWeight: 500 }}>{label}</span>
        {hint && <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{hint}</span>}
      </span>
    </li>
  );
}

// ─── Step 7: Invite team (optional) ────────────────────────────────────
function InvitesStep({ practiceId, hasInvites, setHasInvites, setDirty }) {
  const supabase = createClient();
  const [emailsText, setEmailsText] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  // Track unsaved state for the wizard's beforeunload warning. The
  // textarea is the only field on the wizard without auto-save —
  // emails only persist after Send is clicked. Without this hook the
  // user could close the tab with a half-typed invite list and lose
  // it silently.
  useEffect(() => {
    setDirty?.(emailsText.trim().length > 0);
    return () => setDirty?.(false);
  }, [emailsText, setDirty]);

  // Live email parsing. Splits the textarea on whitespace, commas, and
  // semicolons (mirroring the BulkInviteButton parser), then validates
  // each token against a standard email regex. Distinguishing valid vs
  // invalid lets us show feedback inline — green chips for valid, amber
  // chips with a hint for things that look like emails but don't quite
  // parse (e.g. missing TLD). Without this, malformed input was just
  // silently dropped at send time which left users wondering why their
  // invite list was shorter than expected.
  const parsed = useMemo(() => {
    const emailRegex = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
    const tokens = emailsText.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    const seen = new Set();
    const validEmails = [];
    const duplicates = [];
    const invalid = [];
    for (const t of tokens) {
      const lower = t.toLowerCase();
      if (emailRegex.test(t)) {
        if (seen.has(lower)) {
          duplicates.push(t);
        } else {
          seen.add(lower);
          validEmails.push(lower);
        }
      } else {
        invalid.push(t);
      }
    }
    return { validEmails, duplicates, invalid };
  }, [emailsText]);

  const send = async () => {
    if (parsed.validEmails.length === 0) {
      setError('Enter at least one email address.');
      return;
    }
    setSending(true);
    setError('');
    setResult(null);
    const { data, error: err } = await supabase.rpc('bulk_invite_users_to_practice', {
      target_practice_id: practiceId,
      invitees: parsed.validEmails.map(email => ({ email, role: 'user' })),
    });
    setSending(false);
    if (err) {
      setError(`No invites were sent. ${err.message || ''}`.trim());
      return;
    }
    setResult(data);
    if (data?.created > 0) setHasInvites(true);
    setEmailsText('');
    setDirty?.(false);
  };

  const sendDisabled = sending || parsed.validEmails.length === 0;

  const n = parsed.validEmails.length;
  const chips = (list, tone, strike) => (
    <span className="sl-r" style={{ flexWrap: 'wrap', gap: 6 }}>
      {list.map((e, i) => (
        <span key={`${e}-${i}`} className={`sl-chip sl-chip-${tone}`} style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', textDecoration: strike ? 'line-through' : undefined }}>{e}</span>
      ))}
    </span>
  );

  return (
    <>
      <p style={PROSE}>
        Enter the email addresses of the people who should have access. Each is emailed an invitation by GPDash and sees the practice
        once they accept. Everyone starts as a user; roles can be raised later under Practice settings, Users. Skip this to look around first.
      </p>

      <div>
        <label htmlFor="wz-invites" style={{ display: 'block', fontWeight: 500, color: 'var(--g-text-hi)', marginBottom: 6 }}>Email addresses</label>
        <textarea
          id="wz-invites"
          rows={4}
          value={emailsText}
          onChange={(e) => { setEmailsText(e.target.value); setError(''); }}
          placeholder={'anna@example.com, ben@example.com\nchris@example.com'}
          aria-describedby="wz-invites-help"
          style={{ ...FIELD, minHeight: 110, padding: '10px 12px', lineHeight: 1.5, resize: 'vertical', display: 'block' }}
        />
        <div id="wz-invites-help" className="sl-d" style={{ fontSize: 13, marginTop: 6 }}>Separate them with commas, spaces or new lines.</div>
      </div>

      {/* What was understood from the box, as it is typed */}
      {(n > 0 || parsed.invalid.length > 0 || parsed.duplicates.length > 0) && (
        <div className="sl-in" role="status" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {n > 0 && (
            <div>
              <div className="sl-k" style={{ marginBottom: 6 }}>{n} to invite</div>
              {chips(parsed.validEmails, 'ok')}
            </div>
          )}
          {parsed.duplicates.length > 0 && (
            <div>
              <div className="sl-k" style={{ marginBottom: 6 }}>{parsed.duplicates.length} repeated, left out</div>
              {chips(parsed.duplicates, 'mute', true)}
            </div>
          )}
          {parsed.invalid.length > 0 && (
            <div>
              <div className="sl-k" style={{ marginBottom: 6, color: 'var(--sl-tight-fg)' }}>{parsed.invalid.length} not an email address, left out</div>
              {chips(parsed.invalid, 'tight')}
            </div>
          )}
        </div>
      )}

      <div>
        <button type="button" className="sl-btn" style={{ fontWeight: 600 }} onClick={send} disabled={sendDisabled}>
          {sending ? 'Sending…' : n > 0 ? `Send ${n} ${n === 1 ? 'invite' : 'invites'}` : 'Send invites'}
        </button>
      </div>

      {result && (
        <Note tone={result.created > 0 ? 'ok' : 'mute'}>
          {result.created > 0 && <>{result.created} {result.created === 1 ? 'invite' : 'invites'} sent. </>}
          {result.skipped > 0 && <>{result.skipped} left out: already invited or already a member. </>}
          {result.errored > 0 && <>{result.errored} could not be sent. </>}
          {result.created > 0 && <>Pending invites are listed under Practice settings, Users.</>}
        </Note>
      )}

      {error && <Note tone="short">{error}</Note>}
    </>
  );
}

// ─── Step 8: Public buddy cover link (optional) ────────────────────────
// Lets the practice opt in to a public-no-auth /buddy/<slug> page so the
// EMIS clipboard report can include a clickable URL. Default off; flip
// here or in Buddy Cover settings later.
//
// What flows where:
// - The persisted state lives on practices.buddy_cover_public (added in
//   migration 20260525120044). Toggle writes there directly via the
//   client supabase. wizard-side state is mirrored from server props +
//   updated optimistically on toggle.
// - The same toggle appears at the top of Buddy Cover settings — both
//   surfaces share the same DB column, so flipping it in one place is
//   reflected in the other.
function PublicBuddyStep({ practiceId, practiceSlug, buddyCoverPublic, setBuddyCoverPublic }) {
  const supabase = createClient();
  const trackSave = useTrackedSave();
  const [error, setError] = useState('');

  const toggle = async (next) => {
    setBuddyCoverPublic(next); // optimistic
    setError('');
    const promise = supabase
      .from('practices')
      .update({ buddy_cover_public: next })
      .eq('id', practiceId);
    const { error: err } = await trackSave(promise);
    if (err) {
      setBuddyCoverPublic(!next); // revert
      setError(`That was not saved. ${err.message}`);
    }
  };

  const publicUrl = typeof window !== 'undefined' && practiceSlug
    ? `${window.location.origin}/buddy/${practiceSlug}`
    : (practiceSlug ? `/buddy/${practiceSlug}` : '');

  return (
    <>
      <p style={PROSE}>
        Staff working in EMIS are not signed in to GPDash. Switch this on and today&apos;s buddy cover gets an address
        that anyone can open without signing in, ready to paste into your EMIS template.
      </p>

      <div>
        <Row label="Viewable without signing in"
          help={buddyCoverPublic ? 'Anyone with the address can see today\u2019s buddy cover.' : 'Only signed-in members of the practice can see buddy cover.'}>
          <Switch checked={buddyCoverPublic} onChange={toggle} label="Buddy cover viewable without signing in" />
        </Row>
        {buddyCoverPublic && publicUrl && (
          <Row label="Address" help="The Copy week and Copy day buttons on Buddy cover include it, so it is pasted into EMIS with the cover.">
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="sl-m"
              style={{ color: 'var(--g-text-hi)', textDecoration: 'underline', textUnderlineOffset: 2, overflowWrap: 'anywhere', minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>
              {publicUrl}
            </a>
          </Row>
        )}
      </div>

      <Note tone="tight" title="What it shows.">
        Your clinicians&apos; names, initials and roles, who is in or away today, and who is covering whom. No patient data, ever.
        Switch it off and the address stops working at once.
      </Note>

      {error && <Note tone="short">{error}</Note>}

      <p className="sl-d" style={{ margin: 0, fontSize: 13 }}>
        This can be changed at any time under Practice settings, Buddy rules.
      </p>
    </>
  );
}
