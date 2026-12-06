import { createReadStream, existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { dispatchCheckout } from './routes.ts';
import { root, stateDir } from './storage.ts';

const dev = process.argv.includes('--dev');
const port = Number(process.env.MIRA_PORT ?? 8787);
const host = '127.0.0.1';
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a local MIRA_PORT between 1024 and 65535.');
const dist = join(root, 'dist');
if (!dev && !existsSync(join(dist, 'index.html'))) throw new Error('Run pnpm build first.');
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const validHosts = new Set([`${host}:${port}`, `localhost:${port}`]);
const server = createServer(handler);
const vite = dev ? await (await import('vite')).createServer({
  server: { middlewareMode: true, hmr: { server }, fs: { deny: [
    '.env', '.env.*', '*.{crt,pem,key,p12}', '**/.git/**', '**/.agents/**', '**/.codex/**', '**/.aws/**',
    '**/.mira/**', '**/.venv/**', `${stateDir.replaceAll('\\', '/')}/**`,
  ] } },
  appType: 'spa',
}) : undefined;

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function body(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > limit) throw new Error('Checkout request exceeds the supported size.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function api(request: IncomingMessage, response: ServerResponse, path: string) {
  if (request.method === 'POST') {
    if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) return json(response, 403, { error: 'Checkout actions are available only from the local workspace.' });
    if (!request.headers['content-type']?.startsWith('application/json')) return json(response, 415, { error: 'Send JSON checkout settings.' });
  }
  let input;
  const limit = /^\/api\/runs\/[\da-f-]{36}\/pay$/.test(path) ? 65_536 : 4096;
  try { input = request.method === 'POST' ? await body(request, limit) : undefined; }
  catch { return json(response, 400, { error: 'Invalid checkout settings.' }); }
  const result = await dispatchCheckout(request.method ?? '', path, input);
  if (result.filename) response.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  if (result.filename) {
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(result.body);
  } else json(response, result.status, result.body);
}

async function handler(request: IncomingMessage, response: ServerResponse) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (!request.headers.host || !validHosts.has(request.headers.host)) return json(response, 403, { error: 'Open this workspace on the loopback address.' });
  try {
    const path = new URL(request.url ?? '/', `http://${host}:${port}`).pathname;
    if (path.startsWith('/api/')) return await api(request, response, path);
    if (vite) return vite.middlewares(request, response);
    if (request.method !== 'GET' && request.method !== 'HEAD') return json(response, 405, { error: 'Unsupported method.' });
    const relative = ['/', '/workspace', '/workspace/', '/demo', '/demo/'].includes(path) ? '/index.html' : path;
    if (!/^\/(?:assets\/[\w.-]+|mira-hero\.webp|mira-logo\.png|favicon\.svg|index\.html)$/.test(relative)) return json(response, 404, { error: 'Page not found.' });
    const pathOnDisk = join(dist, relative);
    if (!existsSync(pathOnDisk)) return json(response, 404, { error: 'Asset not found.' });
    response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    response.setHeader('Content-Type', mime[extname(pathOnDisk)] ?? 'application/octet-stream');
    response.setHeader('Cache-Control', relative.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (request.method === 'HEAD') return response.end();
    createReadStream(pathOnDisk).pipe(response);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    if (!response.headersSent) json(response, 500, { error: 'The local workspace could not serve this request.' });
  }
}

server.listen(port, host, () => console.log(`MIRA is available at http://${host}:${port}`));
