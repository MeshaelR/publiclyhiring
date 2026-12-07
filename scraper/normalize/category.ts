// Sorts a posting into one category from its title (first rule that matches wins; order matters).

import { normalizeText } from '../../site/shared/text.js';
import type { Sector } from '../types.ts';

const TOP_EXECUTIVE = /\b(chief administrative officer|cao|chief executive|ceo|city manager|deputy city manager|commissioner|deputy minister|assistant deputy minister|general manager|vice president|vp|president|chief (?:financial|information|operating|technology|digital|people|nursing|medical) officer|executive director|deputy chief administrative)\b/;

const RULES: [string, RegExp][] = [
  // Narrow titles that the broader rules below would misfile.
  ['health-care', /\b(discharge planner|patient flow|bed (?:allocation|flow)|care coordinator|clinical (?:planner|informatics))\b/],
  ['finance', /\b(stores? ?keepers?|storeskeepers?|stock ?keepers?|stores? (?:clerk|person|attendant)|inventory (?:clerk|control|analyst|coordinator)|warehouse\w*|shipper|receiver|shipping and receiving|materials? handler|logistics|financial (?:planning|analyst|analysis|reporting|services|officer|advisor|controller))\b/],
  ['facilities-trades', /\benvironmental (?:services?|attendant|aide|assistant|associate|worker|support)\b/],
  ['education', /\b(professors?|lecturers?|sessional|tenure\w*|faculty (?:member|position|of))\b/],
  ['data-policy', /\b(research (?:associate|assistant|fellow|coordinator|technician|technologist|analyst|officer|scientist|chair)|post ?doctoral|scientists?)\b/],
  ['facilities-trades', /\b(?:operating|stationary|power) engineers?\b/],
  ['fire-emergency', /\bambulance (?:communications?|dispatch\w*)\b/],
  ['human-resources', /\bpeople (?:and )?culture\b/],
  ['recreation', /\b(aqua\w*|lifeguards?|swim\w*|fitness instructors?|water (?:fitness|safety|park|slide)|instructor guard|program (?:monitor|site leader)|convenor|(?:head|assistant) coach)\b/],
  ['roads-operations', /\b(letter carriers?|mail (?:carriers?|handlers?|service couriers?|processing)|delivery agents?|parcel delivery|rural and suburban|postal (?:workers?|operations)|(?:side|front|rear) loader)\b/],
  ['water', /\bw (?:and )?ww\b/],
  ['transit', /\bbus control\b/],
  ['customer-service', /\b(postal clerk|post office (?:assistant|clerk))\b/],
  ['customer-service', /\b(concessions?|snack bar|cafeteria|barista)\b/],
  ['fire-emergency', /\b(fire ?fighters?|fire (?:prevention|inspector|chief|captain|training|services?|safety|suppression|marshal|investigat\w+|department|and emergency)|emergency (?:management|preparedness|communications?|dispatch\w*|response)|dispatchers?|911|communicators?|deputy chief fire)\b/],
  ['paramedics-public-health', /\b(paramedics?|paramedicine|ems|public health|health promot\w+|epidemiolog\w+|health inspectors?|immuniz\w+|vaccin\w+|infection (?:prevention|control)|tobacco|harm reduction|healthy (?:babies|families|communities))\b/],
  ['police-security', /\b(police|constables?|cadets?|security (?:guards?|officers?|services|supervisor|operations)|court (?:officers?|security)|forensic\w*|correction\w+|probation|parole|crime|investigators?|intelligence analyst|detention|offender|protective services)\b/],
  ['long-term-care', /\b(personal support workers?|psw|long term care|ltc|resident (?:care|aide|attendant|services|support)|dietary aides?|food service workers?|seniors|senior services|older adults?|life enrichment|activation|activity aide|retirement home|nursing home|adult day)\b/],
  ['health-care', /\b(nurses?|nursing|rn|rpn|np|registered practical|physicians?|hospitalist|clinical|clinicians?|therap\w+|physio\w*|pharmac\w+|medical|sonograph\w+|radiolog\w+|radiation|technologists? (?:mri|ct|x ray)|mri|ultrasound|x ray|patients?|dental|dentist|hygienist|psycholog\w+|psychiatr\w+|dietitians?|respiratory|midwi\w+|surg\w+|anesthe\w+|health records|ward clerk|unit clerk|porter|phlebotom\w+|laborator\w+|lab (?:tech\w*|assistant)|pathology|cardio\w+|oncolog\w+|mental health|addictions?|perfusion\w*|audiolog\w+|speech language|occupational therap\w+|kinesiolog\w+|orthop\w+|sterile|medical device reprocessing|mdr|cytolog\w+|histolog\w+|genetic\w*|neuro\w+|dialysis|icu|emergency department|operating room|hospital|care coordinator|health care aide|rehabilitation|rehab|pt ot|ot pt|ota pta|pta ota|chiropod\w+|optomet\w+|echocardiograph\w*|ecg|eeg|medicine|electrophysiolog\w*|(?:medical|diagnostic) imaging|mammograph\w*|angiograph\w*|polysomnograph\w*|hematolog\w*|haematolog\w*|microbiolog\w*|transfusion|cath lab|vascular|pulmonary|palliative|obstetric\w*|paediatric\w*|pediatric\w*|geriatric\w*|maternal|newborn|nicu|stroke|trauma|wound|diabetes|renal|endoscop\w+|ophthalm\w+|dermatolog\w+|urolog\w+|inpatient|outpatient|ambulatory)\b/],
  ['water', /\b(waste ?water|water (?:and wastewater )?(?:operators?|treatment|distribution|quality|meter\w*|systems?|services|resources? operator|supply|plant|works)|drinking water|sewers?|storm ?water|pumping station|sewage|water operations|operator in training|oit|water)\b/],
  ['transit', /\b(transit|bus (?:operators?|drivers?|cleaner|mechanic)|transportation|traffic|crossing guards?|subway|streetcar|rail\w*|train\w* (?:operator|crew)|locomotive|go transit|para ?transit|(?<!global |talent |workforce |employee |career |internal )mobility|active transportation|cycling|airport|ferry|marine|station (?:attendant|ambassador|operations)|fare|signal)\b/],
  ['roads-operations', /\b(roads?|public works|equipment operators?|labourers?|laborers?|snow|winter (?:maintenance|control|operations)|fleet|mechanics?|truck drivers?|waste|landfill|recycling|sanitation|operations (?:supervisor|manager|foreperson|lead hand|technician|coordinator|worker)|patrol\w*|heavy equipment|dz|az|sign (?:shop|technician|maker)|forepersons?|foreman|lead hands?|grader|plow|operator [ivx1-4]+|yard|works (?:operator|yard|department)|drivers?|warehouse|stores? ?(?:keeper|person|clerk)|inventory|courier)\b/],
  ['parks-forestry', /\b(parks?|arborists?|forestry|forest|horticultur\w+|gardeners?|greenhouse|turf|cemeter\w+|trails?|landscap\w+|tree|urban forest\w*|grounds ?(?:keeper|person|maintenance)?|sports ?fields?|playground)\b/],
  ['recreation', /\b(recreation\w*|aquatics?|aqua\w+|lifeguards?|swim\w*|camp\w*|fitness|arenas?|rink|skat\w+|program (?:leader|instructor|staff|assistant|facilitator)|day camp|youth (?:leader|worker|program)|sports?|pool|instructor guard|deck attendant|golf|ski|community centre|facility (?:attendant|monitor|booking)|after school|inclusion (?:support|facilitator)|leisure|gym\w*|wellness (?:centre|attendant))\b/],
  ['libraries-culture', /\b(librar\w+|museum\w*|heritage|archiv\w+|curator\w*|cultur\w+|arts?|theatre|gallery|page|events?|tourism|visitor (?:services|experience)|exhibit\w*|collections? (?:manager|technician|assistant)|historic\w*|interpret(?:er|ive)|box office|usher|stage\w*|festival|film|music)\b/],
  ['building-planning', /\b(planners?|(?<!\b(?:financial|workforce|capacity|discharge|event|equipment|succession|business|strategic|capital|production|program|care|emergency|estate|retirement|resource|maintenance|project|service|operational|corporate|budget|demand|supply|materials?|health|clinical|academic|institutional|enrolment|enrollment|career|continuity|work|tax|pension|system|systems|menu|meal|treatment|radiation|surgical|financial and|integrated|advance care) (?:and )?)planning|building (?:inspectors?|officials?|code|permits?|services)|chief building|plans? exam\w+|zoning|(?<!\b(?:relationship|business|professional|learning|organizational|organization|leadership|career|talent|staff|software|web|application|applications|program|product|curriculum|resource|fund|donor|workforce|youth|child|childhood|skills|faculty|research|content|course|policy|people|partnership|market|sales|training|system|systems|employee|team|community|student|personal|international|clinical|practice|capacity|data|and) (?:and )?)development|urban design\w*|economic development|real estate|realty|land (?:use|development|surveyor|acquisition)|committee of adjustment|property (?:agent|appraiser|assessor|valuation)|appraiser|(?:property|tax|municipal|current value) assessment|assessment (?:officer|analyst|review|roll|clerk|technician|services)|(?<!risk )assessors?|growth management|site plan|housing development)\b/],
  ['bylaw-enforcement', /\b(by ?laws?|licen[cs]ing|enforcement|animal (?:control|services|care|shelter)|property standards|provincial offences|compliance (?:officer|inspector)|municipal law|parking (?:control|officer|attendant|services|operations)|standards officer|weed inspector|inspector)\b/],
  ['engineering', /\b(engineers?|engineering|capital (?:projects?|works|planning|delivery)|project manager (?:construction|capital|infrastructure|design)|construction|infrastructure|survey\w*|drafts\w+|cad|design technologist|asset management|technologist|inspector construction|contract administrator|project engineer|utilities coordinator|municipal services|corridor)\b/],
  ['environment', /\b(environment\w*|conservation|ecolog\w+|biolog\w+|climate|sustainab\w+|energy|watershed|natural (?:heritage|resources|areas)|wildlife|forester|hydrogeolog\w+|water resources|naturalist|stewardship|restoration|aquatic (?:biologist|ecologist)|fisheries|geoscien\w+|flood\w*|wetlands?|species|invasive|outdoor education|nature|hydrolog\w+|air quality|remediation|nuclear|radiation protection)\b/],
  ['information-technology', /\b(it|i t|information technology|information systems?|software|developers?|programmer\w*|systems? (?:analyst|administrator|engineer|architect|specialist|support|integrat\w+)|network\w*|cyber\w*|information security|database|data (?:engineer|architect|platform|centre|center)|gis|geomatics|help ?desk|service desk|applications?|devops|cloud|sap|erp|digital(?! (?:communications?|marketing|media|content|engagement))|web|technical support|technology|solutions? architect|business systems|workday|peoplesoft|salesforce|servicenow|scrum|product owner|ux|ui|full stack|telecom\w*|desktop|infrastructure analyst|enterprise architect|automation|scada|business intelligence|machine learning|artificial intelligence|ai)\b/],
  ['finance', /\b(financ\w+|account\w+|payroll|budget\w*|tax\w*|revenue|audit\w*|procurement|purchasing|buyers?|treasury|collections|accounts (?:payable|receivable)|investment\w*|actuar\w+|(?<!high |low |at |fall |falls )risk|insurance|pensions?|billing|controller|comptroller|treasurer|claims|credit|portfolio|underwrit\w+|funding|grants?|economist|cost|supply chain|contracts? (?:specialist|officer|analyst|manager)|sourcing|materials management|capital markets|fund|bookkeep\w+)\b/],
  ['human-resources', /\b(human resources|hr|talent|recruit\w+|labou?r relations|employee (?:relations|experience|services|wellness)|compensation|benefits|health and safety|health safety|occupational health|disability (?:management|case)|learning and development|organizational (?:development|effectiveness|change)|people and culture|people (?:services|operations|partner)|abilit(?:y|ies) (?:management|case)|workforce|equity diversity|diversity equity|inclusion|edi|staffing|attendance|return to work|training (?:specialist|coordinator|officer|advisor)|safety (?:officer|specialist|coordinator|advisor|manager|consultant))\b/],
  ['legal-clerks', /\b(legal|lawyers?|solicitors?|counsel|law clerk|paralegal|clerks? (?:office|department|services)|city clerk|town clerk|municipal clerk|deputy clerk|legislative|records|freedom of information|privacy|council|committee (?:coordinator|clerk)|elections?|prosecut\w+|court\w*|adjudicat\w+|tribunal|registrar|ombuds\w*|integrity|governance|corporate secretary|access and privacy|information management|articling|justice|hearings?|mediator|litigation)\b/],
  ['communications', /\b(communications?|marketing|public (?:relations|engagement|affairs)|media|graphic\w*|social media|engagement|content|writers?|editors?|brand\w*|stakeholder|publicist|creative|multimedia|videograph\w+|photograph\w+|translat\w+|speechwriter|issues management|fundrais\w+|donor|philanthrop\w+|advancement|development officer|alumni|sponsorship|government relations|outreach)\b/],
  ['social-services', /\b(social (?:services?|workers?|work|assistance|housing|development|planning)|case ?(?:workers?|managers?|aide)|child\w* (?:services|protection|care|welfare|and youth|development)|early (?:childhood|years|learning|on)|ece|rece|housing|shelters?|homeless\w*|ontario works|community (?:services|development|outreach|support|worker|programs?|safety|health worker|connector)|settlement|counsell\w+|family (?:support|services|resource|visitor)|employment (?:services|counsellor|specialist|consultant|support)|developmental services|child care|childcare|daycare|youth (?:services|justice|counsellor)|income support|tenant|eligibility|residential (?:counsellor|support)|crisis|peer support|indigenous (?:relations|services|liaison|engagement)|adoption|foster|kinship|protection worker|support worker|intake|victim|newcomer)\b/],
  ['education', /\b(professors?|teachers?|instructors?|faculty|lecturers?|teaching|academic|dean|educational assistant|sessional|tutors?|curriculum|student (?:services|advis\w+|success|life|recruitment|affairs|experience|support|engagement|accounts|awards|records|housing|wellness)|admissions?|enrol\w+|tenure\w*|chair department|pedagog\w+|educator|learning (?:strategist|specialist|designer|technolog\w+)|instructional|invigilat\w+|examin\w+|residence (?:life|don|advisor|services)|co op (?:advisor|coordinator|consultant)|career (?:advisor|educator|services)|international student|principal|school)\b/],
  ['data-policy', /\b(policy|research\w*|analysts?|statistic\w+|data|evaluation|strategic (?:initiatives|planning|policy|advisor)|performance (?:measurement|management|analyst)|intergovernmental|scientists?|strategy|planning analyst|business (?:analyst|planning|improvement|process)|continuous improvement|quality (?:improvement|assurance|specialist|analyst)|lean)\b/],
  ['facilities-trades', /\b(electricians?|plumbers?|carpenters?|millwrights?|hvac|custodi\w+|caretakers?|cleaners?|janitor\w*|facilit(?:y|ies)|building (?:operators?|maintenance|attendant|services|systems|automation|superintendent)|maintenance|trades\w*|welders?|painters?|refrigeration|stationary engineer|property (?:manager|management|maintenance|services)|housekeep\w+|environmental services|power engineer|locksmith|machinist|apprentice|technician|lineperson|line ?(?:man|worker|maintainer)|power line|meter (?:technician|reader)|substation|instrumentation|handy\w+|superintendent|cook|chef|kitchen|food (?:services?|and beverage)|laundry|dietary|barista|server|bartender|concession)\b/],
  ['customer-service', /\b(customer (?:service|experience|care|relations|support)|service (?:representative|ontario|associate|advisor|agent)|call cent\w+|contact cent\w+|client (?:services?|support|care|relations)|reception\w*|front (?:desk|counter)|counter|cashiers?|311|information officer|switchboard|concierge|guest services|retail|sales|store (?:manager|associate|clerk)|box office|greeter|ticket\w*|member services|citizen services)\b/],
  // Generic professional titles with nothing more specific in them.
  ['data-policy', /\b(program (?:advisor|analyst|evaluator|consultant|specialist|manager|officer|lead)|project (?:manager|coordinator|lead|officer|specialist|analyst|director)|advisor|consultant|specialist)\b/],
  ['administration', /\b(administrat\w+|admin|assistants?|clerks?|secretar\w+|coordinators?|office|clerical|data entry|schedul\w+|business support|program support|support (?:staff|officer|assistant|services)|mail|document|typist|transcri\w+|booking)\b/],
  ['leadership', /\b(directors?|executive|chief|head of|deputy|associate vice|avp|senior manager|managers?|supervisors?|team lead\w*|lead)\b/],
];

