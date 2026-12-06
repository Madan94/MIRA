import { buildTachiTxPaymentRequest, buildTachiTxPaymentRequestPay, encodeTachiTx, getAccountNonce, getTachiTx, signTachiTx, summarizeTachiTxValue, tachiTxHash } from '@tachibtc/taurus-vault-core';
import { join } from 'node:path';
import type { Evidence, Quote, Run, TaurusPaymentTerms } from '../shared/types.ts';
import { readSignetKeys } from './keys.ts';
import { addEvidence } from './procurement.ts';
import { signetClient, signetExplorer, signetRpc } from './signet-chain.ts';
import { readJson, saveRun, stateDir, writeJson } from './storage.ts';
import { verifyTaurusPayment } from './taurus-payment.ts';

const feeSats = 1;
const hex32 = /^[\da-f]{64}$/i;
const rpcFetch: typeof fetch = (url, options) => fetch(url, { ...options, redirect: 'error' });
const rpcOptions = { baseUrl: signetRpc, fetchImpl: rpcFetch };
type Client = ReturnType<typeof signetClient>;
type Action = 'request' | 'pay';
type SignedTransaction = { hash: string; bytes: string; status: 'prepared' | 'broadcast' | 'failed' };
type PaymentRequest = {
  request_id: string;
  payee: string;
  amount: number;
  memo: string;
  status: 'open' | 'paid' | 'cancelled' | 'expired';
  paid_tx?: string;
  payer?: string;
  paid_amount?: number;
};

const journalPath = (run: Run, action: Action) => join(stateDir, 'signet', 'checkout', `${run.id}-${action}.json`);
const memo = (run: Run, quote: Quote) => `MIRA ${run.id} ${quote.hash}`;

export function hasPaymentRequest(run: Run) {
  const transaction = readJson<SignedTransaction>(journalPath(run, 'request'));
  return Boolean(transaction && transaction.status !== 'failed');
}

async function readRequest(id: string, run: Run, quote: Quote, payee: string) {
  if (!hex32.test(id)) throw new Error('Invalid Signet payment request identifier.');
  const response = await rpcFetch(`${signetRpc}/tachi_paymentRequest?id=${id}`, { signal: AbortSignal.timeout(8000) });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`Signet could not read the payment request (HTTP ${response.status}).`);
  const entry = await response.json() as PaymentRequest;
  if (entry.request_id?.toLowerCase() !== id || entry.payee?.toLowerCase() !== payee
    || entry.amount !== quote.price || entry.memo !== memo(run, quote)
    || !['open', 'paid', 'cancelled', 'expired'].includes(entry.status)) {
    throw new Error('The confirmed Signet request does not match this order.');
  }
  return entry;
}

export async function nativeVtxos(client: Client, pubkey: string) {
  const { vtxos } = await client.getAddressVtxos(pubkey);
  const spendable = vtxos.filter(coin => !coin.spent && !coin.locked && (!coin.script || coin.script === '0x') && coin.owner?.toLowerCase() === pubkey);
  if (spendable.some(coin => !hex32.test(coin.id) || !Number.isSafeInteger(coin.amount) || coin.amount <= 0)) {
    throw new Error('Signet returned an invalid fee input.');
  }
  return spendable;
}

async function funding(client: Client, pubkey: string, address: string, minimum: bigint) {
  const spendable = await nativeVtxos(client, pubkey);
  let total = 0n;
  const inputs: { vtxoId: Buffer; valueSats: bigint }[] = [];
  for (const coin of spendable.sort((a, b) => b.amount - a.amount)) {
    const valueSats = BigInt(coin.amount);
    total += valueSats;
    inputs.push({ vtxoId: Buffer.from(coin.id, 'hex'), valueSats });
    if (total >= minimum) return inputs;
  }
  throw new Error(`${address} has ${total} spendable sats. This action needs at least ${minimum} sats.`);
}

function evidence(run: Run, quote: Quote, action: Action, hash: string, status: Evidence['status'], detail?: string) {
  addEvidence(run, { label: action === 'request' ? 'Open native payment request' : 'Pay provider in Signet sats',
    role: action === 'request' ? quote.provider : 'owner', hash, status, detail,
    explorer: `${signetExplorer}${hash}`, ...(status === 'committed' ? { feeSats } : {}) });
}

