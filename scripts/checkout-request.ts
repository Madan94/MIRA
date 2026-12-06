import { dispatchCheckout } from '../server/routes.ts';

const [method, path, payload] = process.argv.slice(2);
const result = await dispatchCheckout(method, path, payload ? JSON.parse(payload) : undefined);
process.stdout.write(JSON.stringify(result));
