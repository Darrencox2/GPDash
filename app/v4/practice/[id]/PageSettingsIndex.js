// Settings that are edited on the page they affect.
//
// Five settings are set beside the numbers they change - slot filters next
// to the slot counts, minimums on the staffing strip, and so on - because
// that is where you can see what a change does. They used to be findable
// only if you already knew which page had the cog. This lists them, says
// what each one decides, and opens the page with the editor already open.
// The editors themselves have not moved and nothing is stored differently.

const ITEMS = [
  { key: 'slot-filters', title: 'Slot filters', section: 'huddle-forward',
    text: 'Which EMIS slot types count as urgent and which as routine. Every capacity figure on the site is built from these two lists.' },
  { key: 'minimums', title: 'Staffing minimums', section: 'huddle-forward-week',
    text: 'The fewest clinicians each site should have in a session, and which roles count. Days below it are flagged as short.' },
  { key: 'ward-rounds', title: 'Ward rounds and activities', section: 'week-review',
    text: 'Which slot types are ward rounds and other set activities, so the week review can check they are covered.' },
  { key: 'locum-rates', title: 'Locum rates', section: 'spend',
    text: 'Session rates by role, used to cost locum cover on the Locum spend page.' },
  { key: 'rooms', title: 'Sites and rooms', section: 'room-settings',
    text: 'The rooms at each site, what each is suitable for, and who prefers which.' },
];

export default function PageSettingsIndex({ practiceSlug }) {
  return (
    <div>
      <div className="mb-4">
        <h2 style={{ fontFamily: 'var(--font-heading)', fontSize: 22, fontWeight: 600, color: 'var(--g-text-hi)', marginBottom: 6 }}>Page settings</h2>
        <p style={{ fontSize: 13, color: 'var(--g-text-mid)', lineHeight: 1.5, margin: 0, maxWidth: 720 }}>
          These are set on the page they affect, so you can see what a change does. Each one opens that page with the editor ready.
        </p>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {ITEMS.map((it) => (
          <a key={it.key} href={`/p/${practiceSlug}?section=${it.section}&open=${it.key}`}
            className="transition-colors hover:bg-white/5"
            style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 16, background: 'var(--g-tile-2)', border: '1px solid var(--g-border-2)', borderRadius: 'var(--r-lg)', textDecoration: 'none' }}>
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--g-text-hi)' }}>{it.title}</span>
            <span style={{ fontSize: 13, color: 'var(--g-text-mid)', lineHeight: 1.5, flex: 1 }}>{it.text}</span>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-text)' }}>Open →</span>
          </a>
        ))}
      </div>
      <p style={{ fontSize: 13, color: 'var(--g-text-mid)', lineHeight: 1.5, marginTop: 16 }}>
        The team itself - roles, working days and status - is under <a href={`/p/${practiceSlug}?section=team-people`} style={{ color: 'var(--accent-text)', textDecoration: 'underline' }}>Team, People</a>.
      </p>
    </div>
  );
}
