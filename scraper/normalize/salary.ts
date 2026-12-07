// Finds a pay figure in free text: "$68,468 - $85,585 per year", "$29.97 to $31.02/hour", "Salary: $105k".

import type { Salary } from '../types.ts';

const AMOUNT = String.raw`\$\s?(\d{1,3}(?:[,\s]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,4})?)\s?([kK]\b)?`;
const UNIT = String.raw`(?:(?:per|an?|each|\/)\s*(hour|hr|year|yr|annum|week|month)\b|(hourly|annually|annual|yearly|per annum|bi-?weekly|weekly|monthly|\/\s?h\b|p\.?\s?h\.?\b|p\.?\s?a\.?\b))`;
// The second figure sometimes has no dollar sign ("$60,350.00-78,100.00"); then it must look like money.
const AMOUNT_2 = String.raw`(?:\$\s?(\d{1,3}(?:[,\s]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,4})?)|(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{2,4}))\s?([kK]\b)?`;
const RANGE = new RegExp(`${AMOUNT}\\s*(?:-|–|—|to|and|à)\\s*${AMOUNT_2}`, 'gi');
const SINGLE = new RegExp(AMOUNT, 'gi');
const UNIT_AFTER = new RegExp(`^[^$\\n]{0,45}?${UNIT}`, 'i');
const KEYWORD_BEFORE = /(salary|salaire|wage|rate|pay\b|pay range|compensation|remuneration|hiring range|starting at|grade|band|level|stipend|earn)[^$\n]{0,70}$/i;
const UNIT_BEFORE = /(hourly|annual|yearly)[^$\n]{0,40}$/i;

const HOURS_PER_YEAR = 1820;

function toNumber(digits: string, k: string | undefined): number {
  const n = Number(digits.replace(/[,\s]/g, ''));
  return k ? n * 1000 : n;
}

function unitFrom(match: RegExpExecArray | null, before: string): 'hour' | 'year' | 'week' | 'biweek' | 'month' | null {
  const word = (match?.[1] ?? match?.[2] ?? UNIT_BEFORE.exec(before)?.[1] ?? '').toLowerCase().replace(/[\s.]/g, '');
  if (!word) return null;
  if (/^(hour|hr|hourly|\/h|ph)$/.test(word)) return 'hour';
  if (/^(year|yr|annum|annually|annual|yearly|perannum|pa)$/.test(word)) return 'year';
  if (/^bi-?weekly$/.test(word)) return 'biweek';
  if (/^(week|weekly)$/.test(word)) return 'week';
  if (/^(month|monthly)$/.test(word)) return 'month';
  return null;
}

function build(min: number, max: number, unit: ReturnType<typeof unitFrom>): Salary | null {
  let u = unit;
  if (!u) u = min < 250 ? 'hour' : min >= 20000 ? 'year' : null;
  if (!u) return null;
  if (u === 'week' || u === 'biweek' || u === 'month') {
    const factor = u === 'week' ? 52 : u === 'biweek' ? 26 : 12;
    min *= factor;
    max *= factor;
    u = 'year';
  }
  // A unit word that contradicts the size of the number ("$85,000 hourly rate equivalent") is ignored.
  if (u === 'hour' && min >= 1000) u = 'year';
  if (u === 'year' && min < 250) u = 'hour';
  if (max < min || max > min * 3) max = min;
  if (u === 'hour') {
    if (min < 15 || max > 400) return null;
    const round = (n: number) => Math.round(n * 100) / 100;
    return { min: round(min), max: round(max), unit: 'hour', annualMin: Math.round(min * HOURS_PER_YEAR), annualMax: Math.round(max * HOURS_PER_YEAR) };
  }
  if (min < 20000 || max > 750000) return null;
  return { min: Math.round(min), max: Math.round(max), unit: 'year', annualMin: Math.round(min), annualMax: Math.round(max) };
}

/** `trusted` is true for a dedicated salary field, where no keyword or unit is needed to believe the number. */
export function parseSalary(text: string | undefined, trusted = false): Salary | null {
  if (!text) return null;
  let source = text.replace(/\u00a0/g, ' ').slice(0, 60000);
  // A dedicated pay field often leaves the dollar sign out ("83093.00 to 104793.00 Annually", "32.72").
  if (trusted && !source.includes('$')) source = source.replace(/(^|[^\d.,])(\d[\d,]*(?:\.\d+)?)/g, '$1$$$2');

  for (const m of source.matchAll(RANGE)) {
    const before = source.slice(Math.max(0, m.index - 90), m.index);
    const after = source.slice(m.index + m[0].length, m.index + m[0].length + 60);
    const unitMatch = UNIT_AFTER.exec(after);
    if (!trusted && !unitMatch && !KEYWORD_BEFORE.test(before) && !UNIT_BEFORE.test(before)) continue;
    let min = toNumber(m[1], m[2]);
    const max = toNumber(m[3] ?? m[4], m[5]);
    if (!m[2] && m[5] && min < 1000) min *= 1000; // "$105-$155k"
    const salary = build(min, max, unitFrom(unitMatch, before));
    if (salary) return salary;
  }
  for (const m of source.matchAll(SINGLE)) {
    const before = source.slice(Math.max(0, m.index - 90), m.index);
    const after = source.slice(m.index + m[0].length, m.index + m[0].length + 60);
    if (/^\s*(million|billion|m\b|b\b)/i.test(after)) continue;
    const unitMatch = UNIT_AFTER.exec(after);
    if (!trusted && !unitMatch && !KEYWORD_BEFORE.test(before)) continue;
    const value = toNumber(m[1], m[2]);
    const salary = build(value, value, unitFrom(unitMatch, before));
    if (salary) return salary;
  }
  return null;
}
