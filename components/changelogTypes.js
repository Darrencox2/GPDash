// The kinds of change a release can list, and how each is labelled. Shared
// by the in-app Changelog and the public /changelog page so the two agree.
// Older releases used a few more words for the same things; they fold into
// the four below.
const KINDS = {
  new: { label: 'New', plural: 'new', tone: 'ok' },
  improved: { label: 'Improved', plural: 'improved', tone: 'over' },
  fixed: { label: 'Fixed', plural: 'fixed', tone: 'tight' },
  note: { label: 'Note', plural: 'notes', tone: 'mute' },
};
const ALIAS = {
  feature: 'new', feat: 'new',
  improvement: 'improved', tweak: 'improved', perf: 'improved',
  fix: 'fixed', security: 'fixed',
  note: 'note', info: 'note', tech: 'note',
};

export const KIND_ORDER = ['new', 'improved', 'fixed', 'note'];
export const kindOf = (type) => ALIAS[type] || 'note';
export const kindMeta = (type) => KINDS[kindOf(type)];

// [['new', 3], ['fixed', 2]] for a release, in a fixed order.
export function countKinds(changes) {
  const n = {};
  (changes || []).forEach((c) => { const k = kindOf(c.type); n[k] = (n[k] || 0) + 1; });
  return KIND_ORDER.filter((k) => n[k]).map((k) => [k, n[k], KINDS[k]]);
}

// "27 December 2026" from "2026-12-27"; the raw text if it is not a date.
export function releaseDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}
