// Polite fetch layer: one request at a time per site with a minimum gap, robots.txt obeyed,
// an honest User-Agent, timeouts, and a small number of retries for transient failures.

import { ALLOW_ALL, DISALLOW_ALL, isAllowed, parseRobots, type RobotsRules } from './robots.ts';
import { ScrapeError } from './types.ts';

export const BOT_TOKEN = 'PublicJobsBot';
export const USER_AGENT = `Mozilla/5.0 (compatible; ${BOT_TOKEN}/1.0; +https://publicjobs.meshrahman.com/about/#bot)`;

export interface HttpOptions {
  userAgent?: string;
  /** Minimum gap between requests to the same host. */
  minDelayMs?: number;
  timeoutMs?: number;
  retries?: number;
  respectRobots?: boolean;
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  /** Statuses besides 2xx that should be returned to the caller instead of thrown. */
  okStatuses?: number[];
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  /** Final URL after redirects. */
  url: string;
  text: string;
  headers: Headers;
  json: <T = any>() => T;
}

const MAX_BODY_BYTES = 40 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/** Text of a response body, in the encoding the response (or the document's own first lines) declares. */
export function decodeBody(buffer: ArrayBuffer, contentType: string | null): string {
  const head = new TextDecoder('latin1').decode(buffer.slice(0, 1024));
  const declared =
    /charset\s*=\s*"?([\w-]+)/i.exec(contentType ?? '')?.[1] ??
    /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([\w-]+)/i.exec(head)?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  if (declared && !/^utf-?8$/i.test(declared)) {
    try {
      return new TextDecoder(declared.toLowerCase()).decode(buffer);
    } catch {
      // An encoding name this runtime does not know: fall through to UTF-8.
    }
  }
  return new TextDecoder('utf-8').decode(buffer);
}
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class Http {
  readonly userAgent: string;
  private readonly minDelayMs: number;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly respectRobots: boolean;
  private chains = new Map<string, Promise<unknown>>();
  private lastStart = new Map<string, number>();
  private robots = new Map<string, Promise<RobotsRules>>();
  private pausedUntil = new Map<string, number>();
  private pace = new Map<string, number>();
  requests = 0;

  constructor(options: HttpOptions = {}) {
    this.userAgent = options.userAgent ?? USER_AGENT;
    this.minDelayMs = options.minDelayMs ?? 1000;
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.retries = options.retries ?? 2;
    this.respectRobots = options.respectRobots ?? true;
  }

  get(url: string, options: RequestOptions = {}): Promise<HttpResponse> {
    return this.request(url, { ...options, method: 'GET' });
  }

  postJson(url: string, body: unknown, options: RequestOptions = {}): Promise<HttpResponse> {
    return this.request(url, {
      ...options,
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', accept: 'application/json', ...options.headers },
    });
  }

  postForm(url: string, fields: Record<string, string>, options: RequestOptions = {}): Promise<HttpResponse> {
    return this.request(url, {
      ...options,
      method: 'POST',
      body: new URLSearchParams(fields).toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...options.headers },
    });
  }

  /** Robots rules for an origin, fetched once per run. */
  rulesFor(origin: string): Promise<RobotsRules> {
    let pending = this.robots.get(origin);
    if (!pending) {
      pending = this.fetchRobots(origin);
      this.robots.set(origin, pending);
    }
    return pending;
  }

  async allowed(url: string): Promise<boolean> {
    if (!this.respectRobots) return true;
    const u = new URL(url);
    return isAllowed(await this.rulesFor(u.origin), u.pathname + u.search);
  }

  private async fetchRobots(origin: string): Promise<RobotsRules> {
    const host = new URL(origin).host;
    let problem = 'unreachable';
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this.schedule(host, 0, () => this.fetchOnce(origin + '/robots.txt', { method: 'GET', timeoutMs: 15000 }));
        if (res.status >= 200 && res.status < 300) {
          // A 200 that is really an HTML page (login screen, "come back soon") carries no rules.
          if (/^\s*</.test(res.text)) return ALLOW_ALL;
          return parseRobots(res.text, BOT_TOKEN);
        }
        if (res.status !== 429 && res.status < 500) return ALLOW_ALL; // 4xx: no robots file, so no restrictions (RFC 9309).
        problem = `status ${res.status}`;
        if (res.status === 429) this.slowDown(host, 20000);
      } catch (error) {
        problem = (error as Error)?.name === 'TimeoutError' ? 'timeout' : 'unreachable';
      }
      await sleep(4000 * (attempt + 1));
    }
    // Could not read the rules: leave the host alone for this run (RFC 9309 treats this as "disallow").
    return { ...DISALLOW_ALL, unavailable: problem };
  }

  /**
   * Requests are spaced per site, not per hostname: every tenant of a hosted career system
   * (x.wd3.myworkdayjobs.com, y.wd3.myworkdayjobs.com…) shares one queue, so the vendor sees one polite visitor.
   */
  private groupOf(host: string): string {
    const labels = host.toLowerCase().split('.');
    // Workday runs separate clusters (wd3, wd10…) that throttle independently: one queue per cluster.
    if (/^wd\d+$/.test(labels.at(-3) ?? '') && labels.at(-2) === 'myworkdayjobs') return labels.slice(-3).join('.');
    const twoPartSuffix = /^(on|qc|bc|ab|gc|co|com|org|net|gov|ac)\.[a-z]{2}$/.test(labels.slice(-2).join('.'));
    return labels.slice(twoPartSuffix ? -3 : -2).join('.');
  }

  /** After a "too many requests" answer: pause the site's queue and halve its pace for the rest of the run. */
  private slowDown(host: string, pauseMs: number): void {
    const group = this.groupOf(host);
    this.pausedUntil.set(group, Math.max(this.pausedUntil.get(group) ?? 0, Date.now() + pauseMs));
    this.pace.set(group, Math.min((this.pace.get(group) ?? this.minDelayMs) * 2, 8000));
  }

  private schedule<T>(host: string, extraDelayMs: number, task: () => Promise<T>): Promise<T> {
    const group = this.groupOf(host);
    const previous = this.chains.get(group) ?? Promise.resolve();
    const run = previous.then(async () => {
      const gap = Math.max(this.pace.get(group) ?? this.minDelayMs, extraDelayMs);
      const wait = Math.max((this.lastStart.get(group) ?? 0) + gap, this.pausedUntil.get(group) ?? 0) - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastStart.set(group, Date.now());
      return task();
    });
    this.chains.set(group, run.then(() => undefined, () => undefined));
    return run;
  }

  private async fetchOnce(url: string, options: RequestOptions): Promise<HttpResponse> {
    this.requests++;
    const res = await fetch(url, {
      method: options.method ?? 'GET',
      body: options.body,
      // Redirects are followed by request(), so each hop is checked against robots.txt and paced like any other.
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs ?? this.timeoutMs),
      headers: {
        'user-agent': this.userAgent,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.9,*/*;q=0.8',
        'accept-language': 'en-CA,en;q=0.9',
        ...options.headers,
      },
    });
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_BODY_BYTES) throw new ScrapeError('HttpError', `response too large from ${url}`);
    const text = decodeBody(buffer, res.headers.get('content-type'));
    return { status: res.status, url, text, headers: res.headers, json: () => JSON.parse(text) };
  }

  async request(url: string, options: RequestOptions = {}, hops = 0): Promise<HttpResponse> {
    const u = new URL(url);
    let crawlDelayMs = 0;
    let rules: RobotsRules | null = null;
    if (this.respectRobots) {
      rules = await this.rulesFor(u.origin);
      if (rules.unavailable) {
        throw new ScrapeError(rules.unavailable === 'status 429' ? 'Blocked' : 'HttpError', `robots.txt on ${u.host} could not be read (${rules.unavailable}); skipped for this run`);
      }
      if (!isAllowed(rules, u.pathname + u.search)) {
        throw new ScrapeError('RobotsDisallowed', `robots.txt disallows ${u.pathname} on ${u.host}`);
      }
      crawlDelayMs = Math.min((rules.crawlDelay ?? 0) * 1000, 10000);
    }

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      try {
        const res = await this.schedule(u.host, crawlDelayMs, async () => {
          // A redirect within the same site is followed in this same turn of the site's queue, after the usual
          // pause. Some sites hand out a session address this way, and another request slipping in between
          // (several employers share one career system) sends the visitor round again.
          let current = await this.fetchOnce(url, options);
          while (hops < MAX_REDIRECTS && (options.method ?? 'GET') === 'GET') {
            const target = current.status >= 300 && current.status < 400 ? current.headers.get('location') : null;
            const next = target ? new URL(target, current.url) : null;
            if (!next || next.origin !== u.origin) break;
            if (rules && !isAllowed(rules, next.pathname + next.search)) {
              throw new ScrapeError('RobotsDisallowed', `robots.txt disallows ${next.pathname} on ${next.host}`);
            }
            hops++;
            const group = this.groupOf(u.host);
            await sleep(Math.max(this.pace.get(group) ?? this.minDelayMs, crawlDelayMs));
            this.lastStart.set(group, Date.now());
            current = await this.fetchOnce(next.href, options);
          }
          return current;
        });
        if ((res.status >= 200 && res.status < 300) || options.okStatuses?.includes(res.status)) return res;
        const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
        if (location) {
          if (hops >= MAX_REDIRECTS) throw new ScrapeError('HttpError', `too many redirects from ${u.host}${u.pathname}`);
          const next = new URL(location, res.url);
          if (next.protocol !== 'https:' && next.protocol !== 'http:') throw new ScrapeError('HttpError', `redirect to ${next.protocol} from ${u.host}${u.pathname}`);
          // As a browser does: a redirected form post becomes a plain GET, except for 307/308.
          const keepMethod = res.status === 307 || res.status === 308;
          if (keepMethod) return this.request(next.href, options, hops + 1);
          const { body, method, headers, ...rest } = options;
          const kept = Object.fromEntries(Object.entries(headers ?? {}).filter(([name]) => name.toLowerCase() !== 'content-type'));
          return this.request(next.href, { ...rest, method: 'GET', headers: kept }, hops + 1);
        }
        if (res.status === 401 || res.status === 403) {
          throw new ScrapeError('Blocked', `${res.status} from ${u.host}${u.pathname}`);
        }
        if (res.status === 429 || res.status >= 500) {
          lastError = new ScrapeError(res.status === 429 ? 'Blocked' : 'HttpError', `${res.status} from ${u.host}${u.pathname}`);
          const retryAfter = Number(res.headers.get('retry-after'));
          const pause = Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5000 * (attempt + 1), 60000);
          if (res.status === 429) this.slowDown(u.host, pause);
          else await sleep(pause);
          continue;
        }
        throw new ScrapeError('HttpError', `${res.status} from ${u.host}${u.pathname}`);
      } catch (error) {
        if (error instanceof ScrapeError) throw error; // Blocked / 4xx: retrying will not help.
        const name = (error as Error)?.name;
        lastError = new ScrapeError(
          name === 'TimeoutError' || name === 'AbortError' ? 'Timeout' : 'HttpError',
          `${name === 'TimeoutError' ? 'timeout' : (error as Error)?.message ?? 'network error'} for ${u.host}${u.pathname}`,
        );
        await sleep(1500 * (attempt + 1));
      }
    }
    throw lastError instanceof Error ? lastError : new ScrapeError('HttpError', `request failed for ${url}`);
  }
}
