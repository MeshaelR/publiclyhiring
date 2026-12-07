// RawJob (what an adapter read) → Job (what the site stores and shows).

import { createHash } from 'node:crypto';
import { slugify } from '../../site/shared/text.js';
import type { Employer, Job, RawJob } from '../types.ts';
import { categorize } from './category.ts';
import { findClosingDate, findPostedDate, parseDate } from './dates.ts';
import { isFrench } from './language.ts';
import { resolvePlace, type Gazetteer } from './place.ts';
import { parseSalary } from './salary.ts';
import { htmlToText, makeExcerpt, sanitizeHtml } from './sanitize.ts';
import { cleanTitle } from './title.ts';
import { detectType } from './type.ts';

export interface Normalized { job: Job; descHtml: string }

const hash = (value: string, length: number) => createHash('sha1').update(value).digest('hex').slice(0, length);

/** URL-safe id for a posting within its employer. */
export function localIdFor(sourceId: string): string {
  const plain = String(sourceId).toLowerCase().replace(/[^a-z0-9]/g, '');
  return plain && plain.length <= 20 ? plain : hash(String(sourceId), 10);
}

const isoOrParse = (value: string | undefined | null, today: string) => (value ? (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : parseDate(value, today)) : null);

/** Returns null when the posting falls outside the coverage area or has no usable title. */
export function normalizeJob(raw: RawJob, employer: Employer, gaz: Gazetteer, today: string): Normalized | null {
  const titleRaw = String(raw.title ?? '').replace(/\s+/g, ' ').trim();
  // The employer's own initials stay capitalised in a shouted title ("BDC ADVISORY SERVICES").
  const title = cleanTitle(titleRaw, [employer.short ?? '', ...employer.name.split(/[\s,()]+/).filter((word) => /^[A-Z]{2,6}$/.test(word))]);
  if (!title || !raw.sourceId || !raw.url) return null;

  const place = resolvePlace(raw.locationRaw, employer, gaz);
  if (!place) return null;

  const descHtml = sanitizeHtml(raw.descriptionHtml);
  const text = htmlToText(descHtml);
  const type = detectType({ title: titleRaw, typeRaw: raw.typeRaw, locationRaw: raw.locationRaw, text });
  const salary = parseSalary(raw.salaryRaw, true) ?? parseSalary(text);

  let closesAt = isoOrParse(raw.closesAt, today) ?? findClosingDate(text, today);
  const postedAt = isoOrParse(raw.postedAt, today) ?? findPostedDate(text, today);
  // A "closing date" far in the future or before the posting date is a misread.
  if (closesAt && ((postedAt && closesAt < postedAt) || closesAt > `${Number(today.slice(0, 4)) + 2}-01-01`)) closesAt = null;

  const writtenInFrench = isFrench(titleRaw, text);

  const localId = localIdFor(raw.sourceId);
  const slug = slugify(title, 60) || 'job';
  const catRaw = [raw.categoryRaw, raw.department].filter(Boolean).join(' | ');
  const job: Job = {
    key: `${slug}-${localId}`,
    employerId: employer.id,
    sourceId: String(raw.sourceId),
    localId,
    slug,
    url: raw.url,
    title,
    titleRaw,
    placeId: place.placeId,
    placeRaw: place.placeRaw,
    workMode: type.workMode,
    types: type.types,
    student: type.student,
    french: type.french || writtenInFrench,
    salary,
    category: categorize(title, [raw.categoryRaw, raw.department], employer.sector),
    reqId: raw.reqId ? String(raw.reqId).trim().slice(0, 40) : null,
    postedAt: postedAt && postedAt <= today ? postedAt : null,
    firstSeen: today,
    closesAt,
    excerpt: makeExcerpt(text),
    descHash: descHtml ? hash(descHtml, 12) : null,
    descLen: text.length,
  };
  if (writtenInFrench) job.lang = 'fr';
  if (raw.typeRaw) job.typeRaw = String(raw.typeRaw).slice(0, 120);
  if (raw.salaryRaw) job.salaryRaw = String(raw.salaryRaw).slice(0, 160);
  if (catRaw) job.catRaw = catRaw.slice(0, 160);
  return { job, descHtml };
}
