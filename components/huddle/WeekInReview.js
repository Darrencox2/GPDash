'use client';
// Week review: the pre-flight check for a week, under Capacity planning.
//
// Opens on next week, because that is the week someone can still fix.
// The page is laid out as the Slate design draws it:
//   1. the top row: the sentence for the week and the sign-off button
//   2. a strip: the week's status, then five day cards (demand, and the
//      urgent slots of each session as solid state tiles). Click a day and
//      its full checklist opens underneath
//   3. two columns: Checks, one row per check with a Look / Fix / Done
//      chip, each row opening its five-day detail in place; and Open
//      items, every open flag grouped under its day, worst first, each with
//      the link that opens the right place and a way to acknowledge it
// Every name goes to that person's rota, every day to Today, every
// capacity figure to the capacity week view, every ward round to its
// set-up. The numbers come from lib/week-review.js; this file draws them.
import { useState, useEffect, useMemo, useRef, Fragment } from 'react';
import { assembleWeekReview, mondayOf, displayNameFor } from '@/lib/week-review';
import { canEditPracticeData } from '@/lib/permissions';
import { getSchoolHolidaysForLEA } from '@/lib/school-holidays-by-lea';
import { matchesStaffMember } from '@/lib/data';
import { createClient } from '@/utils/supabase/client';
import { promptDialog, confirmDialog } from '@/components/ui';
import { PageTop, Panel, Tile, Chip } from '@/components/ui/slate';
import SetupPanel from '@/components/huddle/review/SetupPanel';

const SEV = {
  high:   { label: 'to fix', word: 'Fix', tone: 'short', colour: 'var(--sl-short-fg)', rank: 0 },
  medium: { label: 'to check', word: 'Check', tone: 'tight', colour: 'var(--sl-tight-fg)', rank: 1 },
  info:   { label: 'to note', word: 'Note', tone: 'over', colour: 'var(--sl-over-fg)', rank: 2 },
};
const OK = 'var(--sl-ok-fg)';
const FAINT = 'var(--g-text-mid)';
const STATE_COLOUR = { short: 'var(--sl-short-fg)', tight: 'var(--sl-tight-fg)', ok: OK, none: FAINT };
const TONE_COLOUR = { short: 'var(--sl-short-fg)', tight: 'var(--sl-tight-fg)', ok: OK, over: 'var(--sl-over-fg)', mute: FAINT };
// The kit builds these class names from a tone, so Tailwind never sees them
// written out and drops their rules. Naming them here keeps them in the CSS:
// sl-chip-short sl-chip-tight sl-chip-ok sl-chip-mute sl-chip-over
// sl-short sl-tight sl-ok sl-over sl-none
const CHIP_LABEL = { short: 'Fix', tight: 'Look', ok: 'Done', mute: 'Not set up' };
const DUTY = { fg: 'var(--duty-fg)' };
const SESSION_WORD = { am: 'morning', pm: 'afternoon' };
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

const S = {
  meta: { fontSize: 12, color: 'var(--g-text-mid)' },
  link: { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', font: 'inherit', textAlign: 'left' },
};

// The state of a session's urgent slots against its target.
function urgentState(u) {
  if (!u || !(u.target > 0)) return 'none';
  return u.pct >= 100 ? 'ok' : u.pct >= 80 ? 'tight' : 'short';
}
// ISO week number: the week the calendar on the wall calls it.
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}
function localIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// "11 to 15 January", or "29 June to 3 July" across a month end.
function fmtRange(a, b) {
  const month = (d) => d.toLocaleDateString('en-GB', { month: 'long' });
  return a.getMonth() === b.getMonth() ? `${a.getDate()} to ${b.getDate()} ${month(b)}` : `${a.getDate()} ${month(a)} to ${b.getDate()} ${month(b)}`;
}
function fmtDate(iso) {
  const d = new Date(iso + 'T12:00:00');
  return `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}`;
}
function fmtWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
// "Katie Ellison" -> "K Ellison" when there is no room for the forename.
function short(name) {
  const s = String(name || '').trim();
  if (s.length <= 14) return s;
  const i = s.indexOf(' ');
  return i < 1 ? s : `${s[0]} ${s.slice(i + 1)}`;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;

// A chevron that says open or closed.
function Chevron({ open, colour = 'var(--g-text-mid)' }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={colour} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
      className="motion-reduce:transition-none" style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 120ms', flex: 'none' }}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}
// A coloured dot: the verdict in one glyph.
function Dot({ colour, size = 8 }) {
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 999, background: colour, display: 'inline-block', flex: 'none' }} />;
}

