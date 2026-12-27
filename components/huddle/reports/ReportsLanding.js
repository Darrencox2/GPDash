'use client';
// The reports page before a report is open: last week's figures, the
// reports this person pinned, the questions a report can start from, and
// what the practice has saved and emails out. Three views of one page:
// Gallery, Saved and Schedules.
import { useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { PageTop, Panel, Seg, Chip } from '@/components/ui/slate';
import { PRESET_GROUPS, PRESETS, describeMeasure, rangeLabel, REPORT_PALETTE } from '@/lib/workload-report';
import { describeReportSchedule, formatSendTime } from '@/lib/report-schedules';
import { DOW_LABELS } from '@/lib/meeting-schedules';
import WeeklyDigest from '../WeeklyDigest';
import { ReportStyles } from './controls';

const VIEWS = [{ id: 'gallery', label: 'Gallery' }, { id: 'saved', label: 'Saved' }, { id: 'schedules', label: 'Schedules' }];

const itemIds = (s) => (s.report_schedule_items || []).slice().sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((i) => i.saved_report_id);

// "Emailed Mondays", "Emailed monthly": the short form of a schedule.
function cadenceWord(s) {
  switch (s.cadence) {
    case 'daily': return 'daily';
    case 'weekly': return `${DOW_LABELS[s.day_of_week ?? 1] || 'Monday'}s`;
    case 'fortnightly': return 'fortnightly';
    case 'monthly': case 'monthly_nth': return 'monthly';
    default: return 'on a schedule';
  }
}

function ScheduleChip({ reportId, schedules }) {
  if (!schedules) return null; // not loaded, or failed (the failure is named elsewhere)
  const mine = schedules.filter((s) => itemIds(s).includes(reportId));
  const live = mine.filter((s) => s.active !== false);
  if (live.length > 0) return <Chip tone="ok" title={live.map((s) => describeReportSchedule(s)).join('; ')}>Emailed {cadenceWord(live[0])}{live.length > 1 ? ` +${live.length - 1}` : ''}</Chip>;
  if (mine.length > 0) return <Chip tone="tight" title={mine[0].pause_reason || 'The schedule this report is on is paused'}>Paused</Chip>;
  return <Chip tone="mute">Not scheduled</Chip>;
}

function Star({ on, onClick, name }) {
  const label = `${on ? 'Remove' : 'Add'} ${name || 'this report'} ${on ? 'from' : 'to'} favourites`;
  return (
    <button type="button" className="rp-star rp-over" onClick={onClick} aria-pressed={on} aria-label={label} title={on ? 'Remove from favourites' : 'Add to favourites'}
      style={{ color: on ? 'var(--sl-tight-fg)' : 'var(--g-text-mid)' }}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M12 2l3 6.5 7 .9-5 4.9 1.3 7L12 17.8 5.7 21.3 7 14.3 2 9.4l7-.9z" /></svg>
    </button>
  );
}

// "last 8 weeks" mid-sentence; a custom range keeps its dates as written.
const rangeText = (range) => (range && typeof range === 'object' ? rangeLabel(range) : rangeLabel(range || 'last8next8').toLowerCase());
const figure = (res) => (res.isRatio ? `${Math.round(res.totalValue)}%` : Math.round(res.totalValue).toLocaleString('en-GB'));

// A pinned report: its name, its real bars in miniature, its overall
// figure. The name is the button; it covers the whole card, and the star
// sits on top of it.
function FavouriteCard({ name, config, colour, runFor, onOpen, onUnpin }) {
  let res = null, failed = null;
  try { res = runFor(config); } catch (e) { failed = e?.message || 'could not be worked out'; }
  const groups = res ? res.groups.slice(0, 12) : [];
  const max = Math.max(1, ...groups.map((g) => g.value || 0));
  return (
    <div className="sl-in rp-card" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span className="sl-sb" style={{ alignItems: 'flex-start' }}>
        <button type="button" className="rp-main rp-stretch" onClick={onOpen} title={`Open the report: ${name}`}><b style={{ fontWeight: 600, color: 'var(--g-text-hi)', lineHeight: 1.3 }}>{name}</b></button>
        <Star on name={name} onClick={onUnpin} />
      </span>
      <span aria-hidden="true" style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 44, marginTop: 'auto' }}>
        {groups.map((g) => <span key={g.key} style={{ flex: 1, height: `${Math.max(4, ((g.value || 0) / max) * 100)}%`, background: colour, borderRadius: 2 }} />)}
      </span>
      <span className="sl-sb" style={{ alignItems: 'baseline' }}>
        <span className="sl-h" style={{ fontSize: 20, color: 'var(--g-text-max)' }}>{res ? (res.groups.length ? figure(res) : 'No data') : 'Error'}</span>
        <span className="sl-d" style={{ fontSize: 12, textAlign: 'right' }}>{failed ? `Could not be worked out: ${failed}` : rangeText(config?.range)}</span>
      </span>
    </div>
  );
}

