'use client';
// Working days grid: the usual week for everyone in the buddy cover pool.
// A day is on or off; under each working day are its sessions (morning,
// afternoon, evening). This is the rota buddy cover, the boards and Locum
// spend all read.
import { useMemo, useState } from 'react';
import { confirmDialog } from '@/components/ui';
import { PageTop, Panel, Sq, Chip, useShell } from '@/components/ui/slate';
import { DAYS, logEvent } from '@/lib/data';
import { inferWeeklyRota } from '@/lib/auto-rota';
import { getEffectivePattern, SLOTS, SLOT_LABELS } from '@/lib/session-patterns';
import { canEditPracticeData } from '@/lib/permissions';
import { getSiteColour } from '@/lib/huddle';
import { usualSites, siteByClinician } from './buddy-sites';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export default function TeamRota({ data, saveData, helpers, huddleData }) {
  const { ensureArray } = helpers;
  const { navigate } = useShell();
  const canEdit = canEditPracticeData(data);
  const [genReport, setGenReport] = useState(null);
  const hasEmis = !!huddleData?.dates?.length;

  const people = ensureArray(data.clinicians).filter((c) => c.buddyCover && c.status !== 'left' && c.status !== 'administrative');

  // The site each person is usually at, for the colour of their square.
  const sites = data?.roomAllocation?.sites?.length ? data.roomAllocation.sites : (data?.huddleSettings?.sites || data?.sites || []);
  const usual = useMemo(() => usualSites(huddleData), [huddleData]);
  const siteOf = siteByClinician({ huddleData, clinicians: people, sites, dateKey: null, usual });
  const colourOf = (c) => (siteOf[c.id] ? getSiteColour(siteOf[c.id], sites) : null);

  // Working days from the EMIS history. The algorithm lives in
  // lib/auto-rota.js so it can also run on a first upload; from here only
  // people in the buddy cover pool are touched.
  const detectFromEmis = async () => {
    if (!canEdit) return;
    if (!hasEmis) { setGenReport({ error: 'No EMIS appointment report has been uploaded. Upload one on Today first.' }); return; }
    if (!(await confirmDialog({
      title: 'Set working days from EMIS?',
      message: 'Each person in the buddy cover pool gets the weekdays they usually appear on in the EMIS report. Days ticked by hand on this grid are replaced.',
      confirmLabel: 'Set from EMIS', danger: true,
    }))) return;
    const result = inferWeeklyRota({
      huddleData,
      clinicians: ensureArray(data.clinicians),
      huddleSettings: data.huddleSettings || {},
      plannedAbsences: ensureArray(data.plannedAbsences),
      existingRota: data.weeklyRota || {},
      includeOnlyBuddyCover: true,
    });
    if (result.error) { setGenReport({ error: `Working days could not be worked out: ${result.error}.` }); return; }
    saveData({ ...data, weeklyRota: result.newRota });
    setGenReport({ summary: result.summary, weeksAnalysed: result.weeksAnalysed, ambiguityWarnings: result.ambiguityWarnings });
  };

  // Session-level pattern: the shared engine also used by Locum spend, so
  // what shows here is what spend judges "extra" against.
  const hsPat = data?.huddleSettings || {};
  const patterns = useMemo(() => {
    const out = {};
    if (!huddleData) return out;
    for (const c of people) out[c.id] = getEffectivePattern(huddleData, c, hsPat, { data });
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [huddleData, data?.clinicians, data?.sessionRota, hsPat?.sessionPatternOverrides]);

  // The grid edits the rota itself: a session click toggles it in the
  // authoritative sessionRota, and the day-level weeklyRota is derived again
  // in the same save so every older reader stays consistent. Audited.
  const currentSessions = (cid, day) =>
    Array.isArray(data?.sessionRota?.[cid]?.[day]) ? data.sessionRota[cid][day]
      : ensureArray(data.weeklyRota?.[day]).includes(cid) ? ['M', 'A'] : [];

  const saveSessionRota = (nextSR, auditMsg) => {
    const weeklyRota = { Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [] };
    for (const c of ensureArray(data.clinicians)) {
      for (const day of Object.keys(weeklyRota)) {
        const slots = Array.isArray(nextSR?.[c.id]?.[day]) ? nextSR[c.id][day]
          : ensureArray(data.weeklyRota?.[day]).includes(c.id) ? ['M', 'A'] : [];
        if (slots.length) weeklyRota[day].push(c.id);
      }
    }
    saveData(logEvent({ ...data, sessionRota: { ...(data.sessionRota || {}), ...nextSR }, weeklyRota }, 'staff', auditMsg));
  };

  const toggleDay = (c, day) => {
    const cur = currentSessions(c.id, day);
    saveSessionRota(
      { [c.id]: { ...(data.sessionRota?.[c.id] || {}), [day]: cur.length ? [] : ['M', 'A'] } },
      `Working day for ${c.name}: ${day} turned ${cur.length ? 'OFF' : 'ON (morning + afternoon)'}`,
    );
  };

  const toggleSession = (c, day, slot) => {
    const cur = currentSessions(c.id, day);
    const next = cur.includes(slot) ? cur.filter((x) => x !== slot) : [...cur, slot];
    saveSessionRota(
      { [c.id]: { ...(data.sessionRota?.[c.id] || {}), [day]: next } },
      `Working sessions for ${c.name}: ${day} ${SLOT_LABELS[slot].toLowerCase()} turned ${next.includes(slot) ? 'ON' : 'OFF'}`,
    );
  };

  const fillFromHistory = async () => {
    if (!huddleData || !canEdit) return;
    if (!(await confirmDialog({
      title: 'Fill sessions from EMIS history?',
      message: 'Every person\'s morning, afternoon and evening sessions are set from what the EMIS history shows. Sessions changed by hand on this grid are replaced. The change is recorded in the audit log.',
      confirmLabel: 'Fill from history', danger: true,
    }))) return;
    const nextSR = {};
    for (const c of people) {
      const eff = getEffectivePattern(huddleData, c, hsPat); // pure inference (no data => history speaks)
      nextSR[c.id] = Object.fromEntries(Object.keys(eff).map((day) => [day, eff[day].slots]));
    }
    saveSessionRota(nextSR, 'Working sessions filled from EMIS history for all buddy cover clinicians');
  };

  const workingCount = (c) => DAYS.filter((d) => ensureArray(data.weeklyRota?.[d]).includes(c.id)).length;
  const incompleteIds = new Set((genReport?.summary || []).filter((s) => s.incomplete).map((s) => s.initials || s.name));
  const isIncomplete = (c) => incompleteIds.has(c.initials) || incompleteIds.has(c.name);
  const uncertainCount = people.reduce((n, c) => n + DAYS.reduce((m, d) => {
    if (!ensureArray(data.weeklyRota?.[d]).includes(c.id)) return m;
    return m + SLOTS.filter((sl) => { const det = patterns[c.id]?.[d]?.detail?.[sl]; return det && (det.confidence === 'uncertain' || det.disagrees); }).length;
  }, 0), 0);

  const headline = people.length === 0
    ? 'Working days. Nobody is in the buddy cover pool.'
    : `Working days. ${plural(people.length, 'person', 'people')} in the buddy cover pool.`;
  const sub = people.length === 0 ? null
    : uncertainCount > 0 ? `${plural(uncertainCount, 'session', 'sessions')} where the EMIS history disagrees or is unsure`
      : hasEmis ? 'Every session matches the EMIS history' : 'No EMIS report uploaded, so sessions cannot be checked';

  return (
    <div>
      <PageTop
        headline={headline}
        sub={sub}
        actions={<>
          <button type="button" className="sl-btn" onClick={() => navigate?.('buddy-cover')}>Back to Buddy cover</button>
          {canEdit && people.length > 0 && (
            <button type="button" className="sl-btn" onClick={detectFromEmis} disabled={!hasEmis}
              title={hasEmis ? 'Set each person\'s working days from the weekdays they appear on in the EMIS report' : 'Upload an EMIS appointment report on Today first'}>Set days from EMIS</button>
          )}
        </>}
      />

      <div className="flex flex-col" style={{ gap: 14 }}>
        {genReport?.error && (
          <Panel pad tone="short">
            <div role="alert" style={{ color: 'var(--sl-short-fg)', fontWeight: 500 }}>{genReport.error}</div>
          </Panel>
        )}

        {genReport?.summary && (() => {
          const incompleteCount = genReport.summary.filter((s) => s.incomplete).length;
          const fallbackCount = genReport.summary.filter((s) => s.isFallback).length;
          return (
            <Panel title="Working days set from EMIS" sub={`${plural(genReport.weeksAnalysed, 'week', 'weeks')} of appointments read`}
              right={<button type="button" className="sl-btn sl-btn-sm" onClick={() => setGenReport(null)}>Dismiss</button>}>
              <div role="status" style={{ padding: '14px 20px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
                  {genReport.summary.map((s) => (
                    <div key={s.initials || s.name} className="sl-in sl-r" style={{ padding: '8px 10px', gap: 8, minHeight: 44 }}>
                      <span className="sl-m" style={{ fontWeight: 700, fontSize: 12, width: 36, flex: 'none', color: 'var(--g-text-hi)' }}>{s.initials}</span>
                      <span className="min-w-0" style={{ flex: 1, fontSize: 13, color: s.incomplete ? 'var(--sl-short-fg)' : 'var(--g-text-soft)' }}>{s.days}</span>
                      {s.incomplete && <Chip tone="short">Set by hand</Chip>}
                      {!s.incomplete && s.isFallback && <Chip tone="tight" title="Worked out from the last 4 weeks only">Recent weeks only</Chip>}
                      {!s.incomplete && !s.isFallback && s.matchedAs && <span className="sl-d" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 110 }} title={`Matched to "${s.matchedAs}" in EMIS`}>{s.matchedAs}</span>}
                    </div>
                  ))}
                </div>
                <div className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, maxWidth: '75ch' }}>
                  <p style={{ margin: 0 }}>A weekday counts as a working day when the person appears in the EMIS report on at least half of those weekdays, leaving out weeks they were on leave.</p>
                  {fallbackCount > 0 && <p style={{ margin: '6px 0 0' }}><b style={{ fontWeight: 600, color: 'var(--sl-tight-fg)' }}>Recent weeks only ({fallbackCount}):</b> that rule found no days, so the last 4 weeks were used instead. This happens when someone is back from a long absence.</p>}
                  {incompleteCount > 0 && <p style={{ margin: '6px 0 0' }}><b style={{ fontWeight: 600, color: 'var(--sl-short-fg)' }}>Set by hand ({incompleteCount}):</b> nothing in the EMIS report matches this person&apos;s name or initials, so no days could be worked out. Tick their days in the grid below.</p>}
                </div>
                {genReport.ambiguityWarnings?.length > 0 && (
                  <div className="sl-in" style={{ padding: '10px 12px', borderColor: 'color-mix(in srgb, var(--sl-tight) 50%, transparent)', fontSize: 13, lineHeight: 1.5 }}>
                    <b style={{ fontWeight: 600, color: 'var(--sl-tight-fg)' }}>Initials that match more than one EMIS name were skipped</b>
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {genReport.ambiguityWarnings.map((w) => (
                        <li key={w.name}><span className="sl-m" style={{ fontWeight: 700 }}>{w.initials}</span> {w.name}: matches {w.csvNames.join(', ')}. Give this person an alias or unique initials in Team, People.</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </Panel>
          );
        })()}

        <Panel
          title="Usual week"
          sub={canEdit ? 'Select a day or a session to switch it' : 'Only practice managers and partners can change this'}
          right={canEdit && people.length > 0 && hasEmis ? (
            <button type="button" className="sl-btn sl-btn-sm" onClick={fillFromHistory} title="Set every morning, afternoon and evening session from what the EMIS history shows">Fill sessions from EMIS</button>
          ) : null}
        >
          {people.length === 0 ? (
            <div style={{ padding: '22px 20px' }}>
              <div style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>Nobody is in the buddy cover pool yet</div>
              <p className="sl-d" style={{ margin: '6px 0 12px', lineHeight: 1.5, maxWidth: '70ch' }}>This grid lists the people who share buddy cover. Switch on &ldquo;in buddy system&rdquo; for them in Team, People and they appear here.</p>
              <button type="button" className="sl-btn" onClick={() => navigate?.('team-people')}>Open Team, People</button>
            </div>
          ) : (
            <>
              <div style={{ overflowX: 'auto', padding: '0 20px' }}>
                <table className="sl-table" style={{ minWidth: 720 }}>
                  <thead>
                    <tr>
                      <th scope="col">Person</th>
                      {DAYS.map((d) => <th key={d} scope="col" style={{ textAlign: 'center', width: 104, paddingRight: 0 }}><abbr title={d} style={{ textDecoration: 'none' }}>{d.slice(0, 3)}</abbr></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((c) => {
                      const n = workingCount(c);
                      return (
                        <tr key={c.id}>
                          <th scope="row">
                            <span className="sl-r" style={{ gap: 10 }}>
                              <Sq size={32} colour={colourOf(c)} title={siteOf[c.id] || undefined}>{c.initials || '??'}</Sq>
                              <span className="min-w-0" style={{ lineHeight: 1.3 }}>
                                <span className="sl-r" style={{ gap: 8, flexWrap: 'wrap' }}>
                                  <b style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{c.name}</b>
                                  {isIncomplete(c) && <Chip tone="short">Set by hand</Chip>}
                                </span>
                                <span className="sl-d" style={{ display: 'block', fontSize: 13 }}>{[c.role, plural(n, 'day', 'days')].filter(Boolean).join(' \u00b7 ')}</span>
                              </span>
                            </span>
                          </th>
                          {DAYS.map((d) => {
                            const working = ensureArray(data.weeklyRota?.[d]).includes(c.id);
                            const dayLabel = `${c.name}, ${d}: ${working ? 'working' : 'not working'}`;
                            return (
                              <td key={d} style={{ textAlign: 'center', paddingRight: 0, verticalAlign: 'top' }}>
                                <button type="button" disabled={!canEdit} aria-pressed={working} aria-label={dayLabel} title={canEdit ? `${dayLabel}. Select to switch` : dayLabel}
                                  onClick={() => toggleDay(c, d)}
                                  className={`sl-chip ${working ? 'sl-chip-ok' : 'sl-chip-mute'}`}
                                  style={{ minWidth: 64, minHeight: 36, justifyContent: 'center', border: 0, fontWeight: 600, cursor: canEdit ? 'pointer' : 'default', opacity: working ? 1 : 0.8 }}>
                                  {working ? 'In' : 'Off'}
                                </button>
                                {working && patterns[c.id] && (
                                  <span role="group" aria-label={`${c.name}, ${d} sessions`} className="flex justify-center" style={{ gap: 3, marginTop: 5 }}>
                                    {SLOTS.map((sl) => {
                                      const det = patterns[c.id][d]?.detail?.[sl];
                                      if (!det) return null;
                                      const unsure = det.confidence === 'uncertain' || det.disagrees;
                                      const seen = det.obs ? `seen on ${Math.round(det.ratio * 100)}% of ${plural(det.obs, d, `${d}s`)}` : null;
                                      const note = det.disagrees ? `EMIS history disagrees (${seen})` : unsure ? `EMIS history is unsure${seen ? ` (${seen})` : ''}` : null;
                                      const label = `${d} ${SLOT_LABELS[sl].toLowerCase()}: ${det.on ? 'working' : 'not working'}${note ? `. ${note}` : ''}`;
                                      return (
                                        <button key={sl} type="button" disabled={!canEdit} aria-pressed={det.on} aria-label={`${c.name}, ${label}`} title={canEdit ? `${label}. Select to switch` : label}
                                          onClick={() => toggleSession(c, d, sl)}
                                          className="sl-m"
                                          style={{
                                            width: 28, height: 28, borderRadius: 7, fontSize: 12, fontWeight: 700, lineHeight: 1, padding: 0, cursor: canEdit ? 'pointer' : 'default',
                                            background: det.on ? 'var(--sl-seg-on-bg)' : 'transparent',
                                            color: det.on ? 'var(--sl-seg-on-fg)' : 'var(--g-text-mid)',
                                            border: unsure ? '2px dashed var(--sl-tight)' : `1px solid ${det.on ? 'transparent' : 'var(--sl-btn-bd)'}`,
                                          }}>{sl}</button>
                                      );
                                    })}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="sl-r sl-d" style={{ gap: 16, flexWrap: 'wrap', fontSize: 13, padding: '12px 20px 16px', borderTop: '1px solid var(--sl-line)' }}>
                <span className="sl-r" style={{ gap: 6 }}><span className="sl-chip sl-chip-ok" style={{ fontSize: 12, fontWeight: 600 }}>In</span>Working day</span>
                <span className="sl-r" style={{ gap: 6 }}><span className="sl-chip sl-chip-mute" style={{ fontSize: 12, fontWeight: 600 }}>Off</span>Day off</span>
                {hasEmis ? (
                  <>
                    <span className="sl-r" style={{ gap: 6 }}><span className="sl-m" aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 5, fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--sl-seg-on-bg)', color: 'var(--sl-seg-on-fg)' }}>M</span>Morning, afternoon or evening session worked</span>
                    <span className="sl-r" style={{ gap: 6 }}><span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 5, border: '2px dashed var(--sl-tight)', boxSizing: 'border-box' }} />Dashed: the EMIS history disagrees or is unsure. Check these first.</span>
                  </>
                ) : <span>Sessions appear under each working day once an EMIS appointment report has been uploaded on Today.</span>}
              </div>
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}
