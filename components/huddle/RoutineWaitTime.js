'use client';
import { useMemo } from 'react';
import { getHuddleCapacity } from '@/lib/huddle';
import { matchesStaffMember, toHuddleDateStr } from '@/lib/data';

// Working days until the 1st, 10th and 50th routine GP appointment.
// Null when there is no upload or no GP on the register.
export function useRoutineWaits(data, huddleData, routineOverrides) {
  const hs = useMemo(() => data?.huddleSettings || {}, [data?.huddleSettings]);

  const gpClinicians = useMemo(() => {
    const val = data?.clinicians;
    const list = !val ? [] : Array.isArray(val) ? val : Object.values(val);
    return list.filter(c => c.status !== 'left' && c.status !== 'administrative' && c.group === 'gp');
  }, [data?.clinicians]);

  return useMemo(() => {
    if (!huddleData || gpClinicians.length === 0) return null;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const slotsByDay = []; // { date, workingDayOffset, count }
    let workingDayOffset = 0;

    for (let i = 0; i < 60; i++) {
      const d = new Date(today); d.setDate(d.getDate() + i);
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      workingDayOffset++;
      const dateStr = toHuddleDateStr(d);
      if (!huddleData.dates?.includes(dateStr)) continue;

      const cap = getHuddleCapacity(huddleData, dateStr, hs, routineOverrides);
      let dayCount = 0;
      ['am', 'pm'].forEach(session => {
        (cap[session]?.byClinician || []).forEach(c => {
          // Only count GP clinicians
          const matched = gpClinicians.find(gc => matchesStaffMember(c.name, gc));
          if (matched) dayCount += c.available || 0;
        });
      });
      if (dayCount > 0) slotsByDay.push({ date: d, workingDayOffset, count: dayCount });
    }

    // Find when we hit cumulative 1st, 10th, 50th slot
    const find = (target) => {
      let cumulative = 0;
      for (const day of slotsByDay) {
        cumulative += day.count;
        if (cumulative >= target) return { days: day.workingDayOffset - 1, date: day.date };
      }
      return null;
    };

    return {
      next: find(1),
      tenth: find(10),
      fiftieth: find(50),
      total: slotsByDay.reduce((s, d) => s + d.count, 0),
    };
  }, [huddleData, hs, routineOverrides, gpClinicians]);
}

// How one wait reads: the number, its unit and the state it is in.
export function formatWait(w) {
  if (!w) return { num: '–', unit: '', label: 'none in 60 days', tone: null };
  const days = w.days;
  if (days === 0) return { num: 'Today', unit: '', label: '', tone: 'ok' };
  if (days === 1) return { num: '1', unit: 'day', label: 'working day', tone: 'ok' };
  return { num: `${days}`, unit: 'days', label: 'working days', tone: days <= 3 ? 'ok' : days <= 7 ? 'tight' : 'short' };
}
export const waitDate = (w) => (w?.date ? w.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '');

const TONE_FG = { ok: 'var(--sl-ok-fg)', tight: 'var(--sl-tight-fg)', short: 'var(--sl-short-fg)' };

// The three waits as one strip, drawn inside the Routine capacity panel.
export default function RoutineWaitTime({ waits }) {
  if (!waits) return null;
  const cards = [
    { title: 'Next available', wait: waits.next, sub: 'soonest GP slot' },
    { title: '10th appointment', wait: waits.tenth, sub: 'realistic booking' },
    { title: '50th appointment', wait: waits.fiftieth, sub: 'capacity health' },
  ];
  return (
    <div style={{ padding: '12px 14px 14px', borderTop: '1px solid var(--sl-line)' }}>
      <div className="sl-k" style={{ padding: '0 6px 8px' }} title="Working days until the next available routine GP appointments">Routine GP wait · working days</div>
      <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {cards.map((c) => {
          const f = formatWait(c.wait);
          return (
            <div key={c.title} className="sl-in" style={{ padding: '8px 10px', textAlign: 'center', lineHeight: 1.3 }}>
              <div className="sl-d" style={{ fontSize: 12 }}>{c.title}</div>
              <div className="sl-h" style={{ fontSize: 22, fontWeight: 500, color: TONE_FG[f.tone] || 'var(--g-text-max)' }}>{f.num}</div>
              <div className="sl-d" style={{ fontSize: 12 }}>{f.label || c.sub}{c.wait?.date && ` · ${waitDate(c.wait)}`}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
