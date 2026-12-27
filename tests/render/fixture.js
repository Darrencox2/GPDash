// ═══════════════════════════════════════════════════════════════════════════
// A whole practice, invented, for render tests and the screenshot harnesses.
// ═══════════════════════════════════════════════════════════════════════════
// Fourteen people across three sites, about nineteen weeks of EMIS slot data
// (thirteen back for locum spend and reporting, six forward for capacity
// planning), a rota, absences, cover, rooms, targets, a staff plan and spend
// rates: enough for every dashboard section to have something true to draw.
// Names are fictional.
//
// How it is built, so it cannot drift from what the app produces:
//   - the slot data is written out as an EMIS appointment report (CSV text)
//     and read back with parseHuddleCSV, the same parser an upload goes
//     through, so every store (locationData, splitSiteData, slotRows ...) has
//     the shape the app really holds;
//   - buddy cover for the next four weeks comes from regenerateCoverWindow,
//     the engine the dashboard runs on load;
//   - the long-term absence is made by applyTransition, as the dialog does.
// `data` is the object app/p/[id]/page.js hands to the dashboard (the v3
// shape from lib/v4-data.js adaptToV3Shape, after the client normaliser).
// Everything is relative to today, so the fixture never goes stale.
//
// buildFixture() returns { data, huddleData, teamClin, sites, db } where db
// holds rows for the tables some sections read straight from Supabase
// (saved reports, favourites, the planner blob, meetings ...).
import { toHuddleDateStr, toLocalIso, guessGroupFromRole, buddyDefaultsForRole, applyManualPresence } from '@/lib/data';
import { parseHuddleCSV } from '@/lib/huddle';
import { predictDemand } from '@/lib/demandPredictor';
import { buildEmisAttendance } from '@/lib/emis-attendance';
import { regenerateCoverWindow } from '@/lib/cover-regen';
import { applyTransition } from '@/lib/status-transitions';

const SITES = [
  { name: 'Winscombe', colour: '#8b5cf6' },
  { name: 'Banwell', colour: '#84cc16' },
  { name: 'Locking', colour: '#f97316' },
];
const SITE_OF = { W: 'Winscombe', B: 'Banwell', L: 'Locking' };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const SHORT = ['mon', 'tue', 'wed', 'thu', 'fri'];

// [EMIS name, name, initials, role, sessions per weekday, site per weekday]
// Sessions: M morning, A afternoon. Site: W/B/L, or "B/W" for a split day.
// The first ten are in the order the fixture has always had (ids c0 to c9).
const PEOPLE = [
  ['COX, Darren (Dr)', 'Darren Cox', 'DC', 'GP Partner', ['MA', 'MA', '', 'MA', ''], ['W', 'W', '', 'B/W', '']],
  ['BLACKWELL, Alice (Dr)', 'Alice Blackwell', 'AB', 'Salaried GP', ['MA', 'MA', 'MA', '', 'MA'], ['B', 'B', 'W', '', 'W']],
  ['LOBB, Harry (Dr)', 'Harry Lobb', 'HL', 'GP Registrar', ['MA', 'MA', '', 'MA', 'MA'], ['W', 'W', '', 'W', 'L']],
  ['WITHEY, Trudi (Dr)', 'Trudi Withey', 'TW', 'GP Partner', ['MA', '', 'MA', 'MA', ''], ['L', '', 'B', 'W', '']],
  ['PATEL-HUGHES, Meera (Dr)', 'Meera Patel-Hughes', 'MP', 'Salaried GP', ['', 'MA', 'MA', 'MA', 'M'], ['', 'L', 'L', 'L', 'B']],
  ['OKONKWO, Benedict (Dr)', 'Benedict Okonkwo', 'BO', 'GP Partner', ['MA', '', 'MA', 'M', 'MA'], ['B', '', 'B', 'B', 'B']],
  ['REID, Nina (Sr)', 'Nina Reid', 'NR', 'Practice Nurse', ['MA', 'MA', 'MA', 'MA', ''], ['W', 'W', 'W', 'W', '']],
  ['FLYNN, Owen (Mr)', 'Owen Flynn', 'OF', 'Advanced Nurse Practitioner', ['MA', 'MA', 'MA', '', 'MA'], ['B', 'B', 'L', '', 'L']],
  ['SAUNDERS, Priya', 'Priya Saunders', 'PS', 'Clinical Pharmacist', ['', 'MA', 'MA', 'MA', ''], ['', 'W', 'B', 'W', '']],
  ['MARSH, Lily', 'Lily Marsh', 'LM', 'HCA', ['M', 'M', 'M', '', 'M'], ['W', 'B', 'W', '', 'B']],
  ['MOSS, Hannah (Dr)', 'Hannah Moss', 'HM', 'Salaried GP', ['MA', '', 'MA', '', 'M'], ['L', '', 'W', '', 'W']],
  ['HOLLOWAY, Grace (Sr)', 'Grace Holloway', 'GH', 'Practice Nurse', ['MA', 'MA', 'MA', 'MA', 'MA'], ['B', 'B', 'B', 'L', 'L']],
  ['WHITLOCK, Sam (Dr)', 'Sam Whitlock', 'SW', 'Locum GP', ['', '', '', '', ''], ['', '', '', '', '']],
  ['LINDQVIST, Rosa (Dr)', 'Rosa Lindqvist', 'RL', 'Locum GP', ['', '', '', '', ''], ['', '', '', '', '']],
];
const IDX = { darren: 0, alice: 1, harry: 2, trudi: 3, meera: 4, benedict: 5, nina: 6, owen: 7, priya: 8, lily: 9, hannah: 10, grace: 11, sam: 12, rosa: 13 };

