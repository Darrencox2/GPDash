// SettingsBody — everything Practice settings draws inside the app shell:
// the top row, the settings menu, and the panels of each setting.
//
// It takes plain data (page.js loads it) and has no hooks, so page.js
// renders it on the server and the screenshot harness can render it with
// fixture data. PracticeTabs picks which setting's panels are shown.

import PracticeTabs from './PracticeTabs';
import PageSettingsIndex from './PageSettingsIndex';
import SavedStamp from './SavedStamp';
import SlotFiltersEditor from './SlotFiltersEditor';
import PracticeSetupForm from './setup/PracticeSetupForm';
import InviteForm from './InviteForm';
import UsersTab from './UsersTab';
import PendingInvitesCard from './PendingInvitesCard';
import JoinRequestsCard from './JoinRequestsCard';
import BulkInviteButton from './BulkInviteButton';
import TransferOwnershipButton from './TransferOwnershipButton';
import MembershipChangesCard from './MembershipChangesCard';
import EmisReportCard from '@/components/EmisReportCard';
import DeletePracticeButton from './DeletePracticeButton';
import DemandUpload from './DemandUpload';
import IngestTokens from './IngestTokens';
import RecentAccuracyCard from './RecentAccuracyCard';
import BuddyCoverSettings from './BuddyCoverSettings';
import TeamNetUrlEditor from './TeamNetUrlEditor';
import DataCleanupActions from './DataCleanupActions';
import CapacityTargetsEditor from './CapacityTargetsEditor';
import AuditLogView from './AuditLogView';

