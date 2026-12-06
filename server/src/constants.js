export const VALID_STAGES = [
  'Applied',
  'Screening',
  'Interview',
  'Offer',
  'Hired',
  'Rejected',
];

export const VALID_JOB_STATUSES = ['Open', 'Paused', 'Closed'];

// Server-enforced Role-Based Access Control (RBAC) for safe AI & API actions.
export const ROLE_PERMISSIONS = {
  Viewer: {
    label: 'Viewer (Read-Only)',
    canRead: true,
    canCreateJob: false,
    canUpdateCandidateStage: false,
    canUpdateCandidateNotes: false,
    canUpdateNoticePeriod: false,
    canApproveOfferOrHire: false,
    canImportCsv: false,
    canUploadDocs: false,
    allowedActionTypes: [],
  },
  Recruiter: {
    label: 'Recruiter',
    canRead: true,
    canCreateJob: false,
    canUpdateCandidateStage: true,
    canUpdateCandidateNotes: true,
    canUpdateNoticePeriod: true,
    // Recruiters can move candidates up to Interview/Rejected, but only Hiring Manager can extend Offer or mark Hired.
    canApproveOfferOrHire: false,
    canImportCsv: true,
    canUploadDocs: true,
    allowedActionTypes: [
      'update_candidate_stage',
      'update_candidate_notes',
      'update_candidate_notice_period',
    ],
  },
  'Hiring Manager': {
    label: 'Hiring Manager',
    canRead: true,
    canCreateJob: true,
    canUpdateCandidateStage: true,
    canUpdateCandidateNotes: true,
    canUpdateNoticePeriod: true,
    canApproveOfferOrHire: true,
    canImportCsv: true,
    canUploadDocs: true,
    allowedActionTypes: [
      'update_candidate_stage',
      'update_candidate_notes',
      'update_candidate_notice_period',
      'create_job',
    ],
  },
};

export function normalizeRole(role) {
  if (!role) return 'Recruiter';
  const match = Object.keys(ROLE_PERMISSIONS).find(
    (key) => key.toLowerCase() === String(role).trim().toLowerCase()
  );
  return match || 'Viewer';
}
