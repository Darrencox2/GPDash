'use client';

// PracticeTabs — the settings menu and the chosen setting beside it.
//
// The menu is a column grouped under small headings (Practice, Cover and
// sync, Capacity, Money, Audit); the current item carries the accent bar.
// To its right: a header panel saying what the setting does and which
// pages read it, then the setting's own panels (passed in as `children`,
// an object keyed by item id).
//
// The chosen item is held in the URL (?tab=...) so refresh, bookmarks and
// links from emails keep working. Below 1024px the column becomes a
// single select that stays at the top of the screen as the page scrolls.

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

// Which setup-status key each item reflects (unfinished ones say To do).
const TAB_STATUS_KEY = {
  details:    'details',
  users:      'team',
  demand:     'demand',
  resources:  'teamnet',
};

// `requires`: view (any member who can open this page), admin, or
// platform_admin. `usedBy` names what reads the setting, checked against
// the code: [label, dashboard section id] is a link to that page,
// [label, null, settings item id] a link within Settings, [label] no link.
const P = {
  today: ['Today', 'huddle-today'],
  briefing: ['Briefing', 'briefing'],
  wall: ['Wall board', 'wall-board'],
  buddy: ['Buddy cover', 'buddy-cover'],
  capacity: ['Capacity planning', 'huddle-forward'],
  review: ['Week review', 'week-review'],
  rooms: ['Rooms', 'room-dashboard'],
  staff: ['Staff changes', 'staff-changes'],
  planner: ['Planner', 'workforce-planner'],
  reports: ['Reports', 'reporting'],
  spend: ['Locum spend', 'spend'],
  rota: ['My rota', 'huddle-rota'],
};
const GROUPS = [
  { label: 'Practice', items: [
    { id: 'details', label: 'Details', requires: 'view',
      text: 'The practice name, ODS code, postcode, list size and web address.',
      usedBy: [['Every page'], ['Demand model', null, 'demand']] },
    { id: 'users', label: 'Users', requires: 'view',
      text: 'Who can sign in to this practice and what each person is allowed to change.',
      usedBy: [['Every page']] },
    { id: 'rooms', label: 'Sites and rooms', requires: 'admin',
      text: 'The rooms at each site, what each is suitable for, and who prefers which.',
      usedBy: [P.rooms] },
  ] },
  { label: 'Cover and sync', items: [
    { id: 'resources', label: 'TeamNet and imports', requires: 'view',
      text: 'The TeamNet calendar that leave is read from, and the EMIS appointment report that capacity is read from.',
      usedBy: [P.today, P.buddy, P.capacity, P.review, P.staff, P.rota, P.reports] },
    { id: 'buddy-cover', label: 'Buddy rules', requires: 'admin',
      text: 'How cover is shared out when someone is away, and whether the buddy page can be seen without signing in.',
      usedBy: [P.buddy, ['Public buddy page']] },
  ] },
  { label: 'Capacity', items: [
    { id: 'slot-filters', label: 'Slot filters', requires: 'admin',
      text: 'Choose which EMIS slot types count as urgent and as routine. Set once, used everywhere.',
      usedBy: [P.today, P.briefing, P.wall, P.capacity, P.review, P.rota, P.reports] },
    { id: 'demand', label: 'Targets and demand model', requires: 'admin',
      text: 'How many urgent and routine slots count as enough, and the demand history the prediction is built from.',
      usedBy: [P.today, P.briefing, P.wall, P.capacity, P.review, P.planner] },
    { id: 'minimums', label: 'Staffing minimums', requires: 'admin',
      text: 'The fewest clinicians who should be in each day, and which staff groups count. Days below it are flagged as short.',
      usedBy: [P.capacity] },
    { id: 'ward-rounds', label: 'Ward rounds', requires: 'admin',
      text: 'The ward rounds expected each week and the slot types that mean one, so cover for them can be checked.',
      usedBy: [P.review, P.planner] },
  ] },
  { label: 'Money', items: [
    { id: 'locum-rates', label: 'Locum rates', requires: 'admin',
      text: 'What a session costs for each locum and for extra sessions worked by the practice GPs.',
      usedBy: [P.spend] },
  ] },
  { label: 'Audit', items: [
    { id: 'activity', label: 'Activity', requires: 'admin',
      text: 'What has been changed in this practice, when, and by whom.',
      usedBy: [] },
    { id: 'danger', label: 'Danger zone', requires: 'platform_admin', danger: true,
      text: 'Clearing data and deleting the practice. Platform admins only; none of it can be undone.',
      usedBy: [] },
  ] },
];

// Older links used ?tab=pages for the list of page settings.
const ALIASES = { pages: 'slot-filters' };

