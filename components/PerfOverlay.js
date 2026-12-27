'use client';

// PerfOverlay: a debug panel showing where load time goes.
// Shown by adding ?debug=perf to any dashboard URL.
//
// Server-Timing headers get stripped by Vercel, so we pass timings as a
// prop from the server component instead. Client-side timings come from
// the Performance API (Navigation Timing + Paint Timing).

import { useEffect, useState } from 'react';

export default function PerfOverlay({ serverTimings }) {
  const [clientTimings, setClientTimings] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // Wait one tick for Performance API to settle
    const collect = () => {
      try {
        const nav = performance.getEntriesByType('navigation')[0];
        const paints = performance.getEntriesByType('paint');
        const fp = paints.find(p => p.name === 'first-paint');
        const fcp = paints.find(p => p.name === 'first-contentful-paint');

        // LCP fires async; observe it
        let lcp = null;
        try {
          const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
          if (lcpEntries.length) lcp = lcpEntries[lcpEntries.length - 1].startTime;
        } catch {}

        // Approximate "hydration done" — the time we're running this effect
        const hydratedAt = performance.now();

        setClientTimings({
          ttfb: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
          download: nav ? Math.round(nav.responseEnd - nav.responseStart) : null,
          domInteractive: nav ? Math.round(nav.domInteractive - nav.responseEnd) : null,
          domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd - nav.responseEnd) : null,
          loadEvent: nav ? Math.round(nav.loadEventEnd - nav.responseEnd) : null,
          firstPaint: fp ? Math.round(fp.startTime) : null,
          firstContentfulPaint: fcp ? Math.round(fcp.startTime) : null,
          largestContentfulPaint: lcp ? Math.round(lcp) : null,
          hydrated: Math.round(hydratedAt),
          totalNavToHydrated: nav ? Math.round(hydratedAt - 0) : null,  // performance.now() is relative to navigationStart
          transferSize: nav?.transferSize || null,
          encodedBodySize: nav?.encodedBodySize || null,
          decodedBodySize: nav?.decodedBodySize || null,
        });
      } catch (e) {
        setClientTimings({ error: String(e) });
      }
    };

    // Wait for load event so all metrics are settled
    if (document.readyState === 'complete') {
      setTimeout(collect, 50);
    } else {
      window.addEventListener('load', () => setTimeout(collect, 50), { once: true });
    }
  }, []);

  const region = serverTimings?.region || 'unknown';
  const isCold = serverTimings?.coldStart;

  const allMetrics = {
    'Server (inside the function)': {
      'Region': region,
      'Cold start': isCold ? 'Yes (first hit)' : 'No (warm)',
      'Auth + 9 queries (parallel)': serverTimings?.queries != null ? `${serverTimings.queries} ms` : 'not measured',
      'Shape transform': serverTimings?.shape != null ? `${serverTimings.shape} ms` : 'not measured',
      'Total server time': serverTimings?.total != null ? `${serverTimings.total} ms` : 'not measured',
    },
    'Network': {
      'First byte (server work and transit)': clientTimings?.ttfb != null ? `${clientTimings.ttfb} ms` : 'not measured',
      'Response download': clientTimings?.download != null ? `${clientTimings.download} ms` : 'not measured',
      'HTML size (transferred)': clientTimings?.transferSize ? `${(clientTimings.transferSize / 1024).toFixed(1)} KB` : 'not measured',
      'HTML size (decoded)': clientTimings?.decodedBodySize ? `${(clientTimings.decodedBodySize / 1024).toFixed(1)} KB` : 'not measured',
    },
    'Browser (after the HTML arrives)': {
      'DOM interactive': clientTimings?.domInteractive != null ? `${clientTimings.domInteractive} ms` : 'not measured',
      'DOM content loaded': clientTimings?.domContentLoaded != null ? `${clientTimings.domContentLoaded} ms` : 'not measured',
      'First paint': clientTimings?.firstPaint != null ? `${clientTimings.firstPaint} ms` : 'not measured',
      'First contentful paint': clientTimings?.firstContentfulPaint != null ? `${clientTimings.firstContentfulPaint} ms` : 'not measured',
      'Largest contentful paint': clientTimings?.largestContentfulPaint != null ? `${clientTimings.largestContentfulPaint} ms` : 'not measured',
      'Load event done': clientTimings?.loadEvent != null ? `${clientTimings.loadEvent} ms` : 'not measured',
      'React hydrated (effect ran)': clientTimings?.hydrated != null ? `${clientTimings.hydrated} ms` : 'not measured',
    },
  };

  const copyAll = () => {
    let text = `GPDash perf debug, ${new Date().toISOString()}\n`;
    text += `URL: ${window.location.href}\n\n`;
    for (const [section, metrics] of Object.entries(allMetrics)) {
      text += `${section}\n`;
      for (const [k, v] of Object.entries(metrics)) text += `  ${k}: ${v}\n`;
      text += '\n';
    }
    const flash = (s) => { setCopied(s); setTimeout(() => setCopied(false), 1800); };
    navigator.clipboard.writeText(text).then(() => flash('yes'), () => flash('failed'));
  };

  // Sits above the phone's bottom bar and clear of the toasts' corner.
  const place = 'fixed z-[9999] right-3 bottom-[calc(84px+env(safe-area-inset-bottom))] md:bottom-3';

  if (collapsed) {
    return (
      <button type="button" onClick={() => setCollapsed(false)} aria-expanded="false" className={`sl-btn sl-btn-sm sl-m ${place}`} style={{ background: 'var(--g-panel)', boxShadow: '0 10px 30px rgba(0,0,0,0.4)' }}>
        Load timings
      </button>
    );
  }

  return (
    <aside aria-label="Load timings" className={`sl-panel ${place}`} style={{ width: 360, maxWidth: 'calc(100vw - 24px)', maxHeight: '70vh', overflow: 'auto', boxShadow: '0 16px 40px rgba(0,0,0,0.5)', fontSize: 12 }}>
      <div className="sl-sb" style={{ padding: '10px 12px 10px 14px', borderBottom: '1px solid var(--sl-line)', position: 'sticky', top: 0, background: 'var(--g-panel)' }}>
        <h2 className="sl-h" style={{ margin: 0, fontSize: 15, fontWeight: 500, color: 'var(--g-text-max)' }}>Load timings</h2>
        <span className="sl-r" style={{ gap: 6 }}>
          <button type="button" onClick={copyAll} className="sl-btn sl-btn-sm" style={{ minHeight: 30, fontSize: 12 }}>
            {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Could not copy' : 'Copy all'}
          </button>
          <button type="button" onClick={() => setCollapsed(true)} className="sl-btn sl-btn-sm" style={{ minHeight: 30, fontSize: 12 }}>Hide</button>
        </span>
      </div>

      <div style={{ padding: '10px 14px 12px' }}>
        {clientTimings?.error && <div role="alert" style={{ color: 'var(--sl-short-fg)', marginBottom: 8, overflowWrap: 'anywhere' }}>Could not read the browser timings: {clientTimings.error}</div>}
        {Object.entries(allMetrics).map(([section, metrics]) => (
          <div key={section} style={{ marginBottom: 12 }}>
            <div className="sl-k" style={{ fontSize: 11, marginBottom: 4 }}>{section}</div>
            {Object.entries(metrics).map(([k, v]) => (
              <div key={k} className="sl-sb" style={{ padding: '3px 0', borderBottom: '1px solid var(--sl-line)', alignItems: 'baseline' }}>
                <span className="sl-d">{k}</span>
                <span className="sl-m" style={{ color: highlightFor(v), fontWeight: 700, whiteSpace: 'nowrap' }}>{v}</span>
              </div>
            ))}
          </div>
        ))}

        <p className="sl-d" style={{ margin: 0, lineHeight: 1.45 }}>
          A first byte over about 400 ms usually means a cold start or a slow server. DOM ready over about 1,000 ms means the page script is heavy.
        </p>
      </div>
    </aside>
  );
}

// Fast is green, slow is red; anything that is not a time stays neutral.
function highlightFor(v) {
  if (typeof v !== 'string') return 'var(--g-text-hi)';
  const m = v.match(/^(\d+)\s*ms/);
  if (!m) return v === 'not measured' ? 'var(--g-text-mid)' : 'var(--g-text-hi)';
  const ms = parseInt(m[1]);
  if (ms < 100) return 'var(--sl-ok-fg)';
  if (ms < 400) return 'var(--sl-over-fg)';
  if (ms < 1000) return 'var(--sl-tight-fg)';
  return 'var(--sl-short-fg)';
}
