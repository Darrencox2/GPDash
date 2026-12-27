// app/legal/_lib/DocShell.js
//
// Shared shell for the markdown-backed legal docs (/legal/dpa,
// /legal/dspt). Reads a markdown file from /docs/legal/ at module
// load time (so the file is included in Next.js's build trace and
// available at runtime), parses to HTML with marked, and renders it in
// the shared reading page (LegalShell).
//
// The markdown is our own file from the repository, never user input.

import { readFileSync } from 'fs';
import { join } from 'path';
import { marked } from 'marked';
import LegalShell, { slugify } from './LegalShell';

marked.setOptions({ gfm: true, breaks: false });

const plain = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();

// Returns { html, title, toc }.
//   - the document's own first heading becomes the page title (and is
//     taken out of the body, so the page has one h1)
//   - every second-level heading gets an id, and is listed in `toc`
//   - tables are wrapped so a wide one scrolls inside the page
export function loadAndRender(filename) {
  const path = join(process.cwd(), 'docs', 'legal', filename);
  const md = readFileSync(path, 'utf8');
  let html = marked.parse(md);

  let title = null;
  html = html.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/, (_, inner) => { title = plain(inner); return ''; });

  // A heading inside a call-out (the draft warning) is the call-out's own
  // title, not a section of the document: keep it out of the contents.
  html = html.replace(/(<blockquote>\s*)<h2[^>]*>([\s\S]*?)<\/h2>/g, '$1<p class="legal-callout-title"><strong>$2</strong></p>');

  const toc = [];
  const seen = new Set();
  html = html.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/g, (_, inner) => {
    const text = plain(inner);
    let id = slugify(text) || 'section';
    while (seen.has(id)) id += '-2';
    seen.add(id);
    toc.push({ id, title: text });
    return `<h2 id="${id}">${inner}</h2>`;
  });

  html = html.replace(/<table>/g, '<div class="legal-scroll" tabindex="0"><table>').replace(/<\/table>/g, '</table></div>');

  return { html, title, toc };
}

export default function DocShell({ title, doc, breadcrumb }) {
  return (
    <LegalShell
      title={doc.title || title}
      toc={doc.toc}
      crumbs={[{ href: '/legal', label: 'Legal and compliance' }, { label: breadcrumb || title }]}
    >
      <div dangerouslySetInnerHTML={{ __html: doc.html }} />
    </LegalShell>
  );
}