const URGENT = ['Book on the day', 'Telephone urgent', 'Duty doctor'];
const ROUTINE = ['Routine 15 min', 'Telephone routine'];
const TYPES = ['Book on the day', 'Routine 15 min', 'Telephone urgent', 'Telephone routine', 'Admin', 'Meeting', 'Home visit', 'Minor surgery', 'Baby clinic', 'Blood test',
  'Duty doctor', 'Nurse appointment', 'Medication review', 'Health check', 'Care home ward round', 'Registrar tutorial'];
const AM = 'Before 12:59', PM = 'After or At 13:00';

// Who holds the duty doctor slots, by weekday and session. If they are away
// another GP picks it up, except where NO_DUTY says the session went without.
const DUTY = [[IDX.darren, IDX.benedict], [IDX.alice, IDX.darren], [IDX.meera, IDX.benedict], [IDX.meera, IDX.darren], [IDX.benedict, IDX.alice]];
const DUTY_CAPABLE = [IDX.darren, IDX.alice, IDX.meera, IDX.benedict, IDX.hannah, IDX.trudi];

// A small deterministic hash, so the same build always gives the same data
// without touching Math.random.
const hash = (...xs) => { let h = 2166136261; for (const x of xs) { for (const ch of String(x)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } h ^= 0x9e3779b9; h = Math.imul(h, 16777619); } return ((h >>> 0) % 1000) / 1000; };

// What one person offers in one session: [[slot type, count]].
function recipe(idx, session, { duty = false, dayIdx = 0 } = {}) {
  const role = PEOPLE[idx][3];
  const am = session === 'am';
  if (/Locum GP|Partner|Salaried/.test(role)) {
    if (duty) return [['Duty doctor', 10], ['Telephone urgent', 6]];
    const out = am
      ? [['Book on the day', 6], ['Routine 15 min', 7], ['Telephone routine', 3], ['Admin', 1]]
      : [['Book on the day', 4], ['Telephone urgent', 2], ['Routine 15 min', 6], ['Telephone routine', 2]];
    if (idx === IDX.darren && dayIdx === 0 && am) out.push(['Home visit', 2]);
    if (idx === IDX.darren && dayIdx === 1 && !am) out.push(['Meeting', 1]);
    if (idx === IDX.benedict && dayIdx === 2 && am) out.push(['Care home ward round', 1]);
    if (idx === IDX.alice && dayIdx === 2 && !am) out.push(['Minor surgery', 4]);
    return out;
  }
  if (/Registrar/.test(role)) {
    const out = am ? [['Book on the day', 4], ['Routine 15 min', 5]] : [['Book on the day', 3], ['Routine 15 min', 4]];
    if (dayIdx === 3 && !am) out.push(['Registrar tutorial', 1]);
    return out;
  }
  if (/Advanced Nurse/.test(role)) return am ? [['Book on the day', 8], ['Telephone urgent', 3]] : [['Book on the day', 6], ['Telephone urgent', 2]];
  if (/Practice Nurse/.test(role)) {
    if (idx === IDX.nina && dayIdx === 1 && am) return [['Baby clinic', 8], ['Nurse appointment', 3]];
    return am ? [['Nurse appointment', 10], ['Blood test', 3]] : [['Nurse appointment', 8], ['Health check', 2]];
  }
  if (/Pharmacist/.test(role)) return [['Medication review', am ? 8 : 6], ['Telephone routine', 4]];
  return [['Blood test', 12], ['Health check', 3]]; // HCA
}

