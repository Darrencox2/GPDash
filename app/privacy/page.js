// /privacy — public privacy notice. No auth required.
//
// The whole legal surface (/privacy, /privacy/processors, /legal/*)
// shares one reading page (app/legal/_lib/LegalShell), which follows
// the reader's theme like the rest of GPDash.
//
// IMPORTANT: this notice is a DRAFT pending legal review. The
// "DRAFT" banner at the top stays visible until removed by the
// reviewer. Once reviewed and signed off, set privacyReviewedByLegal
// and stamp the review date in lib/legal-meta.js; the banner goes.

import Link from 'next/link';
import { LEGAL_META } from '@/lib/legal-meta';
import LegalShell, { slugify } from '@/app/legal/_lib/LegalShell';

export const metadata = {
  title: 'Privacy notice',
  description: 'How GPDash collects, uses, and protects your personal data.',
};

// The sections, in order. Each Section below takes its id from its title,
// so this list and the headings cannot drift apart silently: a title that
// is not here gets no entry in "On this page".
const SECTIONS = [
  'Who we are',
  'Controller vs processor',
  'What we collect, why, and on what basis',
  'If your practice enables the public buddy cover page',
  'Where we don\'t process',
  'Who we share data with',
  'Where your data is stored',
  'How long we keep your data',
  'Your rights',
  'Security',
  'Children',
  'Changes to this notice',
  'Get in touch',
];

