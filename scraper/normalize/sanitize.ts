// Turns a posting's HTML into a small, safe subset, and into plain text.

import * as cheerio from 'cheerio';

const DROP = 'script,style,iframe,img,svg,form,input,button,select,textarea,object,embed,video,audio,link,meta,noscript,head,title,picture,source,canvas,map,area';
const KEEP = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'em', 'h3', 'h4', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'hr']);
const RENAME: Record<string, string> = { b: 'strong', i: 'em', h1: 'h3', h2: 'h3', h5: 'h4', h6: 'h4' };
const BLOCKS = 'p,div,ul,ol,table,h1,h2,h3,h4,h5,h6,blockquote,section,article,li';
const MAX_HTML = 80_000;

/** Decode entities once more when a feed double-escaped its HTML ("&lt;p&gt;…"). */
export function decodeEntities(value: string): string {
  return cheerio.load(`<textarea>${value.replace(/<\/textarea/gi, '')}</textarea>`, null, false)('textarea').text();
}

export function sanitizeHtml(input: string | undefined): string {
  if (!input || !input.trim()) return '';
  const $ = cheerio.load(`<div id="__root">${input}</div>`, null, false);
  const root = $('#__root');
  root.find(DROP).remove();
  root.contents().filter((_, node) => node.type === 'comment').remove();
  root.find('*').contents().filter((_, node) => node.type === 'comment').remove();

  // Walk deepest-first so unwrapping a parent never orphans work on its children.
  const elements = root.find('*').toArray().reverse();
  for (const node of elements) {
    const el = $(node);
    let tag = node.tagName.toLowerCase();
    if (RENAME[tag]) {
      node.tagName = RENAME[tag];
      tag = RENAME[tag];
    }
    if (tag === 'div' || tag === 'section' || tag === 'article') {
      if (el.children(BLOCKS).length === 0 && el.text().trim()) node.tagName = 'p';
      else el.replaceWith(el.contents());
      tag = node.tagName;
      if (tag !== 'p') continue;
    }
    if (!KEEP.has(tag)) {
      el.replaceWith(el.contents());
      continue;
    }
    const href = tag === 'a' ? (el.attr('href') ?? '').trim() : '';
    for (const name of Object.keys(node.attribs ?? {})) el.removeAttr(name);
    if (tag === 'a') {
      if (/^(https?:\/\/|mailto:)/i.test(href)) el.attr('href', href).attr('rel', 'nofollow noopener');
      else el.replaceWith(el.contents());
    }
  }

  // Drop elements left empty, then tidy whitespace.
  for (let pass = 0; pass < 3; pass++) {
    root.find('p,li,strong,em,h3,h4,ul,ol,a,blockquote,td,th,tr,table').each((_, node) => {
      const el = $(node);
      if (node.tagName === 'td' || node.tagName === 'th') return;
      if (!el.text().replace(/\u00a0/g, ' ').trim() && el.find('br,hr').length === 0) el.remove();
    });
  }
  let html = (root.html() ?? '')
    .replace(/\u00a0|&nbsp;/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/(<br\s*\/?>\s*){3,}/gi, '<br><br>')
    .replace(/<p>\s*(<br\s*\/?>\s*)+/gi, '<p>')
    .replace(/(\s*<br\s*\/?>)+\s*<\/p>/gi, '</p>')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  // Bare text with no block markup at all: wrap it so it renders as paragraphs.
  if (html && !/<(p|ul|ol|table|h3|h4|blockquote)\b/i.test(html)) {
    html = html.split(/(?:<br\s*\/?>\s*){2,}|\n{2,}/i).map((part) => part.trim()).filter(Boolean).map((part) => `<p>${part}</p>`).join('\n');
  }
  if (html.length > MAX_HTML) html = sanitizeHtml(html.slice(0, html.lastIndexOf('</p>', MAX_HTML) + 4 || MAX_HTML));
  return html;
}

/** Plain text of an HTML fragment, with block boundaries turned into line breaks. */
export function htmlToText(html: string | undefined): string {
  if (!html) return '';
  const spaced = html
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/table|\/ul|\/ol)\b[^>]*>/gi, '$&\n')
    .replace(/<(p|div|li|h[1-6]|ul|ol|table|tr|blockquote)\b[^>]*>/gi, '\n$&')
    .replace(/<\/t[dh]>/gi, ' ');
  return cheerio.load(`<div>${spaced}</div>`, null, false)('div').first().text()
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** A sentence-like opening for feeds and fallbacks, skipping "Label: value" header lines. */
export function makeExcerpt(text: string, maxLength = 220): string {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const label = (line: string) => /:$/.test(line) || /^[^.!?]{0,40}:/.test(line);
  const prose = lines.find((line) => line.split(' ').length >= 12 && !label(line))
    ?? lines.find((line) => line.length >= 60 && !/:$/.test(line))
    ?? '';
  if (prose.length <= maxLength) return prose;
  const cut = prose.slice(0, maxLength);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 80)).replace(/[,;:\-–]$/, '') + '…';
}
