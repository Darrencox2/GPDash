'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import GPDashLogo from './GPDashLogo';
import { APP_VERSION } from '@/lib/version';
import { canEditPracticeData, isLeadership } from '@/lib/permissions';

// Derive a 2-letter tile string from a practice name. Strips stop-words
// ("the", "and", "&") and common practice suffixes ("Family", "Practice",
// "Surgery", "Centre", "Clinic", "Medical", "Health") so initials reflect
// the distinctive part of the name:
//   "Winscombe & Banwell Family Practice" → "WB"
//   "Manor Park Surgery"                  → "MP"
//   "The Old Surgery"                     → "OL"
//   "Acme Medical Centre"                 → "AC"
function practiceInitials(name) {
  if (!name) return '?';
  const stop = new Set(['the', 'and', 'of', '&']);
  const skip = new Set(['family', 'medical', 'practice', 'surgery', 'centre', 'center', 'clinic', 'health']);
  const words = name.split(/\s+/).filter(w => {
    const lw = w.toLowerCase();
    return w && !stop.has(lw) && !skip.has(lw);
  });
  if (words.length === 0) return name.slice(0, 2).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

// The sidebar is a list of places. A place with more than one view lists
// them as `children`; those are drawn as tabs at the top of the page by
// SectionTabs, not as nested sidebar rows, so the rail stays eight items
// tall. A parent is lit for any of its children. The section ids are the
// ones that have always been used, so old links and bookmarks still land.
// Outline icons, as drawn in the designs. Today is the one filled mark.
const LINE_ICONS = {
  'huddle-today': 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z',
  'buddy-cover': 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  'huddle-forward': 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  'team-people': 'M3 3h18v18H3zM3 9h18M9 21V9',
  'reporting': 'M3 3v18h18M7 16v-5M12 16V8M17 16V7',
  'spend': 'M18 20H6c2-2 3-4 3-7 0-4-1-9 4-9 2 0 3 1 4 3M6 13h8',
  'meetings': 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  'huddle-rota': 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
};
function NavIcon({ item, ink, active }) {
  const line = LINE_ICONS[item.id];
  if (!line) return <svg width="18" height="18" viewBox="0 0 24 24" fill={ink} style={{ opacity: active ? 1 : 0.7, flexShrink: 0 }}><path d={item.icon} /></svg>;
  const solid = item.id === 'huddle-today';
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill={solid ? ink : 'none'} stroke={solid ? 'none' : ink} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d={line} />
    </svg>
  );
}