export function buildFixture() {
  const now = new Date();
  const today = new Date(now); today.setHours(12, 0, 0, 0);
  const monday = new Date(today); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const todayIso = toLocalIso(today);
  const at = (week, dayIdx) => { const d = new Date(monday); d.setDate(d.getDate() + week * 7 + dayIdx); return d; };
  const isoAt = (week, dayIdx) => toLocalIso(at(week, dayIdx));
  const isoDays = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return toLocalIso(d); };
  const stamp = (n, h = 9, m = 0) => { const d = new Date(today); d.setDate(d.getDate() + n); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const monthOf = (iso) => iso.slice(0, 7);
  const dayOffset = (d) => Math.round((d.getTime() - today.getTime()) / 86400000);

  const FIRST_WEEK = -13, LAST_WEEK = 5;
  const TRUDI_OFF_WEEK = -10;            // long-term sickness starts that Monday
  const HANNAH_LAST = [3, 4];            // leaves on the Friday three weeks out
  const closedIso = isoAt(3, 2);         // a training afternoon turned into a closed day

  // ── Absences ────────────────────────────────────────────────────────────
  // id, person, [week, day] from, [week, day] to, reason, source
  const ABSENCES = [
    ['a2', IDX.alice, [0, 0], [0, 4], 'Annual Leave', 'teamnet'],
    ['a3', IDX.meera, [2, 1], [2, 3], 'Annual Leave', 'teamnet'],
    ['a4', IDX.harry, [1, 3], [1, 3], 'Study Leave', 'teamnet'],
    ['a5', IDX.nina, [1, 0], [1, 1], 'Annual Leave', 'teamnet'],
    ['a6', IDX.benedict, [-3, 0], [-3, 4], 'Annual Leave', 'teamnet'],
  ];
  const awayOn = (idx, week, dayIdx) => ABSENCES.some(([, who, f, t]) => who === idx && (week * 7 + dayIdx) >= (f[0] * 7 + f[1]) && (week * 7 + dayIdx) <= (t[0] * 7 + t[1]));

  // ── Who works when ──────────────────────────────────────────────────────
  // Returns [{ idx, session, site }] for one date: the working pattern, less
  // leave, plus the locums and the odd extra session.
  const weekFactor = (week) => (week === 4 ? 0.8 : week === 5 ? 0.55 : 1);   // diaries are not fully built that far out
  function workingOn(week, dayIdx) {
    const out = [];
    const add = (idx, session, site) => out.push({ idx, session, site });
    PEOPLE.forEach((p, idx) => {
      const sess = p[4][dayIdx];
      if (!sess) return;
      if (idx === IDX.trudi && week >= TRUDI_OFF_WEEK) return;
      if (idx === IDX.hannah && (week > HANNAH_LAST[0])) return;
      if (awayOn(idx, week, dayIdx)) return;
      const [amSite, pmSite] = p[5][dayIdx].includes('/') ? p[5][dayIdx].split('/') : [p[5][dayIdx], p[5][dayIdx]];
      if (sess.includes('M')) add(idx, 'am', SITE_OF[amSite]);
      if (sess.includes('A')) add(idx, 'pm', SITE_OF[pmSite]);
    });
    // Sam covers Trudi's Mondays and Thursdays while she is off.
    if (week >= TRUDI_OFF_WEEK && week <= 3 && (dayIdx === 0 || dayIdx === 3) && !(week === -6 && dayIdx === 3)) {
      const site = dayIdx === 0 ? 'Locking' : 'Winscombe';
      add(IDX.sam, 'am', site); add(IDX.sam, 'pm', site);
    }
    // Rosa does the occasional day: one or two a month, and one coming up.
    const rosaDays = [[-12, 2], [-9, 1], [-8, 4], [-5, 2], [-3, 1], [-1, 4], [1, 2], [2, 2]];
    if (rosaDays.some(([w, d]) => w === week && d === dayIdx)) { add(IDX.rosa, 'am', 'Banwell'); add(IDX.rosa, 'pm', 'Banwell'); }
    // Sessions outside the usual pattern: the review queue on Locum spend.
    const extras = [[IDX.benedict, -7, 1, 'am', 'Banwell'], [IDX.benedict, -2, 1, 'am', 'Banwell'], [IDX.benedict, -2, 1, 'pm', 'Banwell'], [IDX.meera, -4, 0, 'am', 'Locking'], [IDX.darren, -1, 2, 'am', 'Winscombe']];
    extras.forEach(([idx, w, d, s, site]) => { if (w === week && d === dayIdx) add(idx, s, site); });
    return out;
  }
  const dutyFor = (week, dayIdx, session, working) => {
    if (week === 0 && dayIdx === 4 && session === 'pm') return null;         // this Friday afternoon went without
    const here = (i) => working.some((w) => w.idx === i && w.session === session);
    const usual = DUTY[dayIdx][session === 'am' ? 0 : 1];
    if (here(usual)) return usual;
    return DUTY_CAPABLE.find(here) ?? null;
  };

  // ── The EMIS report ─────────────────────────────────────────────────────
  // rows: date | time | slot type | availability | location | one count per clinician
  const cell = new Map();
  const put = (ds, time, type, status, site, idx, n) => {
    if (n <= 0) return;
    const key = [ds, time, type, status, site].join('|');
    if (!cell.has(key)) cell.set(key, new Array(PEOPLE.length).fill(0));
    cell.get(key)[idx] += n;
  };
  // Split n slots into booked / embargoed / available / blocked by how far off the date is.
  const split = (n, type, off, session, seed) => {
    const r = hash(seed, type, session);
    const urgent = URGENT.includes(type);
    let booked, embargoed = 0, blocked = 0;
    if (off < 0) booked = Math.round(n * (0.86 + r * 0.12));
    else if (off === 0) booked = Math.round(n * (session === 'am' ? 0.8 + r * 0.15 : 0.45 + r * 0.25));
    else if (urgent) { booked = Math.round(n * (off === 1 ? 0.25 : 0.05) * (0.5 + r)); embargoed = Math.round((n - booked) * (off === 1 ? 0.5 : 0.85)); }
    else if (ROUTINE.includes(type)) { booked = Math.round(n * Math.max(0.12, 0.97 - off * 0.028 - r * 0.12)); if (off > 21) embargoed = Math.round((n - booked) * 0.4); }
    else booked = Math.round(n * Math.max(0.2, 0.9 - off * 0.03));
    booked = Math.min(n, booked);
    if (off >= 0 && type === 'Routine 15 min' && r > 0.8 && n - booked - embargoed > 1) blocked = 1;
    return { booked, embargoed, blocked, available: n - booked - embargoed - blocked };
  };
  const nominalUrgent = DAYS.map(() => ({ am: 0, pm: 0 }));
  let nominalRoutine = 0;
  for (let dayIdx = 0; dayIdx < 5; dayIdx++) {
    // A week with everyone on their pattern, nobody away, no locums: what the targets are set against.
    PEOPLE.forEach((p, idx) => {
      if (idx === IDX.trudi || !p[4][dayIdx]) return;
      for (const session of ['am', 'pm']) {
        if (!p[4][dayIdx].includes(session === 'am' ? 'M' : 'A')) continue;
        const duty = DUTY[dayIdx][session === 'am' ? 0 : 1] === idx;
        for (const [type, n] of recipe(idx, session, { duty, dayIdx })) {
          if (URGENT.includes(type)) nominalUrgent[dayIdx][session] += n;
          if (ROUTINE.includes(type)) nominalRoutine += n;
        }
      }
    });
  }
  for (let week = FIRST_WEEK; week <= LAST_WEEK; week++) for (let dayIdx = 0; dayIdx < 5; dayIdx++) {
    const dt = at(week, dayIdx);
    if (predictDemand(dt, null)?.isBankHoliday) continue;
    if (toLocalIso(dt) === closedIso) continue;
    const ds = toHuddleDateStr(dt);
    const off = dayOffset(dt);
    const working = workingOn(week, dayIdx);
    const f = weekFactor(week);
    for (const session of ['am', 'pm']) {
      const duty = dutyFor(week, dayIdx, session, working);
      for (const w of working.filter((x) => x.session === session)) {
        for (const [type, base] of recipe(w.idx, session, { duty: duty === w.idx, dayIdx })) {
          // Far-out weeks carry fewer released slots; a Rosa day is an extra urgent clinic.
          let n = type === 'Duty doctor' || base <= 2 ? base : Math.max(1, Math.round(base * f));
          if (w.idx === IDX.rosa && type === 'Book on the day') n += 8;
          const s = split(n, type, off, session, `${week}.${dayIdx}.${w.idx}`);
          const time = session === 'am' ? AM : PM;
          put(ds, time, type, 'Booked', w.site, w.idx, s.booked);
          put(ds, time, type, 'Embargoed', w.site, w.idx, s.embargoed);
          put(ds, time, type, 'Available', w.site, w.idx, s.available);
          put(ds, time, type, 'Blocked', w.site, w.idx, s.blocked);
        }
      }
    }
  }
  const q = (s) => (/[",]/.test(s) ? `"${s}"` : s);
  const csv = [
    `Appointment slots by session holder,,,,Last Run: ${toHuddleDateStr(today)}`,
    ['', '', '', '', 'Full Name of the Session Holder', ...PEOPLE.map((p) => q(p[0]))].join(','),
    ['Date', 'Time', 'Slot Type', 'Availability', 'Location'].join(','),
    ...[...cell.entries()].map(([key, counts]) => [...key.split('|').map(q), ...counts].join(',')),
  ].join('\n');
  const huddleData = parseHuddleCSV(csv);
  // parseHuddleCSV only knows the slot types it saw; the settings list keeps the full set.
  const clinicians = huddleData.clinicians;

  // ── The team ────────────────────────────────────────────────────────────
  const WINSCOMBE = 'site_winscombe', BANWELL = 'site_banwell', LOCKING = 'site_locking';
  const prefs = { 0: { [WINSCOMBE]: { preferred: 'w1', secondary: 'w2' }, [BANWELL]: { preferred: 'b1' } }, 1: { [BANWELL]: { preferred: 'b2' }, [WINSCOMBE]: { preferred: 'w3' } }, 5: { [BANWELL]: { preferred: 'b1', secondary: 'b3' } }, 6: { [WINSCOMBE]: { preferred: 'w5' } } };
  const teamClin = PEOPLE.map((p, i) => ({
    id: `c${i}`, name: p[1], title: /\(Dr\)/.test(p[0]) ? 'Dr' : /\(Sr\)/.test(p[0]) ? 'Sr' : null, initials: p[2], role: p[3],
    group: guessGroupFromRole(p[3]), status: 'active', sessions: p[4].join('').length || null,
    ...buddyDefaultsForRole(p[3]), showWhosIn: true, aliases: [p[0]], linkedUserId: i === 0 ? 'u1' : null,
    primaryBuddy: i === IDX.darren ? `c${IDX.benedict}` : i === IDX.benedict ? `c${IDX.darren}` : null, secondaryBuddy: null,
    roomPreferences: prefs[i] || {}, notes: i === IDX.hannah ? 'Leaving at the end of the month.' : '',
    longTermAbsent: false, source: 'manual', confirmed: true,
    // Not part of the app shape, kept because earlier harnesses read them.
    csvName: p[0], emisName: p[0], site: SITES[i % 3].name, email: `${p[2].toLowerCase()}@example.nhs.uk`,
  }));
  const sessionRota = {}, sessionRotaDetail = {};
  const weeklyRota = Object.fromEntries(DAYS.map((d) => [d, []]));
  PEOPLE.forEach((p, i) => {
    if (!p[4].join('')) return;                       // locums have no working pattern row
    const id = `c${i}`; sessionRota[id] = {}; sessionRotaDetail[id] = {};
    DAYS.forEach((day, k) => {
      const s = p[4][k];
      sessionRota[id][day] = [...s];
      sessionRotaDetail[id][day] = { am: s.includes('M') ? 'in' : 'off', pm: s.includes('A') ? 'in' : 'off', eve: 'off' };
      if (s) weeklyRota[day].push(id);
    });
  });

  // ── Rooms ───────────────────────────────────────────────────────────────
  const room = (id, name, x, y, types, extra = {}) => ({ id, name, x, y, w: 2, h: 2, types, isClinical: true, ...extra });
  const roomSites = [
    { id: WINSCOMBE, ...SITES[0], gridSize: 'small', rooms: [
      room('w1', 'Room 1', 1, 1, ['clinician']), room('w2', 'Room 2', 3, 1, ['clinician']), room('w3', 'Room 3', 5, 1, ['clinician']), room('w4', 'Room 4', 7, 1, ['clinician', 'nurse_general']),
      room('w5', 'Treatment room', 1, 4, ['nurse_general', 'nurse_procedure'], { w: 3 }), room('w6', 'Phlebotomy', 4, 4, ['phlebotomy', 'nurse_general']), room('w7', 'Room 5', 6, 4, ['clinician', 'admin']),
      room('w8', 'Reception', 9, 1, [], { h: 5, isClinical: false }),
    ] },
    { id: BANWELL, ...SITES[1], gridSize: 'small', rooms: [
      room('b1', 'Room A', 1, 1, ['clinician']), room('b2', 'Room B', 3, 1, ['clinician']), room('b3', 'Room C', 5, 1, ['clinician', 'nurse_general']),
      room('b4', 'Nurse room', 1, 4, ['nurse_general', 'nurse_procedure', 'phlebotomy']), room('b5', 'Dispensary', 3, 4, [], { w: 4, isClinical: false }),
    ] },
    { id: LOCKING, ...SITES[2], gridSize: 'small', rooms: [
      room('l1', 'Consulting 1', 1, 1, ['clinician']), room('l2', 'Consulting 2', 3, 1, ['clinician', 'nurse_general']), room('l3', 'Treatment', 1, 4, ['nurse_general', 'nurse_procedure', 'phlebotomy'], { w: 4 }),
    ] },
  ];
  const roomAllocation = {
    sites: roomSites,
    recurringBookings: [
      { id: 'rb1', siteId: BANWELL, name: 'Midwife clinic', session: 'am', roomTypes: ['nurse_general'], preferredRoom: 'b3', recurrence: { frequency: 'weekly', day: 2 } },
      { id: 'rb2', siteId: WINSCOMBE, name: 'MSK physio', session: 'pm', roomTypes: ['clinician'], preferredRoom: 'w7', recurrence: { frequency: 'weekly', day: 4 } },
      { id: 'rb3', siteId: WINSCOMBE, name: 'Counsellor', session: 'am', roomTypes: ['clinician', 'admin'], preferredRoom: 'w7', recurrence: { frequency: 'weekly', day: 3 } },
    ],
    adHocBookings: [{ id: 'ah1', siteId: WINSCOMBE, name: 'Medical student', session: 'am', date: todayIso, roomTypes: ['clinician'], preferredRoom: null }],
    clinicianPriority: ['c0', 'c5', 'c1', 'c4', 'c10', 'c2'],
    procedureSlotTypes: ['Minor surgery'],
    dailyOverrides: {}, allocationHistory: {},
  };

  // ── Settings ────────────────────────────────────────────────────────────
  const onMap = (list) => Object.fromEntries(list.map((t) => [t, true]));
  const expectedCapacity = Object.fromEntries(DAYS.map((d, i) => [d, { am: nominalUrgent[i].am, pm: nominalUrgent[i].pm }]));
  const routineWeeklyTarget = Math.round(nominalRoutine / 10) * 10;
  const capacityStaffing = { groups: ['gp'], thresholds: { Winscombe: 2, Banwell: 1, Locking: 1 }, totalThreshold: 4 };
  const huddleSettings = {
    slotCategories: { routine: ROUTINE, urgent: URGENT, admin: ['Admin', 'Meeting'], excluded: [] },
    savedSlotFilters: { routine: onMap(ROUTINE), urgent: onMap(URGENT), bloods: onMap(['Blood test']), nurse: onMap(['Nurse appointment', 'Health check', 'Baby clinic']) },
    capacityCards: [
      { id: 'routine', title: 'Routine GP', colour: 'emerald', days: 14 },
      { id: 'nurse', title: 'Nurse appointments', colour: 'teal', days: 14 },
      { id: 'bloods', title: 'Blood tests', colour: 'rose', days: 7 },
    ],
    dutyDoctorSlot: ['Duty doctor'], knownSlotTypes: TYPES, knownClinicians: PEOPLE.map((p) => p[0]), sites: SITES,
    expectedCapacity, routineWeeklyTarget, routineTarget: routineWeeklyTarget,
    capacityStaffing,
    demandCapacity: { conversionRate: 0.25 },
    weekReview: { wardRoundTypes: ['Care home ward round'], activityTypes: ['Registrar tutorial', 'Baby clinic', 'Minor surgery'],
      wardRounds: [{ id: 'wr1', name: 'Sandford Station', days: ['Wednesday'], session: 'am', usual: ['Benedict Okonkwo'] }] },
  };

  // ── Staff plan ──────────────────────────────────────────────────────────
  const trudiFrom = isoAt(TRUDI_OFF_WEEK, 0), trudiTo = isoAt(6, 4);
  const hannahLast = isoAt(HANNAH_LAST[0], HANNAH_LAST[1]);
  const joinDate = isoAt(7, 0), darrenChange = isoAt(-6, 0), meeraChange = isoAt(9, 0);
  const staffPlan = {
    plannedPeople: [{ id: 'p1', name: 'New salaried GP', role: 'Salaried GP', group: 'gp' }],
    events: [
      { id: 'e1', personRef: 'c0', type: 'change', month: monthOf(darrenChange), startDate: darrenChange, sessions: 6, fromSessions: 8, note: 'Dropped Wednesdays' },
      { id: 'e4', personRef: 'c3', type: 'temp_leave', month: monthOf(trudiFrom), toMonth: monthOf(trudiTo), startDate: trudiFrom, endDate: trudiTo, absenceStart: trudiFrom, reason: 'long-term sickness' },
      { id: 'e5', personRef: 'c10', type: 'leave', month: monthOf(hannahLast), startDate: hannahLast, endDate: hannahLast, note: 'Moving to Bristol' },
      { id: 'e6', personRef: 'p1', type: 'join', month: monthOf(joinDate), startDate: joinDate, sessions: 6 },
      { id: 'e7', personRef: 'c4', type: 'change', month: monthOf(meeraChange), startDate: meeraChange, sessions: 5, fromSessions: 7, note: 'Dropping Friday mornings' },
    ],
  };

  // ── Locum spend ─────────────────────────────────────────────────────────
  const dk = (idx, week, dayIdx, slot) => `c${idx}|${isoAt(week, dayIdx)}|${slot}`;
  const spendRates = {
    locums: { c12: [{ from: '1970-01-01', rate: 420 }, { from: isoAt(-5, 0), rate: 450 }], c13: 480 },
    gpExtra: { c5: 320 }, gpExtraDefault: 280,
    // Earlier flat keys, kept so nothing that read them breaks.
    locumSession: 450, salariedSession: 380,
  };
  const spendDecisions = {
    [dk(IDX.benedict, -7, 1, 'M')]: { verdict: 'extra', name: 'Benedict Okonkwo', slotLabel: 'Morning', date: isoAt(-7, 1), by: 'Darren Cox', at: stamp(-44, 14, 5) },
    [dk(IDX.meera, -4, 0, 'M')]: { verdict: 'not', name: 'Meera Patel-Hughes', slotLabel: 'Morning', date: isoAt(-4, 0), by: 'Darren Cox', at: stamp(-25, 11, 30) },
  };

  // ── The practice ────────────────────────────────────────────────────────
  let data = {
    _v4: {
      practiceId: 'p1', practiceSlug: 'winscombe', practiceName: 'Winscombe & Banwell Family Practice',
      practicePostcode: 'BS25 1AF', practiceListSize: 11515, practiceOds: 'L81051', practiceLatitude: 51.316, practiceLongitude: -2.835,
      practiceAdminDistrict: 'North Somerset', practiceOnlineConsultTool: 'askmygp', practiceBuddyCoverPublic: true,
      setupCompletedAt: stamp(-300), dataVersion: 41, demandSettings: null,
      userId: 'u1', userEmail: 'darren.cox@example.nhs.uk', email: 'darren.cox@example.nhs.uk', userFirstName: 'Darren', userLastName: 'Cox', userName: 'Darren Cox',
      myRole: 'owner', role: 'admin', isPlatformAdmin: false, linkedClinicianId: 'c0', linkedClinicianName: 'Darren Cox', markedNonClinical: false,
      practices: [{ id: 'p1', slug: 'winscombe', name: 'Winscombe & Banwell Family Practice', role: 'owner' }],
    },
    role: 'admin',
    clinicians: teamClin,
    weeklyRota, sessionRota, sessionRotaDetail,
    sites: SITES,
    huddleSettings,
    settings: { absentWeight: 2, dayOffWeight: 1 },
    roomAllocation,
    closedDays: { [closedIso]: 'Protected learning time' },
    teamnetUrl: 'https://teamnet.clarity.co.uk/Diary/Sync/Calendar/winscombe-example.ics',
    lastSyncTime: stamp(0, 7, 30),
    savedSlotFilters: null, expectedCapacity: null,
    huddleCsvUploadedAt: stamp(0, 8, 42),
    plannedAbsences: ABSENCES.map(([id, idx, f, t, reason, source]) => ({ id, clinicianId: `c${idx}`, startDate: isoAt(f[0], f[1]), endDate: isoAt(t[0], t[1]), reason, source })),
    dailyOverrides: {},
    huddleMessages: [
      { id: 1, text: 'Flu clinic at Banwell from 14:00, room C. Walk-ins welcome until 16:30.', author: 'Sam Hill', addedAt: stamp(0, 8, 5) },
      { id: 2, text: 'Bloods courier collects at 15:30 today, not 16:00.', author: 'Nina Reid', addedAt: stamp(0, 8, 20) },
      { id: 3, text: 'Phones: the Locking line is diverting to Winscombe until BT have been.', author: 'Sam Hill', addedAt: stamp(-1, 16, 45) },
    ],
    staffPlan,
    allocationHistory: {},
    rotaNotes: {
      c0: { [todayIso]: 'Leaving at 16:00 for the partners meeting.', [isoDays(2)]: 'Teaching the medical student in the morning.' },
      c1: { [isoAt(1, 2)]: 'Minor surgery list in the afternoon.' },
    },
    auditLog: [
      { id: 'al3', type: 'csv', description: 'Appointment report uploaded (19 weeks, 14 clinicians)', timestamp: stamp(0, 8, 42) },
      { id: 'al2', type: 'settings', description: 'Urgent targets updated for Monday and Friday', timestamp: stamp(-6, 12, 10) },
      { id: 'al1', type: 'staff', description: 'Alice Blackwell: annual leave synced from TeamNet', timestamp: stamp(-9, 7, 30) },
    ],
    spendRates, spendDecisions,
    listSize: 11515,
  };

  // Trudi is on long-term sickness: marked the way the Team dialog does it.
  data = applyTransition(data, 'c3', 'long_term_sick', { startDate: trudiFrom, untilDate: trudiTo, by: 'Darren Cox' });
  data.plannedAbsences = data.plannedAbsences.map((a) => (a.source === 'winddown' ? { ...a, id: 'a1', clinicianName: 'Trudi Withey' } : a));
  data.clinicians = data.clinicians.map((c) => (c.windDown ? { ...c, windDown: { ...c.windDown, setAt: stamp(TRUDI_OFF_WEEK * 7, 9, 0) } } : c));
  data.auditLog = data.auditLog.map((e, i) => (/^al/.test(e.id) ? e : { ...e, id: `al-ltc-${i}`, timestamp: stamp(TRUDI_OFF_WEEK * 7, 9, 0) }));

  // One change made by hand: Owen (not in EMIS that day) marked in for a
  // Thursday flu clinic two days after the start of this week.
  const emis = buildEmisAttendance(huddleData, data.clinicians, { today });
  try {
    const r = applyManualPresence(data, isoAt(0, 3), 'Thursday', `c${IDX.owen}`, 'present', { emis, by: 'Darren Cox', at: stamp(-1, 15, 0) });
    data.dailyOverrides = r.dailyOverrides;
  } catch { /* the fixture still stands without it */ }

  // Buddy cover for the next four weeks, from the engine the dashboard runs
  // on load. It breaks ties with Math.random, so pin that while it runs.
  const realRandom = Math.random; let seed = 20261216;
  Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  try {
    const r = regenerateCoverWindow(data, { emis });
    if (r.changed) data = r.data;
  } catch { /* cover simply stays ungenerated */ } finally { Math.random = realRandom; }

  // ── Rows for the tables some sections read straight from the database ───
  const P = 'p1';
  const M = (id, title, type, off, status, extra = {}) => ({ id, practice_id: P, title, meeting_type: type, meeting_date: isoDays(off), start_time: '13:00:00', location: null, attendees: [], status, schedule_id: 's1', ...extra });
  const agenda = ['Minutes of the last meeting', 'Locum budget for the next quarter', 'Salaried GP recruitment', 'Monday triage rota', 'Flu clinic uptake', 'Premises: Banwell roof', 'Staff survey results', 'Any other business'];
  const db = {
    saved_reports: [
      { id: 'sr1', practice_id: P, name: 'Duty sessions by GP, this quarter', config: { grain: 'sessions', num: { statuses: ['booked'] }, denomMode: 'none', groupBy: 'clinician', range: 'last8', chart: 'bars', colourMode: 'multi' }, created_at: stamp(-40), updated_at: stamp(-12) },
      { id: 'sr2', practice_id: P, name: 'Routine fill by site', config: { grain: 'slots', num: { statuses: ['booked'] }, denomMode: 'group', groupBy: 'location', range: 'last8', chart: 'bars', colourMode: 'conditional' }, created_at: stamp(-30), updated_at: stamp(-30) },
      { id: 'sr3', practice_id: P, name: 'Urgent slots offered each week', config: { grain: 'slots', num: { statuses: ['available', 'embargoed', 'booked'] }, denomMode: 'none', groupBy: 'week', range: 'last8next8', chart: 'trend', colourMode: 'single' }, created_at: stamp(-9), updated_at: stamp(-9) },
    ],
    report_favourites: [
      { practice_id: P, user_id: 'u1', ref: 'saved:sr2' }, { practice_id: P, user_id: 'u1', ref: 'preset:fill-by-week' }, { practice_id: P, user_id: 'u1', ref: 'preset:urgent-by-week' },
    ],
    report_schedules: [], report_schedule_items: [], report_email_optouts: [], report_send_log: [],
    week_reviews: [
      { id: 'wr-1', practice_id: P, week_start: isoAt(-1, 0), reviewed_by: 'u1', reviewed_by_name: 'Darren Cox', reviewed_at: stamp(-4, 17, 20), note: 'Tuesday was thin at Banwell; locum booked for the next two.', acknowledged: {}, updated_at: stamp(-4, 17, 20) },
    ],
    day_annotations: [
      { id: 'da1', practice_id: P, date: isoAt(1, 2), note: 'Rosa Lindqvist booked as a locum at Banwell.', updated_at: stamp(-3) },
      { id: 'da2', practice_id: P, date: closedIso, note: 'Protected learning time: closed from 13:00.', updated_at: stamp(-20) },
    ],
    // The Planner keeps its plan in practice_settings.workforce.
    practice_settings: [{
      practice_id: P,
      workforce: {
        activities: [
          ...SHORT.map((d, k) => ({ id: `du${k}`, day: d, session: 'am', label: 'Duty doctor', duration: 'fullday', week: 'all', kind: 'duty', assignedClinicianId: `c${DUTY[k][0]}` })),
          { id: 'tut', day: 'thu', session: 'pm', label: 'Registrar tutorial', duration: 'one', week: 'all', kind: 'teaching', assignedClinicianId: 'c0' },
          { id: 'wr', day: 'wed', session: 'am', label: 'Care home ward round', duration: 'half', week: 'a', kind: 'visit', assignedClinicianId: 'c5' },
        ],
        dutyCapableIds: DUTY_CAPABLE.filter((i) => i !== IDX.trudi).map((i) => `c${i}`),
        thresholds: { over: 12, tight: 20, short: 28, apptsPerSession: 14 },
      },
    }],
    meetings: [
      M('m1', 'Partners meeting', 'partners', 1, 'scheduled'),
      M('m2', 'Clinical governance', 'clinical_governance', 6, 'scheduled', { schedule_id: 's2' }),
      M('m3', 'Partners meeting', 'partners', 15, 'scheduled'),
      M('m3b', 'Winter pressures planning', 'other', 22, 'scheduled', { schedule_id: null, start_time: null }),
      M('m4', 'Partners meeting', 'partners', -6, 'minuted'),
      M('m5', 'Clinical governance', 'clinical_governance', -13, 'minuted', { schedule_id: 's2' }),
      M('m6', 'Practice meeting', 'practice', -20, 'scheduled', { schedule_id: null }),
      M('m7', 'Partners meeting', 'partners', -27, 'cancelled'),
      ...[...Array(6)].map((_, i) => M(`old${i}`, 'Partners meeting', 'partners', -34 - i * 14, 'minuted')),
    ],
    agenda_items: [
      ...agenda.map((t, i) => ({ id: `i${i}`, meeting_id: 'm1', practice_id: P, position: i, title: t, item_status: 'confirmed', outcome: i === 1 ? 'decision' : i === 3 ? 'deferred' : null, minute_note: i === 1 ? 'Agreed to hold the locum budget at this quarter\u2019s level and review in January.' : null })),
      { id: 'i9', meeting_id: 'm1', practice_id: P, position: 9, title: 'Car park resurfacing quote', item_status: 'proposed', added_by_name: 'sam.hill@example.nhs.uk' },
    ],
    meeting_actions: [
      { id: 'ma1', description: 'Agree locum budget for the next quarter', assignee_name: 'Darren Cox', assignee_user_id: 'u1', due_date: isoDays(-3), status: 'open', meeting_id: 'm4', priority: 'high', created_at: stamp(-6) },
      { id: 'ma2', description: 'Advertise salaried GP post', assignee_name: 'Sam Hill', assignee_user_id: 'u2', due_date: isoDays(-1), status: 'in_progress', meeting_id: 'm4', priority: 'normal', created_at: stamp(-6) },
      { id: 'ma3', description: 'Review Monday triage rota', assignee_name: 'Benedict Okonkwo', due_date: isoDays(4), status: 'open', meeting_id: 'm4', priority: 'normal', created_at: stamp(-6) },
      { id: 'ma4', description: 'Flu clinic uptake audit', assignee_name: 'Nina Reid', due_date: isoDays(12), status: 'open', meeting_id: 'm5', priority: 'normal', created_at: stamp(-13) },
      { id: 'ma5', description: 'Update cold chain policy and circulate to all three sites before the next governance meeting', assignee_name: null, due_date: null, status: 'open', meeting_id: 'm5', priority: 'low', created_at: stamp(-13) },
      { id: 'ma6', description: 'Send staff survey', assignee_name: 'Sam Hill', due_date: isoDays(-8), status: 'done', completed_at: stamp(-7), meeting_id: 'm5', priority: 'normal', created_at: stamp(-13) },
      { id: 'ma7', description: 'Book fire safety training', assignee_name: 'Sam Hill', due_date: isoDays(-10), status: 'done', completed_at: stamp(-9), meeting_id: 'm4', priority: 'normal', created_at: stamp(-20) },
      { id: 'ma8', description: 'Chase roofing contractor', assignee_name: 'Sam Hill', due_date: isoDays(9), status: 'open', meeting_id: 'm1', agenda_item_id: 'i5', priority: 'normal', created_at: stamp(-1) },
    ].map((a) => ({ practice_id: P, agenda_item_id: null, ...a })),
    meeting_schedules: [
      { id: 's1', practice_id: P, title: 'Partners meeting', meeting_type: 'partners', cadence: 'fortnightly', day_of_week: 4, start_time: '13:00', anchor_date: isoDays(-60) },
      { id: 's2', practice_id: P, title: 'Clinical governance', meeting_type: 'clinical_governance', cadence: 'monthly_nth', day_of_week: 2, week_of_month: 2, start_time: '13:00', anchor_date: isoDays(-60) },
    ],
    // Who can sign in: what list_practice_members returns.
    members: [
      { user_id: 'u1', email: 'darren.cox@example.nhs.uk', name: 'Darren Cox', role: 'owner', joined_at: stamp(-340), last_sign_in_at: stamp(0, 8, 0), linked_clinician_id: 'c0', linked_clinician_name: 'Darren Cox', marked_non_clinical: false },
      { user_id: 'u2', email: 'sam.hill@example.nhs.uk', name: 'Sam Hill', role: 'practice_manager', joined_at: stamp(-320), last_sign_in_at: stamp(-1, 8, 0), linked_clinician_id: null, linked_clinician_name: null, marked_non_clinical: true },
      { user_id: 'u3', email: 'alice.blackwell@example.nhs.uk', name: 'Alice Blackwell', role: 'user', joined_at: stamp(-290), last_sign_in_at: stamp(-9, 8, 0), linked_clinician_id: 'c1', linked_clinician_name: 'Alice Blackwell', marked_non_clinical: false },
      { user_id: 'u4', email: 'nina.reid@example.nhs.uk', name: 'Nina Reid', role: 'user', joined_at: stamp(-200), last_sign_in_at: null, linked_clinician_id: null, linked_clinician_name: null, marked_non_clinical: false },
    ],
  };

  return { data, huddleData: { ...huddleData, clinicians, allSlotTypes: huddleData.allSlotTypes }, teamClin: data.clinicians, sites: SITES, db };
}
