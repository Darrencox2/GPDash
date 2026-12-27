'use client';
// The planner's "Normal week" panel: one row per group of the plan, one
// column per weekday, two solid tiles per cell (AM and PM). The first row is
// the whole practice, coloured by requests per general clinician against the
// planner's own thresholds; the rows under it split the same heads by role
// and carry no colour, because demand is only known for the practice. The
// role rows sit behind a "By role" disclosure, closed until asked for.
import { useState } from 'react';
import { Panel, Seg, Tile } from '@/components/ui/slate';
import { WF_DAYS, WF_DAY_NAMES, WF_SESSIONS } from '@/lib/workforce';

const SESSION_LABEL = { am: 'AM', pm: 'PM' };
// Whole class names, so Tailwind keeps them (the kit's Tile builds the same
// names from a state): sl-over sl-ok sl-tight sl-short sl-none
const LEGEND = [['sl-over', 'Overstaffed'], ['sl-ok', 'Good'], ['sl-tight', 'Tight'], ['sl-short', 'Short']];

function Row({ row, onCell }) {
  return (
    <tr>
      <th scope="row" style={{ fontWeight: 600, color: row.lead ? 'var(--g-text-max)' : 'var(--g-text-soft)' }}>
        {row.label}
        {row.note && <span className="sl-d" style={{ display: 'block', fontSize: 12, fontWeight: 400 }}>{row.note}</span>}
      </th>
      {WF_DAYS.map((d) => (
        <td key={d} style={{ paddingRight: 8 }}>
          <span className="sl-r" style={{ gap: 6 }}>
            {WF_SESSIONS.map((s) => {
              const c = row.cells[d][s];
              return <Tile key={s} n={c.n} label={SESSION_LABEL[s]} state={c.state} w={48} h={44} size={16} title={c.title} onClick={onCell ? () => onCell(d, s) : undefined} style={c.dim ? { opacity: 0.55 } : undefined} />;
            })}
          </span>
        </td>
      ))}
    </tr>
  );
}

export default function NormalWeek({ rows, demand, viewWeek, onWeek, onCell, right = null, caption, roleCaption, children }) {
  const [byRole, setByRole] = useState(false);
  const lead = rows.filter((r) => r.lead);
  const roles = rows.filter((r) => !r.lead);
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
            {lead.map((row) => <Row key={row.key} row={row} onCell={onCell} />)}
            {roles.length > 0 && (
              <tr>
                <td colSpan={6} style={{ padding: 0, borderBottom: byRole ? undefined : 0 }}>
                  <button type="button" className="sl-link" aria-expanded={byRole} aria-controls="wf-by-role" onClick={() => setByRole((v) => !v)}
                    style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: byRole ? 'rotate(90deg)' : 'none' }}><path d="M3.5 1.5L7 5 3.5 8.5" /></svg>
                    {byRole ? 'Hide the roles' : `By role (${roles.length})`}
                  </button>
                </td>
              </tr>
            )}
          </tbody>
          {roles.length > 0 && byRole && (
            <tbody id="wf-by-role">
              {roles.map((row) => <Row key={row.key} row={row} onCell={onCell} />)}
            </tbody>
          )}
        </table>
        <div className="flex items-center gap-x-4 gap-y-2 flex-wrap" style={{ marginTop: 12 }}>
          <span className="sl-d" style={{ fontSize: 13, flex: '1 1 260px', maxWidth: '70ch' }}>{caption}{byRole && roleCaption ? ` ${roleCaption}` : ''}</span>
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
