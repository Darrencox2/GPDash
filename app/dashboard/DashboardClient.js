'use client';

// /dashboard — the Supabase-authed clone of the v3 app shell.
//
// Visually identical to production gpdash.net (same Sidebar, same
// HuddleToday, same MyRota, etc.) but data flows through Supabase
// instead of the shared-password Redis blob.
//
// Auth flow:
// - Not signed in → redirect to /v4/login
// - Signed in but no practice selected → redirect to /v4/dashboard (practice picker)
// - Signed in with ?practice=UUID → load v3-shaped data from /api/v4/data
//
// Once data is loaded, this page is byte-for-byte the v3 shell — same
// Sidebar, same activeSection switching, same components. Components
// don't know they're talking to Postgres.

import { Suspense, lazy, Component } from 'react';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DAYS, getWeekStart, getActiveWeekStart, getCurrentDay, generateBuddyAllocations, getDefaultData, DEFAULT_SETTINGS, guessGroupFromRole, titleCaseName, toLocalIso, computeDayStatus, applyManualPresence, logEvent } from '@/lib/data';
import { predictDemand } from '@/lib/demandPredictor';
import { sweepWindDowns } from '@/lib/status-transitions';
import { regenerateCoverWindow, coverInputsFingerprint } from '@/lib/cover-regen';
import { buildEmisAttendance } from '@/lib/emis-attendance';
import { ToastProvider, useToast, PageSkeleton, confirmDialog } from '@/components/ui';
import CommandPalette from '@/components/CommandPalette';
import { APP_VERSION } from '@/lib/version';
import { CHANGELOG } from '@/lib/changelog';
import TeamPeople from '@/components/team/TeamPeople';
import SectionTabs from '@/components/SectionTabs';
import BottomNav from '@/components/BottomNav';
import { ShellContext } from '@/components/ui/slate';

// Places whose own top row draws the tabs (PageTop). Anything else still
// gets the plain tab strip above it.
const OWN_TOP = new Set(['huddle-today', 'briefing', 'buddy-cover', 'huddle-forward', 'huddle-forward-week', 'week-review', 'room-dashboard', 'team-people', 'staff-changes', 'workforce-planner', 'reporting', 'spend', 'meetings', 'huddle-rota']);
import Sidebar from '@/components/Sidebar';
import LinkClinicianSuggest from '@/components/LinkClinicianSuggest';
import { canEditPracticeData, isPlatformAdmin } from '@/lib/permissions';
import { createClient } from '@/utils/supabase/client';
import { takeFreshEntries, storeAuditEntries, loadAuditLog, AUDIT_KEEP } from '@/lib/audit-log';
import { DashboardCompletenessStrip } from '@/app/v4/_lib/SectionStatus';
import { reportError } from '@/lib/report-error';
import { noteAction, getTrail, isStaleBuildError, buildErrorReport } from '@/lib/error-context';
import MorningBriefing from '@/components/huddle/MorningBriefing';
import WeekInReview from '@/components/huddle/WeekInReview';
import StaffChanges from '@/components/workforce/StaffChanges';

