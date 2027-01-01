'use client';
// The drawn pieces of the Today overview: the date stepper, the two
// session cards, the week of paired bars, the small stats and the
// noticeboard. They only draw what HuddleToday hands them; nothing here
// calculates capacity.
import { useState, useEffect, useRef } from 'react';
import { Chip } from '@/components/ui/slate';
import { noticeUntilOptions, noticeUntilLabel } from '@/lib/notices';

export const BAND_STATE = { Over: 'over', Good: 'ok', Tight: 'tight', Short: 'short' };
export const stateOf = (band) => BAND_STATE[band?.label] || 'none';
const STATE_FILL = { ok: 'var(--sl-ok)', tight: 'var(--sl-tight)', short: 'var(--sl-short)', over: 'var(--sl-over)', none: 'color-mix(in srgb, var(--g-text-mid) 55%, transparent)' };

const Icon = ({ d, size = 18, fill = 'none' }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={fill === 'none' ? 'currentColor' : 'none'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none' }}><path d={d} /></svg>
);
export const ICONS = {
  prev: 'M15 18l-6-6 6-6',
  next: 'M9 18l6-6-6-6',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  briefing: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6',
  board: 'M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3',
  notice: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  star: 'M12 2l3 6.5 7 .9-5 4.9 1.3 7L12 17.8 5.7 21.3 7 14.3 2 9.4l7-.9z',
  close: 'M18 6L6 18M6 6l12 12',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2.2-1.3L14 3h-4l-.3 2.4a7 7 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2.2 1.3L10 21h4l.3-2.4a7 7 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z',
};
export { Icon };

// ─── Date stepper ────────────────────────────────────────────────
// Previous day, the date, next day. The date itself opens a picker.
export function DateStepper({ date, onPrev, onNext, open, setOpen, value, min, max, onPick }) {
  const arrow = { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 0, borderRadius: 10, color: 'var(--g-text-soft)', cursor: 'pointer' };
  const wrap = useRef(null);
  // The picker closes on Escape and on a press anywhere outside it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); wrap.current?.querySelector('[aria-haspopup]')?.focus(); } };
    const onDown = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open, setOpen]);
  const fmt = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return (
    <div ref={wrap} style={{ position: 'relative', flex: 'none' }}>
      <div className="sl-panel sl-r" style={{ gap: 2, padding: 4, borderRadius: 14 }}>
        <button type="button" aria-label="Previous working day" title="Previous working day ( [ )" onClick={onPrev} style={arrow}><Icon d={ICONS.prev} /></button>
        <button type="button" aria-label={`${date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. Choose another date.`} aria-haspopup="dialog" aria-expanded={open} title="Choose a date" onClick={() => setOpen(!open)}
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '0 6px', minWidth: 44, lineHeight: 1, background: 'none', border: 0, borderRadius: 10, cursor: 'pointer', minHeight: 44, justifyContent: 'center', color: 'var(--g-text-max)' }}>
          <span className="sl-h" style={{ fontSize: 26, fontWeight: 600 }}>{date.getDate()}</span>
          <span className="sl-k" style={{ fontSize: 11 }}>{date.toLocaleDateString('en-GB', { month: 'short' })}</span>
        </button>
        <button type="button" aria-label="Next working day" title="Next working day ( ] )" onClick={onNext} style={arrow}><Icon d={ICONS.next} /></button>
      </div>
      {open && (
        <div role="dialog" aria-label="Choose a date" className="sl-panel" style={{ position: 'absolute', top: '100%', left: 0, marginTop: 8, zIndex: 50, padding: 14, overflow: 'visible', width: 240, boxShadow: '0 24px 48px -16px rgba(0,0,0,0.6)' }}>
          <label style={{ display: 'block' }}>
            <span className="sl-k" style={{ display: 'block', marginBottom: 6 }}>Go to a date</span>
            <input type="date" autoFocus value={value} min={min} max={max} onChange={(e) => { if (e.target.value) onPick(e.target.value); }}
              style={{ display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 44, padding: '0 10px', borderRadius: 10, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-max)' }} />
          </label>
          <p className="sl-d" style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.4 }}>Any day from {fmt(min)} to {fmt(max)}.</p>
        </div>
      )}
    </div>
  );
}

