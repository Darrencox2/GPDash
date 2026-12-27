'use client';
// The quieter panels of the Locum spend page: the month-on-month chart,
// recent decisions (where undo lives), the rate card and the month's lines.
import { useState } from 'react';
import { Panel } from '@/components/ui/slate';
import { currentRate, describeRateHistory } from '@/lib/spend';

export const gbp = (n) => `\u00a3${(Number(n) || 0).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
const shortDay = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

// items: [{ month, total, label }]. Each bar picks its month; the highest
// month is amber.
export function MonthBars({ items, month, onPick, monthLabel }) {
  const max = Math.max(...items.map((t) => t.total), 1);
  const peak = items.reduce((best, t) => (t.total > (best?.total || 0) ? t : best), null);
  return (
    <Panel title="Month on month" right="Locum and extra sessions together" style={{ flex: 1 }}>
      <div style={{ padding: '12px 20px 14px', overflowX: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 238, minWidth: items.length * 50 }}>
          {items.map((t) => {
            const sel = t.month === month;
            return (
              <button key={t.month} type="button" onClick={() => onPick(t.month)} aria-pressed={sel}
                title={`${monthLabel(t.month)}: ${gbp(t.total)}`}
                style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>
                <span style={{ fontSize: 12, color: sel ? 'var(--g-text-max)' : 'var(--g-text-hi)', fontWeight: sel ? 600 : 400, whiteSpace: 'nowrap' }}>{gbp(t.total)}</span>
                <span style={{ width: '100%', maxWidth: 46, height: Math.max(4, Math.round((t.total / max) * 192)), borderRadius: '6px 6px 2px 2px', background: peak && t.month === peak.month ? 'var(--sl-tight)' : 'var(--accent-2)' }} />
                <span style={{ fontSize: 12, whiteSpace: 'nowrap', color: sel ? 'var(--g-text-max)' : 'var(--g-text-mid)', fontWeight: sel ? 600 : 400 }}>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}

// recent: [{ key, name, date, slotLabel, verdict, by, amount, rateMissing }]
export function RecentDecisions({ recent, canEdit, onUndo }) {
  return (
    <Panel title="Recent decisions">
      <div style={{ padding: '6px 20px' }}>
        {recent.length === 0 && <div className="sl-d" style={{ padding: '12px 0' }}>No decisions yet. Sessions you confirm from the review queue appear here.</div>}
        {recent.map((d) => (
          <div key={d.key} className="sl-row" style={{ minHeight: 44, padding: '8px 0' }}>
            <span style={{ flex: 1, minWidth: 0, lineHeight: 1.3 }}>
              <b style={{ color: 'var(--g-text-max)', fontWeight: 600 }}>{d.name || d.key}, {d.verdict === 'extra' ? 'extra session' : 'not an extra'}</b>
              <br />
              <span className="sl-d" style={{ fontSize: 12 }}>
                {[d.date ? shortDay(d.date) : null, String(d.slotLabel || '').toLowerCase() || null, d.by ? `by ${d.by}` : null].filter(Boolean).join(' · ')}
              </span>
            </span>
            {d.verdict === 'extra'
              ? <span className="sl-m" style={{ color: d.rateMissing ? 'var(--sl-short-fg)' : 'var(--g-text-hi)' }} title={d.rateMissing ? 'No rate set for this session' : undefined}>{d.rateMissing ? 'no rate' : gbp(d.amount)}</span>
              : <span className="sl-d" style={{ fontSize: 12 }}>not paid</span>}
            {canEdit && <button type="button" className="sl-link" style={{ minHeight: 44 }} title="Undo returns this session to the review queue" onClick={() => onUndo(d.key)}>Undo</button>}
          </div>
        ))}
      </div>
    </Panel>
  );
}

// One rate: a name, the current figure, and (when the rate has changed
// over time) a disclosure listing each step, since months already worked
// keep the rate that was in force then.
function RateRow({ label, hint, entry, placeholder, onSave }) {
  const [open, setOpen] = useState(false);
  const history = describeRateHistory(entry);
  const steps = Array.isArray(entry) ? entry.length : 0;
  return (
    <div style={{ borderBottom: '1px solid var(--sl-line)' }}>
      <div className="sl-r" style={{ padding: '6px 0', gap: 10 }}>
        <span style={{ flex: 1, minWidth: 0, lineHeight: 1.3 }}>
          <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--g-text-hi)' }} title={label}>{label}</span>
          {steps > 1
            ? <button type="button" className="sl-link" style={{ fontSize: 12, minHeight: 24 }} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide rate history' : `${steps} rates over time`}</button>
            : !currentRate(entry) && hint ? <span className="sl-d" style={{ fontSize: 12 }}>{hint}</span> : null}
        </span>
        <span className="sl-d" aria-hidden="true" style={{ fontSize: 13 }}>{'\u00a3'}</span>
        <input type="number" min="0" step="1" inputMode="decimal" key={currentRate(entry) || 'none'} defaultValue={currentRate(entry) || ''} placeholder={placeholder} aria-label={`Session rate for ${label}, in pounds`}
          onBlur={(e) => onSave(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          className="sl-in sl-m" style={{ width: 96, minHeight: 44, padding: '0 10px', textAlign: 'right', fontSize: 14, color: 'var(--g-text-hi)', borderRadius: 10 }} />
      </div>
      {open && steps > 1 && (
        <ul className="sl-d" style={{ fontSize: 12, margin: '0 0 8px', padding: 0, listStyle: 'none', lineHeight: 1.5 }}>
          {history.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
    </div>
  );
}

export function RatesPanel({ locums, rates, gpRows, setRate, onClose }) {
  return (
    <Panel title="Session rates" sub="per session" right={<button type="button" className="sl-link" style={{ minHeight: 44 }} onClick={onClose}>Close</button>}>
      <div className="sl-grid sl-stack-md" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 24, padding: '10px 20px 16px' }}>
        <div>
          <div className="sl-k" style={{ marginBottom: 4 }}>Locums</div>
          {locums.length === 0 && <div className="sl-d" style={{ fontSize: 13 }}>No locums on the staff register. Anyone whose role contains the word Locum is listed here.</div>}
          {locums.map((lc) => (
            <RateRow key={lc.id} label={lc.name} hint="No rate set yet" entry={rates.locums?.[lc.id]}
              onSave={(v) => setRate('locums', lc.id, v)} />
          ))}
        </div>
        <div>
          <div className="sl-k" style={{ marginBottom: 4 }}>GP extra sessions</div>
          <RateRow label="Practice-wide default" hint="No rate set yet" entry={rates.gpExtraDefault} onSave={(v) => setRate('gpExtraDefault', null, v)} />
          {gpRows.map((gp) => (
            <RateRow key={gp.id} label={gp.name} hint="Uses the practice-wide default" entry={rates.gpExtra?.[gp.id]} placeholder="default"
              onSave={(v) => setRate('gpExtra', gp.id, v)} />
          ))}
          <p className="sl-d" style={{ fontSize: 12, margin: '8px 0 0', lineHeight: 1.45 }}>
            The default is used for every confirmed extra unless a GP has their own rate. A new rate applies from today. Months already worked keep the rate that was in force at the time.
          </p>
        </div>
      </div>
    </Panel>
  );
}

function Line({ name, mid, total, missing }) {
  return (
    <div className="sl-row" style={{ padding: '8px 0' }}>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--g-text-hi)' }}>{name}</span>
      <span className="sl-d" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{mid}</span>
      <span className="sl-m" style={{ color: missing ? 'var(--sl-short-fg)' : 'var(--g-text-max)', minWidth: 56, textAlign: 'right' }}>{gbp(total)}</span>
    </div>
  );
}

// The selected month, line by line: what the totals are made of.
export function MonthDetail({ spend, label }) {
  return (
    <Panel title={label} sub="line by line">
      <div style={{ padding: '10px 20px 12px' }}>
        <div className="sl-sb"><span className="sl-k">Locums</span><span className="sl-d sl-m" style={{ fontSize: 13 }}>{gbp(spend.locumTotal)}</span></div>
        {spend.locumLines.length === 0
          ? <div className="sl-d" style={{ fontSize: 13, padding: '8px 0' }}>No locum sessions this month.</div>
          : spend.locumLines.map((l) => (
            <Line key={`${l.id}-${l.rate}`} name={l.name} mid={`${l.sessions} x ${l.rateMissing ? 'no rate set' : gbp(l.rate)}`} total={l.total} missing={l.rateMissing} />
          ))}
        <div className="sl-sb" style={{ marginTop: 12 }}><span className="sl-k">Confirmed GP extras</span><span className="sl-d sl-m" style={{ fontSize: 13 }}>{gbp(spend.extraTotal)}</span></div>
        {spend.extraLines.length === 0
          ? <div className="sl-d" style={{ fontSize: 13, padding: '8px 0' }}>No confirmed extras this month.</div>
          : spend.extraLines.map((l) => (
            <Line key={`${l.id}-${l.date}-${l.slot}`} name={l.name}
              mid={`${new Date(l.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${l.slotLabel.toLowerCase()}${l.rateMissing ? ', no rate set' : ''}`}
              total={l.total} missing={l.rateMissing} />
          ))}
      </div>
    </Panel>
  );
}
