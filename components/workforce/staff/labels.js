// The words Staff changes uses for a person's role and for one change.
// Kept apart from the page so the dialogs, the grid, the running list and
// the audit trail all say the same thing.
import { monthLabel } from '@/lib/staff-plan';

// Planned people have no initials, so the initials slot carries their role
// instead - which is the only thing that tells a locum apart from a hire.
// Temporary cover reads amber, a permanent appointment reads green: the
// difference matters to a plan in a way the name alone cannot show.
export const isTemporaryRole = (role) => /locum|temp|bank|agency/i.test(String(role || ''));
export function roleCode(role) {
  const r = String(role || '').toLowerCase();
  if (/locum/.test(r)) return 'LOC';
  if (/partner/.test(r)) return 'PTR';
  if (/salaried/.test(r)) return 'SAL';
  if (/registrar|trainee|st[1-4]/.test(r)) return 'REG';
  if (/nurse|anp|acp/.test(r)) return 'NUR';
  if (/hca|healthcare assistant|phleb/.test(r)) return 'HCA';
  if (/pharmac/.test(r)) return 'PHA';
  if (/physio/.test(r)) return 'PHY';
  return String(role || 'NEW').replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'NEW';
}

export const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  return isNaN(d) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
// One line describing an event, used for the audit trail, the running
// list and the cell tooltip - so all three always say the same thing.
export function eventTitle(e) {
  if (!e) return '';
  // Events recorded before exact dates existed only know their month, so
  // fall back to the month rather than printing "from  to ".
  const monthWord = (mk) => (mk ? `${monthLabel(mk)} ${mk.slice(0, 4)}` : 'an unknown date');
  const from = e.startDate ? fmtDate(e.startDate) : monthWord(e.month);
  const to = e.endDate ? fmtDate(e.endDate) : monthWord(e.toMonth || e.month);
  switch (e.type) {
    case 'role': return `Role changes${e.fromRole ? ` from ${e.fromRole}` : ''} to ${e.role || 'no role'} from ${from}`;
    case 'join': return e.sessions != null ? `Joins on ${e.sessions} sessions a week from ${from}` : `Joins on their rota sessions from ${from}`;
    case 'leave': return `Leaves ${e.startDate ? 'on ' : 'in '}${e.startDate ? fmtDate(e.endDate || e.startDate) : monthWord(e.month)}`;
    case 'temp_leave': return `${(e.reason || 'away').charAt(0).toUpperCase()}${(e.reason || 'away').slice(1)} from ${from} to ${to}`;
    case 'change': return `Sessions change ${e.fromSessions != null ? `from ${e.fromSessions} ` : ''}to ${e.sessions} a week from ${from}`;
    default: return e.type;
  }
}
