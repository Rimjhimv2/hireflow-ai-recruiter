import crypto from 'node:crypto';
import { ROLE_PERMISSIONS, VALID_STAGES, normalizeRole } from './constants.js';

export function checkActionPermission(roleInput, actionType, payload = {}) {
  const role = normalizeRole(roleInput);
  const perms = ROLE_PERMISSIONS[role];

  if (!perms || !perms.allowedActionTypes.includes(actionType)) {
    return {
      allowed: false,
      role,
      reason: `Role "${role}" does not have permission to perform "${actionType}".`,
    };
  }

  if (actionType === 'update_candidate_stage') {
    const targetStage = payload.stage;
    if (!VALID_STAGES.includes(targetStage)) {
      return {
        allowed: false,
        role,
        reason: `Invalid hiring stage "${targetStage}". Valid stages: ${VALID_STAGES.join(', ')}.`,
      };
    }
    if ((targetStage === 'Offer' || targetStage === 'Hired') && !perms.canApproveOfferOrHire) {
      return {
        allowed: false,
        role,
        reason: `Only a Hiring Manager can move a candidate to "${targetStage}". Current role "${role}" cannot approve offers or hires.`,
      };
    }
  }

  return { allowed: true, role };
}

export function proposePendingAction(db, { role, actionType, payload, summary }) {
  const perm = checkActionPermission(role, actionType, payload);
  if (!perm.allowed) {
    const deniedId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO pending_actions (id, action_type, payload, summary, proposed_by_role, status, result, resolved_at)
       VALUES (?, ?, ?, ?, ?, 'denied', ?, CURRENT_TIMESTAMP)`
    ).run(deniedId, actionType, JSON.stringify(payload), summary, perm.role, perm.reason);

    db.prepare(
      'INSERT INTO audit_logs (actor_role, action, target, details) VALUES (?, ?, ?, ?)'
    ).run(perm.role, `DENIED:${actionType}`, summary, perm.reason);

    return {
      allowed: false,
      error: perm.reason,
      action: {
        id: deniedId,
        action_type: actionType,
        payload,
        summary,
        proposed_by_role: perm.role,
        status: 'denied',
        result: perm.reason,
      },
    };
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO pending_actions (id, action_type, payload, summary, proposed_by_role, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`
  ).run(id, actionType, JSON.stringify(payload), summary, perm.role);

  return {
    allowed: true,
    action: {
      id,
      action_type: actionType,
      payload,
      summary,
      proposed_by_role: perm.role,
      status: 'pending',
    },
  };
}

