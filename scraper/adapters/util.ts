// Small helpers shared by adapters.

import * as cheerio from 'cheerio';
import { ScrapeError } from '../types.ts';

export const loadHtml = (html: string) => cheerio.load(html);
export const loadXml = (xml: string) => cheerio.load(xml, { xml: true });

export function absoluteUrl(href: string | undefined, base: string): string {
  if (!href) return '';
  try {
    return new URL(href.trim(), base).toString();
  } catch {
    return '';
  }
}

export const clean = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim();

/** Throw the "the page no longer looks like we expect" error. */
export function structureChanged(message: string): never {
  throw new ScrapeError('StructureChanged', message);
}

/** Parse JSON, treating an HTML or empty body as a structure change rather than a crash. */
export function parseJson<T = any>(text: string, what: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return structureChanged(`${what}: expected JSON, got ${text.trim().slice(0, 40) || 'an empty body'}`);
  }
}

/** ISO date `days` before `today`. */
export function daysAgo(today: string, days: number): string {
  return new Date(Date.parse(today + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
}

/** Query-string value from a URL, or ''. */
export function queryParam(url: string, name: string): string {
  try {
    const params = new URL(url).searchParams;
    for (const [key, value] of params) if (key.toLowerCase() === name.toLowerCase()) return value;
  } catch { /* not a URL */ }
  return '';
}