const ITEM_BASE = { minHeight: 44, display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', borderRadius: 9, width: '100%', textAlign: 'left', border: 0, cursor: 'pointer', fontSize: 14, fontFamily: 'inherit', lineHeight: 1.3 };

export default function PracticeTabs({ canManage, isPlatformAdmin, practiceSlug, sectionStatuses = null, children }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab');
  const urlTab = rawTab ? (ALIASES[rawTab] || rawTab) : null;
  const [activeTab, setActiveTab] = useState(urlTab || 'details');

  // Sync URL → state on browser back/forward
  useEffect(() => {
    if (urlTab && urlTab !== activeTab) setActiveTab(urlTab);
  }, [urlTab]); // eslint-disable-line react-hooks/exhaustive-deps

  // Filter the menu by role; drop a group left with nothing in it.
  const allowed = (t) => {
    if (t.requires === 'platform_admin') return isPlatformAdmin;
    if (t.requires === 'admin') return canManage;
    return true;
  };
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length > 0);
  const visible = groups.flatMap((g) => g.items);

  function pickTab(tabId) {
    setActiveTab(tabId);
    // Update URL without full page reload
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tabId);
    router.replace(`?${params.toString()}`, { scroll: false });
  }

  // The chosen item must be one this person can see.
  const current = visible.find((t) => t.id === activeTab) || visible[0] || GROUPS[0].items[0];
  const tabContent = children?.[current.id] || null;
  const statusOf = (id) => {
    const key = TAB_STATUS_KEY[id];
    return key && sectionStatuses ? sectionStatuses[key] : null;
  };

  return (
    <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: '236px minmax(0, 1fr)', alignItems: 'start' }}>
      {/* Hover and link styling for the menu and the Used by chips */}
      <style>{`
        .st-item:hover { background: var(--sl-mute-soft) !important; color: var(--g-text-hi) !important; }
        a.st-chip, button.st-chip { min-height: 32px; padding-top: 0; padding-bottom: 0; text-decoration: none; cursor: pointer; font-family: inherit; border: 1px solid var(--sl-btn-bd); }
        @media (max-width: 1023px) { a.st-chip, button.st-chip { min-height: 44px; padding-left: 12px; padding-right: 12px; } }
        a.st-chip:hover, button.st-chip:hover { border-color: var(--accent-2); color: var(--g-text-max); }
      `}</style>
      {/* The menu: a column on a wide screen */}
      <nav aria-label="Settings" className="sl-panel hidden lg:flex" style={{ padding: '4px 8px 10px', flexDirection: 'column' }}>
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label} style={{ display: 'flex', flexDirection: 'column' }}>
            <span className="sl-k" style={{ padding: '12px 12px 4px' }}>{g.label}</span>
            {g.items.map((t) => {
              const on = t.id === current.id;
              const status = statusOf(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-current={on ? 'page' : undefined}
                  onClick={() => pickTab(t.id)}
                  className={on ? '' : 'st-item'}
                  style={{
                    ...ITEM_BASE,
                    background: on ? 'var(--sl-mute-soft)' : 'transparent',
                    boxShadow: on ? `inset 3px 0 0 ${t.danger ? 'var(--sl-short)' : 'var(--accent-2)'}` : 'none',
                    color: on ? (t.danger ? 'var(--sl-short-fg)' : 'var(--g-text-max)') : 'var(--g-text-soft)',
                    fontWeight: on ? 500 : 400,
                  }}>
                  <span style={{ flex: 1, minWidth: 0 }}>{t.label}</span>
                  {status && !status.complete && <span className="sl-chip sl-chip-tight" style={{ fontSize: 12 }}>To do</span>}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* The menu: one select on a narrow screen, kept in view while scrolling */}
      <div className="sl-panel flex lg:hidden"
        style={{ position: 'sticky', top: 8, zIndex: 20, alignItems: 'center', gap: 10, padding: '6px 6px 6px 16px', boxShadow: '0 6px 18px rgba(0, 0, 0, 0.22)' }}>
        <label htmlFor="settings-menu" className="sl-k" style={{ flex: 'none' }}>Setting</label>
        <select
          id="settings-menu"
          value={current.id}
          onChange={(e) => pickTab(e.target.value)}
          style={{ flex: 1, minWidth: 0, minHeight: 44, padding: '0 10px', borderRadius: 10, border: '1px solid var(--sl-btn-bd)', background: 'var(--g-field)', fontSize: 16, color: 'var(--g-text-hi)', fontFamily: 'inherit', cursor: 'pointer' }}>
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.items.map((t) => {
                const status = statusOf(t.id);
                return <option key={t.id} value={t.id}>{t.label}{status && !status.complete ? ' (to do)' : ''}</option>;
              })}
            </optgroup>
          ))}
        </select>
      </div>

      {/* The chosen setting */}
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <section className="sl-panel" style={{ padding: '16px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 24px', borderColor: current.danger ? 'var(--sl-short)' : undefined }}>
          <div style={{ flex: '1 1 320px', lineHeight: 1.4, minWidth: 0 }}>
            <h2 className="sl-h" style={{ margin: 0, fontSize: 20, fontWeight: 500, color: current.danger ? 'var(--sl-short-fg)' : 'var(--g-text-max)' }}>{current.label}</h2>
            <span className="sl-d">{current.text}</span>
          </div>
          {current.usedBy.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
              <span className="sl-k">Used by</span>
              <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {current.usedBy.map(([name, section, tab]) => (
                  section && practiceSlug
                    ? <a key={name} className="sl-chip sl-chip-mute st-chip" href={`/p/${practiceSlug}?section=${section}`}>{name}</a>
                    : tab && visible.some((t) => t.id === tab)
                      ? <button key={name} type="button" className="sl-chip sl-chip-mute st-chip" onClick={() => pickTab(tab)}>{name}</button>
                      : <span key={name} className="sl-chip sl-chip-mute">{name}</span>
                ))}
              </span>
            </div>
          )}
        </section>
        {tabContent}
      </div>
    </div>
  );
}
