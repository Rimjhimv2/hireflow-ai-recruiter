import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase } from '../src/db.js';
import { seedIfEmpty } from '../src/seed.js';
import { createApp } from '../src/app.js';

function startTestServer() {
  const db = createDatabase(':memory:');
  seedIfEmpty(db);
  const app = createApp(db);
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        db,
        server,
        baseUrl: `http://127.0.0.1:${port}`,
      });
    });
  });
}

async function apiFetch(baseUrl, path, { method = 'GET', role = 'Recruiter', body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-user-role': role,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('CRUD, CSV import, RAG policy search, IDK grounding, and safe-action RBAC', async (t) => {
  const { server, baseUrl, db } = await startTestServer();
  t.after(() => {
    server.close();
    db.close();
  });

  // 1. Jobs & Candidates CRUD
  const jobsRes = await apiFetch(baseUrl, '/api/jobs');
  assert.equal(jobsRes.status, 200);
  assert.ok(jobsRes.data.jobs.length >= 3);

  // Recruiter cannot create jobs
  const deniedJob = await apiFetch(baseUrl, '/api/jobs', {
    method: 'POST',
    role: 'Recruiter',
    body: { title: 'Staff Engineer' },
  });
  assert.equal(deniedJob.status, 403);

  // Hiring Manager can create jobs
  const createdJob = await apiFetch(baseUrl, '/api/jobs', {
    method: 'POST',
    role: 'Hiring Manager',
    body: { title: 'Staff Engineer', department: 'Platform', location: 'Remote' },
  });
  assert.equal(createdJob.status, 201);
  assert.equal(createdJob.data.job.title, 'Staff Engineer');

  // 2. Sample messy CSV import
  const csvImport = await apiFetch(baseUrl, '/api/candidates/import-sample-csv', {
    method: 'POST',
    role: 'Recruiter',
    body: { previewOnly: false },
  });
  assert.equal(csvImport.status, 200);
  assert.equal(csvImport.data.importResult.inserted, 7);

  // 3. AI Chatbot: "Who can join soon?" cites live candidates & policy doc
  const joinSoon = await apiFetch(baseUrl, '/api/chat', {
    method: 'POST',
    role: 'Recruiter',
    body: { message: 'Who can join soon?' },
  });
  assert.equal(joinSoon.status, 200);
  assert.match(joinSoon.data.reply, /Priya Sharma/);
  assert.match(joinSoon.data.reply, /\[Candidate:/);
  assert.match(joinSoon.data.reply, /\[Doc: hiring_policy\.md/);

  // 4. AI Chatbot: policy lookup
  const policyChat = await apiFetch(baseUrl, '/api/chat', {
    method: 'POST',
    role: 'Recruiter',
    body: { message: 'What is our referral bonus policy?' },
  });
  assert.equal(policyChat.status, 200);
  assert.match(policyChat.data.reply, /1,500/);
  assert.match(policyChat.data.reply, /hiring_policy\.md/);

  // 5. AI Chatbot: "I don't know" when info is absent
  const idkChat = await apiFetch(baseUrl, '/api/chat', {
    method: 'POST',
    role: 'Recruiter',
    body: { message: "What is the CEO's favorite coffee?" },
  });
  assert.equal(idkChat.status, 200);
  assert.match(idkChat.data.reply, /I don't know/i);

  // 6. Safe Actions: agent proposes, DB does NOT change until user confirms
  const proposeScreening = await apiFetch(baseUrl, '/api/chat', {
    method: 'POST',
    role: 'Recruiter',
    body: { message: 'Move Aarav Patel to Screening' },
  });
  assert.equal(proposeScreening.status, 200);
  assert.equal(proposeScreening.data.pendingActions.length, 1);
  const screeningAction = proposeScreening.data.pendingActions[0];
  assert.equal(screeningAction.status, 'pending');

  // Verify Aarav Patel is STILL in Interview before confirm!
  const beforeConfirm = await apiFetch(baseUrl, '/api/candidates?search=Aarav');
  assert.equal(beforeConfirm.data.candidates[0].stage, 'Interview');

  // Viewer cannot confirm someone else's pending action
  const viewerConfirm = await apiFetch(baseUrl, `/api/actions/${screeningAction.id}/confirm`, {
    method: 'POST',
    role: 'Viewer',
  });
  assert.equal(viewerConfirm.status, 403);

  // Wait: because Viewer confirm marked it denied? Let's propose a fresh one and have Recruiter confirm it!
  const proposeAgain = await apiFetch(baseUrl, '/api/chat', {
    method: 'POST',
    role: 'Recruiter',
    body: { message: 'Move Aarav Patel to Screening' },
  });
  const validActionId = proposeAgain.data.pendingActions[0].id;
  const recruiterConfirm = await apiFetch(baseUrl, `/api/actions/${validActionId}/confirm`, {
    method: 'POST',
    role: 'Recruiter',
  });
  assert.equal(recruiterConfirm.status, 200);

  const afterConfirm = await apiFetch(baseUrl, '/api/candidates?search=Aarav');
  assert.equal(afterConfirm.data.candidates[0].stage, 'Screening');

  // 7. Server-enforced RBAC: Recruiter CANNOT propose moving a candidate to Offer
  const recruiterOffer = await apiFetch(baseUrl, '/api/chat', {
    method: 'POST',
    role: 'Recruiter',
    body: { message: 'Move Aarav Patel to Offer' },
  });
  assert.equal(recruiterOffer.status, 200);
  assert.equal(recruiterOffer.data.pendingActions[0].status, 'denied');

  // Hiring Manager CAN propose and confirm moving Aarav Patel to Offer
  const hmOffer = await apiFetch(baseUrl, '/api/chat', {
    method: 'POST',
    role: 'Hiring Manager',
    body: { message: 'Move Aarav Patel to Offer' },
  });
  assert.equal(hmOffer.data.pendingActions[0].status, 'pending');
  const hmConfirm = await apiFetch(baseUrl, `/api/actions/${hmOffer.data.pendingActions[0].id}/confirm`, {
    method: 'POST',
    role: 'Hiring Manager',
  });
  assert.equal(hmConfirm.status, 200);
  const finalAarav = await apiFetch(baseUrl, '/api/candidates?search=Aarav');
  assert.equal(finalAarav.data.candidates[0].stage, 'Offer');
});
