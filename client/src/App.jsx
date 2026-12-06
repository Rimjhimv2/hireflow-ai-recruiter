import React, { useCallback, useEffect, useState } from 'react';
import { Briefcase, Users, FileSpreadsheet, FileText, Shield, KeyRound } from 'lucide-react';
import { api } from './api.js';
import { CandidatesView } from './components/CandidatesView.jsx';
import { JobsView } from './components/JobsView.jsx';
import { CsvImporterView } from './components/CsvImporterView.jsx';
import { DocsAndAuditView } from './components/DocsAndAuditView.jsx';
import { CopilotPanel } from './components/CopilotPanel.jsx';

const STAGES = ['Applied', 'Screening', 'Interview', 'Offer', 'Hired', 'Rejected'];
const JOB_STATUSES = ['Open', 'Paused', 'Closed'];

export default function App() {
  const [tab, setTab] = useState('candidates');
  const [role, setRole] = useState('Recruiter');
  const [geminiKey, setGeminiKey] = useState('');
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState(false);

  const [jobs, setJobs] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const [stageFilter, setStageFilter] = useState('All');
  const [jobFilter, setJobFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [banner, setBanner] = useState(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content:
        'Hi! Ask me about live candidates (e.g. "Who can join soon?"), uploaded policies, or propose a safe update. I always cite my sources and never modify records without your approval.',
      citations: [],
      pendingActions: [],
      toolCalls: [],
    },
  ]);

  const ctx = { role, geminiKey };

  const notify = (type, text) => {
    setBanner({ type, text });
  };

  const loadAll = useCallback(async () => {
    try {
      const [healthRes, jobsRes, candRes, docsRes, logsRes] = await Promise.all([
        api.health(),
        api.getJobs(ctx),
        api.getCandidates({ stage: stageFilter, job_id: jobFilter, search: searchQuery }, ctx),
        api.getDocuments(ctx),
        api.getAuditLogs(ctx),
      ]);
      setServerGeminiConfigured(Boolean(healthRes.geminiConfigured));
      setJobs(jobsRes.jobs || []);
      setCandidates(candRes.candidates || []);
      setDocuments(docsRes.documents || []);
      setAuditLogs(logsRes.logs || []);
    } catch (err) {
      notify('error', err.message);
    }
  }, [role, stageFilter, jobFilter, searchQuery]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateCandidate = async (form) => {
    try {
      await api.createCandidate(form, ctx);
      notify('success', `Added candidate "${form.name}".`);
      await loadAll();
      return true;
    } catch (err) {
      notify('error', err.message);
      return false;
    }
  };

  const handleUpdateCandidate = async (id, patch) => {
    try {
      await api.updateCandidate(id, patch, ctx);
      notify('success', 'Candidate updated.');
      await loadAll();
      return true;
    } catch (err) {
      notify('error', err.message);
      return false;
    }
  };

  const handleDeleteCandidate = async (id) => {
    try {
      await api.deleteCandidate(id, ctx);
      notify('success', `Deleted candidate #${id}.`);
      await loadAll();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleCreateJob = async (form) => {
    try {
      await api.createJob(form, ctx);
      notify('success', `Created job "${form.title}".`);
      await loadAll();
      return true;
    } catch (err) {
      notify('error', err.message);
      return false;
    }
  };

  const handleUpdateJob = async (id, patch) => {
    try {
      await api.updateJob(id, patch, ctx);
      notify('success', 'Job status updated.');
      await loadAll();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleChatSend = async (text) => {
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setChatLoading(true);
    try {
      const res = await api.chat(text, history, ctx);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.reply + (res.warning ? `\n\n(${res.warning})` : ''),
          citations: res.citations || [],
          pendingActions: res.pendingActions || [],
          toolCalls: res.toolCalls || [],
          mode: res.mode,
        },
      ]);
      await loadAll();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `Error: ${err.message}` },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const updateActionStatusInMessages = (updatedAction) => {
    setMessages((prev) =>
      prev.map((msg) => ({
        ...msg,
        pendingActions: msg.pendingActions?.map((act) =>
          act.id === updatedAction.id ? updatedAction : act
        ),
      }))
    );
  };

  const handleConfirmAction = async (actionId) => {
    try {
      const res = await api.confirmAction(actionId, ctx);
      updateActionStatusInMessages(res.action);
      notify('success', res.message);
      await loadAll();
    } catch (err) {
      notify('error', err.message);
      await loadAll();
    }
  };

  const handleRejectAction = async (actionId) => {
    try {
      const res = await api.rejectAction(actionId, ctx);
      updateActionStatusInMessages(res.action);
      notify('info', res.message);
      await loadAll();
    } catch (err) {
      notify('error', err.message);
    }
  };

  return (
    <div>
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Briefcase size={18} />
          </div>
          <div>
            <h1>HireFlow</h1>
            <span>Grounded Recruitment CRM + AI Copilot</span>
          </div>
        </div>

        <div className="topbar-controls">
          <div className="control-group" title="Server enforces permissions for every API & AI action">
            <Shield size={14} color="var(--primary)" />
            <label htmlFor="role-select">Active Role:</label>
            <select
              id="role-select"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="Viewer">Viewer (Read-only)</option>
              <option value="Recruiter">Recruiter</option>
              <option value="Hiring Manager">Hiring Manager</option>
            </select>
          </div>

          <div className="control-group" title="Optional: override server GEMINI_API_KEY for this session">
            <KeyRound size={14} color="var(--text-muted)" />
            <input
              type="password"
              placeholder={
                serverGeminiConfigured ? 'Gemini key set on server' : 'Optional Gemini API Key (or fallback)'
              }
              value={geminiKey}
              onChange={(e) => setGeminiKey(e.target.value)}
              style={{ width: 215 }}
            />
          </div>
        </div>
      </header>

      <main className="layout">
        <section>
          <div className="tabs">
            <button
              className={`tab-btn ${tab === 'candidates' ? 'active' : ''}`}
              onClick={() => setTab('candidates')}
            >
              <Users size={15} /> Candidates ({candidates.length})
            </button>
            <button
              className={`tab-btn ${tab === 'jobs' ? 'active' : ''}`}
              onClick={() => setTab('jobs')}
            >
              <Briefcase size={15} /> Jobs ({jobs.length})
            </button>
            <button
              className={`tab-btn ${tab === 'csv' ? 'active' : ''}`}
              onClick={() => setTab('csv')}
            >
              <FileSpreadsheet size={15} /> Messy CSV Cleaner
            </button>
            <button
              className={`tab-btn ${tab === 'docs' ? 'active' : ''}`}
              onClick={() => setTab('docs')}
            >
              <FileText size={15} /> Policy Docs &amp; Audit ({documents.length})
            </button>
          </div>

          {banner && (
            <div className={`banner ${banner.type}`}>
              <span>{banner.text}</span>
              <button
                className="btn btn-sm"
                onClick={() => setBanner(null)}
              >
                Dismiss
              </button>
            </div>
          )}

          {tab === 'candidates' && (
            <CandidatesView
              candidates={candidates}
              jobs={jobs}
              stages={STAGES}
              stageFilter={stageFilter}
              setStageFilter={setStageFilter}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              jobFilter={jobFilter}
              setJobFilter={setJobFilter}
              onCreateCandidate={handleCreateCandidate}
              onUpdateCandidate={handleUpdateCandidate}
              onDeleteCandidate={handleDeleteCandidate}
              role={role}
            />
          )}

          {tab === 'jobs' && (
            <JobsView
              jobs={jobs}
              jobStatuses={JOB_STATUSES}
              onCreateJob={handleCreateJob}
              onUpdateJob={handleUpdateJob}
              role={role}
            />
          )}

          {tab === 'csv' && (
            <CsvImporterView
              onPreviewSample={() => api.importSampleCsv(true, ctx).catch((e) => notify('error', e.message))}
              onImportSample={async () => {
                try {
                  const res = await api.importSampleCsv(false, ctx);
                  await loadAll();
                  return res;
                } catch (err) {
                  notify('error', err.message);
                  return null;
                }
              }}
              onPreviewText={(csvText) =>
                api.importCsvText(csvText, true, ctx).catch((e) => notify('error', e.message))
              }
              onImportText={async (csvText) => {
                try {
                  const res = await api.importCsvText(csvText, false, ctx);
                  await loadAll();
                  return res;
                } catch (err) {
                  notify('error', err.message);
                  return null;
                }
              }}
              onImportFile={async (file, previewOnly) => {
                try {
                  const res = await api.importCsvFile(file, previewOnly, ctx);
                  if (!previewOnly) await loadAll();
                  return res;
                } catch (err) {
                  notify('error', err.message);
                  return null;
                }
              }}
            />
          )}

          {tab === 'docs' && (
            <DocsAndAuditView
              documents={documents}
              auditLogs={auditLogs}
              onUploadDocFile={async (file, title) => {
                try {
                  await api.uploadDocumentFile(file, title, ctx);
                  notify('success', `Indexed "${file.name}".`);
                  await loadAll();
                } catch (err) {
                  notify('error', err.message);
                }
              }}
              onUploadDocText={async (filename, title, content) => {
                try {
                  await api.uploadDocumentText(filename, title, content, ctx);
                  notify('success', `Indexed "${title}".`);
                  await loadAll();
                  return true;
                } catch (err) {
                  notify('error', err.message);
                  return false;
                }
              }}
              onSearchDocs={async (q) => {
                try {
                  const res = await api.searchDocuments(q, ctx);
                  return res.chunks;
                } catch (err) {
                  notify('error', err.message);
                  return [];
                }
              }}
            />
          )}
        </section>

        <CopilotPanel
          messages={messages}
          onSend={handleChatSend}
          onConfirmAction={handleConfirmAction}
          onRejectAction={handleRejectAction}
          loading={chatLoading}
          role={role}
        />
      </main>
    </div>
  );
}