export default function SettingsBody({
  practice, fullPractice, userId, myMembership, isPlatformAdmin, canManage,
  members, invites, joinRequests,
  demandSettings, buddySettings, huddleSettings, teamnetUrl, lastSyncTime, historySummary,
  sectionStatuses,
}) {
  const practiceId = practice.id;
  const isOwner = myMembership?.role === 'owner' || isPlatformAdmin;
  const canAssignLeadership = ['owner', 'partner', 'practice_manager'].includes(myMembership?.role) || isPlatformAdmin;
  const role = myMembership?.role || (isPlatformAdmin ? 'platform admin' : 'guest');

  // Whether a part of setup is finished, said at the top of that setting.
  // Same keys as the dashboard's completeness strip so the two agree.
  const statusFor = (key) => (sectionStatuses?.[key] ? <StatusNote status={sectionStatuses[key]} /> : null);

  // One entry per item in the settings menu; PracticeTabs shows the chosen one.
  const tabContent = {
    details: (
      <>
        {statusFor('details')}
        <PracticeSetupForm
          practiceId={practiceId}
          practiceSlug={practice.slug}
          initial={{
            name: fullPractice?.name || '',
            odsCode: fullPractice?.ods_code || '',
            postcode: fullPractice?.postcode || '',
            listSize: fullPractice?.list_size || '',
            region: fullPractice?.region || '',
            setupCompletedAt: fullPractice?.setup_completed_at,
          }}
        />
        {canManage && (
          <section className="sl-panel">
            <div className="sl-head">
              <span style={{ lineHeight: 1.3 }}>
                <h3 className="sl-title">Replay the setup wizard</h3>
                <span className="sl-d" style={{ fontSize: 13 }}>Nothing gets reset</span>
              </span>
              <a className="sl-btn" href={`/v4/onboarding/setup/${practiceId}`}>Open wizard</a>
            </div>
            <p className="sl-d" style={{ margin: 0, padding: '14px 20px 18px', lineHeight: 1.55, maxWidth: 720 }}>
              Step through the original onboarding flow again. Useful for adding TeamNet sync,
              re-uploading demand data, or just reviewing what is configured.
            </p>
          </section>
        )}
      </>
    ),
    users: (
      <>
        {statusFor('team')}
        <UsersTab
          members={members}
          invites={invites}
          practiceId={practiceId}
          practiceName={practice?.name || 'this practice'}
          canManage={canManage}
          myMembership={myMembership}
          myUserId={userId}
          isPlatformAdmin={isPlatformAdmin}
          InviteForm={
            <InviteForm
              practiceId={practiceId}
              canMakeOwner={isOwner}
              canAssignLeadership={canAssignLeadership}
            />
          }
          bulkInviteButton={
            canManage ? (
              <BulkInviteButton
                practiceId={practiceId}
                canMakeOwner={isOwner}
                canAssignLeadership={canAssignLeadership}
              />
            ) : null
          }
          pendingInviteList={
            <>
              <JoinRequestsCard requests={joinRequests} canManage={canManage} />
              <PendingInvitesCard invites={invites} canManage={canManage} />
            </>
          }
          transferOwnershipButton={
            /* Owner-only (or platform admin acting on owner's behalf). The
               RPC enforces this regardless. */
            isOwner ? (
              <TransferOwnershipButton
                practiceId={practiceId}
                practiceName={practice?.name || 'this practice'}
                members={members}
                myUserId={userId}
              />
            ) : null
          }
          membershipChangesCard={
            <MembershipChangesCard practiceId={practiceId} />
          }
          helpfulFooter={
            <p className="sl-d" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              Looking to link your account to a clinician record? That lives in
              Sidebar → My account.
            </p>
          }
        />
      </>
    ),
    rooms: canManage ? <PageSettingsIndex practiceSlug={practice.slug} only="rooms" /> : null,
    resources: (
      <>
        {statusFor('teamnet')}
        <Card title="TeamNet calendar sync">
          <TeamNetUrlEditor
            practiceId={practiceId}
            initialUrl={teamnetUrl}
            lastSyncTime={lastSyncTime}
          />
        </Card>
        <Card title="EMIS appointment report">
          <EmisReportCard variant="inline" />
        </Card>
      </>
    ),
    'buddy-cover': (
      <BuddyCoverSettings
        practiceId={practiceId}
        practiceSlug={practice.slug}
        initialSettings={buddySettings}
        initialPublic={!!practice.buddy_cover_public}
      />
    ),
    'slot-filters': canManage ? (
      <SlotFiltersEditor
        practiceId={practiceId}
        practiceSlug={practice.slug}
        initialHuddleSettings={huddleSettings}
      />
    ) : null,
    demand: (
      <>
        {statusFor('demand')}
        <DemandPanels
          practiceId={practiceId}
          demandSettings={demandSettings}
          huddleSettings={huddleSettings}
          history={historySummary}
          canManage={canManage}
          listSize={practice?.list_size || null}
        />
      </>
    ),
    minimums: canManage ? <PageSettingsIndex practiceSlug={practice.slug} only="minimums" /> : null,
    'ward-rounds': canManage ? <PageSettingsIndex practiceSlug={practice.slug} only="ward-rounds" /> : null,
    'locum-rates': canManage ? <PageSettingsIndex practiceSlug={practice.slug} only="locum-rates" /> : null,
    activity: canManage ? (
      <Card title="Audit log">
        <p className="sl-d" style={{ margin: '0 0 14px', lineHeight: 1.55 }}>
          Recent activity in this practice: clinician edits, CSV uploads,
          settings changes, user invites, and so on. Filter by category, click
          "show details" on any row for the full payload.
        </p>
        <AuditLogView practiceId={practiceId} />
      </Card>
    ) : null,
    danger: isPlatformAdmin ? (
      <>
        <Card title="Data cleanup">
          <DataCleanupActions practiceId={practiceId} />
        </Card>
        <section className="sl-panel" style={{ borderColor: 'var(--sl-short)' }}>
          <div className="sl-head">
            <h3 className="sl-title" style={{ color: 'var(--sl-short-fg)' }}>Delete this practice</h3>
          </div>
          <div style={{ padding: '14px 20px 18px' }}>
            <p style={{ margin: '0 0 16px', lineHeight: 1.55, maxWidth: 720 }}>
              Permanently delete this practice and all of its data: clinicians, rota notes,
              absences, buddy assignments, demand history, settings, members, and invites.
              Only visible to platform admins. <strong>There is no undo.</strong>
            </p>
            <DeletePracticeButton practiceId={practiceId} practiceName={practice.name} />
          </div>
        </section>
      </>
    ) : null,
  };

  return (
    <div className="sl-page">
      {/* Top row: what this page is, whose it is, and the way back */}
      <header className="flex items-center justify-between gap-x-5 gap-y-3 flex-wrap mb-4">
        <div className="min-w-0" style={{ flex: '1 1 320px' }}>
          <h1 className="sl-h" style={{ fontSize: 26, fontWeight: 500, letterSpacing: '-0.01em', lineHeight: 1.15, color: 'var(--g-text-max)', margin: 0 }}>
            Practice settings
          </h1>
          <p className="sl-d" style={{ fontSize: 14, margin: '3px 0 0', lineHeight: 1.4 }}>
            {practice.name}
            {practice.ods_code && <> · ODS <span className="sl-m">{practice.ods_code}</span></>}
            {practice.region && <> · {practice.region}</>}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <SavedStamp />
          <span className="sl-chip sl-chip-ok" title="Your role in this practice">You: {role.replace(/_/g, ' ')}</span>
          <a className="sl-btn" href={`/p/${practice.slug || practiceId}`}>Back to Today</a>
        </div>
      </header>

      <PracticeTabs canManage={canManage} isPlatformAdmin={isPlatformAdmin} sectionStatuses={sectionStatuses}>
        {tabContent}
      </PracticeTabs>
    </div>
  );
}

