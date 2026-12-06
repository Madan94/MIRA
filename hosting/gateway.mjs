import { createHash, randomBytes } from 'node:crypto';
import { Sandbox } from '@vercel/sandbox';

const cookieName = '__Host-mira-visitor';
const order = /^runs\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}(?:\/(?:evaluate|request|pay-terms|pay|check|dataset))?$/;
const funding = /^signet\/accounts(?:\/[a-f\d]{64})?$/i;

export function visitorDirectory(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return undefined;
  return '/mnt/mira/state/visitors/' + createHash('sha256').update(token).digest('hex');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const path = req.query.route;
  const method = req.method;
  if (method === 'POST' && (req.headers.origin !== 'https://' + req.headers.host || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''))) {
    return res.status(403).json({ error: 'Submit this action from the MIRA workspace.' });
  }
  const limit = typeof path === 'string' && order.test(path) && path.endsWith('/pay') ? 65_536 : 4096;
  if (method === 'POST' && Buffer.byteLength(JSON.stringify(req.body ?? {})) > limit) return res.status(413).json({ error: 'Request is too large.' });
  const token = (req.headers.cookie ?? '').split(';').map(item => item.trim()).find(item => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const directory = visitorDirectory(token);
  if (path === 'session' && method === 'POST') {
    const visitor = directory ? token : randomBytes(32).toString('hex');
    res.setHeader('Set-Cookie', cookieName + '=' + visitor + '; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Strict');
    return res.status(200).json({ ready: true });
  }
  if (!directory) return res.status(401).json({ error: 'Open the workspace to start a browser session.' });
  if (typeof path !== 'string' || !['GET', 'POST'].includes(method) || !(path === 'runs' || funding.test(path) || order.test(path))) {
    return res.status(404).json({ error: 'Endpoint not found.' });
  }
  try {
    const backend = await Sandbox.get({ name: 'mira-checkout' });
    const command = await backend.runCommand({
      cmd: 'flock', cwd: '/vercel/mira-current',
      args: ['-w', '60', '/tmp/mira-checkout-' + directory.split('/').at(-1) + '.lock', 'node', '--import', 'tsx', 'scripts/checkout-request.ts', method, '/api/' + path, method === 'POST' ? JSON.stringify(req.body ?? {}) : ''],
      env: { MIRA_STATE_DIR: directory, MIRA_FLOCKED_WORKER: '1' },
    });
    if (command.exitCode !== 0) throw new Error('Checkout worker unavailable');
    const result = JSON.parse(await command.stdout());
    if (result.filename) {
      res.setHeader('Content-Disposition', 'attachment; filename="' + result.filename + '"');
      res.setHeader('Content-Type', 'application/json');
      return res.status(result.status).send(result.body);
    }
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('Hosted checkout unavailable', error.name, error.status ?? '');
    return res.status(503).json({ error: 'Checkout backend unavailable. Reopen the order and check its status before retrying.' });
  }
}
