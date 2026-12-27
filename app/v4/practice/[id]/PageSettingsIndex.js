// Settings that are edited on the page they affect.
//
// Staffing minimums, ward rounds, locum rates and rooms are set beside the
// numbers they change, because that is where you can see what a change
// does. Each has its own entry in the settings menu; this draws the panel
// for one of them (`only`), or for all of them, saying what it decides and
// opening the page with the editor already open. The editors themselves
// have not moved and nothing is stored differently.
//
// Slot filters are listed here too: they can be edited on this page (see
// SlotFiltersEditor) and are still editable from the cog on the dashboard.

export const PAGE_SETTINGS = [
  { key: 'slot-filters', title: 'Slot filters', section: 'huddle-forward', page: 'Capacity planning',
    text: 'Which EMIS slot types count as urgent and which as routine. Every capacity figure on the site is built from these two lists.' },
  { key: 'minimums', title: 'Staffing minimums', section: 'huddle-forward-week', page: 'Capacity planning, week view',
    text: 'The fewest clinicians each site should have in a session, and which roles count. Days below it are flagged as short.' },
  { key: 'ward-rounds', title: 'Ward rounds and activities', section: 'week-review', page: 'Week review',
    text: 'Which slot types are ward rounds and other set activities, so the week review can check they are covered.' },
  { key: 'locum-rates', title: 'Locum rates', section: 'spend', page: 'Locum spend',
    text: 'Session rates by role, used to cost locum cover on the Locum spend page.' },
  { key: 'rooms', title: 'Sites and rooms', section: 'room-settings', page: 'Rooms',
    text: 'The rooms at each site, what each is suitable for, and who prefers which.' },
];

export default function PageSettingsIndex({ practiceSlug, only = null }) {
  const items = only ? PAGE_SETTINGS.filter((it) => it.key === only) : PAGE_SETTINGS;
  return (
    <div className="sl-grid">
      {items.map((it) => (
        <section key={it.key} className="sl-panel">
          <div className="sl-head">
            <span style={{ lineHeight: 1.3 }}>
              <h3 className="sl-title">{only ? `Edited on ${it.page}` : it.title}</h3>
              {!only && <span className="sl-d" style={{ fontSize: 13 }}>Edited on {it.page}</span>}
            </span>
            <a className="sl-btn sl-btn-primary" href={`/p/${practiceSlug}?section=${it.section}&open=${it.key}`}>
              Open the editor
            </a>
          </div>
          <p className="sl-d" style={{ margin: 0, padding: '14px 20px 18px', lineHeight: 1.55, maxWidth: 720 }}>
            {only
              ? 'This is set beside the numbers it changes, so you can see what a change does as you make it. The button opens that page with the editor ready; nothing is stored differently.'
              : it.text}
          </p>
        </section>
      ))}
      {(!only || only === 'rooms') && (
        <p className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, margin: 0 }}>
          The team itself - roles, working days and status - is under{' '}
          <a className="sl-link" href={`/p/${practiceSlug}?section=team-people`}>Team, People</a>.
        </p>
      )}
    </div>
  );
}