// ─── Duty doctor not found ───────────────────────────────────────
// Shown only when a duty slot is configured and nobody was detected.
// Says what was looked for and what was found, so the cause is visible.
function DutyDiagnostic({ diag, slotNames }) {
  return (
    <details style={{ borderRadius: 10, border: '1px dashed var(--sl-short)', background: 'var(--sl-short-soft)', color: 'var(--sl-short-fg)', fontSize: 13 }}>
      <summary style={{ padding: '8px 10px', cursor: 'pointer', fontWeight: 600 }}>Duty doctor not found</summary>
      <div style={{ padding: '0 10px 10px', lineHeight: 1.45 }}>
        <div>Duty slot types looked for: <span className="sl-m" style={{ fontSize: 12 }}>{(slotNames || []).map((s) => `"${s}"`).join(', ') || '(none)'}</span></div>
        {diag.candidates.length === 0 ? (
          <div style={{ marginTop: 4 }}>Nobody holds a slot of these types in this session. Check the duty slot types in the Urgent on the day cog: a name may have changed in EMIS.</div>
        ) : (
          <>
            <div style={{ marginTop: 4 }}>Who holds them in this session, most slots first:</div>
            <ul style={{ margin: '4px 0 0', padding: 0, listStyle: 'none' }}>
              {diag.candidates.map((c, i) => (
                <li key={i} style={{ display: 'flex', flexWrap: 'wrap', gap: '0 6px', alignItems: 'baseline' }}>
                  <span className="sl-m" style={{ fontSize: 12 }}>{c.name}</span>
                  <span>({c.count} slot{c.count === 1 ? '' : 's'})</span>
                  <span style={{ marginLeft: 'auto', color: c.matchesStaff ? 'var(--sl-ok-fg)' : 'var(--sl-short-fg)' }}>{c.matchesStaff ? `matches ${c.matchedTo}` : 'matches nobody in Team'}</span>
                </li>
              ))}
            </ul>
            {diag.reason === 'all_filtered_as_dummies' && (
              <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--sl-line)' }}>
                None of these names matches a clinician in Team. Either the duty slots are recorded against an EMIS system entry (such as &quot;TRIAGE, TELEPHONE&quot;), or the name in the export is written differently from the clinician&apos;s record. Adding the export&apos;s name as an alias on that clinician&apos;s record fixes it.
              </div>
            )}
          </>
        )}
      </div>
    </details>
  );
}

// ─── One session: the count, free against booked, and who is duty ─
export function SessionCard({ label, slots, avail, booked, added, since = '8am', target, band, duty, dutyColour, onDuty, dutyDiag, dutySlotNames }) {
  const state = stateOf(band);
  const gap = target - slots;
  const chip = target <= 0 ? null
    : state === 'short' || state === 'tight' ? { tone: state, text: `${gap} short` }
    : state === 'over' ? { tone: 'over', text: `${-gap} over` }
    : { tone: 'ok', text: 'On target' };
  return (
    <div className="sl-in" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div className="sl-sb" style={{ flexWrap: 'wrap', gap: '2px 8px' }}>
        <span style={{ whiteSpace: 'nowrap' }}>
          <span className="sl-h" style={{ fontSize: 15, color: 'var(--g-text-soft)' }}>{label}</span>
          {target > 0 && <span className="sl-d" style={{ fontSize: 12 }}> · target {target}</span>}
        </span>
        {chip && <Chip tone={chip.tone} title={`${band.label}: ${Math.round(band.pct)}% of the ${label.toLowerCase()} target`} style={{ fontSize: 12, fontWeight: 600, padding: '1px 8px' }}>{chip.text}</Chip>}
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', gap: '8px 12px' }}>
        <span className="sl-h" style={{ fontSize: 54, fontWeight: 500, lineHeight: 0.82, letterSpacing: '-1.5px', color: 'var(--g-text-max)' }}>{slots}</span>
        <div style={{ flex: '1 1 96px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 2 }}>
          <div role="img" aria-label={`${avail} free, ${booked} booked`} style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: 'var(--sl-track)' }}>
            {avail > 0 && <div style={{ flex: avail, background: 'color-mix(in srgb, var(--g-text-mid) 75%, transparent)' }} />}
            {booked > 0 && <div style={{ flex: booked, background: 'var(--state-tight)' }} />}
          </div>
          <span className="sl-d" style={{ fontSize: 12 }}>
            {avail} free · {booked} booked{added > 0 && <span style={{ color: 'var(--sl-over-fg)' }}> · +{added} since {since}</span>}
          </span>
        </div>
      </div>
      {duty && (
        <button type="button" onClick={onDuty} title={`${duty.name}: duty doctor${duty.location ? ` at ${duty.location}` : ''}${duty.total > 0 ? `, ${duty.total} urgent slots` : ', triaging'}. Open their slots.`}
          className="sl-r text-left" style={{ gap: '2px 10px', flexWrap: 'wrap', padding: '8px 10px', borderRadius: 10, border: 0, width: '100%', cursor: 'pointer', background: 'var(--sl-mute-soft)', boxShadow: `inset 3px 0 0 ${dutyColour || 'var(--accent-2)'}`, color: 'var(--g-text-max)' }}>
          <span style={{ color: 'var(--sl-tight)', display: 'flex' }}><Icon d={ICONS.star} size={16} fill="currentColor" /></span>
          <span style={{ overflowWrap: "anywhere", lineHeight: 1.25, flex: '1 1 130px', minWidth: 0, fontWeight: 600 }}>{duty.title ? `${duty.title} ` : ''}{duty.name}</span>
          <span className="sl-d" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>Duty{duty.location ? ` · ${duty.location}` : ''}</span>
        </button>
      )}
      {!duty && dutyDiag && (dutyDiag.candidates?.length > 0 || (dutySlotNames || []).length > 0) && <DutyDiagnostic diag={dutyDiag} slotNames={dutySlotNames} />}
    </div>
  );
}

