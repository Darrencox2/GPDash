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
import { roleLabel } from './roles';

// Plain values cannot cross from a client module (parts.js) into this
// server-rendered one, so the two shared measures are repeated here.
const PAD = { padding: '14px 20px 18px' };
const PROSE = { margin: 0, lineHeight: 1.55, maxWidth: '70ch' };

export default function SettingsBody({
  practice, fullPractice, userId, myMembership, isPlatformAdmin, canManage,
  members, invites, joinRequests,
  demandSettings, buddySettings, huddleSettings, teamnetUrl, lastSyncTime, historySummary,
  sectionStatuses, spendRates = null,
}) {
  const practiceId = practice.id;
  const isOwner = myMembership?.role === 'owner' || isPlatformAdmin;
  const canAssignLeadership = ['owner', 'partner', 'practice_manager'].includes(myMembership?.role) || isPlatformAdmin;
  const role = myMembership?.role ? roleLabel(myMembership.role) : (isPlatformAdmin ? 'Platform admin' : 'Guest');
  // The database lets only an admin member of the practice change its
  // settings row. A platform admin who is not one can open this page and
  // read it, so the editors that write that row are told.
  const canEdit = ['owner', 'partner', 'practice_manager', 'admin'].includes(myMembership?.role);
  const pageLinks = { practiceSlug: practice.slug, huddleSettings, spendRates };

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
            <div className="sl-head" style={{ borderBottom: 0 }}>
              <span style={{ lineHeight: 1.4, flex: '1 1 300px', minWidth: 0 }}>
                <h3 className="sl-title">Setup wizard</h3>
                <span className="sl-d" style={{ fontSize: 13, display: 'block', maxWidth: '70ch' }}>
                  Go through the first-time setup steps again, for example to add the TeamNet calendar or upload demand history. Nothing is reset.
                </span>
              </span>
              <a className="sl-btn" href={`/v4/onboarding/setup/${practiceId}`}>Open the wizard</a>
            </div>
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
              To link your own account to a clinician record, go to{' '}
              <a className="sl-link" href={`/p/${practice.slug || practiceId}?section=account`}>My account</a>.
            </p>
          }
        />
      </>
    ),
    rooms: canManage ? <PageSettingsIndex {...pageLinks} only="rooms" /> : null,
    resources: (
      <>
        {statusFor('teamnet')}
        <Card title="TeamNet calendar">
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
        canEdit={canEdit}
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
          canEdit={canEdit}
          listSize={practice?.list_size || null}
        />
      </>
    ),
    minimums: canManage ? <PageSettingsIndex {...pageLinks} only="minimums" /> : null,
    'ward-rounds': canManage ? <PageSettingsIndex {...pageLinks} only="ward-rounds" /> : null,
    'locum-rates': canManage ? <PageSettingsIndex {...pageLinks} only="locum-rates" /> : null,
    activity: canManage ? (
      <Card title="Recent activity">
        <AuditLogView practiceId={practiceId} />
      </Card>
    ) : null,
    danger: isPlatformAdmin ? (
      <>
        <section className="sl-panel" style={{ borderColor: 'var(--sl-short)' }}>
          <div className="sl-head">
            <span style={{ lineHeight: 1.3 }}>
              <h3 className="sl-title">Clear stored data</h3>
              <span className="sl-d" style={{ fontSize: 13 }}>One kind of data at a time. The practice, its team and its settings stay.</span>
            </span>
          </div>
          <div style={{ padding: '2px 20px 6px' }}>
            <DataCleanupActions practiceId={practiceId} />
          </div>
        </section>
        <section className="sl-panel" style={{ borderColor: 'var(--sl-short)' }}>
          <div className="sl-head" style={{ borderBottom: 0 }}>
            <span style={{ lineHeight: 1.4, flex: '1 1 300px', minWidth: 0 }}>
              <h3 className="sl-title">Delete this practice</h3>
              <span className="sl-d" style={{ fontSize: 13, display: 'block', maxWidth: '70ch' }}>
                Removes the practice and everything in it for good: the team, rota notes, absences, buddy cover, demand history, settings, members and invites.
              </span>
            </span>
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
            {practice.ods_code && <>, ODS <span className="sl-m">{practice.ods_code}</span></>}
            {practice.region && <>, {practice.region}</>}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <SavedStamp />
          <span className="sl-chip sl-chip-mute" title="Your role in this practice">{role}</span>
          <a className="sl-btn" href={`/p/${practice.slug || practiceId}`}>Back to Today</a>
        </div>
      </header>

      <PracticeTabs canManage={canManage} isPlatformAdmin={isPlatformAdmin} practiceSlug={practice.slug || practiceId} sectionStatuses={sectionStatuses}>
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
      {status.hint && <span style={{ fontSize: 13, color: done ? 'var(--sl-ok-fg)' : 'var(--sl-tight-fg)' }}>{String(status.hint).replace(/\s+[\u2014\u2013]\s+/g, ': ')}</span>}
    </div>
  );
}

function DemandPanels({ practiceId, demandSettings, huddleSettings, history, canManage, canEdit, listSize }) {
  if (!canManage) {
    return <Card title="Targets and demand model"><p className="sl-d" style={PROSE}>Only an admin of the practice can see and change these.</p></Card>;
  }
  const calibrated = demandSettings?.lastCalibratedAt
    ? new Date(demandSettings.lastCalibratedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
    : null;
  return (
    <>
      <CapacityTargetsEditor
        practiceId={practiceId}
        initialHuddleSettings={huddleSettings}
        canEdit={canEdit}
      />

      <Card title="Demand history">
        <p style={{ ...PROSE, marginBottom: 14 }}>
          Upload the practice&apos;s own history of patient requests so the prediction is built from your numbers.
          The file is the demand export from Anima or AskMyGP, as a CSV (AskMyGP calls it &ldquo;Crosstab, Demand data&rdquo;). Upload again at any time to recalibrate.
        </p>
        <DemandUpload
          practiceId={practiceId}
          demandSettings={demandSettings}
          history={history}
          listSize={listSize}
        />
        {calibrated && (
          <p className="sl-d" style={{ margin: '14px 0 0', fontSize: 13, borderTop: '1px solid var(--sl-line)', paddingTop: 12 }}>
            Last calibrated {calibrated} from {demandSettings.sampleSize} {demandSettings.sampleSize === 1 ? 'weekday' : 'weekdays'}
            {demandSettings.spanDays ? ` across ${demandSettings.spanDays} days` : ''}.
          </p>
        )}
        {demandSettings?.source === 'nhs_oc_baseline' && (
          <p className="sl-in" style={{ margin: '14px 0 0', padding: '10px 14px', fontSize: 13, color: 'var(--g-text-soft)', lineHeight: 1.5 }}>
            The model is running on NHS England figures{demandSettings.sourceMonth ? ` for ${demandSettings.sourceMonth.slice(0, 7)}` : ''}.
            Upload your own history above to replace them with your real numbers.
          </p>
        )}
      </Card>

      <Card title="Predicted against actual">
        <RecentAccuracyCard
          practiceId={practiceId}
          demandSettings={demandSettings}
          schoolHolidayRanges={demandSettings?.schoolHolidayRanges}
          listSize={listSize}
          days={60}
        />
      </Card>

      <Card title="Automated import">
        <IngestTokens practiceId={practiceId} />
      </Card>
    </>
  );
}

function Card({ title, children }) {
  return (
    <section className="sl-panel">
      <div className="sl-head"><h3 className="sl-title">{title}</h3></div>
      <div style={PAD}>{children}</div>
    </section>
  );
}
