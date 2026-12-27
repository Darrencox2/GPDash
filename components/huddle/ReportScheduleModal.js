'use client';
// Scheduled report setup.
//
// Opened from an open report via "Email on a schedule". Left half is a
// live preview; right half is the controls. The preview is not a mockup:
// it calls the same renderReportEmail() the server calls, on the same
// result object the chart on screen was drawn from, and drops the output
// into an iframe. What you see here is the bytes that get sent.
//
// A schedule points at SAVED reports, not at config snapshots, so this
// only opens once the report has been saved. That is the deliberate
// bargain: perfect the report, save it, and every future send follows
// your edits instead of freezing an old version.
//
// One email can carry several reports, so a practice gets one Monday
// digest instead of four separate emails. The report the modal was opened
// from starts selected; any other saved report can be added, and they can
// be reordered. Existing schedules are all listed, so the natural move —
// "add this report to the Monday email I already have" — is one click.

import { useState, useEffect, useMemo, useCallback } from 'react';
import { createClient } from '@/utils/supabase/client';
import { renderReportEmail } from '@/lib/report-email';
import {
  CADENCE_OPTIONS, MINUTE_OPTIONS, DEFAULT_LAYOUT, normaliseLayout,
  nextSends, describeReportSchedule, formatSendTime,
} from '@/lib/report-schedules';
import { DOW_LABELS, NTH_LABELS } from '@/lib/meeting-schedules';
import { isEmail } from '@/lib/parse-emails';
import { confirmDialog } from '@/components/ui';
import { Segmented as Seg, Step as Group, Check as Toggle, FIELD_STYLE as FIELD, ReportStyles, useDialog, Icon } from './reports/controls';

const ADD_CHIP = { fontWeight: 400 };
const NOTE = { fontSize: 12, lineHeight: 1.4, margin: 0 };

const itemIdsOf = (s) => (s.report_schedule_items || [])
  .slice().sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  .map(i => i.saved_report_id);

