import { GoogleGenAI, createPartFromFunctionResponse } from '@google/genai';
import { searchDocuments } from './rag.js';
import { proposePendingAction } from './permissions.js';
import { VALID_STAGES, normalizeRole } from './constants.js';

const TOOL_DECLARATIONS = [
  {
    name: 'search_candidates',
    description:
      'Search live candidate records in SQLite by hiring stage, maximum notice period in days (e.g. 15 for "who can join soon?"), job title, or skill/name/notes keyword.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        stage: {
          type: 'string',
          description: `Optional stage filter (${VALID_STAGES.join(', ')})`,
        },
        max_notice_days: {
          type: 'number',
          description: 'Optional max notice period in days (e.g. 15 or 7 or 0 for immediate joiners).',
        },
        skill_or_query: {
          type: 'string',
          description: 'Optional keyword to match candidate name, email, skills, or notes.',
        },
        job_title: {
          type: 'string',
          description: 'Optional job title filter.',
        },
      },
    },
  },
  {
    name: 'get_jobs',
    description: 'Read live job requisitions and candidate pipeline counts from SQLite.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Optional status filter: Open, Paused, or Closed.',
        },
        query: {
          type: 'string',
          description: 'Optional keyword to match job title, department, or location.',
        },
      },
    },
  },
  {
    name: 'search_policy_docs',
    description:
      'Search uploaded recruiting/hiring policy documents for rules on notice periods, referral bonuses, hiring stages, relocation, or privacy.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query describing the policy or question.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'propose_action',
    description:
      'Propose a safe state-changing action (never executes immediately; creates a pending approval card and checks server permissions).',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        action_type: {
          type: 'string',
          enum: [
            'update_candidate_stage',
            'update_candidate_notes',
            'update_candidate_notice_period',
            'create_job',
          ],
        },
        candidate_id: {
          type: 'number',
          description: 'Target candidate ID for candidate update actions.',
        },
        stage: {
          type: 'string',
          description: `Target stage for update_candidate_stage (${VALID_STAGES.join(', ')})`,
        },
        notes: {
          type: 'string',
          description: 'Note text for update_candidate_notes.',
        },
        append: {
          type: 'boolean',
          description: 'Whether to append to existing notes (true) or replace them (false).',
        },
        notice_period_days: {
          type: 'number',
          description: 'Updated notice period in days.',
        },
        title: {
          type: 'string',
          description: 'Job title for create_job.',
        },
        department: {
          type: 'string',
          description: 'Department for create_job.',
        },
        location: {
          type: 'string',
          description: 'Location for create_job.',
        },
        description: {
          type: 'string',
          description: 'Description for create_job.',
        },
        summary: {
          type: 'string',
          description: 'Clear 1-sentence description of the proposed change for human approval.',
        },
      },
      required: ['action_type', 'summary'],
    },
  },
];

