// Settings that are edited on the page they affect.
//
// Staffing minimums, ward rounds, locum rates and rooms are set beside the
// numbers they change, because that is where you can see what a change
// does. Each has its own entry in the settings menu; this draws the panel
// for one of them: what it does, what is set now (read from the settings
// the page has already loaded, where they hold it), and one button that
// opens the page with the editor ready. The editors themselves have not
// moved and nothing is stored differently.

import { STAFF_GROUP_LABELS } from '@/lib/site-staffing';
import { currentRate } from '@/lib/spend';
import { Facts } from './parts';

// Plain values cannot cross from a client module into this server-rendered
// one, so the two shared measures are repeated here.
const PAD = { padding: '14px 20px 18px' };
const PROSE = { margin: 0, lineHeight: 1.55, maxWidth: '70ch' };

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const money = (n) => `£${Number(n).toLocaleString('en-GB', { maximumFractionDigits: 2 })}`;
const DAY_SHORT = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun' };
const SESSION_WORD = { am: 'morning', pm: 'afternoon', any: 'any time' };

// ─── What is set now ────────────────────────────────────────────────
// Each returns { items: [[label, value]], empty: sentence } from settings
// the route already holds. No summary means the page did not load it.

function minimumsNow(huddleSettings) {
  const cs = huddleSettings?.capacityStaffing || {};
  const groups = Array.isArray(cs.groups) && cs.groups.length ? cs.groups : ['gp'];
  const sites = Object.entries(cs.thresholds || {}).filter(([, n]) => Number(n) > 0);
  const total = Number(cs.totalThreshold) > 0 ? Number(cs.totalThreshold) : null;
  if (sites.length === 0 && total == null) {
    return { items: [], empty: 'No minimum is set yet, so no day is flagged as short of staff.' };
  }
  return {
    items: [
      ['Who counts', groups.map((g) => STAFF_GROUP_LABELS[g] || g).join(', ')],
      ...sites.map(([site, n]) => [site, `At least ${n} each day`]),
      ['Whole practice', total != null ? `At least ${total} each day` : null],
    ],
  };
}

function wardRoundsNow(huddleSettings) {
  const wr = huddleSettings?.weekReview || {};
  const rounds = Array.isArray(wr.wardRounds) ? wr.wardRounds : [];
  const types = Array.isArray(wr.wardRoundTypes) ? wr.wardRoundTypes : [];
  const activities = Array.isArray(wr.activityTypes) ? wr.activityTypes : null;
  if (rounds.length === 0 && types.length === 0 && !activities) {
    return { items: [], empty: 'Nothing has been set yet. Until it is, Week review suggests ward round and activity slot types from their names in the EMIS report, and expects no particular round.' };
  }
  return {
    items: [
      ...rounds.map((r) => [
        r.name || 'Ward round',
        [
          (r.days || []).map((d) => DAY_SHORT[d] || d).join(', ') || 'No day chosen',
          SESSION_WORD[r.session] || null,
          (r.usual || []).length ? `usually ${r.usual.join(', ')}` : null,
        ].filter(Boolean).join(', '),
      ]),
      ['Expected rounds', rounds.length === 0 ? 'None set' : null],
      ['Ward round slot types', types.length ? types.join(', ') : 'Suggested from the EMIS report'],
      ['Activity slot types', activities ? (activities.length ? plural(activities.length, 'slot type') : 'None') : 'Suggested from the EMIS report'],
    ],
  };
}

function locumRatesNow(spendRates) {
  const r = spendRates || {};
  const locums = Object.values(r.locums || {}).map(currentRate).filter((n) => n > 0);
  const own = Object.values(r.gpExtra || {}).map(currentRate).filter((n) => n > 0);
  const def = currentRate(r.gpExtraDefault);
  if (locums.length === 0 && own.length === 0 && !(def > 0)) {
    return { items: [], empty: 'No rates are set yet, so Locum spend counts sessions but cannot cost them.' };
  }
  const lo = Math.min(...locums), hi = Math.max(...locums);
  return {
    items: [
      ['Locums with a rate', locums.length ? `${locums.length}, ${lo === hi ? money(lo) : `${money(lo)} to ${money(hi)}`} a session` : 'None'],
      ['GP extra sessions', def > 0 ? `${money(def)} a session unless a GP has their own rate` : 'No practice-wide rate'],
      ['GPs with their own rate', own.length ? String(own.length) : null],
    ],
  };
}

export const PAGE_SETTINGS = [
  { key: 'minimums', title: 'Staffing minimums', section: 'huddle-forward-week', button: 'Open in Capacity planning', page: 'the week view of Capacity planning',
    text: 'The fewest clinicians who should be in on a day, at each site and across the practice, and which staff groups count towards it. A day with fewer is flagged as short on Capacity planning.',
    now: ({ huddleSettings }) => minimumsNow(huddleSettings) },
  { key: 'ward-rounds', title: 'Ward rounds', section: 'week-review', button: 'Open in Week review', page: 'Week review',
    text: 'The ward rounds the practice expects each week, who usually does them, and which EMIS slot types mean a ward round or another set activity. Week review uses this to check that each round is covered.',
    now: ({ huddleSettings }) => wardRoundsNow(huddleSettings) },
  { key: 'locum-rates', title: 'Locum rates', section: 'spend', button: 'Open in Locum spend', page: 'Locum spend',
    text: 'What a session costs: a rate for each locum, and a rate for extra sessions worked by the practice GPs. A new rate applies from the day it is set, so months already worked keep the rate in force at the time.',
    now: ({ spendRates }) => locumRatesNow(spendRates) },
  { key: 'rooms', title: 'Sites and rooms', section: 'room-settings', button: 'Open Rooms', page: 'Rooms',
    text: 'The rooms at each site, what each is suitable for, and who prefers which. Rooms uses them to give every clinician a room for each session.',
    now: null },
];

// `only` names the one setting to draw (as the settings menu does); with
// none, all four are drawn, each under its own name.
export default function PageSettingsIndex({ practiceSlug, only = null, huddleSettings = null, spendRates = null }) {
  const items = only ? PAGE_SETTINGS.filter((x) => x.key === only) : PAGE_SETTINGS;
  if (items.length === 0) return null;
  return (
    <>
      {items.map((it) => {
        const now = it.now ? it.now({ huddleSettings, spendRates }) : null;
        return (
          <section key={it.key} className="sl-panel">
            <div className="sl-head">
              <h3 className="sl-title">{only ? (now ? 'Set now' : 'Where it is edited') : it.title}</h3>
              <a className="sl-btn sl-btn-primary" href={`/p/${practiceSlug}?section=${it.section}&open=${it.key}`}>{it.button}</a>
            </div>
            <div style={PAD}>
              <p style={{ ...PROSE, marginBottom: now ? 14 : 10 }}>{it.text}</p>
              {now && now.items.length > 0 && <Facts items={now.items} />}
              {now && now.items.length === 0 && <p className="sl-d" style={PROSE}>{now.empty}</p>}
              <p className="sl-d" style={{ ...PROSE, fontSize: 13, marginTop: 14 }}>
                This is edited on {it.page}, beside the numbers it changes, so you can see what a change does as you make it. The button opens that page with the editor ready.
              </p>
            </div>
          </section>
        );
      })}
      {(!only || only === 'rooms') && (
        <p className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, margin: 0 }}>
          The team itself (roles, working days and status) is under{' '}
          <a className="sl-link" href={`/p/${practiceSlug}?section=team-people`}>Team, People</a>.
        </p>
      )}
    </>
  );
}
