'use client';
// Design check for the weekly template: the rule findings from
// lib/rota-design as a list of cards (Short / Tight / Note), with capacity
// against demand per weekday above them. The planner computes `result` once
// (it also feeds the page's own figures) and hands it in.
import { useState } from 'react';
import { Panel, Chip } from '@/components/ui/slate';
import { WF_DAYS, WF_DAY_NAMES } from '@/lib/workforce';
import { templateScore, DEFAULT_APPTS_PER_SESSION } from '@/lib/rota-design';

// Tailwind only keeps a class it can read whole in a source file, and the
// kit builds these names from a tone: sl-chip-short sl-chip-tight sl-chip-mute sl-chip-ok
const SEV = {
  critical: { tone: 'short', label: 'Short' },
  warn:     { tone: 'tight', label: 'Tight' },
  info:     { tone: 'mute', label: 'Note' },
};
// What each rule is called on its card. The line under it is the rule's own message.
const RULE_TITLE = {
  'duty-missing': 'No duty or triage cover',
  'duty-unassigned': 'Duty has no one assigned',
  'duty-not-capable': 'Duty holder is not marked duty-capable',
  'capacity-short': 'Capacity below demand',
  'peak-misaligned': 'The busiest day is not the best staffed',
  'no-admin-time': 'No admin time in the week',
  'duty-surgery-clash': 'Duty and a surgery at once',
};
// Rules that fire once per session read as one card listing the sessions.
const PER_SESSION = { 'duty-missing': 'No duty or triage cover planned for', 'duty-unassigned': 'Duty has no one assigned on' };

function toCards(findings) {
  const cards = []; const grouped = {};
  for (const f of findings) {
    if (PER_SESSION[f.rule]) {
      if (!grouped[f.rule]) { grouped[f.rule] = { rule: f.rule, severity: f.severity, slots: [] }; cards.push(grouped[f.rule]); }
      grouped[f.rule].slots.push(`${WF_DAY_NAMES[f.day].slice(0, 3)} ${String(f.session).toUpperCase()}`);
    } else cards.push({ rule: f.rule, severity: f.severity, line: f.message, where: f.rule === 'capacity-short' && f.day ? WF_DAY_NAMES[f.day] : null });
  }
  return cards.map((c) => c.slots
    ? { ...c, title: `${RULE_TITLE[c.rule]}, ${c.slots.length} session${c.slots.length === 1 ? '' : 's'}`, line: `${PER_SESSION[c.rule]} ${c.slots.join(', ')}.` }
    : { ...c, title: `${RULE_TITLE[c.rule] || 'Design finding'}${c.where ? `, ${c.where}` : ''}` });
}

