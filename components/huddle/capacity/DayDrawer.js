'use client';
// One day opened from the grid: why demand is predicted as it is, the note
// for the day, who is offering urgent slots each session (duty doctor
// named), and the routine slots split into free, embargoed and booked.
//
// It slides over the right-hand edge without a scrim, so another day can be
// picked from the grid behind it with the pointer. On a phone it takes the
// full width. Focus moves into it when it opens, Tab stays inside it, and
// closing it puts focus back on the day it was opened from.
import { forwardRef, useEffect, useRef } from 'react';
import { matchesStaffMember, titleCaseName } from '@/lib/data';
import { confirmDialog } from '@/components/ui';
import { sessionState, demandChipStyle, STATE_FG } from './bands';

// Explains the demand prediction for the day. Lists the biggest contributors
// ("Mondays +12, school holiday +8") so the number is not a black box.
// Skipped on bank holidays and on days with no prediction.
export function PredictionBand({ day, convRate }) {
  if (!day || day.isBH || !day.pred?.predicted) return null;
  const pred = day.pred;
  const predicted = Math.round(pred.predicted);
  const needed = Math.round(predicted * (convRate || 0.25));
  const conf = pred.confidence;
  const confLow = conf?.low ? Math.round(conf.low) : null;
  const confHigh = conf?.high ? Math.round(conf.high) : null;
  const f = pred.factors || {};
  const factors = [];
  if (f.dayOfWeek?.effect) factors.push({ label: f.dayOfWeek.day || 'Day of week', effect: f.dayOfWeek.effect });
  if (f.month?.effect) factors.push({ label: 'Time of year', effect: f.month.effect });
  if (f.schoolHoliday) factors.push({ label: 'School holiday', effect: f.schoolHoliday });
  if (f.firstWeekBack) factors.push({ label: 'First week back', effect: f.firstWeekBack });
  if (f.firstDayBack) factors.push({ label: 'First day back from break', effect: f.firstDayBack });
  if (f.secondDayBack) factors.push({ label: 'Second day back', effect: f.secondDayBack });
  if (f.nearBankHoliday) factors.push({ label: `Near bank holiday (${f.nearBankHoliday.daysAway} ${f.nearBankHoliday.daysAway === 1 ? 'day' : 'days'} away)`, effect: f.nearBankHoliday.effect });
  if (f.christmasPeriod) factors.push({ label: 'Christmas period', effect: f.christmasPeriod });
  if (f.endOfMonth) factors.push({ label: 'End of month', effect: f.endOfMonth });
  if (f.shortWeek?.effect) factors.push({ label: `Short week (${f.shortWeek.workingDays} days)`, effect: f.shortWeek.effect });
  if (f.weather?.effect) factors.push({ label: f.weather.label || 'Weather', effect: f.weather.effect });
  if (f.heavyRain?.effect) factors.push({ label: 'Heavy rain', effect: f.heavyRain.effect });
  if (f.postRainRebound?.effect) factors.push({ label: 'Post-rain rebound', effect: f.postRainRebound.effect });
  if (f.mediaOverride?.effect) factors.push({ label: f.mediaOverride.label || 'Media event', effect: f.mediaOverride.effect });
  factors.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
  const top = factors.slice(0, 3);
  return (
    <div style={{ padding: '12px 20px', background: 'var(--accent-soft)', borderBottom: '1px solid var(--sl-line)' }}>
      <div className="flex items-baseline flex-wrap" style={{ gap: '4px 16px' }}>
        <span className="flex items-baseline" style={{ gap: 8 }}>
          <span className="sl-h" style={{ fontSize: 26, fontWeight: 500, color: 'var(--g-text-max)' }}>{predicted}</span>
          <span className="sl-d" style={{ fontSize: 13 }}>requests predicted</span>
          <span style={{ fontSize: 12, borderRadius: 5, padding: '0 6px', ...demandChipStyle(day.dc) }}>{day.dc.mark ? `${day.dc.mark} ` : ''}{day.dc.label}</span>
        </span>
        <span className="flex items-baseline" style={{ gap: 6 }}>
          <span className="sl-h" style={{ fontSize: 18, fontWeight: 500, color: 'var(--sl-tight-fg)' }}>{needed}</span>
          <span className="sl-d" style={{ fontSize: 13 }}>urgent slots needed</span>
        </span>
        {confLow !== null && confHigh !== null && <span className="sl-d" style={{ fontSize: 13 }}>range {confLow}{'\u2013'}{confHigh}</span>}
        {pred.usingFallback && <span style={{ fontSize: 13, color: 'var(--sl-tight-fg)' }}>estimate, not yet calibrated for this practice</span>}
      </div>
      {top.length > 0 && (
        <div className="flex items-center flex-wrap" style={{ gap: 6, marginTop: 8 }}>
          <span className="sl-k">Drivers</span>
          {top.map((tf, i) => (
            <span key={i} className="sl-chip sl-chip-mute" style={{ fontSize: 12 }}>
              {tf.label}
              <span className="sl-m" style={{ fontWeight: 700, color: tf.effect > 0 ? 'var(--sl-tight-fg)' : 'var(--sl-ok-fg)' }}>{tf.effect > 0 ? '+' : ''}{Math.round(tf.effect)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function RoutineDonut({ avail, emb, booked }) {
  const total = avail + emb + booked;
  if (total === 0) return <div className="sl-d" style={{ fontSize: 13, padding: '6px 0' }}>No routine slots on EMIS for this day.</div>;
  const r = 30, c = 2 * Math.PI * r;
  const aLen = (avail / total) * c, eLen = (emb / total) * c, bLen = (booked / total) * c;
  const rows = [['Available', avail, 'var(--sl-ok)', 'var(--sl-ok-fg)'], ['Embargoed', emb, 'var(--sl-tight)', 'var(--sl-tight-fg)'], ['Booked', booked, 'var(--sl-short)', 'var(--sl-short-fg)']];
  return (
    <div className="flex items-center" style={{ gap: 16 }}>
      <svg viewBox="0 0 80 80" role="img" aria-label={`${total} routine slots: ${avail} available, ${emb} embargoed, ${booked} booked`} style={{ width: 72, height: 72, flex: 'none' }}>
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--sl-track)" strokeWidth="8" />
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--sl-ok)" strokeWidth="8" strokeDasharray={`${aLen} ${c}`} transform="rotate(-90 40 40)" />
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--sl-tight)" strokeWidth="8" strokeDasharray={`${eLen} ${c}`} strokeDashoffset={-aLen} transform="rotate(-90 40 40)" />
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--sl-short)" strokeWidth="8" strokeDasharray={`${bLen} ${c}`} strokeDashoffset={-(aLen + eLen)} transform="rotate(-90 40 40)" />
        <text x="40" y="39" textAnchor="middle" style={{ fill: 'var(--g-text-max)', fontSize: 15, fontWeight: 600 }}>{total}</text>
        <text x="40" y="50" textAnchor="middle" style={{ fontSize: 10, fill: 'var(--g-text-mid)' }}>total</text>
      </svg>
      <div className="flex flex-col" style={{ gap: 5, flex: 1, minWidth: 0 }}>
        {rows.map(([l, n, fill, fg]) => (
          <div key={l} className="sl-sb" style={{ fontSize: 13 }}>
            <span className="sl-r" style={{ gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: fill }} /><span className="sl-d">{l}</span></span>
            <span style={{ fontWeight: 600, color: fg }}>{n}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function People({ list, siteCol }) {
  if (!list.length) return <div className="sl-d" style={{ fontSize: 13, padding: '6px 0' }}>Nobody has slots.</div>;
  return (
    <div>
      {list.map((c, j) => {
        const lc = c.loc ? siteCol(c.loc) : null;
        return (
          <div key={j} className="sl-row" style={{ padding: '7px 0', gap: 8, fontSize: 13 }} title={c.loc || undefined}>
            <span aria-hidden="true" style={{ width: 3, height: 14, borderRadius: 2, flex: 'none', background: lc || 'transparent' }} />
            <span className="truncate" style={{ flex: 1, minWidth: 0, color: 'var(--g-text-soft)' }}>{c.name}</span>
            <span style={{ fontWeight: 600 }}>{c.slots + c.bkd}</span>
          </div>
        );
      })}
    </div>
  );
}

function UrgentBlock({ label, slots, target, duty, list, teamClin, siteCol }) {
  const state = sessionState(slots, target);
  const dutyName = duty ? (teamClin.find((tc) => matchesStaffMember(duty.name, tc))?.name || duty.name) : null;
  return (
    <section className="sl-in" style={{ padding: '12px 14px' }}>
      <div className="sl-sb" style={{ marginBottom: 6 }}>
        <span className="sl-k">{label} urgent</span>
        <span>
          <span className="sl-h" style={{ fontSize: 20, fontWeight: 500, color: STATE_FG[state] }}>{slots}</span>
          {target > 0 && <span className="sl-d" style={{ fontSize: 13 }}> of {target}</span>}
        </span>
      </div>
      {dutyName && (
        <div className="sl-r" style={{ gap: 6, padding: '5px 8px', borderRadius: 8, marginBottom: 4, fontSize: 13, fontWeight: 600, background: 'var(--duty-bg)', border: '1px solid var(--duty-bd)', color: 'var(--duty-fg)' }}>
          <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 2L15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2z" /></svg>
          {dutyName} (duty)
        </div>
      )}
      <People list={list} siteCol={siteCol} />
    </section>
  );
}

// Who is at each site: the count the calendar shows, with the names behind
// it. The same figures as the hover on the staffing layer, readable by
// touch and keyboard.
function tidyName(csvName, teamClin) {
  const m = teamClin.find((tc) => matchesStaffMember(csvName, tc));
  return m?.name || titleCaseName(String(csvName || '').replace(/\s*\([^)]*\)\s*$/, '').trim()) || csvName;
}
function StaffingBlock({ entries, teamClin }) {
  if (!entries.length) return null;
  const tone = { short: 'short', tight: 'tight', ok: 'ok' };
  const word = { short: 'Below minimum', tight: 'On minimum', ok: 'Above minimum' };
  return (
    <section className="sl-in" style={{ padding: '12px 14px' }}>
      <div className="sl-k" style={{ marginBottom: 2 }}>Site staffing</div>
      {entries.map((e) => {
        const n = e.isTotal ? e.counted.length : (e.worstCount ?? e.counted.length);
        const split = !e.isTotal && e.sessions && Object.keys(e.sessions).length > 1
          ? ['am', 'pm', 'eve'].filter((k) => k in e.sessions).map((k) => `${k.toUpperCase()} ${e.sessions[k]}`).join(', ') : null;
        return (
          <div key={e.site.name} className="sl-row" style={{ padding: '8px 0', gap: 8, fontSize: 13, alignItems: 'flex-start' }}>
            <span aria-hidden="true" style={{ width: 3, height: 16, borderRadius: 2, flex: 'none', marginTop: 2, background: e.isTotal ? 'var(--g-text-mid)' : e.site.colour || 'var(--g-text-mid)' }} />
            <span style={{ flex: 1, minWidth: 0, lineHeight: 1.45 }}>
              <span style={{ fontWeight: 600, color: 'var(--g-text-hi)' }}>{e.site.name}</span>
              {split && <span className="sl-d"> {'\u00b7'} {split}</span>}
              <span style={{ display: 'block', color: 'var(--g-text-soft)' }}>
                {e.counted.length ? e.counted.map((nm) => tidyName(nm, teamClin)).join(', ') : 'Nobody with bookable slots'}
              </span>
              {e.basedButOut.length > 0 && (
                <span className="sl-d" style={{ display: 'block' }}>Here without bookable slots: {e.basedButOut.map((nm) => tidyName(nm, teamClin)).join(', ')}</span>
              )}
            </span>
            <span className="text-right" style={{ flex: 'none', lineHeight: 1.45 }}>
              <span style={{ fontWeight: 600 }}>{n}</span>
              {e.threshold != null && <span className="sl-d"> of {e.threshold}</span>}
              {tone[e.state] && <span className={`sl-chip sl-chip-${tone[e.state]}`} style={{ display: 'flex', fontSize: 12, marginTop: 2 }}>{word[e.state]}</span>}
            </span>
          </div>
        );
      })}
      <p className="sl-d" style={{ fontSize: 12, margin: '8px 0 0', lineHeight: 1.45 }}>A clinician counts for a site only with bookable slots there, urgent or routine. Each site is judged on its thinnest session.</p>
    </section>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const DayDrawer = forwardRef(function DayDrawer(props, ref) {
  if (!props.day) return null;
  return <OpenDrawer {...props} forwardedRef={ref} />;
});

// Mounted only while a day is open, so mounting and unmounting are the
// drawer opening and closing.
function OpenDrawer({ day, staffing = [], clin, convRate, teamClin, siteCol, onClose, canEdit, note, forwardedRef }) {
  const box = useRef(null);
  const closeBtn = useRef(null);
  const lastDay = useRef(day.isoKey);
  useEffect(() => { lastDay.current = day.isoKey; }, [day.isoKey]);
  useEffect(() => {
    closeBtn.current?.focus({ preventScroll: true });
    return () => {
      // Hand focus back to the day cell, unless the click that closed the
      // drawer has already put it somewhere else.
      const a = document.activeElement;
      if (a && a !== document.body) return;
      document.querySelector(`[data-day="${lastDay.current}"]`)?.focus({ preventScroll: true });
    };
  }, []);
  const setRefs = (el) => {
    box.current = el;
    if (typeof forwardedRef === 'function') forwardedRef(el); else if (forwardedRef) forwardedRef.current = el;
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Tab' || !box.current) return;
    const items = Array.from(box.current.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !box.current.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !box.current.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  };
  const existing = note.annotations[day.isoKey];
  const title = `${day.dayName} ${day.dayNum} ${day.date.toLocaleDateString('en-GB', { month: 'long' })}`;
  const removeNote = async () => {
    const ok = await confirmDialog({ title: 'Delete this note?', message: `The note for ${title} will be removed for everyone.`, confirmLabel: 'Delete', danger: true });
    if (ok) note.remove(day.isoKey);
  };
  return (
    <aside ref={setRefs} role="dialog" aria-label={title} onKeyDown={onKeyDown}
      className="fixed top-0 right-0 bottom-0 z-40 flex flex-col animate-slide-in-right w-full sm:w-[440px]"
      style={{ background: 'var(--g-panel)', borderLeft: '1px solid var(--sl-edge)', boxShadow: '-12px 0 32px rgba(0,0,0,0.35)', fontSize: 14, color: 'var(--g-text-hi)' }}>
      <div className="sl-head" style={{ flex: 'none' }}>
        <h2 className="sl-title">{title}</h2>
        <button ref={closeBtn} type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className="sl-btn" style={{ width: 44, padding: 0 }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      </div>
      <PredictionBand day={day} convRate={convRate} />
      <div className="overflow-y-auto flex flex-col" style={{ flex: 1, padding: '14px 20px', gap: 12 }}>
        {/* The note for this day */}
        <section className="sl-in" style={{ padding: '12px 14px', borderColor: existing ? 'var(--sl-tight)' : undefined }}>
          <div className="sl-sb" style={{ marginBottom: 6 }}>
            <span className="sl-k">Note</span>
            {!note.editing && canEdit && (
              <button type="button" className="sl-link" onClick={note.startEdit} style={{ minHeight: 32 }}>{existing ? 'Edit' : 'Add note'}</button>
            )}
          </div>
          {note.editing ? (
            <div className="flex flex-col" style={{ gap: 8 }}>
              <textarea value={note.draft} onChange={(e) => note.setDraft(e.target.value)} maxLength={1000} rows={3} autoFocus
                aria-label={`Note for ${title}`} placeholder="For example: locum in the morning, training in the afternoon, a surge expected"
                onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); note.cancel(); } }}
                style={{ width: '100%', fontSize: 14, borderRadius: 8, padding: 8, resize: 'vertical', background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }} />
              <div className="sl-r" style={{ gap: 8 }}>
                <button type="button" onClick={() => note.save(day.isoKey)} disabled={note.saving} className="sl-btn sl-btn-primary sl-btn-sm">{note.saving ? 'Saving\u2026' : 'Save note'}</button>
                <button type="button" onClick={note.cancel} className="sl-btn sl-btn-sm">Cancel</button>
                {existing && <button type="button" onClick={removeNote} disabled={note.saving} className="sl-link" style={{ marginLeft: 'auto', minHeight: 34, color: 'var(--sl-short-fg)' }}>Delete note</button>}
              </div>
            </div>
          ) : existing ? (
            <p style={{ margin: 0, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{existing.note}</p>
          ) : (
            <p className="sl-d" style={{ margin: 0, fontSize: 13 }}>{canEdit ? 'No note for this day. Add one to jot down context: locum cover, training, an expected surge.' : 'No note for this day.'}</p>
          )}
          {note.error && <p role="alert" style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--sl-short-fg)' }}>{note.error}</p>}
        </section>

        <UrgentBlock label="AM" slots={day.amS} target={day.amT} duty={day.amDuty} list={clin.am} teamClin={teamClin} siteCol={siteCol} />
        <UrgentBlock label="PM" slots={day.pmS} target={day.pmT} duty={day.pmDuty} list={clin.pm} teamClin={teamClin} siteCol={siteCol} />

        <section className="sl-in" style={{ padding: '12px 14px' }}>
          <div className="sl-sb" style={{ marginBottom: 8 }}>
            <span className="sl-k">Routine</span>
            <span className="sl-h" style={{ fontSize: 20, fontWeight: 500, color: 'var(--g-text-max)' }}>{day.rTotal}</span>
          </div>
          <div style={{ marginBottom: 8 }}><RoutineDonut avail={day.rA} emb={day.rE} booked={day.rB} /></div>
          <People list={clin.rout} siteCol={siteCol} />
        </section>

        <StaffingBlock entries={staffing} teamClin={teamClin} />
      </div>
    </aside>
  );
}
export default DayDrawer;
