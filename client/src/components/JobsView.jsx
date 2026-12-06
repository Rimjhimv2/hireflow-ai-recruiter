import React, { useState } from 'react';
import { Plus } from 'lucide-react';

export function JobsView({ jobs, jobStatuses, onCreateJob, onUpdateJob, role }) {
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    title: '',
    department: 'Engineering',
    location: 'Remote',
    description: '',
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    const ok = await onCreateJob(form);
    if (ok) {
      setShowAdd(false);
      setForm({ title: '', department: 'Engineering', location: 'Remote', description: '' });
    }
  };

  return (
    <div className="card">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Job Requisitions</h2>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            Creating or updating jobs requires <strong>Hiring Manager</strong> role (enforced on server).
          </span>
        </div>
        <button className="btn btn-primary" onClick={() => setShowAdd((v) => !v)}>
          <Plus size={15} /> {showAdd ? 'Close' : 'New Job'}
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleSubmit} className="form-grid">
          <div className="field">
            <label>Title *</label>
            <input
              className="input"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Founding AI Engineer"
            />
          </div>
          <div className="field">
            <label>Department</label>
            <input
              className="input"
              value={form.department}
              onChange={(e) => setForm({ ...form, department: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Location</label>
            <input
              className="input"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Description</label>
            <input
              className="input"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Role summary"
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">
              Create Job ({role})
            </button>
          </div>
        </form>
      )}

      <div className="table-wrap" style={{ marginTop: 14 }}>
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Role</th>
              <th>Department &amp; Location</th>
              <th>Candidates</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => (
              <tr key={job.id}>
                <td>#{job.id}</td>
                <td>
                  <strong>{job.title}</strong>
                  {job.description && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {job.description}
                    </div>
                  )}
                </td>
                <td>
                  <div>{job.department}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{job.location}</div>
                </td>
                <td>
                  <span className="badge primary">{job.candidate_count}</span>
                </td>
                <td>
                  <select
                    className="select"
                    value={job.status}
                    onChange={(e) => onUpdateJob(job.id, { status: e.target.value })}
                  >
                    {jobStatuses.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
