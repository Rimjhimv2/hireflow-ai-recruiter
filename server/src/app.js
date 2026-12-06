import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLE_PERMISSIONS, VALID_JOB_STATUSES, VALID_STAGES, normalizeRole } from './constants.js';
import { cleanCandidateCsv, cleanEmail, cleanName, cleanPhone, cleanSkills, normalizeDate, parseNoticePeriodDays } from './csvCleaner.js';
import { indexDocument, searchDocuments } from './rag.js';
import { executePendingAction, rejectPendingAction } from './permissions.js';
import { runAgent } from './agent.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

export function createApp(db) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  const getRole = (req) => normalizeRole(req.headers['x-user-role'] || req.body?.role);

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    });
  });

  app.get('/api/roles', (req, res) => {
    res.json({ roles: ROLE_PERMISSIONS, stages: VALID_STAGES, jobStatuses: VALID_JOB_STATUSES });
  });

  // --- JOBS CRUD ---
  app.get('/api/jobs', (req, res) => {
    const jobs = db
      .prepare(
        `SELECT j.*, COUNT(c.id) AS candidate_count
         FROM jobs j
         LEFT JOIN candidates c ON c.job_id = j.id
         GROUP BY j.id
         ORDER BY j.id DESC`
      )
      .all();
    res.json({ jobs });
  });

  app.post('/api/jobs', (req, res) => {
    const role = getRole(req);
    if (!ROLE_PERMISSIONS[role].canCreateJob) {
      return res.status(403).json({ error: `Role "${role}" is not allowed to create jobs.` });
    }
    const title = String(req.body?.title || '').trim();
    const department = String(req.body?.department || 'Engineering').trim();
    const location = String(req.body?.location || 'Remote').trim();
    const status = VALID_JOB_STATUSES.includes(req.body?.status) ? req.body.status : 'Open';
    const description = String(req.body?.description || '').trim();

    if (!title) {
      return res.status(400).json({ error: 'Job title is required.' });
    }

    const result = db
      .prepare('INSERT INTO jobs (title, department, location, status, description) VALUES (?, ?, ?, ?, ?)')
      .run(title, department, location, status, description);
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(Number(result.lastInsertRowid));
    db.prepare('INSERT INTO audit_logs (actor_role, action, target, details) VALUES (?, ?, ?, ?)').run(
      role,
      'CREATE_JOB',
      `${job.title} (#${job.id})`,
      `Department: ${job.department}`
    );
    res.status(201).json({ job });
  });

  app.patch('/api/jobs/:id', (req, res) => {
    const role = getRole(req);
    if (!ROLE_PERMISSIONS[role].canCreateJob) {
      return res.status(403).json({ error: `Role "${role}" is not allowed to update jobs.` });
    }
    const existing = db.prepare('SELECT * FROM jobs WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Job not found.' });

    const title = req.body?.title !== undefined ? String(req.body.title).trim() : existing.title;
    const department = req.body?.department !== undefined ? String(req.body.department).trim() : existing.department;
    const location = req.body?.location !== undefined ? String(req.body.location).trim() : existing.location;
    const status = VALID_JOB_STATUSES.includes(req.body?.status) ? req.body.status : existing.status;
    const description = req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;

    db.prepare('UPDATE jobs SET title = ?, department = ?, location = ?, status = ?, description = ? WHERE id = ?').run(
      title,
      department,
      location,
      status,
      description,
      existing.id
    );
    const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(existing.id);
    res.json({ job });
  });

  // --- CANDIDATES CRUD ---
  app.get('/api/candidates', (req, res) => {
    const { stage, job_id, search } = req.query;
    const clauses = [];
    const params = [];
    if (stage && stage !== 'All') {
      clauses.push('c.stage = ?');
      params.push(stage);
    }
    if (job_id) {
      clauses.push('c.job_id = ?');
      params.push(Number(job_id));
    }
    if (search) {
      const q = `%${String(search).trim().toLowerCase()}%`;
      clauses.push('(LOWER(c.name) LIKE ? OR LOWER(c.email) LIKE ? OR LOWER(c.skills) LIKE ? OR LOWER(c.notes) LIKE ?)');
      params.push(q, q, q, q);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const candidates = db
      .prepare(
        `SELECT c.*, j.title AS job_title
         FROM candidates c
         LEFT JOIN jobs j ON j.id = c.job_id
         ${where}
         ORDER BY c.updated_at DESC, c.id DESC`
      )
      .all(...params);
    res.json({ candidates });
  });

  app.post('/api/candidates', (req, res) => {
    const role = getRole(req);
    if (!ROLE_PERMISSIONS[role].canUpdateCandidateStage) {
      return res.status(403).json({ error: `Role "${role}" cannot create candidates.` });
    }
    const name = cleanName(req.body?.name);
    const email = cleanEmail(req.body?.email);
    if (!name || !email) {
      return res.status(400).json({ error: 'Valid candidate name and email are required.' });
    }
    const stage = VALID_STAGES.includes(req.body?.stage) ? req.body.stage : 'Applied';
    if ((stage === 'Offer' || stage === 'Hired') && !ROLE_PERMISSIONS[role].canApproveOfferOrHire) {
      return res.status(403).json({ error: `Only Hiring Manager can create a candidate in "${stage}" stage.` });
    }

    const existing = db.prepare('SELECT id FROM candidates WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: `Candidate with email "${email}" already exists.` });
    }

    const noticeDays =
      req.body?.notice_period_days !== undefined && req.body?.notice_period_days !== ''
        ? parseNoticePeriodDays(String(req.body.notice_period_days))
        : null;
    const earliestJoin = normalizeDate(req.body?.earliest_join_date || '', noticeDays);

    const result = db
      .prepare(
        `INSERT INTO candidates
         (name, email, phone, job_id, stage, notice_period_days, earliest_join_date, expected_salary, skills, source, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name,
        email,
        cleanPhone(req.body?.phone || ''),
        req.body?.job_id ? Number(req.body.job_id) : null,
        stage,
        noticeDays,
        earliestJoin,
        String(req.body?.expected_salary || '').trim(),
        cleanSkills(req.body?.skills || ''),
        String(req.body?.source || 'Manual').trim(),
        String(req.body?.notes || '').trim()
      );
    const candidate = db
      .prepare('SELECT c.*, j.title AS job_title FROM candidates c LEFT JOIN jobs j ON j.id = c.job_id WHERE c.id = ?')
      .get(Number(result.lastInsertRowid));
    res.status(201).json({ candidate });
  });

  app.patch('/api/candidates/:id', (req, res) => {
    const role = getRole(req);
    const perms = ROLE_PERMISSIONS[role];
    const existing = db.prepare('SELECT * FROM candidates WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Candidate not found.' });

    const nextStage = req.body?.stage ?? existing.stage;
    if (!VALID_STAGES.includes(nextStage)) {
      return res.status(400).json({ error: `Invalid stage "${nextStage}".` });
    }
    if (nextStage !== existing.stage) {
      if (!perms.canUpdateCandidateStage) {
        return res.status(403).json({ error: `Role "${role}" cannot change candidate stages.` });
      }
      if ((nextStage === 'Offer' || nextStage === 'Hired') && !perms.canApproveOfferOrHire) {
        return res.status(403).json({ error: `Only Hiring Manager can move a candidate to "${nextStage}".` });
      }
    }

    if (req.body?.notes !== undefined && req.body.notes !== existing.notes && !perms.canUpdateCandidateNotes) {
      return res.status(403).json({ error: `Role "${role}" cannot edit candidate notes.` });
    }

    const name = req.body?.name !== undefined ? cleanName(req.body.name) || existing.name : existing.name;
    const phone = req.body?.phone !== undefined ? cleanPhone(req.body.phone) : existing.phone;
    const jobId = req.body?.job_id !== undefined ? (req.body.job_id ? Number(req.body.job_id) : null) : existing.job_id;
    const noticeDays =
      req.body?.notice_period_days !== undefined
        ? req.body.notice_period_days === null || req.body.notice_period_days === ''
          ? null
          : Number(req.body.notice_period_days)
        : existing.notice_period_days;
    const earliestJoin =
      req.body?.earliest_join_date !== undefined
        ? normalizeDate(req.body.earliest_join_date, noticeDays)
        : existing.earliest_join_date;
    const expectedSalary =
      req.body?.expected_salary !== undefined ? String(req.body.expected_salary).trim() : existing.expected_salary;
    const skills = req.body?.skills !== undefined ? cleanSkills(req.body.skills) : existing.skills;
    const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() : existing.notes;

    db.prepare(
      `UPDATE candidates
       SET name = ?, phone = ?, job_id = ?, stage = ?, notice_period_days = ?, earliest_join_date = ?,
           expected_salary = ?, skills = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(name, phone, jobId, nextStage, noticeDays, earliestJoin, expectedSalary, skills, notes, existing.id);

    const candidate = db
      .prepare('SELECT c.*, j.title AS job_title FROM candidates c LEFT JOIN jobs j ON j.id = c.job_id WHERE c.id = ?')
      .get(existing.id);

    if (nextStage !== existing.stage) {
      db.prepare('INSERT INTO audit_logs (actor_role, action, target, details) VALUES (?, ?, ?, ?)').run(
        role,
        'STAGE_CHANGE',
        `${candidate.name} (#${candidate.id})`,
        `${existing.stage} -> ${nextStage}`
      );
    }

    res.json({ candidate });
  });

  app.delete('/api/candidates/:id', (req, res) => {
    const role = getRole(req);
    if (!ROLE_PERMISSIONS[role].canApproveOfferOrHire) {
      return res.status(403).json({ error: `Only Hiring Manager can delete candidates (current role: "${role}").` });
    }
    const existing = db.prepare('SELECT * FROM candidates WHERE id = ?').get(Number(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Candidate not found.' });
    db.prepare('DELETE FROM candidates WHERE id = ?').run(existing.id);
    res.json({ deleted: true, id: existing.id });
  });

  // --- MESSY CSV PREVIEW & CLEAN IMPORT ---
  function importCleanedCsv(csvText, role) {
    const report = cleanCandidateCsv(csvText);
    let inserted = 0;
    let updated = 0;

    const findJobByTitle = db.prepare('SELECT id FROM jobs WHERE LOWER(title) = LOWER(?) LIMIT 1');
    const insertJob = db.prepare(
      'INSERT INTO jobs (title, department, location, status, description) VALUES (?, ?, ?, ?, ?)'
    );
    const findCandidateByEmail = db.prepare('SELECT * FROM candidates WHERE email = ?');
    const insertCandidate = db.prepare(
      `INSERT INTO candidates
       (name, email, phone, job_id, stage, notice_period_days, earliest_join_date, expected_salary, skills, source, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const updateCandidate = db.prepare(
      `UPDATE candidates
       SET name = ?, phone = COALESCE(NULLIF(?, ''), phone), job_id = COALESCE(?, job_id), stage = ?,
           notice_period_days = COALESCE(?, notice_period_days), earliest_join_date = COALESCE(?, earliest_join_date),
           expected_salary = COALESCE(NULLIF(?, ''), expected_salary), skills = COALESCE(NULLIF(?, ''), skills),
           notes = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    );

    for (const c of report.cleanedCandidates) {
      let jobRow = findJobByTitle.get(c.jobTitle);
      if (!jobRow) {
        const resJob = insertJob.run(c.jobTitle, 'General', 'Remote', 'Open', 'Created during CSV import.');
        jobRow = { id: Number(resJob.lastInsertRowid) };
      }
      const existing = findCandidateByEmail.get(c.email);
      if (existing) {
        const mergedNotes = [existing.notes, c.notes]
          .filter(Boolean)
          .filter((v, idx, arr) => arr.indexOf(v) === idx)
          .join(' | ');
        updateCandidate.run(
          c.name,
          c.phone,
          jobRow.id,
          c.stage,
          c.notice_period_days,
          c.earliest_join_date,
          c.expected_salary,
          c.skills,
          mergedNotes,
          existing.id
        );
        updated += 1;
      } else {
        insertCandidate.run(
          c.name,
          c.email,
          c.phone,
          jobRow.id,
          c.stage,
          c.notice_period_days,
          c.earliest_join_date,
          c.expected_salary,
          c.skills,
          'CSV Import',
          c.notes
        );
        inserted += 1;
      }
    }

    db.prepare('INSERT INTO audit_logs (actor_role, action, target, details) VALUES (?, ?, ?, ?)').run(
      role,
      'CSV_IMPORT',
      `${inserted} created, ${updated} merged`,
      `${report.summary.fieldsNormalized} fields normalized, ${report.summary.skipped} skipped`
    );

    return {
      ...report,
      importResult: { inserted, updated },
    };
  }

  app.post('/api/candidates/import-csv', upload.single('file'), (req, res) => {
    const role = getRole(req);
    if (!ROLE_PERMISSIONS[role].canImportCsv) {
      return res.status(403).json({ error: `Role "${role}" is not allowed to import CSV files.` });
    }
    const csvText = req.file ? req.file.buffer.toString('utf8') : req.body?.csvText;
    if (!csvText || !String(csvText).trim()) {
      return res.status(400).json({ error: 'Provide a CSV file or csvText payload.' });
    }
    if (req.body?.previewOnly === 'true' || req.body?.previewOnly === true) {
      return res.json(cleanCandidateCsv(csvText));
    }
    const result = importCleanedCsv(csvText, role);
    res.json(result);
  });

  app.post('/api/candidates/import-sample-csv', (req, res) => {
    const role = getRole(req);
    if (!ROLE_PERMISSIONS[role].canImportCsv) {
      return res.status(403).json({ error: `Role "${role}" is not allowed to import CSV files.` });
    }
    const samplePath = path.resolve(__dirname, '../../sample-data/messy_candidates.csv');
    if (!fs.existsSync(samplePath)) {
      return res.status(404).json({ error: 'Sample messy CSV not found.' });
    }
    const csvText = fs.readFileSync(samplePath, 'utf8');
    if (req.body?.previewOnly) {
      return res.json({ rawCsv: csvText, ...cleanCandidateCsv(csvText) });
    }
    const result = importCleanedCsv(csvText, role);
    res.json({ rawCsv: csvText, ...result });
  });

  // --- POLICY DOCUMENTS & RAG ---
  app.get('/api/documents', (req, res) => {
    const docs = db
      .prepare(
        `SELECT d.id, d.filename, d.title, d.uploaded_at, d.content, COUNT(dc.id) AS chunk_count
         FROM documents d
         LEFT JOIN document_chunks dc ON dc.document_id = d.id
         GROUP BY d.id
         ORDER BY d.id DESC`
      )
      .all();
    res.json({ documents: docs });
  });

  app.post('/api/documents', upload.single('file'), (req, res) => {
    const role = getRole(req);
    if (!ROLE_PERMISSIONS[role].canUploadDocs) {
      return res.status(403).json({ error: `Role "${role}" is not allowed to upload documents.` });
    }
    const content = req.file ? req.file.buffer.toString('utf8') : req.body?.content;
    const filename = req.file ? req.file.originalname : req.body?.filename || 'policy.md';
    const title = req.body?.title || filename.replace(/\.[^.]+$/, '');

    if (!content || !String(content).trim()) {
      return res.status(400).json({ error: 'Document content is empty.' });
    }
    const doc = indexDocument(db, { filename, title, content: String(content) });
    db.prepare('INSERT INTO audit_logs (actor_role, action, target, details) VALUES (?, ?, ?, ?)').run(
      role,
      'UPLOAD_DOC',
      doc.filename,
      `Indexed ${doc.chunkCount} chunks`
    );
    res.status(201).json({ document: doc });
  });

  app.get('/api/documents/search', (req, res) => {
    const query = String(req.query.q || '').trim();
    if (!query) return res.json({ chunks: [] });
    res.json({ chunks: searchDocuments(db, query, 5) });
  });

  // --- AI CHATBOT & SAFE ACTIONS ---
  app.post('/api/chat', async (req, res) => {
    const role = getRole(req);
    const message = String(req.body?.message || '').trim();
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    const apiKeyOverride = req.headers['x-gemini-api-key'] ? String(req.headers['x-gemini-api-key']) : '';

    if (!message) {
      return res.status(400).json({ error: 'Message is required.' });
    }

    const result = await runAgent({
      db,
      roleInput: role,
      message,
      history,
      apiKeyOverride,
    });
    res.json({ ...result, role });
  });

  app.get('/api/actions', (req, res) => {
    const rows = db.prepare('SELECT * FROM pending_actions ORDER BY created_at DESC LIMIT 30').all();
    res.json({
      actions: rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) })),
    });
  });

  app.post('/api/actions/:id/confirm', (req, res) => {
    const role = getRole(req);
    const outcome = executePendingAction(db, req.params.id, role);
    if (!outcome.ok) {
      return res.status(outcome.status || 400).json({ error: outcome.error, action: outcome.action });
    }
    res.json(outcome);
  });

  app.post('/api/actions/:id/reject', (req, res) => {
    const role = getRole(req);
    const outcome = rejectPendingAction(db, req.params.id, role);
    if (!outcome.ok) {
      return res.status(outcome.status || 400).json({ error: outcome.error, action: outcome.action });
    }
    res.json(outcome);
  });

  app.get('/api/audit-logs', (req, res) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 40').all();
    res.json({ logs });
  });

  // Serve built React frontend in production when client/dist exists
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  return app;
}
