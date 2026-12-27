// Pure helpers for the Meetings overview: the opening sentence, the four
// figures, the order of the list and what each chip says. No React, no DB.

export function localIso(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const at = (iso) => new Date(iso + 'T00:00:00');
// Whole days from a to b (positive when b is later).
export function daysBetween(aIso, bIso) {
  return Math.round((at(bIso) - at(aIso)) / 86400000);
}
export function fmt(iso, opts) {
  if (!iso) return '';
  try { return at(iso).toLocaleDateString('en-GB', opts); } catch { return iso; }
}
export const fmtShort = (iso) => fmt(iso, { day: 'numeric', month: 'short' });
export const clock = (t) => (t ? String(t).slice(0, 5) : '');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export const isOpenAction = (a) => a.status === 'open' || a.status === 'in_progress';
export function isOverdue(a, today = localIso()) {
  return !!a.due_date && isOpenAction(a) && a.due_date < today;
}

const isLive = (m) => m.status !== 'cancelled' && m.status !== 'minuted';

// Upcoming first (soonest at the top), then past meetings, newest first.
export function splitMeetings(meetings, today = localIso()) {
  const upcoming = meetings.filter((m) => m.meeting_date >= today).sort((a, b) => a.meeting_date.localeCompare(b.meeting_date));
  const past = meetings.filter((m) => m.meeting_date < today).sort((a, b) => b.meeting_date.localeCompare(a.meeting_date));
  return { upcoming, past };
}

// The next meeting that is still going to happen.
export function nextMeeting(meetings, today = localIso()) {
  return splitMeetings(meetings, today).upcoming.find(isLive) || null;
}

// The chip on a meeting row. itemCount is confirmed agenda items.
export function meetingChip(m, itemCount = 0, today = localIso()) {
  if (m.status === 'cancelled') return { tone: 'mute', label: 'Cancelled' };
  if (m.status === 'minuted') return { tone: 'mute', label: 'Closed' };
  if (m.status === 'in_progress') return { tone: 'over', label: 'In progress' };
  if (m.meeting_date < today) return { tone: 'tight', label: 'Minutes due' };
  if (itemCount > 0) return { tone: 'ok', label: 'Agenda ready' };
  if (daysBetween(today, m.meeting_date) <= 7) return { tone: 'tight', label: 'Agenda due' };
  return { tone: 'mute', label: 'Not started' };
}

// The quiet line under a meeting's title.
export function meetingLine(m, { itemCount = 0, actionCount = 0, type = '' } = {}, today = localIso()) {
  const parts = [];
  if (m.status === 'minuted') {
    parts.push('Minuted');
    if (actionCount) parts.push(plural(actionCount, 'action'));
  } else if (m.status === 'cancelled') {
    parts.push('Cancelled');
  } else {
    const sameYear = m.meeting_date.slice(0, 4) === today.slice(0, 4);
    parts.push([sameYear ? fmt(m.meeting_date, { weekday: 'long' }) : `${fmt(m.meeting_date, { weekday: 'long' })} ${fmt(m.meeting_date, { day: 'numeric', month: 'short', year: 'numeric' })}`, clock(m.start_time)].filter(Boolean).join(' '));
    if (itemCount) parts.push(plural(itemCount, 'agenda item'));
    else if (actionCount) parts.push(plural(actionCount, 'action'));
  }
  const line = parts.join(', ');
  // Say the type only when the title does not already.
  const showType = type && !String(m.title || '').toLowerCase().includes(type.toLowerCase());
  return showType ? `${type} · ${line}` : line;
}

// The chip on an action: how its due date stands.
export function dueChip(a, today = localIso()) {
  if (!a.due_date) return { tone: 'mute', label: 'No due date' };
  const d = daysBetween(today, a.due_date);
  if (d < 0) return { tone: 'short', label: `Overdue ${plural(-d, 'day')}` };
  if (d === 0) return { tone: 'tight', label: 'Due today' };
  return { tone: d <= 7 ? 'tight' : 'mute', label: `Due ${fmtShort(a.due_date)}` };
}

// Open actions in the order they need attention: overdue, then by due date,
// undated last.
export function openActionsByUrgency(actions) {
  return actions.filter(isOpenAction).sort((a, b) => {
    if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
    if (a.due_date) return -1;
    if (b.due_date) return 1;
    return 0;
  });
}

const VERB = {
  partners: 'Partners meet',
  practice: 'Practice meets',
  clinical_governance: 'Clinical governance meets',
  plt: 'Learning time is',
};
function when(iso, today) {
  const d = daysBetween(today, iso);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d < 7) return fmt(iso, { weekday: 'long' });
  return `on ${fmtShort(iso)}`;
}

// "Meetings. Partners meet Thursday, 2 actions overdue."
export function buildHeadline(meetings, actions, today = localIso()) {
  if (!meetings) return 'Meetings.';
  const next = nextMeeting(meetings, today);
  const overdue = (actions || []).filter((a) => isOverdue(a, today)).length;
  const first = next
    ? `${VERB[next.meeting_type] || 'Next meeting is'} ${when(next.meeting_date, today)}`
    : 'No meeting scheduled';
  const second = !actions ? '' : overdue > 0 ? `, ${plural(overdue, 'action')} overdue` : ', no actions overdue';
  return `Meetings. ${first}${second}.`;
}

// The four figures in the strip.
export function buildStats(meetings, actions, today = localIso()) {
  const next = nextMeeting(meetings || [], today);
  const list = actions || [];
  const open = list.filter(isOpenAction);
  const overdue = open.filter((a) => isOverdue(a, today));
  const oldest = overdue.reduce((min, a) => (a.due_date < min ? a.due_date : min), today);
  const month = today.slice(0, 7);
  const inMonth = (ts) => !!ts && localIso(new Date(ts)).slice(0, 7) === month;
  return {
    next,
    open: open.length,
    openMeetings: new Set(open.map((a) => a.meeting_id).filter(Boolean)).size,
    overdue: overdue.length,
    oldestDays: overdue.length ? daysBetween(oldest, today) : 0,
    closedThisMonth: list.filter((a) => a.status === 'done' && inMonth(a.completed_at)).length,
    raisedThisMonth: list.filter((a) => inMonth(a.created_at)).length,
  };
}

export { plural };