// Shows the REAL error on screen when a section crashes, instead of
// Next.js's blank "client-side exception" page - a live diagnostic so a
// staff report can include the actual message.
class SectionErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null, info: null, copied: false, stale: false }; }
  static getDerivedStateFromError(error) {
    return { error, stale: isStaleBuildError(error) };
  }
  componentDidCatch(error, info) {
    console.error('[gpdash] section crashed:', error, info?.componentStack);
    this.setState({ info });
    reportError(error, { source: 'boundary', componentStack: info?.componentStack });

    // A chunk that will not load is almost always a stale tab: the browser is
    // holding a filename from a previous build, after a deploy or a rebuild.
    // The app is not broken, it is out of date — so reload it once. The
    // sessionStorage guard means a genuinely missing chunk cannot loop.
    if (isStaleBuildError(error)) {
      try {
        const KEY = 'gpdash-stale-reload';
        if (!sessionStorage.getItem(KEY)) {
          sessionStorage.setItem(KEY, String(Date.now()));
          window.location.reload();
        }
      } catch (e) { /* reloading is best effort */ }
    }
  }
  copy = () => {
    const text = buildErrorReport({
      error: this.state.error,
      componentStack: this.state.info?.componentStack,
      section: this.props.section,
      version: APP_VERSION,
      practice: this.props.practice,
    });
    const done = () => { this.setState({ copied: true }); setTimeout(() => this.setState({ copied: false }), 2500); };
    try {
      navigator.clipboard.writeText(text).then(done, () => {
        // Clipboard can be blocked; fall back to a selectable textarea.
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); done(); } finally { ta.remove(); }
      });
    } catch (e) { /* nothing more we can do */ }
  };
  render() {
    if (this.state.error) {
      const trail = getTrail();
      if (this.state.stale) {
        return (
          <div style={{ padding: 24 }}>
            <div className="glass" style={{ padding: 20, borderRadius: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--c-amber-2)' }}>GPDash has been updated</div>
              <div style={{ fontSize: 13, color: 'var(--meta)', marginTop: 6, maxWidth: '60ch', lineHeight: 1.6 }}>
                This tab was open while a new version went out, so part of the app it was
                trying to load no longer exists. Reloading picks up the new version — nothing
                is wrong and nothing is lost.
              </div>
              <button onClick={() => window.location.reload()} style={{ marginTop: 12, padding: '8px 16px', borderRadius: 'var(--r-md)', background: 'rgba(251,191,36,0.18)', border: '1px solid rgba(251,191,36,0.5)', color: 'var(--c-amber)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Reload GPDash</button>
            </div>
          </div>
        );
      }
      return (
        <div style={{ padding: 24 }}>
          <div className="glass" style={{ padding: 20, borderRadius: 16 }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--c-red)' }}>This section hit an error</div>
            <div style={{ fontSize: 13, color: 'var(--meta)', marginTop: 6 }}>
              Copy the details and send them to Darren — that is more useful than a screenshot,
              because it includes what you were doing.
            </div>
            <pre style={{ fontSize: 12, color: 'var(--g-text-hi)', whiteSpace: 'pre-wrap', marginTop: 10, background: 'rgba(0,0,0,0.3)', padding: 10, borderRadius: 'var(--r-md)' }}>{String(this.state.error?.message || this.state.error)}</pre>
            {trail.length > 0 && (
              <div style={{ marginTop: 10, fontSize: 12, color: 'var(--meta)' }}>
                <div style={{ fontWeight: 600, marginBottom: 3 }}>What you did just before</div>
                <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
                  {trail.slice(-4).map((t, i) => <li key={i}>{t.label}</li>)}
                </ol>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button onClick={this.copy} style={{ padding: '7px 14px', borderRadius: 'var(--r-md)', background: this.state.copied ? 'rgba(52,211,153,0.2)' : 'rgba(52,211,153,0.14)', border: `1px solid ${this.state.copied ? 'var(--link)' : 'rgba(52,211,153,0.45)'}`, color: 'var(--link)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                {this.state.copied ? 'Copied \u2713' : 'Copy error details'}
              </button>
              <button onClick={() => this.setState({ error: null, info: null })} style={{ padding: '7px 14px', borderRadius: 'var(--r-md)', background: 'rgba(99,102,241,0.2)', border: '1px solid rgba(99,102,241,0.5)', color: 'var(--accent-pale)', fontSize: 13, cursor: 'pointer' }}>Try again</button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Lazy-load section components — they're each 50–200KB with heavy
// dependencies. Loading them on demand cuts initial bundle dramatically
// and means the user doesn't pay for sections they never visit.
const BuddyDaily = lazy(() => import('@/components/buddy/BuddyDaily'));
// TeamMembers retired in v4.14.0 — see Team → People for the
// new home. Keeping the file in components/buddy/ for the moment so
// v3 production (on `main`) still has it; can be removed when that
// branch catches up.
const TeamRota = lazy(() => import('@/components/buddy/TeamRota'));
const BuddySettings = lazy(() => import('@/components/buddy/BuddySettings'));
// HuddleToday is the DEFAULT landing section, so start fetching its chunk the
// moment this module executes (parallel with hydration) instead of waiting for
// first render to trigger it. Removes a full network round-trip from the
// critical path on the daily route - most noticeable on mobile connections.
// Still code-split: other sections stay lazy and on-demand.
const huddleTodayChunk = import('@/components/huddle/HuddleToday');
const HuddleToday = lazy(() => huddleTodayChunk);
const HuddleForward = lazy(() => import('@/components/huddle/HuddleForward'));
const WorkloadAudit = lazy(() => import('@/components/huddle/WorkloadAudit'));
const WorkforcePlanner = lazy(() => import('@/components/workforce/WorkforcePlanner'));
const SpendTracker = lazy(() => import('@/components/workforce/SpendTracker'));
const MyRota = lazy(() => import('@/components/huddle/MyRota'));
const Meetings = lazy(() => import('@/components/meetings/Meetings'));
const RoomSettings = lazy(() => import('@/components/room/RoomSettings'));
const RoomDashboard = lazy(() => import('@/components/room/RoomDashboard'));
const Changelog = lazy(() => import('@/components/Changelog'));
const AccountSettings = lazy(() => import('@/components/AccountSettings'));
const PerfOverlay = lazy(() => import('@/components/PerfOverlay'));

// Static normalizer — same logic as the in-component one, but pulled to
// module scope so it can run at state-init time (before the component
// has rendered).
function normalizeDataStatic(d) {
  if (!d) return d;
  if (d.clinicians && !Array.isArray(d.clinicians)) d.clinicians = Object.values(d.clinicians);
  if (d.clinicians && Array.isArray(d.clinicians)) {
    d.clinicians = d.clinicians.map(c => ({
      ...c,
      name: titleCaseName(c.name) || c.name,
      group: c.group || guessGroupFromRole(c.role),
      status: c.longTermAbsent ? 'longTermAbsent' : (c.status || 'active'),
      longTermAbsent: c.status === 'longTermAbsent' || c.longTermAbsent || false,
      buddyCover: c.buddyCover !== undefined ? c.buddyCover : true,
      showWhosIn: c.showWhosIn !== undefined ? c.showWhosIn : true,
      source: c.source || 'manual',
      confirmed: c.confirmed !== undefined ? c.confirmed : true,
      aliases: c.aliases || [],
    }));
  }
  if (d.plannedAbsences && !Array.isArray(d.plannedAbsences)) d.plannedAbsences = Object.values(d.plannedAbsences);
  if (Array.isArray(d.plannedAbsences)) {
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    const cutoff = toLocalIso(yesterday);
    d.plannedAbsences = d.plannedAbsences.filter(a => a.endDate >= cutoff);
  }
  if (d.weeklyRota) {
    for (const day of Object.keys(d.weeklyRota)) {
      if (d.weeklyRota[day] && !Array.isArray(d.weeklyRota[day])) d.weeklyRota[day] = Object.values(d.weeklyRota[day]);
    }
  }
  if (d.dailyOverrides) {
    for (const key of Object.keys(d.dailyOverrides)) {
      const o = d.dailyOverrides[key];
      if (o) {
        if (o.present && !Array.isArray(o.present)) o.present = Object.values(o.present);
        if (o.scheduled && !Array.isArray(o.scheduled)) o.scheduled = Object.values(o.scheduled);
      }
    }
  }
  return d;
}

export default function DashboardRoot({ initialData = null, initialPracticeId = null, serverTimings = null, sectionStatuses = null, practiceManagementPath = null }) {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center" style={{ background: '#f1f5f9' }}>Loading...</div>}>
      <ToastProvider>
        <DashboardContent
          initialData={initialData}
          initialPracticeId={initialPracticeId}
          serverTimings={serverTimings}
          sectionStatuses={sectionStatuses}
          practiceManagementPath={practiceManagementPath}
        />
      </ToastProvider>
    </Suspense>
  );
}

function DashboardContent({ initialData, initialPracticeId, serverTimings, sectionStatuses, practiceManagementPath }) {
  const toast = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const practiceId = searchParams.get('practice') || initialPracticeId;
  const supabase = createClient();

  // Hydrate state from server-provided initial data. This means first paint
  // shows a fully-populated dashboard with no loading spinner.
  const [authChecked, setAuthChecked] = useState(!!initialData);
  const [data, setData] = useState(() => initialData ? normalizeDataStatic(initialData) : null);
  const [allPractices, setAllPractices] = useState(() => initialData?._v4?.practices || []);
  const [dataVersion, setDataVersion] = useState(0);
  const [loading, setLoading] = useState(!initialData);
  const [selectedWeek, setSelectedWeek] = useState(() => getActiveWeekStart());
  const [selectedDay, setSelectedDay] = useState(() => getCurrentDay());
  const [activeSection, setActiveSection] = useState('huddle-today');
  // Breadcrumb for crash reports: what the user navigated to, in order. Kept
  // in memory only — it exists so a pasted error says what led to it.
  useEffect(() => { noteAction(`Opened section: ${activeSection}`); }, [activeSection]);
  // Capacity planning answers to two sidebar entries: monthly and weekly.
  const isCapacity = activeSection === 'huddle-forward' || activeSection === 'huddle-forward-week';

  // Offline. The service worker answers from its last good copy when the
  // network fails and says so in a header; the browser says when it has
  // no connection at all. Either way the page says what it is showing and
  // refuses to pretend a save went through.
  const [offlineAt, setOfflineAt] = useState(null);   // ISO of the cached copy, or null
  const [browserOffline, setBrowserOffline] = useState(false);
  const noteResponse = useCallback((res) => {
    const at = res?.headers?.get?.('x-gpdash-offline');
    if (at != null) setOfflineAt(at || 'unknown');
  }, []);
  useEffect(() => {
    const on = () => setBrowserOffline(false);
    const off = () => setBrowserOffline(true);
    setBrowserOffline(typeof navigator !== 'undefined' && navigator.onLine === false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const isOffline = browserOffline || !!offlineAt;

  // ⌘K requests. Each carries a nonce so repeating the same one still fires.
  const [reqDate, setReqDate] = useState(null);       // { iso, n }
  const [reqWeek, setReqWeek] = useState(null);       // { n, nonce }
  const [reqRota, setReqRota] = useState(null);       // { initials, n }
  const [reqWall, setReqWall] = useState(null);       // nonce: open the wall board
  // { key, n }: a settings editor to open on arrival. Set from ?open= by
  // the links on Settings, Page settings.
  const [reqOpen, setReqOpen] = useState(null);
  // Team, People saves through its own endpoint, so the copy of the team
  // held here goes stale while it is open. Refetch once on the way out.
  // People edits the team, so it is for managers. Anyone else who arrives
  // there by address sees Staff changes, with its tab lit.
  const cannotEditTeam = !!data && !canEditPracticeData(data);
  useEffect(() => { if (activeSection === 'team-people' && cannotEditTeam) setActiveSection('staff-changes'); }, [activeSection, cannotEditTeam]);
  const peopleDirty = useRef(false);
  const reloadRef = useRef(null);
  useEffect(() => {
    if (activeSection !== 'team-people' && peopleDirty.current) { peopleDirty.current = false; reloadRef.current?.(); }
  }, [activeSection]);
  // One way to go somewhere, shared by the sidebar, the tabs and the
  // palette. Two destinations are not sections: the wall board is Today
  // shown full screen, and practice settings is its own route.
  const navigate = (id) => {
    if (id === 'wall-board') { setActiveSection('huddle-today'); setReqWall(Date.now()); return; }
    if (id === 'practice-settings') { router.push(`/v4/practice/${data?._v4?.practiceSlug || practiceId}`); return; }
    // People is the editable team list; without edit rights Team opens on
    // Staff changes instead.
    if (id === 'team-people' && !canEditPracticeData(data)) { setActiveSection('staff-changes'); return; }
    setActiveSection(id);
  };
  const shell = useMemo(() => ({ activeSection, navigate, data }), [activeSection, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const paletteDate = (isoDate) => { setActiveSection('huddle-today'); setReqDate({ iso: isoDate, n: Date.now() }); };
  const paletteWeek = (n) => { setActiveSection('huddle-forward-week'); setReqWeek({ n, nonce: Date.now() }); };
  const paletteClinician = (c) => { setActiveSection('huddle-rota'); setReqRota({ initials: c.initials, n: Date.now() }); };

  // "New since you were last here": one line, once per version, once the
  // practice has loaded. Nobody opens the changelog; everybody reads a toast.
  useEffect(() => {
    if (!data?._v4?.practiceName) return;
    try {
      const seen = localStorage.getItem('gpdash-seen-version');
      if (seen && seen !== APP_VERSION && CHANGELOG[0]) {
        toast(`New in ${APP_VERSION}: ${CHANGELOG[0].title}. Details under Changelog in the sidebar menu.`, 'success', 8000);
      }
      localStorage.setItem('gpdash-seen-version', APP_VERSION);
    } catch { /* private mode */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?._v4?.practiceName]);
  // Pick up `?section=X` after hydration. The previous useState initializer
  // pattern with `typeof window !== 'undefined'` doesn't work cross-page in
  // App Router — server renders with default, client hydrates with that
  // value, the useState initializer doesn't re-run. So we sync explicitly
  // here on mount when arriving from another route (e.g. Practice settings →
  // My account).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const section = new URL(window.location.href).searchParams.get('section');
    const open = new URL(window.location.href).searchParams.get('open');
    if (open) setReqOpen({ key: open, n: Date.now() });
    if (section === 'workload-audit') setActiveSection('reporting');
    else if (section === 'wall-board') { setActiveSection('huddle-today'); setReqWall(Date.now()); }
    // Retired ids that still sit in old links and bookmarks.
    else if (section === 'team-members') setActiveSection('team-people');
    else if (section) setActiveSection(section);

    // Remember this practice so launching the app at '/' (home-screen icon)
    // can redirect straight here in ONE hop with no network calls - see the
    // fast path in middleware.js. Uses the exact URL segment we would return
    // to; sanitised the same way middleware validates it.
    const m = window.location.pathname.match(/^\/p\/([a-zA-Z0-9-]{1,64})$/);
    if (m) {
      document.cookie = `gpdash-last-practice=${m[1]}; path=/; max-age=31536000; SameSite=Lax`;
    }
  }, []); // mount-only — subsequent in-page nav uses setActiveSection directly
  const [syncStatus, setSyncStatus] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [huddleData, setHuddleData] = useState(() => initialData?.huddleCsvData || null);
  // The CSV blob is no longer in the page payload (see /api/v4/huddle-data) —
  // fetch it immediately after first paint. Sections that need it show a
  // skeleton until it lands.
  const [huddleLoading, setHuddleLoading] = useState(() => !!initialData && !initialData?.huddleCsvData);
  // A refused save is a state, not an event: it stays until the user acts on it.
  const [saveConflict, setSaveConflict] = useState(null);
  useEffect(() => {
    // Run whenever the server-rendered payload carried no CSV blob - do NOT
    // gate on the huddleCsvDeferred flag (an adapter whitelist silently
    // stripped it once, killing this whole loader; the flag is advisory only).
    if (!initialData || initialData.huddleCsvData) return;
    let cancelled = false;
    (async () => {
      // Load the deferred huddle CSV. Hardened after a report of data
      // "vanishing on refresh": one retry on failure, and if the slim
      // endpoint errors OR claims empty, cross-check against the full
      // /api/v4/data GET (the long-proven CSV source) before believing it.
      // Loud console diagnostics so any recurrence tells us which leg fired.
      // NB: returns false ONLY for a genuinely missing blob. It used to also
      // return false when `cancelled` was set — and React StrictMode mounts
      // every effect twice in dev, so the first run's completed fetch hit
      // that path, was misread as "endpoint returned empty", and fired the
      // full-data fallback plus a scary console.error on every dashboard
      // load. The endpoint was never wrong; the diagnostic was.
      const applyBlob = (blob, updatedAt) => {
        if (!blob) return false;
        if (cancelled) return true;   // handled: a cancelled run must not trigger fallbacks
        setHuddleData(blob);
        if (updatedAt) setData((d) => (d ? { ...d, huddleCsvUpdatedAt: updatedAt } : d));
        return true;
      };
      const slim = async () => {
        const res = await fetch(`/api/v4/huddle-data?practice=${encodeURIComponent(practiceId)}`);
        noteResponse(res);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || `huddle-data ${res.status}`);
        return json;
      };
      try {
        let json;
        try { json = await slim(); }
        catch (e1) {
          console.error('[gpdash] huddle-data attempt 1 failed, retrying:', e1?.message);
          await new Promise((r) => setTimeout(r, 1200));
          json = await slim();
        }
        if (cancelled) return;
        if (!applyBlob(json.huddleCsvData, json.huddleCsvUpdatedAt)) {
          // Endpoint GENUINELY says empty — verify against the full data GET
          // before believing it, in case the slim path is wrong somewhere.
          const full = await fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`);
          const fj = await full.json().catch(() => ({}));
          if (full.ok && fj?.huddleCsvData) {
            console.error('[gpdash] slim huddle endpoint returned empty but full data has the CSV - loaded via fallback. Please report this.');
            applyBlob(fj.huddleCsvData, fj.huddleCsvUpdatedAt);
          }
        }
      } catch (err) {
        console.error('[gpdash] huddle-data failed after retry, falling back to full data GET:', err?.message);
        try {
          const full = await fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`);
          const fj = await full.json().catch(() => ({}));
          if (full.ok) applyBlob(fj?.huddleCsvData, fj?.huddleCsvUpdatedAt);
        } catch (e2) { console.error('[gpdash] fallback also failed:', e2?.message); }
      }
      if (!cancelled) setHuddleLoading(false);
    })();
    return () => { cancelled = true; };
    // Mount-only by design: this is the one-shot CSV fetch. Re-running it when
    // practiceId or initialData change would refetch a multi-megabyte blob on
    // every practice switch, which the loader above already handles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [huddleMessages, setHuddleMessages] = useState(() =>
    Array.isArray(initialData?.huddleMessages) ? initialData.huddleMessages : []
  );
  const huddleLoadedRef = useRef(false);
  const lastSentCsvRef = useRef(initialData?.huddleCsvData || null);  // tracks the last CSV reference we sent to the server, for save-time bandwidth optimisation
  // Optimistic-lock token for structural saves. Seeded from the server render,
  // refreshed by every load and every save. null means "unknown", which the
  // API treats as a legacy client and lets through — see the migration
  // 20260904120100_practice_data_version.sql.
  const practiceVersionRef = useRef(initialData?._v4?.dataVersion ?? null);

  // Single load effect: fetch data immediately. The API endpoint handles
  // auth and returns 401 if not signed in; we redirect on that.
  // No client-side auth round-trip — saves ~300-500ms on cold loads.
  // SKIPPED entirely when initialData was provided by the server component.
  useEffect(() => {
    if (initialData) return;  // already hydrated from SSR
    if (!practiceId) {
      router.replace('/v4/dashboard');
      return;
    }
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const res = await fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`);
        if (cancelled) return;
        noteResponse(res);

        if (res.status === 401) {
          router.replace('/v4/login');
          return;
        }
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          toast(err.error || `Failed to load data (${res.status})`, 'error', 4000);
          setLoading(false);
          return;
        }

        const json = await res.json();
        if (cancelled) return;
        const normalised = normalizeData(json);
        setData(normalised);
        setAuthChecked(true);
        if (json._v4?.practices) {
          setAllPractices(json._v4.practices);
        }
        // Adopt the lock token that goes with the data we just loaded.
        practiceVersionRef.current = json._v4?.dataVersion ?? null;
        if (json.huddleCsvData) {
          setHuddleData(json.huddleCsvData);
          lastSentCsvRef.current = json.huddleCsvData;  // baseline for diff
        }
        // Hydrate noticeboard messages — stored server-side under
        // practice_settings.extras.huddleMessages and surfaced on the v3
        // shape by the adapter. Falls back to [] when none.
        if (Array.isArray(json.huddleMessages)) {
          setHuddleMessages(json.huddleMessages);
        }

        // If the user is linked to a clinician AND no rota hash is set, set
        // it now so MyRota will default to "me"
        if (normalised._v4?.linkedClinicianId && typeof window !== 'undefined') {
          const me = normalised.clinicians?.find(c => c.id === normalised._v4.linkedClinicianId);
          if (me?.initials && !window.location.hash.startsWith('#rota-')) {
            window.location.hash = `rota-${me.initials}`;
          }
        }

        // Background TeamNet sync — fires if a calendar URL is set and the
        // last sync was more than 6 hours ago (or never). Doesn't block the UI.
        if (normalised.teamnetUrl) {
          const last = normalised.lastSyncTime ? new Date(normalised.lastSyncTime).getTime() : 0;
          const hours = (Date.now() - last) / 3_600_000;
          if (hours > 6) {
            // Fire and forget — sync runs in the background and updates state when done
            (async () => {
              try {
                const r = await fetch(`/api/v4/sync-teamnet?practice=${encodeURIComponent(practiceId)}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ url: normalised.teamnetUrl, clinicians: normalised.clinicians }),
                });
                const result = await r.json().catch(() => ({}));
                if (!r.ok || result.error) return;  // silent on error
                // The sync API writes the absence rows itself. All this
                // side has to do is remember when. It used to expect the
                // rows back in the response (a shape the API dropped long
                // ago) and re-POST them as the practice's ENTIRE absence
                // list — an empty one — which the diff endpoint dutifully
                // read as "delete every absence". Never send absences here.
                const lastSyncTime = new Date().toISOString();
                setData(prev => prev ? { ...prev, lastSyncTime } : prev);
                fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ lastSyncTime }),
                }).catch(() => {});
                // ...and the absences the sync just rewrote, so this session
                // is not a sync behind until the next reload.
                (async () => {
                  try {
                    const full = await fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`);
                    const fj = await full.json().catch(() => ({}));
                    if (full.ok && Array.isArray(fj?.plannedAbsences)) {
                      setData(prev => prev ? { ...prev, plannedAbsences: fj.plannedAbsences } : prev);
                    }
                  } catch { /* the next full load catches up */ }
                })();
              } catch {
                // background sync errors are silent
              }
            })();
          }
        }
      } catch (err) {
        if (!cancelled) toast('Failed to load data', 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [practiceId, router, toast, initialData, noteResponse]);

  // ─── Same normalization logic as v3 ──────────────────────────────
  const normalizeData = (d) => {
    if (!d) return d;
    if (d.clinicians && !Array.isArray(d.clinicians)) d.clinicians = Object.values(d.clinicians);
    if (d.clinicians && Array.isArray(d.clinicians)) {
      d.clinicians = d.clinicians.map(c => ({
        ...c,
        name: titleCaseName(c.name) || c.name,
        group: c.group || guessGroupFromRole(c.role),
        status: c.longTermAbsent ? 'longTermAbsent' : (c.status || 'active'),
        longTermAbsent: c.status === 'longTermAbsent' || c.longTermAbsent || false,
        buddyCover: c.buddyCover !== undefined ? c.buddyCover : true,
        showWhosIn: c.showWhosIn !== undefined ? c.showWhosIn : true,
        source: c.source || 'manual',
        confirmed: c.confirmed !== undefined ? c.confirmed : true,
        aliases: c.aliases || [],
      }));
    }
    if (d.plannedAbsences && !Array.isArray(d.plannedAbsences)) d.plannedAbsences = Object.values(d.plannedAbsences);
    if (Array.isArray(d.plannedAbsences)) {
      const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
      const cutoff = toLocalIso(yesterday);
      d.plannedAbsences = d.plannedAbsences.filter(a => a.endDate >= cutoff);
    }
    if (d.weeklyRota) {
      for (const day of Object.keys(d.weeklyRota)) {
        if (d.weeklyRota[day] && !Array.isArray(d.weeklyRota[day])) d.weeklyRota[day] = Object.values(d.weeklyRota[day]);
      }
    }
    if (d.dailyOverrides) {
      for (const key of Object.keys(d.dailyOverrides)) {
        const o = d.dailyOverrides[key];
        if (o) {
          if (o.present && !Array.isArray(o.present)) o.present = Object.values(o.present);
          if (o.scheduled && !Array.isArray(o.scheduled)) o.scheduled = Object.values(o.scheduled);
        }
      }
    }
    return d;
  };

  // ─── saveData — debounced, optimistic ──────────────────────────────
  // Rapid In/Out toggles, note edits etc. used to fire one fetch per
  // click. With network latency that meant 500ms+ per action. Now:
  //
  //   1. setData() updates UI immediately (already optimistic)
  //   2. The actual POST is debounced 250ms — multiple saves coalesce
  //   3. The "latest" data wins because we save state.dataRef.current
  //      at flush time, so we always POST the freshest data
  //
  // This means clicking In/Out 5 times rapidly = 1 network round-trip
  // instead of 5. Save still happens within ~300ms of the last click.
  const pendingSaveRef = useRef({ timer: null, latestData: null, showIndicator: false, pendingResolves: [] });

  const flushSaveOnce = useCallback(async () => {
    const pending = pendingSaveRef.current;
    if (!pending.latestData) return;
    const dataToSend = pending.latestData;
    const showIndicator = pending.showIndicator;
    const resolves = pending.pendingResolves;
    pending.latestData = null;
    pending.showIndicator = false;
    pending.pendingResolves = [];
    pending.timer = null;

    // ─── Huddle CSV data: write directly to Supabase ───────────────────
    // The parsed CSV blob can be megabytes (an EMIS export with 18k
    // lines covering multiple years produces several MB of slotRows
    // + per-date breakdowns). Vercel serverless functions reject
    // request bodies over 4.5MB with FUNCTION_PAYLOAD_TOO_LARGE, so we
    // can't route huddleCsvData through /api/v4/data. Instead we use
    // the browser's authenticated Supabase session to UPSERT it
    // directly — RLS on huddle_csv_data ensures only practice admins
    // can write. Audit row in csv_uploads via the same path.
    //
    // Once the CSV is on disk in Supabase, we strip it from the
    // /api/v4/data body so the small-payload diff stuff still goes
    // through the API as before.
    const csvChanged = dataToSend.huddleCsvData && dataToSend.huddleCsvData !== lastSentCsvRef.current;
    let csvWriteError = null;
    if (csvChanged) {
      try {
        const { data: uploadRow, error: uploadErr } = await supabase
          .from('csv_uploads')
          .insert({
            practice_id: practiceId,
            uploaded_by: (await supabase.auth.getUser()).data?.user?.id,
            uploaded_at: new Date().toISOString(),
            filename: 'browser-upload',
            notes: 'Uploaded via Today page',
          })
          .select('id')
          .single();
        if (uploadErr) throw uploadErr;
        const { error: csvErr } = await supabase
          .from('huddle_csv_data')
          .upsert({
            practice_id: practiceId,
            data: dataToSend.huddleCsvData,
            upload_id: uploadRow?.id || null,
          });
        if (csvErr) throw csvErr;
        lastSentCsvRef.current = dataToSend.huddleCsvData;
      } catch (e) {
        // Don't abort the rest of the save — small fields (clinicians,
        // weeklyRota, etc.) can still go through. But surface what
        // happened so the user knows the CSV didn't land.
        console.error('Direct CSV upload failed:', e);
        csvWriteError = e?.message || 'CSV upload failed';
      }
    }

    // Always strip huddleCsvData from the API body — it's huge and
    // doesn't need to go through Vercel even when unchanged. The
    // server's mutation 5 stays in place for compatibility with
    // anything else that might POST it (deprecated paths, scripts).
    // _dataVersion is the optimistic-lock token from the last GET or save.
    // The server only consults it on a structural save; In/Out toggles and
    // note edits take the fast path and are unaffected.
    const bodyToSend = { ...dataToSend, huddleCsvData: undefined, _dataVersion: practiceVersionRef.current };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast('You are offline. That change was not saved; make it again when the connection is back.', 'error', 6000);
      resolves.forEach(r => r({ error: 'offline' }));
      return;
    }

    try {
      const res = await fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyToSend),
      });
      const result = await res.json().catch(() => ({}));
      // Keep the lock token current. Every successful structural save returns
      // the version it claimed; without adopting it here the next save would
      // send a stale token and 409 against our own write.
      if (result.dataVersion != null) practiceVersionRef.current = result.dataVersion;

      if (csvWriteError) {
        toast(`CSV save failed: ${csvWriteError}`, 'error');
      } else if (res.status === 409 && result.conflict) {
        // Someone else saved between our load and this write. The old
        // behaviour was to overwrite them without anyone noticing.
        //
        // Local edits are deliberately left on screen — throwing away work the
        // user can see, to resolve a conflict they have not been told about
        // yet, is the same failure in the other direction. Instead: say what
        // happened, adopt their version, and let a deliberate repeat go
        // through.
        if (result.currentVersion != null) practiceVersionRef.current = result.currentVersion;
        setSaveConflict(result.error || 'Someone else saved a change to this practice while you were editing. Reload to pick up their version, then make your change again.');
      } else if (!res.ok) {
        toast(result.error || 'Save failed', 'error');
      } else if (result.errors?.length) {
        toast(`Partial save: ${result.errors.length} errors — ${result.errors[0]}`, 'error');
      } else if (showIndicator) {
        toast('Saved', 'success', 1500);
      }
      resolves.forEach(r => r(result));
    } catch (err) {
      console.error('Save failed:', err);
      toast('Save failed', 'error');
      resolves.forEach(r => r({ error: err.message }));
    }
  }, [practiceId, supabase, toast, setSaveConflict]);

  // One save in flight at a time. Each structural save sends the lock
  // version from the save before it, and only learns the next one from the
  // response - so a second flush that started while the first was still on
  // the wire (a slow diff save, then a click 250ms later, or the automatic
  // cover fill landing on top of the wind-down sweep) sent a version this
  // same browser had just used up, and was refused as "someone else saved".
  // Waiting for the previous save also lets the later edits coalesce.
  const saveInFlightRef = useRef(null);
  const flushSave = useCallback(async () => {
    while (saveInFlightRef.current) {
      try { await saveInFlightRef.current; } catch { /* its own error path reported it */ }
    }
    const run = flushSaveOnce();
    saveInFlightRef.current = run;
    try { await run; } finally {
      if (saveInFlightRef.current === run) saveInFlightRef.current = null;
    }
  }, [flushSaveOnce]);

  const saveData = useCallback((newData, showIndicator = true) => {
    // Pre-process: assign UUIDs to any new clinicians (v3 components use Date.now())
    const isUuid = (v) => typeof v === 'string' && v.length === 36 && v.split('-').length === 5;
    const idMap = {};
    if (Array.isArray(newData.clinicians)) {
      newData.clinicians = newData.clinicians.map(c => {
        if (isUuid(c.id)) return c;
        const newId = crypto.randomUUID();
        idMap[c.id] = newId;
        return { ...c, id: newId };
      });
    }
    if (Object.keys(idMap).length > 0) {
      if (newData.weeklyRota) {
        for (const day of Object.keys(newData.weeklyRota)) {
          newData.weeklyRota[day] = (newData.weeklyRota[day] || []).map(id => idMap[id] || id);
        }
      }
      if (Array.isArray(newData.plannedAbsences)) {
        newData.plannedAbsences = newData.plannedAbsences.map(a =>
          idMap[a.clinicianId] ? { ...a, clinicianId: idMap[a.clinicianId] } : a
        );
      }
      if (newData.dailyOverrides) {
        for (const k of Object.keys(newData.dailyOverrides)) {
          const o = newData.dailyOverrides[k];
          if (o?.present) o.present = o.present.map(id => idMap[id] || id);
          if (o?.scheduled) o.scheduled = o.scheduled.map(id => idMap[id] || id);
        }
      }
    }

    // Audit trail: send each entry a page has just added to the audit
    // table, and mark it so it is never sent twice. Best effort, and it
    // says so if it fails: the save itself still goes ahead.
    const { fresh, log } = takeFreshEntries(newData.auditLog);
    if (fresh.length) {
      newData = { ...newData, auditLog: log };
      const v = newData._v4 || {};
      storeAuditEntries(supabase, v.practiceId, fresh, v.userName || v.userEmail || null).then((err) => {
        if (err) toast(`The audit log entry was not recorded: ${err}`, 'warning', 6000);
      });
    }

    // Optimistic local update
    setData(newData);
    setDataVersion(v => v + 1);

    // Schedule debounced flush
    const pending = pendingSaveRef.current;
    pending.latestData = newData;
    pending.showIndicator = pending.showIndicator || showIndicator;
    if (pending.timer) clearTimeout(pending.timer);
    pending.timer = setTimeout(() => { flushSave(); }, 250);

    // Return a promise in case caller wants to await; resolves when flush completes
    return new Promise((resolve) => { pending.pendingResolves.push(resolve); });
  // supabase and toast are stable for the life of the page.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flushSave]);

  // The audit log lives in its own table; read it once the practice is
  // known and again after a refresh. Entries added since (not yet stored
  // when the read began) stay at the top.
  const auditPracticeId = data?._v4?.practiceId || null;
  const refreshAuditLog = useCallback(async (pid) => {
    if (!pid) return;
    const { log, error } = await loadAuditLog(supabase, pid);
    if (error) { console.warn('audit log read failed:', error); return; }
    setData(prev => {
      if (!prev || prev._v4?.practiceId !== pid) return prev;
      // Keep only entries not yet sent; anything sent is in the table.
      const local = (Array.isArray(prev.auditLog) ? prev.auditLog : []).filter(e => e && !e.stored);
      return { ...prev, auditLog: [...local, ...log].slice(0, AUDIT_KEEP) };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { refreshAuditLog(auditPracticeId); }, [auditPracticeId, refreshAuditLog]);

  // Flush any pending save when the user navigates away (or component unmounts)
  useEffect(() => {
    const onBeforeUnload = (e) => {
      const pending = pendingSaveRef.current;
      if (pending.timer) {
        clearTimeout(pending.timer);
        // We can't await the fetch on beforeunload reliably, so use sendBeacon
        // (fire-and-forget, browser keeps it alive after page unload).
        // Always strip huddleCsvData here — sendBeacon hits the same 4.5MB
        // Vercel limit and we can't direct-upload to Supabase during
        // unload (would need an await). Any unsaved CSV will be re-sent
        // on next dashboard load via the normal flush.
        try {
          const dataToSend = pending.latestData;
          if (dataToSend) {
            // No _dataVersion on the beacon, on purpose. A 409 arriving after
            // the page is gone can't be shown to anyone, so a refused unload
            // save would be exactly the silent loss the lock exists to stop.
            // The server treats a missing version as "bump unconditionally".
            const bodyToSend = { ...dataToSend, huddleCsvData: undefined };
            const blob = new Blob([JSON.stringify(bodyToSend)], { type: 'application/json' });
            navigator.sendBeacon(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`, blob);
          }
        } catch {}
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    // Hold the ref OBJECT, not its current value. Reading .current at cleanup
    // time is the intent here — we want whatever is pending at unmount, not
    // whatever was pending when the effect ran.
    const pendingRef = pendingSaveRef;
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      // Component unmounting — flush immediately
      const pending = pendingRef.current;
      if (pending.timer) {
        clearTimeout(pending.timer);
        flushSave();
      }
    };
  }, [practiceId, flushSave]);

  const ensureArray = (val) => { if (!val) return []; if (Array.isArray(val)) return val; return Object.values(val); };

  // All of these helpers are copied verbatim from v3 — the data shape is identical
  const getDateKey = () => { const dayIndex = DAYS.indexOf(selectedDay); const date = new Date(selectedWeek); date.setDate(date.getDate() + dayIndex); return toLocalIso(date); };
  const getDateKeyForDay = (day) => { const dayIndex = DAYS.indexOf(day); const date = new Date(selectedWeek); date.setDate(date.getDate() + dayIndex); return toLocalIso(date); };
  const getTodayKey = () => toLocalIso(new Date());
  const isPastDate = (dateKey) => dateKey < getTodayKey();
  const isToday = (dateKey) => dateKey === getTodayKey();
  const isClosedDay = (dateKey) => {
    // Manual entry in data.closedDays still wins
    if (data?.closedDays?.[dateKey] !== undefined) return true;
    // Auto-detect bank holidays from the demand predictor
    try {
      const d = new Date(dateKey + 'T12:00:00');
      const pred = predictDemand(d, null);
      if (pred?.isBankHoliday) return true;
    } catch {}
    return false;
  };
  const getClosedReason = (dateKey) => {
    if (data?.closedDays?.[dateKey] !== undefined) return data.closedDays[dateKey];
    try {
      const d = new Date(dateKey + 'T12:00:00');
      const pred = predictDemand(d, null);
      if (pred?.isBankHoliday) return 'Bank Holiday';
    } catch {}
    return '';
  };
  const toggleClosedDay = (dateKey, reason = 'Bank Holiday') => { if (isPastDate(dateKey)) return; const newClosedDays = { ...data.closedDays }; if (newClosedDays[dateKey]) delete newClosedDays[dateKey]; else newClosedDays[dateKey] = reason; saveData({ ...data, closedDays: newClosedDays }); };
  const hasPlannedAbsence = (clinicianId, dateKey) => ensureArray(data?.plannedAbsences).some(a => a.clinicianId === clinicianId && dateKey >= a.startDate && dateKey <= a.endDate);
  const getPlannedAbsenceReason = (clinicianId, dateKey) => { const absence = ensureArray(data?.plannedAbsences).find(a => a.clinicianId === clinicianId && dateKey >= a.startDate && dateKey <= a.endDate); return absence?.reason || 'Leave'; };
  // Cache day-status computations keyed by (dateKey, day, dataVersion).
  // The previous implementation reset the entire cache on every miss,
  // making it useless. Now we accumulate but evict stale entries (those
  // from a previous dataVersion) to bound memory.
  // EMIS attendance: who the appointment report says is working, per date.
  // It leads Buddy cover wherever the upload covers the date (see the
  // attendance rule above computeDayStatus in lib/data.js).
  const emisClinicians = data?.clinicians;
  const emis = useMemo(() => {
    try { return buildEmisAttendance(huddleData, emisClinicians); }
    catch (e) { console.error('[gpdash] EMIS attendance failed:', e?.message); return null; }
  }, [huddleData, emisClinicians]);
  const dayStatusCache = useRef({ version: 0, emis: null, entries: {} });
  const getCachedDayStatus = (dateKey, day) => {
    const cache = dayStatusCache.current;
    if (cache.version !== dataVersion || cache.emis !== emis) {
      // dataVersion bumped or a new EMIS upload — drop stale entries
      cache.version = dataVersion;
      cache.emis = emis;
      cache.entries = {};
    }
    const cacheKey = `${dateKey}-${day}`;
    if (cache.entries[cacheKey] === undefined) {
      cache.entries[cacheKey] = computeDayStatus(data, dateKey, day, emis);
    }
    return cache.entries[cacheKey];
  };
  const getDayStatus = (day) => getCachedDayStatus(getDateKeyForDay(day), day);
  const getPresentClinicians = (day) => getCachedDayStatus(getDateKeyForDay(day), day).present;
  const getAbsentClinicians = (day) => getCachedDayStatus(getDateKeyForDay(day), day).absent;
  const getDayOffClinicians = (day) => getCachedDayStatus(getDateKeyForDay(day), day).dayOff;
  const getClinicianStatus = (id, day) => { const s = getCachedDayStatus(getDateKeyForDay(day), day); if (s.present.includes(id)) return 'present'; if (s.absent.includes(id)) return 'absent'; return 'dayoff'; };

  // ── Change history (cover + rota edits) ──────────────────────────
  // Every attendance/rota edit is recorded in data.changeLog (capped at
  // 300 entries, newest first) with who/when/what, and can be reverted
  // from the History panel on the buddy cover page.
  const withChange = (d, entry) => ({ ...d, changeLog: [{ ts: Date.now(), uid: data?._v4?.userId || null, who: data?._v4?.userName || data?._v4?.userEmail || 'Unknown', ...entry }, ...ensureArray(d.changeLog)].slice(0, 300) });
  const clinicianLabel = (id) => { const c = ensureArray(data.clinicians).find(c => c.id === id); return c?.name || c?.initials || 'Unknown'; };
  const revertChange = (entry) => {
    if (entry.type === 'status') {
      if (getDateKeyForDay(entry.day) !== entry.dateKey) { toast?.('That date is no longer in the editable week', 'warning'); return; }
      togglePresence(entry.clinicianId, entry.day, entry.from);
    } else if (entry.type === 'rota') {
      const inNow = ensureArray(data.weeklyRota?.[entry.day]).includes(entry.clinicianId);
      const wantIn = entry.from === 'working';
      if (inNow === wantIn) { toast?.('Already back to the previous state', 'warning'); return; }
      toggleRotaDay(entry.clinicianId, entry.day);
    }
  };

  // A manual change for ONE person on ONE day. It is recorded against that
  // person only (dailyOverrides[dayKey].meta[id]); everyone else on the day
  // keeps following EMIS. Setting someone back to what EMIS / the pattern
  // already says removes their manual change, and the last one removed
  // clears the day's override altogether.
  // opts.confirm: record the decision even when it matches what EMIS says
  // (used when someone reviews a flagged clash and confirms it).
  const togglePresence = (id, day, targetStatus, opts = {}) => {
    const dateKey = getDateKeyForDay(day); if (isPastDate(dateKey)) return;
    const currentStatus = getClinicianStatus(id, day);
    const next = targetStatus || (currentStatus === 'present' ? 'dayoff' : currentStatus === 'dayoff' ? 'absent' : 'present');
    const { dailyOverrides: newOverrides, status: after } = applyManualPresence(data, dateKey, day, id, next, {
      emis, confirm: !!opts.confirm, by: data?._v4?.userName || data?._v4?.userEmail || null,
    });
    const clins = ensureArray(data.clinicians).filter(c => c.buddyCover && c.status !== 'left' && c.status !== 'administrative');
    const { allocations, dayOffAllocations } = generateBuddyAllocations(clins, after.present, after.absent, after.dayOff, data.settings || DEFAULT_SETTINGS);
    const newHistory = { ...data.allocationHistory, [dateKey]: { date: dateKey, day, allocations, dayOffAllocations, presentIds: after.present, absentIds: after.absent, dayOffIds: after.dayOff, hasOverride: after.hasOverride, overriddenIds: after.overriddenIds, emisLed: after.emisLed } };
    saveData(withChange({ ...data, dailyOverrides: newOverrides, allocationHistory: newHistory }, { type: 'status', day, dateKey, clinicianId: id, clinician: clinicianLabel(id), from: currentStatus, to: next }));
  };

  const getCurrentAllocations = () => data?.allocationHistory?.[getDateKey()] || null;
  const getClinicianById = (id) => ensureArray(data?.clinicians).find(c => c.id === id);

  const syncTeamNet = async (silent = false) => {
    if (!data?.teamnetUrl) {
      if (!silent) { setSyncStatus('Set TeamNet URL in Settings first'); setTimeout(() => setSyncStatus(''), 4000); }
      return;
    }
    if (!silent) setSyncStatus('Syncing...');
    try {
      const res = await fetch(`/api/v4/sync-teamnet?practice=${encodeURIComponent(practiceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: data.teamnetUrl, clinicians: ensureArray(data.clinicians) }),
      });
      const result = await res.json();
      if (result.error) {
        if (!silent) setSyncStatus(`Error: ${result.error}`);
      } else {
        // Rows are written by the sync API itself; only the timestamp is
        // ours to save. Then pull the fresh absence list straight back so
        // the board, briefing and cover regeneration see the sync without
        // waiting for a page reload.
        saveData({ ...data, lastSyncTime: new Date().toISOString() }, false);
        (async () => {
                  try {
                    const full = await fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`);
                    const fj = await full.json().catch(() => ({}));
                    if (full.ok && Array.isArray(fj?.plannedAbsences)) {
                      setData(prev => prev ? { ...prev, plannedAbsences: fj.plannedAbsences } : prev);
                    }
                  } catch { /* the next full load catches up */ }
                })();
        if (!silent) setSyncStatus(`Synced. ${result.imported ?? 0} absences imported, ${result.removed ?? 0} replaced`);
      }
    } catch (err) {
      if (!silent) setSyncStatus('Sync failed');
    }
    if (!silent) setTimeout(() => setSyncStatus(''), 4000);
  };

  // ═══ Wind-down sweep ═══
  // Resolve clinician status transitions on load: leavers whose cover
  // period has ended become status 'left'; long-term-sick clinicians whom
  // EMIS now shows with booked sessions are marked back (their absence is
  // truncated). Runs once per load for editors, only when huddle data is
  // present so the EMIS check is meaningful.
  // ── AUTO cover regeneration ─────────────────────────────────────────
  // The user should never need the "generate next 4 weeks" button after
  // routine changes. Watch a fingerprint of every cover input (statuses,
  // wind-downs, presence overrides, absences, rota, closed days); when it
  // moves after initial load, regenerate the 4-week window - debounced,
  // silent save, manual overrides re-applied where still valid.
  // allocationHistory is excluded from the fingerprint, so regeneration
  // can never re-trigger itself.
  const coverFpRef = useRef(null);
  const coverRegenTimer = useRef(null);
  useEffect(() => {
    if (!data) return;
    // EMIS leads attendance, so wait for the upload to load. Regenerating
    // without it would rebuild every day from the working pattern and then
    // rebuild them all again a second later.
    if (huddleLoading) return;
    const fp = coverInputsFingerprint(data, emis);
    if (coverFpRef.current === null) {
      // Baseline on load - and fill the window while we are here. Watching
      // only for CHANGES left a real gap: on a quiet week nothing changes,
      // but the far edge of the rolling 4 weeks advances with the calendar,
      // so days would silently arrive ungenerated. This is what the manual
      // "generate 4 weeks" button was really for; now nobody has to press it.
      coverFpRef.current = fp;
      if (!canEditPracticeData(data)) return;
      try {
        const res = regenerateCoverWindow(data, { emis });
        if (res.changed) saveData(res.data, false);
      } catch (e) {
        console.error('[gpdash] initial cover fill failed:', e?.message);
      }
      return;
    }
    if (fp === coverFpRef.current) return;
    coverFpRef.current = fp;
    if (!canEditPracticeData(data)) return;
    if (coverRegenTimer.current) clearTimeout(coverRegenTimer.current);
    coverRegenTimer.current = setTimeout(() => {
      try {
        const res = regenerateCoverWindow(data, { emis });
        if (res.changed) {
          saveData(res.data, false);
          toast('Buddy cover updated for the next 4 weeks', 'info', 3500);
        }
      } catch (e) {
        console.error('[gpdash] auto cover regen failed:', e?.message);
      }
    }, 1200);
    return () => { if (coverRegenTimer.current) clearTimeout(coverRegenTimer.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, emis, huddleLoading]);

  // Two passes. A finished leaver needs nothing from EMIS, so that half runs
  // as soon as the practice data is here; it used to wait for the huddle
  // CSV too, and on a load without one the leaver was never flipped at all.
  // The long-term-sick "back" check does need EMIS, so it runs again once
  // the CSV arrives.
  const windDownSweepDone = useRef({ base: false, huddle: false });
  useEffect(() => {
    if (!data || !canEditPracticeData(data)) return;
    const done = windDownSweepDone.current;
    if (huddleData ? done.huddle : done.base) return;
    done.base = true;
    if (huddleData) done.huddle = true;
    try {
      const res = sweepWindDowns(data, huddleData, { getDateKeyForDay });
      if (res.changed) {
        // Audit every automatic change - the sweep acts on its own, so a
        // paper trail matters even more than for manual actions.
        let swept = res.data;
        res.events.forEach((msg) => { swept = logEvent(swept, 'staff', `Automatic: ${msg}`); });
        saveData(swept, false);
        // Direct clinician-row writes - the bulk route is insert-only for
        // clinicians, so status/wind_down changes must land explicitly.
        try {
          const sb = supabaseRef.current || (supabaseRef.current = createBrowserClient());
          (res.dbUpdates || []).forEach((u) => {
            sb.from('clinicians').update(u.fields).eq('id', u.clinicianId)
              .then(({ error }) => { if (error) console.error('[gpdash] sweep persist failed:', error.message); });
          });
        } catch (e) { console.error('[gpdash] sweep persist error:', e?.message); }
        res.events.forEach((msg) => toast(msg, 'info', 6000));
      }
    } catch (e) { console.error('[gpdash] wind-down sweep failed:', e?.message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, huddleData]);

  // ═══ Daily automatic TeamNet sync ═══
  // Answering "what generates the TeamNet sync": previously ONLY the manual
  // Sync buttons. Now: once per browser per day, a couple of seconds after the
  // dashboard loads, we run the same sync silently so planned absences (and
  // therefore the buddy inconsistency checks) stay current without anyone
  // remembering to press the button. localStorage-gated so multiple tabs or
  // reloads the same day do not re-sync.
  useEffect(() => {
    if (!data?.teamnetUrl || !practiceId) return;
    const key = `gpdash-teamnet-daily-${practiceId}`;
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (localStorage.getItem(key) === today) return;
      localStorage.setItem(key, today);
    } catch { return; }
    const t = setTimeout(() => { syncTeamNet(true); }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.teamnetUrl, practiceId]);

  const getWeekAbsences = () => {
    const absences = ensureArray(data?.plannedAbsences);
    const weekStart = toLocalIso(selectedWeek);
    const weekEndDate = new Date(selectedWeek); weekEndDate.setDate(weekEndDate.getDate() + 4);
    const weekEnd = toLocalIso(weekEndDate);
    const weekAbsences = [];
    absences.forEach(a => { DAYS.forEach(day => { const dateKey = getDateKeyForDay(day); if (dateKey >= a.startDate && dateKey <= a.endDate && dateKey >= weekStart && dateKey <= weekEnd) { const clinician = getClinicianById(a.clinicianId); if (clinician) weekAbsences.push({ day, clinician, reason: a.reason }); } }); });
    return weekAbsences;
  };

  const toggleRotaDay = (clinicianId, day) => { const currentRota = ensureArray(data.weeklyRota[day]); const wasIn = currentRota.includes(clinicianId); const newRota = wasIn ? currentRota.filter(id => id !== clinicianId) : [...currentRota, clinicianId]; saveData(withChange({ ...data, weeklyRota: { ...data.weeklyRota, [day]: newRota } }, { type: 'rota', day, clinicianId, clinician: clinicianLabel(clinicianId), from: wasIn ? 'working' : 'off', to: wasIn ? 'off' : 'working' })); };
  const removeClinician = async (id) => { if (!(await confirmDialog({ message: 'Remove this clinician?', danger: true }))) return; const newClinicians = ensureArray(data.clinicians).filter(c => c.id !== id); const newRota = { ...data.weeklyRota }; DAYS.forEach(day => { newRota[day] = ensureArray(newRota[day]).filter(cid => cid !== id); }); saveData({ ...data, clinicians: newClinicians, weeklyRota: newRota }); };
  const updateClinicianField = (id, field, value) => { const newClinicians = ensureArray(data.clinicians).map(c => { if (c.id !== id) return c; let pv = value; if (field === 'sessions') pv = parseInt(value) || 6; if (field === 'primaryBuddy' || field === 'secondaryBuddy') pv = value ? (/^\d+$/.test(String(value)) ? parseInt(value) : value) : null; return { ...c, [field]: pv }; }); saveData({ ...data, clinicians: newClinicians }); };

  // Refresh without a page reload. A tab left open keeps the copy it loaded,
  // so a change made elsewhere (a status set in Practice settings, another
  // person's edit) never reached it - and its next structural save was then
  // refused as a conflict. This lands anything still queued, re-reads the
  // practice, adopts the new lock version, and lets the on-load cover fill
  // and wind-down sweep run again against the fresh copy.
  const reloadData = async () => {
    if (!practiceId) return { error: 'No practice' };
    const pending = pendingSaveRef.current;
    if (pending.timer) { clearTimeout(pending.timer); pending.timer = null; }
    if (pending.latestData || saveInFlightRef.current) {
      try { await flushSave(); } catch { /* reported by the save itself */ }
    }
    try {
      const res = await fetch(`/api/v4/data?practice=${encodeURIComponent(practiceId)}`, { cache: 'no-store' });
      noteResponse(res);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(json.error || `Refresh failed (${res.status})`, 'error', 5000);
        return { error: json.error || res.status };
      }
      practiceVersionRef.current = json._v4?.dataVersion ?? null;
      if (json.huddleCsvData) {
        setHuddleData(json.huddleCsvData);
        lastSentCsvRef.current = json.huddleCsvData;
      }
      coverFpRef.current = null;
      windDownSweepDone.current = { base: false, huddle: false };
      // The refresh route does not know the account profile name: keep the
      // one this page loaded with, so "who" stays a name and not an email.
      setData(prev => {
        const next = normalizeData(json);
        const keep = prev?._v4?.userName;
        return keep && next?._v4 && !next._v4.userName ? { ...next, _v4: { ...next._v4, userName: keep } } : next;
      });
      setDataVersion(v => v + 1);
      refreshAuditLog(json._v4?.practiceId);
      setSaveConflict(null);
      toast('Refreshed - showing the latest saved data', 'success', 2500);
      return { ok: true };
    } catch (e) {
      toast(`Refresh failed: ${e?.message || 'network error'}`, 'error', 5000);
      return { error: e?.message };
    }
  };
  reloadRef.current = reloadData;

  // Loading state
  if (loading && !data) {
    return <div className="min-h-screen flex items-center justify-center" style={{ background: '#f1f5f9' }}><PageSkeleton /></div>;
  }
  if (!data) {
    return <div className="min-h-screen flex items-center justify-center" style={{ background: '#0f172a', color: 'var(--g-text-mid)', fontSize: 14 }}>No data loaded.</div>;
  }

  const helpers = { ensureArray, getDateKey, getDateKeyForDay, getTodayKey, isPastDate, isToday, isClosedDay, getClosedReason, toggleClosedDay, hasPlannedAbsence, getPlannedAbsenceReason, getPresentClinicians, getAbsentClinicians, getDayOffClinicians, getClinicianStatus, getDayStatus, emis, togglePresence, getCurrentAllocations, getClinicianById, getWeekAbsences, syncTeamNet, toggleRotaDay, removeClinician, updateClinicianField, dataVersion, setDataVersion, setData, reloadData };

  // password is empty in v4 — components that look at it will get '' (BuddyDaily uses it for sync-teamnet which we've stubbed)
  const password = '';

  return (
    <div className="min-h-screen flex" style={{ background: 'var(--app-bg)' }}>
      <a href="#main-content" className="skip-link">Skip to content</a>
      <Sidebar activeSection={activeSection} setActiveSection={navigate} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} data={data} />
      <CommandPalette data={data} activeSection={activeSection} onSection={navigate} onDate={paletteDate} onWeek={paletteWeek} onClinician={paletteClinician} />
      <main id="main-content" tabIndex={-1} className="flex-1 min-h-screen min-w-0" style={{ background: 'var(--app-bg)' }}>
        {saveConflict && (
          <div role="alert" className="px-4 py-2.5 text-sm flex items-center gap-3 flex-wrap" style={{ background: 'rgba(220,38,38,0.12)', borderBottom: '1px solid rgba(220,38,38,0.35)', color: 'var(--c-red-2)' }}>
            <span className="flex-1 min-w-0">{saveConflict}</span>
            <button type="button" onClick={() => { reloadData(); }} className="px-3 py-1.5 rounded-lg text-xs font-medium flex-shrink-0" style={{ background: 'rgba(220,38,38,0.2)', border: '1px solid rgba(220,38,38,0.4)', color: 'var(--c-red-2)' }}>Reload</button>
            <button type="button" onClick={() => setSaveConflict(null)} aria-label="Dismiss this message" className="rounded flex items-center justify-center flex-shrink-0" style={{ minWidth: 24, minHeight: 24, color: 'var(--c-red-2)' }}>✕</button>
          </div>
        )}
        {isOffline && (
          <div role="status" className="px-4 py-2 text-sm flex items-center gap-3 flex-wrap" style={{ background: 'rgba(245,158,11,0.12)', borderBottom: '1px solid rgba(245,158,11,0.35)', color: 'var(--c-amber)' }}>
            <span className="font-semibold">You are offline.</span>
            <span>
              {offlineAt && offlineAt !== 'unknown'
                ? `Showing the copy saved at ${new Date(offlineAt).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}. Changes will not save until the connection is back.`
                : 'Showing the last copy this device saw. Changes will not save until the connection is back.'}
            </span>
          </div>
        )}
        {/* The two capacity views are one section wearing two hats. They
            share a boundary key so switching between them does not remount
            the page and lose which week you were looking at. */}
        <SectionErrorBoundary key={isCapacity ? 'huddle-forward' : activeSection} section={activeSection} practice={data?._v4?.practiceName}>
        <ShellContext.Provider value={shell}>
        <div className="sl-page mx-auto px-3 pb-6 pt-4 sm:px-4 lg:px-6 lg:pt-5 animate-in" style={{ maxWidth: 1640 }}>
          {/* "Is this you?" — auto-suggest matching clinician records when
              the signed-in user has a surname but isn't yet linked. */}
          <LinkClinicianSuggest data={data} />

          {/* Practice setup — section-by-section status strip. Auto-hides
              once everything's green. Click any segment to jump to that
              tab on the practice management page. */}
          {canEditPracticeData(data) && sectionStatuses && (
            <DashboardCompletenessStrip
              statuses={sectionStatuses}
              practicePath={practiceManagementPath}
            />
          )}

          {/* "Review your team" banner — appears when there are clinicians
              needing attention (missing initials or placeholder role like
              "Staff"). Most likely to fire right after a CSV upload, when
              a fresh practice has lots of CSV-discovered names with no
              initials and generic roles. Disappears as the user works
              through them. Only visible to admins/owners (the people
              with permission to fix it). */}
          {(() => {
            if (!canEditPracticeData(data)) return null;
            const PLACEHOLDER_ROLES = new Set(['', 'Staff', 'Unknown']);
            const needCount = ensureArray(data.clinicians).filter(c =>
              c.status !== 'left' && (
                !c.initials || c.initials.trim().length === 0 ||
                PLACEHOLDER_ROLES.has((c.role || '').trim())
              )
            ).length;
            if (needCount === 0) return null;
            const slug = data._v4?.practiceSlug || practiceId;
            return (
              <div style={{
                marginBottom: 20,
                padding: '14px 16px',
                background: 'rgba(245,158,11,0.08)',
                border: '1px solid rgba(245,158,11,0.2)',
                borderRadius: 'var(--r-md)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                flexWrap: 'wrap',
                lineHeight: 1.5,
              }}>
                <div style={{ fontSize: 13, color: 'var(--g-text-soft)', flex: '1 1 280px', minWidth: 0 }}>
                  <strong className="text-amber-400">Review your team</strong>
                  {' · '}{needCount} clinician{needCount === 1 ? '' : 's'} need{needCount === 1 ? 's' : ''} a role and initials. Quick setup is one row each, saves automatically.
                </div>
                <a
                  href={`/p/${slug}?section=team-people`}
                  style={{
                    fontSize: 12, fontWeight: 500, color: 'var(--g-text-max)',
                    background: '#d97706',
                    padding: '8px 14px', borderRadius: 'var(--r-sm)',
                    textDecoration: 'none', whiteSpace: 'nowrap', flexShrink: 0,
                  }}
                >Quick setup →</a>
              </div>
            );
          })()}
          {!OWN_TOP.has(activeSection) && <SectionTabs activeSection={activeSection} onSelect={navigate} data={data} />}
          <Suspense fallback={<div className="text-sm text-slate-400 py-12 text-center">Loading…</div>}>
          {activeSection === 'buddy-cover' && <BuddyDaily data={data} saveData={saveData} password={password} toast={toast} selectedWeek={selectedWeek} setSelectedWeek={setSelectedWeek} selectedDay={selectedDay} setSelectedDay={setSelectedDay} syncStatus={syncStatus} setSyncStatus={setSyncStatus} isGenerating={isGenerating} setIsGenerating={setIsGenerating} helpers={helpers} huddleData={huddleData} setActiveSection={setActiveSection} onRevertChange={revertChange} />}
          {huddleLoading && ['huddle-today','huddle-rota','huddle-forward','huddle-forward-week','week-review','reporting'].includes(activeSection) && <PageSkeleton />}
          {activeSection === 'team-people' && canEditPracticeData(data) && <TeamPeople data={data} practiceId={data?._v4?.practiceId || practiceId} onChanged={() => { peopleDirty.current = true; }} />}
          {activeSection === 'staff-changes' && <StaffChanges data={data} saveData={saveData} />}
          {activeSection === 'briefing' && <MorningBriefing data={data} huddleData={huddleData} huddleMessages={huddleMessages} />}
          {activeSection === 'week-review' && !huddleLoading && <WeekInReview requestedOpen={reqOpen} data={data} saveData={saveData} huddleData={huddleData} toast={toast} setActiveSection={setActiveSection} onOpenDate={paletteDate} onOpenWeek={paletteWeek} onOpenClinician={paletteClinician} />}
          {activeSection === 'huddle-today' && !huddleLoading && <HuddleToday data={data} saveData={saveData} toast={toast} huddleData={huddleData} setHuddleData={setHuddleData} huddleMessages={huddleMessages} setHuddleMessages={setHuddleMessages} setActiveSection={setActiveSection} requestedDate={reqDate} requestedWall={reqWall} />}
          {activeSection === 'huddle-rota' && !huddleLoading && <MyRota data={data} saveData={saveData} huddleData={huddleData} setActiveSection={setActiveSection} requestedInitials={reqRota} />}
          {activeSection === 'meetings' && <Meetings data={data} />}
          {isCapacity && !huddleLoading && <HuddleForward requestedOpen={reqOpen} data={data} saveData={saveData} huddleData={huddleData} setActiveSection={setActiveSection} view={activeSection === 'huddle-forward-week' ? 'week' : 'month'} requestedWeek={reqWeek} />}
          {activeSection === 'reporting' && !huddleLoading && <WorkloadAudit data={data} huddleData={huddleData} />}
          {activeSection === 'workforce-planner' && <WorkforcePlanner data={data} toast={toast} />}
          {activeSection === 'spend' && !canEditPracticeData(data) && (
            <div role="status" style={{ padding: '24px 20px', background: 'var(--g-card)', border: '1px solid var(--g-border)', borderRadius: 'var(--r-lg)', color: 'var(--g-text-mid)', fontSize: 14 }}>Locum spend is for practice managers. Ask an admin if you need to see it.</div>
          )}
          {activeSection === 'spend' && canEditPracticeData(data) && !huddleLoading && <SpendTracker requestedOpen={reqOpen} data={data} saveData={saveData} huddleData={huddleData} setActiveSection={setActiveSection} />}
          {activeSection === 'team-rota' && <TeamRota data={data} saveData={saveData} helpers={helpers} huddleData={huddleData} />}
          {activeSection === 'settings' && <BuddySettings data={data} saveData={saveData} password={password} syncStatus={syncStatus} setSyncStatus={setSyncStatus} helpers={helpers} huddleData={huddleData} />}
          {activeSection === 'changelog' && <Changelog />}
          {activeSection === 'account' && <AccountSettings data={data} />}
          {activeSection === 'room-settings' && <RoomSettings data={data} saveData={saveData} toast={toast} huddleData={huddleData} />}
          {activeSection === 'room-dashboard' && <RoomDashboard data={data} saveData={saveData} huddleData={huddleData} toast={toast} setActiveSection={setActiveSection} />}
          </Suspense>
        </div>
        <footer className="mt-8 pb-24 lg:pb-6 px-4 print:hidden">
          <div className="text-center" style={{ fontSize: 13, color: 'var(--g-text-mid)', lineHeight: 1.9 }}>
            GPDash · {data._v4?.practiceName || 'Practice'}
            {canEditPracticeData(data) && (
              <>
                {' · '}
                <a href={`/v4/practice/${data._v4?.practiceSlug || practiceId}`} style={{ color: 'var(--g-text-mid)', textDecoration: 'underline' }}>Manage practice</a>
              </>
            )}
            {isPlatformAdmin(data) && (
              <>
                {' · '}
                <a href="/v4/admin" style={{ color: 'var(--c-cyan-3)', textDecoration: 'underline' }}>Platform admin</a>
              </>
            )}
            {' · '}
            {allPractices.length > 1 ? (
              <select
                aria-label="Switch practice"
                value={practiceId}
                onChange={(e) => {
                  const p = allPractices.find(x => x.id === e.target.value);
                  router.push(`/p/${p?.slug || e.target.value}`);
                }}
                style={{
                  background: 'transparent',
                  border: '1px solid rgba(148,163,184,0.3)',
                  color: 'var(--g-text-mid)',
                  fontSize: 13,
                  padding: '4px 8px',
                  borderRadius: 8,
                  cursor: 'pointer',
                }}
              >
                {allPractices.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.role})
                  </option>
                ))}
              </select>
            ) : (
              <a href="/v4/dashboard" style={{ color: 'var(--g-text-mid)', textDecoration: 'underline' }}>Switch practice</a>
            )}
            {' · '}
            <button
              onClick={async () => { await supabase.auth.signOut(); router.push('/v4/login'); }}
              style={{ background: 'none', border: 'none', color: 'var(--g-text-mid)', textDecoration: 'underline', cursor: 'pointer', fontSize: 'inherit', padding: 0 }}
            >Sign out</button>
          </div>
        </footer>
        </ShellContext.Provider>
      </SectionErrorBoundary>
      </main>
      <BottomNav activeSection={activeSection} onNavigate={navigate} onMore={() => setSidebarOpen(true)} />
      {searchParams.get('debug') === 'perf' && (
        <Suspense fallback={null}>
          <PerfOverlay serverTimings={serverTimings} />
        </Suspense>
      )}
    </div>
  );
}
