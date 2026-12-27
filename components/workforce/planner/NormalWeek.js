'use client';
// The planner's "Normal week" panel: one row per group of the plan, one
// column per weekday, two solid tiles per cell (AM and PM). The first row is
// the whole practice, coloured by requests per general clinician against the
// planner's own thresholds; the rows under it split the same heads by role
// and carry no colour, because demand is only known for the practice.
import { Panel, Seg, Tile } from '@/components/ui/slate';
import { WF_DAYS, WF_DAY_NAMES, WF_SESSIONS } from '@/lib/workforce';

const SESSION_LABEL = { am: 'AM', pm: 'PM' };
// Whole class names, so Tailwind keeps them (the kit's Tile builds the same
// names from a state): sl-over sl-ok sl-tight sl-short sl-none
const LEGEND = [['sl-over', 'Overstaffed'], ['sl-ok', 'Good'], ['sl-tight', 'Tight'], ['sl-short', 'Short']];

export default function NormalWeek({ rows, demand, viewWeek, onWeek, onCell, right = null, caption, children }) {
  return (
    <Panel title="Normal week" right={<>{right}<Seg label="Week" value={viewWeek} onChange={onWeek} options={[{ id: 'a', label: 'Week A' }, { id: 'b', label: 'Week B' }]} /></>} style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '4px 20px 16px', overflowX: 'auto' }}>
        <table className="sl-table" style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '20%' }}>Group</th>
              {WF_DAYS.map((d) => (
                <th key={d} scope="col" style={{ width: '16%' }} title={`About ${demand?.[d] || 0} requests on a typical ${WF_DAY_NAMES[d]}`}>
                  {WF_DAY_NAMES[d].slice(0, 3)}
                  <span style={{ letterSpacing: 0, textTransform: 'none', marginLeft: 6, fontWeight: 400 }}>~{demand?.[d] || 0}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" style={{ fontWeight: 600, color: row.lead ? 'var(--g-text-max)' : 'var(--g-text-soft)' }}>
                  {row.label}
                  {row.note && <span className="sl-d" style={{ display: 'block', fontSize: 12, fontWeight: 400 }}>{row.note}</span>}
                </th>
                {WF_DAYS.map((d) => (
                  <td key={d} style={{ paddingRight: 8 }}>
                    <span className="sl-r" style={{ gap: 6 }}>
                      {WF_SESSIONS.map((s) => {
                        const c = row.cells[d][s];
                        return <Tile key={s} n={c.n} label={SESSION_LABEL[s]} state={c.state} w={48} h={40} size={16} title={c.title} onClick={onCell ? () => onCell(d, s) : undefined} style={c.dim ? { opacity: 0.5 } : undefined} />;
                      })}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center gap-x-4 gap-y-2 flex-wrap" style={{ marginTop: 12 }}>
          <span className="sl-d" style={{ fontSize: 13, flex: '1 1 260px' }}>{caption}</span>
          <span className="flex items-center gap-3 flex-wrap">
            {LEGEND.map(([cls, label]) => (
              <span key={cls} className="sl-r sl-d" style={{ gap: 6, fontSize: 12 }}>
                <span aria-hidden="true" className={cls} style={{ width: 12, height: 12, borderRadius: 3 }} />{label}
              </span>
            ))}
          </span>
        </div>
        {children}
      </div>
    </Panel>
  );
}
