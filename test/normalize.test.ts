import assert from 'node:assert/strict';
import { test } from 'node:test';
import { categorize } from '../scraper/normalize/category.ts';
import { findClosingDate, parseDate } from '../scraper/normalize/dates.ts';
import { normalizeJob } from '../scraper/normalize/index.ts';
import { loadGazetteer, resolvePlace } from '../scraper/normalize/place.ts';
import { parseSalary } from '../scraper/normalize/salary.ts';
import { htmlToText, sanitizeHtml } from '../scraper/normalize/sanitize.ts';
import { cleanTitle } from '../scraper/normalize/title.ts';
import { detectType } from '../scraper/normalize/type.ts';
import type { Employer } from '../scraper/types.ts';

const TODAY = '2026-12-07';
const gaz = loadGazetteer();
const employer = (over: Partial<Employer>): Employer => ({
  id: 'x', name: 'X', sector: 'municipal', kind: 'City', place: 'brampton', careersUrl: 'https://x.example/', adapter: 'workday', ...over,
});

test('titles: requisition numbers and shouting removed, acronyms kept', () => {
  const cases: [string, string][] = [
    ['STORMWATER TECHNICIAN', 'Stormwater Technician'],
    ['Manager, Fleet Services (Req 12345)', 'Manager, Fleet Services'],
    ['Planner II - 2026-19511', 'Planner II'],
    ['REGISTERED NURSE (RN) - ICU', 'Registered Nurse (RN) - ICU'],
    ['IT ANALYST, GIS', 'IT Analyst, GIS'],
    ['J1226-0412 - Financial Analyst', 'Financial Analyst'],
    ['Clerk, Part-time (External)', 'Clerk, Part-time'],
    ['Senior Policy Advisor', 'Senior Policy Advisor'],
    ['Lifeguard - 104523', 'Lifeguard'],
    ['Supervisor, 311 Contact Centre', 'Supervisor, 311 Contact Centre'],
  ];
  for (const [input, expected] of cases) assert.equal(cleanTitle(input), expected, input);
});

test('salary: ranges, units, and things that are not pay', () => {
  assert.deepEqual(parseSalary('Salary: $68,468 - $85,585 per year'), { min: 68468, max: 85585, unit: 'year', annualMin: 68468, annualMax: 85585 });
  assert.deepEqual(parseSalary('Hourly rate $29.97 to $31.02'), { min: 29.97, max: 31.02, unit: 'hour', annualMin: 54545, annualMax: 56456 });
  assert.equal(parseSalary('Wage: $45.50/hour')?.unit, 'hour');
  assert.equal(parseSalary('$105k–$155k annually')?.annualMax, 155000);
  assert.equal(parseSalary('Compensation: $2,150.00 bi-weekly')?.annualMin, 55900);
  assert.equal(parseSalary('82,000 - 103,000'), null);
  assert.equal(parseSalary('Manages an operating budget of $4,500,000 and 30 staff.'), null);
  assert.equal(parseSalary('a $250 boot allowance is provided'), null);
  assert.equal(parseSalary('$95,000', true)?.annualMin, 95000);
  assert.equal(parseSalary('This role oversees a $20 million capital program. Salary range: $120,000 - $140,000.')?.min, 120000);
});

test('dates: common formats', () => {
  const cases: [string, string | null][] = [
    ['2026-12-18', '2026-12-18'],
    ['December 18, 2026', '2026-12-18'],
    ['Dec. 18, 2026 at 4:30 p.m.', '2026-12-18'],
    ['18 December 2026', '2026-12-18'],
    ['18-Dec-2026', '2026-12-18'],
    ['12/18/2026', '2026-12-18'],
    ['18/12/2026', '2026-12-18'],
    ['Friday, January 8', '2027-01-08'],
    ['le 18 décembre 2026', '2026-12-18'],
    ['soon', null],
    ['2026-02-31', null],
  ];
  for (const [input, expected] of cases) assert.equal(parseDate(input, TODAY), expected, input);
  assert.equal(findClosingDate('Posted: Dec 1, 2026\nClosing Date: December 21, 2026 at 11:59 pm\nDuties…', TODAY), '2026-12-21');
  assert.equal(findClosingDate('Applications will be accepted until January 4, 2027.', TODAY), '2027-01-04');
  assert.equal(findClosingDate('This posting is open until filled.', TODAY), null);
});

