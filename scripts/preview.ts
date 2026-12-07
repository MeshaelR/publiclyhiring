// Serves ./dist locally the way the host does (folder → index.html, unknown path → 404.html).
//   node scripts/preview.ts [--port 4173] [--dir dist]

import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const root = resolve(option('dir', 'dist'));
const port = Number(option('port', '4173'));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  let file = join(root, normalize(path));
  if (!file.startsWith(root)) file = join(root, '404.html');
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!path.endsWith('/')) {
      response.writeHead(308, { location: path + '/' }).end();
      return;
    }
    file = join(file, 'index.html');
  }
  const found = existsSync(file);
  if (!found) file = join(root, '404.html');
  response.writeHead(found ? 200 : 404, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    // The same policy the live site sends (see site/seo.ts), so a blocked script or style shows up here first.
    'content-security-policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  });
  response.end(existsSync(file) ? readFileSync(file) : 'Not found');
}).listen(port, () => console.log(`Preview: http://localhost:${port}/`));
