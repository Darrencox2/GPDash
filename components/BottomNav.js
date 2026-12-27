'use client';
// Phone navigation: the four places used every day, and More for the rest.
// More opens the full list (the sidebar) as a sheet. Hidden from lg up,
// where the sidebar is always there.
const ITEMS = [
  { id: 'huddle-today', label: 'Today', match: ['huddle-today', 'briefing'], fill: true, d: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z' },
  { id: 'buddy-cover', label: 'Buddy', match: ['buddy-cover'], d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' },
  { id: 'huddle-forward', label: 'Capacity', match: ['huddle-forward', 'huddle-forward-week', 'week-review', 'room-dashboard'], d: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z' },
  { id: 'huddle-rota', label: 'My rota', match: ['huddle-rota'], d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8' },
];
const MORE = 'M3 3h18v18H3zM3 9h18M9 21V9';

export default function BottomNav({ activeSection, onNavigate, onMore }) {
  const inMain = ITEMS.some((i) => i.match.includes(activeSection));
  const Item = ({ label, d, fill, active, onClick }) => (
    <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined}
      className="flex-1 flex flex-col items-center justify-center gap-1"
      style={{ minHeight: 56, color: active ? '#ffffff' : '#94a3b8', fontSize: 11, fontWeight: active ? 600 : 500, background: 'none', border: 0 }}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill={fill && active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
      {label}
    </button>
  );
  return (
    <nav aria-label="Main" className="fixed bottom-0 left-0 right-0 z-30 flex lg:hidden"
      style={{ background: 'var(--sb-bg)', borderTop: '1px solid rgba(255,255,255,0.08)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {ITEMS.map((i) => <Item key={i.id} label={i.label} d={i.d} fill={i.fill} active={i.match.includes(activeSection)} onClick={() => onNavigate(i.id)} />)}
      <Item label="More" d={MORE} active={!inMain} onClick={onMore} />
    </nav>
  );
}
