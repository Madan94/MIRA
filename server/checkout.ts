import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Diagnosis, Evaluation, Policy, Quote, Run } from '../shared/types.ts';
import { readSignetKeys } from './keys.ts';
import { ml } from './ml.ts';
import { hasPaymentRequest, nativeVtxos, refreshPayment, submitPayment } from './native-payment.ts';
import { providerKeys, quoteCommitment, type OfferPack, type Pack } from './procurement.ts';
import { signetClient, verifyNetwork, withSignetLock } from './signet-chain.ts';
import { canonical, createRun, hashBytes, readRun, saveRun, stateDir, writeText } from './storage.ts';

const artifactPath = (run: Run, artifact: string) => join(stateDir, 'artifacts', run.id, `${artifact}.json`);

function activity(run: Run, actor: string, title: string, description: string) {
  run.activity.push({ time: new Date().toISOString(), actor, title, description });
  saveRun(run);
}

export async function nativeAccounts() {
  const client = signetClient();
  await verifyNetwork(client);
  const { accounts } = readSignetKeys(process.env.MIRA_FLOCKED_WORKER === '1');
  return Promise.all((['owner', ...providerKeys] as const).map(async role => {
    const account = accounts[role];
    const inputs = await nativeVtxos(client, account.pubKey);
    return { role, bitcoinAddress: account.bitcoinAddress, spendableSats: inputs.reduce((total, input) => total + BigInt(input.amount), 0n).toString() };
  }));
}

export async function analyzeCheckout(policy: Policy) {
  return withSignetLock(async () => {
    const keys = readSignetKeys(process.env.MIRA_FLOCKED_WORKER === '1');
    const diagnosis = await ml<Diagnosis>('diagnose', policy);
    const preparations = await Promise.all(providerKeys.map(async provider => ({ provider,
      pack: await ml<OfferPack>('quote', { ...policy, provider, digit: diagnosis.weakestDigit }) })));
    const run = createRun(policy, 'signet');
    run.native = {};
    run.diagnosis = diagnosis;
    run.status = 'discovering';
    run.quotes = preparations.map(({ provider, pack }) => {
      const terms = { ...pack, provider, providerId: keys.accounts[provider].pubKey, address: keys.accounts[provider].bitcoinAddress,
        targetCount: pack.histogram[diagnosis.weakestDigit], expiresAt: Math.floor(Date.now() / 1000) + 1800 };
      const hash = quoteCommitment(terms, run);
      return { ...terms, hash, signature: keys.attestOffer(provider, hash) };
    });
    activity(run, 'Diagnostics', `Digit ${diagnosis.weakestDigit} has the lowest recall`, 'Choose an offer to train a candidate and review its results.');
    return run;
  });
}

export async function checkoutAction(id: string, action: string, authorization: unknown) {
  return withSignetLock(async () => {
    const run = readRun(id);
    if (!run?.native || !run.diagnosis) throw new Error('Native Signet order not found.');
    const provider = action === 'evaluate' ? authorization : run.selected;
    const quote = run.quotes.find(offer => offer.provider === provider);
    if (!quote) throw new Error('Select an offer for this order.');
    const { hash, signature, ...terms } = quote;
    const keys = readSignetKeys(false);
    if (quote.price > run.policy.budget || quote.targetCount < 1 || quote.providerId !== keys.accounts[quote.provider].pubKey
      || quote.address !== keys.accounts[quote.provider].bitcoinAddress
      || hash !== quoteCommitment(terms, run) || !keys.verifyOffer(quote.provider, hash, signature)) {
      throw new Error('The quote did not pass the order, provider, and budget checks.');
    }
    if (action === 'check') return refreshPayment(run, quote);
    if (action === 'pay' || action === 'request') return submitPayment(run, quote, action, authorization);
    if (action !== 'evaluate') throw new Error('Unsupported checkout action.');
    if (hasPaymentRequest(run) || run.status === 'completed' || run.status === 'failed') throw new Error('This order is already bound to a payment request.');
    if (quote.expiresAt <= Date.now() / 1000) throw new Error('This signed quote expired. Analyze a new order.');

    const digit = run.diagnosis.weakestDigit;
    const pack = await ml<Pack>('deliver', { ...run.policy, provider: quote.provider, digit });
    if (pack.datasetHash !== quote.datasetHash || hashBytes(pack.dataset) !== quote.datasetHash) throw new Error('The training pack does not match the signed quote.');
    const evaluation = await ml<Evaluation>('evaluate', { ...run.policy, provider: quote.provider, digit, policy: run.policy, ...pack });
    const report = { order: run.id, policyHash: run.policyHash, quoteHash: quote.hash, datasetHash: pack.datasetHash, evaluation };
    writeText(artifactPath(run, 'dataset'), pack.dataset);
    writeText(artifactPath(run, 'evaluation'), canonical(report));
    run.selected = quote.provider;
    run.datasetHash = pack.datasetHash;
    run.evaluationHash = hashBytes(canonical(report));
    run.evaluation = { ...evaluation, samples: [] };
    run.status = evaluation.accepted ? 'funding' : 'discovering';
    delete run.error;
    activity(run, 'Evaluator', evaluation.accepted ? 'Candidate passed' : 'Candidate did not pass',
      evaluation.accepted ? 'Review the results and open the provider’s Signet payment request when ready.' : 'Choose another offer or start a new order.');
    return run;
  });
}

export function readPurchasedDataset(id: string) {
  const run = readRun(id);
  if (!run?.native?.paymentHash || run.status !== 'completed') return undefined;
  const bytes = readFileSync(artifactPath(run, 'dataset'), 'utf8');
  if (hashBytes(bytes) !== run.datasetHash) throw new Error('The stored training pack failed its integrity check.');
  return bytes;
}
