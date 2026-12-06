import { dispatchCheckout } from '../server/routes.ts';

const [method, path, payload] = process.argv.slice(2);
const hosted = process.env.MIRA_FLOCKED_WORKER === '1';
const visitor = /^\/mnt\/mira\/state\/visitors\/[a-f0-9]{64}$/.test(process.env.MIRA_STATE_DIR ?? '');
const result = hosted && !visitor
  ? { status: 410, body: { error: 'Open the current public workspace to start a new session.' } }
  : await dispatchCheckout(method, path, payload ? JSON.parse(payload) : undefined);
process.stdout.write(JSON.stringify(result));