function executeTool(db, role, name, args = {}, context = { citations: [], pendingActions: [], toolCalls: [] }) {
  let result;

  if (name === 'search_candidates') {
    const clauses = [];
    const params = [];

    if (args.stage) {
      clauses.push('LOWER(c.stage) = LOWER(?)');
      params.push(String(args.stage).trim());
    }
    if (args.max_notice_days !== undefined && args.max_notice_days !== null) {
      clauses.push('c.notice_period_days IS NOT NULL AND c.notice_period_days <= ?');
      params.push(Number(args.max_notice_days));
    }
    if (args.job_title) {
      clauses.push('LOWER(COALESCE(j.title, "")) LIKE ?');
      params.push(`%${String(args.job_title).trim().toLowerCase()}%`);
    }
    if (args.skill_or_query) {
      const q = `%${String(args.skill_or_query).trim().toLowerCase()}%`;
      clauses.push(
        '(LOWER(c.name) LIKE ? OR LOWER(c.email) LIKE ? OR LOWER(c.skills) LIKE ? OR LOWER(c.notes) LIKE ?)'
      );
      params.push(q, q, q, q);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT c.id, c.name, c.email, c.phone, c.stage, c.notice_period_days,
                c.earliest_join_date, c.expected_salary, c.skills, c.source, c.notes,
                j.id AS job_id, j.title AS job_title
         FROM candidates c
         LEFT JOIN jobs j ON j.id = c.job_id
         ${where}
         ORDER BY COALESCE(c.notice_period_days, 999) ASC, c.id ASC`
      )
      .all(...params);

    const candidates = rows.map((r) => {
      const citation = `[Candidate: ${r.name} #${r.id}]`;
      context.citations.push({
        type: 'candidate',
        id: r.id,
        label: citation,
        detail: `${r.stage}${r.notice_period_days !== null ? ` • ${r.notice_period_days}d notice` : ''}`,
      });
      return { ...r, citation };
    });

    result = { count: candidates.length, candidates };
  } else if (name === 'get_jobs') {
    const clauses = [];
    const params = [];
    if (args.status) {
      clauses.push('LOWER(j.status) = LOWER(?)');
      params.push(String(args.status).trim());
    }
    if (args.query) {
      const q = `%${String(args.query).trim().toLowerCase()}%`;
      clauses.push('(LOWER(j.title) LIKE ? OR LOWER(j.department) LIKE ? OR LOWER(j.location) LIKE ?)');
      params.push(q, q, q);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT j.*, COUNT(c.id) AS candidate_count
         FROM jobs j
         LEFT JOIN candidates c ON c.job_id = j.id
         ${where}
         GROUP BY j.id
         ORDER BY j.id ASC`
      )
      .all(...params);

    const jobs = rows.map((j) => {
      const citation = `[Job: ${j.title} #${j.id}]`;
      context.citations.push({
        type: 'job',
        id: j.id,
        label: citation,
        detail: `${j.status} • ${j.department} • ${j.candidate_count} candidates`,
      });
      return { ...j, citation };
    });
    result = { count: jobs.length, jobs };
  } else if (name === 'search_policy_docs') {
    const matches = searchDocuments(db, args.query || '', 4);
    matches.forEach((m) => {
      context.citations.push({
        type: 'document',
        id: m.id,
        label: m.citation,
        detail: m.content.slice(0, 140) + (m.content.length > 140 ? '...' : ''),
      });
    });
    result = {
      count: matches.length,
      chunks: matches.map((m) => ({
        citation: m.citation,
        filename: m.filename,
        heading: m.heading,
        content: m.content,
        score: m.score,
      })),
    };
  } else if (name === 'propose_action') {
    const actionType = args.action_type;
    let candidateId = args.candidate_id ? Number(args.candidate_id) : null;
    if (!candidateId && args.candidate_name) {
      const found = db
        .prepare('SELECT id FROM candidates WHERE LOWER(name) LIKE ? LIMIT 1')
        .get(`%${String(args.candidate_name).trim().toLowerCase()}%`);
      if (found) candidateId = found.id;
    }

    const payload =
      actionType === 'create_job'
        ? {
            title: args.title || 'Untitled Role',
            department: args.department || 'Engineering',
            location: args.location || 'Remote',
            description: args.description || '',
          }
        : {
            candidate_id: candidateId,
            stage: args.stage,
            notes: args.notes,
            append: args.append ?? true,
            notice_period_days:
              args.notice_period_days !== undefined ? Number(args.notice_period_days) : undefined,
          };

    if (actionType !== 'create_job' && !candidateId) {
      result = {
        allowed: false,
        error: 'Could not identify the target candidate ID. Search candidates first before proposing an update.',
      };
    } else {
      const proposal = proposePendingAction(db, {
        role,
        actionType,
        payload,
        summary: args.summary || `${actionType} proposal`,
      });
      context.pendingActions.push(proposal.action);
      result = proposal;
    }
  } else {
    result = { error: `Unknown tool "${name}".` };
  }

  context.toolCalls.push({ tool: name, args, resultSummary: summarizeToolResult(name, result) });
  return result;
}

function summarizeToolResult(name, result) {
  if (name === 'search_candidates') return `Found ${result.count} candidate(s)`;
  if (name === 'get_jobs') return `Found ${result.count} job(s)`;
  if (name === 'search_policy_docs') return `Found ${result.count} policy chunk(s)`;
  if (name === 'propose_action') {
    return result.allowed
      ? `Proposed action #${result.action?.id?.slice(0, 8)} (awaiting approval)`
      : `Blocked: ${result.error}`;
  }
  return 'Done';
}

