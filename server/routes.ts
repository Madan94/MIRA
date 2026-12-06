import { analyzeCheckout, checkoutAction, nativeAccounts, readPurchasedDataset } from './checkout.ts';
import { validatePolicy } from './procurement.ts';
import { listRuns, readRun } from './storage.ts';

type Result = { status: number; body: unknown; filename?: undefined } | { status: 200; filename: string; body: string };
const orderRoute = /^\/api\/runs\/([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})(?:\/(evaluate|request|pay|check|dataset))?$/;

export async function dispatchCheckout(method: string, path: string, input?: unknown): Promise<Result> {
  const match = orderRoute.exec(path);
  if (method === 'GET' && path === '/api/signet/accounts') {
    try { return { status: 200, body: await nativeAccounts() }; }
    catch (error) { return { status: 502, body: { error: error instanceof Error ? error.message : 'Unable to read Signet balances.' } }; }
  }
  if (method === 'GET' && path === '/api/runs') {
    const body = listRuns().slice(0, 50).map(({ id, mode, status, date, policy, funds, diagnosis, selected, native }) =>
      ({ id, mode, status, date, policy, funds, digit: diagnosis?.weakestDigit, selected, native: Boolean(native) }));
    return { status: 200, body };
  }
  if (method === 'GET' && match && !match[2]) {
    const run = readRun(match[1]);
    return run ? { status: 200, body: run } : { status: 404, body: { error: 'Run not found.' } };
  }
  if (method === 'GET' && match?.[2] === 'dataset') {
    const raw = readPurchasedDataset(match[1]);
    return raw ? { status: 200, filename: `mira-training-${match[1]}.json`, body: raw }
      : { status: 404, body: { error: 'Training pack is available after confirmed payment.' } };
  }
  if (method === 'POST') {
    try {
      if (path === '/api/runs') return { status: 201, body: await analyzeCheckout(validatePolicy(input)) };
      if (match?.[2] && match[2] !== 'dataset') {
        const authorization = typeof input === 'object' && input && 'authorization' in input ? input.authorization : undefined;
        return { status: 200, body: await checkoutAction(match[1], match[2], authorization) };
      }
    } catch (error) { return { status: 400, body: { error: error instanceof Error ? error.message : 'Checkout action failed.' } }; }
  }
  return { status: 404, body: { error: 'Endpoint not found.' } };
}
