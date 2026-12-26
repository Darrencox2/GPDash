'use client';
// Team, People: who is on the team, their working days, status and login.
//
// This is the clinician table that used to live under Practice settings.
// It moved because it is not configuration - it is the team, and it sits
// beside the two other pages about the same people (Staff changes and the
// Planner). The table and the working-days grid are the same components;
// only where they are reached from has changed.
//
// The dashboard payload carries clinicians in a lighter shape than the
// table edits, so this reads the full rows itself, the same three queries
// the Practice page ran on the server. Row-level security decides what
// comes back, exactly as it did there.

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { CLINICIAN_COLUMNS, adaptClinicianRow, patternsByClinician } from '@/lib/clinician-rows';
import QuickSetupTable from '@/app/v4/practice/[id]/QuickSetupTable';

export default function TeamPeople({ data, practiceId: practiceIdProp, onChanged }) {
  const practiceId = practiceIdProp || data?._v4?.practiceId;
  const [state, setState] = useState({ status: 'loading' });
  // The table reports its list on mount as well as on every edit. Only the
  // edits mean the rest of the dashboard is now behind.
  const reports = useRef(0);

  useEffect(() => {
    let alive = true;
    const supabase = createClient();
    if (!supabase || !practiceId) { setState({ status: 'error', message: 'Could not reach the team list. Reload the page and try again.' }); return; }
    (async () => {
      const [{ data: rows, error }, { data: patterns }, { data: settingsRow }] = await Promise.all([
        supabase.from('clinicians').select(CLINICIAN_COLUMNS).eq('practice_id', practiceId).order('name', { ascending: true }),
        supabase.from('working_patterns').select('id, clinician_id, pattern, clinicians!inner(practice_id)').eq('clinicians.practice_id', practiceId).is('effective_to', null),
        supabase.from('practice_settings').select('room_allocation').eq('practice_id', practiceId).maybeSingle(),
      ]);
      if (!alive) return;
      if (error) { setState({ status: 'error', message: `Failed to load the team: ${error.message}` }); return; }
      setState({
        status: 'ready',
        clinicians: (rows || []).map(adaptClinicianRow),
        patterns: patternsByClinician(patterns),
        sites: settingsRow?.room_allocation?.sites || [],
      });
    })();
    return () => { alive = false; };
  }, [practiceId]);

  return (
    <div>
      <div className="mb-4">
        <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: 22, fontWeight: 600, color: 'var(--g-text-hi)', marginBottom: 6 }}>People</h1>
        <p style={{ fontSize: 13, color: 'var(--g-text-mid)', lineHeight: 1.5, margin: 0 }}>
          Everyone on the team: role, initials, sessions, working days and status. Saves automatically as you go. Day-to-day absence is marked on Buddy cover.
        </p>
      </div>
      {state.status === 'loading' && <div className="text-sm py-12 text-center" style={{ color: 'var(--g-text-mid)' }}>Loading the team…</div>}
      {state.status === 'error' && (
        <div role="alert" style={{ padding: 16, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 'var(--r-md)', color: 'var(--c-red)', fontSize: 13 }}>{state.message}</div>
      )}
      {state.status === 'ready' && (
        <QuickSetupTable
          practiceId={practiceId}
          initialClinicians={state.clinicians}
          initialPatterns={state.patterns}
          sites={state.sites}
          onCliniciansChange={() => { reports.current += 1; if (reports.current > 1) onChanged?.(); }}
        />
      )}
    </div>
  );
}