function dedupeCitations(citations) {
  const seen = new Set();
  return citations.filter((c) => {
    if (seen.has(c.label)) return false;
    seen.add(c.label);
    return true;
  });
}

function buildSystemInstruction(role) {
  return `You are HireFlow Copilot, a precise recruitment assistant.
Current user role: "${role}".

STRICT RULES:
1. Ground every factual claim ONLY in tool outputs (search_candidates, get_jobs, search_policy_docs). Never invent candidates, jobs, numbers, or policies.
2. Always include the exact source citation tags returned by the tools (for example: [Candidate: Priya Sharma #4], [Job: Full Stack Intern #1], or [Doc: hiring_policy.md | Section: "Referral Bonus Policy" | Chunk #3]).
3. If the live database and uploaded policy documents do NOT contain enough information to answer the question, respond clearly: "I don't know based on the current candidate data and uploaded documents."
4. You CANNOT directly edit data. If the user asks to move a candidate's stage, update notes, change notice period, or create a job, first look up the exact candidate_id via search_candidates (if needed), then call propose_action.
5. Never promise an action succeeded until the user confirms it in the UI. If propose_action returns allowed: false, explain the server permission restriction clearly.`;
}

async function runGeminiAgent({ db, role, message, history = [], apiKey, model }) {
  const ai = new GoogleGenAI({ apiKey });
  const contents = [];

  for (const turn of history.slice(-8)) {
    if (!turn?.content) continue;
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(turn.content) }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: message }] });

  const context = { citations: [], pendingActions: [], toolCalls: [] };
  let finalText = '';

  for (let step = 0; step < 6; step += 1) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: buildSystemInstruction(role),
        temperature: 0.1,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      },
    });

    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) {
      contents.push(modelContent);
    }

    const functionCalls = response.functionCalls;
    if (!functionCalls || functionCalls.length === 0) {
      finalText = response.text || '';
      break;
    }

    const responseParts = functionCalls.map((fc, idx) => {
      const toolResult = executeTool(db, role, fc.name, fc.args || {}, context);
      return createPartFromFunctionResponse(
        fc.id || `${fc.name}_${step}_${idx}`,
        fc.name,
        toolResult
      );
    });

    contents.push({ role: 'user', parts: responseParts });
  }

  return {
    reply:
      finalText.trim() ||
      "I don't know based on the current candidate data and uploaded documents.",
    citations: dedupeCitations(context.citations),
    pendingActions: context.pendingActions,
    toolCalls: context.toolCalls,
    mode: 'gemini',
    model,
  };
}

/**
 * Deterministic tool-calling fallback when GEMINI_API_KEY is not configured
 * (used for offline testing and out-of-the-box local demos).
 */
