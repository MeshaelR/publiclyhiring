// Shared types for the scraper and the site generator.

export type Sector =
  | 'municipal' | 'provincial' | 'federal' | 'health' | 'education' | 'police'
  | 'transit' | 'utility' | 'library' | 'conservation' | 'housing' | 'social';

/** One entry in sources/employers.json. */
export interface Employer {
  id: string;
  name: string;
  /** Short display name where the full one is long, e.g. "TRCA". */
  short?: string;
  sector: Sector;
  /** Finer label shown on the employer page, e.g. "City", "Hospital", "Crown agency". */
  kind: string;
  /** Home place id from sources/places.json. Jobs with no usable location land here. */
  place: string;
  careersUrl: string;
  /** Adapter name, or "link-only" when postings are not collected. */
  adapter: string;
  params?: Record<string, unknown>;
  /** Province- or country-wide employer: a posting must name a place inside the coverage area to be kept. */
  wide?: boolean;
  /** Why a source is link-only, shown on /sources/. */
  note?: string;
  enabled?: boolean;
}

/** What an adapter returns for one posting, before normalising. */
export interface RawJob {
  /** The source system's own id for the posting. Must be stable between runs. */
  sourceId: string;
  /** Public URL of the posting on the employer's site (where people apply). */
  url: string;
  title: string;
  descriptionHtml?: string;
  locationRaw?: string;
  /** ISO date (YYYY-MM-DD) when the source gives one. */
  postedAt?: string;
  closesAt?: string;
  typeRaw?: string;
  salaryRaw?: string;
  reqId?: string;
  categoryRaw?: string;
  department?: string;
  /** Set by an adapter that skipped the detail fetch for a posting it already knows. */
  partial?: boolean;
}

export interface AdapterResult {
  jobs: RawJob[];
  /** Total the source itself reports, when it does. Used to detect partial reads. */
  reportedTotal?: number;
  /** Why an empty result is believable, e.g. "api total=0". Required when jobs is empty. */
  evidence?: string;
}

export interface AdapterContext {
  http: import('./http.ts').Http;
  employer: Employer;
  params: Record<string, any>;
  /** True when this posting is already stored with a description, so detail fetches can be skipped. */
  known: (sourceId: string) => boolean;
  log: (msg: string) => void;
}

export interface Adapter {
  name: string;
  /** Read the list of open postings. May return descriptions directly when the list carries them. */
  list: (ctx: AdapterContext) => Promise<AdapterResult>;
  /** Fill in description and other detail for one posting. Called only for postings not yet stored. */
  detail?: (ctx: AdapterContext, job: RawJob) => Promise<RawJob>;
}

export interface Salary {
  min: number;
  max: number;
  unit: 'hour' | 'year';
  /** Comparable yearly figures (hourly × 1,820 hours, i.e. 35 h × 52 weeks). */
  annualMin: number;
  annualMax: number;
}

export type JobType = 'full-time' | 'part-time' | 'contract' | 'temporary' | 'seasonal' | 'casual' | 'student' | 'volunteer';

/** A posting as stored in data/state/<employer>.json and used by the site. */
export interface Job {
  /** Site-wide id, also the last URL segment: `${slug}-${localId}`. */
  key: string;
  employerId: string;
  sourceId: string;
  localId: string;
  slug: string;
  url: string;
  title: string;
  titleRaw: string;
  placeId: string;
  placeRaw: string;
  workMode: 'onsite' | 'hybrid' | 'remote' | null;
  types: JobType[];
  student: boolean;
  french: boolean;
  /** Set when the posting itself is written in French. */
  lang?: 'fr';
  salary: Salary | null;
  category: string;
  reqId: string | null;
  postedAt: string | null;
  /** Date this site first saw the posting. */
  firstSeen: string;
  closesAt: string | null;
  /** Plain-text opening of the description, for cards and meta descriptions. */
  excerpt: string;
  descHash: string | null;
  descLen: number;
  /** Short source fields kept so a posting can be re-classified without fetching it again. */
  typeRaw?: string;
  salaryRaw?: string;
  catRaw?: string;
  /** Date the posting's full detail was last fetched. */
  checked?: string;
  /** Seen on the employer's very first successful read: not flagged "new". */
  bootstrap?: boolean;
  /** Consecutive successful reads of the source in which this posting was missing. */
  miss?: number;
}

export interface EmployerState {
  employerId: string;
  jobs: Job[];
}

export interface SourceHealth {
  status: 'ok' | 'failed' | 'link-only' | 'never-run';
  lastAttempt: string | null;
  lastOk: string | null;
  open: number;
  failures: number;
  error?: string;
  errorKind?: string;
  /** Open-posting counts from recent successful reads, newest last. */
  history: number[];
  /** Postings read but left out because they are outside the coverage area. */
  dropped?: number;
  /** A sudden large fall in postings is held back for one run; this is the count seen when it was. */
  heldDrop?: number;
}

export type ErrorKind = 'Blocked' | 'RobotsDisallowed' | 'StructureChanged' | 'HttpError' | 'Timeout' | 'Suspect';

export class ScrapeError extends Error {
  kind: ErrorKind;
  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.kind = kind;
    this.name = 'ScrapeError';
  }
}