export function executePendingAction(db, actionId, confirmingRoleInput) {
  const row = db.prepare('SELECT * FROM pending_actions WHERE id = ?').get(actionId);
  if (!row) {
    return { ok: false, status: 404, error: 'Pending action not found.' };
  }
  if (row.status !== 'pending') {
    return {
      ok: false,
      status: 409,
      error: `Action is already "${row.status}".`,
      action: { ...row, payload: JSON.parse(row.payload) },
    };
  }

  const payload = JSON.parse(row.payload);
  const perm = checkActionPermission(confirmingRoleInput, row.action_type, payload);
  if (!perm.allowed) {
    db.prepare(
      `UPDATE pending_actions SET status = 'denied', result = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).run(perm.reason, actionId);

    db.prepare(
      'INSERT INTO audit_logs (actor_role, action, target, details) VALUES (?, ?, ?, ?)'
    ).run(perm.role, `DENIED_CONFIRM:${row.action_type}`, row.summary, perm.reason);

    return {
      ok: false,
      status: 403,
      error: perm.reason,
    };
  }

  let resultMessage = '';
  let updatedRecord = null;

  if (row.action_type === 'update_candidate_stage') {
    const candidate = db.prepare('SELECT * FROM candidates WHERE id = ?').get(payload.candidate_id);
    if (!candidate) {
      return { ok: false, status: 404, error: `Candidate #${payload.candidate_id} no longer exists.` };
    }
    const previousStage = candidate.stage;
    db.prepare(
      'UPDATE candidates SET stage = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(payload.stage, candidate.id);
    updatedRecord = db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidate.id);
    resultMessage = `Moved ${candidate.name} from "${previousStage}" to "${payload.stage}".`;
  } else if (row.action_type === 'update_candidate_notes') {
    const candidate = db.prepare('SELECT * FROM candidates WHERE id = ?').get(payload.candidate_id);
    if (!candidate) {
      return { ok: false, status: 404, error: `Candidate #${payload.candidate_id} no longer exists.` };
    }
    const nextNotes = payload.append && candidate.notes
      ? `${candidate.notes}\n${payload.notes}`
      : payload.notes;
    db.prepare(
      'UPDATE candidates SET notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(nextNotes, candidate.id);
    updatedRecord = db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidate.id);
    resultMessage = `Updated notes for ${candidate.name}.`;
  } else if (row.action_type === 'update_candidate_notice_period') {
    const candidate = db.prepare('SELECT * FROM candidates WHERE id = ?').get(payload.candidate_id);
    if (!candidate) {
      return { ok: false, status: 404, error: `Candidate #${payload.candidate_id} no longer exists.` };
    }
    db.prepare(
      `UPDATE candidates
       SET notice_period_days = ?, earliest_join_date = COALESCE(?, earliest_join_date), updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(payload.notice_period_days, payload.earliest_join_date || null, candidate.id);
    updatedRecord = db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidate.id);
    resultMessage = `Updated notice period for ${candidate.name} to ${payload.notice_period_days} days.`;
  } else if (row.action_type === 'create_job') {
    const insertRes = db.prepare(
      'INSERT INTO jobs (title, department, location, status, description) VALUES (?, ?, ?, ?, ?)'
    ).run(
      payload.title,
      payload.department || 'Engineering',
      payload.location || 'Remote',
      'Open',
      payload.description || ''
    );
    updatedRecord = db.prepare('SELECT * FROM jobs WHERE id = ?').get(Number(insertRes.lastInsertRowid));
    resultMessage = `Created new job requisition "${updatedRecord.title}" (#${updatedRecord.id}).`;
  } else {
    return { ok: false, status: 400, error: `Unsupported action type "${row.action_type}".` };
  }

  db.prepare(
    `UPDATE pending_actions SET status = 'approved', result = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(resultMessage, actionId);

  db.prepare(
    'INSERT INTO audit_logs (actor_role, action, target, details) VALUES (?, ?, ?, ?)'
  ).run(perm.role, `APPROVED:${row.action_type}`, row.summary, resultMessage);

  return {
    ok: true,
    status: 200,
    message: resultMessage,
    record: updatedRecord,
    action: {
      ...row,
      payload,
      status: 'approved',
      result: resultMessage,
    },
  };
}

export function rejectPendingAction(db, actionId, rejectingRoleInput) {
  const role = normalizeRole(rejectingRoleInput);
  const row = db.prepare('SELECT * FROM pending_actions WHERE id = ?').get(actionId);
  if (!row) {
    return { ok: false, status: 404, error: 'Pending action not found.' };
  }
  if (row.status !== 'pending') {
    return { ok: false, status: 409, error: `Action is already "${row.status}".` };
  }

  db.prepare(
    `UPDATE pending_actions SET status = 'rejected', result = 'Rejected by user.', resolved_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(actionId);

  db.prepare(
    'INSERT INTO audit_logs (actor_role, action, target, details) VALUES (?, ?, ?, ?)'
  ).run(role, `REJECTED:${row.action_type}`, row.summary, 'User declined proposed change.');

  return {
    ok: true,
    status: 200,
    message: 'Proposed change was cancelled. No data was modified.',
    action: {
      ...row,
      payload: JSON.parse(row.payload),
      status: 'rejected',
      result: 'Rejected by user.',
    },
  };
}
