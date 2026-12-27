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
// single select above the content.

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TabStatusDot } from '../../_lib/SectionStatus';

// Which setup-status key each item reflects (a green or amber dot).
const TAB_STATUS_KEY = {
  details:    'details',
  users:      'team',
  demand:     'demand',
  resources:  'teamnet',
};

// `requires`: view (any member who can open this page), admin, or
// platform_admin. `usedBy` names the pages that read the setting.
const GROUPS = [
  { label: 'Practice', items: [
    { id: 'details', label: 'Details', requires: 'view',
      text: 'The practice name, ODS code, postcode, list size and web address.',
      usedBy: ['Every page', 'Demand model'] },
    { id: 'users', label: 'Users', requires: 'view',
      text: 'Who can sign in to this practice and what each person is allowed to change.',
      usedBy: ['Every page'] },
    { id: 'rooms', label: 'Sites and rooms', requires: 'admin',
      text: 'The rooms at each site, what each is suitable for, and who prefers which.',
      usedBy: ['Rooms'] },
  ] },
  { label: 'Cover and sync', items: [
    { id: 'resources', label: 'TeamNet and imports', requires: 'view',
      text: 'The TeamNet calendar that leave is read from, and the EMIS appointment report that capacity is read from.',
      usedBy: ['Today', 'Buddy cover', 'Capacity planning', 'Reports'] },
    { id: 'buddy-cover', label: 'Buddy rules', requires: 'admin',
      text: 'How cover is shared out when someone is away, and whether the buddy page can be seen without signing in.',
      usedBy: ['Buddy cover', 'Today'] },
  ] },
  { label: 'Capacity', items: [
    { id: 'slot-filters', label: 'Slot filters', requires: 'admin',
      text: 'Choose which EMIS slot types count as urgent and as routine. Set once, used everywhere.',
      usedBy: ['Today', 'Huddle board', 'Capacity planning', 'Week review', 'Reports'] },
    { id: 'demand', label: 'Targets and demand model', requires: 'admin',
      text: 'How many urgent and routine slots count as enough, and the demand history the prediction is built from.',
      usedBy: ['Today', 'Capacity planning'] },
    { id: 'minimums', label: 'Staffing minimums', requires: 'admin',
      text: 'The fewest clinicians each site should have in a session, and which roles count. Days below it are flagged as short.',
      usedBy: ['Capacity planning'] },
    { id: 'ward-rounds', label: 'Ward rounds', requires: 'admin',
      text: 'Which slot types are ward rounds and other set activities, so the week review can check they are covered.',
      usedBy: ['Week review'] },
  ] },
  { label: 'Money', items: [
    { id: 'locum-rates', label: 'Locum rates', requires: 'admin',
      text: 'Session rates by role, used to cost locum cover.',
      usedBy: ['Locum spend'] },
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

export default function PracticeTabs({ canManage, isPlatformAdmin, sectionStatuses = null, children }) {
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
                  className={on ? '' : 'hover:bg-white/5'}
                  style={{
                    ...ITEM_BASE,
                    background: on ? 'var(--sl-mute-soft)' : 'transparent',
                    boxShadow: on ? `inset 3px 0 0 ${t.danger ? 'var(--sl-short)' : 'var(--accent-2)'}` : 'none',
                    color: on ? (t.danger ? 'var(--sl-short-fg)' : 'var(--g-text-max)') : 'var(--g-text-soft)',
                    fontWeight: on ? 500 : 400,
                  }}>
                  <span style={{ flex: 1, minWidth: 0 }}>{t.label}</span>
                  {status && <TabStatusDot complete={status.complete} />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* The menu: one select on a narrow screen */}
      <label className="sl-panel flex lg:hidden" style={{ alignItems: 'center', gap: 10, padding: '6px 6px 6px 16px' }}>
        <span className="sl-k" style={{ flex: 'none' }}>Setting</span>
        <select
          value={current.id}
          onChange={(e) => pickTab(e.target.value)}
          className="sl-in"
          style={{ flex: 1, minWidth: 0, minHeight: 44, padding: '0 10px', fontSize: 15, color: 'var(--g-text-hi)', fontFamily: 'inherit' }}>
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.items.map((t) => {
                const status = statusOf(t.id);
                return <option key={t.id} value={t.id}>{t.label}{status && !status.complete ? ' (to do)' : ''}</option>;
              })}
            </optgroup>
          ))}
        </select>
      </label>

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
                {current.usedBy.map((p) => <span key={p} className="sl-chip sl-chip-mute">{p}</span>)}
              </span>
            </div>
          )}
        </section>
        {tabContent}
      </div>
    </div>
  );
}
