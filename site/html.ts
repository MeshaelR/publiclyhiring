// Tiny HTML templating: html`<p>${value}</p>` escapes every interpolated value unless it is already
// markup (another html`…` result or raw("…")). Arrays are joined; null, undefined and false render as nothing.

import { escapeHtml } from './shared/text.js';

export class Safe {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export const raw = (value: string): Safe => new Safe(value);

function render(value: unknown): string {
  if (value === null || value === undefined || value === false || value === true) return '';
  if (value instanceof Safe) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');
  return escapeHtml(String(value));
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): Safe {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Safe(out);
}

/** A JSON-LD <script> block. "<" is escaped so posting text can never close the script element. */
export function jsonLd(data: unknown): Safe {
  return new Safe(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`);
}

/** Escape text for XML (feeds and sitemaps). */
export function xml(value: unknown): string {
  return String(value ?? '').replace(/[<>&'"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[ch]!);
}
