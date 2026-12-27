// Words for the My rota page. Pure: every function here takes a day the
// page has already derived from EMIS capacity and turns it into a phrase.

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// "Dr Marsh" where there is a title, the name as stored otherwise.
export function personName(c) {
  if (!c?.name) return '';
  return c.title ? `${c.title} ${c.name.split(',')[0]}` : c.name;
}

// The sentence the page opens with, from the next working day.
// `card` is { am, pm, date, isToday, isTomorrow } or { noWorkingDay }.
export function rotaHeadline(card) {
  if (!card) return 'My rota.';
  if (card.noWorkingDay) return 'My rota. No working days in the next 14 days.';
  const { am, pm, isToday, isTomorrow, date } = card;
  const mor = isToday ? 'this morning' : 'in the morning';
  const aft = isToday ? 'this afternoon' : 'in the afternoon';
  const span = (a, p) => (a && p ? 'all day' : a ? mor : p ? aft : null);

  const parts = [];
  const duty = span(am.isMeDuty, pm.isMeDuty);
  if (duty) parts.push(`on duty ${duty}`);
  const support = span(am.isMeSupport && !am.isMeDuty, pm.isMeSupport && !pm.isMeDuty);
  if (support) parts.push(`duty support ${support}`);

  const amAt = am.myIn ? (am.myLoc || 'in') : null;
  const pmAt = pm.myIn ? (pm.myLoc || 'in') : null;
  const at = (loc) => (loc === 'in' ? 'in' : `at ${loc}`);
  if (amAt && pmAt) parts.push(amAt === pmAt ? `${at(amAt)} all day` : `${at(amAt)} ${mor}, ${at(pmAt)} ${aft}`);
  else if (amAt) parts.push(`${at(amAt)} ${mor}`);
  else if (pmAt) parts.push(`${at(pmAt)} ${aft}`);

  const body = parts.join(', ');
  if (isToday) return `My rota. ${cap(body)}.`;
  const when = isTomorrow ? 'Tomorrow' : `Next in on ${date.toLocaleDateString('en-GB', { weekday: 'long' })}`;
  return `My rota. ${when}: ${body}.`;
}

// Where someone is on a day, in a few words: "Winscombe all day".
export function whereLine(dd) {
  if (!dd) return 'No rota data';
  if (dd.isBH) return 'Bank holiday';
  if (!dd.amIn && !dd.pmIn) return dd.absence ? cap(dd.absence) : 'Off';
  const a = dd.amIn ? (dd.amLoc || 'In') : null;
  const p = dd.pmIn ? (dd.pmLoc || 'In') : null;
  if (a && p) return a === p ? `${a} all day` : `${a}, then ${p}`;
  return a ? `${a} morning` : `${p} afternoon`;
}

const slotWords = (s) => (s && s.total > 0 ? `${s.total} slots, ${s.booked} booked` : null);

// The line under it: duty, the half day off, slot counts, who else is on duty.
// `detail` is the per-session duty picture for the day (may be null).
export function detailLine(dd, detail) {
  if (!dd || dd.isBH || (!dd.amIn && !dd.pmIn)) return '';
  const out = [];
  const span = (a, p) => (a && p ? 'all day' : a ? 'morning' : p ? 'afternoon' : null);
  const duty = span(dd.amDuty, dd.pmDuty);
  if (duty) out.push(`Duty doctor, ${duty}`);
  const support = span(detail?.am?.isMeSupport && !dd.amDuty, detail?.pm?.isMeSupport && !dd.pmDuty);
  if (support) out.push(`Duty support, ${support}`);
  if (dd.amIn && !dd.pmIn) out.push(dd.absence ? `Afternoon: ${dd.absence}` : 'Afternoon off');
  if (!dd.amIn && dd.pmIn) out.push(dd.absence ? `Morning: ${dd.absence}` : 'Morning off');
  if (dd.amIn && dd.pmIn) {
    const a = slotWords(dd.amSlots), p = slotWords(dd.pmSlots);
    if (a) out.push(`am ${a}`);
    if (p) out.push(`pm ${p}`);
  } else {
    const s = slotWords(dd.amIn ? dd.amSlots : dd.pmSlots);
    if (s) out.push(s);
  }
  // Someone else on duty while this person is in.
  const others = [];
  if (dd.amIn && !dd.amDuty && detail?.am?.dutyDoc) others.push([detail.am.dutyDoc.initials, 'am']);
  if (dd.pmIn && !dd.pmDuty && detail?.pm?.dutyDoc) others.push([detail.pm.dutyDoc.initials, 'pm']);
  if (others.length === 2 && others[0][0] === others[1][0]) out.push(`Duty ${others[0][0]}`);
  else if (others.length) out.push(`Duty ${others.map(([i, s]) => `${i} ${s}`).join(', ')}`);
  return out.join('. ');
}

// The note in the corner of a day cell: "Duty am", "Covering AB".
export function cornerNote(dd) {
  if (!dd) return null;
  const bits = [];
  if (dd.amDuty && dd.pmDuty) bits.push('Duty');
  else if (dd.amDuty) bits.push('Duty am');
  else if (dd.pmDuty) bits.push('Duty pm');
  if (dd.covers?.length) bits.push(`Covering ${dd.covers.slice(0, 2).map((c) => c.initials).join(', ')}${dd.covers.length > 2 ? ` +${dd.covers.length - 2}` : ''}`);
  return bits.length ? bits.join(' · ') : null;
}

// "27 sessions, 5 duty, 4 days of leave" for a list of derived days.
export function monthSummary(days) {
  let sessions = 0, duty = 0, leave = 0;
  days.forEach((dd) => {
    if (!dd || dd.isBH) return;
    sessions += (dd.amIn ? 1 : 0) + (dd.pmIn ? 1 : 0);
    duty += (dd.amDuty ? 1 : 0) + (dd.pmDuty ? 1 : 0);
    if (dd.absence && !dd.amIn && !dd.pmIn) leave += 1;
  });
  const out = [`${sessions} ${sessions === 1 ? 'session' : 'sessions'}`];
  if (duty) out.push(`${duty} duty`);
  if (leave) out.push(leave % 5 === 0 ? `${leave / 5} ${leave === 5 ? 'week' : 'weeks'} away` : `${leave} ${leave === 1 ? 'day' : 'days'} away`);
  return out.join(', ');
}

// A chip tinted in a site's colour, readable on either theme.
export function siteChipStyle(colour) {
  if (!colour) return { background: 'var(--sl-mute-soft)', color: 'var(--g-text-mid)' };
  return { background: `color-mix(in srgb, ${colour} 20%, transparent)`, color: `color-mix(in srgb, ${colour} 62%, var(--g-text-max))` };
}
