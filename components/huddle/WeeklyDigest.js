'use client';
// The strip of figures the reports page opens on: last week against the
// week before, each one a door into the report that explains it.
import { useMemo } from 'react';
import { weeklyDigest } from '@/lib/reporting-digest';
import { PRESETS } from '@/lib/workload-report';
import { Stat, StatRow } from '@/components/ui/slate';
import { onKeyActivate } from '@/lib/a11y';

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
          const dv = t.delta?.value ?? null;
          const tone = dv == null || dv === 0 || t.upIsGood == null ? 'var(--g-text-mid)' : ((dv > 0) === t.upIsGood ? 'var(--sl-ok-fg)' : 'var(--sl-short-fg)');
          const was = t.delta ? `from ${t.prevDisplay}` : (t.prevDisplay !== '—' ? `was ${t.prevDisplay}` : '');
          const stat = (
            <Stat label={t.label} value={t.display}
              sub={<>
                {t.delta ? <span style={{ color: tone, fontWeight: 600 }}>{t.delta.display} </span> : null}
                {was}{was && t.note ? ', ' : ''}{t.note}
              </>} />
          );
          // The wrapper is the door, so the tile keeps its text at the top
          // and every tile in the row is the same height.
          return preset && onOpenPreset ? (
            <div key={t.id} role="button" tabIndex={0} onKeyDown={onKeyActivate} onClick={() => onOpenPreset(preset)} title={`Open the report: ${preset.label}`} style={{ display: 'flex', cursor: 'pointer', minWidth: 0 }}>{stat}</div>
          ) : <div key={t.id} style={{ display: 'flex', minWidth: 0 }}>{stat}</div>;
        })}
      </StatRow>
    </section>
  );
}