// ─── A small stat under the session cards ────────────────────────
const TONE_FG = { ok: 'var(--sl-ok-fg)', tight: 'var(--sl-tight-fg)', short: 'var(--sl-short-fg)' };
export function MiniStat({ label, badge = null, value, sub, tone = null, title }) {
  return (
    <div className="sl-in" title={title} style={{ flex: '1 1 110px', padding: '8px 14px', display: 'flex', flexDirection: 'column' }}>
      <span className="sl-sb sl-d" style={{ fontSize: 12 }}>{label}{badge}</span>
      <span className="sl-h" style={{ fontSize: 26, fontWeight: 500, lineHeight: 1.1, color: TONE_FG[tone] || 'var(--g-text-max)' }}>{value}</span>
      <span className="sl-d" style={{ fontSize: 12 }}>{sub}</span>
    </div>
  );
}

// ─── Five working days: a pair of bars a day, against the session target ──
// days: [{ key, label, date, am, pm, amTarget, pmTarget, amState, pmState,
//          hasData, closed, selected }]
export function WeekBars({ days, onPick }) {
  const max = Math.max(1, ...days.flatMap((d) => [d.am || 0, d.pm || 0, d.amTarget || 0, d.pmTarget || 0]));
  const H = 95, BASE = 106;
  const y = (v) => BASE - Math.max(v > 0 ? 3 : 0, (v / max) * H);
  const used = new Set(days.flatMap((d) => (d.hasData && !d.closed ? [d.amState, d.pmState] : [])));
  const anyTarget = days.some((d) => d.amTarget > 0 || d.pmTarget > 0);
  const summary = days.map((d) => (d.closed ? `${d.label} closed` : !d.hasData ? `${d.label} no data` : `${d.label} morning ${d.am}${d.amTarget ? ` of ${d.amTarget}` : ''}, afternoon ${d.pm}${d.pmTarget ? ` of ${d.pmTarget}` : ''}`)).join('. ');
  const legend = [
    used.has('ok') && ['Enough', STATE_FILL.ok], used.has('over') && ['Over', STATE_FILL.over], used.has('tight') && ['Tight', STATE_FILL.tight],
    used.has('short') && ['Short', STATE_FILL.short], used.has('none') && ['No target', STATE_FILL.none],
  ].filter(Boolean);
  return (
    <>
      <svg role="group" aria-label={`Urgent slots each session, day by day, against the target. ${summary}.`} viewBox="0 0 290 136" width="100%" style={{ display: 'block', maxWidth: 340, margin: '0 auto' }}>
        {days.map((d, i) => {
          const x0 = 7 + i * 56;
          const tip = d.closed ? `${d.full}: closed` : !d.hasData ? `${d.full}: no EMIS data` : `${d.full}: morning ${d.am}${d.amTarget ? ` of ${d.amTarget}` : ''}, afternoon ${d.pm}${d.pmTarget ? ` of ${d.pmTarget}` : ''}`;
          return (
            <g key={d.key} role="button" tabIndex={0} aria-label={`${tip}. Show this day.`} style={{ cursor: 'pointer', outlineOffset: 2 }}
              onClick={() => onPick(d.date)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(d.date); } }}>
              <title>{tip}</title>
              <rect x={x0} y="4" width="54" height="128" rx="9" fill={d.selected ? 'var(--sl-hover)' : 'transparent'} stroke={d.selected ? 'var(--sl-btn-bd)' : 'transparent'} />
              {d.hasData && !d.closed ? (
                <>
                  {[['am', 7], ['pm', 28]].map(([s, dx]) => {
                    const v = d[s] || 0, t = d[`${s}Target`] || 0;
                    return (
                      <g key={s}>
                        <rect x={x0 + dx} y={y(v)} width="18" height={BASE - y(v)} rx="4" fill={STATE_FILL[d[`${s}State`]] || STATE_FILL.none} />
                        {t > 0 && <line x1={x0 + dx - 2} x2={x0 + dx + 20} y1={y(t)} y2={y(t)} stroke="var(--g-text-max)" strokeWidth="2" />}
                      </g>
                    );
                  })}
                </>
              ) : (
                <text x={x0 + 27} y="100" textAnchor="middle" fontSize="11" fill="var(--g-text-mid)">{d.closed ? 'closed' : 'no data'}</text>
              )}
              <text x={x0 + 27} y="124" textAnchor="middle" fontSize="12" fill={d.selected ? 'var(--g-text-max)' : 'var(--g-text-mid)'} fontWeight={d.selected ? 600 : 400}>{d.label}</text>
            </g>
          );
        })}
      </svg>
      <div className="sl-r" style={{ flexWrap: 'wrap', gap: '4px 12px', fontSize: 12 }}>
        {legend.map(([name, fill]) => (
          <span key={name} className="sl-r" style={{ gap: 5 }}><span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: fill }} />{name}</span>
        ))}
        {anyTarget && <span className="sl-r" style={{ gap: 5 }}><span aria-hidden="true" style={{ width: 12, height: 2, background: 'var(--g-text-max)' }} />Target</span>}
      </div>
    </>
  );
}

