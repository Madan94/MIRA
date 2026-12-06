import { createReadStream, existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { analyzeCheckout, checkoutAction, nativeAccounts, readPurchasedDataset } from './checkout.ts';
import { validatePolicy } from './procurement.ts';
import { listRuns, readRun, root, stateDir } from './storage.ts';

const dev = process.argv.includes('--dev');
const port = Number(process.env.MIRA_PORT ?? 8787);
const host = '127.0.0.1';
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a local MIRA_PORT between 1024 and 65535.');
const dist = join(root, 'dist');
if (!dev && !existsSync(join(dist, 'index.html'))) throw new Error('Run pnpm build first.');
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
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

async function body(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 4096) throw new Error('Run settings exceed the supported size.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function api(request: IncomingMessage, response: ServerResponse, path: string) {
  if (request.method === 'GET' && path === '/api/signet/accounts') {
    try { json(response, 200, await nativeAccounts()); }
    catch (error) { json(response, 502, { error: error instanceof Error ? error.message : 'Unable to read Signet balances.' }); }
    return;
  }
  if (request.method === 'GET' && path === '/api/runs') {
    json(response, 200, listRuns().slice(0, 50).map(({ id, mode, status, date, policy, funds, diagnosis, selected, native }) =>
      ({ id, mode, status, date, policy, funds, digit: diagnosis?.weakestDigit, selected, native: Boolean(native) })));
    return;
  }
  const dataset = /^\/api\/runs\/([\da-f-]{36})\/dataset$/.exec(path);
  if (request.method === 'GET' && dataset) {
    const raw = readPurchasedDataset(dataset[1]);
    if (!raw) return json(response, 404, { error: 'Training pack is available after confirmed payment.' });
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="mira-training-${dataset[1]}.json"` });
    response.end(raw);
    return;
  }
  if (request.method === 'GET' && path.startsWith('/api/runs/')) {
    const run = readRun(path.slice('/api/runs/'.length));
    json(response, run ? 200 : 404, run ?? { error: 'Run not found.' });
    return;
  }
  const action = /^\/api\/runs\/([\da-f-]{36})\/(evaluate|request|pay|check)$/.exec(path);
  if (request.method === 'POST' && (path === '/api/runs' || action)) {
    if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) return json(response, 403, { error: 'Checkout actions are available only from the local workspace.' });
    if (!request.headers['content-type']?.startsWith('application/json')) return json(response, 415, { error: 'Send JSON checkout settings.' });
    try {
      const input = await body(request);
      const run = action ? await checkoutAction(action[1], action[2], input?.authorization) : await analyzeCheckout(validatePolicy(input));
      json(response, action ? 200 : 201, run);
    } catch (error) {
      json(response, 400, { error: error instanceof Error ? error.message : 'Unable to complete the checkout action.' });
    }
    return;
  }
  json(response, 404, { error: 'Endpoint not found.' });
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
    if (!/^\/(?:assets\/[\w.-]+|mira-hero\.webp|favicon\.svg|index\.html)$/.test(relative)) return json(response, 404, { error: 'Page not found.' });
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
