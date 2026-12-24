// Job categories (shared by the scraper's classifier and the site).

export const CATEGORIES = [
  { id: 'administration', name: 'Administration & Office Support' },
  { id: 'building-planning', name: 'Building, Planning & Development' },
  { id: 'bylaw-enforcement', name: 'By-law, Licensing & Enforcement' },
  { id: 'communications', name: 'Communications & Public Engagement' },
  { id: 'social-services', name: 'Community & Social Services' },
  { id: 'customer-service', name: 'Customer Service' },
  { id: 'data-policy', name: 'Data, Policy & Research' },
  { id: 'education', name: 'Education & Teaching' },
  { id: 'engineering', name: 'Engineering & Capital Projects' },
  { id: 'environment', name: 'Environment & Conservation' },
  { id: 'leadership', name: 'Executive & Leadership' },
  { id: 'facilities-trades', name: 'Facilities & Skilled Trades' },
  { id: 'finance', name: 'Finance, Accounting & Procurement' },
  { id: 'fire-emergency', name: 'Fire & Emergency Services' },
  { id: 'health-care', name: 'Health Care & Nursing' },
  { id: 'human-resources', name: 'Human Resources' },
  { id: 'information-technology', name: 'Information Technology' },
  { id: 'legal-clerks', name: 'Legal & Clerks' },
  { id: 'libraries-culture', name: 'Libraries, Culture & Heritage' },
  { id: 'long-term-care', name: 'Long-Term Care & Seniors' },
  { id: 'paramedics-public-health', name: 'Paramedics & Public Health' },
  { id: 'parks-forestry', name: 'Parks, Forestry & Horticulture' },
  { id: 'police-security', name: 'Police & Security' },
  { id: 'recreation', name: 'Recreation & Aquatics' },
  { id: 'roads-operations', name: 'Roads, Fleet & Operations' },
  { id: 'transit', name: 'Transit & Transportation' },
  { id: 'water', name: 'Water & Wastewater' },
  { id: 'other', name: 'Other' },
];

export const SECTORS = [
  { id: 'municipal', name: 'Municipal government', short: 'Municipal', gov: true },
  { id: 'provincial', name: 'Provincial government & agencies', short: 'Provincial', gov: true },
  { id: 'federal', name: 'Federal government & agencies', short: 'Federal', gov: true },
  { id: 'police', name: 'Police services', short: 'Police', gov: true },
  { id: 'transit', name: 'Transit agencies', short: 'Transit', gov: true },
  { id: 'utility', name: 'Public utilities', short: 'Utilities', gov: true },
  { id: 'library', name: 'Public libraries', short: 'Libraries', gov: true },
  { id: 'conservation', name: 'Conservation authorities', short: 'Conservation', gov: true },
  { id: 'housing', name: 'Community housing', short: 'Housing', gov: true },
  { id: 'health', name: 'Hospitals & health care', short: 'Health', gov: false },
  { id: 'education', name: 'Universities & colleges', short: 'Education', gov: false },
  { id: 'social', name: 'Children’s aid & social agencies', short: 'Social agencies', gov: false },
];

export const JOB_TYPES = [
  { id: 'full-time', name: 'Full-time' },
  { id: 'part-time', name: 'Part-time' },
  { id: 'contract', name: 'Contract' },
  { id: 'temporary', name: 'Temporary' },
  { id: 'seasonal', name: 'Seasonal' },
  { id: 'casual', name: 'Casual' },
  { id: 'student', name: 'Student / co-op' },
  { id: 'volunteer', name: 'Volunteer' },
];

/** Areas made of several regions. The GTA is the City of Toronto plus the four regions around it. */
export const AREAS = [
  {
    id: 'gta',
    name: 'Greater Toronto Area',
    short: 'GTA',
    regions: ['toronto', 'peel-region', 'york-region', 'durham-region', 'halton-region'],
    aliases: ['gta', 'the gta', 'greater toronto area', 'greater toronto', 'toronto area'],
  },
];
