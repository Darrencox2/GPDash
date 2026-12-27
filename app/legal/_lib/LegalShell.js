// app/legal/_lib/LegalShell.js
//
// The reading page shared by the privacy notice, the sub-processors list
// and the legal documents: brand strip, where-you-are trail, title, an
// "On this page" list when the document is long, then the text itself in
// a readable measure (about 70 characters a line), and the same footer as
// the sign-in pages.
//
// Reads the theme tokens, so it follows the reader's theme like the rest
// of the site. No hooks: a server component.

import Link from 'next/link';
import { ColumnPage, Notice, fmtLongDate } from '@/app/_lib/public-ui';
import { LEGAL_META } from '@/lib/legal-meta';

export const slugify = (text) => String(text).toLowerCase().replace(/&amp;|&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export default function LegalShell({ title, lead = null, updated = null, crumbs = [], toc = [], draft = false, width = 760, children }) {
  return (
    <ColumnPage width={width} brandHref="/">
      {crumbs.length > 0 && (
        <nav aria-label="Where you are" className="sl-d" style={{ fontSize: 14, marginBottom: 4 }}>
          {crumbs.map((c, i) => (
            <span key={c.href || c.label}>
              {i > 0 && <span aria-hidden="true" style={{ margin: '0 8px' }}>/</span>}
              {c.href
                ? <Link href={c.href} className="sl-link" style={{ fontSize: 14, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>{c.label}</Link>
                : <span aria-current="page">{c.label}</span>}
            </span>
          ))}
        </nav>
      )}

      <header style={{ marginBottom: 20 }}>
        <h1 className="sl-h" style={{ fontSize: 30, fontWeight: 500, letterSpacing: '-0.01em', lineHeight: 1.15, color: 'var(--g-text-max)', margin: 0 }}>{title}</h1>
        {updated && (
          <p className="sl-d" style={{ fontSize: 14, margin: '6px 0 0' }}>
            Last updated <time dateTime={updated}>{fmtLongDate(updated)}</time>
          </p>
        )}
        {lead && <div className="legal-prose" style={{ marginTop: 12 }}>{lead}</div>}
      </header>

      {draft && (
        <Notice tone="tight" title="Draft, awaiting legal review" style={{ marginBottom: 20 }}>
          This was written by the GPDash team and describes what the service actually does. It has not
          yet been reviewed by a qualified data protection professional. We treat it as our binding
          statement of practice; the review will settle the wording.
        </Notice>
      )}

      {toc.length > 2 && (
        <nav aria-labelledby="legal-toc" className="sl-panel" style={{ padding: '14px 20px 16px', marginBottom: 24 }}>
          <h2 id="legal-toc" className="sl-k" style={{ marginBottom: 8 }}>On this page</h2>
          <ol className="legal-toc">
            {toc.map((t) => (
              <li key={t.id}><a href={`#${t.id}`} className="sl-link">{t.title}</a></li>
            ))}
          </ol>
        </nav>
      )}

      <article className="legal-prose">{children}</article>

      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.6, margin: '32px 0 0', paddingTop: 16, borderTop: '1px solid var(--sl-line)' }}>
        Questions about this page? Email{' '}
        <a href={`mailto:${LEGAL_META.privacyContactEmail}`} className="sl-link" style={{ fontSize: 14 }}>{LEGAL_META.privacyContactEmail}</a>.
      </p>

      <ProseStyles />
    </ColumnPage>
  );
}

// Scoped to .legal-prose and .legal-toc so nothing here can touch the
// rest of the app. Kept beside the shell rather than in globals.css.
function ProseStyles() {
  return (
    <style>{`
      .legal-toc { margin: 0; padding: 0; list-style: none; columns: 2; column-gap: 24px; }
      .legal-toc li { break-inside: avoid; }
      .legal-toc a { display: inline-flex; align-items: center; min-height: 32px; font-size: 14px; line-height: 1.35; padding: 4px 0; }
      @media (max-width: 599px) { .legal-toc { columns: 1; } .legal-toc a { min-height: 44px; } }

      .legal-prose { font-size: 15px; line-height: 1.7; color: var(--g-text-hi); overflow-wrap: break-word; }
      .legal-prose > *:first-child { margin-top: 0; }
      .legal-prose p, .legal-prose ul, .legal-prose ol, .legal-prose h2, .legal-prose h3, .legal-prose h4 { max-width: 70ch; }
      .legal-prose p { margin: 0 0 12px; }
      .legal-prose ul, .legal-prose ol { margin: 0 0 12px; padding-left: 22px; }
      .legal-prose ul { list-style: disc; }
      .legal-prose ol { list-style: decimal; }
      .legal-prose li { margin-bottom: 6px; }
      .legal-prose li > ul, .legal-prose li > ol { margin-top: 6px; }
      .legal-prose h1 { font-family: var(--font-heading); font-size: 26px; font-weight: 500; line-height: 1.2; color: var(--g-text-max); margin: 0 0 10px; }
      .legal-prose h2 { font-family: var(--font-heading); font-size: 21px; font-weight: 500; line-height: 1.25; color: var(--g-text-max); margin: 32px 0 10px; padding-top: 20px; border-top: 1px solid var(--sl-line); scroll-margin-top: 16px; }
      .legal-prose h3 { font-family: var(--font-heading); font-size: 17px; font-weight: 500; line-height: 1.3; color: var(--g-text-max); margin: 22px 0 8px; scroll-margin-top: 16px; }
      .legal-prose h4 { font-size: 15px; font-weight: 600; color: var(--g-text-max); margin: 18px 0 6px; }
      .legal-prose strong { color: var(--g-text-max); font-weight: 600; }
      .legal-prose a { color: var(--g-text-max); text-decoration: underline; text-underline-offset: 2px; }
      .legal-prose a:hover { text-decoration-thickness: 2px; }
      .legal-prose code { font-family: var(--font-mono); font-size: 13px; background: var(--sl-mute-soft); padding: 1px 6px; border-radius: 4px; color: var(--g-text-max); }
      .legal-prose pre { background: var(--g-tile); border: 1px solid var(--sl-line); border-radius: 10px; padding: 12px 14px; overflow-x: auto; font-size: 13px; margin: 0 0 14px; }
      .legal-prose pre code { background: none; padding: 0; }
      .legal-prose blockquote { margin: 16px 0; padding: 10px 14px; border-left: 3px solid var(--sl-tight-fg); background: var(--sl-tight-soft); border-radius: 10px; max-width: 70ch; }
      .legal-prose blockquote p:last-child { margin-bottom: 0; }
      .legal-prose .legal-callout-title { font-family: var(--font-heading); font-size: 17px; color: var(--g-text-max); margin: 0 0 6px; }
      .legal-prose hr + h2 { border-top: 0; padding-top: 0; margin-top: 0; }
      .legal-prose hr { border: 0; border-top: 1px solid var(--sl-line); margin: 28px 0; }
      .legal-prose .legal-scroll { overflow-x: auto; margin: 0 0 16px; border: 1px solid var(--sl-line); border-radius: 10px; background: var(--g-panel); }
      .legal-prose table { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 1.5; }
      .legal-prose th, .legal-prose td { padding: 9px 12px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--sl-line); min-width: 120px; }
      .legal-prose tr:last-child td { border-bottom: 0; }
      .legal-prose th { font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; font-weight: 500; color: var(--g-text-mid); background: var(--g-tile); }
      .legal-prose input[type="checkbox"] { margin-right: 8px; }
      .legal-prose .legal-basis { font-size: 14px; line-height: 1.55; padding: 8px 12px; border-radius: 10px; background: var(--sl-mute-soft); color: var(--g-text-soft); margin: 8px 0 0; }
    `}</style>
  );
}