export async function refreshPayment(run: Run, quote: Quote) {
  if (!run.native || run.status === 'completed') return run;
  const { accounts } = readSignetKeys(false);
  const requestTx = readJson<SignedTransaction>(journalPath(run, 'request'));
  if (!requestTx || requestTx.status === 'failed') return run;
  run.native.requestId = requestTx.hash;
  const request = await readRequest(requestTx.hash, run, quote, accounts[quote.provider].pubKey);
  if (!request) {
    run.native.requestStatus = 'pending';
    await recordFailure(run, quote, 'request', requestTx);
    saveRun(run);
    return run;
  }
  run.native.requestStatus = request.status === 'open' ? 'open' : 'closed';
  evidence(run, quote, 'request', requestTx.hash, 'committed');
  if (request.status === 'cancelled' || request.status === 'expired') {
    run.status = 'failed';
    run.error = `The Signet payment request is ${request.status}. Start a new order.`;
    saveRun(run);
    return run;
  }
  const paymentTx = readJson<SignedTransaction>(journalPath(run, 'pay'));
  if (request.status === 'open') {
    if (paymentTx && paymentTx.status !== 'failed') await recordFailure(run, quote, 'pay', paymentTx);
    saveRun(run);
    return run;
  }
  if (!paymentTx || request.paid_tx?.toLowerCase() !== paymentTx.hash
    || request.payer?.toLowerCase() !== (run.native.buyerPublicKey ?? accounts.owner.pubKey)
    || request.paid_amount !== quote.price) throw new Error('The on-chain payment does not match this buyer and order.');
  run.native.paymentHash = paymentTx.hash;
  run.funds.spent = quote.price;
  run.funds.providerDelta = quote.price;
  run.status = 'completed';
  delete run.error;
  run.activity.push({ time: new Date().toISOString(), actor: 'Tachi Signet', title: 'Payment confirmed',
    description: `${quote.name} received ${quote.price} sats. The verified training pack is ready to download.` });
  evidence(run, quote, 'pay', paymentTx.hash, 'committed');
  return run;
}

async function recordFailure(run: Run, quote: Quote, action: Action, transaction: SignedTransaction) {
  const result = await getTachiTx(transaction.hash, rpcOptions);
  if (!result.found || !result.blockHash || result.code === 0) return;
  rejectTransaction(run, quote, action, transaction, result.log || `Signet error ${result.code}`, 'reverted');
}

function rejectTransaction(run: Run, quote: Quote, action: Action, transaction: SignedTransaction, message: string, status: 'reverted' | 'checktx-rejected') {
  writeJson(journalPath(run, action), { ...transaction, status: 'failed' });
  if (action === 'request') {
    delete run.native!.requestId;
    delete run.native!.requestStatus;
  } else delete run.native!.paymentHash;
  run.error = message;
  run.status = 'funding';
  evidence(run, quote, action, transaction.hash, status, message);
}

function approvedRequest(run: Run, authorization: unknown) {
  const requestId = run.native?.requestId;
  if (!requestId || authorization !== requestId) throw new Error('The approved payment request has changed. Review it again.');
  return requestId;
}

function walletTerms(requestId: string, quote: Quote): TaurusPaymentTerms {
  return { op: 'pay', requestId, to: quote.providerId, amountSats: String(quote.price), feeSats: String(feeSats) };
}

export async function taurusPaymentTerms(run: Run, quote: Quote, authorization: unknown) {
  if (!run.native?.buyerPublicKey || !run.evaluation?.accepted) throw new Error('Choose a passing offer on a TAURUS order first.');
  const requestId = approvedRequest(run, authorization);
  await refreshPayment(run, quote);
  if (run.native.requestStatus !== 'open' || run.native.requestId !== requestId) {
    throw new Error('Check the status of the provider’s Signet payment request.');
  }
  const existing = readJson<SignedTransaction>(journalPath(run, 'pay'));
  if (existing && existing.status !== 'failed') throw new Error('This payment is already signed. Check its Signet confirmation.');
  const spendable = await nativeVtxos(signetClient(), run.native.buyerPublicKey);
  const total = spendable.reduce((sum, coin) => sum + BigInt(coin.amount), 0n);
  if (total < BigInt(quote.price + feeSats)) {
    throw new Error(`TAURUS has ${total} spendable sats. This purchase requires ${quote.price + feeSats} sats including the fee.`);
  }
  return walletTerms(requestId, quote);
}