export default function WeekInReview({ data, saveData, huddleData, toast, setActiveSection, onOpenDate, onOpenWeek, onOpenClinician, requestedOpen }) {
  const canEdit = canEditPracticeData(data);
  const hs = useMemo(() => data?.huddleSettings || {}, [data?.huddleSettings]);
  const practiceId = data?._v4?.practiceId || null;
  const userId = data?._v4?.userId || null;
  const myName = data?._v4?.linkedClinicianName || data?._v4?.userEmail || 'Someone';
  const clinicians = useMemo(() => (Array.isArray(data?.clinicians) ? data.clinicians : Object.values(data?.clinicians || {})), [data?.clinicians]);

  // Week offset from the current week. 1 = next week, the default: the
  // week there is still time to fix.
  const [offset, setOffset] = useState(1);
  const monday = useMemo(() => {
    const m = mondayOf(new Date());
    m.setDate(m.getDate() + offset * 7);
    return m;
  }, [offset]);

  const predictionOptions = useMemo(() => {
    const opts = {};
    if (data?._v4?.demandSettings) opts.demandSettings = data._v4.demandSettings;
    if (data?._v4?.practiceAdminDistrict) {
      const cal = getSchoolHolidaysForLEA(data._v4.practiceAdminDistrict);
      if (cal?.ranges) opts.schoolHolidayRanges = cal.ranges;
    }
    if (typeof data?._v4?.practiceListSize === 'number') opts.listSize = data._v4.practiceListSize;
    return opts;
  }, [data?._v4?.demandSettings, data?._v4?.practiceAdminDistrict, data?._v4?.practiceListSize]);

  const week = useMemo(
    () => assembleWeekReview({ data, huddleData, monday, predictionOptions }),
    [data, huddleData, monday, predictionOptions]
  );
  const days = week.days;

  // ── The sign-off record ─────────────────────────────────────────────
  const [review, setReview] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!practiceId) return;
    let cancelled = false;
    setReview(null);
    (async () => {
      try {
        const supabase = createClient();
        const { data: row } = await supabase
          .from('week_reviews')
          .select('id, week_start, reviewed_by, reviewed_by_name, reviewed_at, note, acknowledged, updated_at')
          .eq('practice_id', practiceId)
          .eq('week_start', week.mondayIso)
          .maybeSingle();
        if (!cancelled && row) setReview(row);
      } catch { /* the table may not exist yet - the page still works without a record */ }
    })();
    return () => { cancelled = true; };
  }, [practiceId, week.mondayIso]);

  // The week before: the status strip says whether it was signed off.
  // undefined = not known, null = no record, otherwise the record.
  const prevIso = useMemo(() => { const p = new Date(monday); p.setDate(p.getDate() - 7); return localIso(p); }, [monday]);
  const [prevReview, setPrevReview] = useState(undefined);
  useEffect(() => {
    if (!practiceId) return;
    let cancelled = false;
    setPrevReview(undefined);
    (async () => {
      try {
        const supabase = createClient();
        const { data: row, error } = await supabase
          .from('week_reviews')
          .select('week_start, reviewed_by_name, reviewed_at')
          .eq('practice_id', practiceId)
          .eq('week_start', prevIso)
          .maybeSingle();
        if (!cancelled && !error) setPrevReview(row || null);
      } catch { /* as above: no table, no line about last week */ }
    })();
    return () => { cancelled = true; };
  }, [practiceId, prevIso]);

  const persist = async (patch) => {
    if (!practiceId || !canEdit) return;
    setSaving(true);
    try {
      const supabase = createClient();
      const base = { practice_id: practiceId, week_start: week.mondayIso, acknowledged: review?.acknowledged || {} };
      const { data: row, error } = await supabase
        .from('week_reviews')
        .upsert({ ...base, ...(review || {}), ...patch, practice_id: practiceId, week_start: week.mondayIso }, { onConflict: 'practice_id,week_start' })
        .select('id, week_start, reviewed_by, reviewed_by_name, reviewed_at, note, acknowledged, updated_at')
        .single();
      if (error) throw error;
      setReview(row);
      return row;
    } catch (e) {
      toast?.(`Could not save the review: ${e?.message || e}`, 'error');
    } finally { setSaving(false); }
  };

  const acknowledged = review?.acknowledged || {};
  const isOpen = (f) => !acknowledged[f.id];
  const openFlags = week.flags.filter(isOpen);
  const openCounts = { high: 0, medium: 0, info: 0 };
  for (const f of openFlags) openCounts[f.severity] += 1;
  const reviewed = !!review?.reviewed_at;

  const markReviewed = async () => {
    let msg = `Mark the week of ${week.label} as reviewed?`;
    if (openCounts.high > 0) msg = `${plural(openCounts.high, 'item')} still need${openCounts.high === 1 ? 's' : ''} fixing. Mark the week of ${week.label} as reviewed anyway?`;
    const ok = await confirmDialog({ title: 'Mark week reviewed', message: msg, confirmLabel: 'Mark reviewed' });
    if (!ok) return;
    const note = await promptDialog({ title: 'Anything to note for this week?', message: 'The note is shown beside the sign-off. Leave it empty if there is nothing to add.', label: 'Note (optional)', defaultValue: review?.note || '' });
    const row = await persist({ reviewed_by: userId, reviewed_by_name: myName, reviewed_at: new Date().toISOString(), note: note == null ? (review?.note || null) : (note.trim() || null) });
    // persist reports its own failure; only a saved sign-off is announced.
    if (row) toast?.('Week marked as reviewed');
  };
  const reopen = async () => {
    const ok = await confirmDialog({ title: 'Reopen this week?', message: `The sign-off by ${review?.reviewed_by_name || 'someone'} is cleared so the week can be checked again. The note and acknowledged items are kept.`, confirmLabel: 'Reopen' });
    if (!ok) return;
    await persist({ reviewed_by: null, reviewed_by_name: null, reviewed_at: null });
  };
  const acknowledge = async (flag) => {
    const reason = await promptDialog({ title: 'Fine, because', message: `${flag.day}: ${flag.text}.`, label: 'Why it is fine', validate: (v) => (!v || !v.trim() ? 'Say why, so the next reviewer knows.' : '') });
    if (reason == null) return;
    await persist({ acknowledged: { ...acknowledged, [flag.id]: { by: myName, at: new Date().toISOString(), reason: reason.trim() } } });
  };
  const unacknowledge = async (flag) => {
    const next = { ...acknowledged };
    delete next[flag.id];
    await persist({ acknowledged: next });
  };

  // ── Where clicks go ─────────────────────────────────────────────────
  const [setupOpen, setSetupOpen] = useState(false);
  const setupRef = useRef(null);
  const openSetup = () => {
    setSetupOpen(true);
    setTimeout(() => setupRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };
  // Arriving from Settings with the ward round setup asked for.
  useEffect(() => { if (requestedOpen?.key === 'ward-rounds') setSetupOpen(true); }, [requestedOpen]);
  const saveConfig = (next) => { if (canEdit) saveData({ ...data, huddleSettings: { ...hs, weekReview: next } }, false); };
  const openDay = (iso) => onOpenDate?.(iso);
  const openCapacity = () => onOpenWeek?.(offset + 1);
  const openPerson = (csvOrName) => {
    const c = clinicians.find((x) => x.name === csvOrName) || clinicians.find((x) => matchesStaffMember(csvOrName, x));
    if (c?.initials) onOpenClinician?.(c);
  };
  const canOpenPerson = (csvOrName) => !!onOpenClinician && !!(clinicians.find((x) => x.name === csvOrName) || clinicians.find((x) => matchesStaffMember(csvOrName, x)))?.initials;

  // Which day's checklist is open, and which check's week detail.
  const [dayOpen, setDayOpen] = useState(null);       // iso or null
  const [checksOpen, setChecksOpen] = useState({});   // { [id]: true }
  const toggleCheck = (id) => setChecksOpen((o) => ({ ...o, [id]: !o[id] }));
  const [showAck, setShowAck] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const dayPanelRef = useRef(null);
  useEffect(() => { setDayOpen(null); }, [week.mondayIso]);
  const jumpToDay = (iso) => {
    setDayOpen(iso);
    setTimeout(() => dayPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };

  // A person's name, clickable when they are on the register.
  const Person = ({ name, display, duty, dim }) => {
    const label = short(display || name);
    const style = { fontWeight: 600, color: duty ? DUTY.fg : dim ? FAINT : 'var(--g-text-hi)' };
    return canOpenPerson(name)
      ? <button type="button" onClick={() => openPerson(name)} title={`${display || name}: open rota`} style={{ ...S.link, ...style, textDecoration: 'underline dotted', textUnderlineOffset: 3 }}>{label}</button>
      : <span style={style} title={display || name}>{label}</span>;
  };

  // ── Verdicts per check, across the week ─────────────────────────────
  const live = days.filter((d) => d.hasData && !d.closed);
  const countFlags = (kind) => openFlags.filter((f) => f.kind === kind).length;
  // Each check: its name, a one-line finding, a tone for the chip (short =
  // Fix, tight = Look, ok = Done, mute = not set up), what the check is
  // measured against, and where its figures live.
  const checks = useMemo(() => {
    const out = [];
    if (!live.length) return out;
    const flagsOf = (...kinds) => openFlags.filter((f) => kinds.includes(f.kind));
    // One open flag says exactly what is wrong; several are summed up.
    const say = (list, summary) => (list.length === 1 ? `${list[0].day}: ${list[0].text}` : summary);
    const verdict = (list, bad, good, toneIfBad = 'short') => (list.length ? { text: say(list, bad), tone: toneIfBad } : { text: good, tone: 'ok' });
    const fUrg = flagsOf('urgent-short'), nUrg = fUrg.length;
    out.push({ id: 'urgent', title: 'Urgent capacity', sub: 'against the Capacity planning target',
      ...(!week.hasTargets ? { text: 'No targets set', tone: 'mute' } : verdict(fUrg, `${plural(nUrg, 'session')} below target`, 'Every session on target', 'tight')),
      action: onOpenWeek ? { label: 'Open this week in Weekly', go: openCapacity } : null });
    const fDem = flagsOf('demand-over');
    out.push({ id: 'demand', title: 'Predicted demand', sub: 'against urgent slots offered', ...verdict(fDem, `${plural(fDem.length, 'day')} above capacity`, 'Within capacity every day', 'tight') });
    const nSite = countFlags('site-short'), nNobody = countFlags('site-nobody-offering');
    out.push({ id: 'sites', title: 'Clinicians per site', sub: 'GPs with bookable slots, against the site minimum',
      ...(!week.sites.length ? { text: 'No sites set up', tone: 'mute' } : verdict(flagsOf('site-short', 'site-nobody-offering'), `${plural(nSite, 'session')} short${nNobody ? `, ${nNobody} with nobody offering` : ''}`, 'Every site meets its minimum', nSite ? 'short' : 'tight')),
      action: onOpenWeek ? { label: 'Open this week in Weekly', go: openCapacity } : null });
    const fDuty = flagsOf('duty-missing');
    out.push({ id: 'duty', title: 'Duty doctor', sub: 'from the duty slot type',
      ...(!week.hasDutyConfig ? { text: 'Duty slot type not set up', tone: 'mute' } : verdict(fDuty, `${plural(fDuty.length, 'session')} without duty`, 'Named every session')) });
    const nUn = countFlags('ward-uncovered'), nInf = days.reduce((s, d) => s + d.wardRounds.filter((r) => r.status === 'inferred').length, 0), nClash = countFlags('duty-clash');
    const totalRounds = days.reduce((s, d) => s + d.wardRounds.length, 0);
    out.push({ id: 'wards', title: 'Ward rounds', sub: week.config.wardRounds.length ? week.config.wardRounds.map((r) => r.name).join(', ') : 'homes not set up yet',
      ...(!week.config.wardRounds.length
        ? { text: canEdit ? 'Set up the homes to check cover' : 'Homes not set up', tone: 'mute' }
        : nUn ? { text: `${plural(nUn, 'round')} uncovered${nInf ? `, ${nInf} by a stand-in` : ''}${nClash ? `, ${nClash} duty clash` : ''}`, tone: 'short' }
        : nInf || nClash ? { text: `${nInf ? `${nInf} by a stand-in` : ''}${nInf && nClash ? ', ' : ''}${nClash ? `${plural(nClash, 'duty clash', 'duty clashes')}` : ''}`, tone: 'tight' }
        : { text: `All ${totalRounds} covered`, tone: 'ok' }),
      action: canEdit ? { label: 'Set up ward rounds', go: openSetup } : null });
    const nAct = days.reduce((s, d) => s + d.activities.length, 0);
    out.push({ id: 'activities', title: 'Other activities', sub: 'teaching, clinics, school visits', text: nAct ? `${nAct} this week` : 'None this week', tone: 'ok' });
    const fPlan = flagsOf('plan-no-emis', 'emis-but-away'), nUnk = days.reduce((s, d) => s + d.mismatches.unknownNames.length, 0);
    out.push({ id: 'plan', title: 'Plan against EMIS', sub: 'the rota and absences against who has slots',
      ...verdict(fPlan, `${plural(fPlan.length, 'mismatch', 'mismatches')}${nUnk ? `, ${nUnk} not on register` : ''}`, nUnk ? `Agree, ${nUnk} not on register` : 'Plan and EMIS agree') });
    out.push({ id: 'staff', title: 'Staff changes', sub: 'starting or ending this week',
      text: week.staffChanges.length === 1 ? `${fmtDate(week.staffChanges[0].date)}: ${week.staffChanges[0].text}` : week.staffChanges.length ? `${week.staffChanges.length} this week` : 'None this week', tone: 'ok',
      action: setActiveSection ? { label: 'Open Staff changes', go: () => setActiveSection('staff-changes') } : null });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week, openFlags.length, canEdit]);
  const checksClear = checks.filter((c) => c.tone === 'ok').length;

  // ── Cells for the per-check week detail ─────────────────────────────
  const cellBase = { background: 'var(--g-tile)', border: '1px solid var(--sl-line)', borderRadius: 8, padding: '7px 9px', minHeight: 38, fontSize: 13, color: 'var(--g-text-hi)', boxSizing: 'border-box' };
  const closedCell = (d) => <div style={{ ...cellBase, color: FAINT, textAlign: 'center' }}>{d.closed ? (d.closedReason || 'Closed') : 'No export yet'}</div>;
  const DayHead = ({ d }) => (
    <button type="button" onClick={() => jumpToDay(d.iso)} style={{ ...S.link, textAlign: 'center', fontSize: 12, fontWeight: 600, color: d.isToday ? 'var(--accent-text)' : 'var(--g-text-soft)', paddingBottom: 2 }} title="Open this day">
      {d.dayName.slice(0, 3)} <span style={{ fontWeight: 400, color: 'var(--g-text-mid)' }}>{d.dt.getDate()}</span>
    </button>
  );
  const Grid = ({ rows }) => (
    <div style={{ display: 'grid', gridTemplateColumns: '120px repeat(5, minmax(0, 1fr))', gap: 4, minWidth: 660 }}>
      <div />
      {days.map((d) => <DayHead key={d.iso} d={d} />)}
      {rows.map(([label, render]) => (
        <Fragment key={label}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--g-text-hi)', display: 'flex', alignItems: 'center' }}>{label}</div>
          {days.map((d) => <Fragment key={`${label}-${d.iso}`}>{(d.closed || !d.hasData) ? closedCell(d) : render(d)}</Fragment>)}
        </Fragment>
      ))}
    </div>
  );

  const urgentCell = (u) => {
    if (!u) return <div style={cellBase}>–</div>;
    const col = u.target > 0 ? (u.pct >= 100 ? OK : u.pct >= 80 ? SEV.medium.colour : SEV.high.colour) : 'var(--g-text-mid)';
    return (
      <button type="button" onClick={openCapacity} style={{ ...S.link, ...cellBase, width: '100%' }} title="Open this week in Weekly">
        <div className="flex items-baseline gap-1.5">
          <span className="font-mono-data" style={{ fontSize: 15, color: col }}>{u.slots}</span>
          <span style={S.meta}>{u.target > 0 ? `of ${u.target}` : 'no target'}</span>
          {u.pct != null && <span className="ml-auto font-mono-data" style={{ fontSize: 12, color: col }}>{u.pct}%</span>}
        </div>
        {u.target > 0 && <div style={{ height: 3, borderRadius: 999, background: 'var(--sl-track)', marginTop: 5, overflow: 'hidden' }}><div style={{ width: `${Math.min(100, u.pct)}%`, height: '100%', background: col }} /></div>}
      </button>
    );
  };
  const siteCell = (d, site) => {
    const e = d.sites.find((x) => x.site.name === site.name);
    if (!e) return <div style={cellBase}>–</div>;
    return (
      <div style={{ ...cellBase, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {['am', 'pm'].map((s) => {
          const sess = e.sessions?.[s];
          if (!sess) return <div key={s}><span style={S.meta}>{s.toUpperCase()}</span><div style={{ color: FAINT }}>–</div></div>;
          const col = STATE_COLOUR[sess.state] || STATE_COLOUR.none;
          return (
            <div key={s} title={sess.clins.map((c) => `${displayNameFor(c.name, clinicians)}${c.duty ? ' (duty)' : ''}${c.offering ? '' : ' - nothing bookable'}`).join('\n')}>
              <span style={S.meta}>{s.toUpperCase()}</span>
              <div className="flex items-baseline gap-1"><span className="font-mono-data" style={{ fontSize: 15, color: col }}>{sess.offering}</span>{e.threshold != null && <span style={S.meta}>/ {e.threshold}</span>}</div>
            </div>
          );
        })}
      </div>
    );
  };
  // One line per session: two names side by side do not fit a day column.
  const dutyCell = (d) => (
    <div style={{ ...cellBase, display: 'flex', flexDirection: 'column', gap: 2 }}>
      {['am', 'pm'].map((s) => (
        <div key={s} className="flex items-baseline" style={{ gap: 6, minWidth: 0 }}>
          <span style={{ ...S.meta, flex: 'none', width: 22 }}>{s.toUpperCase()}</span>
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{d.duty[s] ? <Person name={d.duty[s].name} display={d.duty[s].display} duty /> : <span style={{ color: week.hasDutyConfig ? SEV.high.colour : FAINT }}>{week.hasDutyConfig ? 'none' : '\u2013'}</span>}</span>
        </div>
      ))}
    </div>
  );
  const wardCell = (d, round) => {
    const r = d.wardRounds.find((x) => x.id === round.id);
    if (!r) return <div style={{ ...cellBase, color: FAINT, textAlign: 'center' }} title="Not due this day">{'\u2013'}</div>;
    const col = r.status === 'uncovered' ? SEV.high.colour : r.status === 'inferred' ? SEV.medium.colour : OK;
    return (
      <div style={{ ...cellBase, borderLeft: `3px solid ${col}` }}>
        {r.holders.length === 0 ? <span style={{ color: col, fontWeight: 600 }}>Nobody</span>
          : r.holders.map((h, i) => <div key={i}><Person name={h.name} display={h.display} /> <span style={S.meta}>{h.session.toUpperCase()}</span></div>)}
      </div>
    );
  };
  const listCell = (items, render) => (!items.length
    ? <div style={{ ...cellBase, color: FAINT }}>none</div>
    : <div style={{ ...cellBase, display: 'flex', flexDirection: 'column', gap: 2 }}>{items.map(render)}</div>);

  const checkDetail = (id) => {
    switch (id) {
      case 'urgent': return <Grid rows={[['Urgent AM', (d) => urgentCell(d.urgent.am)], ['Urgent PM', (d) => urgentCell(d.urgent.pm)]]} />;
      case 'demand': return <Grid rows={[['Predicted', (d) => {
        const { predicted, urgentTotal } = d.demand;
        if (predicted == null) return <div style={{ ...cellBase, color: FAINT }}>–</div>;
        const over = urgentTotal != null && predicted > urgentTotal;
        return <div style={cellBase}><span className="font-mono-data" style={{ fontSize: 15, color: over ? SEV.medium.colour : 'var(--g-text-hi)' }}>{predicted}</span> <span style={S.meta}>vs {urgentTotal} urgent</span></div>;
      }]]} />;
      case 'sites': return <Grid rows={week.sites.map((site) => [site.name, (d) => siteCell(d, site)])} />;
      case 'duty': return <Grid rows={[['Duty', dutyCell]]} />;
      case 'wards': return <Grid rows={[
        ...week.config.wardRounds.map((r) => [r.name, (d) => wardCell(d, r)]),
        [week.config.wardRounds.length ? 'Unmatched' : 'Ward round slots', (d) => listCell(week.config.wardRounds.length ? d.unassignedWardRounds : d.wardRoundHolders, (h, i) => <div key={i}><Person name={h.name} display={h.display} /> <span style={S.meta}>{h.session.toUpperCase()} · {h.count}</span></div>)],
      ]} />;
      case 'activities': return <Grid rows={[['Activities', (d) => listCell(d.activities, (a, i) => <div key={i} title={`${a.type}: ${a.count} slots`}><Person name={a.name} display={a.display} /> <span style={S.meta}>{a.session.toUpperCase()} · {a.type.replace(/^\d{4}\s+/, '')}</span></div>)]]} />;
      case 'plan': return <Grid rows={[['Mismatches', (d) => {
        const m = d.mismatches;
        const items = [
          ...m.plannedNoEmis.map((x) => ({ key: `p${x.id}${x.session}`, name: x.name, note: `${x.session.toUpperCase()} · rota, no EMIS slots`, colour: SEV.high.colour })),
          ...m.emisButAway.map((x) => ({ key: `e${x.id}${x.session}`, name: x.name, note: `${x.session.toUpperCase()} · away, ${x.slots} slots`, colour: SEV.high.colour })),
          ...m.unknownNames.map((n) => ({ key: `u${n}`, name: n, display: n.replace(/\s*\([^)]*\)\s*$/, ''), note: 'not on register', colour: SEV.info.colour })),
        ];
        if (!items.length) return <div style={{ ...cellBase, color: OK }}>Agree</div>;
        return listCell(items, (x) => <div key={x.key} style={{ color: x.colour }}><Person name={x.name} display={x.display} /> <span style={S.meta}>{x.note}</span></div>);
      }]]} />;
      case 'staff': return (
        <div style={{ fontSize: 13, color: 'var(--g-text-hi)', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {week.staffChanges.length === 0 && <span style={{ color: 'var(--g-text-mid)' }}>No starts, leavers, session changes or leave beginning or ending this week.</span>}
          {week.staffChanges.map((c) => <div key={c.id}><button type="button" onClick={() => jumpToDay(c.date)} style={{ ...S.link, color: 'var(--g-text-mid)', fontWeight: 600, textDecoration: 'underline dotted', textUnderlineOffset: 3 }}>{fmtDate(c.date)}</button> {c.text}</div>)}
        </div>
      );
      default: return null;
    }
  };

  // ── One day, in full ────────────────────────────────────────────────
  const dayFlags = (d) => d.flags.filter(isOpen);
  const dayVerdict = (d) => {
    if (d.closed) return { text: d.closedReason || 'Closed', colour: FAINT, tone: 'mute' };
    if (!d.hasData) return { text: 'No export yet', colour: FAINT, tone: 'mute' };
    const fl = dayFlags(d);
    const high = fl.filter((f) => f.severity === 'high').length;
    const med = fl.filter((f) => f.severity === 'medium').length;
    if (high) return { text: `${high} to fix`, colour: SEV.high.colour, tone: 'short' };
    if (med) return { text: `${med} to check`, colour: SEV.medium.colour, tone: 'tight' };
    if (fl.length) return { text: `${fl.length} to note`, colour: SEV.info.colour, tone: 'over' };
    return { text: 'All good', colour: OK, tone: 'ok' };
  };
  // Acknowledge an item ("fine, because…"), or see why it was and undo it.
  const FlagActions = ({ flag, push = true }) => {
    const ack = acknowledged[flag.id];
    if (!canEdit && !ack) return null;
    const place = push ? { marginLeft: 'auto', flex: 'none' } : {};
    return ack
      ? <span style={{ ...S.meta, ...place }} title={`Acknowledged by ${ack.by}, ${fmtWhen(ack.at)}`}>Fine, because: {ack.reason} ({ack.by}){canEdit && <> <button type="button" className="sl-link inline-flex items-center min-h-[44px] lg:min-h-[28px]" onClick={() => unacknowledge(flag)} disabled={saving} style={{ fontSize: 12, marginLeft: 6 }}>Undo</button></>}</span>
      : <button type="button" className="sl-link inline-flex items-center min-h-[44px] lg:min-h-[28px]" onClick={() => acknowledge(flag)} disabled={saving} style={{ ...place, color: 'var(--g-text-mid)' }}>Fine, because…</button>;
  };
  // A line of the day checklist: dot, label, value, and the flag's
  // acknowledge button when the line has a flag.
  const Line = ({ colour, label, children, flag, onClick }) => (
    <div className="flex items-center gap-2 flex-wrap" style={{ padding: '8px 0', borderBottom: '1px solid var(--sl-line)', fontSize: 14, color: 'var(--g-text-hi)' }}>
      <Dot colour={colour} />
      {onClick ? <button type="button" onClick={onClick} style={{ ...S.link, width: 150, flex: 'none', color: 'var(--g-text-soft)', textDecoration: 'underline dotted', textUnderlineOffset: 3 }}>{label}</button> : <span style={{ width: 150, flex: 'none', color: 'var(--g-text-soft)' }}>{label}</span>}
      <span className="flex items-center gap-1.5 flex-wrap" style={{ minWidth: 0 }}>{children}</span>
      {flag && <FlagActions flag={flag} />}
    </div>
  );
  const findFlag = (d, kind, key) => d.flags.find((f) => f.kind === kind && (key == null || f.id.endsWith(':' + key)));

  const DayPanel = ({ d }) => {
    const v = dayVerdict(d);
    return (
      <div ref={dayPanelRef} style={{ scrollMarginTop: 12 }}>
      <Panel aria-label={`${d.dayName} in full`}
        title={`${d.dayName} ${fmtDate(d.iso)}`}
        sub={<Chip tone={v.tone}>{v.text}</Chip>}
        right={<>
          {onOpenDate && <button type="button" className="sl-btn sl-btn-sm" onClick={() => openDay(d.iso)}>Open on Today</button>}
          <button type="button" className="sl-btn sl-btn-sm" onClick={() => setDayOpen(null)} aria-label={`Close ${d.dayName}`} title="Close" style={{ width: 34, padding: 0 }}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </>}>
        <div style={{ padding: '4px 16px 10px' }}>
        {(d.closed || !d.hasData) ? (
          <div style={{ fontSize: 14, color: 'var(--g-text-mid)', padding: '10px 0' }}>{d.closed ? `${d.closedReason || 'Closed'}. ${d.hasData ? 'EMIS still has slots on this day.' : 'Nothing to check.'}` : 'The EMIS export does not reach this day yet. Upload a longer export on Today to check it.'}</div>
        ) : (
          <div>
            {['am', 'pm'].map((s) => {
              const u = d.urgent[s];
              const col = !u || u.target <= 0 ? FAINT : u.pct >= 100 ? OK : u.pct >= 80 ? SEV.medium.colour : SEV.high.colour;
              return <Line key={s} colour={col} label={`Urgent ${s.toUpperCase()}`} flag={findFlag(d, 'urgent-short', s)} onClick={onOpenWeek ? openCapacity : null}>
                <span className="font-mono-data" style={{ color: col }}>{u?.slots ?? 0}</span><span style={S.meta}>{u?.target > 0 ? `of ${u.target} target (${u.pct}%)` : 'no target set'}</span>
              </Line>;
            })}
            <Line colour={d.demand.predicted == null ? FAINT : d.demand.predicted > d.demand.urgentTotal ? SEV.medium.colour : OK} label="Demand" flag={findFlag(d, 'demand-over')}>
              {d.demand.predicted == null ? <span style={S.meta}>no prediction</span> : <><span className="font-mono-data">{d.demand.predicted}</span><span style={S.meta}>predicted vs {d.demand.urgentTotal} urgent slots</span></>}
            </Line>
            {d.sites.map((e) => ['am', 'pm'].map((s) => {
              const sess = e.sessions?.[s];
              if (!sess) return null;
              const col = STATE_COLOUR[sess.state] || STATE_COLOUR.none;
              return <Line key={`${e.site.name}${s}`} colour={sess.offering === 0 && sess.clins.length ? SEV.medium.colour : col} label={`${e.site.name} ${s.toUpperCase()}`} flag={findFlag(d, 'site-short', `${e.site.name}:${s}`) || findFlag(d, 'site-nobody-offering', `${e.site.name}:${s}`)} onClick={onOpenWeek ? openCapacity : null}>
                <span className="font-mono-data" style={{ color: col }}>{sess.offering}</span><span style={S.meta}>{e.threshold != null ? `of ${e.threshold} minimum` : 'offering'} ·</span>
                {sess.clins.map((c) => <Person key={c.name} name={c.name} display={displayNameFor(c.name, clinicians)} duty={c.duty} dim={!c.offering} />)}
              </Line>;
            }))}
            {week.hasDutyConfig && ['am', 'pm'].map((s) => (
              <Line key={`duty${s}`} colour={d.duty[s] ? OK : SEV.high.colour} label={`Duty ${s.toUpperCase()}`} flag={findFlag(d, 'duty-missing', s)}>
                {d.duty[s] ? <Person name={d.duty[s].name} display={d.duty[s].display} duty /> : <span style={{ color: SEV.high.colour }}>nobody holds the duty slot</span>}
              </Line>
            ))}
            {d.wardRounds.map((r) => (
              <Line key={r.id} colour={r.status === 'uncovered' ? SEV.high.colour : r.status === 'inferred' ? SEV.medium.colour : OK} label={r.name} flag={findFlag(d, 'ward-uncovered', r.id) || d.flags.find((f) => f.kind === 'duty-clash' && f.id.includes(`:${r.id}:`))} onClick={canEdit ? () => setSetupOpen(true) : null}>
                {r.holders.length === 0 ? <span style={{ color: SEV.high.colour }}>nobody holds ward round slots</span>
                  : r.holders.map((h, i) => <Fragment key={i}><Person name={h.name} display={h.display} /><span style={S.meta}>{h.session.toUpperCase()} · {h.count} slots</span></Fragment>)}
                {r.status === 'inferred' && <span style={{ ...S.meta, color: SEV.medium.colour }}>not the usual GP</span>}
              </Line>
            ))}
            {(week.config.wardRounds.length ? d.unassignedWardRounds : d.wardRoundHolders).length > 0 && (
              <Line colour={SEV.info.colour} label={week.config.wardRounds.length ? 'Other rounds' : 'Ward rounds'} flag={findFlag(d, 'ward-unclear')}>
                {(week.config.wardRounds.length ? d.unassignedWardRounds : d.wardRoundHolders).map((h, i) => <Fragment key={i}><Person name={h.name} display={h.display} /><span style={S.meta}>{h.session.toUpperCase()} · {h.count}</span></Fragment>)}
              </Line>
            )}
            {d.activities.length > 0 && (
              <Line colour="var(--g-text-mid)" label="Activities">
                {d.activities.map((a, i) => <Fragment key={i}><Person name={a.name} display={a.display} /><span style={S.meta}>{a.session.toUpperCase()} {a.type.replace(/^\d{4}\s+/, '')}{i < d.activities.length - 1 ? ' ·' : ''}</span></Fragment>)}
              </Line>
            )}
            {d.mismatches.plannedNoEmis.map((x) => (
              <Line key={`p${x.id}${x.session}`} colour={SEV.high.colour} label="Not on EMIS" flag={findFlag(d, 'plan-no-emis', `${x.id}:${x.session}`)}>
                <Person name={x.name} display={x.name} /><span style={S.meta}>on the rota {x.session.toUpperCase()}, no EMIS slots</span>
              </Line>
            ))}
            {d.mismatches.emisButAway.map((x) => (
              <Line key={`e${x.id}${x.session}`} colour={SEV.high.colour} label="Away, slots open" flag={findFlag(d, 'emis-but-away', `${x.id}:${x.session}`)}>
                <Person name={x.name} display={x.name} /><span style={S.meta}>{x.reason.toLowerCase()} {x.session.toUpperCase()}, {x.slots} slots still on EMIS</span>
              </Line>
            ))}
            {d.mismatches.unknownNames.length > 0 && (
              <Line colour={SEV.info.colour} label="Not on register" flag={findFlag(d, 'unknown-name')}>
                {d.mismatches.unknownNames.map((n) => <span key={n} style={{ fontWeight: 600 }}>{short(n.replace(/\s*\([^)]*\)\s*$/, ''))}</span>)}
              </Line>
            )}
            {!d.mismatches.plannedNoEmis.length && !d.mismatches.emisButAway.length && (
              <Line colour={OK} label="Plan vs EMIS"><span style={{ color: OK }}>agree</span></Line>
            )}
            {d.flags.filter((f) => f.kind === 'staff-change').map((f) => (
              <Line key={f.id} colour={SEV.info.colour} label="Staff change" onClick={setActiveSection ? () => setActiveSection('staff-changes') : null}><span>{f.text}</span></Line>
            ))}
          </div>
        )}
        </div>
      </Panel>
      </div>
    );
  };

  const selectedDay = days.find((d) => d.iso === dayOpen) || null;

  // ── The sentence the page opens with, and the status strip ──────────
  const weekNo = isoWeek(week.monday);
  const toSort = openCounts.high + openCounts.medium;
  const sentence = `${
    reviewed ? `Signed off by ${review.reviewed_by_name || 'someone'}`
    : !week.hasCsv ? 'No EMIS export yet'
    : !week.hasData ? 'The export does not reach this week yet'
    : toSort === 0 ? `Nothing to sort before sign-off${openFlags.length ? `, ${openFlags.length} to note` : ''}`
    : `${WORDS[toSort] || toSort} ${toSort === 1 ? 'thing' : 'things'} to sort before sign-off`}.`;
  const status = reviewed ? { text: 'Signed off', colour: OK }
    : !week.hasData ? { text: week.hasCsv ? 'Not in the export' : 'No export yet', colour: 'var(--g-text-soft)' }
    : openFlags.length === 0 ? { text: 'Ready to sign off', colour: OK }
    : { text: 'Review due', colour: openCounts.high ? SEV.high.colour : openCounts.medium ? SEV.medium.colour : OK };
  const fmtSigned = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const prevWeekNo = useMemo(() => { const p = new Date(week.monday); p.setDate(p.getDate() - 7); return isoWeek(p); }, [week.monday]);
  const whichWeek = offset === 0 ? ' · this week' : offset === 1 ? ' · next week' : offset === -1 ? ' · last week' : '';
  const headline = { title: `Capacity planning. ${sentence}`, detail: `Week ${weekNo}, ${fmtRange(week.monday, days[4].dt)}${whichWeek.replace(' ·', ',')}.` };

  // ── Open items: what each card is called and where its link goes ────
  // Items sit under their day, so the title names the session and the thing.
  const itemTitle = (f) => {
    const when = f.session ? `, ${SESSION_WORD[f.session]}` : '';
    switch (f.kind) {
      case 'urgent-short': return `Urgent capacity${when}`;
      case 'demand-over': return 'Predicted demand';
      case 'site-short': case 'site-nobody-offering': return `${f.site}${when}`;
      case 'duty-missing': return `Duty doctor${when}`;
      case 'duty-clash': return `Duty and ward round${when}`;
      case 'ward-uncovered': case 'ward-unclear': return `Ward rounds${when}`;
      case 'plan-no-emis': case 'emis-but-away': return `Plan against EMIS${when}`;
      case 'unknown-name': return 'Not on the register';
      case 'staff-change': return 'Staff change';
      case 'closed-with-slots': return 'Closed day with slots';
      case 'no-data': return 'No export';
      default: return 'To look at';
    }
  };
  const itemLink = (f) => {
    if (['urgent-short', 'demand-over', 'site-short', 'site-nobody-offering'].includes(f.kind) && onOpenWeek) return { label: 'Open in Weekly', go: openCapacity };
    if (f.kind === 'staff-change' && setActiveSection) return { label: 'Open Staff changes', go: () => setActiveSection('staff-changes') };
    if (['ward-uncovered', 'ward-unclear'].includes(f.kind) && canEdit) return { label: 'Set up ward rounds', go: openSetup };
    if (onOpenDate) return { label: 'Open on Today', go: () => openDay(f.iso) };
    return null;
  };
  const nAck = week.flags.length - openFlags.length;
  const itemList = showAck ? week.flags : openFlags;
  // Grouped by day, worst first within the day. Nothing is held back: the
  // rows are compact so a long list still scans.
  const bySeverity = (a, b) => SEV[a.severity].rank - SEV[b.severity].rank;
  const itemGroups = days.map((d) => ({ d, items: itemList.filter((f) => f.iso === d.iso).sort(bySeverity) })).filter((g) => g.items.length);
  const stray = itemList.filter((f) => !days.some((d) => d.iso === f.iso)).sort(bySeverity);
  if (stray.length) itemGroups.push({ d: null, items: stray });

  return (
    <div className="sl-page" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PageTop className="!mb-0" headline={headline} actions={<>
        <div className="sl-r" style={{ gap: 4 }}>
          <button type="button" className="sl-btn" onClick={() => setOffset((o) => o - 1)} aria-label="Previous week" title="Previous week" style={{ width: 44, padding: 0, fontSize: 18 }}>&#8249;</button>
          <button type="button" className="sl-btn" onClick={() => setOffset((o) => o + 1)} aria-label="Next week" title="Next week" style={{ width: 44, padding: 0, fontSize: 18 }}>&#8250;</button>
        </div>
        {canEdit && (
          <button type="button" className="sl-btn" onClick={() => setSetupOpen((o) => !o)} title="Set up ward rounds and activity slot types" aria-label="Set up week review" aria-expanded={setupOpen}
            style={{ width: 44, padding: 0, ...(setupOpen ? { borderColor: 'var(--accent-2)' } : {}) }}>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2.2-1.3L14 3h-4l-.3 2.4a7 7 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2.2 1.3L10 21h4l.3-2.4a7 7 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z" /></svg>
          </button>
        )}
        {canEdit && week.hasData && (reviewed
          ? <button type="button" className="sl-btn" onClick={reopen} disabled={saving}>Reopen</button>
          : <button type="button" className="sl-btn sl-btn-primary" onClick={markReviewed} disabled={saving}>Mark week reviewed</button>)}
      </>} />

      {setupOpen && canEdit && (
        <div ref={setupRef} style={{ scrollMarginTop: 12 }}>
          <SetupPanel hs={hs} huddleData={huddleData} clinicians={clinicians} onSave={saveConfig} onClose={() => setSetupOpen(false)} />
        </div>
      )}

      {/* ── The strip: the week's status, then the five days ── */}
      <section className="sl-panel" aria-label="Week in review" style={{ padding: '14px 16px', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'stretch' }}>
        <div className="grow shrink-0 basis-full sm:basis-[200px] sm:max-w-[260px]" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', lineHeight: 1.4, minWidth: 0 }}>
          <span className="sl-k">Week {weekNo}{whichWeek}</span>
          <span className="sl-h" style={{ fontSize: 22, fontWeight: 500, color: status.colour }}>{status.text}</span>
          {reviewed ? (
            <span className="sl-d" style={{ fontSize: 13 }}>{review.reviewed_by_name || 'Someone'}, {fmtWhen(review.reviewed_at)}{review.note && <> · {review.note}</>}</span>
          ) : (
            <>
              {week.hasData && openFlags.length > 0 && (
                <span style={{ fontSize: 13 }}>
                  {['high', 'medium', 'info'].filter((k) => openCounts[k]).map((k, i) => <Fragment key={k}>{i > 0 && <span className="sl-d"> · </span>}<span style={{ color: SEV[k].colour, fontWeight: 600 }}>{openCounts[k]} {SEV[k].label}</span></Fragment>)}
                </span>
              )}
              {week.hasData && openFlags.length === 0 && <span className="sl-d" style={{ fontSize: 13 }}>Every check passes or has been acknowledged</span>}
              {prevReview !== undefined && (
                <span className="sl-d" style={{ fontSize: 13 }}>{prevReview?.reviewed_at ? `Week ${prevWeekNo} signed off ${fmtSigned(prevReview.reviewed_at)}` : `Week ${prevWeekNo} was not signed off`}</span>
              )}
            </>
          )}
          <span className="sl-r" style={{ gap: 12, marginTop: 4 }}>
            <button type="button" className="sl-link" onClick={() => setOffset(0)} aria-current={offset === 0 ? 'true' : undefined} style={offset === 0 ? { color: 'var(--g-text-max)', textDecoration: 'none', fontWeight: 600 } : undefined}>This week</button>
            <button type="button" className="sl-link" onClick={() => setOffset(1)} aria-current={offset === 1 ? 'true' : undefined} style={offset === 1 ? { color: 'var(--g-text-max)', textDecoration: 'none', fontWeight: 600 } : undefined}>Next week</button>
          </span>
        </div>
        {days.map((d) => {
          const v = dayVerdict(d);
          const open = dayOpen === d.iso;
          const live = d.hasData && !d.closed;
          const dutyLine = live && week.hasDutyConfig ? `\nDuty AM: ${d.duty.am ? d.duty.am.display : 'none'}\nDuty PM: ${d.duty.pm ? d.duty.pm.display : 'none'}` : '';
          return (
            <button key={d.iso} type="button" className="sl-in" onClick={() => setDayOpen(open ? null : d.iso)} aria-expanded={open}
              title={`${d.dayName} ${fmtDate(d.iso)}: ${v.text}. ${open ? 'Hide' : 'Show'} the day in full${dutyLine}`}
              style={{ flex: '1 1 120px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left', cursor: 'pointer', color: 'inherit', font: 'inherit', ...(open ? { borderColor: 'var(--accent-2)' } : {}) }}>
              <span className="sl-sb" style={{ width: '100%' }}>
                <b style={{ color: d.isToday ? 'var(--accent-text)' : 'var(--g-text-max)', whiteSpace: 'nowrap' }}>{d.dayName.slice(0, 3)} {d.dt.getDate()}</b>
                {live && d.demand.predicted != null && <span className="sl-d" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>demand {d.demand.predicted}</span>}
              </span>
              {live ? (
                <span className="sl-r" style={{ gap: 6 }}>
                  {['am', 'pm'].map((k) => {
                    const u = d.urgent[k];
                    return <Tile key={k} n={u?.slots ?? 0} label={k.toUpperCase()} state={urgentState(u)} w={58} h={40} size={16}
                      title={`Urgent ${k.toUpperCase()}: ${u?.slots ?? 0} ${u?.target > 0 ? `of ${u.target} target (${u.pct}%)` : 'slots, no target set'}`} />;
                  })}
                </span>
              ) : (
                <span className="sl-d" style={{ fontSize: 13, minHeight: 40, display: 'flex', alignItems: 'center' }}>{v.text}</span>
              )}
              {live && (
                <span className="sl-r" style={{ gap: 6, fontSize: 12, fontWeight: 600, color: v.colour, marginTop: 'auto' }}>
                  <Dot colour={v.colour} size={7} />{v.text}<span style={{ marginLeft: 'auto' }}><Chevron open={open} /></span>
                </span>
              )}
            </button>
          );
        })}
      </section>
      {selectedDay && <DayPanel d={selectedDay} />}

      <div className="sl-grid sl-stack-lg" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', alignItems: 'start' }}>
        {/* ── Checks across the week ── */}
        <Panel title="Checks" right={checks.length > 0 ? `${checksClear} of ${checks.length} clear` : null}>
          <div style={{ padding: '6px 16px' }}>
            {checks.length === 0 && <div className="sl-d" style={{ padding: '12px 0' }}>{week.hasCsv ? 'The EMIS export does not reach this week, so there is nothing to check yet.' : 'Upload an EMIS export on Today to check this week.'}</div>}
            {checks.map((c, i) => {
              const open = !!checksOpen[c.id];
              return (
                <div key={c.id} style={{ borderTop: i ? '1px solid var(--sl-line)' : 'none' }}>
                  <button type="button" onClick={() => toggleCheck(c.id)} aria-expanded={open} title={`${c.title}: ${c.sub}`}
                    className="flex items-center flex-wrap" style={{ ...S.link, width: '100%', minHeight: 52, padding: '8px 0', columnGap: 10, rowGap: 2 }}>
                    <span style={{ flex: '0 0 170px', fontWeight: 600, color: 'var(--g-text-hi)' }}>{c.title}</span>
                    <span className="sl-d" style={{ flex: '1 1 200px', minWidth: 0 }}>{c.text}.</span>
                    <Chip tone={c.tone}>{CHIP_LABEL[c.tone]}</Chip>
                    <Chevron open={open} />
                  </button>
                  {open && (
                    <div style={{ padding: '0 0 14px' }}>
                      <div className="flex items-center gap-3 flex-wrap" style={{ ...S.meta, marginBottom: 8 }}>
                        <span>Measure: {c.sub}.</span>
                        {c.action && <button type="button" className="sl-link" onClick={c.action.go}>{c.action.label}</button>}
                      </div>
                      <div style={{ overflowX: 'auto' }}>{checkDetail(c.id)}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div style={{ borderTop: '1px solid var(--sl-line)', padding: '4px 16px' }}>
            <button type="button" onClick={() => setAboutOpen((v) => !v)} aria-expanded={aboutOpen} className="flex items-center gap-2 sl-d" style={{ ...S.link, minHeight: 44, width: '100%', fontSize: 13 }}>
              <Chevron open={aboutOpen} />How these checks work
            </button>
            {aboutOpen && (
              <ul className="sl-d" style={{ fontSize: 13, padding: '0 0 12px 22px', margin: 0, lineHeight: 1.55, display: 'flex', flexDirection: 'column', gap: 4, listStyle: 'disc' }}>
                <li>Urgent slots count every urgent-type slot on the day, booked or not, against the target set in Capacity planning.</li>
                <li>A clinician counts for a site only when they have bookable slots there in that session. Being based there counts for nothing.</li>
                <li>Ward round slots say a GP is doing a round, not which home, so each home is matched by its usual GP. Amber means someone else holds the slots: check they are covering it.</li>
                <li>Plan against EMIS compares the session rota and absences with who actually has EMIS slots. Someone on the rota with no slots is not set up. Someone away with slots needs them blocked.</li>
                <li>Acknowledge an item when it is fine, say why, and the next reviewer sees it. Mark the week reviewed when you have been through it.</li>
                <li>Names open that person on My rota. Days open on Today. Capacity figures open the week in Weekly.</li>
              </ul>
            )}
          </div>
        </Panel>

        {/* ── Open items ── */}
        <Panel title="Open items" sub={openFlags.length > 0 ? ['high', 'medium', 'info'].filter((k) => openCounts[k]).map((k) => `${openCounts[k]} ${SEV[k].label}`).join(', ') : null}
          right={nAck > 0 ? <button type="button" className="sl-link inline-flex items-center min-h-[44px] lg:min-h-[28px]" onClick={() => setShowAck((v) => !v)} aria-pressed={showAck}>{showAck ? 'Hide' : 'Show'} {nAck} acknowledged</button> : null}>
          <div style={{ padding: '4px 16px 10px' }}>
            {itemList.length === 0 && <div className="sl-d" style={{ padding: '10px 0' }}>{!week.hasData ? 'Nothing to list until an EMIS export covers this week.' : nAck > 0 ? 'Nothing open. Everything flagged has been acknowledged.' : 'Nothing open. Every check passes.'}</div>}
            {itemGroups.map(({ d, items }) => (
              <section key={d ? d.iso : 'other'} aria-label={d ? `${d.dayName} ${fmtDate(d.iso)}` : 'Other'}>
                <div className="sl-sb" style={{ padding: '10px 0 4px', borderBottom: '1px solid var(--sl-line)' }}>
                  {d
                    ? <button type="button" onClick={() => jumpToDay(d.iso)} title={`Show ${d.dayName} in full`} className="sl-k hover:underline" style={{ ...S.link, color: 'var(--g-text-soft)', minHeight: 28 }}>{d.dayName.slice(0, 3)} {fmtDate(d.iso)}</button>
                    : <span className="sl-k">Other</span>}
                  <span className="sl-d" style={{ fontSize: 12 }}>{plural(items.length, 'item')}</span>
                </div>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {items.map((f, i) => {
                    const ack = acknowledged[f.id];
                    const link = itemLink(f);
                    return (
                      <li key={f.id} style={{ padding: '8px 0 6px', borderTop: i ? '1px solid var(--sl-line)' : 'none', lineHeight: 1.4, opacity: ack ? 0.75 : 1 }}>
                        <div className="flex items-baseline" style={{ gap: 8 }}>
                          <span style={{ alignSelf: 'center', display: 'flex' }}><Dot colour={SEV[f.severity].colour} size={7} /></span>
                          <span style={{ fontWeight: 600, color: 'var(--g-text-max)', minWidth: 0 }}>{itemTitle(f)}</span>
                          <span style={{ marginLeft: 'auto', flex: 'none', fontSize: 12, fontWeight: 600, color: ack ? FAINT : SEV[f.severity].colour }}>{ack ? 'Acknowledged' : SEV[f.severity].word}</span>
                        </div>
                        <div className="sl-d" style={{ fontSize: 13, paddingLeft: 15 }}>{f.text}.</div>
                        <div className="flex items-center flex-wrap" style={{ columnGap: 14, paddingLeft: 15 }}>
                          {link && <button type="button" className="sl-link inline-flex items-center min-h-[44px] lg:min-h-[28px]" onClick={link.go} style={{ color: 'var(--accent-text)' }}>{link.label}</button>}
                          <FlagActions flag={f} push={false} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
