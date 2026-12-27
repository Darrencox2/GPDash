'use client';
// Changelog: the release history as a timeline. The recent releases ship
// with the app; the archive is a separate chunk fetched only when asked for.
import { useState } from 'react';
import { CHANGELOG } from '@/lib/changelog';
import { APP_VERSION } from '@/lib/version';
import { ARCHIVE_COUNT } from '@/lib/changelog-meta';
import { PageTop, Panel, Chip } from '@/components/ui/slate';
import { kindMeta, countKinds, releaseDate } from '@/components/changelogTypes';

// Rendering every release at once measured 54,471px; show a dozen and put
// the rest behind a button.
const RECENT_COUNT = 12;

function Release({ release, index, open, onToggle, current, last }) {
  const id = `release-${index}-${release.version.replace(/\./g, '-')}`;
  const changes = release.changes || [];
  return (
    <li className="grid md:grid-cols-[156px_minmax(0,1fr)]" style={{ borderBottom: last ? 0 : '1px solid var(--sl-line)' }}>
      <div className="flex md:flex-col items-baseline md:items-start gap-x-3 gap-y-1 flex-wrap px-4 pt-3 md:px-5 md:py-4">
        <span className="sl-m" style={{ fontSize: 14, fontWeight: 700, color: 'var(--g-text-max)' }}>v{release.version}</span>
        <span className="sl-d" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{releaseDate(release.date)}</span>
        {current && <Chip tone="ok">Current</Chip>}
      </div>
      <div className="md:border-l" style={{ borderColor: 'var(--sl-line)', minWidth: 0 }}>
        <h2 style={{ margin: 0 }}>
          <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id} className="w-full text-left sl-sb px-4 md:px-5" style={{ minHeight: 52, paddingTop: 10, paddingBottom: 10, background: 'transparent', border: 0, cursor: 'pointer', color: 'var(--g-text-max)', alignItems: 'flex-start' }}>
            <span style={{ minWidth: 0 }}>
              <span className="sl-h" style={{ display: 'block', fontSize: 16, fontWeight: 500, lineHeight: 1.35 }}>{release.title}</span>
              {!open && (
                <span className="flex flex-wrap" style={{ gap: 6, marginTop: 6 }}>
                  {countKinds(changes).map(([k, n, meta]) => <Chip key={k} tone={meta.tone}>{n} {k === 'note' ? (n === 1 ? 'note' : 'notes') : meta.plural}</Chip>)}
                </span>
              )}
            </span>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', marginTop: 4, color: 'var(--g-text-mid)', transform: open ? 'rotate(180deg)' : undefined }}><path d="M6 9l6 6 6-6" /></svg>
          </button>
        </h2>
        {open && (
          <ul id={id} className="px-4 md:px-5" style={{ listStyle: 'none', margin: 0, paddingTop: 2, paddingBottom: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {changes.map((change, ci) => {
              const meta = kindMeta(change.type);
              return (
                <li key={ci} className="flex items-start flex-col sm:flex-row" style={{ gap: '4px 12px' }}>
                  <span style={{ flex: 'none', width: 84 }}><Chip tone={meta.tone}>{meta.label}</Chip></span>
                  <span style={{ fontSize: 14, lineHeight: 1.55, color: 'var(--g-text-soft)', maxWidth: '70ch', minWidth: 0, overflowWrap: 'anywhere' }}>{change.text}</span>
                </li>
              );
            })}
            {changes.length === 0 && <li className="sl-d">No changes were written down for this release.</li>}
          </ul>
        )}
      </div>
    </li>
  );
}

export default function Changelog() {
  // Which release is open, by its place in the list: two archived releases
  // share a version number, so the number alone does not name one.
  const [expanded, setExpanded] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [archive, setArchive] = useState(null);
  const [loadingArchive, setLoadingArchive] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const all = archive ? [...CHANGELOG, ...archive] : CHANGELOG;
  const releases = showAll ? all : CHANGELOG.slice(0, RECENT_COUNT);
  const totalCount = CHANGELOG.length + (archive ? archive.length : ARCHIVE_COUNT);
  const hiddenCount = totalCount - releases.length;
  const showEverything = async () => {
    setArchiveError('');
    if (!archive) {
      setLoadingArchive(true);
      try {
        const m = await import('@/lib/changelog-archive');
        setArchive(m.CHANGELOG_ARCHIVE || []);
      } catch (e) {
        setArchiveError(e?.message || 'the download failed');
        return;
      } finally {
        setLoadingArchive(false);
      }
    }
    setShowAll(true);
  };

  const latest = CHANGELOG[0];
  return (
    <div style={{ maxWidth: 1040 }}>
      <PageTop
        headline={`Changelog. ${APP_VERSION} is the current version.`}
        sub={[latest ? `Released ${releaseDate(latest.date)}` : null, `${totalCount} releases so far`].filter(Boolean).join(' · ')}
      />

      <Panel title={showAll ? 'Every release' : 'Recent releases'} sub={`${releases.length} of ${totalCount}`}>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {releases.map((release, i) => (
            <Release
              key={`${release.version}-${i}`}
              release={release}
              index={i}
              open={expanded === i}
              onToggle={() => setExpanded(expanded === i ? null : i)}
              current={APP_VERSION === `v${release.version}`}
              last={i === releases.length - 1}
            />
          ))}
        </ol>
        {releases.length === 0 && <div className="sl-d" style={{ padding: '18px 20px' }}>No releases have been written up yet.</div>}
      </Panel>

      <div className="flex items-center flex-wrap" aria-live="polite" style={{ gap: '8px 12px', marginTop: 14 }}>
        {hiddenCount > 0 && (
          <button type="button" className="sl-btn" onClick={showEverything} disabled={loadingArchive}>
            {loadingArchive ? 'Loading older releases' : archiveError ? 'Try again' : `Show all ${totalCount} releases`}
          </button>
        )}
        {showAll && <button type="button" className="sl-btn" onClick={() => { setShowAll(false); window.scrollTo({ top: 0 }); }}>Show recent releases only</button>}
        {hiddenCount > 0 && !archiveError && !loadingArchive && <span className="sl-d" style={{ fontSize: 13 }}>{hiddenCount} older {hiddenCount === 1 ? 'release is' : 'releases are'} not shown.</span>}
        {archiveError && <span role="alert" style={{ fontSize: 14, color: 'var(--sl-short-fg)' }}>Could not load the older releases: {archiveError}.</span>}
      </div>
    </div>
  );
}
