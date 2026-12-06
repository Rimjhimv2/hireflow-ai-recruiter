import React, { useState } from 'react';
import { Upload, Sparkles, CheckCircle2 } from 'lucide-react';

export function CsvImporterView({ onPreviewSample, onImportSample, onPreviewText, onImportText, onImportFile }) {
  const [csvText, setCsvText] = useState('');
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);

  const handleLoadSamplePreview = async () => {
    setBusy(true);
    try {
      const data = await onPreviewSample();
      if (data) {
        setCsvText(data.rawCsv || '');
        setReport(data);
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!csvText.trim()) return;
    setBusy(true);
    try {
      const data = await onPreviewText(csvText);
      if (data) setReport(data);
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setBusy(true);
    try {
      const data = csvText.trim() ? await onImportText(csvText) : await onImportSample();
      if (data) setReport(data);
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setBusy(true);
    try {
      const data = await onImportFile(file, true);
      if (data) setReport(data);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Messy CSV Cleaner &amp; Importer</h2>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Cleans messy names, casing, phones, stages, notice periods, dates, and merges duplicate emails.
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={handleLoadSamplePreview} disabled={busy}>
            <Sparkles size={14} /> Preview Sample Messy CSV
          </button>
          <label className="btn" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Upload .csv
            <input type="file" accept=".csv,text/csv" hidden onChange={handleFileChange} />
          </label>
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <textarea
          className="textarea"
          rows={6}
          placeholder="Paste raw messy CSV here or click 'Preview Sample Messy CSV'..."
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button className="btn" onClick={handlePreview} disabled={busy || !csvText.trim()}>
            Run Cleaner Preview
          </button>
          <button className="btn btn-primary" onClick={handleImport} disabled={busy}>
            <CheckCircle2 size={14} /> Confirm &amp; Import Cleaned Rows
          </button>
        </div>
      </div>

      {report && (
        <div style={{ marginTop: 16 }}>
          <div className="stats-grid">
            <div className="stat-box">
              <strong>{report.summary.totalRows}</strong>
              <span>Raw Rows</span>
            </div>
            <div className="stat-box">
              <strong>{report.summary.validUnique}</strong>
              <span>Clean Unique</span>
            </div>
            <div className="stat-box">
              <strong>{report.summary.duplicatesMerged}</strong>
              <span>Duplicates Merged</span>
            </div>
            <div className="stat-box">
              <strong>{report.summary.fieldsNormalized}</strong>
              <span>Fields Normalized</span>
            </div>
            <div className="stat-box">
              <strong>{report.summary.skipped}</strong>
              <span>Invalid Skipped</span>
            </div>
          </div>

          {report.importResult && (
            <div className="banner success">
              Imported into SQLite: {report.importResult.inserted} new candidate(s) created,{' '}
              {report.importResult.updated} existing record(s) merged.
            </div>
          )}

          {report.fixes?.length > 0 && (
            <>
              <strong style={{ fontSize: '0.84rem' }}>Normalization Log</strong>
              <ul className="fix-list">
                {report.fixes.map((f, idx) => (
                  <li key={idx}>{f}</li>
                ))}
                {report.skippedRows?.map((s, idx) => (
                  <li key={`skip-${idx}`} style={{ color: 'var(--danger)' }}>
                    Row {s.rowNumber} skipped: {s.reason}
                  </li>
                ))}
              </ul>
            </>
          )}

          {report.cleanedCandidates?.length > 0 && (
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Phone</th>
                    <th>Role</th>
                    <th>Stage</th>
                    <th>Notice</th>
                    <th>Join Date</th>
                  </tr>
                </thead>
                <tbody>
                  {report.cleanedCandidates.map((c) => (
                    <tr key={c.email}>
                      <td><strong>{c.name}</strong></td>
                      <td>{c.email}</td>
                      <td>{c.phone || '—'}</td>
                      <td>{c.jobTitle}</td>
                      <td><span className="badge primary">{c.stage}</span></td>
                      <td>{c.notice_period_days !== null ? `${c.notice_period_days}d` : '—'}</td>
                      <td>{c.earliest_join_date || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
