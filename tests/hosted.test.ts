import assert from 'node:assert/strict';
import test from 'node:test';

test('passwordless visitor sessions select separate checkout directories', async () => {
  const handlerPath = '../hosting/gateway.mjs';
  const { default: handler, visitorDirectory } = await import(handlerPath);
  async function request(route: string, method = 'GET', cookie = '', origin = 'https://mira.example') {
    const headers = new Map<string, string>();
    const res = {
      code: 0, setHeader: (key: string, value: string) => headers.set(key, value),
      status(code: number) { this.code = code; return this; }, json() {},
    };
    await handler({ method, query: { route }, body: {}, headers: { host: 'mira.example', origin, cookie, 'content-type': 'application/json' } }, res);
    return { code: res.code, cookie: headers.get('Set-Cookie')?.split(';')[0], attributes: headers.get('Set-Cookie') };
  }
  assert.equal((await request('runs')).code, 401);
  assert.equal((await request('session', 'POST', '', 'https://elsewhere.example')).code, 403);
  const first = await request('session', 'POST');
  const second = await request('session', 'POST');
  assert.equal(first.code, 200);
  assert.match(first.attributes!, /Secure; HttpOnly; SameSite=Strict/);
  assert.equal((await request('session', 'POST', first.cookie)).cookie, first.cookie);
  const scope = (cookie: string) => visitorDirectory(cookie.split('=')[1]);
  assert.match(scope(first.cookie!), /^\/mnt\/mira\/state\/visitors\/[a-f\d]{64}$/);
  assert.notEqual(scope(first.cookie!), scope(second.cookie!));
  assert.equal(visitorDirectory('../state'), undefined);
  assert.equal((await request('runs', 'GET', '__Host-mira-session=old-operator-cookie')).code, 401);
  assert.equal((await request('runs', 'POST', first.cookie, 'https://elsewhere.example')).code, 403);
});
