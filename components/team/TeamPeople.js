'use client';
// Team, People: who is on the team, when they work, and what is about to
// change.
//
// The page opens on a plain list: one row a person, their site, the shape
// of their week, their status today and whether they have a login. That is
// drawn from the dashboard payload, so it is there at once. Editing needs
// the full clinician rows, which this reads itself (the same three queries
// the Practice page ran on the server; row-level security decides what
// comes back). Three ways in to editing, all the components that were here
// before:
//   - a row opens that person's details panel
//   - "Working days" opens the working-days grid
//   - "Edit the team" swaps the list for the editable table (bulk edits,
//     quick role setup, search, people who have left)

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { CLINICIAN_COLUMNS, adaptClinicianRow, patternsByClinician } from '@/lib/clinician-rows';
import { toLocalIso } from '@/lib/data';
import { getSiteColour } from '@/lib/huddle';
import QuickSetupTable from '@/app/v4/practice/[id]/QuickSetupTable';
import ClinicianDetailsPanel from '@/app/v4/practice/[id]/ClinicianDetailsPanel';
import WorkingDaysGrid from '@/app/v4/practice/[id]/WorkingDaysGrid';
import { PageTop, Panel, Stat, Sq, Chip, useShell } from '@/components/ui/slate';
import { weekOf, sessionsIn, usualSites, statusOf, changesComing, sortPeople, fmtDay, sessionsNow, ADD_PERSON_FLAG } from './people-view';
import { plural } from './parts';

