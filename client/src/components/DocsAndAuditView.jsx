import React, { useState } from 'react';
import { Upload, Search, FileText } from 'lucide-react';

export function DocsAndAuditView({ documents, auditLogs, onUploadDocFile, onUploadDocText, onSearchDocs }) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [query, setQuery] = useState('');
  const [searchHits, setSearchHits] = useState([]);

  const handleTextUpload = async (e) => {
    e.preventDefault();
    if (!content.trim()) return;
    const filename = `${(title || 'custom_policy').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.md`;
    const ok = await onUploadDocText(filename, title || filename, content);
    if (ok) {
      setTitle('');
      setContent('');
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    const hits = await onSearchDocs(query);
    setSearchHits(hits || []);
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card">
        <div className="row-between">
          <div>
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Policy Documents (RAG Knowledge Base)</h2>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Upload `.md` or `.txt` hiring policies. The AI Copilot searches these chunks and cites exact sections.
            </span>
          </div>
          <label className="btn" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Upload .md / .txt
            <input
              type="file"
              accept=".md,.txt,.markdown,text/plain,text/markdown"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadDocFile(file, file.name);
              }}
            />
          </label>
        </div>

        <form onSubmit={handleTextUpload} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
          <input
            className="input"
            placeholder="Document title (e.g. Internship Stipend Policy)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <textarea
            className="textarea"
            rows={4}
            placeholder="Paste markdown or policy text (use ## Headings for clean citations)..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          <div>
            <button type="submit" className="btn btn-primary">
              Index Policy Document
            </button>
          </div>
        </form>

        <div style={{ marginTop: 14 }}>
          <strong style={{ fontSize: '0.85rem' }}>Indexed Documents ({documents.length})</strong>
          {documents.map((doc) => (
            <details
              key={doc.id}
              style={{
                marginTop: 8,
                padding: '8px 12px',
                border: '1px solid var(--border)',
                borderRadius: 8,
                background: 'var(--surface-muted)',
              }}
            >
              <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
                <FileText size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                {doc.title} ({doc.filename}) — {doc.chunk_count} chunk(s)
              </summary>
              <pre
                style={{
                  whiteSpace: 'pre-wrap',
                  fontSize: '0.78rem',
                  color: 'var(--text-muted)',
                  marginTop: 8,
                }}
              >
                {doc.content}
              </pre>
            </details>
          ))}
        </div>

        <form onSubmit={handleSearch} style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Test RAG search (e.g. referral bonus, fast-track, relocation)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit" className="btn">
            <Search size={14} /> Test Search
          </button>
        </form>
        {searchHits.length > 0 && (
          <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
            {searchHits.map((hit) => (
              <div
                key={hit.id}
                style={{
                  padding: 10,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  fontSize: '0.8rem',
                }}
              >
                <div style={{ fontWeight: 600 }}>
                  {hit.citation} (score: {hit.score})
                </div>
                <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>{hit.content}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2 style={{ margin: '0 0 10px', fontSize: '1.05rem' }}>Server Audit Log</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Role</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                    No audit events recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{log.created_at}</td>
                    <td><span className="badge">{log.actor_role}</span></td>
                    <td>
                      <span
                        className={`badge ${
                          log.action.startsWith('DENIED')
                            ? 'danger'
                            : log.action.startsWith('APPROVED')
                            ? 'fast'
                            : 'primary'
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td>{log.target}</td>
                    <td style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{log.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
