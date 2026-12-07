// Cleans posting titles: removes requisition numbers and shouting, keeps real acronyms.

const ACRONYMS = new Set(
  ('IT HR GIS RN RPN NP PSW ECE RECE TFT TPT PFT PPT RFT RPT FTE CAO CEO CFO CIO COO EA HVAC ERP SAP CAD GM VP PM QA UX UI OT PT SLP MRI CT ICU ER NICU OR ED EMS ' +
    'LTC OPP TTC GO II III IV VI VII AP AR AZ DZ CPA CUPE OPSEU ONA FT PTE EDI IDEA FOI MFIPPA POA BIA DC AV SQL AI ML API PLC ' +
    'SCADA P&C O&M R&D A/P A/R CSR EFAP WSIB OHIP MDRD CCAC LHIN IPAC HRIS BI ITS ISO PEO CET P.ENG').split(' '),
);
const SMALL = new Set('a an and as at by for from in of on or the to with de des du la le et'.split(' '));

function isShouting(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, '');
  if (letters.length < 6) return false;
  const upper = letters.replace(/[^A-Z]/g, '').length;
  return upper / letters.length > 0.8;
}

function titleCaseWord(word: string, index: number, extra: Set<string>): string {
  const bare = word.replace(/[^A-Za-z&/.]/g, '');
  if (ACRONYMS.has(bare.toUpperCase()) || extra.has(bare.toUpperCase())) return word.toUpperCase();
  const lower = word.toLowerCase();
  if (index > 0 && SMALL.has(lower)) return lower;
  // Capitalise after hyphens and slashes too: "PART-TIME" → "Part-Time".
  return lower.replace(/(^|[-/(])([a-z])/g, (_, lead: string, ch: string) => lead + ch.toUpperCase());
}

/** `acronyms`: extra all-capital words to keep when a shouted title is calmed down (e.g. the employer's short name). */
export function cleanTitle(raw: string, acronyms: string[] = []): string {
  let title = String(raw ?? '').replace(/\s+/g, ' ').trim();

  // Requisition / competition numbers in brackets or tacked on the end.
  title = title
    .replace(/\s*\((?:revised|amended|extended|re-?post(?:ed|ing)?)\)\s*$/i, '')
    .replace(/\s+\d{4}-\d{5,}[A-Z]{0,4}\s*$/, '') // "… Part-Time 2025-13764ESP"
    .replace(/\s*[-–—|]\s*\d{4}-[A-Z]{2,5}\s*$/, '') // "… - 2025-DCS"
    .replace(/\s*[\[(](?:req(?:uisition)?|job|posting|competition|comp|id|ref|file)?\.?\s*(?:id|no|number|#)?\.?\s*[:#]?\s*[A-Z]{0,4}[-\s]?\d[\w-]{2,}[\])]\s*$/i, '')
    .replace(/\s*[-–—|,]\s*(?:req(?:uisition)?|job|posting|competition|comp|ref|file)\.?\s*(?:id|no|number)?\.?\s*[:#]?\s*[A-Z]{0,4}[-\s]?\d[\w-]*\s*$/i, '')
    .replace(/\s*[-–—|]\s*[A-Z]{0,3}-?\d{2,4}-\d{2,}\s*$/, '') // "… - 2026-19511", "… - J1226-0412"
    .replace(/(?<!\d)\s*[-–—|]\s*#?\d{4,}\s*$/, '') // "… - 104523", but not the end of "2026-2027"
    .replace(/\s*[-–—]\s*[A-Z]{2,3}\d{3,5}\s*$/, '') // "…Instructor-NC408"
    .replace(/^\s*[A-Z]{2,5}\d{2,4}-\d{1,4}\s+(?=[A-Z])/, '') // leading "SPH2026-22 Title"
    .replace(/^\s*(?:[A-Z]{1,4}-?\d{2,}[\w-]*|\d{2,4}-\d{2,}[\w-]*|#?\d{4,})\s*[-–—:|](?!\d)\s*/, '') // leading "26-123 - Title"
    .replace(/\s*\((?:internal|external)(?:\s*(?:\/|and|&)\s*(?:internal|external))?\)\s*$/i, '')
    .replace(/\s*[-–—|]\s*(?:internal|external)(?:\s*(?:\/|and|&)\s*(?:internal|external))?(?:\s+posting)?\s*$/i, '')
    // The job type tacked on the end ("… - Regular Full-Time"); it is shown as a label of its own.
    .replace(/\s+[-–—|]\s*(?:(?:regular|permanent|temporary|temp|contract|casual|seasonal)[\s/-]+)*(?:(?:full|part)[\s-]?time|casual|seasonal|temporary|permanent)(?:\s*\([^)]*\))?\s*$/i, '');

  if (isShouting(title)) {
    const extra = new Set(acronyms.map((word) => word.toUpperCase()));
    title = title.split(' ').map((word, index) => titleCaseWord(word, index, extra)).join(' ');
  }

  return title
    .replace(/\s+([,;:])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s*[-–—|,:]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}
