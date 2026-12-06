import assert from 'node:assert/strict';
import test from 'node:test';
import { schnorr } from '@noble/curves/secp256k1.js';
import { buildTachiTxPaymentRequestPay, encodeTachiTx, tachiTxHash, tachiTxSigHash, type TachiTx } from '@tachibtc/taurus-vault-core';
import type { TaurusPaymentTerms } from '../shared/types.ts';
import { verifyTaurusPayment } from '../server/taurus-payment.ts';

const secret = Buffer.alloc(32, 1);
const buyer = Buffer.from(schnorr.getPublicKey(secret));
const provider = Buffer.from(schnorr.getPublicKey(Buffer.alloc(32, 2)));
const terms: TaurusPaymentTerms = { op: 'pay', requestId: 'ab'.repeat(32), to: provider.toString('hex'), amountSats: '64', feeSats: '1' };
const input = { id: 'cd'.repeat(32), amount: 70 };
const draft = buildTachiTxPaymentRequestPay({
  senderXOnly: buyer, to: provider, requestId: Buffer.from(terms.requestId, 'hex'), nonce: 1n,
  inputs: [{ vtxoId: Buffer.from(input.id, 'hex'), valueSats: BigInt(input.amount) }], amountSats: 64n, feeSats: 1n,
});
const sign = (tx: TachiTx): TachiTx => ({ ...tx, signature: Buffer.from(schnorr.sign(tachiTxSigHash(tx), secret)) });
const encode = (tx: TachiTx) => encodeTachiTx(tx).toString('hex');
const verify = (tx: TachiTx, expected = terms, spendable = [input]) =>
  verifyTaurusPayment(encode(tx), buyer.toString('hex'), expected, spendable);

test('accepts the exact TAURUS payment and preserves its original bytes and hash', () => {
  const signed = sign(draft);
  assert.deepEqual(verify(signed), { hash: tachiTxHash(signed).toString('hex'), bytes: encode(signed), status: 'prepared' });
});

test('rejects altered authorization and any unauthorized output', () => {
  const signed = sign(draft);
  assert.throws(() => verify(draft), /authorized buyer, request, and fee/);
  assert.throws(() => verify(signed, { ...terms, requestId: 'ef'.repeat(32) }), /authorized buyer, request, and fee/);
  assert.throws(() => verify(signed, { ...terms, feeSats: '2' }), /authorized buyer, request, and fee/);
  assert.throws(() => verifyTaurusPayment(encode(signed), provider.toString('hex'), terms, [input]), /authorized buyer, request, and fee/);
  assert.throws(() => verify(signed, { ...terms, amountSats: '63' }), /quoted price, provider, and change/);
  const redirectedChange = { ...draft.outputs[1], owner: provider };
  assert.throws(() => verify(sign({ ...draft, outputs: [draft.outputs[0], redirectedChange] })), /quoted price, provider, and change/);
});

test('requires distinct spendable ledger inputs and exact change', () => {
  const signed = sign(draft);
  assert.throws(() => verify(signed, terms, []), /input is unavailable/);
  assert.throws(() => verify(sign({ ...draft, inputs: [draft.inputs[0], draft.inputs[0]] })), /input is unavailable/);
  assert.throws(() => verify(signed, terms, [{ ...input, amount: 71 }]), /quoted price, provider, and change/);
  assert.throws(() => verify({ ...signed, psbtPayload: Buffer.from([1]) }), /authorized buyer, request, and fee/);
});
