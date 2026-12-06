import { schnorr } from '@noble/curves/secp256k1.js';
import {
  decodeTachiTx, encodeTachiTx, summarizeTachiTxValue, tachiTxHash, tachiTxSigHash,
  TACHI_TX_TYPE_PAYMENT_REQUEST_PAY, TACHI_TX_VERSION, type TachiTx,
} from '@tachibtc/taurus-vault-core';
import type { TaurusPaymentTerms } from '../shared/types.ts';

export function taurusPublicKey(value: unknown) {
  if (typeof value === 'string' && /^[a-f\d]{64}$/i.test(value)) {
    try {
      schnorr.utils.lift_x(BigInt(`0x${value}`));
      return value.toLowerCase();
    } catch { /* Reject x coordinates without a corresponding curve point. */ }
  }
  throw new Error('Connect a valid TAURUS Signet account.');
}

export function verifyTaurusPayment(
  signedHex: unknown, payer: string, terms: TaurusPaymentTerms,
  spendable: readonly { id: string; amount: number }[],
) {
  if (typeof signedHex !== 'string' || signedHex.length > 64_000 || !/^(?:[a-f\d]{2})+$/i.test(signedHex)) {
    throw new Error('TAURUS must return a signed Signet payment.');
  }
  const bytes = Buffer.from(signedHex, 'hex');
  let tx: TachiTx;
  try { tx = decodeTachiTx(bytes); }
  catch { throw new Error('TAURUS returned an invalid Tachi transaction.'); }

  const buyer = Buffer.from(payer, 'hex');
  // The ledger sighash omits Bitcoin prevouts and the PSBT. Require the wallet's canonical VTXO form.
  if (tx.version !== TACHI_TX_VERSION || tx.type !== TACHI_TX_TYPE_PAYMENT_REQUEST_PAY
      || !encodeTachiTx(tx).equals(bytes) || !tx.pubKey.equals(buyer) || tx.signature.length !== 64
      || tx.vaultPayload.toString('hex') !== terms.requestId || tx.fee !== BigInt(terms.feeSats)
      || tx.psbtPayload.length !== 0 || !tx.inputs.length
      || tx.inputs.some(input => input.sigScript.length || input.vout || input.valueSats !== 0n || input.txid.some(byte => byte))
      || tx.outputs.some(output => output.script.length || output.amount <= 0n)
      || !schnorr.verify(tx.signature, tachiTxSigHash(tx), buyer)) {
    throw new Error('The signed TAURUS transaction does not match the authorized buyer, request, and fee.');
  }

  const available = new Map(spendable.map(({ id, amount }) => [id.toLowerCase(), BigInt(amount)]));
  let inputTotal = 0n;
  for (const input of tx.inputs) {
    const id = input.vtxoId.toString('hex');
    const value = available.get(id);
    if (value === undefined) throw new Error('A TAURUS input is unavailable on Signet. Check the wallet balance.');
    inputTotal += value;
    available.delete(id);
  }
  const { payments, burnedSats } = summarizeTachiTxValue(tx, inputTotal);
  if (burnedSats !== 0n || payments.length !== 1
      || payments[0].owner.toString('hex') !== terms.to || payments[0].amount !== BigInt(terms.amountSats)) {
    throw new Error('The signed TAURUS transaction does not match the quoted price, provider, and change.');
  }
  return { hash: tachiTxHash(tx).toString('hex'), bytes: bytes.toString('hex'), status: 'prepared' as const };
}
