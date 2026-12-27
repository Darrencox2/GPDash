// Public changelog: the same release history the app shows under
// Changelog, as a standalone page anyone can read. Server component, no
// sign-in. The archive import costs the browser nothing here.
import { CHANGELOG as RECENT } from '@/lib/changelog';
import { CHANGELOG_ARCHIVE } from '@/lib/changelog-archive';
import { APP_VERSION } from '@/lib/version';
import { kindMeta, releaseDate } from '@/components/changelogTypes';

const CHANGELOG = [...RECENT, ...CHANGELOG_ARCHIVE];

export const metadata = {
  title: 'Changelog',
  description: 'What has changed in GPDash, version by version.',
};

// Rendering every release at once produced a 162,000px page on desktop and
// 289,000px on a phone across 7,585 DOM nodes. Show the recent releases and
// put the rest behind a link.
const RECENT_COUNT = 12;

export default async function ChangelogPage({ searchParams }) {
  const sp = (await searchParams) || {};
  const showAll = sp.all === '1';
  const releases = showAll ? CHANGELOG : CHANGELOG.slice(0, RECENT_COUNT);
  const hiddenCount = CHANGELOG.length - releases.length;
  return (
    <main className="sl-page" style={{ minHeight: '100vh', padding: '40px 16px 64px', background: 'var(--app-bg)', color: 'var(--g-text-hi)' }}>
      <article style={{ maxWidth: 860, margin: '0 auto' }}>
        <header style={{ marginBottom: 20 }}>
          <h1 className="sl-h" style={{ fontSize: 30, fontWeight: 500, letterSpacing: '-0.01em', lineHeight: 1.15, margin: 0, color: 'var(--g-text-max)' }}>Changelog. {APP_VERSION} is the current version.</h1>
          <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.5, margin: '6px 0 0' }}>
            Every change to GPDash, release by release. {showAll ? `All ${CHANGELOG.length} releases.` : `The ${releases.length} most recent of ${CHANGELOG.length} releases.`}
          </p>
          <p style={{ margin: '14px 0 0' }}>
            <a href="/" className="sl-btn">Back to GPDash</a>
          </p>
        </header>

        <div className="sl-panel">
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {releases.map((rel, ri) => (
              <li key={rel.version} style={{ padding: '16px 20px 18px', borderTop: ri > 0 ? '1px solid var(--sl-line)' : 0 }}>
                <div className="flex items-baseline flex-wrap" style={{ gap: '2px 12px', marginBottom: 10 }}>
                  <span className="sl-m" style={{ fontSize: 14, fontWeight: 700, color: 'var(--g-text-max)' }}>v{rel.version}</span>
                  <h2 className="sl-h" style={{ fontSize: 17, fontWeight: 500, lineHeight: 1.35, margin: 0, color: 'var(--g-text-max)', flex: '1 1 240px', minWidth: 0 }}>{rel.title}</h2>
                  {rel.date && <span className="sl-d" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{releaseDate(rel.date)}</span>}
                </div>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {(rel.changes || []).map((c, i) => {
                    const meta = kindMeta(c.type);
                    return (
                      <li key={i} className="flex items-start flex-col sm:flex-row" style={{ gap: '4px 12px' }}>
                        <span style={{ flex: 'none', width: 84 }}><span className={`sl-chip sl-chip-${meta.tone}`}>{meta.label}</span></span>
                        <span style={{ fontSize: 14, lineHeight: 1.55, color: 'var(--g-text-soft)', maxWidth: '70ch', minWidth: 0, overflowWrap: 'anywhere' }}>{c.text}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </div>

        <div className="flex items-center flex-wrap" style={{ gap: '8px 12px', marginTop: 14 }}>
          {hiddenCount > 0 && (
            <>
              <a href="/changelog?all=1" className="sl-btn">Show all {CHANGELOG.length} releases</a>
              <span className="sl-d" style={{ fontSize: 13 }}>{hiddenCount} older {hiddenCount === 1 ? 'release is' : 'releases are'} not shown.</span>
            </>
          )}
          {showAll && <a href="/changelog" className="sl-btn">Show recent releases only</a>}
        </div>
      </article>
    </main>
  );
}
