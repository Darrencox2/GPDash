'use client';
// The practice's own activity list: uploads, allocations, settings and
// staff changes, newest first, with a filter by kind.
import { useState, useMemo } from 'react';
import { confirmDialog } from '@/components/ui';
import { Panel } from '@/components/ui/slate';

const TYPE_META = {
  csv: { label: 'EMIS upload', tone: 'ok', icon: 'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12' },
  allocation: { label: 'Allocation', tone: 'over', icon: 'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75' },
  settings: { label: 'Settings', tone: 'mute', icon: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6' },
  staff: { label: 'Staff', tone: 'tight', icon: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 22a8 8 0 0116 0' },
  rooms: { label: 'Rooms', tone: 'mute', icon: 'M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z' },
  auth: { label: 'Sign-in', tone: 'mute', icon: 'M7 11V7a5 5 0 0110 0v4M5 11h14v10H5z' },
  system: { label: 'System', tone: 'mute', icon: 'M9 12l2 2 4-4M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9 9 4.03 9 9z' },
};
const TONE = {
  ok: { bg: 'var(--sl-ok-soft)', fg: 'var(--sl-ok-fg)' },
  over: { bg: 'var(--sl-over-soft)', fg: 'var(--sl-over-fg)' },
  tight: { bg: 'var(--sl-tight-soft)', fg: 'var(--sl-tight-fg)' },
  mute: { bg: 'var(--sl-mute-soft)', fg: 'var(--g-text-soft)' },
};
const SHOWN = 30;

// "Wed 16 Dec, 09:12", with the year once it is not this one.
const stamp = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year }).replace(',', '')}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
};

function formatRelativeTime(isoString) {
  const then = new Date(isoString);
  if (Number.isNaN(then.getTime())) return 'Time not recorded';
  const diffMin = Math.floor((new Date() - then) / 60000);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin} min ago`;
  if (diffHr < 24) return `${diffHr} ${diffHr === 1 ? 'hour' : 'hours'} ago`;
  if (diffDay < 7) return `${diffDay} ${diffDay === 1 ? 'day' : 'days'} ago`;
  return ''; // older than a week: the date itself says it
}

export default function AuditLog({ data, saveData }) {
  const [filterType, setFilterType] = useState('all');
  const [showAll, setShowAll] = useState(false);
  const log = useMemo(() => (Array.isArray(data?.auditLog) ? data.auditLog : []), [data?.auditLog]);

  const types = useMemo(() => {
    const counts = {};
    log.forEach(e => { counts[e.type] = (counts[e.type] || 0) + 1; });
    return counts;
  }, [log]);

  const filtered = log.filter(e => filterType === 'all' || e.type === filterType);
  const visible = showAll ? filtered : filtered.slice(0, SHOWN);

  const handleClear = async () => {
    if (!(await confirmDialog({ title: 'Clear the audit log?', message: `All ${log.length} ${log.length === 1 ? 'event' : 'events'} will be removed for everyone at the practice. This cannot be undone.`, confirmLabel: 'Clear log', danger: true }))) return;
    saveData({ ...data, auditLog: [] });
  };

  if (log.length === 0) {
    return (
      <Panel title="Audit log">
        <div className="sl-d" style={{ padding: '18px 20px 20px', lineHeight: 1.5, maxWidth: '70ch' }}>Nothing recorded yet. Events appear here as EMIS reports are uploaded, buddy cover is allocated and settings are changed.</div>
      </Panel>
    );
  }

  const filterButton = (id, text, n) => (
    <button key={id} type="button" aria-pressed={filterType === id} onClick={() => { setFilterType(id); setShowAll(false); }} className="sl-btn sl-btn-sm min-h-[44px] md:min-h-[34px]"
      style={filterType === id ? { background: 'var(--sl-seg-on-bg)', color: 'var(--sl-seg-on-fg)', borderColor: 'var(--sl-seg-on-bg)', fontWeight: 600 } : undefined}>
      {text} <span className="sl-m" style={{ fontSize: 12, opacity: 0.8 }}>{n}</span>
    </button>
  );

  return (
    <Panel
      title="Audit log"
      sub={`${log.length} ${log.length === 1 ? 'event' : 'events'}. The most recent 500 are kept.`}
      right={saveData ? <button type="button" onClick={handleClear} className="sl-link" style={{ color: 'var(--sl-short-fg)', minHeight: 32 }}>Clear log</button> : null}
    >
      <div role="group" aria-label="Filter by kind" className="flex flex-wrap" style={{ gap: 6, padding: '12px 20px', borderBottom: '1px solid var(--sl-line)' }}>
        {filterButton('all', 'All', log.length)}
        {Object.entries(types).map(([type, count]) => filterButton(type, (TYPE_META[type] || TYPE_META.system).label, count))}
      </div>

      <ul style={{ listStyle: 'none', margin: 0, padding: '2px 20px 6px' }}>
        {visible.map((entry, i) => {
          const meta = TYPE_META[entry.type] || TYPE_META.system;
          const tone = TONE[meta.tone];
          return (
            <li key={entry.id ?? i} className="sl-row" style={{ alignItems: 'flex-start', padding: '10px 0' }}>
              <span aria-hidden="true" style={{ flex: 'none', width: 30, height: 30, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', background: tone.bg, color: tone.fg }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={meta.icon} /></svg>
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', lineHeight: 1.45, color: 'var(--g-text-hi)', overflowWrap: 'anywhere' }}>{entry.description}</span>
                <span className="sl-d" style={{ display: 'block', fontSize: 13, marginTop: 1 }}>{[meta.label, formatRelativeTime(entry.timestamp), stamp(entry.timestamp)].filter(Boolean).join(' · ')}</span>
              </span>
            </li>
          );
        })}
      </ul>
      {filtered.length > SHOWN && (
        <div style={{ padding: '4px 20px 14px' }}>
          <button type="button" onClick={() => setShowAll(!showAll)} aria-expanded={showAll} className="sl-btn sl-btn-sm min-h-[44px] md:min-h-[36px]">{showAll ? `Show the latest ${SHOWN} only` : `Show all ${filtered.length}`}</button>
        </div>
      )}
    </Panel>
  );
}
