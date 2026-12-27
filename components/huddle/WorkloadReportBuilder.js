'use client';
import { useState, useMemo, useEffect, useCallback } from 'react';
import MultiSelect from '@/components/ui/MultiSelect';
import { useToast } from '@/components/ui';
import { PageTop, Panel } from '@/components/ui/slate';
import {
  buildFacts, buildSessionFacts, runReport, collectGroupFacts, describeMeasure, isTimeDimension,
  makeConditionalColour, groupByOptionsForGrain, splitByOptionsForGrain, RANGE_OPTIONS, rangeLabel,
  buildFilterOptions, buildReportRows, reportRowsToCsv, reportInsight, REPORT_PALETTE as PALETTE, REPORT_SINGLE as SINGLE,
} from '@/lib/workload-report';
import { weeklyDigest } from '@/lib/reporting-digest';
import ReportScheduleModal from './ReportScheduleModal';
import ReportsLanding from './reports/ReportsLanding';
import { Segmented, ChipGroup, Step, Disclosure, Label, Check, FIELD_STYLE, ReportStyles } from './reports/controls';
import { BarsView, StackedView, TrendView, TableView, DrillModal } from './reports/charts';
import { createClient } from '@/utils/supabase/client';
import { canEditPracticeData } from '@/lib/permissions';

const STATUS_OPTS = [
  { id: 'available', label: 'Available', colour: '#10b981' },
  { id: 'embargoed', label: 'Embargoed', colour: '#f59e0b' },
  { id: 'booked', label: 'Booked', colour: '#ef4444' },
];
const CATEGORY_OPTS = [
  { id: 'urgent', label: 'Urgent', colour: '#ef4444' },
  { id: 'routine', label: 'Routine', colour: '#10b981' },
  { id: 'other', label: 'Other', colour: 'var(--g-text-mid)' },
];
const SESSION_MODE_OPTS = [
  { id: 'worked', label: 'Worked' },
  { id: 'slottype', label: 'Includes slot type(s)' },
  { id: 'busiest', label: 'Most urgent slots' },
  { id: 'duty', label: 'Duty doctor' },
];
const SESSION_OPTS = [
  { id: 'am', label: 'AM', colour: '#f59e0b' },
  { id: 'pm', label: 'PM', colour: '#6366f1' },
];
// Bar colours (PALETTE, SINGLE) come from lib/workload-report so the emailed
// chart and this one cannot end up different colours.

const SELECT_CLASS = 'sl-in w-full';
const NUM_STYLE = { ...FIELD_STYLE, width: 68 };
const INDENT = { paddingLeft: 12, borderLeft: '2px solid var(--sl-btn-bd)', display: 'flex', flexDirection: 'column', gap: 8 };

