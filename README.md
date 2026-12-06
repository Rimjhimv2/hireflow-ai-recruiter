# HireFlow — Recruitment CRM & Grounded AI Copilot

A small, intentionally engineered recruitment app built with **Node.js + Express + SQLite (`node:sqlite`) + React (Vite)** and **Google Gemini (`@google/genai`)** tool calling.

It fixes messy recruiter spreadsheets with a deterministic CSV cleaner, manages Jobs and Candidates in SQLite, searches uploaded policy documents with exact section citations, and enforces human-in-the-loop approval plus server-side role permissions on every AI-proposed change.

---

## Core Features

1. **Jobs & Candidates CRUD**
   - Create, view, search, filter, and move candidates across hiring stages (`Applied → Screening → Interview → Offer → Hired / Rejected`).
   - Edit candidate notes, skills, and notice periods; manage job requisitions (`Open`, `Paused`, `Closed`).

2. **Intentional Messy CSV Cleaner (`server/src/csvCleaner.js`)**
   - Handles inconsistent column headers (`Candidate Name`, `E-mail`, `Current Stage`, `Notice Period`), extra whitespace/casing, varied phone formats, non-standard stages (`"phone screen"` → `Screening`, `"tech round"` → `Interview`, `"rejected - salary"` → `Rejected`), notice periods (`"immediate"` → `0`, `"2 weeks"` → `14`, `"1 month"` → `30`), mixed date formats (`DD/MM/YYYY` → `YYYY-MM-DD`), and missing names.
   - Deduplicates by normalized email (merging notes and keeping the latest stage), skips rows missing a valid email, and outputs a transparent normalization log before importing.
   - Includes a ready-to-load [`sample-data/messy_candidates.csv`](sample-data/messy_candidates.csv) file.

3. **AI Chatbot with Tool Calling, RAG & Citations (`server/src/agent.js`, `server/src/rag.js`)**
   - **Live Data Tools:** `search_candidates` and `get_jobs` query SQLite directly (e.g. `"Who can join soon?"` checks `notice_period_days <= 15`).
   - **Document RAG:** Uploaded `.md`/`.txt` policy files are split into heading-aware chunks in `document_chunks` and scored with transparent term-frequency + heading matching. Includes [`sample-data/hiring_policy.md`](sample-data/hiring_policy.md).
   - **Strict Grounding & Citations:** Every answer attaches exact citations (`[Candidate: Priya Sharma #4]`, `[Doc: hiring_policy.md | Section: "Referral Bonus Policy" | Chunk #3]`). When neither live data nor uploaded docs contain the answer, the assistant responds: *"I don't know based on the current candidate data and uploaded documents."*
   - **Offline Fallback Mode:** Uses real Google Gemini tool calling when `GEMINI_API_KEY` is provided (in `server/.env` or header `x-gemini-api-key`), and automatically falls back to a deterministic local tool-calling runner when no API key is configured.

4. **Safe Actions & Server-Enforced Permissions (`server/src/permissions.js`)**
   - The AI can **never** mutate SQLite directly. It calls `propose_action`, which creates a `pending_actions` row (`status = 'pending'`).
   - Nothing changes until the user explicitly clicks **Approve & Apply** (`POST /api/actions/:id/confirm`).
   - Every proposal, confirmation, and direct API call enforces role-based permissions on the server:
     - **Viewer:** Read-only. Cannot create/edit candidates, jobs, CSVs, docs, or confirm actions.
     - **Recruiter:** Can import CSVs, upload docs, edit notes/notice periods, and move candidates up to `Applied`, `Screening`, `Interview`, or `Rejected`. **Blocked** from moving candidates to `Offer` / `Hired` or creating jobs.
     - **Hiring Manager:** Full access, including `Offer` / `Hired` stage transitions, job creation, and candidate deletion.
   - All approved, rejected, and server-denied actions are recorded in `audit_logs`.

---

## Design Decisions (Plain Words)

- **Built-in `node:sqlite` instead of heavy ORMs or external DB daemons:** Node 24 ships `node:sqlite` natively, so the entire backend runs with zero native C++ compilation or Docker setup while still using real relational SQL tables with foreign keys.
- **Two-step `pending_actions` table instead of client-only confirmation:** Storing proposed changes on the server ensures the UI cannot bypass approval, and re-checking `x-user-role` on `/confirm` prevents privilege escalation even if a prompt tries to override permissions.
- **Heading-aware SQLite RAG instead of an external vector DB:** For recruiting policy docs (a few KB to a few MB), deterministic chunking + keyword/heading scoring is inspectable, fast, free, and returns exact section titles and chunk numbers.

---

## Project Structure

```text
hireflow/
├── client/                  # React + Vite frontend
│   └── src/
│       ├── App.jsx
│       ├── api.js
│       └── components/      # CandidatesView, JobsView, CsvImporterView, DocsAndAuditView, CopilotPanel
├── sample-data/
│   ├── hiring_policy.md     # Seeded recruiting policy doc
│   └── messy_candidates.csv # Deliberately messy spreadsheet for testing the cleaner
└── server/                  # Node.js + Express + SQLite API
    ├── src/
    │   ├── agent.js         # Gemini tool-calling loop + grounded local fallback
    │   ├── app.js           # Express REST routes
    │   ├── constants.js     # Valid stages & role permission matrix
    │   ├── csvCleaner.js    # CSV parser, normalizer, deduplicator
    │   ├── db.js            # SQLite schema
    │   ├── index.js         # Server entrypoint
    │   ├── permissions.js   # RBAC check + safe action lifecycle
    │   ├── rag.js           # Document chunker & search
    │   └── seed.js          # Initial jobs, candidates, and policy doc
    └── tests/               # node:test unit & integration suite
```

---

## Running Locally

### 1. Start the Backend API (port 4000)
```bash
cd server
cp .env.example .env   # optional: add your GEMINI_API_KEY
npm install
npm start
```

### 2. Start the React Frontend (port 5173)
```bash
cd client
npm install
npm run dev
```
Open `http://localhost:5173` in your browser (Vite proxies `/api/*` to `http://localhost:4000`).

### 3. Run Automated Tests
```bash
cd server
npm test
```

---

## Deploying as a Live Link (Render Free Tier)

The Express server automatically serves the built React app from `client/dist` in production, so both frontend and backend deploy together under one URL:

1. Push this repo to GitHub.
2. On [Render](https://render.com), click **New → Blueprint** (uses `render.yaml`) or **New → Web Service** and connect your GitHub repo.
3. Build Command: `npm run build` | Start Command: `npm start`
4. Optional Environment Variable: `GEMINI_API_KEY` (if omitted, the app runs using the deterministic grounded local fallback).