const asList = (x) => (Array.isArray(x) ? x : Object.values(x || {}));
const siteInk = (colour) => `color-mix(in srgb, ${colour} 70%, var(--g-text-max))`;
const initialsOf = (c) => c.initials || String(c.name || '?').replace(/^(dr|mr|mrs|ms|miss|mx|prof)\.?\s+/i, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const displayName = (c) => (c.title && !String(c.name || '').toLowerCase().startsWith(String(c.title).toLowerCase()) ? `${c.title} ${c.name}` : c.name);

// Five days across, morning above afternoon.
function PatternBlocks({ week, colour }) {
  const lit = colour || 'var(--accent-2)';
  const eve = week.reduce((n, d) => n + (d.eve === 'in' ? 1 : d.eve === 'half' ? 0.5 : 0), 0);
  return (
    <span className="sl-r" style={{ gap: 6 }}>
      <span aria-hidden="true" style={{ display: 'inline-grid', gridTemplateColumns: 'repeat(5, 16px)', gridTemplateRows: '9px 9px', gridAutoFlow: 'column', gap: 3 }}>
        {week.flatMap((d, i) => ['am', 'pm'].map((k) => (
          <span key={`${i}${k}`} style={{ borderRadius: 2, background: d[k] === 'off' ? 'var(--sl-track)' : lit, opacity: d[k] === 'half' ? 0.5 : 1 }} />
        )))}
      </span>
      {eve > 0 && <span className="sl-d" style={{ fontSize: 12, whiteSpace: 'nowrap' }} title={`${plural(eve, 'evening session', 'evening sessions')} a week`}>+{eve} eve</span>}
    </span>
  );
}

export default function TeamPeople({ data, practiceId: practiceIdProp, onChanged }) {
  const practiceId = practiceIdProp || data?._v4?.practiceId;
  const { navigate } = useShell();
  const [full, setFull] = useState({ status: 'loading' });
  const [reload, setReload] = useState(0);
  const [mode, setMode] = useState('list');          // 'list' | 'edit'
  const [editMounted, setEditMounted] = useState(false);
  const [panelId, setPanelId] = useState(null);
  const [gridOpen, setGridOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // The editable table reports its list on mount as well as on every edit.
  // Only the edits mean the rest of the dashboard is now behind.
  const reports = useRef(0);
  const unmountTimer = useRef(null);

  useEffect(() => {
    let alive = true;
    const supabase = createClient();
    if (!supabase || !practiceId) { setFull({ status: 'error', message: 'Could not reach the team list. Reload the page and try again.' }); return; }
    (async () => {
      try {
        const [{ data: rows, error }, { data: patterns, error: patternError }, { data: settingsRow }] = await Promise.all([
          supabase.from('clinicians').select(CLINICIAN_COLUMNS).eq('practice_id', practiceId).order('name', { ascending: true }),
          supabase.from('working_patterns').select('id, clinician_id, pattern, clinicians!inner(practice_id)').eq('clinicians.practice_id', practiceId).is('effective_to', null),
          supabase.from('practice_settings').select('room_allocation').eq('practice_id', practiceId).maybeSingle(),
        ]);
        if (!alive) return;
        if (error) { setFull({ status: 'error', message: `Failed to load the team: ${error.message}` }); return; }
        setFull({
          status: 'ready',
          clinicians: (rows || []).map(adaptClinicianRow),
          patterns: patternsByClinician(patterns),
          sites: settingsRow?.room_allocation?.sites || [],
          patternError: patternError ? `Working days could not be read: ${patternError.message}` : null,
        });
      } catch (e) {
        if (alive) setFull({ status: 'error', message: `Failed to load the team: ${e?.message || e}` });
      }
    })();
    return () => { alive = false; };
  }, [practiceId, reload]);
  useEffect(() => () => clearTimeout(unmountTimer.current), []);

  const ready = full.status === 'ready';
  const today = toLocalIso(new Date());
  const sites = useMemo(() => (ready && full.sites.length ? full.sites : data?.roomAllocation?.sites || data?.sites || []), [ready, full.sites, data?.roomAllocation?.sites, data?.sites]);

  // The list: the full rows once they are in, the payload's until then.
  const rows = useMemo(() => {
    const payload = asList(data?.clinicians);
    const byId = Object.fromEntries(payload.map((c) => [c.id, c]));
    const source = ready ? full.clinicians : payload;
    const siteOf = usualSites(data, source, sites);
    const absences = asList(data?.plannedAbsences);
    const events = data?.staffPlan?.events || [];
    const built = source.map((c) => {
      const week = weekOf(ready ? full.patterns[c.id]?.pattern : null, data?.sessionRotaDetail?.[c.id]);
      const site = siteOf[c.id] || null;
      return {
        ...c, site, week, sessions: sessionsIn(week),
        colour: site ? getSiteColour(site, sites) : null,
        st: statusOf(c, { windDown: byId[c.id]?.windDown || null, absences, events, today }),
      };
    });
    return sortPeople(built, sites);
  }, [data, ready, full.clinicians, full.patterns, sites, today]);

  const team = rows.filter((r) => r.status === 'active');
  const left = rows.filter((r) => r.status === 'left');
  const listed = rows.filter((r) => r.status !== 'left' || showAll);
  // The headline figure is the one Staff changes opens on, worked out here
  // from the rows on this page so it follows an edit straight away.
  const nowFig = useMemo(() => sessionsNow(rows, data?.staffPlan, today), [rows, data?.staffPlan, today]);
  const names = (list) => list.map((x) => x.name).join(', ');
  const sum = (list) => list.reduce((n, x) => n + x.n, 0);
  const figureNote = nowFig.less.length || nowFig.more.length
    ? [`${nowFig.patterns} in working patterns`,
      nowFig.less.length ? `${sum(nowFig.less)} not worked this month (${names(nowFig.less)})` : '',
      nowFig.more.length ? `${sum(nowFig.more)} added by changes this month (${names(nowFig.more)})` : ''].filter(Boolean).join(', ')
    : null;
  const longAway = team.filter((r) => r.st.away === 'long');
  const dayAway = team.filter((r) => r.st.away === 'day');
  const lost = longAway.reduce((n, r) => n + r.sessions, 0);
  const surname = (r) => String(r.name || '').trim().split(/\s+/).pop();

  const coming = useMemo(() => {
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    const planned = Object.fromEntries((data?.staffPlan?.plannedPeople || []).map((p) => [p.id, p]));
    return changesComing(data, {
      today,
      nameOf: (id) => (byId[id] ? displayName(byId[id]) : planned[id]?.name || 'Someone'),
      sessionsOf: (id) => byId[id]?.sessions || 0,
      siteOf: (id) => byId[id]?.site || '',
    });
  }, [data, rows, today]);

  const changed = useCallback(() => onChanged?.(), [onChanged]);
  const openEdit = () => { clearTimeout(unmountTimer.current); reports.current = 0; setEditMounted(true); setMode('edit'); };
  // The table saves a moment after the last keystroke, so it stays mounted
  // (out of sight) long enough to finish, then the list is read afresh.
  const closeEdit = () => {
    setMode('list');
    clearTimeout(unmountTimer.current);
    unmountTimer.current = setTimeout(() => { setEditMounted(false); setReload((n) => n + 1); }, 1500);
  };
  const addPerson = () => {
    try { sessionStorage.setItem(ADD_PERSON_FLAG, '1'); } catch { /* the page still opens; the dialog is one click away */ }
    navigate?.('staff-changes');
  };

  const panelClinician = panelId && ready ? full.clinicians.find((c) => c.id === panelId) : null;
  const editing = mode === 'edit';

  return (
    <div>
      <PageTop
        headline={`Team. ${plural(team.length, 'person', 'people')}, ${plural(nowFig.now, 'session', 'sessions')} a week now.`}
        sub={figureNote || 'Who works when, and what is about to change'}
        actions={<>
          <button type="button" className="sl-btn" disabled={!ready} aria-pressed={editing} onClick={editing ? closeEdit : openEdit} title="Edit names, roles, initials, status and the buddy and Who is in switches for everyone at once">{editing ? 'Back to the list' : 'Edit the team'}</button>
          <button type="button" className="sl-btn sl-btn-primary" onClick={addPerson} title="Opens Staff changes, where someone who is due to join is planned with a start date and sessions">Plan a new starter</button>
        </>}
      />

      {full.status === 'error' && (
        <div role="alert" className="sl-panel" style={{ padding: '12px 16px', marginBottom: 14, borderColor: 'var(--sl-short)', color: 'var(--sl-short-fg)', fontSize: 14 }}>
          {full.message} The list below is the last one the dashboard loaded; editing is switched off until this is fixed.
        </div>
      )}
      {ready && full.patternError && (
        <div role="alert" className="sl-panel" style={{ padding: '12px 16px', marginBottom: 14, borderColor: 'var(--sl-tight)', color: 'var(--sl-tight-fg)', fontSize: 14 }}>{full.patternError}</div>
      )}

      {editMounted && (
        <Panel title="Edit the team" className="mb-4" style={{ display: editing ? undefined : 'none', overflow: 'visible' }}
          right={<button type="button" className="sl-btn sl-btn-sm" onClick={closeEdit}>Done</button>}>
          <div style={{ padding: '14px 20px 18px' }}>
            <QuickSetupTable
              practiceId={practiceId}
              initialClinicians={full.clinicians}
              initialPatterns={full.patterns}
              sites={full.sites}
              onCliniciansChange={(list) => {
                reports.current += 1;
                if (reports.current > 1) { changed(); setFull((s) => (s.status === 'ready' ? { ...s, clinicians: list } : s)); }
              }}
            />
          </div>
        </Panel>
      )}

      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 2.2fr) minmax(300px, 1fr)', alignItems: 'stretch', display: editing ? 'none' : undefined }}>
        <Panel title="People" right={<>
          <span>Pattern shows Monday to Friday, morning above afternoon</span>
          <button type="button" className="sl-btn sl-btn-sm" disabled={!ready} onClick={() => setGridOpen(true)} title={ready ? 'Set the morning, afternoon and evening sessions each person works' : 'Still loading the team'}>Working days</button>
        </>}>
          <div style={{ padding: '4px 20px 8px', overflowX: 'auto', position: 'relative' }}>
            <table className="sl-table" style={{ minWidth: 660 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: '33%' }}>Person</th>
                  <th scope="col" style={{ width: '13%' }}>Site</th>
                  <th scope="col" style={{ width: '16%' }}>Pattern</th>
                  <th scope="col" style={{ width: '9%' }}>Sessions</th>
                  <th scope="col" style={{ width: '19%' }}>Status</th>
                  <th scope="col" style={{ width: '10%' }}>Login</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((r) => {
                  const dim = r.status !== 'active';
                  return (
                    <tr key={r.id} onClick={ready ? () => setPanelId(r.id) : undefined} style={{ cursor: ready ? 'pointer' : 'default', opacity: dim ? 0.6 : 1 }}>
                      <th scope="row" style={{ padding: '8px 12px 8px 0' }}>
                        <span className="sl-r">
                          <Sq colour={r.colour} size={32}>{initialsOf(r)}</Sq>
                          <span style={{ lineHeight: 1.25, minWidth: 0 }}>
                            <button type="button" disabled={!ready} onClick={(e) => { e.stopPropagation(); setPanelId(r.id); }}
                              title={ready ? 'Open details: aliases, buddies, rooms and notes' : undefined}
                              style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, color: 'var(--g-text-max)', cursor: ready ? 'pointer' : 'default', textAlign: 'left' }}>
                              {displayName(r)}
                            </button>
                            <br /><span className="sl-d" style={{ fontSize: 12 }}>{r.role || 'No role set'}</span>
                          </span>
                        </span>
                      </th>
                      <td style={{ padding: '8px 12px 8px 0', color: r.colour ? siteInk(r.colour) : 'var(--g-text-mid)' }} title={r.site ? undefined : 'Not in the EMIS report, so no usual site is known'}>{r.site || '–'}</td>
                      <td style={{ padding: '8px 12px 8px 0' }}>
                        <PatternBlocks week={r.week} colour={r.colour} />
                        <span className="sr-only">{plural(r.sessions, 'session', 'sessions')}</span>
                      </td>
                      <td className="sl-m" style={{ padding: '8px 12px 8px 0' }}>{r.sessions}</td>
                      <td style={{ padding: '8px 12px 8px 0' }}><Chip tone={r.st.tone} title={r.st.title}>{r.st.label}</Chip></td>
                      <td className="sl-d" style={{ padding: '8px 0' }}>{r.linkedUserId ? 'Linked' : 'No login'}</td>
                    </tr>
                  );
                })}
                {listed.length === 0 && (
                  <tr><td colSpan={6} className="sl-d" style={{ padding: '32px 0', textAlign: 'center' }}>
                    {full.status === 'loading' ? 'Loading the team…' : 'Nobody on the team yet. People arrive with the first EMIS report upload on Today.'}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="sl-sb sl-d" style={{ padding: '10px 20px', borderTop: '1px solid var(--sl-line)', fontSize: 13, flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 320px', lineHeight: 1.5 }}>
              {ready ? 'Choose a person to edit their details.' : full.status === 'loading' ? 'Loading the details for editing…' : 'Editing is unavailable.'} Sessions count the working days set for each person.
              <br />New clinicians join this list with the next EMIS report upload on Today. Someone who is due to start is planned on Staff changes.
            </span>
            {left.length > 0 && (
              <button type="button" className="sl-link" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)}>{showAll ? 'Hide' : 'Show'} {plural(left.length, 'person', 'people')} who left</button>
            )}
          </div>
        </Panel>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <div className="sl-panel" style={{ padding: 14 }}>
            <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <Stat label="Working now" value={`${team.length - longAway.length - dayAway.length} of ${team.length}`}
                sub={longAway.length || dayAway.length
                  ? [longAway.length ? `${longAway.length} away long term` : '', dayAway.length ? `${dayAway.length} away today` : ''].filter(Boolean).join(', ')
                  : 'Nobody is away'} />
              <Stat label="Away long term" value={`${lost} a week`} tone={lost > 0 ? 'tight' : null}
                sub={longAway.length ? longAway.map(surname).join(', ') : 'Nobody'}
                title="The weekly sessions of everyone on long-term absence or whose results are still being covered after leaving" />
            </div>
          </div>

          <Panel title="Changes coming" style={{ flex: 1, display: 'flex', flexDirection: 'column' }} right={<button type="button" className="sl-link" onClick={() => navigate?.('staff-changes')}>Staff changes</button>}>
            <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
              {coming.slice(0, 6).map((c) => (
                <div key={c.key} className="sl-in" style={{ padding: '10px 12px', lineHeight: 1.4 }}>
                  <span className="sl-m" style={{ fontSize: 12, color: 'var(--sl-tight-fg)', textTransform: 'uppercase' }}>{fmtDay(c.date)}</span><br />
                  <b style={{ color: 'var(--g-text-max)' }}>{c.title}</b>
                  {c.sub && <><br /><span className="sl-d" style={{ fontSize: 13 }}>{c.sub}</span></>}
                </div>
              ))}
              {coming.length > 6 && <span className="sl-d" style={{ fontSize: 13 }}>And {coming.length - 6} more on Staff changes.</span>}
              {coming.length === 0 && <span className="sl-d" style={{ fontSize: 14, padding: '8px 0' }}>Nothing is recorded as changing. Joins, leavers and changes to sessions are added on Staff changes.</span>}
            </div>
            <div className="sl-d" style={{ padding: '12px 16px', borderTop: '1px solid var(--sl-line)', fontSize: 13, lineHeight: 1.5 }}>
              Day-to-day absence is marked on <button type="button" className="sl-link" onClick={() => navigate?.('buddy-cover')}>Buddy cover</button>. Changes made here feed it.
            </div>
          </Panel>
        </div>
      </div>

      {panelClinician && (
        <ClinicianDetailsPanel
          clinician={panelClinician}
          allClinicians={full.clinicians}
          workingPattern={full.patterns[panelClinician.id] || null}
          sites={full.sites}
          practiceId={practiceId}
          onClose={() => setPanelId(null)}
          onPatch={(next) => { setFull((s) => (s.status === 'ready' ? { ...s, clinicians: s.clinicians.map((x) => (x.id === next.id ? { ...x, ...next } : x)) } : s)); changed(); }}
          onOpenWorkingGrid={() => setGridOpen(true)}
        />
      )}
      {gridOpen && ready && (
        <WorkingDaysGrid
          practiceId={practiceId}
          clinicians={full.clinicians}
          initialPatterns={full.patterns}
          onClose={() => { setGridOpen(false); setReload((n) => n + 1); changed(); }}
        />
      )}
    </div>
  );
}
