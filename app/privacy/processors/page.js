// /privacy/processors — public list of sub-processors GPDash uses.
//
// Kept separate from the main privacy notice so it can be updated more
// frequently without re-versioning the whole notice. Each entry follows
// the same shape: name, what they do for us, what data they handle,
// where they operate from, link to their privacy notice.

import { LEGAL_META } from '@/lib/legal-meta';
import LegalShell from '@/app/legal/_lib/LegalShell';

export const metadata = {
  title: 'Sub-processors',
  description: 'The third-party services GPDash uses to provide the platform.',
};

const PROCESSORS = [
  {
    name: 'Supabase',
    role: 'Authentication and primary database hosting',
    data: 'All account data, audit logs, MFA factor metadata, practice configuration',
    region: 'eu-west-2 (London, UK)',
    privacyUrl: 'https://supabase.com/privacy',
    dpa: 'Standard Supabase DPA',
    notes: 'TOTP secrets are stored by Supabase Auth and are not readable by GPDash application code.',
  },
  {
    name: 'Vercel',
    role: 'Application hosting (server functions and static assets)',
    data: 'Network traffic, request logs (30 days), CSP violation reports',
    region: 'Frankfurt (fra1) primary; edge functions may be served from the nearest available region',
    privacyUrl: 'https://vercel.com/legal/privacy-policy',
    dpa: 'Standard Vercel DPA',
    notes: null,
  },
  {
    name: 'Upstash',
    role: 'Redis service for API rate limiting',
    data: 'Hashed user ID or IP address + request counters (sliding window, max 1 hour)',
    region: 'EU region (verified in account settings)',
    privacyUrl: 'https://upstash.com/trust/privacy.pdf',
    dpa: 'Standard Upstash DPA',
    notes: 'No request content is stored, only counters.',
  },
  {
    name: 'Bunny Fonts',
    role: 'Web font delivery (drop-in privacy-respecting replacement for Google Fonts)',
    data: 'HTTP request from your browser to load the font file. Bunny Fonts publicly commits to not logging IP addresses.',
    region: 'EU/EEA hosted',
    privacyUrl: 'https://bunny.net/gdpr/',
    dpa: 'Bunny Fonts terms (no DPA needed: no personal data is processed by them)',
    notes: 'We migrated from Google Fonts in v4.24.1 specifically to avoid sending visitor IPs to a US-hosted CDN.',
  },
  {
    name: 'Open-Meteo',
    role: 'Weather forecast data feed for the demand prediction model',
    data: 'Practice location coordinates (already publicly known, e.g. NHS ODS) and date. No personal data sent.',
    region: 'EU',
    privacyUrl: 'https://open-meteo.com/en/terms',
    dpa: 'Not required (anonymous query)',
    notes: 'Weather is used as one of many features in the demand predictor model.',
  },
];

export default function ProcessorsPage() {
  return (
    <LegalShell
      title="Sub-processors"
      updated={LEGAL_META.processorsLastUpdated}
      crumbs={[{ href: '/privacy', label: 'Privacy notice' }, { label: 'Sub-processors' }]}
      lead={(
        <>
          <p>These are the third-party services we use to provide GPDash. Each one is a <em>sub-processor</em>: they process personal data on our behalf under a data processing agreement, only on our instructions, and only for the purposes listed below.</p>
          <p>We&apos;ll update this page whenever the list changes and notify existing customers by email before adding a new sub-processor that materially changes data flows.</p>
        </>
      )}
    >
      <div style={{ display: 'grid', gap: 14 }}>
        {PROCESSORS.map(p => (
          <section key={p.name} className="sl-panel" aria-labelledby={`proc-${p.name.replace(/\W+/g, '-').toLowerCase()}`}>
            <div className="sl-head">
              <h2 id={`proc-${p.name.replace(/\W+/g, '-').toLowerCase()}`} className="sl-title" style={{ border: 0, padding: 0, margin: 0 }}>{p.name}</h2>
              <a href={p.privacyUrl} target="_blank" rel="noopener noreferrer" className="sl-link" style={{ fontSize: 14 }}>
                {p.name} privacy notice (opens in a new tab)
              </a>
            </div>
            <dl style={{ margin: 0, padding: '4px 20px' }}>
              <Row label="What it does">{p.role}</Row>
              <Row label="Data handled">{p.data}</Row>
              <Row label="Region">{p.region}</Row>
              <Row label="Agreement">{p.dpa}</Row>
              {p.notes && <Row label="Notes">{p.notes}</Row>}
            </dl>
          </section>
        ))}
      </div>

      <h2 id="other-tools">What about other tools?</h2>
      <p>Some tools are used by our development team (e.g. GitHub for source code, Claude for engineering assistance) but are <em>not</em> connected to the production data flow. They never see GPDash user data and are therefore not sub-processors. If that ever changes, this page will be updated and you&apos;ll be notified.</p>
    </LegalShell>
  );
}

function Row({ label, children }) {
  return (
    <div className="sl-row" style={{ flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 16px' }}>
      <dt className="sl-d" style={{ flex: '0 0 130px', fontSize: 14 }}>{label}</dt>
      <dd style={{ flex: '1 1 300px', margin: 0, fontSize: 15, lineHeight: 1.55, minWidth: 0 }}>{children}</dd>
    </div>
  );
}