export const NAV_ITEMS = [
  // Today is one day laid out three ways: the working page, the sheet for
  // the morning huddle, and the wall board for a big screen.
  { id: 'huddle-today', section: null, label: 'Today', colour: 'var(--state-ok)',
    icon: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
    children: [
      { id: 'huddle-today', label: 'Overview' },
      { id: 'briefing', label: 'Briefing' },
      { id: 'wall-board', label: 'Wall board' },
    ] },
  { id: 'buddy-cover', section: null, label: 'Buddy cover', colour: 'var(--c-violet)',
    icon: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z' },

  { id: '_planning', section: 'PLANNING' },
  // The month, the week and the week review read the same weeks. The
  // review asks a different question of them - verdicts and a sign-off
  // rather than numbers - which makes it a view, not a separate place.
  { id: 'huddle-forward', section: 'PLANNING', label: 'Capacity planning', colour: '#818cf8',
    icon: 'M19 4h-1V2h-2v2H8V2H6v2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10zM5 8V6h14v2H5zm2 4h5v5H7v-5z',
    children: [
      { id: 'huddle-forward', label: 'Monthly' },
      { id: 'huddle-forward-week', label: 'Weekly' },
      { id: 'week-review', label: 'Week review' },
      { id: 'room-dashboard', label: 'Rooms' },
    ] },
  // Everything about who works when: the people themselves, what is about
  // to change, and how the normal week is built.
  { id: 'team-people', section: 'PLANNING', label: 'Team', colour: 'var(--c-purple-2)',
    icon: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h9v-2.5c0-1.48.81-2.61 1.97-3.45A11 11 0 008 13zm11 1l1.5 3H22l-2.5 2 1 3.5L18 20l-2.5 2.5 1-3.5L14 17h2.5L18 14z',
    children: [
      // People is the editable team list, so it is for managers; everyone
      // else lands on Staff changes (see navigate in DashboardClient).
      { id: 'team-people', label: 'People', requires: 'admin' },
      { id: 'staff-changes', label: 'Staff changes' },
      { id: 'workforce-planner', label: 'Planner' },
    ] },

  { id: '_insight', section: 'INSIGHT' },
  { id: 'reporting', section: 'INSIGHT', label: 'Reports', colour: 'var(--c-violet)',
    icon: 'M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z' },
  { id: 'spend', section: 'INSIGHT', label: 'Locum spend', colour: 'var(--c-amber-2)', requires: 'admin',
    icon: 'M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z' },
  { id: 'meetings', section: 'INSIGHT', label: 'Meetings', colour: '#f0abfc', requires: 'leadership',
    icon: 'M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-2 12H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z' },

  { id: '_personal', section: 'PERSONAL' },
  { id: 'huddle-rota', section: 'PERSONAL', label: 'My rota', colour: 'var(--c-blue-2)',
    icon: 'M19 4h-1V2h-2v2H8V2H6v2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10zM5 8V6h14v2H5zm2 4h5v5H7v-5z' },
  // Practice settings is not a place you go during the day, so it is not
  // in the list: managers reach it from the cog beside the practice name.
];

export default function Sidebar({ activeSection, setActiveSection, sidebarOpen, setSidebarOpen, data, onNavigate }) {
  // Theme toggle. The actual data-theme attribute is applied pre-paint by a
  // script in the root layout (reading localStorage) to avoid a flash; here we
  // just read the current value on mount and flip it on click.
  const [theme, setTheme] = useState('dark');
  useEffect(() => {
    setTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  }, []);
  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    try {
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('gpdash-theme', next);
    } catch (e) {}
  };
  // Reader scale. Same shape as the theme toggle above: the attribute is
  // applied pre-paint by the root layout script, so this only reads the
  // current value on mount and writes on change. Stored per browser, so one
  // person can run the app larger without changing it for anyone else.
  const ZOOMS = [
    { id: 'compact', label: 'Compact', hint: 'Smaller text and controls' },
    { id: 'default', label: 'Default', hint: 'The standard size' },
    { id: 'large',   label: 'Large',   hint: 'Larger text and controls' },
  ];
  const [zoom, setZoom] = useState('default');
  useEffect(() => {
    const z = document.documentElement.getAttribute('data-zoom');
    setZoom(z === 'compact' || z === 'large' ? z : 'default');
  }, []);
  const applyZoom = (next) => {
    setZoom(next);
    try {
      document.documentElement.setAttribute('data-zoom', next);
      localStorage.setItem('gpdash-zoom', next);
    } catch (e) {}
  };

  // The footer menu. Closes on Escape or a click anywhere else.
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    const onClick = (e) => { if (!e.target.closest?.('[role="menu"], [aria-haspopup="menu"]')) setMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [menuOpen]);

  const router = useRouter();
  const practiceSlug = data?._v4?.practiceSlug;
  const practiceName = data?._v4?.practiceName || null;
  const myRole = data?._v4?.myRole || null;
  const ROLE_LABELS = { owner: 'Owner', partner: 'Partner', practice_manager: 'Practice manager', admin: 'Admin', user: 'User', clinician: 'Clinician', receptionist: 'Receptionist' };
  const roleLabel = myRole ? (ROLE_LABELS[myRole] || (myRole.charAt(0).toUpperCase() + myRole.slice(1))) : null;
  const initials = practiceName ? practiceInitials(practiceName) : '';

  // Click handler logic:
  //   - If item.external (e.g. 'practice-settings'), navigate to a separate route
  //     regardless of which mode the sidebar is in
  //   - If onNavigate provided (sidebar is on a non-dashboard page), use it for
  //     all other items so they navigate to the dashboard with the right section
  //   - Otherwise (default — on dashboard) use setActiveSection for in-page state
  // On phones the drawer must start closed — both shells initialise
  // sidebarOpen=true, which on first load covered the page with the
  // nav and scrim on mobile.
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setSidebarOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleItemClick = (item) => {
    if (item.id === 'practice-settings' && practiceSlug) {
      router.push(`/v4/practice/${practiceSlug}`);
      if (window.innerWidth < 1024) setSidebarOpen(false);
      return;
    }
    if (onNavigate) {
      onNavigate(item.id);
      if (window.innerWidth < 1024) setSidebarOpen(false);
      return;
    }
    setActiveSection(item.id);
    if (window.innerWidth < 1024) setSidebarOpen(false);
  };

  const handleVersionClick = () => {
    if (onNavigate) {
      onNavigate('changelog');
    } else {
      setActiveSection('changelog');
    }
  };

  // Role-aware nav: drop admin-only items if the user can't edit practice data,
  // then drop section dividers that no longer have any items below them.
  const canEdit = canEditPracticeData(data);
  const canLead = isLeadership(data);
  const filteredNav = (() => {
    const items = NAV_ITEMS.filter(item => {
      if (item.requires === 'admin' && !canEdit) return false;
      if (item.requires === 'leadership' && !canLead) return false;
      return true;
    });
    // Drop any section divider whose section has no following entries before
    // the next divider. Walk backwards: an empty section produces a divider
    // immediately followed by another divider (or end of list).
    const result = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const next = items[i + 1];
      const isDivider = item.id?.startsWith('_');
      const nextIsDivider = !next || next.id?.startsWith('_');
      if (isDivider && nextIsDivider) continue;  // empty section → skip
      result.push(item);
    }
    return result;
  })();

  return (
    <>
      {sidebarOpen && <div className="fixed inset-0 bg-black/40 z-30 lg:hidden" onClick={() => setSidebarOpen(false)} />}

      <aside className={`
        fixed lg:sticky top-0 left-0 h-screen z-40 lg:z-auto
        ${sidebarOpen ? 'w-[232px]' : 'w-0 lg:w-14'}
        flex-shrink-0 transition-all duration-200 overflow-hidden
      `} style={{ background: 'var(--sb-bg)', borderRight: '1px solid var(--sb-border)' }}>
        <div className="h-full flex flex-col w-[232px] lg:w-auto">
          {/* Logo */}
          <div className="px-3 pt-4 pb-2">
            {sidebarOpen ? (
              <GPDashLogo size="sidebar" />
            ) : (
              <div className="flex justify-center">
                <GPDashLogo size="sidebar-collapsed" />
              </div>
            )}
          </div>

          {/* Navigation */}
          <nav className="flex-1 overflow-y-auto py-2" style={{ padding: '8px 10px' }}>
            {filteredNav.map(item => {
              // Section divider
              if (item.id.startsWith('_')) {
                if (!sidebarOpen) return <div key={item.id} className="mx-2 my-2" style={{height:1,background:'var(--sb-divider)'}} />;
                // A label, not a rule. The rules were a fourth kind of line on
                // the page and the eye does not need them to see a gap.
                return (
                  <div key={item.id} style={{ fontSize: 12, fontWeight: 500, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--sb-text-mid)', padding: '14px 14px 4px' }}>
                    {item.section}
                  </div>
                );
              }

              const kids = item.children || [];
              // A parent counts as active for any of its children, so the
              // branch stays lit whichever view you are on.
              const inBranch = kids.some(c => c.id === activeSection);
              const isActive = activeSection === item.id || inBranch;
              // Icons are one ink, lit only on the active row, and the active
              // row is the accent. Colour on this column was competing with
              // the capacity states, which are the colours that mean something.
              const activeStyle = isActive ? {
                background: 'rgba(255,255,255,0.07)',
                boxShadow: 'inset 3px 0 0 #818cf8',
              } : {};
              const iconInk = isActive ? '#ffffff' : 'var(--sb-text-mid)';

              // Collapsed mode
              if (!sidebarOpen) {
                return (
                  <button key={item.id} onClick={() => handleItemClick(item)}
                    aria-current={isActive ? 'page' : undefined}
                    className="w-full flex justify-center py-2 rounded-lg mb-0.5 transition-colors hover:bg-white/5"
                    style={activeStyle} title={item.label}>
                    <NavIcon item={item} ink={iconInk} active={isActive} />
                    {item.badge && <div style={{position:'absolute',top:2,right:4,width:6,height:6,borderRadius:'50%',background:'var(--sb-accent)'}} />}
                  </button>
                );
              }

              // Expanded mode
              return (
                <div key={item.id}>
                  <button onClick={() => handleItemClick(item)}
                    aria-current={isActive ? 'page' : undefined}
                    className="w-full flex items-center transition-colors hover:bg-white/5"
                    style={{...activeStyle, gap: 12, minHeight: 44, padding: '0 12px', margin: '1px 0', borderRadius: 10}}>
                    <NavIcon item={item} ink={iconInk} active={isActive} />
                    <span style={{fontSize:15, color: isActive ? '#ffffff' : '#cbd5e1', fontWeight: isActive ? 500 : 400}}>{item.label}</span>
                    {item.badge && <span style={{fontSize:11,padding:'1px 6px',borderRadius:'var(--r-md)',background:'var(--sb-accent-soft)',color:'var(--sb-accent-text)',marginLeft:'auto'}}>{item.badge}</span>}
                  </button>
                </div>
              );
            })}
          </nav>

          {/* ── Footer: one row ─────────────────────────────────────
              Practice avatar, practice name, your role, and a menu. The
              theme toggle, text size, account, changelog and version used
              to stack here as a 230px block taller than the nav itself;
              they are set once a year, not once a day, so they live behind
              the three dots. */}
          {sidebarOpen ? (
            <div className="px-2.5 py-2 relative" style={{ borderTop: '1px solid var(--sb-border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 6px', borderRadius: 10, ...(activeSection === 'practice-settings' ? { background: 'rgba(255,255,255,0.07)', boxShadow: 'inset 3px 0 0 #818cf8' } : {}) }}>
                <div style={{
                  width: 34, height: 34, borderRadius: 'var(--r-md)', flexShrink: 0,
                  background: 'linear-gradient(135deg, #0891b2, #0e7490)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 12, color: 'var(--g-text-max)', fontWeight: 600, letterSpacing: 0.5, fontFamily: 'var(--font-heading)',
                }}>{initials}</div>
                <div className="min-w-0 flex-1">
                  <div style={{ fontSize: 13, color: 'var(--sb-text-hi)', fontWeight: 500, lineHeight: 1.25, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }} title={practiceName || ''}>
                    {practiceName || 'GPDash'}
                  </div>
                  {roleLabel && <div style={{ fontSize: 12, color: 'var(--sb-text-mid)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{roleLabel}</div>}
                </div>
                {canEdit && practiceSlug && (
                  <button onClick={() => handleItemClick({ id: 'practice-settings' })} aria-label="Practice settings" title="Practice settings"
                    className="rounded-lg transition-colors hover:bg-white/5 flex items-center justify-center"
                    style={{ width: 32, height: 32, flexShrink: 0, color: 'var(--sb-text-mid)', border: '1px solid transparent' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
                  </button>
                )}
                <button onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="More"
                  className="rounded-lg transition-colors hover:bg-white/5"
                  style={{ width: 32, height: 32, flexShrink: 0, color: 'var(--sb-text-mid)', background: menuOpen ? 'var(--sb-tile)' : 'transparent', border: '1px solid transparent', fontSize: 16, letterSpacing: 1, lineHeight: 1 }}>
                  &middot;&middot;&middot;
                </button>
              </div>
              {menuOpen && (
                <div role="menu" className="absolute" style={{ left: 10, right: 10, bottom: 'calc(100% - 4px)', background: 'var(--sb-tile)', border: '1px solid var(--sb-border)', borderRadius: 'var(--r-lg)', boxShadow: '0 14px 32px -12px rgba(0,0,0,0.6)', padding: 6, zIndex: 50 }}>
                  <button role="menuitem" onClick={toggleTheme} className="w-full flex items-center gap-2.5 rounded-lg transition-colors hover:bg-white/5" style={{ padding: '0 10px', minHeight: 40, fontSize: 14, color: 'var(--sb-text-hi)' }}>
                    {theme === 'dark' ? (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--sb-text-mid)' }}><path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0-6a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0V2a1 1 0 0 1 1-1zm0 18a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0v-1a1 1 0 0 1 1-1zM4.22 4.22a1 1 0 0 1 1.42 0l.7.7a1 1 0 1 1-1.41 1.42l-.71-.71a1 1 0 0 1 0-1.41zm12.73 12.73a1 1 0 0 1 1.41 0l.71.71a1 1 0 1 1-1.41 1.41l-.71-.7a1 1 0 0 1 0-1.42zM1 12a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2H2a1 1 0 0 1-1-1zm18 0a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2h-1a1 1 0 0 1-1-1zM4.22 19.78a1 1 0 0 1 0-1.41l.71-.71a1 1 0 1 1 1.41 1.41l-.7.71a1 1 0 0 1-1.42 0zM16.95 7.05a1 1 0 0 1 0-1.41l.71-.71a1 1 0 1 1 1.41 1.41l-.7.71a1 1 0 0 1-1.42 0z"/></svg>
                    ) : (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" style={{ color: 'var(--sb-text-mid)' }}><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/></svg>
                    )}
                    {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                  </button>
                  <div className="flex items-center gap-2.5" style={{ padding: '6px 10px' }}>
                    <span style={{ fontSize: 13, color: 'var(--sb-text-hi)', flex: 1 }}>Text size</span>
                    <div className="flex gap-0.5 p-0.5 rounded-lg" role="group" aria-label="Text size" style={{ background: 'var(--sb-tile)', border: '1px solid var(--sb-border)', height: 30 }}>
                      {ZOOMS.map((z) => {
                        const active = zoom === z.id;
                        return (
                          <button key={z.id} onClick={() => applyZoom(z.id)} title={`${z.label} text — ${z.hint}`} aria-pressed={active}
                            className="rounded-md transition-colors" style={{ width: 30, background: active ? 'var(--sb-accent-soft)' : 'transparent', color: active ? 'var(--sb-accent-text)' : 'var(--sb-text-mid)', border: active ? '1px solid var(--sb-accent)' : '1px solid transparent', fontSize: z.id === 'compact' ? 10 : z.id === 'default' ? 13 : 16, fontWeight: active ? 700 : 500, lineHeight: 1 }}>A</button>
                        );
                      })}
                    </div>
                  </div>
                  <div style={{ height: 1, background: 'var(--sb-divider)', margin: '4px 6px' }} />
                  {canEdit && practiceSlug && <button role="menuitem" onClick={() => { setMenuOpen(false); handleItemClick({ id: 'practice-settings' }); }} className="w-full text-left rounded-lg transition-colors hover:bg-white/5" style={{ padding: '0 10px', minHeight: 40, fontSize: 14, color: 'var(--sb-text-hi)' }}>Practice settings</button>}
                  <button role="menuitem" onClick={() => { setMenuOpen(false); handleItemClick({ id: 'account' }); }} className="w-full text-left rounded-lg transition-colors hover:bg-white/5" style={{ padding: '0 10px', minHeight: 40, fontSize: 14, color: 'var(--sb-text-hi)' }}>My account</button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); handleVersionClick(); }} className="w-full text-left rounded-lg transition-colors hover:bg-white/5 flex items-center" style={{ padding: '0 10px', minHeight: 40, fontSize: 14, color: 'var(--sb-text-hi)' }}>
                    Changelog <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--sb-text-faint)' }}>{APP_VERSION}</span>
                  </button>
                  <button role="menuitem" onClick={() => { setMenuOpen(false); setSidebarOpen(false); }} className="w-full text-left rounded-lg transition-colors hover:bg-white/5" style={{ padding: '0 10px', minHeight: 40, fontSize: 14, color: 'var(--sb-text-hi)' }}>Collapse sidebar</button>
                </div>
              )}
            </div>
          ) : (
            <div className="px-1.5 py-2 flex flex-col items-center gap-1" style={{ borderTop: '1px solid var(--sb-border)' }}>
              <div style={{ width: 34, height: 34, borderRadius: 'var(--r-md)', background: 'linear-gradient(135deg, #0891b2, #0e7490)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: 'white', fontWeight: 600, fontFamily: 'var(--font-heading)' }} title={practiceName || ''}>{initials}</div>
              <button onClick={toggleTheme} aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'} className="w-full flex items-center justify-center py-2 rounded-lg transition-colors hover:bg-white/5" style={{ color: 'var(--sb-text-mid)' }} title={theme === 'light' ? 'Switch to dark' : 'Switch to light'}>
                {theme === 'dark' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0-6a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0V2a1 1 0 0 1 1-1zm0 18a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0v-1a1 1 0 0 1 1-1zM4.22 4.22a1 1 0 0 1 1.42 0l.7.7a1 1 0 1 1-1.41 1.42l-.71-.71a1 1 0 0 1 0-1.41zm12.73 12.73a1 1 0 0 1 1.41 0l.71.71a1 1 0 1 1-1.41 1.41l-.71-.7a1 1 0 0 1 0-1.42zM1 12a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2H2a1 1 0 0 1-1-1zm18 0a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2h-1a1 1 0 0 1-1-1zM4.22 19.78a1 1 0 0 1 0-1.41l.71-.71a1 1 0 1 1 1.41 1.41l-.7.71a1 1 0 0 1-1.42 0zM16.95 7.05a1 1 0 0 1 0-1.41l.71-.71a1 1 0 1 1 1.41 1.41l-.7.71a1 1 0 0 1-1.42 0z"/></svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z"/></svg>
                )}
              </button>
              <button onClick={() => setSidebarOpen(true)} aria-label="Expand sidebar" className="w-full flex items-center justify-center py-1.5 rounded-lg hover:bg-white/5 text-xs transition-colors" style={{ color: 'var(--sb-text-mid)' }}>&#9656;</button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile toggle */}
      {/* The only control on a phone or tablet that opens navigation, and it
          had no accessible name — a screen reader announced "button". It is
          also a disclosure, so it reports its state. */}
      <button onClick={() => setSidebarOpen(!sidebarOpen)}
        aria-label="Open navigation menu"
        aria-expanded={sidebarOpen}
        className="hidden"
        style={sidebarOpen ? { display: 'none' } : undefined}>
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
      </button>
    </>
  );
}