test('type: status, student, French, hybrid', () => {
  assert.deepEqual(detectType({ title: 'Clerk', typeRaw: 'Temporary Full-Time' }).types, ['full-time', 'temporary']);
  assert.deepEqual(detectType({ title: 'Summer Student - Parks' }).types, ['seasonal', 'student']);
  assert.equal(detectType({ title: 'Co-op Student, Engineering' }).student, true);
  assert.equal(detectType({ title: 'Bilingual Customer Service Representative' }).french, true);
  assert.equal(detectType({ title: 'Clerk', text: 'Bilingualism (English/French) is an asset.' }).french, false);
  assert.equal(detectType({ title: 'Analyst', text: 'Fluency in French is required for this role.' }).french, true);
  assert.equal(detectType({ title: 'Analyst', text: 'Proficiency in French and English is required.' }).french, true);
  assert.equal(detectType({ title: 'Policy Analyst (Hybrid)' }).workMode, 'hybrid');
  assert.deepEqual(detectType({ title: 'Analyst', text: 'Status: Contract (12 months)\nThe role…' }).types, ['contract']);
});

test('categories: representative titles', () => {
  const cases: [string, string][] = [
    ['Stormwater Technician', 'water'],
    ['Financial Analyst', 'finance'],
    ['Policy Analyst', 'data-policy'],
    ['Registered Nurse - Emergency', 'health-care'],
    ['Public Health Nurse', 'paramedics-public-health'],
    ['Personal Support Worker', 'long-term-care'],
    ['Firefighter', 'fire-emergency'],
    ['Transit Operator', 'transit'],
    ['Heavy Equipment Operator', 'roads-operations'],
    ['Building Inspector', 'building-planning'],
    ['Building Maintenance Worker', 'facilities-trades'],
    ['Environmental Services Aide', 'facilities-trades'],
    ['Health and Safety Coordinator', 'human-resources'],
    ['Lifeguard', 'recreation'],
    ['Library Page', 'libraries-culture'],
    ['By-law Enforcement Officer', 'bylaw-enforcement'],
    ['Chief Administrative Officer', 'leadership'],
    ['Director, Finance', 'finance'],
    ['Systems Analyst', 'information-technology'],
    ['Deputy Clerk', 'legal-clerks'],
    ['Administrative Assistant', 'administration'],
    ['Customer Service Representative', 'customer-service'],
    ['Arborist', 'parks-forestry'],
    ['Paramedic', 'paramedics-public-health'],
    ['Special Constable', 'police-security'],
    ['Early Childhood Educator', 'social-services'],
    ['Civil Engineer', 'engineering'],
    ['Ecologist', 'environment'],
    ['Communications Advisor', 'communications'],
    ['Professor, Nursing', 'health-care'],
  ];
  for (const [title, expected] of cases) assert.equal(categorize(title), expected, title);
  assert.equal(categorize('Manager', ['Finance Department']), 'finance');
  assert.equal(categorize('Perfusionist II', [], 'health'), 'health-care');
});

test('places: municipal employers stay in their region; wide employers drop out-of-area jobs', () => {
  const brampton = employer({});
  assert.equal(resolvePlace('Brampton, ON, CA', brampton, gaz)?.placeId, 'brampton');
  assert.equal(resolvePlace('Williams Parkway Operations Centre', brampton, gaz)?.placeId, 'brampton');
  assert.equal(resolvePlace('London', brampton, gaz)?.placeId, 'brampton');
  const peel = employer({ id: 'peel', place: 'brampton', kind: 'Region' });
  assert.equal(resolvePlace('Mississauga, Ontario', peel, gaz)?.placeId, 'mississauga');
  const clarington = employer({ id: 'cl', place: 'clarington' });
  assert.equal(resolvePlace('Bowmanville, ON', clarington, gaz)?.placeId, 'clarington');
  const hydro = employer({ id: 'h1', sector: 'utility', place: 'toronto', wide: true });
  assert.equal(resolvePlace('Barrie, ON, CA', hydro, gaz)?.placeId, 'barrie');
  assert.equal(resolvePlace('Thunder Bay, ON, CA', hydro, gaz), null);
  assert.equal(resolvePlace('Vancouver, BC', hydro, gaz), null);
  assert.equal(resolvePlace('Ontario', hydro, gaz)?.placeId, 'toronto');
  assert.equal(resolvePlace('ON-Scarborough', hydro, gaz)?.placeId, 'toronto');
  const hospital = employer({ id: 'thp', sector: 'health', place: 'mississauga' });
  assert.equal(resolvePlace('Etobicoke, ON', hospital, gaz)?.placeId, 'toronto');
  assert.equal(resolvePlace('', hospital, gaz)?.placeId, 'mississauga');
});