export default function RotaDesignPanel({ result, viewWeek, apptsPerSession, onApptsChange }) {
  const [showAll, setShowAll] = useState(false);
  const aps = apptsPerSession || DEFAULT_APPTS_PER_SESSION;
  const score = templateScore(result);
  const scoreTone = score >= 85 ? 'ok' : score >= 60 ? 'tight' : 'short';
  const maxVal = Math.max(...WF_DAYS.map(d => Math.max(result.capacity.perDay[d].capacity, result.capacity.perDay[d].demand)), 1);
  const cards = toCards(result.findings);
  const shown = showAll ? cards : cards.slice(0, 6);
  const n = result.findings.length;

  return (
    <Panel title="Design check" style={{ display: 'flex', flexDirection: 'column' }}
      right={<>
        <span>{n} finding{n === 1 ? '' : 's'}</span>
        <Chip tone={scoreTone} title="100 = duty covered every session, capacity meets demand every day, no design findings">{score}/100</Chip>
      </>}>
      <div style={{ padding: '12px 16px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {/* Capacity vs demand, per weekday, in appointments */}
        <div className="sl-in" style={{ padding: '12px 14px' }}>
          <div className="sl-sb" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
            <span style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>Capacity against demand</span>
            <span className="sl-d" style={{ fontSize: 12 }}>week {String(viewWeek).toUpperCase()}, appointments a day</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 8 }}>
            {WF_DAYS.map((d) => {
              const day = result.capacity.perDay[d];
              const ok = day.capacity >= day.demand;
              return (
                <div key={d} title={`${WF_DAY_NAMES[d]}: ~${day.capacity} appointments from ${day.effectiveSessions} effective clinical sessions (${day.heads} clinician-sessions before activities) vs ~${day.demand} expected requests`}>
                  <div className="sl-k" style={{ fontSize: 11, marginBottom: 4 }}>{WF_DAY_NAMES[d].slice(0, 3)}</div>
                  <div style={{ position: 'relative', height: 44, borderRadius: 6, overflow: 'hidden', background: 'var(--sl-track)' }}>
                    <div style={{ position: 'absolute', bottom: 0, left: 0, right: '50%', marginRight: 1, height: `${(day.capacity / maxVal) * 100}%`, background: ok ? 'var(--sl-ok)' : 'var(--sl-short)' }} />
                    <div style={{ position: 'absolute', bottom: 0, left: '50%', right: 0, marginLeft: 1, height: `${(day.demand / maxVal) * 100}%`, background: 'var(--g-text-faint)', opacity: 0.55 }} />
                  </div>
                  <div className="sl-h" style={{ marginTop: 4, fontSize: 15, fontWeight: 600, lineHeight: 1.2, color: ok ? 'var(--sl-ok-fg)' : 'var(--sl-short-fg)' }}>{day.capacity}</div>
                  <div className="sl-d" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>vs {day.demand}</div>
                  <div style={{ fontSize: 11, color: ok ? 'var(--g-text-mid)' : 'var(--sl-short-fg)' }}>{day.surplus >= 0 ? `+${day.surplus}` : day.surplus}</div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-x-4 gap-y-1 flex-wrap sl-d" style={{ fontSize: 12, marginTop: 10 }}>
            <span className="sl-r" style={{ gap: 5 }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--sl-ok)' }} />planned capacity</span>
            <span className="sl-r" style={{ gap: 5 }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--g-text-faint)', opacity: 0.55 }} />typical demand</span>
          </div>
          <div className="sl-d" style={{ fontSize: 12, marginTop: 6 }}>
            Week: {result.capacity.weekCapacity} planned vs {result.capacity.weekDemand} expected ({result.capacity.weekSurplus >= 0 ? '+' : ''}{result.capacity.weekSurplus})
          </div>
          <label className="sl-sb" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--sl-line)', fontSize: 13 }}>
            <span className="sl-d">Appointments in a clinical session</span>
            <input type="number" min={4} max={30} value={aps}
              onChange={(e) => onApptsChange && onApptsChange(Math.max(4, Math.min(30, parseInt(e.target.value) || DEFAULT_APPTS_PER_SESSION)))}
              style={{ width: 64, minHeight: 36, textAlign: 'center', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', background: 'var(--g-panel)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }} />
          </label>
        </div>

        {/* Findings */}
        {n === 0 ? (
          <div className="sl-in" style={{ padding: '10px 12px', lineHeight: 1.4 }}>
            <span className="sl-r" style={{ gap: 8 }}><Chip tone="ok">Fine</Chip><span style={{ fontWeight: 600, color: 'var(--g-text-max)' }}>No design findings</span></span>
            <span className="sl-d" style={{ fontSize: 13, display: 'block', marginTop: 2 }}>Duty covered, capacity meets demand.</span>
          </div>
        ) : (
          <>
            {shown.map((c, i) => (
              <div key={i} className="sl-in" style={{ padding: '10px 12px', lineHeight: 1.4 }}>
                <span className="sl-r" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <Chip tone={SEV[c.severity].tone}>{SEV[c.severity].label}</Chip>
                  <span style={{ fontWeight: 600, color: 'var(--g-text-max)', paddingTop: 2 }}>{c.title}</span>
                </span>
                <span className="sl-d" style={{ fontSize: 13, display: 'block', marginTop: 3 }}>{c.line}</span>
              </div>
            ))}
            {cards.length > 6 && (
              <button type="button" onClick={() => setShowAll(v => !v)} className="sl-link" style={{ alignSelf: 'flex-start', minHeight: 32 }}>
                {showAll ? 'Show fewer' : `Show all ${cards.length}`}
              </button>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