const CARD = { minHeight: 76, height: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.35, textAlign: 'left', cursor: 'pointer', color: 'var(--g-text-hi)', width: '100%' };
const GRID = (min) => ({ gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 10 });

export default function ReportsLanding({
  digest, page, setPage, savedReports, savedError, favourites, toggleFav, runFor,
  schedules, schedulesError, canEdit,
  onOpenPreset, onOpenSaved, onOpenBlank, onDeleteSaved, onScheduleReport, onEditSchedule,
}) {
  // The first group starts open, so its reports are on the page without a
  // click; the other groups are one click away, as before.
  const [openGroup, setOpenGroup] = useState(PRESET_GROUPS[0]?.group || null);

  const fill = digest?.tiles.find((t) => t.id === 'fill');
  const headline = fill && fill.display !== '—' ? `Reports. Last week ran ${fill.display} full.` : 'Reports.';
  const sub = digest
    ? `Week commencing ${digest.weekLabel.replace('w/c ', '')}${digest.prevLabel ? ', compared with the week before' : ''} · the latest full week in the appointment export`
    : 'No finished week in the appointment export yet';

  // Favourites point at a preset or a saved report; one that no longer
  // exists (a deleted saved report) is skipped.
  const favs = Array.from(favourites).map((ref) => {
    if (ref.startsWith('preset:')) { const p = PRESETS.find((x) => x.id === ref.slice(7)); return p ? { ref, name: p.label, config: p.config, open: () => onOpenPreset(p) } : null; }
    if (ref.startsWith('saved:')) { const r = savedReports.find((x) => x.id === ref.slice(6)); return r ? { ref, name: r.name, config: r.config, open: () => onOpenSaved(r) } : null; }
    return null;
  }).filter(Boolean);

  const group = PRESET_GROUPS.find((g) => g.group === openGroup) || null;
  const removeSaved = async (r) => {
    const on = (schedules || []).filter((x) => itemIds(x).includes(r.id)).length;
    const ok = await confirmDialog({
      title: 'Delete this saved report?',
      message: `"${r.name}" will be deleted for the whole practice.${on ? ` It is in ${on} scheduled email${on === 1 ? '' : 's'}, which will stop including it.` : ''} This cannot be undone.`,
      confirmLabel: 'Delete report',
      danger: true,
    });
    if (ok) onDeleteSaved(r.id);
  };
  const nameOf = (id) => savedReports.find((r) => r.id === id)?.name || 'A deleted report';

  const savedRow = (r, full) => (
    <div key={r.id} className="sl-row" style={{ flexWrap: 'wrap', rowGap: 8 }}>
      {full && <Star on={favourites.has(`saved:${r.id}`)} name={r.name} onClick={() => toggleFav(`saved:${r.id}`)} />}
      <button type="button" className="rp-main" onClick={() => onOpenSaved(r)} title={`Open the report: ${r.name}`} style={{ flex: '1 1 180px', lineHeight: 1.3 }}>
        <b style={{ fontWeight: 600, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{r.name}</b><br />
        <span className="sl-d" style={{ fontSize: 12 }}>{describeMeasure(r.config)}, {rangeText(r.config?.range)}</span>
      </button>
      <ScheduleChip reportId={r.id} schedules={schedules} />
      {full && (
        <span className="sl-r" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => onOpenSaved(r)} aria-label={`Open ${r.name}`}>Open</button>
          {canEdit && <button type="button" className="sl-btn sl-btn-sm" onClick={() => onScheduleReport(r)} title="Email this report to people on a regular basis">Email on a schedule</button>}
          {canEdit && <button type="button" className="sl-btn sl-btn-sm" onClick={() => removeSaved(r)} aria-label={`Delete ${r.name}`} style={{ color: 'var(--sl-short-fg)' }}>Delete</button>}
        </span>
      )}
    </div>
  );

  const savedEmpty = (
    <p className="sl-d" role={savedError ? 'alert' : undefined} style={{ margin: 0, padding: '14px 0', fontSize: 14, lineHeight: 1.45, maxWidth: '70ch', color: savedError ? 'var(--sl-short-fg)' : undefined }}>
      {savedError ? `Saved reports could not be loaded: ${savedError}` : 'Nothing saved yet. Open any report and press Save to keep it here for the whole practice; a saved report can then be emailed on a schedule.'}
    </p>
  );

  return (
    <div className="sl-page rp-scope">
      <ReportStyles />
      <PageTop headline={headline} sub={sub} actions={<>
        <Seg options={VIEWS} value={page} onChange={setPage} label="Reports views" />
        <button type="button" className="sl-btn sl-btn-primary" onClick={onOpenBlank}>Build a report</button>
      </>} />

      <div className="flex flex-col" style={{ gap: 14 }}>
      {page === 'gallery' && (<>
        <WeeklyDigest digest={digest} onOpenPreset={onOpenPreset} />

        <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(300px, 1fr)', alignItems: 'start' }}>
          <div className="flex flex-col min-w-0" style={{ gap: 14 }}>
            <Panel title="Favourites" pad="12px 16px 16px">
              {favs.length === 0 ? (
                <p className="sl-d" style={{ margin: 0, fontSize: 14, lineHeight: 1.45, maxWidth: '70ch' }}>Nothing pinned yet. Press the star on any report below and it stays here with its latest figure.</p>
              ) : (
                <div className="sl-grid" style={GRID(210)}>
                  {favs.map((f, i) => <FavouriteCard key={f.ref} name={f.name} config={f.config} colour={REPORT_PALETTE[i % REPORT_PALETTE.length]} runFor={runFor} onOpen={f.open} onUnpin={() => toggleFav(f.ref)} />)}
                </div>
              )}
            </Panel>

            <Panel title="Start from a question" pad="12px 16px 16px">
              <div className="sl-grid" style={GRID(200)}>
                {PRESET_GROUPS.map((g) => (
                  <button key={g.group} type="button" className="sl-in rp-door" aria-expanded={openGroup === g.group} aria-controls="rp-group-reports" onClick={() => setOpenGroup(openGroup === g.group ? null : g.group)}
                    style={{ ...CARD, borderColor: openGroup === g.group ? 'var(--accent-2)' : undefined }}>
                    <b style={{ fontWeight: 600 }}>{g.group.replace('&', 'and')}</b>
                    <span className="sl-d" style={{ fontSize: 13 }}>{g.blurb}.</span>
                    <span className="sl-sb sl-d" style={{ fontSize: 12, marginTop: 'auto' }}>
                      <span>{g.presets.length} report{g.presets.length === 1 ? '' : 's'}</span>
                      <span>{openGroup === g.group ? 'Showing' : 'Show'}</span>
                    </span>
                  </button>
                ))}
                <button type="button" className="sl-in rp-door" onClick={onOpenBlank} style={CARD}>
                  <b style={{ fontWeight: 600 }}>Build from scratch</b>
                  <span className="sl-d" style={{ fontSize: 13 }}>Pick measures and filters yourself.</span>
                  <span className="sl-d" style={{ fontSize: 12, marginTop: 'auto' }}>Builder</span>
                </button>
              </div>

              {group && (
                <div id="rp-group-reports" style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--sl-line)' }}>
                  <div className="sl-sb" style={{ marginBottom: 10 }}>
                    <h3 className="sl-k">{group.group.replace('&', 'and')}</h3>
                    <button type="button" className="sl-link" onClick={() => setOpenGroup(null)}>Hide</button>
                  </div>
                  <div className="sl-grid" style={GRID(230)}>
                    {group.presets.map((p) => (
                      <div key={p.id} className="sl-in rp-card" style={{ ...CARD, minHeight: 0, cursor: 'default' }}>
                        <span className="sl-sb" style={{ alignItems: 'flex-start' }}>
                          <button type="button" className="rp-main rp-stretch" onClick={() => onOpenPreset(p)} title={`Open the report: ${p.label}`}><b style={{ fontWeight: 600 }}>{p.label}</b></button>
                          <Star on={favourites.has(`preset:${p.id}`)} name={p.label} onClick={() => toggleFav(`preset:${p.id}`)} />
                        </span>
                        <span className="sl-d" style={{ fontSize: 13 }}>{p.description}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Panel>
          </div>

          <Panel title="Your saved reports" right={<button type="button" className="sl-link" onClick={() => setPage('saved')}>All saved</button>} pad="2px 16px 6px">
            {savedReports.length === 0 ? savedEmpty : savedReports.slice(0, 8).map((r) => savedRow(r, false))}
            {savedReports.length > 8 && <p className="sl-d" style={{ margin: 0, padding: '10px 0', fontSize: 13 }}>And {savedReports.length - 8} more under Saved.</p>}
          </Panel>
        </div>
      </>)}

      {page === 'saved' && (
        <Panel title="Saved reports" sub={savedReports.length ? `${savedReports.length} saved for the practice` : null} pad="2px 20px 8px">
          {savedReports.length === 0 ? savedEmpty : savedReports.map((r) => savedRow(r, true))}
        </Panel>
      )}

      {page === 'schedules' && (
        <Panel title="Scheduled emails" sub="Saved reports sent out by email on a regular basis" pad="2px 20px 8px"
          right={canEdit ? <button type="button" className="sl-btn sl-btn-sm" disabled={savedReports.length === 0} title={savedReports.length === 0 ? 'Save a report first: a schedule sends saved reports' : undefined} onClick={() => onEditSchedule(null)}>New schedule</button> : null}>
          {schedulesError ? (
            <p role="alert" style={{ margin: 0, padding: '14px 0', color: 'var(--sl-short-fg)' }}>Schedules could not be loaded: {schedulesError}</p>
          ) : !schedules ? (
            <p className="sl-d" style={{ margin: 0, padding: '14px 0' }}>Loading schedules…</p>
          ) : schedules.length === 0 ? (
            <p className="sl-d" style={{ margin: 0, padding: '14px 0', lineHeight: 1.45, maxWidth: '70ch' }}>No report is emailed on a schedule yet. Save a report, then choose Email on a schedule to send it to people every week or month.</p>
          ) : schedules.map((s) => {
            const ids = itemIds(s); const n = s.recipients?.length || 0;
            return (
              <div key={s.id} className="sl-row" style={{ flexWrap: 'wrap', rowGap: 8 }}>
                <div style={{ flex: '1 1 240px', minWidth: 0, lineHeight: 1.35 }}>
                  <b style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>{describeReportSchedule(s)}</b><br />
                  <span className="sl-d" style={{ fontSize: 13 }}>{ids.length ? ids.map(nameOf).join(', ') : 'No reports in this email'}</span><br />
                  <span className="sl-d" style={{ fontSize: 12 }}>{n} recipient{n === 1 ? '' : 's'}{s.active !== false && s.next_send_at ? ` · next ${formatSendTime(s.next_send_at)}` : ''}{s.pause_reason ? ` · ${s.pause_reason}` : ''}</span>
                </div>
                {s.active !== false ? <Chip tone="ok">Active</Chip> : <Chip tone="tight" title={s.pause_reason || 'Paused'}>Paused</Chip>}
                {canEdit && <button type="button" className="sl-btn sl-btn-sm" onClick={() => onEditSchedule(s)} aria-label={`Edit the email sent ${describeReportSchedule(s).toLowerCase()}`}>Edit</button>}
              </div>
            );
          })}
        </Panel>
      )}
      </div>
    </div>
  );
}