// ─── Noticeboard ─────────────────────────────────────────────────
// When a notice was posted: the time today, the day as well before that.
const noticeWhen = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
};

export function Noticeboard({ messages, today, canEdit, value, setValue, onAdd, onRemove }) {
  const [composing, setComposing] = useState(false);
  // How long a new notice shows. A notice is for today unless told otherwise.
  const [untilId, setUntilId] = useState('today');
  const untilOptions = noticeUntilOptions(today || new Date());
  const chosen = untilOptions.find((o) => o.id === untilId) || untilOptions[0];
  const todayIso = untilOptions[0].until;
  const post = () => { if (!value.trim()) return; onAdd(chosen.until); setUntilId('today'); };
  return (
    <section className="sl-panel" aria-label="Noticeboard" style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <div className="sl-head">
        <span className="sl-r">
          <span style={{ color: 'var(--sl-over-fg)', display: 'flex' }}><Icon d={ICONS.notice} /></span>
          <h2 className="sl-title">Noticeboard</h2>
          {messages.length > 0 && <span className="sl-d" style={{ fontSize: 13 }}>{messages.length} {messages.length === 1 ? 'notice' : 'notices'}</span>}
        </span>
        {canEdit && <button type="button" className="sl-link" aria-expanded={composing} onClick={() => setComposing(!composing)}>{composing ? 'Close' : 'Add a notice'}</button>}
      </div>
      <div style={{ padding: '12px 20px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.length === 0 && !composing && (
          <p className="sl-d" style={{ margin: 0, lineHeight: 1.5 }}>No notices. {canEdit ? 'Add one for anything the whole team should know today.' : 'Anything the whole team should know today appears here.'}</p>
        )}
        {messages.map((msg, i) => {
          const when = noticeWhen(msg.addedAt);
          const until = msg.until && msg.until > todayIso ? noticeUntilLabel(msg.until) : '';
          return (
            <div key={msg.id || i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', paddingTop: i > 0 ? 10 : 0, borderTop: i > 0 ? '1px solid var(--sl-line)' : 0 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0, lineHeight: 1.45, overflowWrap: 'anywhere', color: 'var(--g-text-hi)' }}>{msg.text}</p>
                <span className="sl-d" style={{ fontSize: 13 }}>{msg.author || 'Unsigned'}{when && ` · ${when}`}{until && ` · shows until ${until}`}</span>
              </div>
              {canEdit && (
                <button type="button" onClick={() => onRemove(msg)} title="Delete this notice" aria-label={`Delete the notice: ${msg.text.slice(0, 60)}`}
                  className="sl-d hover:text-ink-max" style={{ background: 'none', border: 0, borderRadius: 8, cursor: 'pointer', width: 44, height: 44, margin: '-8px -12px -8px 0', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon d={ICONS.close} size={15} /></button>
              )}
            </div>
          );
        })}
        {canEdit && composing && (
          <form onSubmit={(e) => { e.preventDefault(); post(); }} className="sl-r" style={{ gap: 8, flexWrap: 'wrap', paddingTop: messages.length > 0 ? 10 : 0, borderTop: messages.length > 0 ? '1px solid var(--sl-line)' : 0 }}>
            <input type="text" autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setComposing(false); }}
              placeholder="What should the team know?" aria-label="New notice"
              style={{ flex: '1 1 180px', minWidth: 0, minHeight: 44, padding: '0 12px', borderRadius: 10, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-max)' }} />
            <select value={chosen.id} onChange={(e) => setUntilId(e.target.value)} aria-label="How long the notice shows" title="How long the notice shows"
              style={{ flex: '0 1 auto', minWidth: 0, minHeight: 44, padding: '0 10px', borderRadius: 10, fontSize: 14, background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-max)' }}>
              {untilOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <button type="submit" className="sl-btn" disabled={!value.trim()}>Post notice</button>
          </form>
        )}
      </div>
    </section>
  );
}
