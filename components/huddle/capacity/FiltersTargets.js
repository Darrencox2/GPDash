'use client';
// "Filters and targets": everything that decides how the calendar counts and
// judges, in one place under the panel header. Which slot types count as
// urgent and routine, the targets they are held against, and the minimum
// clinician count per site.
//
// It stays mounted while closed, so a deep link that asks for the slot
// filters opens them once rather than every time this is reopened.
import SlotFilter from '../SlotFilter';
import { STAFF_GROUP_LABELS } from '@/lib/site-staffing';
import { promptDialog } from '@/components/ui';

const count = (ov) => (ov ? Object.values(ov).filter(Boolean).length : 0);
const positive = (x) => (!x || Number(x) <= 0 ? 'Enter a number above zero.' : '');

export default function FiltersTargets({
  open, canEdit, urgOv, routOv, persistFilter, knownSlotTypes, slotFilterRequest,
  rTarget, updateTarget, hasUrgentTargets, practiceSlug, sites, capacityStaffing, saveStaffing,
}) {
  const editTarget = async () => {
    const v = await promptDialog(rTarget > 0
      ? { title: 'Weekly routine target', label: 'Routine slots a week', type: 'number', defaultValue: rTarget, validate: positive }
      : { title: 'Set a weekly routine target', message: 'The number of routine slots the practice aims to offer each week. The grid colours each week against it.', label: 'Routine slots a week', type: 'number', defaultValue: 200, validate: positive });
    if (v) updateTarget(v);
  };
  const groups = Array.isArray(capacityStaffing.groups) && capacityStaffing.groups.length ? capacityStaffing.groups : ['gp'];
  const block = { padding: '12px 14px' };
  const line = { padding: '6px 0', minHeight: 44, gap: 10 };
  return (
    <div id="capacity-filters" hidden={!open} style={{ padding: '14px 18px', borderBottom: '1px solid var(--sl-line)' }}>
      <div className="sl-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 12, alignItems: 'stretch' }}>
        <section className="sl-in" style={block}>
          <h3 className="sl-k" style={{ marginBottom: 4 }}>Slot types counted</h3>
          <div className="sl-row" style={line}>
            <span style={{ flex: 1 }}>Urgent <span className="sl-d" style={{ fontSize: 13 }}>{count(urgOv) ? `${count(urgOv)} types` : 'practice default'}</span></span>
            <SlotFilter overrides={urgOv} setOverrides={(v) => persistFilter('urgent', v)} knownSlotTypes={knownSlotTypes} title="Urgent slot types" readOnly={!canEdit} openRequest={slotFilterRequest} />
          </div>
          <div className="sl-row" style={line}>
            <span style={{ flex: 1 }}>Routine <span className="sl-d" style={{ fontSize: 13 }}>{count(routOv) ? `${count(routOv)} types` : 'practice default'}</span></span>
            <SlotFilter overrides={routOv} setOverrides={(v) => persistFilter('routine', v)} knownSlotTypes={knownSlotTypes} title="Routine slot types" readOnly={!canEdit} />
          </div>
          <p className="sl-d" style={{ fontSize: 12, margin: '6px 0 0', lineHeight: 1.45 }}>The same filters the Today page uses: a change here changes both.</p>
        </section>

        <section className="sl-in" style={block}>
          <h3 className="sl-k" style={{ marginBottom: 4 }}>Targets</h3>
          <div className="sl-row" style={line}>
            <span style={{ flex: 1 }}>Urgent <span className="sl-d" style={{ fontSize: 13 }}>{hasUrgentTargets ? 'set per session' : 'not set'}</span></span>
            {canEdit && practiceSlug && <a className="sl-btn sl-btn-sm" href={`/v4/practice/${practiceSlug}?tab=demand`}>{hasUrgentTargets ? 'Change' : 'Set targets'}</a>}
          </div>
          <div className="sl-row" style={line}>
            <span style={{ flex: 1 }}>Routine {rTarget > 0 ? <><strong style={{ color: 'var(--g-text-max)' }}>{rTarget}</strong> <span className="sl-d" style={{ fontSize: 13 }}>a week</span></> : <span className="sl-d" style={{ fontSize: 13 }}>target not set</span>}</span>
            {canEdit && <button type="button" className="sl-btn sl-btn-sm" onClick={editTarget}>{rTarget > 0 ? 'Edit' : 'Set routine target'}</button>}
          </div>
          <p className="sl-d" style={{ fontSize: 12, margin: '6px 0 0', lineHeight: 1.45 }}>A week with a bank holiday is judged against a pro-rated routine target.</p>
        </section>

        {sites.length > 0 && (
          <section className="sl-in" style={block}>
            <h3 className="sl-k" style={{ marginBottom: 4 }}>Site minimums <span style={{ textTransform: 'none', letterSpacing: 0 }}>(clinicians)</span></h3>
            {[{ key: '__total', label: 'Whole practice (all sites)' }, ...sites.map((st) => ({ key: st.name, label: st.name, colour: st.colour }))].map((row) => {
              const cur = row.key === '__total' ? (capacityStaffing.totalThreshold ?? '') : (capacityStaffing.thresholds?.[row.key] ?? '');
              return (
                <label key={row.key} className="sl-row" style={{ padding: '4px 0', gap: 8 }}>
                  {row.key !== '__total' && <span aria-hidden="true" style={{ width: 3, height: 14, borderRadius: 2, flex: 'none', background: row.colour || 'var(--g-text-mid)' }} />}
                  <span className="truncate" style={{ flex: 1, minWidth: 0, fontWeight: row.key === '__total' ? 600 : 400 }}>{row.label}</span>
                  <select value={String(cur)} disabled={!canEdit} className="min-h-[44px] sm:min-h-[36px]"
                    onChange={(e) => {
                      const v = e.target.value === '' ? undefined : parseInt(e.target.value, 10);
                      if (row.key === '__total') { saveStaffing({ ...capacityStaffing, totalThreshold: v }); return; }
                      const thresholds = { ...(capacityStaffing.thresholds || {}) };
                      if (v == null) delete thresholds[row.key]; else thresholds[row.key] = v;
                      saveStaffing({ ...capacityStaffing, thresholds });
                    }}
                    style={{ borderRadius: 8, padding: '0 8px', fontSize: 14, background: 'var(--g-field)', border: '1px solid var(--sl-btn-bd)', color: 'var(--g-text-hi)' }}>
                    <option value="">No minimum</option>
                    {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              );
            })}
            <h3 className="sl-k" style={{ margin: '10px 0 4px' }}>Who counts toward staffing</h3>
            <div className="flex flex-wrap" style={{ gap: '4px 14px' }}>
              {Object.entries(STAFF_GROUP_LABELS).map(([g, label]) => {
                const on = groups.includes(g);
                return (
                  <label key={g} className="sl-r min-h-[44px] sm:min-h-[32px]" style={{ gap: 6, cursor: canEdit ? 'pointer' : 'default' }}>
                    <input type="checkbox" checked={on} disabled={!canEdit}
                      onChange={() => {
                        const next = on ? groups.filter((x) => x !== g) : [...groups, g];
                        saveStaffing({ ...capacityStaffing, groups: next.length ? next : ['gp'] });
                      }} />
                    {label}
                  </label>
                );
              })}
            </div>
            <p className="sl-d" style={{ fontSize: 12, margin: '6px 0 0', lineHeight: 1.45 }}>Roles come from the staff register. A clinician counts for a site only with bookable slots there, urgent or routine, and each site is judged on its thinnest session; the whole practice is counted across the day.{!canEdit && ' Only editors can change these.'}</p>
          </section>
        )}
      </div>
    </div>
  );
}
