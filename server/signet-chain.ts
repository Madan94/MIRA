import { buildCallTx, buildDeployTx, evmTxHash, MAX_GAS_PER_EVM_CALL, MIN_GAS_PRICE, maxGasFeeSats, signEVMTx, TachiClient, type EVMReceipt } from '@tachibtc/tachi-sdk-ts';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { type Address, type Hex } from 'viem';
import type { Evidence, Role } from '../shared/types.ts';
import { explainRevert, type Build, type Chain } from './contracts.ts';
import { readSignetKeys, roles } from './keys.ts';
import { readJson, stateDir, writeJson } from './storage.ts';

export const signetRpc = 'https://rpc-signet.tachibtc.com';
export const signetExplorer = 'https://signet.tachibtcscan.com/tx/';
const directory = join(stateDir, 'signet');
const journalPath = join(directory, 'journal.json');
export const manifestPath = join(directory, 'deployment.json');

type Entry = Evidence & { hash: string; request: Build; signer: Address; nonce: string };
const journal = () => readJson<Record<string, Entry>>(journalPath) ?? {};

function record(operation: string, entry: Entry) {
  writeJson(journalPath, { ...journal(), [operation]: entry });
  return entry;
}

export function signetClient() {
  const endpoint = new URL(process.env.TACHI_RPC_URL ?? signetRpc);
  if (endpoint.href !== `${signetRpc}/`) throw new Error(`Signet setup requires the official ${signetRpc} RPC.`);
  return new TachiClient({ baseUrl: signetRpc, timeoutMs: 8_000, maxResponseBytes: 2_000_000,
    fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }) });
}

export async function verifyNetwork(client: TachiClient) {
  const [health, bitcoin] = await Promise.all([client.getHealth(), client.bitcoinRPC<{ chain: string; blocks: number }>({ method: 'getblockchaininfo' })]);
  if (health.status !== 'ok' || bitcoin.result?.chain !== 'signet') throw new Error('The Tachi RPC could not be verified as healthy Bitcoin Signet.');
  return { health: health.status, validators: health.validators, bitcoinHeight: bitcoin.result.blocks };
}

function rpcHex(value: string | undefined): Hex {
  if (value === undefined || value === '') return '0x';
  if (!/^(?:0x)?(?:[a-f\d]{2})*$/i.test(value)) throw new Error('The Tachi RPC returned malformed hex.');
  return (value.startsWith('0x') ? value : `0x${value}`) as Hex;
}

function receiptResult(entry: Entry, receipt: EVMReceipt & { fee_sats?: number }): Entry {
  const contract = rpcHex(receipt.contract_address);
  return { ...entry, status: receipt.status === 1 ? 'committed' : 'reverted', gas: receipt.gas_used, feeSats: receipt.fee_sats,
    ...(receipt.status === 1 && !entry.request.to && contract.length === 42 ? { contract } : {}),
    ...(receipt.status !== 1 ? { detail: explainRevert(rpcHex(receipt.return_data), receipt.error) } : {}) };
}

const isPending = (entry: Entry) => entry.status === 'prepared' || entry.status === 'broadcast';

export async function syncSignetJournal(client: TachiClient) {
  const operations = Object.entries(journal());
  for (const [operation, entry] of operations) {
    if (!isPending(entry)) continue;
    const receipt = await client.getEvmReceipt(entry.hash).catch(() => undefined);
    if (receipt) record(operation, receiptResult(entry, receipt));
  }
  return Object.entries(journal()).map(([operation, { request: _request, signer: _signer, nonce: _nonce, ...entry }]) => ({ operation, ...entry }));
}

export function publicSignetAccounts(keys = readSignetKeys(false)) {
  return roles.map(role => ({ role, address: keys.accounts[role].address, bitcoinAddress: keys.accounts[role].bitcoinAddress }));
}

export async function balances(client: TachiClient, keys = readSignetKeys(false)) {
  return await Promise.all(roles.map(async role => {
    const account = keys.accounts[role];
    const { vtxos } = await client.getAddressVtxos(account.pubKey);
    return {
      role, address: account.address, bitcoinAddress: account.bitcoinAddress,
      spendableSats: vtxos.filter(coin => !coin.spent && !coin.locked).reduce((sum, coin) => sum + BigInt(coin.amount), 0n).toString(),
    };
  }));
}

