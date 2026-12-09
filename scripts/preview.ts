// Serves the built site the way the host does (folder → index.html, unknown path → 404.html).
//   node scripts/preview.ts [--port 4173] [--dir dist] [--host 0.0.0.0] [--base /publiclyhiring]
// scripts/homelab.ts uses the same server to run the site on your own machine.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.ics': 'text/calendar; charset=utf-8', '.woff2': 'font/woff2',
};

// The same policy the live site sends (see site/seo.ts), so a blocked script or style shows up here first.
const HEADERS = {
  'content-security-policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

/** Shown while there is no built site yet (the first collection on a new machine). */
const WAITING = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="30"><title>Public Jobs, starting up</title>
<body style="font:18px/1.5 system-ui,sans-serif;max-width:36rem;margin:15vh auto;padding:0 1rem;background:#0c0c0e;color:#e4e4e7">
<h1>Collecting postings for the first time</h1><p>This takes about half an hour. The page reloads by itself.</p></body></html>`;

export interface SiteServerOptions {
  /** Folder holding the built site. Looked up on every request, so it can be swapped for a new build at any time. */
  root: string;
  /** Path the site is served under ('' = the root), as on a GitHub Pages project site. */
  base?: string;
  /** Extra answers ahead of the files, e.g. a status endpoint; return true when handled. */
  extra?: (path: string, response: ServerResponse) => boolean;
}

export function createSiteServer({ root, base: prefix = '', extra }: SiteServerOptions): Server {
  const base = resolve(root);
  return createServer((request: IncomingMessage, response: ServerResponse) => {
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    } catch {
      response.writeHead(400).end('Bad request');
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    if (extra?.(path, response)) return;
    if (prefix) {
      if (path === '/' || path === prefix) {
        response.writeHead(308, { location: prefix + '/' }).end();
        return;
      }
      path = path.startsWith(prefix + '/') ? path.slice(prefix.length) : '/404.html';
    }
    if (!existsSync(join(base, 'index.html'))) {
      response.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'retry-after': '30' }).end(WAITING);
      return;
    }
    let file = join(base, normalize(path));
    if (file !== base && !file.startsWith(base + sep)) file = join(base, '404.html');
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!path.endsWith('/')) {
        response.writeHead(308, { location: prefix + path + '/' }).end();
        return;
      }
      file = join(file, 'index.html');
    }
    const found = existsSync(file);
    if (!found) file = join(base, '404.html');
    let body: Buffer;
    try {
      body = readFileSync(file);
    } catch {
      // The site is being swapped for a new build this very moment.
      response.writeHead(503, { 'retry-after': '2' }).end();
      return;
    }
    // File names under /assets/ change with their content; /data/ holds the search index under a versioned name.
    const immutable = found && (path.startsWith('/assets/') || path.startsWith('/data/') || path.startsWith('/fonts/'));
    response.writeHead(found ? 200 : 404, {
      ...HEADERS,
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
  const port = Number(option('port', '4173'));
  const host = option('host', 'localhost');
  createSiteServer({ root: option('dir', 'dist'), base: option('base', '').replace(/\/+$/, '') }).listen(port, host, () => console.log(`Preview: http://${host}:${port}/`));
}
