// Which site each clinician belongs under on the buddy page.
//
// People have no site of their own in the register, so this reads it from
// what EMIS shows: where they are on the day being viewed, otherwise where
// the upload most often has them. A `site` on the clinician wins if one is
// ever set. Pure: no state, no calculation the rest of the app depends on.
import { getClinicianLocationsForDate } from '@/lib/huddle';
import { matchesStaffMember, toHuddleDateStr } from '@/lib/data';

// The practice's own name for a location ("Winscombe Surgery" -> "Winscombe").
function canonical(name, sites) {
  if (!name || typeof name !== 'string' || name.length < 2) return null;
  const lower = name.toLowerCase();
  const hit = (sites || []).find((s) => s?.name && (s.name === name || s.name.toLowerCase().startsWith(lower) || lower.startsWith(s.name.toLowerCase())));
  return hit ? hit.name : name;
}

// { csvName: site } for the place each EMIS name appears most across the upload.
export function usualSites(huddleData) {
  const tally = {};
  for (const ds of huddleData?.dates || []) {
    const locs = getClinicianLocationsForDate(huddleData, ds);
    for (const [name, loc] of Object.entries(locs)) {
      if (typeof loc !== 'string' || loc.length < 2) continue;
      const t = (tally[name] = tally[name] || {});
      t[loc] = (t[loc] || 0) + 1;
    }
  }
  const out = {};
  for (const [name, t] of Object.entries(tally)) {
    out[name] = Object.entries(t).sort((a, b) => b[1] - a[1])[0][0];
  }
  return out;
}

// { clinicianId: siteName | null }
export function siteByClinician({ huddleData, clinicians, sites, dateKey, usual }) {
  const today = huddleData && dateKey ? getClinicianLocationsForDate(huddleData, toHuddleDateStr(new Date(dateKey + 'T12:00:00'))) : {};
  const find = (map, c) => { const k = Object.keys(map).find((n) => matchesStaffMember(n, c)); return k ? map[k] : null; };
  const out = {};
  for (const c of clinicians || []) {
    out[c.id] = canonical(c.site, sites) || canonical(find(today, c), sites) || canonical(find(usual || {}, c), sites) || null;
  }
  return out;
}

// [{ name, colour, people }] in the practice's site order; anyone with no
// site known goes last under a plain heading.
export function groupBySite(clinicians, siteOf, sites, colourOf) {
  const order = (sites || []).map((s) => s.name);
  const groups = new Map();
  for (const c of clinicians) {
    const key = siteOf[c.id] || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const rank = (k) => (k === '' ? 1e6 : order.indexOf(k) === -1 ? 1e5 : order.indexOf(k));
  return [...groups.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([name, people]) => ({ name: name || 'Site not set', colour: name ? colourOf(name) : null, people }));
}
