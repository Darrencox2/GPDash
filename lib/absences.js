// One list of every absence the site holds, grouped by person. Staff changes
// is where they are read and changed; this module only works out WHAT there
// is to show, so the page and the tests agree on it.
//
// Three kinds of line:
//   absence  a row of plannedAbsences (holiday, training, cover for a long
//            absence or a leaver, or leave synced from TeamNet)
//   event    leave recorded on Staff changes, which owns the cover it set up
//   suggest  a marker on Buddy cover that is not yet a change here

const TEAMNET_PREFIX = /^\[teamnet\]\s*/i;

export const isTeamnetAbsence = (a) => a?.source === 'teamnet' || TEAMNET_PREFIX.test(String(a?.reason || ''));

// Cover set up for a long absence or a leaver, as opposed to ordinary leave.
export const isCoverAbsence = (a) => a?.source === 'winddown'
  || String(a?.id || '').startsWith('winddown-')
  || /long term absence|wind[ -]?down/i.test(a?.reason || '');

// TeamNet sends Title Case ("Annual Leave"); the page is sentence case.
// Words in capitals (CPD, A/L) are left alone.
export function absenceLabel(a) {
  const str = String(a?.reason || '').replace(TEAMNET_PREFIX, '').trim() || 'Leave';
  const out = str.split(/\s+/).map((w, i) => (i > 0 && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w)).join(' ');
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export const ABSENCE_KINDS = [
  { id: 'Holiday', label: 'Holiday' },
  { id: 'Sickness', label: 'Sickness' },
  { id: 'Maternity leave', label: 'Maternity or parental leave' },
  { id: 'Training', label: 'Training or study' },
  { id: 'Other leave', label: 'Other leave' },
];

// A leaver matters here for about two months after they go, while results
// are still arriving for them. After that they come off the list, however
// long the cover on the board was set to run.
export const LEAVER_DAYS = 56;
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const isLeaverCover = (a) => /wind[ -]?down|leaving/i.test(a?.reason || '');
export const leaverExpired = (leaveDate, today) => !!leaveDate && addDays(leaveDate, LEAVER_DAYS) < today;

// Four weeks or more is a long absence whatever it is called, so leave
// added by hand for a year sits with the long absences, not out of sight.
export const LONG_DAYS = 28;
export const isLongAbsence = (from, to) => addDays(from, LONG_DAYS - 1) <= to;
const isLong = isLongAbsence;

const stateOf = (from, to, today) => (to < today ? 'past' : from > today ? 'next' : 'now');

// Why a set of dates cannot be saved for this person, or '' when it can.
// The save keys an absence on person and start date, so two that start the
// same day would be saved as one.
export function absenceDateProblem(absences, clinicianId, start, end, { except } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !/^\d{4}-\d{2}-\d{2}$/.test(end || '')) return 'Choose both dates.';
  if (end < start) return 'The end date is before the start date.';
  const clash = (absences || []).some((a) => a.clinicianId === clinicianId && a.startDate === start && !isTeamnetAbsence(a)
    && !(except && a.startDate === except.startDate && a.endDate === except.endDate));
  return clash ? 'They already have an absence starting that day. Change that one instead.' : '';
}

export function absenceGroups({ absences = [], events = [], suggestions = [], nameOf = (id) => id, today, canEdit = false } = {}) {
  const byPerson = new Map();
  const slot = (ref) => { if (!byPerson.has(ref)) byPerson.set(ref, { ref, name: nameOf(ref), items: [] }); return byPerson.get(ref); };

  // Leave recorded on Staff changes owns the cover it created.
  // A change that merely follows a hand-entered absence (linked: 'absence')
  // is not listed: the absence is the row, and it is the one with the dates
  // to change. The change is there so the chart stops counting the person.
  const owning = (events || []).filter((e) => (e.type === 'leave' || e.type === 'temp_leave') && (e.absenceStart || e.absenceId) && e.linked !== 'absence');
  const ownerOf = (a) => owning.find((e) => e.personRef === a.clinicianId && (e.absenceId === a.id || ((e.absenceStart || (e.type === 'temp_leave' && e.startDate)) === a.startDate && isCoverAbsence(a))));

  // The same person and dates twice is one absence. A TeamNet copy wins,
  // because that is the one the sync will keep putting back.
  const seen = new Map();
  for (const a of absences || []) {
    if (!a?.clinicianId || !a.startDate || !a.endDate || a.endDate < today) continue;
    const k = `${a.clinicianId}|${a.startDate}|${a.endDate}|${a.session || ''}`;
    const had = seen.get(k);
    if (!had || (isTeamnetAbsence(a) && !isTeamnetAbsence(had))) seen.set(k, a);
  }

  const covered = new Map(); // event id -> the cover absence it owns
  const offered = new Set();
  for (const a of seen.values()) {
    const owner = isTeamnetAbsence(a) ? null : ownerOf(a);
    if (owner) { covered.set(owner.id, a); continue; }
    const teamnet = isTeamnetAbsence(a);
    if (!teamnet && isLeaverCover(a) && leaverExpired(a.startDate, today)) continue;
    const cover = !teamnet && isCoverAbsence(a);
    const sg = canEdit && cover ? (suggestions || []).find((x) => x.personRef === a.clinicianId && x.absenceStart === a.startDate && !offered.has(x)) : null;
    if (sg) offered.add(sg);
    slot(a.clinicianId).items.push({
      kind: 'absence', key: `a|${a.startDate}|${a.endDate}|${a.session || ''}`,
      from: a.startDate, to: a.endDate, state: stateOf(a.startDate, a.endDate, today),
      label: absenceLabel(a), origin: teamnet ? 'teamnet' : cover ? 'cover' : 'gpdash',
      editable: !teamnet, session: a.session || null, a, sg,
    });
  }

  for (const ev of owning) {
    const a = covered.get(ev.id);
    const from = ev.startDate || `${ev.month}-01`;
    const to = a?.endDate || ev.endDate || from;
    if (to < today) continue;
    if (ev.type === 'leave' && leaverExpired(from, today)) continue;
    slot(ev.personRef).items.push({ kind: 'event', key: `e|${ev.id}`, from, to, state: stateOf(from, to, today), origin: 'change', editable: false, ev, cover: a || null });
  }

  if (canEdit) {
    for (const sg of suggestions || []) {
      if (offered.has(sg)) continue;
      const from = sg.startDate || `${sg.month}-01`;
      slot(sg.personRef).items.push({ kind: 'suggest', key: `s|${sg.type}|${sg.month}`, from, to: sg.endDate || from, state: 'next', origin: 'cover', editable: false, sg });
    }
  }

  const groups = [...byPerson.values()];
  for (const g of groups) {
    g.items.sort((x, y) => String(x.from).localeCompare(String(y.from)) || String(x.to).localeCompare(String(y.to)));
    g.awayNow = g.items.some((it) => it.state === 'now');
    g.long = g.items.some((it) => it.origin === 'cover' || it.origin === 'change' || isLong(it.from, it.to));
  }
  return groups.sort((x, y) => String(x.name).localeCompare(String(y.name)));
}
