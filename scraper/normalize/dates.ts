// Date parsing for the formats Ontario employers actually use. All results are ISO calendar dates.

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, janvier: 1, feb: 2, february: 2, fevrier: 2, mar: 3, march: 3, mars: 3, apr: 4, april: 4, avril: 4,
  may: 5, mai: 5, jun: 6, june: 6, juin: 6, jul: 7, july: 7, juillet: 7, aug: 8, august: 8, aout: 8,
  sep: 9, sept: 9, september: 9, septembre: 9, oct: 10, october: 10, octobre: 10, nov: 11, november: 11, novembre: 11,
  dec: 12, december: 12, decembre: 12,
};
const MONTH_NAMES = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');

const pad = (n: number) => String(n).padStart(2, '0');

function iso(year: number, month: number, day: number): string | null {
  if (year < 100) year += 2000;
  if (year < 2015 || year > 2040 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null; // 31 June and friends
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Today's date in Toronto, as YYYY-MM-DD. */
export function torontoToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** An instant (ISO timestamp or epoch milliseconds) as a Toronto calendar date. */
export function instantToDate(value: string | number | undefined | null): string | null {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : torontoToday(date);
}

const strip = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const PATTERNS: [RegExp, (m: RegExpExecArray, today: string) => string | null][] = [
  [/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/, (m) => iso(+m[1], +m[2], +m[3])],
  [new RegExp(`\\b(${MONTH_NAMES})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`), (m) => iso(+m[3], MONTHS[m[1]], +m[2])],
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|er)?[\\s-]+(?:of\\s+)?(${MONTH_NAMES})\\.?,?[\\s-]+(20\\d{2}|\\d{2})\\b`), (m) => iso(+m[3], MONTHS[m[2]], +m[1])],
  // Numeric day/month/year or month/day/year: Ontario employers use both.
  [/\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/, (m, today) => numericDate(+m[1], +m[2], +m[3], today)],
  // No year: take the next occurrence on or after roughly a month ago.
  [new RegExp(`\\b(${MONTH_NAMES})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`), (m, today) => nearest(MONTHS[m[1]], +m[2], today)],
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|er)?\\s+(?:of\\s+)?(${MONTH_NAMES})\\b`), (m, today) => nearest(MONTHS[m[2]], +m[1], today)],
];

/** "08/01/2027" could be 8 January or 1 August. Taken only when one reading is impossible or implausibly far off. */
function numericDate(a: number, b: number, year: number, today: string): string | null {
  const monthFirst = iso(year, a, b);
  const dayFirst = iso(year, b, a);
  if (!monthFirst || !dayFirst || monthFirst === dayFirst) return monthFirst ?? dayFirst;
  const near = (date: string) => Math.abs(Date.parse(date) - Date.parse(today)) <= 120 * 86400000;
  if (near(monthFirst) !== near(dayFirst)) return near(monthFirst) ? monthFirst : dayFirst;
  return null;
}

function nearest(month: number, day: number, today: string): string | null {
  const year = Number(today.slice(0, 4));
  const thisYear = iso(year, month, day);
  if (!thisYear) return null;
  const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - 45 * 86400000).toISOString().slice(0, 10);
  return thisYear >= cutoff ? thisYear : iso(year + 1, month, day);
}

/** First date found in a short string, or null. */
export function parseDate(text: string | undefined | null, today: string = torontoToday()): string | null {
  if (!text) return null;
  const source = strip(String(text));
  let best: { index: number; value: string } | null = null;
  for (const [pattern, make] of PATTERNS) {
    const m = pattern.exec(source);
    if (!m) continue;
    const value = make(m, today);
    if (value && (!best || m.index < best.index)) best = { index: m.index, value };
  }
  return best?.value ?? null;
}

const CLOSING_LABEL = /(closing date(?: and time)?|closing|closes?(?: on)?|close date|posting (?:end|close|closing)(?: date)?|application deadline|deadline(?: to apply| for applications?| date)?|apply by|apply before|applications? (?:will be |are |must be )?(?:accepted|received|submitted)(?: by| until| up to| no later than)?|no later than|posting expir\w+|competition closes|expiry date|end date|date de cloture|date limite)\b[^\n]{0,60}/gi;
const POSTED_LABEL = /(date posted|posted(?: on| date)?|posting date|open date|opening date|posting (?:start|open)(?: date)?|date d'affichage)\b[^\n]{0,40}/gi;
const OPEN_UNTIL_FILLED = /open until filled|until (?:the position is |the role is )?filled|ongoing recruitment|continuous(?: recruitment| posting)/i;

/** "Contract end date" and the like say when the job ends, not when applications close. */
const NOT_A_DEADLINE = /\b(contract|term|assignment|employment|project|placement|secondment|program|anticipated|expected)\s*$/i;

function labelled(text: string, label: RegExp, today: string): string | null {
  const source = strip(text.slice(0, 40000));
  for (const m of source.matchAll(label)) {
    if (/^end date/i.test(m[1]) && NOT_A_DEADLINE.test(source.slice(Math.max(0, m.index - 24), m.index))) continue;
    const tail = m[0].slice(m[1].length);
    const value = parseDate(tail, today);
    if (value) return value;
  }
  return null;
}

/** The closing date stated in a posting's text ("Closing date: 18 December 2026"), or null. */
export function findClosingDate(text: string | undefined, today: string = torontoToday()): string | null {
  if (!text) return null;
  const value = labelled(text, CLOSING_LABEL, today);
  if (!value && OPEN_UNTIL_FILLED.test(text)) return null;
  return value;
}

export function findPostedDate(text: string | undefined, today: string = torontoToday()): string | null {
  return text ? labelled(text, POSTED_LABEL, today) : null;
}
