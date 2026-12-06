import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';

test('hosted checkout requires a signed session and same-origin JSON mutations', async () => {
  const handlerPath = '../hosting/gateway.mjs';
  const { default: handler } = await import(handlerPath);
  const prior = process.env.MIRA_OPERATOR_SECRET;
  const secret = randomBytes(32).toString('hex');
  process.env.MIRA_OPERATOR_SECRET = secret;
  async function request(route: string, method = 'GET', body = {}, cookie = '', origin = 'https://mira.example') {
    const headers = new Map<string, string>();
    const res = {
      code: 0, setHeader: (key: string, value: string) => headers.set(key, value),
      status(code: number) { this.code = code; return this; }, json() {},
    };
    await handler({ method, query: { route }, body, headers: { host: 'mira.example', origin, cookie, 'content-type': 'application/json' } }, res);
    return { code: res.code, cookie: headers.get('Set-Cookie') };
  }
  try {
    assert.equal((await request('runs')).code, 401);
    assert.equal((await request('session', 'POST', { password: 'invalid' })).code, 401);
    assert.equal((await request('session', 'POST', { password: secret }, '', 'https://elsewhere.example')).code, 403);
    const login = await request('session', 'POST', { password: secret });
    assert.equal(login.code, 200);
    assert.match(login.cookie!, /Secure; HttpOnly; SameSite=Strict/);
    const session = login.cookie!.split(';')[0];
    assert.equal((await request('session', 'GET', {}, session)).code, 200);
    assert.equal((await request('session', 'GET', {}, session + '0')).code, 401);
    assert.equal((await request('runs', 'POST', {}, session, 'https://elsewhere.example')).code, 403);
    assert.match((await request('logout', 'POST', {}, session)).cookie!, /Max-Age=0/);
  } finally {
    if (prior === undefined) delete process.env.MIRA_OPERATOR_SECRET;
    else process.env.MIRA_OPERATOR_SECRET = prior;
  }
});
