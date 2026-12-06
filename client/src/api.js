const API_BASE = '/api';

async function request(path, options = {}, { role = 'Recruiter', geminiKey = '' } = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('x-user-role', role);
  if (geminiKey) {
    headers.set('x-gemini-api-key', geminiKey);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/health'),
  roles: () => request('/roles'),
  getJobs: (ctx) => request('/jobs', {}, ctx),
  createJob: (body, ctx) => request('/jobs', { method: 'POST', body: JSON.stringify(body) }, ctx),
  updateJob: (id, body, ctx) => request(`/jobs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, ctx),
  getCandidates: (params, ctx) => {
    const qs = new URLSearchParams();
    if (params?.stage && params.stage !== 'All') qs.set('stage', params.stage);
    if (params?.job_id) qs.set('job_id', params.job_id);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/candidates${suffix}`, {}, ctx);
  },
  createCandidate: (body, ctx) =>
    request('/candidates', { method: 'POST', body: JSON.stringify(body) }, ctx),
  updateCandidate: (id, body, ctx) =>
    request(`/candidates/${id}`, { method: 'PATCH', body: JSON.stringify(body) }, ctx),
  deleteCandidate: (id, ctx) => request(`/candidates/${id}`, { method: 'DELETE' }, ctx),
  importCsvFile: (file, previewOnly, ctx) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('previewOnly', String(Boolean(previewOnly)));
    return request('/candidates/import-csv', { method: 'POST', body: formData }, ctx);
  },
  importCsvText: (csvText, previewOnly, ctx) =>
    request('/candidates/import-csv', { method: 'POST', body: JSON.stringify({ csvText, previewOnly }) }, ctx),
  importSampleCsv: (previewOnly, ctx) =>
    request('/candidates/import-sample-csv', { method: 'POST', body: JSON.stringify({ previewOnly }) }, ctx),
  getDocuments: (ctx) => request('/documents', {}, ctx),
  uploadDocumentFile: (file, title, ctx) => {
    const formData = new FormData();
    formData.append('file', file);
    if (title) formData.append('title', title);
    return request('/documents', { method: 'POST', body: formData }, ctx);
  },
  uploadDocumentText: (filename, title, content, ctx) =>
    request('/documents', { method: 'POST', body: JSON.stringify({ filename, title, content }) }, ctx),
  searchDocuments: (q, ctx) => request(`/documents/search?q=${encodeURIComponent(q)}`, {}, ctx),
  chat: (message, history, ctx) =>
    request('/chat', { method: 'POST', body: JSON.stringify({ message, history }) }, ctx),
  confirmAction: (id, ctx) => request(`/actions/${id}/confirm`, { method: 'POST' }, ctx),
  rejectAction: (id, ctx) => request(`/actions/${id}/reject`, { method: 'POST' }, ctx),
  getAuditLogs: (ctx) => request('/audit-logs', {}, ctx),
};