// ─── Pieces ───────────────────────────────────────────────────────

// Setup status for one setting: done, or what is still to do.
function StatusNote({ status }) {
  const done = !!status.complete;
  return (
    <div role="status" aria-label={done ? `${status.label || 'Section'} complete` : `${status.label || 'Section'} needs attention`}
      className="sl-r" style={{ flexWrap: 'wrap', gap: 8 }}>
      <span className={`sl-chip ${done ? 'sl-chip-ok' : 'sl-chip-tight'}`}>{done ? 'Set up' : 'To do'}</span>
      {status.hint && <span style={{ fontSize: 13, color: done ? 'var(--sl-ok-fg)' : 'var(--sl-tight-fg)' }}>{status.hint}</span>}
    </div>
  );
}

function DemandPanels({ practiceId, demandSettings, huddleSettings, history, canManage, listSize }) {
  if (!canManage) {
    return <Card title="Demand model"><p className="sl-d" style={{ margin: 0 }}>Admin-only.</p></Card>;
  }
  return (
    <>
      <CapacityTargetsEditor
        practiceId={practiceId}
        initialHuddleSettings={huddleSettings}
      />

      <Card title="Demand history upload">
        <p style={{ margin: '0 0 14px', lineHeight: 1.55 }}>
          Upload your historical demand data to calibrate the prediction model to your
          practice. We accept the AskMyGP <em>"Crosstab — Demand data"</em> CSV export.
          Re-upload anytime to recalibrate.
        </p>
        <DemandUpload
          practiceId={practiceId}
          demandSettings={demandSettings}
          history={history}
          listSize={listSize}
        />
        {demandSettings?.lastCalibratedAt && (
          <div className="sl-d" style={{ marginTop: 14, fontSize: 13, borderTop: '1px solid var(--sl-line)', paddingTop: 12 }}>
            Last calibrated{' '}
            {new Date(demandSettings.lastCalibratedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
            {' · '}
            {demandSettings.sampleSize} weekday data points
            {demandSettings.spanDays && <>, {demandSettings.spanDays} days span</>}
          </div>
        )}
        {demandSettings?.source === 'nhs_oc_baseline' && (
          <div className="sl-in" style={{ marginTop: 14, padding: '10px 14px', fontSize: 13, color: 'var(--g-text-soft)', lineHeight: 1.5 }}>
            Currently seeded from NHS England data ({demandSettings.sourceMonth?.slice(0, 7)}).
            Upload your own AskMyGP history above to refine the model with your real numbers.
          </div>
        )}
      </Card>

      <Card title="Recent accuracy">
        <RecentAccuracyCard
          practiceId={practiceId}
          demandSettings={demandSettings}
          schoolHolidayRanges={demandSettings?.schoolHolidayRanges}
          listSize={listSize}
          days={60}
        />
        <IngestTokens practiceId={practiceId} />
      </Card>
    </>
  );
}

function Card({ title, children }) {
  return (
    <section className="sl-panel">
      <div className="sl-head"><h3 className="sl-title">{title}</h3></div>
      <div style={{ padding: '14px 20px 18px' }}>{children}</div>
    </section>
  );
}
