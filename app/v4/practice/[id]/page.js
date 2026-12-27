// /v4/practice/[id] — Practice settings.
//
// This file signs the visitor in, loads everything the settings need in
// one batch and checks they may be here. The page itself (the top row, the
// settings menu and each setting's panels) is drawn by SettingsBody.
//
// The chosen setting is held in the URL (?tab=X) for refresh + bookmark
// safety.

import { redirect, notFound } from 'next/navigation';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { resolvePracticeIdentifier } from '@/lib/v4-data';
import DashboardShell from '@/components/DashboardShell';
import SettingsBody from './SettingsBody';
import { getSectionStatuses, countCliniciansNeedingAttention } from '@/lib/setup-status';

export const dynamic = 'force-dynamic';

export default async function PracticeAdminPage({ params, searchParams }) {
  const { id: identifier } = await params;
  const query = (await searchParams) || {};

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  if (!supabase) return <div className="p-8 text-hi">Configuration error.</div>;

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/v4/login');

  const practice = await resolvePracticeIdentifier(supabase, identifier);
  if (!practice) notFound();
  const practiceId = practice.id;

  if (identifier !== practice.slug) {
    redirect(`/v4/practice/${practice.slug}`);
  }

  // The clinician table moved to Team, People on the dashboard. Old links
  // to this tab (emails, the setup strip, bookmarks) land there instead.
  if (query.tab === 'clinicians') {
    redirect(`/p/${practice.slug}?section=team-people${query.grid === 'open' ? '&grid=open' : ''}`);
  }

  // ─── All practice-page queries in one parallel batch ────────────────
  // Previously this page did 5+ sequential queries (myMembership,
  // myProfile, fullPractice, members, invites, then a Promise.all for
  // settings/history, then another for clinicians/counts). Each round
  // trip to Supabase from Vercel is ~50-150ms; compounding them serially
  // added 400-700ms to every navigation to /v4/practice.
  //
  // Now everything that doesn't depend on user.id+practiceId (which we
  // have above) goes into a single Promise.all. The auth/role gate that
  // used to sit between query rounds is moved to AFTER all queries
  // resolve — we just gate the rendered content rather than the queries.
  const [
    { data: myMembership },
    { data: myProfile },
    { data: fullPractice },
    { data: members },
    { data: invites },
    { data: settingsRow },
    { data: historySummary },
    { data: clinicianRows },
    { count: demandHistoryCount },
    { count: memberCount },
    { data: joinRequests },
  ] = await Promise.all([
    supabase.from('practice_users').select('role').eq('practice_id', practiceId).eq('user_id', user.id).maybeSingle(),
    supabase.from('profiles').select('is_platform_admin').eq('id', user.id).maybeSingle(),
    supabase.from('practices').select('id, name, slug, ods_code, postcode, list_size, online_consult_tool, region, setup_completed_at, buddy_cover_public').eq('id', practiceId).maybeSingle(),
    supabase.rpc('list_practice_members', { target_practice_id: practiceId }),
    supabase.from('practice_invites').select('id, email, role, invited_at, expires_at, email_status, email_sent_at, email_error').eq('practice_id', practiceId).is('accepted_at', null).is('revoked_at', null).order('invited_at', { ascending: false }),
    supabase.from('practice_settings').select('demand_settings, buddy_settings, huddle_settings, teamnet_url, extras').eq('practice_id', practiceId).maybeSingle(),
    supabase.from('demand_history_summary').select('source, row_count, earliest_date, latest_date, last_uploaded_at').eq('practice_id', practiceId),
    supabase.from('clinicians').select('initials, role, status').eq('practice_id', practiceId),
    supabase.from('demand_history').select('practice_id', { count: 'exact', head: true }).eq('practice_id', practiceId),
    supabase.from('practice_users').select('user_id', { count: 'exact', head: true }).eq('practice_id', practiceId),
    supabase.from('practice_join_requests').select('id, email, name, message, requested_at').eq('practice_id', practiceId).eq('status', 'pending').order('requested_at', { ascending: true }),
  ]);

  const isPlatformAdmin = !!myProfile?.is_platform_admin;
  const isAdminOrOwner = ['owner', 'partner', 'practice_manager', 'admin'].includes(myMembership?.role);
  if (!isAdminOrOwner && !isPlatformAdmin) {
    if (myMembership) {
      redirect(`/p/${practice.slug || practiceId}`);
    } else {
      notFound();
    }
  }

  const demandSettings = settingsRow?.demand_settings || null;
  const buddySettings = settingsRow?.buddy_settings || {};
  const huddleSettings = settingsRow?.huddle_settings || {};
  const teamnetUrl = settingsRow?.teamnet_url || '';
  const lastSyncTime = settingsRow?.extras?.lastTeamnetSync || null;

  const canManage = isAdminOrOwner || isPlatformAdmin;

  const sectionStatuses = getSectionStatuses({
    practice: fullPractice,
    clinicianCount: (clinicianRows || []).length,
    clinicianNeedsAttentionCount: countCliniciansNeedingAttention(clinicianRows || []),
    teamnetUrl,
    demandHistoryCount: demandHistoryCount || 0,
    memberCount: memberCount || 1,
  });

  const shellData = {
    _v4: {
      practiceSlug: practice.slug,
      practiceName: practice.name,
      myRole: isPlatformAdmin ? 'owner' : (myMembership?.role || null),
      isPlatformAdmin,
    },
  };

  return (
    <DashboardShell shellData={shellData} activeSection="practice-settings">
      <SettingsBody
        practice={practice}
        fullPractice={fullPractice}
        userId={user.id}
        myMembership={myMembership}
        isPlatformAdmin={isPlatformAdmin}
        canManage={canManage}
        members={members || []}
        invites={invites || []}
        joinRequests={joinRequests || []}
        demandSettings={demandSettings}
        buddySettings={buddySettings}
        huddleSettings={huddleSettings}
        teamnetUrl={teamnetUrl}
        lastSyncTime={lastSyncTime}
        historySummary={historySummary || []}
        sectionStatuses={sectionStatuses}
        spendRates={settingsRow?.extras?.spendRates || null}
      />
    </DashboardShell>
  );
}
