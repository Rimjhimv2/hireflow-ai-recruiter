import React, { useState } from 'react';
import { Plus, Search, Pencil, Trash2, Check, X } from 'lucide-react';

export function CandidatesView({
  candidates,
  jobs,
  stages,
  stageFilter,
  setStageFilter,
  searchQuery,
  setSearchQuery,
  jobFilter,
  setJobFilter,
  onCreateCandidate,
  onUpdateCandidate,
  onDeleteCandidate,
  role,
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({});
  const [newForm, setNewForm] = useState({
    name: '',
    email: '',
    phone: '',
    job_id: jobs[0]?.id || '',
    stage: 'Applied',
    notice_period_days: '15',
    expected_salary: '',
    skills: '',
    notes: '',
  });

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    const ok = await onCreateCandidate(newForm);
    if (ok) {
      setShowAdd(false);
      setNewForm({
        name: '',
        email: '',
        phone: '',
        job_id: jobs[0]?.id || '',
        stage: 'Applied',
        notice_period_days: '15',
        expected_salary: '',
        skills: '',
        notes: '',
      });
    }
  };

  const startEdit = (c) => {
    setEditingId(c.id);
    setEditDraft({
      notice_period_days: c.notice_period_days ?? '',
      notes: c.notes || '',
      skills: c.skills || '',
    });
  };

  const saveEdit = async (id) => {
    const ok = await onUpdateCandidate(id, {
      notice_period_days: editDraft.notice_period_days === '' ? null : Number(editDraft.notice_period_days),
      notes: editDraft.notes,
      skills: editDraft.skills,
    });
    if (ok) setEditingId(null);
  };

  return (
    <div className="card">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Candidates Pipeline</h2>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Track stages, notice periods, and interview notes. Role: <strong>{role}</strong>
          </span>
        </div>
        <button className="btn btn-primary" onClick={() => setShowAdd((v) => !v)}>
          <Plus size={15} /> {showAdd ? 'Close Form' : 'Add Candidate'}
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleAddSubmit} className="form-grid">
          <div className="field">
            <label>Full Name *</label>
            <input
              className="input"
              required
              value={newForm.name}
              onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
              placeholder="e.g. Riya Sen"
            />
          </div>
          <div className="field">
            <label>Email *</label>
            <input
              className="input"
              type="email"
              required
              value={newForm.email}
              onChange={(e) => setNewForm({ ...newForm, email: e.target.value })}
              placeholder="riya@example.com"
            />
          </div>
          <div className="field">
            <label>Phone</label>
            <input
              className="input"
              value={newForm.phone}
              onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })}
              placeholder="+91 9876543210"
            />
          </div>
          <div className="field">
            <label>Job Role</label>
            <select
              className="select"
              value={newForm.job_id}
              onChange={(e) => setNewForm({ ...newForm, job_id: e.target.value })}
            >
              <option value="">Unassigned</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Stage</label>
            <select
              className="select"
              value={newForm.stage}
              onChange={(e) => setNewForm({ ...newForm, stage: e.target.value })}
            >
              {stages.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Notice Period (days)</label>
            <input
              className="input"
              type="number"
              min="0"
              value={newForm.notice_period_days}
              onChange={(e) => setNewForm({ ...newForm, notice_period_days: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Skills</label>
            <input
              className="input"
              value={newForm.skills}
              onChange={(e) => setNewForm({ ...newForm, skills: e.target.value })}
              placeholder="React, Node.js, SQLite"
            />
          </div>
          <div className="field">
            <label>Notes</label>
            <input
              className="input"
              value={newForm.notes}
              onChange={(e) => setNewForm({ ...newForm, notes: e.target.value })}
              placeholder="Initial screening notes"
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">
              Save Candidate
            </button>
          </div>
        </form>
      )}

      <div className="stage-pills">
        {['All', ...stages].map((s) => (
          <button
            key={s}
            className={`pill ${stageFilter === s ? 'active' : ''}`}
            onClick={() => setStageFilter(s)}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="filters-row">
        <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
          <Search
            size={14}
            style={{ position: 'absolute', left: 10, top: 10, color: 'var(--text-muted)' }}
          />
          <input
            className="input"
            style={{ width: '100%', paddingLeft: 30 }}
            placeholder="Search by name, email, skills, or notes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        <select
          className="select"
          value={jobFilter}
          onChange={(e) => setJobFilter(e.target.value)}
        >
          <option value="">All Jobs</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Job</th>
              <th>Stage</th>
              <th>Notice / Join</th>
              <th>Skills &amp; Notes</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {candidates.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                  No candidates match the current filters.
                </td>
              </tr>
            ) : (
              candidates.map((c) => {
                const isFastTrack = c.notice_period_days !== null && c.notice_period_days <= 15;
                const isEditing = editingId === c.id;
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong> <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>#{c.id}</span>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{c.email}</div>
                      {c.phone && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{c.phone}</div>}
                    </td>
                    <td>
                      <div>{c.job_title || 'Unassigned'}</div>
                      <span className="badge" style={{ marginTop: 4 }}>{c.source}</span>
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ padding: '4px 6px', fontSize: '0.8rem' }}
                        value={c.stage}
                        onChange={(e) => onUpdateCandidate(c.id, { stage: e.target.value })}
                      >
                        {stages.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          className="input"
                          type="number"
                          style={{ width: 80 }}
                          value={editDraft.notice_period_days}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, notice_period_days: e.target.value })
                          }
                        />
                      ) : (
                        <>
                          <div>
                            {c.notice_period_days !== null ? `${c.notice_period_days} days` : 'Unknown'}
                          </div>
                          {isFastTrack && <span className="badge fast">Fast-Track</span>}
                          {c.earliest_join_date && (
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                              Join: {c.earliest_join_date}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td style={{ maxWidth: 260 }}>
                      {isEditing ? (
                        <div style={{ display: 'grid', gap: 6 }}>
                          <input
                            className="input"
                            placeholder="Skills"
                            value={editDraft.skills}
                            onChange={(e) => setEditDraft({ ...editDraft, skills: e.target.value })}
                          />
                          <input
                            className="input"
                            placeholder="Notes"
                            value={editDraft.notes}
                            onChange={(e) => setEditDraft({ ...editDraft, notes: e.target.value })}
                          />
                        </div>
                      ) : (
                        <>
                          {c.skills && <div style={{ fontSize: '0.79rem', fontWeight: 500 }}>{c.skills}</div>}
                          {c.notes && (
                            <div style={{ fontSize: '0.77rem', color: 'var(--text-muted)', marginTop: 2 }}>
                              {c.notes}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {isEditing ? (
                          <>
                            <button className="btn btn-success btn-sm" onClick={() => saveEdit(c.id)} title="Save">
                              <Check size={13} />
                            </button>
                            <button className="btn btn-sm" onClick={() => setEditingId(null)} title="Cancel">
                              <X size={13} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button className="btn btn-sm" onClick={() => startEdit(c)} title="Edit details">
                              <Pencil size={13} />
                            </button>
                            <button
                              className="btn btn-sm"
                              onClick={() => onDeleteCandidate(c.id)}
                              title="Delete (Hiring Manager only)"
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