export default function WorkloadReportBuilder({ data, huddleData }) {
  const hs = useMemo(() => data?.huddleSettings || {}, [data?.huddleSettings]);
  const canEdit = canEditPracticeData(data);
  const practiceId = data?._v4?.practiceId || null;
  const userId = data?._v4?.userId || null;

  const clinicians = useMemo(() => {
    if (!data?.clinicians) return [];
    const list = Array.isArray(data.clinicians) ? data.clinicians : Object.values(data.clinicians);
    return list.filter(c => c.status !== 'left').map(c => ({ id: c.id, name: c.name, role: c.role || 'Unspecified' }));
  }, [data?.clinicians]);

  const slotData = useMemo(() => buildFacts(huddleData, clinicians, hs), [huddleData, clinicians, hs]);
  const sessionData = useMemo(() => buildSessionFacts(slotData.facts, hs?.dutyDoctorSlot), [slotData, hs?.dutyDoctorSlot]);
  const filterOpts = useMemo(() => buildFilterOptions(clinicians, slotData), [clinicians, slotData]);

  // View: 'gallery' (pick a report) | 'builder' (work on one).
  const [view, setView] = useState('gallery');
  // Which view of the landing page is showing: gallery | saved | schedules.
  const [page, setPage] = useState('gallery');
  const [reportName, setReportName] = useState('Custom report');
  // Tracks the report currently open so editing + saving works in place.
  // loadedSavedId: the saved_reports row id when editing a saved report
  // (null for a preset or a scratch report). baseConfig: the snapshot to
  // reset back to.
  const [loadedSavedId, setLoadedSavedId] = useState(null);
  const [baseConfig, setBaseConfig] = useState(null);
  // 'preset' | 'saved' | 'scratch' — drives how Save behaves.
  const [origin, setOrigin] = useState('scratch');

  // Config state.
  const [grain, setGrain] = useState('sessions');
  const [num, setNum] = useState({ statuses: [], categories: [], mode: 'busiest', slotTypes: [], sessions: [] });
  const [denomMode, setDenomMode] = useState('group');
  const [denom, setDenom] = useState({ statuses: ['available','embargoed','booked'], categories: [], mode: 'worked', slotTypes: [], sessions: [] });
  const [groupBy, setGroupBy] = useState('clinician');
  const [splitBy, setSplitBy] = useState('none');
  const [range, setRange] = useState('last8next8');
  const [chart, setChart] = useState('bars');
  const [globalFilter, setGlobalFilter] = useState({ clinicianIds: [], roles: [], locations: [], slotTypes: [], sessions: [] });
  const [excludeSystem, setExcludeSystem] = useState(true);
  const [sort, setSort] = useState('value');
  const [topN, setTopN] = useState(0);
  const [refOn, setRefOn] = useState(true);
  const [refMode, setRefMode] = useState('auto');
  const [refCustom, setRefCustom] = useState('');
  // Colour.
  const [colourMode, setColourMode] = useState('conditional'); // multi | single | conditional
  const [condMode, setCondMode] = useState('auto');            // auto | custom
  const [condLow, setCondLow] = useState('');
  const [condHigh, setCondHigh] = useState('');
  const [condInvert, setCondInvert] = useState(false);

  // Saved reports.
  const [savedReports, setSavedReports] = useState([]);
  const [savingReport, setSavingReport] = useState(false);
  const [newReportName, setNewReportName] = useState('');
  const [showSaveBox, setShowSaveBox] = useState(false);
  const [drill, setDrill] = useState(null);
  const [savedError, setSavedError] = useState(null);
  // The schedule dialog, and what it was opened for: an open report, a
  // saved report from the list, or an existing schedule.
  const [scheduleCtx, setScheduleCtx] = useState(null);
  // Every schedule of the practice, for the chips beside saved reports and
  // the Schedules view. null until loaded; reloaded when the dialog closes.
  const [schedules, setSchedules] = useState(null);
  const [schedulesError, setSchedulesError] = useState(null);
  const [schedulesTick, setSchedulesTick] = useState(0);
  const toast = useToast();
  // Per-user favourites (set of refs like 'preset:busiest-load' / 'saved:<uuid>').
  const [favourites, setFavourites] = useState(() => new Set());

  useEffect(() => {
    if (!practiceId) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data: rows, error } = await supabase.from('saved_reports').select('id, name, config, updated_at').eq('practice_id', practiceId).order('created_at', { ascending: true });
        if (cancelled) return;
        if (error) setSavedError(error.message || 'the request failed');
        else if (rows) { setSavedReports(rows); setSavedError(null); }
      } catch (e) { if (!cancelled) setSavedError(e?.message || 'the request failed'); }
    })();
    return () => { cancelled = true; };
  }, [practiceId]);

  useEffect(() => {
    if (!practiceId || !userId) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data: rows, error } = await supabase.from('report_favourites').select('ref').eq('practice_id', practiceId).eq('user_id', userId);
        if (!error && !cancelled && rows) setFavourites(new Set(rows.map(r => r.ref)));
      } catch { /* table may not exist yet */ }
    })();
    return () => { cancelled = true; };
  }, [practiceId, userId]);

  useEffect(() => {
    if (!practiceId) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const { data: rows, error } = await supabase.from('report_schedules').select('*, report_schedule_items(saved_report_id, position)').eq('practice_id', practiceId).order('created_at');
        if (cancelled) return;
        if (error) { setSchedulesError(error.message || 'the request failed'); setSchedules(null); }
        else { setSchedules(rows || []); setSchedulesError(null); }
      } catch (e) { if (!cancelled) { setSchedulesError(e?.message || 'the request failed'); setSchedules(null); } }
    })();
    return () => { cancelled = true; };
  }, [practiceId, schedulesTick]);

  const toggleFav = async (ref) => {
    if (!practiceId || !userId) return;
    const has = favourites.has(ref);
    // Optimistic update.
    setFavourites(prev => { const n = new Set(prev); has ? n.delete(ref) : n.add(ref); return n; });
    try {
      const supabase = createClient();
      if (has) await supabase.from('report_favourites').delete().eq('practice_id', practiceId).eq('user_id', userId).eq('ref', ref);
      else await supabase.from('report_favourites').insert({ practice_id: practiceId, user_id: userId, ref });
    } catch (e) {
      // Roll back on failure.
      setFavourites(prev => { const n = new Set(prev); has ? n.add(ref) : n.delete(ref); return n; });
      toast?.(`The favourite could not be saved: ${e?.message || 'the request failed'}`, 'error');
    }
  };

  const numMode = (n) => n?.mode || (n?.kinds ? (n.kinds.includes('worked') ? 'worked' : (n.kinds.includes('duty') || n.kinds.includes('support')) ? 'busiest' : 'worked') : 'worked');
  const applyConfig = (c, name) => {
    if (!c) return;
    setGrain(c.grain || 'slots');
    setNum({ statuses: c.num?.statuses || [], categories: c.num?.categories || [], mode: numMode(c.num), slotTypes: c.num?.slotTypes || [], sessions: c.num?.sessions || [] });
    const mode = c.denomMode || (c.denom ? 'custom' : 'none');
    setDenomMode(mode);
    if (c.denom) setDenom({ statuses: c.denom.statuses || ['available','embargoed','booked'], categories: c.denom.categories || [], mode: numMode(c.denom), slotTypes: c.denom.slotTypes || [], sessions: c.denom.sessions || [] });
    setGroupBy(c.groupBy || 'clinician');
    setSplitBy(c.splitBy || 'none');
    setRange(c.range || 'last8next8');
    setChart(c.chart || 'bars');
    setGlobalFilter({ clinicianIds: c.globalFilter?.clinicianIds || [], roles: c.globalFilter?.roles || [], locations: c.globalFilter?.locations || [], slotTypes: c.globalFilter?.slotTypes || [], sessions: c.globalFilter?.sessions || [] });
    setExcludeSystem(typeof c.excludeSystem === 'boolean' ? c.excludeSystem : true);
    setTopN(typeof c.topN === 'number' ? c.topN : 0);
    setSort(c.sort || 'value');
    setColourMode(c.colourMode || 'multi');
    setCondInvert(!!c.colourInvert);
    setCondMode(c.condMode || 'auto');
    setCondLow(c.condLow != null ? String(c.condLow) : '');
    setCondHigh(c.condHigh != null ? String(c.condHigh) : '');
    if (name) setReportName(name);
  };

  const facts = grain === 'sessions' ? sessionData.facts : slotData.facts;
  const { dateMin, dateMax } = slotData;
  const isSession = grain === 'sessions';
  const groupByOpts = groupByOptionsForGrain(grain);
  const splitByOpts = splitByOptionsForGrain(grain);

  const config = useMemo(() => ({
    grain,
    num: isSession ? { mode: num.mode, slotTypes: num.slotTypes, sessions: num.sessions } : { statuses: num.statuses, categories: num.categories },
    denomMode,
    denom: denomMode === 'custom' ? (isSession ? { mode: denom.mode, slotTypes: denom.slotTypes, sessions: denom.sessions } : { statuses: denom.statuses, categories: denom.categories }) : null,
    groupBy, splitBy, range, globalFilter, excludeSystem, sort, topN, chart,
    colourMode, colourInvert: condInvert, condMode, condLow, condHigh,
  }), [grain, isSession, num, denomMode, denom, groupBy, splitBy, range, globalFilter, excludeSystem, sort, topN, chart, colourMode, condInvert, condMode, condLow, condHigh]);

  const result = useMemo(() => runReport(facts, config), [facts, config]);

  // Lets the schedule modal compute figures for the other reports in a
  // bundle without re-parsing the CSV — the facts are already built here
  // for both grains, so this is just a second pass over them.
  const runFor = useCallback((cfg) => {
    const f = cfg?.grain === 'sessions' ? sessionData.facts : slotData.facts;
    return runReport(f || [], cfg);
  }, [slotData, sessionData]);

  useEffect(() => {
    if (!groupByOpts.map(o => o.id).includes(groupBy)) setGroupBy('clinician');
    if (!splitByOpts.map(o => o.id).includes(splitBy)) setSplitBy('none');
  }, [grain]); // eslint-disable-line

  // Normalise a config to a comparable shape (defaults applied) so we can
  // tell whether the current report differs from the one that was loaded.
  const normConfig = (c) => {
    if (!c) return '';
    const mode = c.denomMode || (c.denom ? 'custom' : 'none');
    return JSON.stringify({
      grain: c.grain || 'slots',
      num: c.num || {},
      denomMode: mode,
      denom: mode === 'custom' ? (c.denom || {}) : null,
      groupBy: c.groupBy || 'clinician',
      splitBy: c.splitBy || 'none',
      range: c.range || 'last8next8',
      globalFilter: { clinicianIds: c.globalFilter?.clinicianIds || [], roles: c.globalFilter?.roles || [], locations: c.globalFilter?.locations || [], slotTypes: c.globalFilter?.slotTypes || [], sessions: c.globalFilter?.sessions || [] },
      excludeSystem: typeof c.excludeSystem === 'boolean' ? c.excludeSystem : true,
      sort: c.sort || 'value',
      topN: typeof c.topN === 'number' ? c.topN : 0,
      chart: c.chart || 'bars',
      colourMode: c.colourMode || 'multi',
      colourInvert: !!c.colourInvert,
    });
  };
  const dirty = baseConfig != null && normConfig(config) !== normConfig(baseConfig);

  const openConfig = (cfg, name, savedId = null, org = 'scratch') => { applyConfig(cfg, name); setBaseConfig(cfg); setLoadedSavedId(savedId); setOrigin(org); setShowSaveBox(false); setView('builder'); };
  const openPreset = (p) => openConfig({ ...p.config }, p.label, null, 'preset');
  const openSaved = (r) => openConfig(r.config, r.name, r.id, 'saved');
  const openBlank = () => openConfig({ grain: 'slots', num: { statuses: ['booked'] }, denomMode: 'none', groupBy: 'clinician', range: 'last8', chart: 'bars', colourMode: 'multi' }, 'Custom report', null, 'scratch');
  const resetReport = () => { if (baseConfig) applyConfig(baseConfig, reportName); };

  // Persist. `asNew` forces the name box (Save as new); otherwise, when
  // editing a saved report, save in place under the same name.
  const persist = async (name) => {
    if (!name || !practiceId || !canEdit) return null;
    setSavingReport(true);
    try {
      const supabase = createClient();
      const { data: row, error } = await supabase.from('saved_reports').upsert({ practice_id: practiceId, name, config, updated_by: userId }, { onConflict: 'practice_id,name' }).select('id, name, config, updated_at').single();
      if (!error && row) {
        setSavedReports(prev => [...prev.filter(r => r.name !== row.name && r.id !== row.id), row]);
        setReportName(row.name); setBaseConfig(row.config); setLoadedSavedId(row.id); setOrigin('saved');
        return row;
      }
      if (error) toast?.(`The report could not be saved: ${error.message || 'the request failed'}`, 'error');
    } catch (e) { toast?.(`The report could not be saved: ${e?.message || 'the request failed'}`, 'error'); }
    finally { setSavingReport(false); }
    return null;
  };
  const saveChanges = () => persist(reportName);                 // update the open saved report
  const saveForPractice = () => persist(reportName);             // save a preset under its own name, for this practice
  const saveAsNew = async () => { const n = newReportName.trim(); if (!n) return; const row = await persist(n); if (row) { setNewReportName(''); setShowSaveBox(false); } };

  const deleteReport = async (id) => {
    if (!practiceId || !canEdit) return;
    try {
      const supabase = createClient();
      const { error } = await supabase.from('saved_reports').delete().eq('id', id);
      if (error) { toast?.(`The report could not be deleted: ${error.message || 'the request failed'}`, 'error'); return; }
      setSavedReports(prev => prev.filter(r => r.id !== id));
      setSchedulesTick(t => t + 1);
    } catch (e) { toast?.(`The report could not be deleted: ${e?.message || 'the request failed'}`, 'error'); }
  };
  const openDrill = (groupKey, groupLabel, seriesKey = null, seriesLabel = '') => setDrill({ groupKey, groupLabel, seriesKey, seriesLabel, facts: collectGroupFacts(facts, config, groupKey, seriesKey) });

  const digest = useMemo(() => weeklyDigest({ slotFacts: slotData.facts || [], sessionFacts: sessionData.facts || [], hasDuty: !!sessionData.hasDuty }), [slotData, sessionData]);

  const closeSchedule = () => { setScheduleCtx(null); setSchedulesTick(t => t + 1); };
  const scheduleModal = scheduleCtx && (
    <ReportScheduleModal
      open
      onClose={closeSchedule}
      practiceId={practiceId}
      userId={userId}
      practiceName={data?._v4?.practiceName || 'your practice'}
      savedReportId={scheduleCtx.savedReportId}
      reportName={scheduleCtx.reportName}
      result={scheduleCtx.result}
      config={scheduleCtx.config}
      initialScheduleId={scheduleCtx.scheduleId}
      savedReports={savedReports}
      runFor={runFor}
      canEdit={canEdit}
      toast={toast}
    />
  );

  if (!huddleData) {
    return (
      <div className="sl-page">
        <PageTop headline="Reports. No appointment data yet." sub="Reports are built from the appointment export" />
        <Panel>
          <div style={{ padding: '36px 20px', textAlign: 'center' }}>
            <h2 className="sl-title" style={{ marginBottom: 4 }}>Nothing to report on yet</h2>
            <p className="sl-d" style={{ margin: '0 auto', maxWidth: '60ch', lineHeight: 1.45 }}>Upload the appointment export on the Today page. Reports, favourites and scheduled emails are all built from it.</p>
          </div>
        </Panel>
      </div>
    );
  }

  // ─── LANDING: gallery, saved, schedules ────────────────────────────────
  if (view === 'gallery') {
    // From a list the dialog gets that report's own figures, run through
    // the same engine as the chart, so its preview is the real email.
    const scheduleSaved = (r) => {
      let res = null;
      try { res = runFor(r.config); } catch (e) { toast?.(`That report could not be worked out: ${e?.message || 'unknown error'}`, 'error'); return; }
      setScheduleCtx({ savedReportId: r.id, reportName: r.name, result: res, config: r.config, scheduleId: null });
    };
    return (
      <>
        <ReportsLanding
          digest={digest} page={page} setPage={setPage}
          savedReports={savedReports} savedError={savedError}
          favourites={favourites} toggleFav={toggleFav} runFor={runFor}
          schedules={schedules} schedulesError={schedulesError} canEdit={canEdit}
          onOpenPreset={openPreset} onOpenSaved={openSaved} onOpenBlank={openBlank} onDeleteSaved={deleteReport}
          onScheduleReport={scheduleSaved}
          onEditSchedule={(s) => setScheduleCtx({ savedReportId: null, reportName: '', result: null, config: null, scheduleId: s?.id || null })}
        />
        {scheduleModal}
      </>
    );
  }

  // ─── BUILDER ───────────────────────────────────────────────────────────
  const fmt = (v) => result.isRatio ? `${v.toFixed(1)}%` : `${Math.round(v)}`;
  const avg = result.valueAvg;
  let refValue = null, refLabel = '';
  if (refOn) {
    if (refMode === 'custom' && refCustom !== '' && !isNaN(parseFloat(refCustom))) { refValue = parseFloat(refCustom); refLabel = `Target ${fmt(refValue)}`; }
    else if (result.isRatio) { refValue = result.totalValue; refLabel = `Fair share ${fmt(refValue)}`; }
    else { refValue = avg; refLabel = `Average ${fmt(avg)}`; }
  }
  const maxVal = Math.max(...result.groups.map(g => g.value), result.isRatio ? 100 : 1, refValue || 0);

  // Bar colour function by mode.
  const condColour = makeConditionalColour({ result, refValue, mode: condMode, low: condLow === '' ? null : parseFloat(condLow), high: condHigh === '' ? null : parseFloat(condHigh), invert: condInvert });
  const colourFor = (value, index) => colourMode === 'single' ? SINGLE : colourMode === 'conditional' ? condColour(value) : PALETTE[index % PALETTE.length];

  const usesBusiest = isSession && (num.mode === 'busiest' || (denomMode === 'custom' && denom.mode === 'busiest'));
  const usesDuty = isSession && (num.mode === 'duty' || (denomMode === 'custom' && denom.mode === 'duty'));
  const dutyMissing = (usesBusiest && !sessionData.hasUrgent) || (usesDuty && !sessionData.hasDuty);
  const filterCount = ['clinicianIds','roles','locations','slotTypes','sessions'].reduce((n, k) => n + (globalFilter[k]?.length || 0), 0);

  // Same sentence the scheduled email prints, from the same function.
  const insight = reportInsight(result);

  // Rows come from lib/workload-report, shared with the CSV that scheduled
  // report emails attach — the downloaded file and the emailed one are
  // produced by the same code.
  const copyTable = async () => {
    try {
      if (!navigator.clipboard) throw new Error('this browser does not allow copying from here');
      await navigator.clipboard.writeText(buildReportRows(result).map(r => r.join('\t')).join('\n'));
      toast?.('Table copied. Paste it into a spreadsheet or an email.', 'success');
    } catch (e) { toast?.(`The table could not be copied: ${e?.message || 'the clipboard is not available'}`, 'error'); }
  };
  const downloadCsv = () => {
    const blob = new Blob([reportRowsToCsv(buildReportRows(result))], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${reportName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  const groupLabel = groupByOpts.find(o => o.id === groupBy)?.label;
  const sub = [
    `${describeMeasure(config)}, by ${groupLabel?.toLowerCase()}`,
    result.hasSplit ? `split by ${splitByOpts.find(o => o.id === splitBy)?.label.toLowerCase()}` : null,
    typeof range === 'object' ? rangeLabel(range) : rangeLabel(range).toLowerCase(),
    filterCount > 0 ? `${filterCount} filter${filterCount === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' · ');
  const opt = { background: 'var(--surface-2)' };
  const timeDim = isTimeDimension(groupBy);
  const savable = canEdit && !loadedSavedId;

  return (
    <div className="sl-page rp-scope">
      <ReportStyles />
      <PageTop headline={reportName} sub={sub} actions={<button type="button" className="sl-btn" onClick={() => setView('gallery')}>Back to reports</button>} />

      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 1fr) 360px', alignItems: 'start' }}>
        {/* MAIN: the figure, what can be done with the report, the chart */}
        <section className="sl-panel" aria-label="The report">
          <div className="sl-head" style={{ alignItems: 'flex-start' }}>
            <div style={{ lineHeight: 1.2 }}>
              <span className="sl-d" style={{ fontSize: 13 }}>Overall</span><br />
              <span className="sl-h" style={{ fontSize: 30, fontWeight: 500, color: 'var(--g-text-max)' }}>{fmt(result.totalValue)}</span>
            </div>
            <div className="flex items-center flex-wrap" style={{ gap: 8, justifyContent: 'flex-end' }}>
              {canEdit && loadedSavedId && (
                <button type="button" onClick={saveChanges} disabled={savingReport || !dirty} className={`sl-btn sl-btn-sm ${dirty ? 'sl-btn-primary' : ''}`}>
                  {savingReport ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
                </button>
              )}
              {canEdit && !loadedSavedId && origin === 'preset' && (
                <button type="button" onClick={saveForPractice} disabled={savingReport} className="sl-btn sl-btn-sm sl-btn-primary"
                  title="Keeps this report, with your changes, for your whole practice">
                  {savingReport ? 'Saving…' : 'Save for my practice'}
                </button>
              )}
              {canEdit && <button type="button" onClick={() => setShowSaveBox(s => !s)} aria-expanded={showSaveBox} className={`sl-btn sl-btn-sm ${origin === 'scratch' && !loadedSavedId ? 'sl-btn-primary' : ''}`}>{(loadedSavedId || origin === 'preset') ? 'Save as new' : 'Save report'}</button>}
              {dirty && <button type="button" onClick={resetReport} className="sl-btn sl-btn-sm" title="Put the report back to how it was when it was opened">Reset</button>}
              <button type="button" onClick={copyTable} className="sl-btn sl-btn-sm" title="Copy the table to the clipboard">Copy</button>
              <button type="button" onClick={downloadCsv} className="sl-btn sl-btn-sm" title="Download the table as a CSV file">CSV</button>
              {canEdit && (loadedSavedId ? (
                <button type="button" onClick={() => setScheduleCtx({ savedReportId: loadedSavedId, reportName, result, config, scheduleId: null })} className="sl-btn sl-btn-sm"
                  title="Email this report to people on a regular basis">
                  Email on a schedule
                </button>
              ) : (
                // A schedule follows a saved report, so there has to be one
                // to follow. Say why rather than hiding the button.
                <button type="button" disabled className="sl-btn sl-btn-sm"
                  title="Save this report first. A schedule follows the saved report, so your later edits reach the people it is emailed to.">
                  Email on a schedule
                </button>
              ))}
            </div>
          </div>

          <div style={{ padding: '14px 20px 20px' }}>
            {dirty && loadedSavedId && <p role="status" style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--sl-tight-fg)' }}>Unsaved changes</p>}
            {savable && <p className="sl-d" style={{ margin: '0 0 10px', fontSize: 13, maxWidth: '70ch' }}>{origin === 'preset' ? 'Save keeps this report, with your changes, for your whole practice.' : 'Save this report to keep it for your whole practice.'} A saved report can be emailed on a schedule.</p>}
            {showSaveBox && canEdit && (
              <div className="flex items-center flex-wrap" style={{ gap: 8, marginBottom: 12 }}>
                <input value={newReportName} onChange={e => setNewReportName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveAsNew(); }} placeholder="Name this report" aria-label="Name for the new report" autoFocus
                  className="sl-in" style={{ ...FIELD_STYLE, flex: '1 1 200px', maxWidth: 340 }} />
                <button type="button" onClick={saveAsNew} disabled={savingReport || !newReportName.trim()} className="sl-btn sl-btn-sm" style={{ minHeight: 40 }}>{savingReport ? 'Saving…' : 'Save'}</button>
              </div>
            )}
            {insight && <div role="note" style={{ marginBottom: 16, fontSize: 14, lineHeight: 1.45, borderRadius: 10, padding: '10px 14px', background: 'var(--sl-tight-soft)', color: 'var(--sl-tight-fg)' }}>{insight}</div>}
            {dutyMissing ? (
              <p className="sl-d" style={{ textAlign: 'center', padding: '40px 0', margin: '0 auto', maxWidth: '60ch', fontSize: 15, lineHeight: 1.5 }}>{usesDuty ? 'No duty doctor sessions found. The duty doctor measure needs the duty slots to be set on the Today page: they define who the duty clinician is.' : 'No urgent slots found in this data. The most urgent slots measure needs an urgent slot category: set which slot types count as urgent in the Today page filter.'}</p>
            ) : result.groups.length === 0 ? (
              <p className="sl-d" style={{ textAlign: 'center', padding: '40px 0', margin: '0 auto', maxWidth: '60ch', fontSize: 15, lineHeight: 1.5 }}>No data matches. Widen the date range, relax the filters, or turn off Exclude system rows.</p>
            ) : (chart === 'table') ? (
              <TableView result={result} groupLabel={groupLabel} fmt={fmt} onPick={openDrill} />
            ) : (chart === 'trend' && timeDim) ? (
              <TrendView result={result} fmt={fmt} isRatio={result.isRatio} refValue={refValue} refLabel={refLabel} maxVal={maxVal} onPick={openDrill} colourFor={colourFor} />
            ) : (chart === 'stacked' && result.hasSplit) ? (
              <StackedView result={result} fmt={fmt} isRatio={result.isRatio} onPick={openDrill} />
            ) : (
              <BarsView result={result} fmt={fmt} maxVal={maxVal} isRatio={result.isRatio} refValue={refValue} refLabel={refLabel} onPick={openDrill} colourFor={colourFor} />
            )}
          </div>
        </section>

        {/* CONTROLS */}
        <section className="sl-panel" aria-label="Report settings" style={{ overflow: 'visible' }}>
          <Step n="1" title="Measure">
            <Segmented label="Count slots or sessions" options={[{ id: 'slots', label: 'Slots' }, { id: 'sessions', label: 'Sessions' }]} value={grain} onChange={setGrain} />
            <Label>{isSession ? 'Count sessions that are' : 'Count slots that are'}</Label>
            {isSession ? (
              <>
                <Segmented label="Sessions to count" options={SESSION_MODE_OPTS} value={num.mode} onChange={(m) => setNum(n => ({ ...n, mode: m }))} />
                {num.mode === 'slottype' && (
                  <MultiSelect label="Slot types to include" options={filterOpts.slotTypes} selected={num.slotTypes} onChange={(v) => setNum(n => ({ ...n, slotTypes: v }))} />
                )}
                {num.mode === 'busiest' && <Label>The session each day with the most urgent slots: in effect, who was on call.</Label>}
                {num.mode === 'duty' && <Label>The session where the clinician was the duty doctor, using the duty slots set on the Today page.</Label>}
                <Label>Restrict to</Label>
                <ChipGroup label="Restrict to morning or afternoon" options={SESSION_OPTS} selected={num.sessions} onChange={(v) => setNum(n => ({ ...n, sessions: v }))} allLabel="AM and PM" />
              </>
            ) : (
              <>
                <Label>Slot types</Label>
                <MultiSelect label="All slot types" options={filterOpts.slotTypes} selected={globalFilter.slotTypes} onChange={(v) => setGlobalFilter(f => ({ ...f, slotTypes: v }))} />
                <Label>Status</Label>
                <ChipGroup label="Status" options={STATUS_OPTS} selected={num.statuses} onChange={(v) => setNum(n => ({ ...n, statuses: v }))} />
                <Label>Category</Label>
                <ChipGroup label="Category" options={CATEGORY_OPTS} selected={num.categories} onChange={(v) => setNum(n => ({ ...n, categories: v }))} />
              </>
            )}
            <Label style={{ marginTop: 4 }}>Show as</Label>
            <select value={denomMode} onChange={e => setDenomMode(e.target.value)} aria-label="Show as" className={SELECT_CLASS} style={FIELD_STYLE}>
              <option value="none" style={opt}>Count (raw number)</option>
              <option value="group" style={opt}>% of each group&rsquo;s total</option>
              <option value="total" style={opt}>% of overall total (share)</option>
              <option value="custom" style={opt}>% of a custom subset</option>
            </select>
            {denomMode === 'custom' && (
              <div style={INDENT}>
                <Label>As a % of {isSession ? 'sessions' : 'slots'} that are</Label>
                {isSession ? (
                  <>
                    <Segmented label="Sessions to divide by" options={SESSION_MODE_OPTS} value={denom.mode} onChange={(m) => setDenom(d => ({ ...d, mode: m }))} />
                    {denom.mode === 'slottype' && (
                      <MultiSelect label="Slot types to include" options={filterOpts.slotTypes} selected={denom.slotTypes} onChange={(v) => setDenom(d => ({ ...d, slotTypes: v }))} />
                    )}
                    <ChipGroup label="Divide by morning or afternoon" options={SESSION_OPTS} selected={denom.sessions} onChange={(v) => setDenom(d => ({ ...d, sessions: v }))} allLabel="AM and PM" />
                  </>
                ) : (
                  <>
                    <Label>Status</Label>
                    <ChipGroup label="Divide by status" options={STATUS_OPTS} selected={denom.statuses} onChange={(v) => setDenom(d => ({ ...d, statuses: v }))} />
                    <Label>Category</Label>
                    <ChipGroup label="Divide by category" options={CATEGORY_OPTS} selected={denom.categories} onChange={(v) => setDenom(d => ({ ...d, categories: v }))} />
                  </>
                )}
              </div>
            )}
          </Step>

          <Step n="2" title="Break down">
            <Label>Group by</Label>
            <select value={groupBy} onChange={e => setGroupBy(e.target.value)} aria-label="Group by" className={SELECT_CLASS} style={FIELD_STYLE}>
              {groupByOpts.map(o => <option key={o.id} value={o.id} style={opt}>{o.label}</option>)}
            </select>
            <Label>Compare by</Label>
            <select value={splitBy} onChange={e => setSplitBy(e.target.value)} aria-label="Compare by" className={SELECT_CLASS} style={FIELD_STYLE}>
              {splitByOpts.filter(o => o.id !== groupBy).map(o => <option key={o.id} value={o.id} style={opt}>{o.label}</option>)}
            </select>
          </Step>

          <Step n="3" title="View">
            <Label>Date range</Label>
            <Segmented label="Date range"
              options={[...RANGE_OPTIONS, { id: 'custom', label: 'Custom' }]}
              value={typeof range === 'object' ? 'custom' : range}
              onChange={(id) => setRange(id === 'custom' ? { type: 'relative', backWeeks: 2, fwdWeeks: 4 } : id)} />
            {typeof range === 'object' && (
              <div style={INDENT}>
                <Segmented label="Kind of custom range"
                  options={[{ id: 'relative', label: 'Weeks from today' }, { id: 'absolute', label: 'Specific dates' }]}
                  value={range.type}
                  onChange={(t) => setRange(t === 'relative' ? { type: 'relative', backWeeks: 2, fwdWeeks: 4 } : { type: 'absolute', from: '', to: '' })} />
                {range.type === 'relative' ? (
                  <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                    <input type="number" min="0" max="104" value={range.backWeeks} aria-label="Weeks back"
                      onChange={e => setRange(r => ({ ...r, backWeeks: Math.max(0, parseInt(e.target.value) || 0) }))}
                      className="sl-in" style={NUM_STYLE} />
                    <Label>weeks back and</Label>
                    <input type="number" min="0" max="104" value={range.fwdWeeks} aria-label="Weeks ahead"
                      onChange={e => setRange(r => ({ ...r, fwdWeeks: Math.max(0, parseInt(e.target.value) || 0) }))}
                      className="sl-in" style={NUM_STYLE} />
                    <Label>weeks ahead</Label>
                  </div>
                ) : (
                  <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                    <input type="date" value={range.from || ''} aria-label="From" onChange={e => setRange(r => ({ ...r, from: e.target.value }))}
                      className="sl-in" style={FIELD_STYLE} />
                    <Label>to</Label>
                    <input type="date" value={range.to || ''} aria-label="To" onChange={e => setRange(r => ({ ...r, to: e.target.value }))}
                      className="sl-in" style={FIELD_STYLE} />
                  </div>
                )}
                <Label>{rangeLabel(range)}</Label>
              </div>
            )}
            <Label style={{ marginTop: 4 }}>Chart</Label>
            <Segmented label="Chart" options={[{ id: 'bars', label: 'Bars' }, { id: 'stacked', label: 'Stacked' }, { id: 'trend', label: 'Trend' }, { id: 'table', label: 'Table' }]} value={chart} onChange={setChart} disabledIds={[...(timeDim ? [] : ['trend']), ...(result.hasSplit ? [] : ['stacked'])]}
              disabledWhy={{ trend: 'Trend needs the report grouped by a date, such as week or month', stacked: 'Stacked needs something chosen under Compare by' }} />
            <Label style={{ marginTop: 4 }}>Bar colour</Label>
            <Segmented label="Bar colour" options={[{ id: 'multi', label: 'Multi' }, { id: 'single', label: 'Single' }, { id: 'conditional', label: 'Conditional' }]} value={colourMode} onChange={setColourMode} />
            {colourMode === 'conditional' && (
              <div style={INDENT}>
                <Segmented label="Conditional colour" options={[{ id: 'auto', label: 'Against the reference' }, { id: 'custom', label: 'Custom' }]} value={condMode} onChange={setCondMode} />
                {condMode === 'custom' && (
                  <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                    <span className="sl-r" style={{ gap: 8 }}><Label>Red at or below</Label>
                      <input value={condLow} onChange={e => setCondLow(e.target.value)} inputMode="decimal" aria-label="Red at or below" className="sl-in" style={NUM_STYLE} /></span>
                    <span className="sl-r" style={{ gap: 8 }}><Label>Green at or above</Label>
                      <input value={condHigh} onChange={e => setCondHigh(e.target.value)} inputMode="decimal" aria-label="Green at or above" className="sl-in" style={NUM_STYLE} /></span>
                  </div>
                )}
                <Check label="Invert (less is better)" checked={condInvert} onChange={setCondInvert} />
              </div>
            )}
          </Step>

          <Step n="4" title="Refine">
            <Disclosure title="Filter data" badge={filterCount || null} badgeLabel={`${filterCount} filter${filterCount === 1 ? '' : 's'} on`} defaultOpen={filterCount > 0}>
              <MultiSelect label="Clinicians" options={filterOpts.clinicians} selected={globalFilter.clinicianIds} onChange={(v) => setGlobalFilter(f => ({ ...f, clinicianIds: v }))} />
              {filterOpts.roles.length > 1 && (<><Label>Role</Label><ChipGroup label="Role" options={filterOpts.roles.map((r, i) => ({ ...r, colour: PALETTE[i % PALETTE.length] }))} selected={globalFilter.roles} onChange={(v) => setGlobalFilter(f => ({ ...f, roles: v }))} /></>)}
              {!isSession && filterOpts.locations.length > 1 && (<><Label>Site</Label><ChipGroup label="Site" options={filterOpts.locations.map((l, i) => ({ ...l, colour: PALETTE[i % PALETTE.length] }))} selected={globalFilter.locations} onChange={(v) => setGlobalFilter(f => ({ ...f, locations: v }))} /></>)}
              <Label>Session</Label>
              <ChipGroup label="Session" options={SESSION_OPTS} selected={globalFilter.sessions} onChange={(v) => setGlobalFilter(f => ({ ...f, sessions: v }))} allLabel="AM and PM" />
              {filterCount > 0 && <button type="button" onClick={() => setGlobalFilter({ clinicianIds: [], roles: [], locations: [], slotTypes: [], sessions: [] })} className="sl-link" style={{ alignSelf: 'flex-start' }}>Clear all filters</button>}
            </Disclosure>
            <Disclosure title="Sort, limit and reference">
              <div className="sl-sb flex-wrap"><Label>Sort</Label><Segmented label="Sort" options={[{ id: 'value', label: 'Value' }, { id: 'alpha', label: 'A–Z' }]} value={sort} onChange={setSort} /></div>
              <div className="sl-sb flex-wrap"><Label>Show</Label><Segmented label="How many to show" options={[{ id: '0', label: 'All' }, { id: '10', label: 'Top 10' }, { id: '5', label: 'Top 5' }]} value={String(topN)} onChange={(v) => setTopN(parseInt(v))} /></div>
              <Check label="Exclude system rows" checked={excludeSystem} onChange={setExcludeSystem} />
              <Check label="Reference line" checked={refOn} onChange={setRefOn} />
              {refOn && (
                <div className="flex items-center flex-wrap" style={{ gap: 8, paddingLeft: 26 }}>
                  <Segmented label="Reference line" options={[{ id: 'auto', label: result.isRatio ? 'Fair share' : 'Average' }, { id: 'custom', label: 'Custom' }]} value={refMode} onChange={setRefMode} />
                  {refMode === 'custom' && <input value={refCustom} onChange={e => setRefCustom(e.target.value)} inputMode="decimal" placeholder="Value" aria-label="Reference value" className="sl-in" style={{ ...NUM_STYLE, width: 80 }} />}
                </div>
              )}
            </Disclosure>
          </Step>
        </section>
      </div>

      {drill && <DrillModal drill={drill} isSession={isSession} onClose={() => setDrill(null)} />}
      {scheduleModal}
    </div>
  );
}
