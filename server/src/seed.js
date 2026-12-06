import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexDocument } from './rag.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function seedIfEmpty(db) {
  const jobCount = db.prepare('SELECT COUNT(*) AS count FROM jobs').get().count;
  if (jobCount === 0) {
    const insertJob = db.prepare(
      'INSERT INTO jobs (title, department, location, status, description) VALUES (?, ?, ?, ?, ?)'
    );
    const fullStack = insertJob.run(
      'Full Stack Intern',
      'Engineering',
      'Remote',
      'Open',
      'Build React + Node/Express CRUD features and AI tool integrations.'
    );
    const aiIntern = insertJob.run(
      'AI Engineer Intern',
      'AI Platform',
      'Hybrid - Bengaluru',
      'Open',
      'Work on RAG pipelines, tool calling, and evaluation harnesses.'
    );
    const backend = insertJob.run(
      'Backend Engineer',
      'Engineering',
      'Remote',
      'Open',
      'Design reliable REST APIs, data pipelines, and access controls.'
    );
    insertJob.run(
      'Product Designer',
      'Design',
      'Hybrid - Bengaluru',
      'Paused',
      'Craft clean workflows for recruiter productivity tools.'
    );

    const insertCandidate = db.prepare(
      `INSERT INTO candidates
       (name, email, phone, job_id, stage, notice_period_days, earliest_join_date, expected_salary, skills, source, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    insertCandidate.run(
      'Aarav Patel',
      'aarav.patel@example.com',
      '+91 9820112233',
      Number(fullStack.lastInsertRowid),
      'Interview',
      7,
      '2026-12-13',
      '25k/mo',
      'React, Node.js, Express, SQLite',
      'Referral',
      'Completed coding screen; clean REST API structure.'
    );
    insertCandidate.run(
      'Meera Krishnan',
      'meera.krishnan@example.com',
      '+91 9845098765',
      Number(aiIntern.lastInsertRowid),
      'Screening',
      0,
      '2026-12-08',
      '30k/mo',
      'Python, Gemini API, RAG, TypeScript',
      'Manual',
      'Immediate joiner; built grounded Q&A prototype.'
    );
    insertCandidate.run(
      'Siddharth Rao',
      'siddharth.rao@example.com',
      '+91 9900112244',
      Number(backend.lastInsertRowid),
      'Applied',
      45,
      '2027-01-20',
      '16 LPA',
      'Node.js, PostgreSQL, Docker',
      'LinkedIn',
      'Strong distributed systems background.'
    );
  }

  const docCount = db.prepare('SELECT COUNT(*) AS count FROM documents').get().count;
  if (docCount === 0) {
    const samplePolicyPath = path.resolve(__dirname, '../../sample-data/hiring_policy.md');
    if (fs.existsSync(samplePolicyPath)) {
      const content = fs.readFileSync(samplePolicyPath, 'utf8');
      indexDocument(db, {
        filename: 'hiring_policy.md',
        title: 'HireFlow Recruiting & Hiring Policy (2026)',
        content,
      });
    }
  }
}
