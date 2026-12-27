// /legal — public landing page for practice-facing legal docs.
//
// NOT linked from the main navigation. Discoverable only via the
// platform admin section (so we can hand the URL to a prospective
// practice's IG officer during due diligence without surfacing it to
// every visitor).

import Link from 'next/link';
import { LEGAL_META } from '@/lib/legal-meta';
import LegalShell from './_lib/LegalShell';

export const metadata = {
  title: 'Legal and compliance',
  description: 'GPDash data processing agreement, DSPT evidence pack, and related compliance materials.',
  robots: { index: false, follow: false },
};

const docs = [
  { title: 'Privacy notice', description: 'How GPDash collects, uses and protects personal data. Covers our role as a controller (for account holder data) and explains the controller and processor split for practice data.', href: '/privacy', audience: 'For everyone' },
  { title: 'Sub-processors', description: 'The third-party services GPDash uses to deliver the platform: Supabase, Vercel, Upstash, Bunny Fonts and Open-Meteo. Each with its role, hosting region and the data it handles.', href: '/privacy/processors', audience: 'For information governance and due diligence' },
  { title: 'Data processing agreement', description: 'Template agreement covering UK GDPR Article 28 obligations. Practices sign this with GPDash as the processor of their operational data. Includes schedules for the processing description, technical measures, sub-processors and permitted instructions.', href: '/legal/dpa', audience: 'For information governance and contracting', draft: !LEGAL_META.privacyReviewedByLegal },
  { title: 'DSPT evidence pack', description: 'Maps GPDash technical and organisational controls against all 10 NHS Data Security and Protection Toolkit standards, to give a practice a concrete answer to "how does GPDash handle this?" during due diligence.', href: '/legal/dspt', audience: 'For information governance and due diligence' },
];

export default function LegalLandingPage() {
  return (
    <LegalShell
      title="Legal and compliance"
      lead={(
        <p>
          Documents for practices considering or already using GPDash. If you are doing information
          governance due diligence, the data processing agreement and the DSPT evidence pack are
          usually the two you want.
        </p>
      )}
    >
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12, maxWidth: 'none' }}>
        {docs.map(doc => (
          <li key={doc.href} style={{ margin: 0 }}>
            <Link href={doc.href} className="sl-panel hover:brightness-110" style={{ display: 'block', padding: '16px 20px', textDecoration: 'none', color: 'inherit' }}>
              <span className="sl-r" style={{ flexWrap: 'wrap', gap: '4px 10px', marginBottom: 4 }}>
                <span className="sl-title" style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>{doc.title}</span>
                {doc.draft && <span className="sl-chip sl-chip-tight">Draft</span>}
              </span>
              <span className="sl-d" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>{doc.audience}</span>
              <span style={{ display: 'block', fontSize: 15, lineHeight: 1.6, color: 'var(--g-text-soft)', maxWidth: '70ch' }}>{doc.description}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="sl-d" style={{ fontSize: 14, marginTop: 20 }}>Controller: {LEGAL_META.controllerName}</p>
    </LegalShell>
  );
}
