'use client';

// NhsDataUploader — file picker + month selector + upload progress for
// monthly NHS OC submissions data. Sends multipart form-data to
// /api/admin/upload-nhs-oc-baseline.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { parseNhsOcBaseline } from '@/lib/nhs-oc-ingest';
import { Card, Notice, TextField } from '@/app/_lib/public-ui';
import { useErrorFocus } from '@/app/_lib/useErrorFocus';

export default function NhsDataUploader() {
  const router = useRouter();
  const [month, setMonth] = useState('');
  const [files, setFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const errorRef = useErrorFocus(error);

  function handleFileChange(e) {
    const fileList = Array.from(e.target.files || []);
    setFiles(fileList);
    setError('');
    setResult(null);
  }

  async function handleUpload() {
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      setError('Choose the month these files cover.');
      return;
    }
    if (files.length === 0) {
      setError('Choose at least one CSV file.');
      return;
    }
    setUploading(true);
    setError('');
    setResult(null);

    // Parse the (potentially very large) CSV files in the browser and send
    // only the compact aggregated rows as JSON. This avoids hitting the
    // serverless request-body limit (~4.5MB), which previously returned a
    // plain-text "Request Entity Too Large" page that broke JSON parsing.
    let payload;
    try {
      const texts = [];
      for (const f of files) texts.push(await f.text());
      const { rows, totalRowsParsed } = parseNhsOcBaseline(`${month}-01`, texts);
      if (!rows || rows.length === 0) {
        setError('No rows could be read from those files. Check they are the NHS online consultation submissions CSV files.');
        setUploading(false);
        return;
      }
      payload = { month: `${month}-01`, rows, totalRowsParsed };
    } catch (e) {
      setError(`The files could not be read: ${e.message}`);
      setUploading(false);
      return;
    }

    try {
      const res = await fetch('/api/admin/upload-nhs-oc-baseline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      // Guard against non-JSON responses (e.g. a platform 413/502 HTML page)
      // so we show a clear message instead of a JSON-parse error.
      const ct = res.headers.get('content-type') || '';
      let data = null;
      if (ct.includes('application/json')) {
        data = await res.json();
      } else {
        const text = await res.text();
        if (!res.ok) {
          setError(res.status === 413
            ? 'The upload was too large for the server. That should not happen, because the files are read in your browser first. Tell the person who runs GPDash.'
            : `The upload failed (the server answered ${res.status}). ${text.slice(0, 120)}`);
          setUploading(false);
          return;
        }
      }
      if (!res.ok) {
        setError((data && (data.message || data.error)) ? `The upload failed: ${data.message || data.error}` : `The upload failed (the server answered ${res.status}).`);
        setResult(data);
      } else {
        setResult(data);
        setFiles([]);
        router.refresh();
      }
    } catch (e) {
      setError(`The upload failed: ${e.message}`);
    } finally {
      setUploading(false);
    }
  }

  return (
    <Card title="Upload a month">
      <p className="sl-d" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 0 16px', maxWidth: '70ch' }}>
        Download the ZIP from NHS Digital, take out the two CSV files (one for the north regions,
        one for the south) and choose both below. If the month is already held, it is replaced.
      </p>

      <form onSubmit={(e) => { e.preventDefault(); handleUpload(); }}>
        <TextField
          id="nhs-month" label="Month covered" type="month" required
          value={month} onChange={e => setMonth(e.target.value)}
          style={{ maxWidth: 260 }} inputStyle={{ fontSize: 14 }}
        />

        <TextField
          id="nhs-files" label="CSV files" type="file" accept=".csv,text/csv" multiple required
          onChange={handleFileChange}
          inputStyle={{ fontSize: 14, padding: '8px 10px', height: 'auto' }}
          hint={files.length > 0
            ? files.map(f => `${f.name} (${(f.size / 1024 / 1024).toFixed(1)} MB)`).join(', ')
            : 'Choose both region files at once.'}
        />

        {error && <Notice tone="short" ref={errorRef} style={{ marginBottom: 16 }}>{error}</Notice>}

        {result?.success && (
          <Notice tone="ok" title="Uploaded" style={{ marginBottom: 16 }}>
            {result.practicesUpserted.toLocaleString('en-GB')} practices saved for {result.monthIso?.slice(0, 7)}, from
            {' '}{result.totalRowsParsed.toLocaleString('en-GB')} rows in the files.
          </Notice>
        )}

        <button type="submit" disabled={uploading || files.length === 0 || !month} aria-busy={uploading || undefined} className="sl-btn sl-btn-primary">
          {uploading ? 'Uploading…' : 'Upload'}
        </button>
      </form>
    </Card>
  );
}
