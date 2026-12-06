import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Sandbox } from '@vercel/sandbox';

const cookieName = '__Host-mira-session';
const lifetime = 8 * 60 * 60;
const cookieFlags = '; Path=/; Secure; HttpOnly; SameSite=Strict';
const order = /^runs\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}(?:\/(?:evaluate|request|pay|check|dataset))?$/;
const digest = text => createHash('sha256').update(text).digest();
const signature = (payload, secret) => createHmac('sha256', secret).update(payload).digest('hex');

function authenticated(cookies, secret) {
  const value = cookies.split(';').map(item => item.trim()).find(item => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const match = /^(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(value ?? '');
  if (!match || Number(match[1]) <= Date.now() / 1000) return false;
  return timingSafeEqual(Buffer.from(match[3], 'hex'), Buffer.from(signature(match[1] + '.' + match[2], secret), 'hex'));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const secret = process.env.MIRA_OPERATOR_SECRET;
  if (!secret || secret.length < 32) return res.status(503).json({ error: 'Operator access is unavailable.' });
  const path = req.query.route;
  const method = req.method;
  if (method === 'POST' && (req.headers.origin !== 'https://' + req.headers.host || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''))) {
    return res.status(403).json({ error: 'Submit this action from the MIRA workspace.' });
  }
  if (method === 'POST' && Buffer.byteLength(JSON.stringify(req.body ?? {})) > 4096) return res.status(413).json({ error: 'Request is too large.' });
  if (path === 'session' && method === 'POST') {
    const password = req.body?.password;
    if (typeof password !== 'string' || !timingSafeEqual(digest(password), digest(secret))) return res.status(401).json({ error: 'Incorrect operator password.' });
    const payload = (Math.floor(Date.now() / 1000) + lifetime) + '.' + randomBytes(16).toString('hex');
    res.setHeader('Set-Cookie', cookieName + '=' + payload + '.' + signature(payload, secret) + '; Max-Age=' + lifetime + cookieFlags);
    return res.status(200).json({ authenticated: true });
  }
  if (!authenticated(req.headers.cookie ?? '', secret)) return res.status(401).json({ error: 'Sign in to the operator workspace.' });
  if (path === 'session' && method === 'GET') return res.status(200).json({ authenticated: true });
  if (path === 'logout' && method === 'POST') {
    res.setHeader('Set-Cookie', cookieName + '=; Max-Age=0' + cookieFlags);
    return res.status(200).json({ authenticated: false });
  }
  if (typeof path !== 'string' || !['GET', 'POST'].includes(method) || !(path === 'runs' || path === 'signet/accounts' || order.test(path))) {
    return res.status(404).json({ error: 'Endpoint not found.' });
  }
  try {
    const backend = await Sandbox.get({ name: 'mira-checkout' });
    const command = await backend.runCommand({
      cmd: 'flock', cwd: '/vercel/mira-current',
      args: ['-w', '60', '/tmp/mira-checkout.lock', 'node', '--import', 'tsx', 'scripts/checkout-request.ts', method, '/api/' + path, method === 'POST' ? JSON.stringify(req.body ?? {}) : ''],
      env: { MIRA_STATE_DIR: '/mnt/mira/state', MIRA_FLOCKED_WORKER: '1' },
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
