'use client';

// EmisReportCard — the download for the EMIS appointment report definition
// (an XML file a practice imports into EMIS once), with the steps to
// import and run it behind a disclosure. Used on Practice settings
// (Details, TeamNet and imports) and in the setup wizard.
//
// variant="card" draws its own panel; variant="inline" is just the body,
// for placing inside a panel that already has a heading.

import { useState } from 'react';

const XML_URL = '/emis-reports/GpDash_appointment_data.xml';
const XML_FILENAME = 'GpDash_appointment_data.xml';

const STEP_LIST = { paddingLeft: 20, margin: 0, display: 'flex', flexDirection: 'column', gap: 6, listStyle: 'decimal' };

export default function EmisReportCard({ variant = 'card' }) {
  const [showHowTo, setShowHowTo] = useState(false);

  const body = (
    <>
      <div className="flex justify-between items-start flex-wrap" style={{ gap: '10px 16px' }}>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          {variant !== 'inline' && <div style={{ fontWeight: 600, color: 'var(--g-text-max)', marginBottom: 2 }}>EMIS appointment report</div>}
          <p className="sl-d" style={{ fontSize: 13, lineHeight: 1.5, margin: 0, maxWidth: '70ch' }}>
            Download this report definition and import it into EMIS. Run it each
            morning and upload the exported CSV on the Today page, so GPDash can
            show your appointment capacity.
          </p>
        </div>
        <a href={XML_URL} download={XML_FILENAME} className="sl-btn">
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>
          Download XML
        </a>
      </div>

      {/* How to use it, folded away */}
      <div style={{ marginTop: 10 }}>
        <button type="button" onClick={() => setShowHowTo(!showHowTo)} aria-expanded={showHowTo} aria-controls="emis-report-howto" className="sl-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44 }}>
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', transform: showHowTo ? 'rotate(90deg)' : undefined }}><path d="M9 18l6-6-6-6" /></svg>
          How to import and run this in EMIS
        </button>
        {showHowTo && (
          <div id="emis-report-howto" className="sl-in" style={{ marginTop: 6, padding: '14px 16px', fontSize: 14, color: 'var(--g-text-hi)', lineHeight: 1.55 }}>
            <div className="sl-k" style={{ marginBottom: 8 }}>Once, to set up (about 2 minutes)</div>
            <ol style={STEP_LIST}>
              <li>Choose <strong>Download XML</strong> above and save the file somewhere you can find it.</li>
              <li>In EMIS, open <strong>Appointment Reporting</strong> from the main menu.</li>
              <li>Right-click the folder where you would like the report to live, then choose <strong>Import</strong>.</li>
              <li>Browse to the XML file you downloaded and open it.</li>
              <li>The report appears as <em>GpDash appointment data</em>.</li>
              <li>Worth doing: right-click the imported report, choose <strong>Properties</strong>, then <strong>Schedule</strong>, and set it to run every morning. The data is then fresh each day and you only need to export the result.</li>
            </ol>

            <div className="sl-k" style={{ margin: '16px 0 8px' }}>Each morning (about 30 seconds)</div>
            <ol style={STEP_LIST}>
              <li>Open <strong>Appointment Reporting</strong> and find <em>GpDash appointment data</em>.</li>
              <li>If you scheduled it, open the latest result. Otherwise right-click, choose <strong>Run</strong> and wait a few seconds.</li>
              <li>Double-click the result to open it.</li>
              <li>Choose <strong>Export</strong>, then <strong>CSV</strong>, and save it to your computer.</li>
              <li>Open GPDash, go to <strong>Today</strong>, and drop the CSV onto the upload area.</li>
            </ol>

            <div style={{ marginTop: 14, padding: '8px 12px', borderRadius: 8, fontSize: 13, background: 'var(--sl-tight-soft)', color: 'var(--g-text-hi)' }}>
              The report covers the previous 2 months. The date filter is built into the XML, so there is nothing else to set.
            </div>

            <p className="sl-d" style={{ fontSize: 13, margin: '10px 0 0' }}>
              These steps are for standard EMIS Web. If your practice&apos;s EMIS is laid out differently, ask your IT lead
              or <a href="mailto:darren.cox2@nhs.net" className="sl-link">get in touch</a>.
            </p>
          </div>
        )}
      </div>
    </>
  );

  // Inline: for a panel that already has a heading and a frame.
  if (variant === 'inline') return <div>{body}</div>;
  return <div className="sl-in" style={{ padding: '16px 18px' }}>{body}</div>;
}
