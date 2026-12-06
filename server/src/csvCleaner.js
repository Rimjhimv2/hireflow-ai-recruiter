import { VALID_STAGES } from './constants.js';

/**
 * Lightweight RFC-4180 CSV parser (handles quoted fields, commas inside quotes, CRLF/LF).
 */
export function parseCsvRows(csvText) {
  const text = String(csvText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (char === '\n' || char === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

const HEADER_ALIASES = {
  name: ['name', 'full name', 'candidate', 'candidate name'],
  email: ['email', 'e mail', 'e-mail', 'email address', 'mail'],
  phone: ['phone', 'phone number', 'mobile', 'contact', 'tel'],
  jobTitle: ['role', 'job', 'job title', 'position', 'applying for'],
  stage: ['stage', 'current stage', 'status', 'pipeline stage'],
  noticePeriod: ['notice', 'notice period', 'notice_period', 'notice days'],
  earliestJoin: ['earliest join', 'join date', 'earliest_join_date', 'availability'],
  expectedSalary: ['expected salary', 'salary', 'expected ctc', 'ctc', 'compensation'],
  skills: ['skills', 'tech stack', 'tags'],
  notes: ['notes', 'comments', 'summary', 'remarks'],
};

function mapHeaders(headerRow) {
  const mapping = {};
  headerRow.forEach((rawHeader, idx) => {
    const clean = rawHeader.trim().toLowerCase().replace(/[_-]+/g, ' ');
    for (const [canonical, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(clean) && mapping[canonical] === undefined) {
        mapping[canonical] = idx;
      }
    }
  });
  return mapping;
}

export function cleanName(raw) {
  const collapsed = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  return collapsed
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function cleanEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return '';
  }
  return email;
}

export function cleanPhone(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const hasPlus = text.startsWith('+');
  const digits = text.replace(/\D/g, '');
  if (!digits) return '';
  if (hasPlus) return `+${digits}`;
  if (digits.length === 10) return `+91 ${digits}`;
  return digits;
}

export function normalizeStage(raw) {
  const text = String(raw || '').trim().toLowerCase();
  if (!text) return { stage: 'Applied', changed: false };

  const exact = VALID_STAGES.find((s) => s.toLowerCase() === text);
  if (exact) return { stage: exact, changed: text !== exact.toLowerCase() || raw.trim() !== exact };

  if (text.includes('reject') || text.includes('declin') || text.includes('drop')) {
    return { stage: 'Rejected', changed: true };
  }
  if (text.includes('hire') || text.includes('onboard') || text.includes('joined')) {
    return { stage: 'Hired', changed: true };
  }
  if (text.includes('offer')) {
    return { stage: 'Offer', changed: true };
  }
  if (text.includes('interview') || text.includes('tech') || text.includes('round') || text.includes('panel')) {
    return { stage: 'Interview', changed: true };
  }
  if (text.includes('screen') || text.includes('call') || text.includes('shortlist')) {
    return { stage: 'Screening', changed: true };
  }
  if (text.includes('new') || text.includes('apply') || text.includes('inbound')) {
    return { stage: 'Applied', changed: true };
  }

  return { stage: 'Applied', changed: true };
}

export function parseNoticePeriodDays(raw) {
  const text = String(raw || '').trim().toLowerCase();
  if (!text || text === 'n/a' || text === 'na' || text === '-') return null;
  if (text.includes('immediate') || text.includes('asap') || text === 'now') return 0;

  const numMatch = text.match(/(\d+)/);
  if (!numMatch) return null;
  const value = Number(numMatch[1]);

  if (text.includes('week')) return value * 7;
  if (text.includes('month')) return value * 30;
  return value;
}

export function normalizeDate(raw, fallbackNoticeDays = null, referenceDate = new Date()) {
  const text = String(raw || '').trim();
  if (text) {
    // ISO YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

    // DD/MM/YYYY or DD-MM-YYYY
    const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmy) {
      const day = dmy[1].padStart(2, '0');
      const month = dmy[2].padStart(2, '0');
      const year = dmy[3];
      return `${year}-${month}-${day}`;
    }

    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }

  if (fallbackNoticeDays !== null && fallbackNoticeDays !== undefined) {
    const dt = new Date(referenceDate);
    dt.setUTCDate(dt.getUTCDate() + Number(fallbackNoticeDays));
    return dt.toISOString().slice(0, 10);
  }

  return null;
}

export function cleanSkills(raw) {
  const parts = String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set();
  const normalized = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(part);
    }
  }
  return normalized.join(', ');
}

/**
 * Cleans, deduplicates, and normalizes messy CSV rows without writing to DB (for preview)
 * or imports them into SQLite while producing a detailed audit report.
 */
