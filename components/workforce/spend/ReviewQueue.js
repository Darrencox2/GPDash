'use client';
// The review queue as a table: one row per clinician per week (a person's
// week is the unit the decision is made at), then the EMIS names the staff
// register cannot classify. "Confirm" accepts what the week looks like;
// "Change" opens the week so each session can be decided on its own.
import { Fragment } from 'react';
import { Panel } from '@/components/ui/slate';
import { SLOT_LABELS } from '@/lib/spend';

const longDay = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
// Written out in full so the stylesheet build keeps both classes.
const CHIP = { tight: 'sl-chip sl-chip-tight', mute: 'sl-chip sl-chip-mute' };
const cell = { padding: '6px 12px 6px 0' };
const linkStyle = { minHeight: 44, display: 'inline-flex', alignItems: 'center' };

export default function ReviewQueue({
  groups, candidates, unclassified, canEdit, limit, openGroups, toggleGroup,
  decide, decideGroup, clearLikelySwaps, onShowAll, onRates, ratesOpen, onRegister,
}) {
  const swaps = candidates.filter((c) => c.likelySwap).length;
  const shownGroups = groups.slice(0, limit);
  const shownNames = unclassified.slice(0, limit === 20 ? 12 : 3);
  const hidden = (groups.length - shownGroups.length) + (unclassified.length - shownNames.length);
  const empty = groups.length === 0 && unclassified.length === 0;

  return (
    <Panel
      title="Review queue"
      sub={candidates.length > 0 ? `${candidates.length} session${candidates.length === 1 ? '' : 's'} outside a usual pattern` : null}
      right={(
        <>
          {canEdit && swaps > 0 && (
            <button type="button" className="sl-btn sl-btn-sm" onClick={clearLikelySwaps}>
              Mark all {swaps} likely swaps as not extras
            </button>
          )}
          {canEdit && (
            <button type="button" className="sl-link" style={linkStyle} aria-expanded={ratesOpen} onClick={onRates}>
              {ratesOpen ? 'Hide session rates' : 'Session rates'}
            </button>
          )}
        </>
      )}
    >
      {empty ? (
        <div className="sl-d" style={{ padding: '18px 20px' }}>Nothing to review - no sessions outside anyone&apos;s usual pattern.</div>
      ) : (
        <div style={{ padding: '4px 20px 10px', overflowX: 'auto' }}>
          <table className="sl-table" style={{ fontSize: 13, minWidth: 560 }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: '26%' }}>Name in EMIS</th>
                <th scope="col" style={{ width: '16%' }}>Date</th>
                <th scope="col" style={{ width: '18%' }}>Sessions</th>
                <th scope="col" style={{ width: '18%' }}>Looks like</th>
                <th scope="col" style={{ width: '22%' }}>Decide</th>
              </tr>
            </thead>
            <tbody>
              {shownGroups.map((g) => {
                const open = openGroups.has(g.key);
                const looks = g.allExtra ? { tone: 'tight', word: g.items.length === 1 ? 'Extra session' : 'Extra sessions' }
                  : g.allSwap ? { tone: 'mute', word: g.items.length === 1 ? 'Swap' : 'Swaps' }
                    : { tone: 'mute', word: 'Mixed' };
                const weekNote = `This week ${g.weekTotal} sessions against a usual ${g.expectedWeekly}`;
                return (
                  <Fragment key={g.key}>
                    <tr>
                      <th scope="row" style={{ ...cell, fontWeight: 600, color: 'var(--g-text-max)', borderBottom: open ? 0 : undefined }}>{g.name}</th>
                      <td style={{ ...cell, borderBottom: open ? 0 : undefined }}>w/c {g.weekLabel}</td>
                      <td style={{ ...cell, borderBottom: open ? 0 : undefined }} title={weekNote}>
                        <span className="sl-m">{g.items.length}</span>
                        <span className="sl-d" style={{ fontSize: 12 }}> · week {g.weekTotal} of usual {g.expectedWeekly}</span>
                      </td>
                      <td style={{ ...cell, borderBottom: open ? 0 : undefined }}>
                        <span className={CHIP[looks.tone]} title={`${weekNote}. ${g.allExtra ? 'A week above their normal looks like paid extras.' : g.allSwap ? 'A week that matches their normal looks like swaps.' : 'Open the week to decide one by one.'}`}>{looks.word}</span>
                      </td>
                      <td style={{ padding: '6px 0', borderBottom: open ? 0 : undefined, whiteSpace: 'nowrap' }}>
                        {canEdit && (g.allExtra || g.allSwap) && (
                          <button type="button" className="sl-link" style={{ ...linkStyle, marginRight: 12 }}
                            title={g.allExtra ? 'Mark every session in this week as a paid extra' : 'Mark every session in this week as not an extra'}
                            onClick={() => decideGroup(g, g.allExtra ? 'extra' : 'not')}>Confirm</button>
                        )}
                        <button type="button" className="sl-link" style={linkStyle} aria-expanded={open} onClick={() => toggleGroup(g.key)}>
                          {open ? 'Close' : canEdit ? 'Change' : 'Details'}
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={5} style={{ padding: '0 0 10px' }}>
                          <div className="sl-in" style={{ padding: '4px 14px' }}>
                            {g.items.map((c) => (
                              <div key={c.key} className="sl-row" style={{ padding: '8px 0', flexWrap: 'wrap' }}>
                                <span style={{ flex: '1 1 220px', minWidth: 0 }}>
                                  <span style={{ color: 'var(--g-text-hi)' }}>{longDay(c.date)} · {c.slotLabel.toLowerCase()}</span>
                                  <span className="sl-d" style={{ fontSize: 12, marginLeft: 8 }}>
                                    usual {c.dayName}: {c.expectedThatDay.length ? c.expectedThatDay.map((s) => SLOT_LABELS[s].toLowerCase()).join(' + ') : 'not in'}
                                  </span>
                                </span>
                                <span className={c.likelySwap ? CHIP.mute : CHIP.tight}>{c.likelySwap ? 'Swap' : 'Extra session'}</span>
                                {canEdit && (
                                  <span className="sl-r" style={{ gap: 6 }}>
                                    <button type="button" className="sl-btn sl-btn-sm" onClick={() => decide(c, 'extra')}>Paid extra</button>
                                    <button type="button" className="sl-btn sl-btn-sm" onClick={() => decide(c, 'not')}>Not an extra</button>
                                  </span>
                                )}
                              </div>
                            ))}
                            {canEdit && g.items.length > 1 && (
                              <div className="sl-r" style={{ padding: '8px 0', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 6 }}>
                                <span className="sl-d" style={{ fontSize: 12, marginRight: 'auto' }}>Whole week</span>
                                <button type="button" className="sl-btn sl-btn-sm" onClick={() => decideGroup(g, 'extra')}>All paid extras</button>
                                <button type="button" className="sl-btn sl-btn-sm" onClick={() => decideGroup(g, 'not')}>None are extras</button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {shownNames.map((u) => (
                <tr key={`u-${u.csvName}`}>
                  <th scope="row" style={{ ...cell, fontWeight: 600, color: 'var(--g-text-max)' }}>{u.csvName}</th>
                  <td style={cell}>Last 60 days</td>
                  <td style={cell}><span className="sl-m">{u.dates}</span><span className="sl-d" style={{ fontSize: 12 }}> day{u.dates === 1 ? '' : 's'} worked</span></td>
                  <td style={cell}>
                    <span className={CHIP.tight} title={u.status === 'noRole' ? 'On the staff register but no role set, so the spend figure cannot tell whether this is a locum' : 'Not on the staff register, so the spend figure cannot tell whether this is a locum'}>
                      {u.status === 'noRole' ? 'No role set' : 'Not on register'}
                    </span>
                  </td>
                  <td style={{ padding: '6px 0' }}>
                    {typeof onRegister === 'function' && (
                      <button type="button" className="sl-link" style={linkStyle} onClick={onRegister}>Classify</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {unclassified.length > 0 && (
            <p className="sl-d" style={{ fontSize: 12, margin: '8px 0 0', lineHeight: 1.45 }}>
              {unclassified.length} {unclassified.length === 1 ? 'person' : 'people'} worked sessions but cannot be classified. These names are very often ad-hoc locums; setting their role on the staff register protects the accuracy of the totals.
            </p>
          )}
          {hidden > 0 && onShowAll && (
            <button type="button" className="sl-link" style={linkStyle} onClick={onShowAll}>See all {groups.length + unclassified.length} entries</button>
          )}
          {!onShowAll && groups.length > shownGroups.length && (
            <p className="sl-d" style={{ fontSize: 12, margin: '8px 0 0' }}>Showing the 20 most recent weeks - decide these and older ones will surface.</p>
          )}
        </div>
      )}
    </Panel>
  );
}