export default function PrivacyNoticePage() {
  return (
    <LegalShell
      title="Privacy notice"
      updated={LEGAL_META.privacyLastUpdated}
      draft={!LEGAL_META.privacyReviewedByLegal}
      toc={SECTIONS.map((title) => ({ id: slugify(title), title }))}
      lead={<p>See also the list of <Link href="/privacy/processors">sub-processors</Link>.</p>}
    >
      <Section title="Who we are">
        <p>GPDash is a practice management dashboard for UK GP practices, operated by {LEGAL_META.controllerName}. This notice describes how we handle personal data about people who use GPDash — usually practice staff (administrators, owners, and clinicians) and our platform admins.</p>
        <p>If you&apos;re a <strong>patient</strong> of a GP practice using GPDash: this notice doesn&apos;t describe your data. GPDash doesn&apos;t store patient-level information. We hold aggregate appointment counts (e.g. &quot;Dr Smith had 12 routine slots on Tuesday morning&quot;), not anything that identifies an individual patient. Your GP practice is responsible for your patient data and has its own privacy notice.</p>
        <Contact />
      </Section>

      <Section title="Controller vs processor">
        <p>GPDash plays two roles, depending on the data:</p>
        <ul>
          <li>For your <strong>account</strong> (your email, name, audit log of your actions, MFA factors, etc.) we are the <strong>controller</strong>. This notice covers that data.</li>
          <li>For <strong>operational data uploaded by your practice</strong> (slot counts, working patterns, sync data from TeamNet) we are a <strong>processor</strong> acting on the practice&apos;s instructions. Your practice is the controller for that data and you should refer to their privacy notice for details.</li>
        </ul>
      </Section>

      <Section title="What we collect, why, and on what basis">
        <SubSection title="Account information">
          <p>When you sign up, we collect your email address, your name, and a hashed password (we never see your actual password — that&apos;s handled by Supabase Auth). Optionally you also choose a role and link yourself to a clinician record.</p>
          <Basis><strong>Lawful basis:</strong> (b) Performance of a contract — we need this to provide the service you signed up for.</Basis>
        </SubSection>

        <SubSection title="Multi-factor authentication">
          <p>If you enrol MFA (mandatory for platform admins), we store the factor metadata — when you enrolled, the name you gave it, and when it was last verified. The TOTP secret itself is held by Supabase Auth and is never readable by GPDash application code, even to us.</p>
          <Basis><strong>Lawful basis:</strong> (b) Contract, (f) Legitimate interest in account security.</Basis>
        </SubSection>

        <SubSection title="Authentication events">
          <p>Every sign-in, sign-out, password change, MFA enrolment, and failed sign-in attempt is recorded with the event type, your user ID (where known), IP address, user-agent, and timestamp.</p>
          <Basis><strong>Lawful basis:</strong> (c) Legal obligation (under the UK Data Protection Act and your practice&apos;s DSPT requirements), (f) Legitimate interest in detecting and investigating unauthorised access.</Basis>
        </SubSection>

        <SubSection title="Audit logs">
          <p>When you change practice configuration — e.g. updating slot filters, adjusting working patterns, removing a member — we log what changed, who changed it, when, and (where useful) what the value was before and after. This is the audit trail your practice can review in Settings.</p>
          <p>We also keep a platform-level audit log for actions performed by GPDash platform admins (suspending users, providing support via the impersonation feature, etc.) — including the reason given by the admin and a timestamped record of the session.</p>
          <Basis><strong>Lawful basis:</strong> (f) Legitimate interest in audit and accountability; (c) where the practice has a regulatory record-keeping obligation.</Basis>
        </SubSection>

        <SubSection title="Practice membership">
          <p>We record which practices you belong to and your role within each (owner, admin, or user). This is what controls what data you can see and edit.</p>
          <Basis><strong>Lawful basis:</strong> (b) Contract.</Basis>
        </SubSection>

        <SubSection title="Service-operation data">
          <p>We keep short-lived rate-limit counters (typically a one-minute sliding window) to throttle abusive request patterns; these are keyed by your user ID or IP address but contain no content beyond a request count. We also collect Content Security Policy violation reports from your browser if it ever flags one — these don&apos;t include personal identifiers.</p>
          <Basis><strong>Lawful basis:</strong> (f) Legitimate interest in service availability and security.</Basis>
        </SubSection>
      </Section>

      <Section title="If your practice enables the public buddy cover page">
        <p>
          Practices can optionally publish their daily buddy cover allocations at a public URL of the form{' '}
          <code>
            gpdash.net/buddy/&lt;practice-slug&gt;
          </code>{' '}
          so that reception and admin staff can click through from
          EMIS without having to sign in. This is opt-in per practice and disabled by default.
        </p>
        <p>
          If your practice owner or administrator enables this option, the following information
          about you becomes visible at that public URL: your name, initials, role, your
          present / absent / day-off status for the current day, and the cover allocations between
          you and your colleagues. No patient data is ever shown.
        </p>
        <p>
          The decision to publish this data is made by your practice (as the data controller for
          its staff records). GPDash, acting as a processor under the practice&apos;s Data
          Processing Agreement, displays the data at the public URL only for as long as the
          practice leaves the feature enabled. If your practice disables the option, the URL
          returns &quot;not found&quot; immediately.
        </p>
      </Section>

      <Section title="Where we don't process">
        <ul>
          <li>We don&apos;t profile you, target ads, or share your data with advertisers — there are no ads in GPDash.</li>
          <li>We don&apos;t sell personal data.</li>
          <li>We don&apos;t use cookies for tracking. The only cookies we set are strictly necessary: an HTTP-only session cookie, a CSRF protection cookie, and (during platform-admin impersonation) a cookie identifying the impersonation session.</li>
          <li>We don&apos;t run any third-party analytics tied to your identity.</li>
          <li>We don&apos;t use your data to train AI models.</li>
        </ul>
      </Section>

      <Section title="Who we share data with">
        <p>We work with a small set of <strong>sub-processors</strong> who host or operate parts of the service on our behalf. Each is bound by a data processing agreement and acts only on our instructions. The full list, including the country each operates from, is at <Link href="/privacy/processors">/privacy/processors</Link>.</p>
        <p>We don&apos;t share your personal data with anyone else unless (a) you ask us to, (b) we&apos;re required by law (e.g. a court order, an ICO investigation), or (c) it&apos;s necessary to investigate or prevent fraud or a security incident affecting users.</p>
      </Section>

      <Section title="Where your data is stored">
        <p>Account data and audit logs live in a Supabase database hosted in London (eu-west-2). The GPDash application runs on Vercel with the Frankfurt region as our default. Rate-limit counters live on Upstash in an EU region. We do not transfer personal data outside the UK / EEA in the normal course of business; if that ever changes (e.g. a sub-processor migrates), we&apos;ll update this notice and the sub-processor list, and rely on UK&nbsp;IDTA / EU&nbsp;SCCs as the transfer mechanism.</p>
      </Section>

      <Section title="How long we keep your data">
        <ul>
          <li><strong>Account profile + practice memberships</strong>: for the life of your account. On deletion, removed within seconds.</li>
          <li><strong>MFA factors</strong>: until you remove them, or until account deletion.</li>
          <li><strong>Authentication events</strong>: 1 year for routine events; up to 7 years for events flagged in a security incident investigation.</li>
          <li><strong>In-practice audit log</strong>: 7 years (NHS records retention standard for operational records).</li>
          <li><strong>Platform-level audit log</strong>: 7 years.</li>
          <li><strong>Rate-limit counters</strong>: sliding window of up to 1 hour, automatically evicted.</li>
          <li><strong>CSP violation reports</strong>: 30 days (Vercel log retention).</li>
        </ul>
        <p>When you delete your account, the rows containing your personal data are <em>deleted</em> for: profile, MFA, practice memberships. For <em>audit logs</em>, the row is preserved (audit integrity matters) but your user ID is set to NULL and denormalised mirrors of your email are removed — so the row no longer identifies you. This is sometimes called &quot;pseudonymisation&quot; or &quot;anonymisation in place.&quot;</p>
      </Section>

      <Section title="Your rights">
        <p>Under UK GDPR you have the following rights. The ones marked &quot;built-in&quot; can be exercised yourself in the app; the others require you to contact us.</p>
        <ul>
          <li><strong>Access</strong> (Article 15): <span style={builtIn}>built-in</span>. Open Account, find Data and privacy, and choose Download JSON.</li>
          <li><strong>Rectification</strong> (Article 16): <span style={builtIn}>built-in</span>. Edit your profile in Account Settings.</li>
          <li><strong>Erasure</strong> (Article 17): <span style={builtIn}>built-in</span>. Open Account, find Data and privacy, and choose Delete my account.</li>
          <li><strong>Portability</strong> (Article 20): <span style={builtIn}>built-in</span>. The export above is a machine-readable JSON archive.</li>
          <li><strong>Restriction</strong> (Article 18): contact us.</li>
          <li><strong>Object</strong> (Article 21): contact us.</li>
          <li><strong>Withdraw consent</strong> (Article 7): not applicable; we don&apos;t process your personal data on the basis of consent.</li>
          <li><strong>Complain to a supervisory authority</strong>: the UK regulator is the <a href="https://ico.org.uk/make-a-complaint/" target="_blank" rel="noopener noreferrer">Information Commissioner&apos;s Office (ICO)</a>. We&apos;d appreciate the chance to address things first, but you don&apos;t have to come to us before complaining to the ICO.</li>
        </ul>
      </Section>

      <Section title="Security">
        <p>We use HTTPS with HSTS preload on all traffic; a strict Content Security Policy; per-row Row-Level Security on every database table; enforced TOTP MFA for platform admins; per-endpoint rate limiting; and an append-only audit trail for every change to practice data. The full set of security headers is documented in our <a href="/.well-known/security.txt" target="_blank" rel="noopener noreferrer">security.txt</a> file, which also tells security researchers how to report vulnerabilities.</p>
        <p>If we ever detect a personal data breach that&apos;s likely to result in risk to your rights and freedoms, we&apos;ll report it to the ICO within 72 hours and tell affected users without undue delay.</p>
      </Section>

      <Section title="Children">
        <p>GPDash is for practice staff, not for children. We don&apos;t knowingly collect data from anyone under 18.</p>
      </Section>

      <Section title="Changes to this notice">
        <p>We&apos;ll update this notice as the service evolves. The &quot;Last updated&quot; date at the top reflects the latest substantive change. For any change that affects your rights or how we process your data materially, we&apos;ll let you know by email before the change takes effect.</p>
      </Section>

      <Section title="Get in touch">
        <Contact />
      </Section>

    </LegalShell>
  );
}

const builtIn = { color: 'var(--sl-ok-fg)', fontWeight: 600 };

function Section({ title, children }) {
  return (
    <section aria-labelledby={slugify(title)}>
      <h2 id={slugify(title)}>{title}</h2>
      {children}
    </section>
  );
}

function SubSection({ title, children }) {
  return (
    <div>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

function Basis({ children }) {
  return <p className="legal-basis">{children}</p>;
}

function Contact() {
  return (
    <div className="sl-in" style={{ padding: '12px 14px', margin: '14px 0', maxWidth: '70ch' }}>
      <p style={{ marginBottom: 6 }}>
        <strong>Contact.</strong> For any data protection question, including a subject access request you would
        rather not handle yourself in the app, email{' '}
        <a href={`mailto:${LEGAL_META.privacyContactEmail}`}>{LEGAL_META.privacyContactEmail}</a>.
      </p>
      <p className="sl-d" style={{ fontSize: 14, margin: 0 }}>
        Controller: {LEGAL_META.controllerName}
        {LEGAL_META.controllerAddress && <><br />{LEGAL_META.controllerAddress}</>}
      </p>
    </div>
  );
}
