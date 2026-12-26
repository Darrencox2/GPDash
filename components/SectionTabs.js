'use client';
import { NAV_ITEMS } from '@/components/Sidebar';
import { canEditPracticeData } from '@/lib/permissions';

// The tabs for the place you are in. A sidebar item is a place; its tabs
// are the views of that place. Today has Overview, Briefing and the wall
// board because they are one day laid out three ways, and Capacity planning
// has the month, the week and the week review because they read the same
// weeks. Renders nothing for a place with a single view.
export function tabsFor(activeSection, data) {
  const item = NAV_ITEMS.find((it) => (it.children || []).some((c) => c.id === activeSection));
  if (!item) return [];
  // Rooms is offered once a practice has rooms set up, and to the people
  // who can set them up. Everyone else would only meet an empty page.
  const hasRooms = (data?.roomAllocation?.sites || []).length > 0;
  return item.children.filter((c) => {
    if (c.requires === 'admin' && !canEditPracticeData(data)) return false;
    return c.id !== 'room-dashboard' || hasRooms || canEditPracticeData(data) || activeSection === 'room-dashboard';
  });
}

export default function SectionTabs({ activeSection, onSelect, data }) {
  const tabs = tabsFor(activeSection, data);
  if (tabs.length < 2) return null;
  return (
    <div role="tablist" aria-label="Views" className="flex flex-nowrap overflow-x-auto gap-0.5 p-0.5 mb-4 w-fit max-w-full"
      style={{ background: 'var(--g-tile)', border: '1px solid var(--g-border-2)', borderRadius: 'var(--r-lg)' }}>
      {tabs.map((t) => {
        const active = t.id === activeSection;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={active} onClick={() => onSelect(t.id)}
            className="transition-colors"
            style={{
              minHeight: 36, padding: '0 14px', borderRadius: 'var(--r-md)', fontSize: 13, whiteSpace: 'nowrap', flexShrink: 0,
              fontWeight: active ? 600 : 500,
              background: active ? 'var(--g-text-hi)' : 'transparent',
              color: active ? 'var(--app-bg)' : 'var(--g-text-soft)',
            }}>
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
