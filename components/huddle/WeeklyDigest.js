'use client';
// The strip of figures the reports page opens on: last week against the
// week before, each one a door into the report that explains it.
import { useMemo } from 'react';
import { weeklyDigest } from '@/lib/reporting-digest';
import { PRESETS } from '@/lib/workload-report';
import { StatRow } from '@/components/ui/slate';
import { Icon } from './reports/controls';

// `digest` is the result of weeklyDigest when the page has already worked
// it out for its headline; without it the strip works it out itself.
export default function WeeklyDigest({ slotData, sessionData, onOpenPreset, digest }) {
  const own = useMemo(() => (digest !== undefined ? null : weeklyDigest({ slotFacts: slotData?.facts || [], sessionFacts: sessionData?.facts || [], hasDuty: !!sessionData?.hasDuty })), [digest, slotData, sessionData]);
  const d = digest !== undefined ? digest : own;
  if (!d) return null;
  return (
    <section aria-label="Last week at a glance">
      <StatRow min={150}>
        {d.tiles.map((t) => {
          const preset = PRESETS.find((p) => p.id === t.presetId);
          const door = !!(preset && onOpenPreset);
          const dv = t.delta?.value ?? null;
          const tone = dv == null || dv === 0 || t.upIsGood == null ? 'var(--g-text-mid)' : ((dv > 0) === t.upIsGood ? 'var(--sl-ok-fg)' : 'var(--sl-short-fg)');
          const was = t.delta ? `from ${t.prevDisplay}` : (t.prevDisplay !== '—' ? `was ${t.prevDisplay}` : '');
          const body = (<>
            <span className="sl-sb">
              <span className="sl-d" style={{ fontSize: 13 }}>{t.label}</span>
              {door && <span className="rp-chev" style={{ display: 'inline-flex' }}><Icon name="chevron" size={14} /></span>}
            </span>
            <span className="sl-h" style={{ fontSize: 26, fontWeight: 500, lineHeight: 1.2, color: 'var(--g-text-max)', marginTop: 2 }}>{t.display}</span>
            <span className="sl-d" style={{ fontSize: 13, marginTop: 1, lineHeight: 1.4 }}>
              {t.delta ? <span style={{ color: tone, fontWeight: 600 }}>{t.delta.display} </span> : null}
              {was}{was && t.note ? ', ' : ''}{t.note}
            </span>
          </>);
          // A tile with a report behind it is a real button, so it can be
          // reached and pressed from the keyboard and says where it leads.
          return door ? (
            <button key={t.id} type="button" className="sl-in rp-door" onClick={() => onOpenPreset(preset)} aria-label={`${t.label}: ${t.display}. Open the report ${preset.label}`} title={`Open the report: ${preset.label}`}>{body}</button>
          ) : (
            <div key={t.id} className="sl-in" style={{ display: 'flex', flexDirection: 'column', padding: '14px 16px' }}>{body}</div>
          );
        })}
      </StatRow>
    </section>
  );
}