const SECTOR_FALLBACK: Partial<Record<Sector, string>> = {
  health: 'health-care',
  library: 'libraries-culture',
  conservation: 'environment',
  police: 'police-security',
};

/** In a hospital these categories need one of their own words in the title: a "forensic unit" is a ward, an
 *  "IR technologist" works in imaging, "admissions" is a desk, and "Sub-Regional Planning" is a health programme. */
const HOSPITAL_PROOF: Record<string, RegExp> = {
  'police-security': /\b(security|guards?|protection services|police)\b/,
  engineering: /\b(engineers?|engineering|construction|capital|infrastructure)\b/,
  education: /\b(professors?|lecturers?|teachers?|educators?|faculty|instructors?|school|academic|students?)\b/,
  'building-planning': /\b(building|zoning|real estate|realty|land|property|urban)\b/,
  environment: /\b(environment\w*|sustainab\w+|energy|climate|conservation)\b/,
};

function match(input: string, sector?: Sector, title = input): string | null {
  // Rules are written in the singular; also test the title with simple plurals removed ("Concessions").
  const text = `${input} | ${input.replace(/\b(\w{4,}?)s\b/g, '$1')}`;
  for (const [id, pattern] of RULES) {
    if (sector === 'health' && HOSPITAL_PROOF[id] && !HOSPITAL_PROOF[id].test(title)) continue;
    if (pattern.test(text)) return id;
  }
  return null;
}

export function categorize(title: string, hints: (string | undefined)[] = [], sector?: Sector): string {
  const text = normalizeText(title);
  // "Executive Assistant, Office of the CAO" works for an executive; it is not one.
  const supporting = /\b(assistant|office of|coordinator|analyst|clerk|secretary|advisor to|student|intern)\b/.test(text);
  if (!supporting && TOP_EXECUTIVE.test(text)) return 'leadership';
  const byTitle = match(text, sector);
  // A generic management title says less than the department it sits in.
  if (byTitle && byTitle !== 'leadership' && byTitle !== 'administration' && byTitle !== 'data-policy') return byTitle;
  for (const hint of hints) {
    if (!hint) continue;
    const byHint = match(normalizeText(hint), sector, text);
    if (byHint && byHint !== 'leadership' && byHint !== 'administration' && byHint !== 'data-policy') return byHint;
  }
  return byTitle ?? (sector && SECTOR_FALLBACK[sector]) ?? 'other';
}