export async function submitPayment(run: Run, quote: Quote, action: Action, authorization: unknown, signedHex?: unknown) {
  if (!run.native || !run.evaluation?.accepted) throw new Error('Evaluate a passing offer first.');
  if (run.status === 'completed' || run.status === 'failed') return run;
  if (action === 'request' && authorization !== quote.hash) throw new Error('The approved offer has changed. Review it again.');
  const requestId = action === 'pay' ? approvedRequest(run, authorization) : undefined;
  const walletBuyer = action === 'pay' ? run.native.buyerPublicKey : undefined;
  if (signedHex !== undefined && !walletBuyer) throw new Error('This action does not accept a TAURUS signature.');
  const walletSignature = typeof signedHex === 'string' ? signedHex.toLowerCase() : signedHex;
  const client = signetClient();
  await refreshPayment(run, quote);
  if (run.native.requestStatus === 'closed' || (action === 'request' && run.native.requestStatus === 'open')) return run;
  if (action === 'pay' && (run.native.requestStatus !== 'open' || run.native.requestId !== requestId)) {
    throw new Error('The provider request is awaiting Signet confirmation.');
  }

  const { accounts } = readSignetKeys(false);
  const signer = action === 'request' ? accounts[quote.provider] : accounts.owner;
  const path = journalPath(run, action);
  const existing = readJson<SignedTransaction>(path);
  let transaction = existing?.status === 'failed' ? undefined : existing;
  const retry = Boolean(transaction);
  if (transaction && walletSignature !== undefined && transaction.bytes !== walletSignature) {
    throw new Error('An earlier signed payment is pending. Check its Signet confirmation.');
  }
  if (transaction?.status === 'broadcast' && (await getTachiTx(transaction.hash, rpcOptions)).found) return run;
  if (!transaction && walletBuyer) {
    if (typeof walletSignature !== 'string') throw new Error('Approve this purchase in the connected TAURUS wallet.');
    if (existing?.bytes === walletSignature) throw new Error('The earlier payment failed. Approve a new payment in TAURUS.');
    const spendable = await nativeVtxos(client, walletBuyer);
    transaction = verifyTaurusPayment(walletSignature, walletBuyer, walletTerms(requestId!, quote), spendable);
    writeJson(path, transaction);
  }
  if (!transaction) {
    if (action === 'request' && quote.expiresAt <= Date.now() / 1000) throw new Error('This signed quote expired. Analyze a new order.');
    const publicKey = Buffer.from(signer.pubKey, 'hex');
    const [network, inputs, nonce] = await Promise.all([client.getNodeInfo(),
      funding(client, signer.pubKey, signer.bitcoinAddress, BigInt(action === 'request' ? feeSats + 1 : quote.price + feeSats)),
      getAccountNonce(publicKey, rpcOptions)]);
    if (network.network !== 'tachi-signet-1' || !Number.isSafeInteger(network.latest_block_height) || network.latest_block_height < 2_004_400) {
      throw new Error('The expected Tachi Signet payment network is unavailable.');
    }
    const terms = { senderXOnly: publicKey, inputs, nonce, feeSats: BigInt(feeSats), amountSats: BigInt(quote.price) };
    const recipient = Buffer.from(accounts[quote.provider].pubKey, 'hex');
    const draft = action === 'request'
      ? buildTachiTxPaymentRequest({ ...terms, expiryHeight: BigInt(network.latest_block_height + 200), memo: memo(run, quote) })
      : buildTachiTxPaymentRequestPay({ ...terms, to: recipient, requestId: Buffer.from(requestId!, 'hex') });
    const summary = summarizeTachiTxValue(draft, inputs.reduce((total, input) => total + input.valueSats, 0n));
    const payment = summary.payments[0];
    if (summary.burnedSats !== 0n || summary.feeSats !== BigInt(feeSats)
      || (action === 'request' ? summary.payments.length !== 0
        : summary.payments.length !== 1 || payment.amount !== BigInt(quote.price) || !payment.owner.equals(recipient))) {
      throw new Error('The transaction outputs do not match the approved amount, recipient, and fee.');
    }
    const signed = await signTachiTx(draft, { publicKey, sign: () => { throw new Error('Schnorr signing is required.'); }, signSchnorr: signer.sign });
    transaction = { hash: tachiTxHash(signed).toString('hex'), bytes: encodeTachiTx(signed).toString('hex'), status: 'prepared' };
    writeJson(path, transaction);
  }
  if (action === 'request') {
    run.native.requestId = transaction.hash;
    run.native.requestStatus = 'pending';
  } else run.native.paymentHash = transaction.hash;
  run.status = 'settling';
  delete run.error;
  evidence(run, quote, action, transaction.hash, transaction.status === 'broadcast' ? 'broadcast' : 'prepared');

  const response = await client.broadcastTxSync(transaction.bytes).catch(() => {
    throw new Error('The broadcast response was lost. Check confirmation or resend this same signed transaction.');
  });
  const result = response.result as { code?: number } | undefined;
  if (typeof result?.code !== 'number') throw new Error('Signet returned an unknown broadcast outcome. Check confirmation.');
  if (result.code !== 0) {
    if (retry) throw new Error(`Signet returned code ${result.code} while resending. Check confirmation for the original transaction.`);
    rejectTransaction(run, quote, action, transaction, `Signet declined the transaction (code ${result.code}).`, 'checktx-rejected');
    return run;
  }
  writeJson(path, { ...transaction, status: 'broadcast' });
  evidence(run, quote, action, transaction.hash, 'broadcast');
  return run;
}