export function cleanCandidateCsv(csvText, referenceDate = new Date()) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      cleanedCandidates: [],
      skippedRows: [],
      fixes: [],
      summary: { totalRows: 0, validUnique: 0, duplicatesMerged: 0, skipped: 0, fieldsNormalized: 0 },
    };
  }

  const headers = mapHeaders(rows[0]);
  const byEmail = new Map();
  const skippedRows = [];
  const fixes = [];
  let duplicatesMerged = 0;
  let fieldsNormalized = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const rowNumber = i + 1;
    const cols = rows[i];
    const get = (key) => (headers[key] !== undefined ? cols[headers[key]] ?? '' : '');

    const rawEmail = get('email');
    const email = cleanEmail(rawEmail);
    if (!email) {
      skippedRows.push({ rowNumber, reason: `Invalid or missing email ("${rawEmail.trim()}")` });
      continue;
    }
    if (rawEmail.trim() !== email) {
      fixes.push(`Row ${rowNumber}: Normalized email "${rawEmail.trim()}" -> "${email}"`);
      fieldsNormalized += 1;
    }

    const rawName = get('name');
    let name = cleanName(rawName);
    if (!name) {
      // Derive readable fallback from email prefix if name is missing
      const localPart = email.split('@')[0].replace(/[._-]+/g, ' ');
      name = cleanName(localPart) || 'Unnamed Candidate';
      fixes.push(`Row ${rowNumber}: Missing name; inferred "${name}" from email`);
      fieldsNormalized += 1;
    } else if (rawName !== name) {
      fixes.push(`Row ${rowNumber}: Cleaned name "${rawName}" -> "${name}"`);
      fieldsNormalized += 1;
    }

    const rawPhone = get('phone');
    const phone = cleanPhone(rawPhone);
    if (rawPhone.trim() && rawPhone.trim() !== phone) {
      fixes.push(`Row ${rowNumber}: Standardized phone "${rawPhone.trim()}" -> "${phone}"`);
      fieldsNormalized += 1;
    }

    const rawStage = get('stage');
    const stageInfo = normalizeStage(rawStage);
    if (rawStage.trim() && stageInfo.changed) {
      fixes.push(`Row ${rowNumber}: Mapped stage "${rawStage.trim()}" -> "${stageInfo.stage}"`);
      fieldsNormalized += 1;
    }

    const rawNotice = get('noticePeriod');
    const noticePeriodDays = parseNoticePeriodDays(rawNotice);
    if (rawNotice.trim() && noticePeriodDays !== null && String(noticePeriodDays) !== rawNotice.trim()) {
      fixes.push(`Row ${rowNumber}: Parsed notice "${rawNotice.trim()}" -> ${noticePeriodDays} days`);
      fieldsNormalized += 1;
    }

    const rawJoin = get('earliestJoin');
    const earliestJoinDate = normalizeDate(rawJoin, noticePeriodDays, referenceDate);
    if (!rawJoin.trim() && earliestJoinDate) {
      fixes.push(`Row ${rowNumber}: Computed earliest join date (${earliestJoinDate}) from notice period`);
      fieldsNormalized += 1;
    } else if (rawJoin.trim() && earliestJoinDate && rawJoin.trim() !== earliestJoinDate) {
      fixes.push(`Row ${rowNumber}: Standardized join date "${rawJoin.trim()}" -> "${earliestJoinDate}"`);
      fieldsNormalized += 1;
    }

    const skills = cleanSkills(get('skills'));
    const jobTitle = cleanName(get('jobTitle')) || 'General Application';
    const expectedSalary = String(get('expectedSalary') || '').trim();
    const notes = String(get('notes') || '').trim();

    const record = {
      name,
      email,
      phone,
      jobTitle,
      stage: stageInfo.stage,
      notice_period_days: noticePeriodDays,
      earliest_join_date: earliestJoinDate,
      expected_salary: expectedSalary,
      skills,
      notes,
      source: 'CSV Import',
    };

    if (byEmail.has(email)) {
      duplicatesMerged += 1;
      const existing = byEmail.get(email);
      fixes.push(`Row ${rowNumber}: Merged duplicate email "${email}" (kept latest stage "${record.stage}")`);
      byEmail.set(email, {
        ...existing,
        ...Object.fromEntries(
          Object.entries(record).filter(([, v]) => v !== '' && v !== null && v !== undefined)
        ),
        notes: [existing.notes, record.notes].filter(Boolean).join(' | '),
      });
    } else {
      byEmail.set(email, record);
    }
  }

  const cleanedCandidates = Array.from(byEmail.values());
  return {
    cleanedCandidates,
    skippedRows,
    fixes,
    summary: {
      totalRows: rows.length - 1,
      validUnique: cleanedCandidates.length,
      duplicatesMerged,
      skipped: skippedRows.length,
      fieldsNormalized,
    },
  };
}
