'use client';
// Change history for buddy cover and rota edits. Reads data.changeLog
// (written by DashboardClient's withChange) and lets editors revert an
// entry. Reverts go through the normal edit paths, so they are logged
// as new entries themselves: the trail is never rewritten.
import BuddyDialog from './BuddyDialog';

const STATUS_LABEL = { present: 'In', dayoff: 'Day off', absent: 'Away' };
const dayMonth = (dateKey) => new Date(String(dateKey).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function describe(e) {
  if (e.type === 'status') {
    return {
      who: e.clinician,
      what: `${STATUS_LABEL[e.from] || e.from} to ${STATUS_LABEL[e.to] || e.to}`,
      sub: `Attendance, ${String(e.day || '').slice(0, 3)}${e.dateKey ? ` ${dayMonth(e.dateKey)}` : ''}`,
    };
  }
  if (e.type === 'rota') {
    return {
      who: e.clinician,
      what: `${e.to === 'working' ? 'Added to' : 'Removed from'} ${e.day}s`,
      sub: 'Usual working days',
    };
  }
  return { who: 'Change', what: '', sub: '' };
}

export default function ChangeHistoryPanel({ open, onClose, changeLog, canEdit, onRevert }) {
  const entries = Array.isArray(changeLog) ? changeLog : [];
  return (
    <BuddyDialog open={open} onClose={onClose} side title="Change history" sub="Attendance and working-day changes, newest first.">
      {entries.length === 0 ? (
        <div style={{ padding: '28px 20px' }}>
          <div style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>No changes recorded yet</div>
          <p className="sl-d" style={{ margin: '6px 0 0', lineHeight: 1.5 }}>When someone changes attendance or a working day by hand, it is listed here with who did it and when{canEdit ? ', and can be reverted' : ''}.</p>
        </div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: '4px 20px 16px' }}>
          {entries.map((e, i) => {
            const d = describe(e);
            const when = new Date(e.ts);
            return (
              <li key={`${e.ts}-${i}`} className="sl-row" style={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
                <div className="min-w-0" style={{ lineHeight: 1.45 }}>
                  <div style={{ color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}><b style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>{d.who}</b>{d.what ? `: ${d.what}` : ''}</div>
                  {d.sub && <div className="sl-d" style={{ fontSize: 13 }}>{d.sub}</div>}
                  <div className="sl-d" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>
                    {e.who || 'Unknown'}, {when.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} at {when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                {canEdit && onRevert && (
                  <button type="button" className="sl-btn sl-btn-sm" style={{ flex: 'none', minHeight: 36 }} onClick={() => onRevert(e)}
                    aria-label={`Revert: ${d.who}, ${d.what}`} title="Put this back the way it was. The revert is recorded as a new change.">Revert</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </BuddyDialog>
  );
}