export default function ReportScheduleModal({
  open, onClose, practiceId, userId, practiceName,
  savedReportId, reportName, result, config, canEdit, toast,
  savedReports = [], runFor, initialScheduleId = null,
}) {
  const supabase = useMemo(() => createClient(), []);
  const dialogRef = useDialog(onClose);

  const [schedules, setSchedules] = useState([]);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [editingId, setEditingId] = useState(null);   // null = composing a new one
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [lastLog, setLastLog] = useState([]);

  // ─── Draft state ───────────────────────────────────────────────────────
  const [cadence, setCadence] = useState('weekly');
  const [dow, setDow] = useState(1);
  const [dom, setDom] = useState(1);
  const [wom, setWom] = useState(1);
  const [hour, setHour] = useState(8);
  const [minute, setMinute] = useState(0);
  const [recipients, setRecipients] = useState([]);
  const [layout, setLayout] = useState(DEFAULT_LAYOUT);
  const [subject, setSubject] = useState('');
  const [intro, setIntro] = useState('');
  const [active, setActive] = useState(true);
  const [newEmail, setNewEmail] = useState('');
  // Ordered ids of the reports this email carries.
  const [reportIds, setReportIds] = useState([]);
  // Addresses that opted out of every report email from this practice.
  // Re-adding one has to be blocked, or the setup screen quietly undoes
  // somebody's unsubscribe.
  const [optedOut, setOptedOut] = useState(() => new Set());
  const [previewWide, setPreviewWide] = useState(true);

  const memberEmails = useMemo(
    () => new Set(members.map(m => (m.email || '').toLowerCase()).filter(Boolean)),
    [members],
  );

  const resetDraft = () => {
    setEditingId(null);
    setReportIds(savedReportId ? [savedReportId] : []);
    setCadence('weekly'); setDow(1); setDom(1); setWom(1); setHour(8); setMinute(0);
    setRecipients([]); setLayout(DEFAULT_LAYOUT); setSubject(''); setIntro(''); setActive(true);
  };

  const loadInto = useCallback((s) => {
    setEditingId(s.id);
    setReportIds(itemIdsOf(s));
    setCadence(s.cadence); setDow(s.day_of_week ?? 1); setDom(s.day_of_month ?? 1);
    setWom(s.week_of_month ?? 1); setHour(s.send_hour ?? 8); setMinute(s.send_minute ?? 0);
    setRecipients(Array.isArray(s.recipients) ? s.recipients : []);
    setLayout(normaliseLayout(s.layout)); setSubject(s.subject || ''); setIntro(s.intro || '');
    setActive(s.active !== false);
  }, []);

  // ─── Load ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!open || !practiceId) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      // Every schedule for the practice, not just ones already carrying
      // this report — adding this report to an existing Monday email is
      // the whole point of bundling.
      const [sch, mem, outs] = await Promise.all([
        supabase.from('report_schedules')
          .select('*, report_schedule_items(saved_report_id, position)')
          .eq('practice_id', practiceId).order('created_at'),
        supabase.rpc('list_practice_members', { target_practice_id: practiceId }),
        supabase.from('report_email_optouts').select('email').eq('practice_id', practiceId),
      ]);
      if (cancelled) return;
      // A failed load must not look like "no schedules yet".
      const failed = sch.error || mem.error || outs.error;
      setLoadError(failed ? (failed.message || 'the request failed') : null);
      setSchedules(sch.data || []);
      setMembers((mem.data || []).filter(m => m.email));
      setOptedOut(new Set((outs.data || []).map(o => String(o.email).toLowerCase())));
      setReportIds(savedReportId ? [savedReportId] : []);
      // Opened from the Schedules list: start on that schedule.
      const first = initialScheduleId ? (sch.data || []).find(x => x.id === initialScheduleId) : null;
      if (first) loadInto(first);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [open, practiceId, savedReportId, initialScheduleId, supabase, loadInto]);

  // Delivery history for the schedules on this report — "did Monday's go?"
  useEffect(() => {
    if (!open || !practiceId || schedules.length === 0) { setLastLog([]); return; }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('report_send_log')
        .select('schedule_id, sent_at, status, error, recipient_count, kind')
        .in('schedule_id', schedules.map(s => s.id))
        .order('sent_at', { ascending: false })
        .limit(30);
      if (!cancelled) setLastLog(data || []);
    })();
    return () => { cancelled = true; };
  }, [open, practiceId, schedules, supabase]);

  // ─── Derived ───────────────────────────────────────────────────────────
  const draft = useMemo(() => ({
    cadence,
    day_of_week: ['weekly', 'fortnightly', 'monthly_nth'].includes(cadence) ? dow : null,
    day_of_month: cadence === 'monthly' ? dom : null,
    week_of_month: cadence === 'monthly_nth' ? wom : null,
    send_hour: hour, send_minute: minute,
  }), [cadence, dow, dom, wom, hour, minute]);

  const upcoming = useMemo(() => nextSends(draft, 3), [draft]);

  // The reports this email carries, in order, each with its figures.
  // The one the modal was opened from reuses the result already on
  // screen; the others are run through the same engine via runFor, which
  // the builder hands down along with the facts it already has.
  const { bundle, bundleErrors } = useMemo(() => {
    const errors = [];
    const list = reportIds.map(id => {
      if (id === savedReportId && result) return { reportName, result, config };
      const rep = savedReports.find(r => r.id === id);
      if (!rep || !runFor) return null;
      try {
        return { reportName: rep.name, config: rep.config, result: runFor(rep.config) };
      } catch (e) {
        errors.push(`${rep.name}: ${e?.message || 'could not be worked out'}`);
        return null;
      }
    }).filter(Boolean);
    return { bundle: list, bundleErrors: errors };
  }, [reportIds, savedReportId, result, reportName, config, savedReports, runFor]);

  // The preview. Pure render, no network: the same call the server makes.
  const { preview, previewError } = useMemo(() => {
    if (bundle.length === 0) return { preview: null, previewError: null };
    try {
      return {
        preview: renderReportEmail({
          reports: bundle, practiceName, layout, intro, subject,
          siteUrl: typeof window !== 'undefined' ? window.location.origin : 'https://gpdash.net',
          scheduleLabel: describeReportSchedule(draft),
        }),
        previewError: null,
      };
    } catch (e) {
      return { preview: null, previewError: e?.message || 'unknown error' };
    }
  }, [bundle, practiceName, layout, intro, subject, draft]);

  const externalCount = recipients
    .filter(r => !r.unsubscribedAt)
    .filter(r => !memberEmails.has((r.email || '').toLowerCase())).length;

  // ─── Recipients ────────────────────────────────────────────────────────
  const addRecipient = (email, name) => {
    const clean = (email || '').trim().toLowerCase();
    if (!isEmail(clean)) { toast?.('That does not look like an email address', 'error'); return; }
    if (recipients.some(r => (r.email || '').toLowerCase() === clean)) return;
    if (optedOut.has(clean)) {
      toast?.('That person asked to stop receiving report emails from this practice. They need to ask to be put back on.', 'error');
      return;
    }
    setRecipients(rs => [...rs, { email: clean, name: name || '', external: !memberEmails.has(clean) }]);
  };
  const activeCount = recipients.filter(r => !r.unsubscribedAt).length;

  const moveReport = (i, delta) => setReportIds(ids => {
    const j = i + delta;
    if (j < 0 || j >= ids.length) return ids;
    const next = ids.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  const removeRecipient = (email) =>
    setRecipients(rs => rs.filter(r => (r.email || '').toLowerCase() !== (email || '').toLowerCase()));

  // ─── Persist ───────────────────────────────────────────────────────────
  const save = async () => {
    if (!canEdit || activeCount === 0 || reportIds.length === 0) return;
    setSaving(true);
    try {
      const next = nextSends(draft, 1)[0];
      const row = {
        practice_id: practiceId,
        ...draft,
        // Fortnightly parity is anchored on the first send, so "every
        // other Tuesday" keeps landing on the Tuesdays you chose rather
        // than drifting to the alternate week on the next edit.
        anchor_date: cadence === 'fortnightly' && next
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(next)
          : null,
        // token and unsubscribedAt are carried through untouched: an edit
        // must never resubscribe someone who opted out, and must never
        // invalidate the link in an email already sitting in their inbox.
        recipients: recipients.map(r => ({
          email: r.email, name: r.name || '',
          external: !memberEmails.has((r.email || '').toLowerCase()),
          ...(r.token ? { token: r.token } : {}),
          ...(r.unsubscribedAt ? { unsubscribedAt: r.unsubscribedAt, unsubscribedScope: r.unsubscribedScope } : {}),
        })),
        layout: normaliseLayout(layout),
        subject: subject.trim() || null,
        intro: intro.trim() || null,
        active,
        next_send_at: active && next ? next.toISOString() : null,
        updated_by: userId,
      };
      let saved;
      if (editingId) {
        const { data, error } = await supabase.from('report_schedules').update(row).eq('id', editingId).select().single();
        if (error) throw error;
        saved = data;
      } else {
        const { data, error } = await supabase.from('report_schedules')
          .insert({ ...row, created_by: userId }).select().single();
        if (error) throw error;
        saved = data;
      }

      // Replace the contents wholesale. Simpler than diffing, and the set
      // is a handful of rows; position is the array index so the email
      // sections come out in the order shown here.
      const { error: delErr } = await supabase.from('report_schedule_items').delete().eq('schedule_id', saved.id);
      if (delErr) throw delErr;
      const { error: insErr } = await supabase.from('report_schedule_items')
        .insert(reportIds.map((id, i) => ({ schedule_id: saved.id, saved_report_id: id, position: i })));
      if (insErr) throw insErr;

      const withItems = { ...saved, report_schedule_items: reportIds.map((id, i) => ({ saved_report_id: id, position: i })) };
      setSchedules(prev => prev.some(x => x.id === withItems.id)
        ? prev.map(x => (x.id === withItems.id ? withItems : x))
        : [...prev, withItems]);
      setEditingId(saved.id);
      const n = reportIds.length;
      toast?.(active
        ? `${n} report${n === 1 ? '' : 's'} scheduled: ${describeReportSchedule(saved).toLowerCase()}`
        : 'Saved, but paused: nothing will be sent', 'success');
    } catch (err) {
      toast?.(`The schedule could not be saved: ${err?.message || 'the request failed'}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const togglePause = async (s) => {
    const nowActive = !s.active;
    const next = nowActive ? nextSends(s, 1)[0] : null;
    const { data, error } = await supabase.from('report_schedules')
      .update({ active: nowActive, next_send_at: next ? next.toISOString() : null, updated_by: userId })
      .eq('id', s.id).select().single();
    if (error) { toast?.(`The schedule could not be ${nowActive ? 'resumed' : 'paused'}: ${error.message || 'the request failed'}`, 'error'); return; }
    // The saved row comes back without its reports; keep the ones it had.
    setSchedules(prev => prev.map(x => (x.id === data.id ? { ...data, report_schedule_items: x.report_schedule_items } : x)));
    if (editingId === data.id) setActive(nowActive);
    toast?.(nowActive ? 'Schedule resumed' : 'Schedule paused', 'success');
  };

  const remove = async (s) => {
    const n = (s.recipients || []).filter(r => !r.unsubscribedAt).length;
    const ok = await confirmDialog({
      title: 'Delete this scheduled email?',
      message: `"${describeReportSchedule(s)}" will stop being sent${n ? ` to its ${n} recipient${n === 1 ? '' : 's'}` : ''}, and its delivery history will go with it. The saved reports themselves are kept. This cannot be undone.`,
      confirmLabel: 'Delete schedule',
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from('report_schedules').delete().eq('id', s.id);
    if (error) { toast?.(`The schedule could not be deleted: ${error.message || 'the request failed'}`, 'error'); return; }
    setSchedules(prev => prev.filter(x => x.id !== s.id));
    if (editingId === s.id) resetDraft();
    toast?.('Schedule deleted', 'success');
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/v4/report-schedules/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheduleId: editingId || undefined,
          practiceId, reportIds,
          ...draft, layout: normaliseLayout(layout),
          subject: subject.trim(), intro: intro.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) toast?.(json.sentTo ? `Test sent to ${json.sentTo}` : 'Test sent to your own address', 'success');
      else toast?.(`The test email could not be sent: ${json.error || `the server answered ${res.status}`}`, 'error');
    } catch (e) {
      toast?.(`The test email could not be sent: ${e?.message || 'the request failed'}`, 'error');
    } finally {
      setTesting(false);
    }
  };

  if (!open) return null;

  const unaddedMembers = members.filter(m => !recipients.some(r => (r.email || '').toLowerCase() === (m.email || '').toLowerCase()));
  const logFor = (id) => lastLog.find(l => l.schedule_id === id && l.kind === 'scheduled');
  const canSave = canEdit && !saving && activeCount > 0 && reportIds.length > 0;
  const unpicked = savedReports.filter(r => !reportIds.includes(r.id));
  const LOG = { sent: ['Sent', 'var(--sl-ok-fg)'], skipped: ['Skipped', 'var(--sl-tight-fg)'] };

  return (
    <div className="rp-backdrop fixed inset-0 z-[9000] flex items-center justify-center p-3 sm:p-6"
      style={{ background: 'rgba(2,6,23,0.72)', backdropFilter: 'blur(3px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="rp-schedule-title" tabIndex={-1} className="sl-panel sl-page rp-scope rp-sheet w-full max-w-6xl flex flex-col">
        <ReportStyles />

        {/* Header */}
        <div className="sl-head" style={{ flexWrap: 'nowrap', flex: 'none' }}>
          <div className="min-w-0">
            <h2 id="rp-schedule-title" className="sl-title">{savedReportId ? 'Email this report on a schedule' : editingId ? 'Edit a scheduled email' : 'Email reports on a schedule'}</h2>
            <p className="sl-d" style={{ fontSize: 13, margin: 0, overflowWrap: 'anywhere' }}>{savedReportId ? reportName : 'One email can carry several saved reports'}</p>
          </div>
          <button type="button" onClick={onClose} className="sl-btn sl-btn-sm" style={{ flex: 'none' }}>Close</button>
        </div>

        <div className="flex flex-col lg:flex-row min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">

          {/* ─── PREVIEW ─────────────────────────────────────────────── */}
          <section aria-label="Preview of the email" className="order-2 lg:order-1 flex-1 min-w-0 flex flex-col" style={{ borderRight: '1px solid var(--sl-line)', borderTop: '1px solid var(--sl-line)' }}>
            <div className="sl-sb flex-wrap" style={{ padding: '10px 16px', borderBottom: '1px solid var(--sl-line)', flex: 'none' }}>
              <h3 className="sl-k">Live preview: this is the email</h3>
              <Seg label="Preview width" options={[{ id: 'wide', label: 'Desktop' }, { id: 'narrow', label: 'Phone' }]}
                value={previewWide ? 'wide' : 'narrow'} onChange={(v) => setPreviewWide(v === 'wide')} />
            </div>
            <div className="flex-1 overflow-auto" style={{ minHeight: 320, padding: 12 }}>
              {preview ? (
                <iframe
                  title="Email preview"
                  srcDoc={preview.html}
                  sandbox=""
                  tabIndex={-1}
                  style={{
                    width: previewWide ? '100%' : 400, maxWidth: '100%',
                    height: '100%', minHeight: 560, border: '1px solid var(--sl-line)',
                    borderRadius: 10, background: '#f8fafc', margin: previewWide ? 0 : '0 auto', display: 'block',
                  }}
                />
              ) : previewError ? (
                <p role="alert" style={{ textAlign: 'center', padding: '64px 16px', margin: 0, color: 'var(--sl-short-fg)' }}>
                  The preview could not be drawn: {previewError}
                </p>
              ) : (
                <p className="sl-d" style={{ textAlign: 'center', padding: '64px 16px', margin: 0 }}>
                  Pick at least one report and the email will appear here.
                </p>
              )}
            </div>
            <div className="sl-d" style={{ padding: '10px 16px', fontSize: 12, borderTop: '1px solid var(--sl-line)', flex: 'none', overflowWrap: 'anywhere' }}>
              Subject: <span style={{ color: 'var(--g-text-soft)' }}>{preview?.subject || 'none yet'}</span>
              {layout.csv && preview?.attachments?.length > 0 && <> · attaches <span style={{ color: 'var(--g-text-soft)' }}>{preview.attachments.map(a => a.filename).join(', ')}</span></>}
            </div>
          </section>

          {/* ─── CONTROLS ────────────────────────────────────────────── */}
          <div className="order-1 lg:order-2 w-full lg:w-[400px] flex-shrink-0 lg:overflow-y-auto">

            {loadError && (
              <p role="alert" style={{ margin: 0, padding: '12px 16px', fontSize: 13, color: 'var(--sl-short-fg)', borderBottom: '1px solid var(--sl-line)' }}>
                Schedules, members or opt-outs could not be loaded: {loadError}
              </p>
            )}
            {loading && <p className="sl-d" style={{ margin: 0, padding: '12px 16px', fontSize: 13, borderBottom: '1px solid var(--sl-line)' }}>Loading schedules…</p>}

            {/* Existing schedules */}
            {!loading && schedules.length > 0 && (
              <section aria-label="Scheduled emails" className="flex flex-col" style={{ gap: 6, padding: '14px 16px', borderBottom: '1px solid var(--sl-line)' }}>
                <h3 className="sl-k">Scheduled emails</h3>
                {schedules.map(s => {
                  const log = logFor(s.id);
                  const isOpen = editingId === s.id;
                  const name = describeReportSchedule(s);
                  const count = itemIdsOf(s).length, people = s.recipients?.length || 0;
                  const [word, tone] = log ? (LOG[log.status] || ['Failed', 'var(--sl-short-fg)']) : [];
                  return (
                    <div key={s.id} className="sl-in rp-card" style={{ padding: '8px 8px 8px 12px', borderColor: isOpen ? 'var(--accent-2)' : undefined, background: isOpen ? 'var(--sl-over-soft)' : undefined }}>
                      <div className="sl-sb" style={{ gap: 6 }}>
                        <button type="button" className="rp-main rp-stretch" onClick={() => loadInto(s)} aria-pressed={isOpen} title="Open this schedule to change it"
                          style={{ fontSize: 14, fontWeight: 500, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{name}</button>
                        <span className="flex items-center flex-shrink-0" style={{ gap: 2 }}>
                          {!s.active && <span className="sl-chip sl-chip-tight" title={s.pause_reason || 'Paused'}>Paused</span>}
                          {canEdit && <button type="button" className="rp-icon rp-over" onClick={() => togglePause(s)} title={s.active ? 'Pause' : 'Resume'} aria-label={`${s.active ? 'Pause' : 'Resume'} the email sent ${name.toLowerCase()}`}><Icon name={s.active ? 'pause' : 'play'} /></button>}
                          {canEdit && <button type="button" className="rp-icon rp-over" onClick={() => remove(s)} title="Delete" aria-label={`Delete the email sent ${name.toLowerCase()}`} style={{ color: 'var(--sl-short-fg)' }}><Icon name="bin" /></button>}
                        </span>
                      </div>
                      <div className="sl-d" style={{ fontSize: 12, marginTop: 2 }}>
                        {count} report{count === 1 ? '' : 's'} · {people} recipient{people === 1 ? '' : 's'}
                        {s.active && s.next_send_at && <> · next {formatSendTime(s.next_send_at)}</>}
                      </div>
                      {/* The reason to bundle: add the open report to an
                          email that already goes out, in one click. */}
                      {savedReportId && !itemIdsOf(s).includes(savedReportId) && (
                        <div style={{ fontSize: 12, marginTop: 4, color: 'var(--sl-over-fg)' }}>
                          Does not include this report. Open it to add it.
                        </div>
                      )}
                      {s.pause_reason && (
                        <div style={{ fontSize: 12, marginTop: 4, color: 'var(--sl-tight-fg)' }}>{s.pause_reason}</div>
                      )}
                      {/* Delivery truth. A send that silently failed must not look like one that arrived. */}
                      {log && (
                        <div style={{ fontSize: 12, marginTop: 4, color: tone, overflowWrap: 'anywhere' }}>
                          Last send: {word.toLowerCase()} {formatSendTime(log.sent_at)}{log.error ? `. ${log.error}` : ''}
                        </div>
                      )}
                    </div>
                  );
                })}
                {editingId && canEdit && (
                  <button type="button" onClick={resetDraft} className="sl-btn sl-btn-sm" style={{ alignSelf: 'flex-start' }}>
                    Add another schedule
                  </button>
                )}
              </section>
            )}

            {/* 1. Which reports */}
            <Group n="1" title="Reports in this email">
              {reportIds.length > 0 && (
                <ol className="flex flex-col" style={{ gap: 4, margin: 0, padding: 0, listStyle: 'none' }}>
                  {reportIds.map((id, i) => {
                    const rep = savedReports.find(r => r.id === id);
                    const label = rep ? rep.name : (id === savedReportId ? reportName : 'A deleted report');
                    return (
                      <li key={id} className="sl-in flex items-center" style={{ gap: 2, padding: '4px 4px 4px 10px', borderRadius: 9 }}>
                        <span className="sl-m sl-d" aria-hidden="true" style={{ fontSize: 12, fontWeight: 700, flex: 'none', width: 16 }}>{i + 1}</span>
                        <span className="flex-1 min-w-0" style={{ fontSize: 14, color: 'var(--g-text-hi)', overflowWrap: 'anywhere', lineHeight: 1.3 }}>{label}</span>
                        <button type="button" className="rp-icon" onClick={() => moveReport(i, -1)} disabled={i === 0} aria-label={`Move ${label} up`} title="Move up"><Icon name="up" /></button>
                        <button type="button" className="rp-icon" onClick={() => moveReport(i, 1)} disabled={i === reportIds.length - 1} aria-label={`Move ${label} down`} title="Move down"><Icon name="down" /></button>
                        <button type="button" className="rp-icon" onClick={() => setReportIds(ids => ids.filter(x => x !== id))} aria-label={`Remove ${label} from this email`} title="Remove from this email"><Icon name="close" /></button>
                      </li>
                    );
                  })}
                </ol>
              )}

              {reportIds.length === 0 && (
                <p style={{ ...NOTE, fontSize: 13, color: 'var(--sl-tight-fg)' }}>Pick at least one report to send.</p>
              )}
              {bundleErrors.length > 0 && (
                <p role="alert" style={{ ...NOTE, fontSize: 13, color: 'var(--sl-short-fg)' }}>Left out of the preview because it could not be worked out: {bundleErrors.join('; ')}</p>
              )}

              {unpicked.length > 0 && (
                <div>
                  <div className="sl-d" style={{ fontSize: 12, marginBottom: 4 }}>{reportIds.length ? 'Add another saved report' : 'Add a saved report'}</div>
                  <div className="flex flex-wrap overflow-y-auto" style={{ gap: 5, maxHeight: 150 }}>
                    {unpicked.map(r => (
                      <button key={r.id} type="button" onClick={() => setReportIds(ids => [...ids, r.id])} className="sl-btn sl-btn-sm" style={ADD_CHIP} aria-label={`Add ${r.name} to this email`}>
                        + {r.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {reportIds.length > 1 && (
                <p className="sl-d" style={NOTE}>
                  All {reportIds.length} arrive in one email, in this order, each with its own chart.
                </p>
              )}
            </Group>

            {/* 2. When */}
            <Group n="2" title="How often">
              <Seg label="How often" options={CADENCE_OPTIONS} value={cadence} onChange={setCadence} />

              {['weekly', 'fortnightly', 'monthly_nth'].includes(cadence) && (
                <Seg label="Day of the week" options={[1, 2, 3, 4, 5].map(i => ({ id: i, label: DOW_LABELS[i].slice(0, 3) }))} value={dow} onChange={setDow} />
              )}

              {cadence === 'monthly_nth' && (
                <Seg label="Which week of the month" options={[1, 2, 3, 4, 5].map(n => ({ id: n, label: NTH_LABELS[n] }))} value={wom} onChange={setWom} />
              )}

              {cadence === 'monthly' && (
                <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                  <span className="sl-d" style={{ fontSize: 13 }}>Day</span>
                  <select value={dom} onChange={e => setDom(Number(e.target.value))} aria-label="Day of the month" className="sl-in" style={FIELD}>
                    {Array.from({ length: 28 }, (_, i) => i + 1).map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                  <span className="sl-d" style={{ fontSize: 12 }}>Capped at 28 so every month has one</span>
                </div>
              )}

              <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                <span className="sl-d" style={{ fontSize: 13 }}>At</span>
                <select value={hour} onChange={e => setHour(Number(e.target.value))} aria-label="Hour" className="sl-in" style={FIELD}>
                  {Array.from({ length: 24 }, (_, i) => i).map(h => <option key={h} value={h}>{String(h).padStart(2, '0')}</option>)}
                </select>
                <span className="sl-d">:</span>
                <select value={minute} onChange={e => setMinute(Number(e.target.value))} aria-label="Minute" className="sl-in" style={FIELD}>
                  {MINUTE_OPTIONS.map(m => <option key={m} value={m}>{String(m).padStart(2, '0')}</option>)}
                </select>
                <span className="sl-d" style={{ fontSize: 12 }}>UK time, all year</span>
              </div>

              {upcoming.length > 0 && (
                <div className="sl-in sl-d" style={{ fontSize: 12, padding: '8px 10px', borderRadius: 9 }}>
                  Next sends: {upcoming.map(d => formatSendTime(d)).join(' · ')}
                </div>
              )}
            </Group>

            {/* 3. Who */}
            <Group n="3" title="Who gets it">
              {recipients.length > 0 && (
                <ul className="flex flex-wrap" style={{ gap: 6, margin: 0, padding: 0, listStyle: 'none' }}>
                  {recipients.map(r => {
                    const ext = !memberEmails.has((r.email || '').toLowerCase());
                    const off = !!r.unsubscribedAt;
                    return (
                      <li key={r.email} className={`sl-chip ${!off && ext ? 'sl-chip-tight' : 'sl-chip-mute'}`}
                        style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', color: off ? 'var(--g-text-mid)' : ext ? undefined : 'var(--g-text-hi)', paddingRight: 2 }}
                        title={off ? `Unsubscribed ${formatSendTime(r.unsubscribedAt)}${r.unsubscribedScope === 'practice' ? ' from all report emails' : ''}` : ext ? 'Not a member of this practice' : undefined}>
                        <span style={{ textDecoration: off ? 'line-through' : 'none' }}>{r.name ? `${r.name} · ${r.email}` : r.email}</span>
                        {off ? <b style={{ fontWeight: 600 }}>unsubscribed</b> : ext ? <b style={{ fontWeight: 600 }}>external</b> : null}
                        <button type="button" className="rp-icon" onClick={() => removeRecipient(r.email)} aria-label={`Remove ${r.email}`} title="Remove" style={{ color: 'inherit', minWidth: 28, minHeight: 28 }}><Icon name="close" size={13} /></button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {recipients.some(r => r.unsubscribedAt) && (
                <div className="sl-in sl-d" style={{ ...NOTE, padding: '8px 10px', borderRadius: 9 }}>
                  Struck-through people asked to stop receiving this. They are kept on the list so you can see who left and when.
                  Only they can put themselves back on, from the link in an email they already have.
                </div>
              )}

              {externalCount > 0 && (
                <div style={{ ...NOTE, padding: '8px 10px', borderRadius: 9, background: 'var(--sl-tight-soft)', color: 'var(--sl-tight-fg)' }}>
                  {externalCount} recipient{externalCount === 1 ? ' is' : 's are'} not {externalCount === 1 ? 'a member' : 'members'} of {practiceName}.
                  They will receive practice appointment data, including named clinicians, on this schedule. Every send is recorded in the audit log.
                </div>
              )}

              {unaddedMembers.length > 0 && (
                <div>
                  <div className="sl-d" style={{ fontSize: 12, marginBottom: 4 }}>Add from your practice</div>
                  <div className="flex flex-wrap overflow-y-auto" style={{ gap: 5, maxHeight: 150 }}>
                    {unaddedMembers.map(m => (
                      <button key={m.email} type="button" onClick={() => addRecipient(m.email, m.name)} className="sl-btn sl-btn-sm" style={ADD_CHIP} aria-label={`Add ${m.name || m.email} as a recipient`}>
                        + {m.name || m.email}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center" style={{ gap: 6 }}>
                <input value={newEmail} onChange={e => setNewEmail(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addRecipient(newEmail); setNewEmail(''); } }}
                  type="email" autoComplete="off" placeholder="Or type any email address" aria-label="Email address to add"
                  className="sl-in flex-1 min-w-0" style={FIELD} />
                <button type="button" onClick={() => { addRecipient(newEmail); setNewEmail(''); }}
                  disabled={!newEmail.trim()} className="sl-btn sl-btn-sm" style={{ minHeight: 40 }}>Add</button>
              </div>
            </Group>

            {/* 4. What it says */}
            <Group n="4" title="What it says">
              <label className="sl-d" htmlFor="rp-subject" style={{ fontSize: 13 }}>Subject</label>
              <input id="rp-subject" value={subject} onChange={e => setSubject(e.target.value)}
                placeholder={(!subject.trim() && preview?.subject) || 'Leave blank for the standard subject'}
                className="sl-in w-full" style={FIELD} />
              <label className="sl-d" htmlFor="rp-intro" style={{ fontSize: 13 }}>Note at the top of the email (optional)</label>
              <textarea id="rp-intro" value={intro} onChange={e => setIntro(e.target.value)} rows={2}
                className="sl-in w-full resize-y" style={{ ...FIELD, padding: '8px 10px' }} />

              <div className="flex flex-col" style={{ gap: 8, paddingTop: 4 }}>
                <Toggle label="Chart" hint="Always included: it is the point of the email" checked disabled onChange={() => {}} />
                <Toggle label="Headline number" hint="The single overall figure, above the chart"
                  checked={layout.headline} onChange={v => setLayout(l => ({ ...l, headline: v }))} />
                <Toggle label="What stands out" hint="One sentence naming the outlier, when there is one"
                  checked={layout.insight} onChange={v => setLayout(l => ({ ...l, insight: v }))} />
                <Toggle label="Full table in the email" hint="Off to start with: the CSV carries the detail"
                  checked={layout.table} onChange={v => setLayout(l => ({ ...l, table: v }))} />
                <Toggle label="Attach the CSV" hint="Every row, including any the chart trims"
                  checked={layout.csv} onChange={v => setLayout(l => ({ ...l, csv: v }))} />
                <Toggle label="Warn when the data is stale" hint="Says so in the email when no appointment export has been uploaded for 3 days or more"
                  checked={layout.freshness} onChange={v => setLayout(l => ({ ...l, freshness: v }))} />
              </div>

              <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                <span className="sl-d" style={{ fontSize: 13 }}>Rows in the chart</span>
                <select value={layout.topN} onChange={e => setLayout(l => ({ ...l, topN: Number(e.target.value) }))} aria-label="Rows in the chart" className="sl-in" style={FIELD}>
                  {[8, 10, 12, 15, 20, 30].map(n => <option key={n} value={n}>Top {n}</option>)}
                  <option value={0}>All rows</option>
                </select>
              </div>
            </Group>

            {/* 5. Actions */}
            <div className="flex flex-col" style={{ gap: 10, padding: '14px 16px 18px' }}>
              <Toggle label="Send on this schedule" hint={active ? describeReportSchedule(draft) : 'Paused: nothing will be sent'}
                checked={active} onChange={setActive} />
              <div className="flex items-center flex-wrap" style={{ gap: 8 }}>
                <button type="button" onClick={save} disabled={!canSave} className="sl-btn sl-btn-primary">
                  {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create schedule'}
                </button>
                <button type="button" onClick={sendTest} disabled={testing || reportIds.length === 0} className="sl-btn"
                  title={reportIds.length === 0 ? 'Pick at least one report first' : undefined}>
                  {testing ? 'Sending…' : 'Send test to me'}
                </button>
              </div>
              {activeCount === 0 && (
                <p className="sl-d" style={NOTE}>Add at least one recipient who has not unsubscribed. A test can be sent to yourself at any time.</p>
              )}
              {!canEdit && (
                <p style={{ ...NOTE, color: 'var(--sl-tight-fg)' }}>Only people who can edit practice data can create or change schedules.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
