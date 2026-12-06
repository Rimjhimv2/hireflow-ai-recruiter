import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanCandidateCsv,
  cleanName,
  cleanPhone,
  normalizeStage,
  parseNoticePeriodDays,
  normalizeDate,
} from '../src/csvCleaner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('normalizes names, phones, stages, notice periods, and dates', () => {
  assert.equal(cleanName('  priya   SHARMA '), 'Priya Sharma');
  assert.equal(cleanPhone('(982) 001-4455'), '+91 9820014455');
  assert.equal(normalizeStage('phone screen').stage, 'Screening');
  assert.equal(normalizeStage('tech round').stage, 'Interview');
  assert.equal(normalizeStage('rejected - salary').stage, 'Rejected');
  assert.equal(parseNoticePeriodDays('immediate'), 0);
  assert.equal(parseNoticePeriodDays('2 weeks'), 14);
  assert.equal(parseNoticePeriodDays('1 month'), 30);
  assert.equal(normalizeDate('20/12/2026'), '2026-12-20');
});

test('cleanCandidateCsv deduplicates emails, skips invalid rows, and logs fixes', () => {
  const csvPath = path.resolve(__dirname, '../../sample-data/messy_candidates.csv');
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const report = cleanCandidateCsv(csvText, new Date('2026-12-06T00:00:00Z'));

  assert.equal(report.summary.totalRows, 9);
  assert.equal(report.summary.skipped, 1); // rohan das has invalid email
  assert.equal(report.summary.duplicatesMerged, 1); // priya.sharma@gmail.com appears twice
  assert.equal(report.summary.validUnique, 7);

  const priya = report.cleanedCandidates.find((c) => c.email === 'priya.sharma@gmail.com');
  assert.ok(priya);
  assert.equal(priya.name, 'Priya Sharma');
  assert.equal(priya.stage, 'Interview'); // merged latest row
  assert.equal(priya.notice_period_days, 0);

  const rahul = report.cleanedCandidates.find((c) => c.email === 'rahul.verma@outlook.com');
  assert.equal(rahul.notice_period_days, 14);
  assert.equal(rahul.earliest_join_date, '2026-12-20'); // computed from 2 weeks after 2026-12-06
});
