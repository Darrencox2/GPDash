// Noticeboard notices and when they stop showing.
// A notice may carry `until`, a local date (YYYY-MM-DD): the last day it is
// shown. One without it stays until someone deletes it, which is how every
// notice posted before expiry existed behaves.

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The notices still showing on a given day (a Date; today when left out).
export function liveNotices(messages, on = new Date()) {
  const day = iso(on);
  return (Array.isArray(messages) ? messages : []).filter((m) => !m?.until || m.until >= day);
}

// The choices offered when posting, worked out from today. `until` is the
// last day shown, or null for a notice that stays until deleted.
export function noticeUntilOptions(today = new Date()) {
  const at = (n) => { const d = new Date(today); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
  const dow = at(0).getDay();
  // The next working day: Monday from a Friday or a weekend.
  const toNext = dow === 5 ? 3 : dow === 6 ? 2 : 1;
  const opts = [
    { id: 'today', label: 'Today only', until: iso(at(0)) },
    { id: 'next', label: toNext === 1 ? 'Until the end of tomorrow' : 'Until the end of Monday', until: iso(at(toNext)) },
  ];
  // Friday of this week, when that is further off than the next working day.
  if (dow >= 1 && dow <= 3) opts.push({ id: 'week', label: 'Until the end of Friday', until: iso(at(5 - dow)) });
  opts.push({ id: 'seven', label: 'For a week', until: iso(at(7)) });
  opts.push({ id: 'none', label: 'Until someone deletes it', until: null });
  return opts;
}

// "Fri 8 Jan" for an until date, for the line under a notice.
export function noticeUntilLabel(until) {
  if (!until) return '';
  const d = new Date(`${until}T00:00:00`);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

// ── Routine capacity rings ────────────────────────────────────────
// Each of the four windows is coloured by the share of its routine slots
// still free. Nearer weeks are always fuller, so each window has its own
// pair of marks: green at or above `ok` per cent free, red below `tight`,
// amber between. A practice can set its own in the Routine capacity cog.
export const RING_DEFAULTS = [
  { ok: 20, tight: 8 },
  { ok: 35, tight: 15 },
  { ok: 50, tight: 20 },
  { ok: 60, tight: 30 },
];

const pctOf = (v, fallback) => { const n = Math.round(Number(v)); return Number.isFinite(n) && v !== '' && v !== null ? Math.min(100, Math.max(0, n)) : fallback; };

// The marks in force: the saved ones where they are usable, the defaults
// otherwise. The red mark can never sit above the green one.
export function ringThresholds(saved) {
  return RING_DEFAULTS.map((def, i) => {
    const s = Array.isArray(saved) ? saved[i] : null;
    const ok = pctOf(s?.ok, def.ok);
    const tight = Math.min(pctOf(s?.tight, def.tight), ok);
    return { ok, tight };
  });
}

export const ringState = (pct, { ok, tight }) => (pct >= ok ? 'ok' : pct >= tight ? 'tight' : 'short');
