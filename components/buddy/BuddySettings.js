'use client';
// The dashboard's own settings: the TeamNet calendar sync, the capacity
// targets the Today and Capacity planning pages are judged against, the
// weights buddy cover is shared out by, stored data, and the audit log.
import { useState } from 'react';
import { calculateHistoricalTargets } from '@/lib/huddle';
import { DAYS } from '@/lib/data';
import { canEditPracticeData } from '@/lib/permissions';
import { confirmDialog, useToast } from '@/components/ui';
import { PageTop, Panel } from '@/components/ui/slate';
import AuditLog from '@/components/AuditLog';

const FIELD = { minHeight: 44, padding: '0 12px', borderRadius: 10, fontSize: 14, boxSizing: 'border-box', background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' };
const NUM = { ...FIELD, width: 76, padding: '0 6px', textAlign: 'center' };
const PROSE = { margin: 0, lineHeight: 1.5, maxWidth: '70ch' };
const dayMonth = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const stamp = (v) => { const d = new Date(v); return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`; };

export default function BuddySettings({ data, saveData, syncStatus, helpers, huddleData }) {
  const { ensureArray, getTodayKey, syncTeamNet } = helpers;
  const toast = useToast();
  const canEdit = canEditPracticeData(data);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [showAbsences, setShowAbsences] = useState(false);
  const hs = data?.huddleSettings || {};
  const slug = data?._v4?.practiceSlug;

  const updateSettings = (field, value) => {
    const newSettings = { ...data.settings, [field]: parseFloat(value) || 1 };
    saveData({ ...data, settings: newSettings });
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 2000);
  };
  const updateHs = (newHs) => saveData({ ...data, huddleSettings: newHs }, false);
  const setExpected = (day, session, value) => updateHs({
    ...hs,
    expectedCapacity: { ...(hs.expectedCapacity || {}), [day]: { ...(hs.expectedCapacity?.[day] || {}), [session]: parseInt(value, 10) || 0 } },
  });
  const autoFill = () => {
    const calculated = calculateHistoricalTargets(huddleData, hs);
    if (Object.keys(calculated).length === 0) { toast?.('There is not enough EMIS history to work out targets yet', 'warning'); return; }
    updateHs({ ...hs, expectedCapacity: { ...hs.expectedCapacity, ...calculated } });
    toast?.('Urgent targets filled from the EMIS history', 'success');
  };

  const allAbsences = ensureArray(data.plannedAbsences);
  const upcoming = allAbsences.filter((a) => a.endDate >= getTodayKey()).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const removeAbsence = async (a, who) => {
    const when = a.startDate === a.endDate ? dayMonth(a.startDate) : `${dayMonth(a.startDate)} to ${dayMonth(a.endDate)}`;
    if (!(await confirmDialog({
      title: `Remove this leave for ${who}?`,
      message: `${a.reason || 'Leave'}, ${when}. Buddy cover stops treating them as away for these dates. If it is still in the TeamNet calendar, the next sync adds it back.`,
      confirmLabel: 'Remove', danger: true,
    }))) return;
    saveData({ ...data, plannedAbsences: allAbsences.filter((x) => x !== a) });
  };

  const clear = async ({ title, message, next, done }) => {
    if (!(await confirmDialog({ title, message, confirmLabel: 'Clear', danger: true }))) return;
    saveData(next());
    toast?.(done, 'success');
  };
  const syncBad = /error|fail|first/i.test(syncStatus || '');
  const absentWeight = data.settings?.absentWeight || 2;
  const dayOffWeight = data.settings?.dayOffWeight || 1;

  const cleanups = [
    {
      label: 'Room allocation history', sub: 'Saved room allocations for past dates, and room changes made by hand',
      run: () => clear({ title: 'Clear room allocation history?', message: 'Every saved room allocation and every room change made by hand is deleted. Room settings and the rooms themselves are kept. This cannot be undone.', next: () => ({ ...data, roomAllocation: { ...(data.roomAllocation || {}), allocationHistory: {}, dailyOverrides: {} } }), done: 'Room allocation history cleared' }),
    },
    {
      label: 'EMIS appointment report', sub: 'The uploaded report that Today, Capacity planning and attendance read',
      run: () => clear({ title: 'Clear the EMIS appointment report?', message: 'The uploaded report is deleted. Today and Capacity planning show nothing, and attendance falls back to working days and TeamNet, until a new report is uploaded. This cannot be undone.', next: () => ({ ...data, huddleCsvData: null, huddleCsvUploadedAt: null }), done: 'EMIS appointment report cleared' }),
    },
    {
      label: 'Buddy cover history', sub: 'Who covered whom on every saved day, including cover reassigned by hand',
      run: () => clear({ title: 'Clear buddy cover history?', message: 'The saved cover for every day is deleted, including cover reassigned by hand. Cover for today onwards is worked out again; past days stay empty. This cannot be undone.', next: () => ({ ...data, allocationHistory: {} }), done: 'Buddy cover history cleared' }),
    },
  ];

  return (
    <div>
      <PageTop
        headline="Targets and TeamNet sync."
        sub="Capacity targets, the TeamNet calendar, buddy cover weights and stored data"
        actions={slug ? <a href={`/v4/practice/${slug}`} className="sl-btn">Practice settings</a> : null}
      />

      <div className="flex flex-col" style={{ gap: 14 }}>
        {!canEdit && (
          <Panel pad tone="tight">
            <p style={PROSE}>You can see these settings but not change them. Only practice managers and partners can.</p>
          </Panel>
        )}

        <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', alignItems: 'start' }}>
          <div className="flex flex-col min-w-0" style={{ gap: 14 }}>
            <Panel title="TeamNet calendar">
              <div style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <p className="sl-d" style={PROSE}>Leave is read from your TeamNet calendar. It syncs by itself once a day when the dashboard is opened.</p>
                <div>
                  <label htmlFor="bs-teamnet-url" className="sl-k" style={{ display: 'block', marginBottom: 6 }}>TeamNet calendar address</label>
                  <input id="bs-teamnet-url" type="url" inputMode="url" autoComplete="off" spellCheck={false} disabled={!canEdit}
                    value={data.teamnetUrl || ''}
                    onChange={(e) => saveData({ ...data, teamnetUrl: e.target.value }, false)}
                    onBlur={() => data.teamnetUrl && saveData(data)}
                    placeholder="https://teamnet.clarity.co.uk/Diary/Sync/..."
                    style={{ ...FIELD, width: '100%' }} />
                </div>
                <div className="sl-r" style={{ flexWrap: 'wrap', gap: '8px 12px' }}>
                  {canEdit && <button type="button" className="sl-btn" onClick={() => syncTeamNet()}>Sync now</button>}
                  <span className="sl-d" style={{ fontSize: 13 }}>{data.lastSyncTime ? `Last synced ${stamp(data.lastSyncTime)}` : 'Not synced yet'}</span>
                  {syncStatus && <span role="status" style={{ fontSize: 13, fontWeight: 500, color: syncBad ? 'var(--sl-short-fg)' : 'var(--sl-ok-fg)' }}>{syncStatus}</span>}
                </div>

                {allAbsences.length > 0 && (
                  <div style={{ borderTop: '1px solid var(--sl-line)', paddingTop: 10 }}>
                    <button type="button" aria-expanded={showAbsences} aria-controls="bs-absences" onClick={() => setShowAbsences(!showAbsences)}
                      className="sl-sb w-full text-left" style={{ minHeight: 44, background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--g-text-hi)' }}>
                      <span style={{ fontWeight: 600 }}>Upcoming leave</span>
                      <span className="sl-r sl-d" style={{ gap: 8, fontSize: 13 }}>
                        {upcoming.length}
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: showAbsences ? 'rotate(90deg)' : 'none' }}><path d="M9 6l6 6-6 6" /></svg>
                      </span>
                    </button>
                    {showAbsences && (
                      <div id="bs-absences">
                        {upcoming.length === 0 && <p className="sl-d" style={{ ...PROSE, fontSize: 13 }}>No leave from today onwards.</p>}
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 320, overflowY: 'auto' }}>
                          {upcoming.slice(0, 20).map((a) => {
                            const c = ensureArray(data.clinicians).find((x) => x.id === a.clinicianId);
                            if (!c) return null;
                            const when = a.startDate === a.endDate ? dayMonth(a.startDate) : `${dayMonth(a.startDate)} to ${dayMonth(a.endDate)}`;
                            return (
                              <li key={a.id || `${a.clinicianId}-${a.startDate}-${a.endDate}`} className="sl-row" style={{ padding: '8px 0', justifyContent: 'space-between' }}>
                                <span className="min-w-0" style={{ lineHeight: 1.4 }}>
                                  <b style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{c.name}</b>
                                  <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{when}{a.reason ? `, ${a.reason}` : ''}</span>
                                </span>
                                {canEdit && <button type="button" className="sl-btn sl-btn-sm" style={{ flex: 'none', minHeight: 36 }} aria-label={`Remove leave for ${c.name}, ${when}`} onClick={() => removeAbsence(a, c.name)}>Remove</button>}
                              </li>
                            );
                          })}
                        </ul>
                        {upcoming.length > 20 && <p className="sl-d" style={{ ...PROSE, fontSize: 13, marginTop: 6 }}>Showing the next 20 of {upcoming.length}.</p>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Panel>

            <Panel title="Buddy cover weights" right={<span role="status" style={{ color: 'var(--sl-ok-fg)', fontWeight: 500 }}>{settingsSaved ? 'Saved' : ''}</span>}>
              <div style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p className="sl-d" style={PROSE}>How heavily each kind of cover counts when cover is shared out between the people who are in.</p>
                {[
                  { field: 'absentWeight', value: absentWeight, label: 'Away: file and action', sub: 'Covering someone who is away' },
                  { field: 'dayOffWeight', value: dayOffWeight, label: 'Day off: view only', sub: 'Watching the results of someone on a day off' },
                ].map((w) => (
                  <div key={w.field} className="sl-in sl-sb" style={{ padding: '10px 14px', flexWrap: 'wrap' }}>
                    <label htmlFor={`bs-${w.field}`} style={{ lineHeight: 1.4 }}>
                      <span style={{ display: 'block', fontWeight: 600, color: 'var(--g-text-hi)' }}>{w.label}</span>
                      <span className="sl-d" style={{ fontSize: 13 }}>{w.sub}</span>
                    </label>
                    <span className="sl-r" style={{ gap: 8 }}>
                      <input id={`bs-${w.field}`} type="number" inputMode="decimal" min="0.5" max="10" step="0.5" disabled={!canEdit} value={w.value} onChange={(e) => updateSettings(w.field, e.target.value)} style={NUM} />
                      <span className="sl-d" style={{ fontSize: 13 }}>times sessions</span>
                    </span>
                  </div>
                ))}
                <div className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, maxWidth: '70ch' }}>
                  <p style={{ margin: 0 }}><b style={{ fontWeight: 600, color: 'var(--g-text-soft)' }}>Everyone gets one first.</b> Nobody is given a second person to cover until everyone in has one. A person&apos;s first buddy is tried, then their second, then anyone who can cover.</p>
                  <p style={{ margin: '6px 0 0' }}><b style={{ fontWeight: 600, color: 'var(--g-text-soft)' }}>Ties go to the lightest load.</b> Load is away cover times {absentWeight}, plus day off cover times {dayOffWeight}.</p>
                </div>
              </div>
            </Panel>
          </div>

          <div className="flex flex-col min-w-0" style={{ gap: 14 }}>
            <Panel title="Urgent targets"
              right={huddleData && canEdit ? <button type="button" className="sl-btn sl-btn-sm" onClick={autoFill} title="Set each session to what the EMIS history shows was usual">Fill from history</button> : null}>
              <div style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p className="sl-d" style={PROSE}>The urgent slots expected in each session. Today and Capacity planning judge a session against this: on target at 90% or more, tight from 80%, short below 80%.</p>
                <div style={{ overflowX: 'auto' }}>
                  <table className="sl-table" style={{ minWidth: 480 }}>
                    <thead>
                      <tr><th scope="col"><span className="sr-only">Session</span></th>{DAYS.map((d) => <th key={d} scope="col" style={{ textAlign: 'center' }}><abbr title={d} style={{ textDecoration: 'none' }}>{d.slice(0, 3)}</abbr></th>)}</tr>
                    </thead>
                    <tbody>
                      {['am', 'pm'].map((session) => (
                        <tr key={session}>
                          <th scope="row" style={{ color: 'var(--g-text-hi)', fontWeight: 500 }}>{session === 'am' ? 'Morning' : 'Afternoon'}</th>
                          {DAYS.map((d) => (
                            <td key={d} style={{ textAlign: 'center', padding: '8px 4px' }}>
                              <input type="number" inputMode="numeric" min="0" max="999" disabled={!canEdit} placeholder="0"
                                aria-label={`${d} ${session === 'am' ? 'morning' : 'afternoon'} urgent target`}
                                value={hs.expectedCapacity?.[d]?.[session] || ''}
                                onChange={(e) => setExpected(d, session, e.target.value)}
                                style={NUM} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Panel>

            <Panel title="Routine weekly target">
              <div style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <p className="sl-d" style={PROSE}>The routine appointment slots expected in a week. Capacity planning judges each week&apos;s routine total against it.</p>
                <label className="sl-r" style={{ gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--g-text-hi)' }}>Routine slots a week</span>
                  <input type="number" inputMode="numeric" min="0" max="9999" disabled={!canEdit} value={hs.routineWeeklyTarget || ''} placeholder="0"
                    onChange={(e) => updateHs({ ...hs, routineWeeklyTarget: parseInt(e.target.value, 10) || 0 })} style={{ ...NUM, width: 96 }} />
                </label>
              </div>
            </Panel>

            {canEdit && (
              <Panel title="Stored data">
                <div style={{ padding: '14px 20px 8px' }}>
                  <p className="sl-d" style={PROSE}>Clear one kind of stored data without touching anything else. Each asks first, and none can be undone.</p>
                  <div style={{ marginTop: 4 }}>
                    {cleanups.map((c) => (
                      <div key={c.label} className="sl-row" style={{ justifyContent: 'space-between' }}>
                        <span className="min-w-0" style={{ lineHeight: 1.4 }}>
                          <span style={{ display: 'block', fontWeight: 600, color: 'var(--g-text-hi)' }}>{c.label}</span>
                          <span className="sl-d" style={{ fontSize: 13 }}>{c.sub}</span>
                        </span>
                        <button type="button" className="sl-btn sl-btn-sm" style={{ flex: 'none', minHeight: 36, color: 'var(--sl-short-fg)' }} aria-label={`Clear ${c.label.toLowerCase()}`} onClick={c.run}>Clear</button>
                      </div>
                    ))}
                  </div>
                </div>
              </Panel>
            )}
          </div>
        </div>

        <AuditLog data={data} saveData={saveData} />

        <p className="sl-d" style={{ ...PROSE, fontSize: 13 }}>
          A whole-practice reset is not offered here. Clear one kind of data above, or manage people in Team and everything else in Practice settings.
        </p>
      </div>
    </div>
  );
}