test('sanitiser: keeps structure, drops scripts and styling', () => {
  const html = sanitizeHtml('<div style="color:red"><h1>About</h1><p class="x">Hello <b>world</b><script>alert(1)</script></p><ul><li>One</li><li></li></ul><a href="javascript:x">bad</a> <a href="https://example.org/a">good</a><img src=x onerror=1></div>');
  assert.ok(!/script|style|class|javascript|img|onerror/.test(html), html);
  assert.match(html, /<h3>About<\/h3>/);
  assert.match(html, /<strong>world<\/strong>/);
  assert.match(html, /<a href="https:\/\/example.org\/a" rel="nofollow noopener">good<\/a>/);
  assert.equal((html.match(/<li>/g) ?? []).length, 1);
  assert.equal(htmlToText('<p>One</p><p>Two<br>Three</p>'), 'One\nTwo\nThree');
  assert.equal(sanitizeHtml(html), html, 'idempotent');
});

test('normalizeJob: end to end', () => {
  const out = normalizeJob({
    sourceId: 'JR-1042', url: 'https://x.example/job/1042', title: 'STORMWATER TECHNICIAN (Req 1042)', locationRaw: 'Brampton, ON',
    typeRaw: 'Full time', descriptionHtml: '<p>Salary: $68,468 - $85,585 per year</p><p>Closing date: December 18, 2026</p><p>Reporting to the Supervisor, the technician inspects and maintains stormwater ponds across the city and keeps records.</p>',
  }, employer({}), gaz, TODAY)!;
  assert.equal(out.job.title, 'Stormwater Technician');
  assert.equal(out.job.key, 'stormwater-technician-jr1042');
  assert.equal(out.job.category, 'water');
  assert.equal(out.job.closesAt, '2026-12-18');
  assert.equal(out.job.salary?.annualMin, 68468);
  assert.deepEqual(out.job.types, ['full-time']);
  assert.match(out.job.excerpt, /^Reporting to the Supervisor/);
});

test('regressions from live data', () => {
  assert.deepEqual(parseSalary(': $60,350.00-78,100.00 / year')?.max, 78100);
  assert.equal(parseSalary('Hiring salary range: $4,102.00 - $5,508 / Bi-weekly')?.annualMax, 143208);
  assert.equal(parseSalary('$25 - 35 hours per week'), null);
  assert.equal(categorize('Senior Specialist, HVAC'), 'facilities-trades');
  assert.equal(categorize('Concessions Attendant'), 'customer-service');
  assert.equal(categorize('Aquafit Instructor (Part-time)'), 'recreation');
  assert.deepEqual(detectType({ title: 'Manager, Internal Audit', typeRaw: 'Full-Time' }).types, ['full-time']);
  assert.deepEqual(detectType({ title: 'Contracts Specialist' }).types, []);
  assert.equal(htmlToText('<p>Rate:</p>$31.94<p>Close Date:</p>'), 'Rate:\n$31.94\nClose Date:');
});

test('rules tuned after the wider scrape', () => {
  assert.equal(categorize('Discharge Planner', [], 'health'), 'health-care');
  assert.equal(categorize('Storeskeeper'), 'finance');
  assert.equal(cleanTitle('BUSINESS ADVISOR, BDC ADVISORY SERVICES (OPS EFFICIENCY)', ['BDC']), 'Business Advisor, BDC Advisory Services (Ops Efficiency)');
  assert.deepEqual(parseSalary('83093.00 to 104793.00 (CAD) Annually', true), { min: 83093, max: 104793, unit: 'year', annualMin: 83093, annualMax: 104793 });
  assert.equal(parseSalary('32.72', true)?.unit, 'hour');
  assert.equal(parseSalary('Reports to 3 managers and 12 staff'), null);
});