export async function signetChain(client: TachiClient, onEvidence: (entry: Evidence) => void = () => {}): Promise<Chain> {
  await verifyNetwork(client);
  const { accounts, addresses, attestOffer, verifyOffer } = readSignetKeys(false);

  async function simulate(role: Role, build: Build) {
    const response = await client.evmCall({ from: addresses[role], to: build.to, data: build.data });
    const data = rpcHex(response.return_data);
    return { ok: response.status === 1, gas: response.gas_used, data, error: response.status === 1 ? undefined : explainRevert(data, response.error) };
  }

  async function waitForReceipt(operation: string, entry: Entry) {
    const deadline = Date.now() + 65_000;
    while (Date.now() < deadline) {
      const receipt = await client.getEvmReceipt(entry.hash).catch(() => undefined);
      if (receipt) {
        const result = record(operation, receiptResult(entry, receipt));
        onEvidence(result);
        if (result.status !== 'committed') throw new Error(`${entry.label}: ${result.detail ?? 'reverted'}. ${entry.explorer}`);
        return result;
      }
      await delay(1800);
    }
    throw new Error(`Receipt pending for ${entry.label}. Reconcile ${entry.hash} with pnpm signet:recover before any retry.`);
  }

  return {
    addresses, attestOffer, verifyOffer, simulate,
    async code(address) { return rpcHex((await client.getEvmCode(address)).code); },
    async send(role, operation, label, build) {
      const account = accounts[role];
      const entries = journal();
      const previous = entries[operation];
      if (previous) {
        if (previous.signer !== account.address || previous.request.data !== build.data || previous.request.to !== build.to) {
          throw new Error(`Journal terms changed for ${operation}. Inspect the earlier transaction first.`);
        }
        if (previous.status === 'committed') return previous;
        if (isPending(previous)) return await waitForReceipt(operation, previous);
        throw new Error(`${operation} previously ${previous.status}. Review ${previous.explorer} before starting a different operation.`);
      }
      if (Object.values(entries).some(entry => entry.signer === account.address && isPending(entry))) {
        throw new Error(`Reconcile the pending transaction for ${role} first. Run pnpm signet:recover.`);
      }

      const simulation = await simulate(role, build);
      if (!simulation.ok || simulation.gas <= 0) throw new Error(`${label} failed Signet simulation: ${simulation.error ?? 'no valid gas estimate'}.`);
      const estimate = BigInt(simulation.gas);
      if (estimate > MAX_GAS_PER_EVM_CALL) throw new Error(`${label} exceeds Tachi's gas cap.`);
      const headroom = BigInt(Math.ceil(simulation.gas * 1.2));
      const gasLimit = headroom > MAX_GAS_PER_EVM_CALL ? MAX_GAS_PER_EVM_CALL : headroom;
      const maxFee = maxGasFeeSats({ gasLimit, gasPrice: MIN_GAS_PRICE });
      const { vtxos } = await client.getAddressVtxos(account.pubKey);
      const sorted = vtxos.filter(coin => !coin.spent && !coin.locked).sort((left, right) => right.amount - left.amount);
      const inputs: string[] = [];
      let total = 0n;
      for (const coin of sorted) {
        inputs.push(coin.id);
        total += BigInt(coin.amount);
        if (total >= maxFee) break;
      }
      if (total < maxFee) throw new Error(`${role} needs at least ${maxFee} spendable fee sats at ${account.bitcoinAddress} (${total} available).`);

      const nonce = await client.getEvmNonce(account.pubKey);
      const change = total - maxFee;
      const common = { inputs, outputs: change > 0 ? [{ owner: account.pubKey, amount: change }] : [],
        pubKey: account.pubKey, nonce, gasLimit, gasPrice: MIN_GAS_PRICE };
      const tx = build.to ? buildCallTx({ ...common, to: build.to, data: build.data }) : buildDeployTx({ ...common, initCode: build.data });
      const signed = await signEVMTx(tx, account.sign);
      const hash = await evmTxHash(signed);
      let entry = record(operation, { label, role, status: 'prepared', request: build, signer: account.address, nonce: nonce.toString(), hash, explorer: `${signetExplorer}${hash}` });
      onEvidence(entry);
      const response = await client.sendEvmTx(signed).catch(() => { throw new Error(`Broadcast outcome unknown for ${label}. Reconcile ${hash} before retrying.`); });
      const outcome = response.result as { code?: number; log?: string } | undefined;
      if (typeof outcome?.code !== 'number') throw new Error(`Unexpected broadcast response for ${label}. Reconcile ${hash} before retrying.`);
      if (outcome.code !== 0) {
        entry = record(operation, { ...entry, status: 'checktx-rejected', detail: outcome.log ?? `CheckTx code ${outcome.code}` });
        onEvidence(entry);
        throw new Error(`${label} failed CheckTx: ${entry.detail}`);
      }
      entry = record(operation, { ...entry, status: 'broadcast' });
      onEvidence(entry);
      return await waitForReceipt(operation, entry);
    },
  };
}

export async function withSignetLock<T>(work: () => Promise<T>) {
  // The hosted worker runs under a kernel flock for its entire lifetime.
  if (process.env.MIRA_FLOCKED_WORKER === '1') return work();
  const path = join(directory, 'operator.lock');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { writeFileSync(path, `${process.pid}\n`, { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`Signet operator lock is held by PID ${readFileSync(path, 'utf8').trim()}. If it crashed, verify that PID is gone, remove the stale lock and run pnpm signet:recover.`);
    }
    throw error;
  }
  try { return await work(); }
  finally { unlinkSync(path); }
}