export function runFallbackAgent({ db, role, message }) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  const context = { citations: [], pendingActions: [], toolCalls: [] };

  // 1. Safe-action intent: stage move
  const moveMatch =
    lower.match(/(?:move|change|set|update|promote)\s+(.+?)\s+(?:to|stage\s+to|->)\s+(applied|screening|interview|offer|hired|rejected)/i);
  if (moveMatch) {
    const nameQuery = moveMatch[1].replace(/^(candidate|the candidate)\s+/i, '').trim();
    const targetStage =
      VALID_STAGES.find((s) => s.toLowerCase() === moveMatch[2].toLowerCase()) || 'Applied';
    const lookup = executeTool(db, role, 'search_candidates', { skill_or_query: nameQuery }, context);
    if (lookup.count === 0) {
      return {
        reply: `I couldn't find any candidate matching "${nameQuery}" in the live database, so I did not propose any change.`,
        citations: dedupeCitations(context.citations),
        pendingActions: context.pendingActions,
        toolCalls: context.toolCalls,
        mode: 'local-fallback',
      };
    }
    const candidate = lookup.candidates[0];
    const proposal = executeTool(
      db,
      role,
      'propose_action',
      {
        action_type: 'update_candidate_stage',
        candidate_id: candidate.id,
        stage: targetStage,
        summary: `Move ${candidate.name} from "${candidate.stage}" to "${targetStage}"`,
      },
      context
    );

    const reply = proposal.allowed
      ? `I've prepared a safe action to move **${candidate.name}** from **${candidate.stage}** to **${targetStage}** ${candidate.citation}. Please click **Approve & Apply** below to confirm — nothing has been changed yet.`
      : `Permission denied: ${proposal.error} ${candidate.citation}`;

    return {
      reply,
      citations: dedupeCitations(context.citations),
      pendingActions: context.pendingActions,
      toolCalls: context.toolCalls,
      mode: 'local-fallback',
    };
  }

  // 2. Safe-action intent: add note
  const noteMatch = text.match(/(?:add|append|save)\s+(?:a\s+)?note\s+(?:for|to)\s+(.+?)\s*:\s*(.+)$/i);
  if (noteMatch) {
    const nameQuery = noteMatch[1].trim();
    const noteText = noteMatch[2].trim();
    const lookup = executeTool(db, role, 'search_candidates', { skill_or_query: nameQuery }, context);
    if (lookup.count === 0) {
      return {
        reply: `I couldn't find any candidate matching "${nameQuery}".`,
        citations: [],
        pendingActions: [],
        toolCalls: context.toolCalls,
        mode: 'local-fallback',
      };
    }
    const candidate = lookup.candidates[0];
    const proposal = executeTool(
      db,
      role,
      'propose_action',
      {
        action_type: 'update_candidate_notes',
        candidate_id: candidate.id,
        notes: noteText,
        append: true,
        summary: `Append interview/recruiter note to ${candidate.name}: "${noteText}"`,
      },
      context
    );
    return {
      reply: proposal.allowed
        ? `I've proposed adding that note to **${candidate.name}** ${candidate.citation}. Approve below to save it.`
        : `Permission denied: ${proposal.error}`,
      citations: dedupeCitations(context.citations),
      pendingActions: context.pendingActions,
      toolCalls: context.toolCalls,
      mode: 'local-fallback',
    };
  }

  // 3. Safe-action intent: create job
  const createJobMatch = text.match(/create\s+(?:a\s+)?(?:new\s+)?job\s+(?:for\s+|titled\s+)?["']?([^"'\n]+?)["']?$/i);
  if (createJobMatch) {
    const title = createJobMatch[1].trim();
    const proposal = executeTool(
      db,
      role,
      'propose_action',
      {
        action_type: 'create_job',
        title,
        department: 'Engineering',
        location: 'Remote',
        summary: `Create new Open job requisition "${title}"`,
      },
      context
    );
    return {
      reply: proposal.allowed
        ? `I've proposed creating a new job requisition **"${title}"**. Please confirm below to publish it.`
        : `Permission denied: ${proposal.error}`,
      citations: dedupeCitations(context.citations),
      pendingActions: context.pendingActions,
      toolCalls: context.toolCalls,
      mode: 'local-fallback',
    };
  }

  // 4. "Who can join soon?" / immediate / notice period live query + policy check
  if (
    lower.includes('join soon') ||
    lower.includes('immediate') ||
    lower.includes('earliest') ||
    lower.includes('fast-track') ||
    lower.includes('fast track') ||
    (lower.includes('who') && lower.includes('available'))
  ) {
    const candidatesRes = executeTool(db, role, 'search_candidates', { max_notice_days: 15 }, context);
    const policyRes = executeTool(
      db,
      role,
      'search_policy_docs',
      { query: 'notice period fast-track joining' },
      context
    );

    if (candidatesRes.count === 0) {
      return {
        reply: "No candidates currently have a notice period of 15 days or less in the live database.",
        citations: dedupeCitations(context.citations),
        pendingActions: [],
        toolCalls: context.toolCalls,
        mode: 'local-fallback',
      };
    }

    const lines = candidatesRes.candidates.map(
      (c) =>
        `- **${c.name}** (${c.job_title || 'Unassigned'}, stage: ${c.stage}) — **${c.notice_period_days} days** notice, earliest join: ${c.earliest_join_date || 'N/A'} ${c.citation}`
    );
    const policyLine = policyRes.chunks[0]
      ? `\n\nPer company policy, candidates with ≤15 days notice qualify for Fast-Track Scheduling (Screening & Interview within 5 business days) ${policyRes.chunks[0].citation}.`
      : '';

    return {
      reply: `Here are the candidates who can join soon (notice period ≤ 15 days):\n${lines.join('\n')}${policyLine}`,
      citations: dedupeCitations(context.citations),
      pendingActions: [],
      toolCalls: context.toolCalls,
      mode: 'local-fallback',
    };
  }

  // 5. Jobs query
  if (lower.includes('open job') || lower.includes('open role') || lower.includes('what jobs') || lower.includes('vacancies')) {
    const jobsRes = executeTool(db, role, 'get_jobs', {}, context);
    if (jobsRes.count === 0) {
      return {
        reply: "I don't know based on the current candidate data and uploaded documents.",
        citations: [],
        pendingActions: [],
        toolCalls: context.toolCalls,
        mode: 'local-fallback',
      };
    }
    const lines = jobsRes.jobs.map(
      (j) => `- **${j.title}** (${j.status}) — ${j.department}, ${j.location} (${j.candidate_count} candidates) ${j.citation}`
    );
    return {
      reply: `Current job requisitions:\n${lines.join('\n')}`,
      citations: dedupeCitations(context.citations),
      pendingActions: [],
      toolCalls: context.toolCalls,
      mode: 'local-fallback',
    };
  }

  // 6. Search policy docs + candidate skill/name search
  const policyRes = executeTool(db, role, 'search_policy_docs', { query: text }, context);
  const allCandidates = db.prepare('SELECT name, skills, stage, notes FROM candidates').all();
  const matchedCandidateName = allCandidates.find((c) => lower.includes(c.name.toLowerCase()));
  const queryTokens = lower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !['who', 'what', 'when', 'where', 'which', 'how', 'the', 'can', 'has', 'have', 'with', 'about', 'for', 'does', 'are', 'policy', 'candidates', 'candidate', 'knows', 'know'].includes(w));

  const matchedSkillToken = queryTokens.find((tok) =>
    allCandidates.some(
      (c) => c.skills.toLowerCase().includes(tok) || c.notes.toLowerCase().includes(tok)
    )
  );

  let candidateRes = { count: 0, candidates: [] };
  if (matchedCandidateName) {
    candidateRes = executeTool(db, role, 'search_candidates', { skill_or_query: matchedCandidateName.name }, context);
  } else if (matchedSkillToken) {
    candidateRes = executeTool(db, role, 'search_candidates', { skill_or_query: matchedSkillToken }, context);
  } else if (lower.includes('all candidates') || lower.includes('list candidates') || lower.includes('show candidates')) {
    candidateRes = executeTool(db, role, 'search_candidates', {}, context);
  }

  const parts = [];
  if (candidateRes.count > 0) {
    const list = candidateRes.candidates
      .slice(0, 6)
      .map(
        (c) =>
          `- **${c.name}** (${c.stage}) — ${c.job_title || 'No job'}, skills: ${c.skills || 'N/A'}, notice: ${c.notice_period_days ?? 'N/A'}d ${c.citation}`
      )
      .join('\n');
    parts.push(`**From live candidate data:**\n${list}`);
  }
  if (policyRes.count > 0 && policyRes.chunks[0].score >= 2) {
    const top = policyRes.chunks[0];
    parts.push(`**From uploaded policy documents:**\n${top.content} ${top.citation}`);
  }

  if (parts.length === 0) {
    return {
      reply: "I don't know based on the current candidate data and uploaded documents.",
      citations: [],
      pendingActions: [],
      toolCalls: context.toolCalls,
      mode: 'local-fallback',
    };
  }

  return {
    reply: parts.join('\n\n'),
    citations: dedupeCitations(context.citations),
    pendingActions: context.pendingActions,
    toolCalls: context.toolCalls,
    mode: 'local-fallback',
  };
}

export async function runAgent({ db, roleInput, message, history = [], apiKeyOverride = '' }) {
  const role = normalizeRole(roleInput);
  const apiKey = (apiKeyOverride || process.env.GEMINI_API_KEY || '').trim();
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

  if (!apiKey) {
    return runFallbackAgent({ db, role, message });
  }

  try {
    return await runGeminiAgent({ db, role, message, history, apiKey, model });
  } catch (err) {
    const fallback = runFallbackAgent({ db, role, message });
    return {
      ...fallback,
      warning: `Gemini API call failed (${err.message}); used local grounded fallback.`,
    };
  }
}
