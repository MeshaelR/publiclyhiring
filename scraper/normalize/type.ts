// Employment type, student / co-op, French requirement and work arrangement, from short fields and text.

import type { JobType } from '../types.ts';

const TYPE_RULES: [JobType, RegExp][] = [
  ['full-time', /\b(full[\s-]?time|temps plein|ft|permanent full|regular full)\b/i],
  ['part-time', /\b(part[\s-]?time|temps partiel|pt|ppt|rpt)\b/i],
  ['contract', /\b(contract|fixed[\s-]term|term position|limited term|secondment|\d{1,2}[\s-]*(?:month|mois)s?|maternity leave|parental leave|leave (?:coverage|replacement))\b/i],
  ['temporary', /\b(temporary|temp|temporaire|interim)\b/i],
  ['seasonal', /\b(seasonal|summer|winter (?:season|maintenance|control)|saisonnier)\b/i],
  ['casual', /\b(casual|on[\s-]call|relief|occasional|supply|as needed)\b/i],
  ['student', /\b(students?|co[\s-]?op|interns?|internship|etudiante?s?|stagiaires?|apprentice)\b/i],
  ['volunteer', /\b(volunteers?|benevoles?)\b/i],
];

const STUDENT = /\b(students?|co[\s-]?op|intern(?:ship)?s?|summer (?:camp|program) (?:counsellor|leader|staff)|etudiante?s?|stagiaires?)\b/i;
const FRENCH_TITLE = /\b(bilingual|bilingue|french|francais|francophone)\b/i;
const FRENCH_TEXT = /bilingual(?:ism)?\s*(?:\(|in |[-–:]\s*)?(?:english\s*(?:and|\/|&)\s*french|french\s*(?:and|\/|&)\s*english)|(?:fluen\w+|proficien\w+) in (?:both )?(?:french|english and french|french and english)|french(?: language)?(?: skills| proficiency)? (?:is|are) (?:required|essential|mandatory)|designated bilingual|poste bilingue|maitrise du francais/i;
const FRENCH_ASSET = /(?:french|bilingual\w*)[^.\n]{0,60}(?:asset|preferred|desirable|an advantage|atout)/i;

const strip = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '');

export interface TypeInfo { types: JobType[]; student: boolean; french: boolean; workMode: 'onsite' | 'hybrid' | 'remote' | null }

export function detectType(input: { title: string; typeRaw?: string; locationRaw?: string; text?: string }): TypeInfo {
  const title = strip(input.title);
  const short = strip([input.typeRaw, input.title].filter(Boolean).join(' | '));
  // The top of a posting usually restates the status ("Status: Temporary Full-Time").
  const head = strip((input.text ?? '').slice(0, 1500));
  const labelled = /(?:status|job type|employment type|position type|type of position|posting type|job status|work type)\s*[:\-–]?\s*([^\n]{0,80})/i.exec(head)?.[1] ?? '';

  const types: JobType[] = [];
  for (const [type, pattern] of TYPE_RULES) {
    if (pattern.test(short) || pattern.test(labelled)) types.push(type);
  }
  if (!types.length) {
    // Nothing in the short fields: accept an unambiguous statement in the opening text.
    const full = /\bfull[\s-]?time\b/i.test(head);
    const part = /\bpart[\s-]?time\b/i.test(head);
    if (full !== part) types.push(full ? 'full-time' : 'part-time');
  }

  const student = STUDENT.test(title) || /\b(students?|co-?op|interns?|internship)\b/i.test(strip(input.typeRaw ?? ''));
  if (student && !types.includes('student')) types.push('student');

  const body = strip(input.text ?? '');
  const frenchMatch = FRENCH_TEXT.exec(body);
  // "Bilingualism (English/French) is an asset" is a nice-to-have, not a requirement.
  const french = FRENCH_TITLE.test(title) || (!!frenchMatch && !FRENCH_ASSET.test(body.slice(frenchMatch.index, frenchMatch.index + frenchMatch[0].length + 80)));

  const where = strip([input.title, input.typeRaw, input.locationRaw].filter(Boolean).join(' | '));
  let workMode: TypeInfo['workMode'] = null;
  if (/\bhybrid\b/i.test(where) || /\bhybrid (?:work|model|position|role|arrangement|schedule|environment|basis)|(?:work(?:ing)?|position is|role is|this is a) hybrid\b/i.test(body)) workMode = 'hybrid';
  else if (/\b(remote|telework|work from home|virtual)\b/i.test(where) || /\b(?:fully|100%|completely) remote|remote (?:position|role|work arrangement)|work(?:s|ing)? remotely\b/i.test(body)) workMode = 'remote';

  return { types, student, french, workMode };
}
