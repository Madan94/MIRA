import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { EVMTx, TachiClient } from '@tachibtc/tachi-sdk-ts';

const directory = mkdtempSync(join(tmpdir(), 'mira-signet-test-'));
process.env.MIRA_STATE_DIR = directory;
const { publicSignetAccounts, signetChain, syncSignetJournal } = await import('../server/signet-chain.ts');
const { readSignetKeys } = await import('../server/keys.ts');
const { deployBuild } = await import('../server/contracts.ts');
after(() => rmSync(directory, { recursive: true, force: true }));

test('Signet keeps the prepared hash before a send and reconciles uncertainty without rebroadcasting', async () => {
  const accounts = publicSignetAccounts(readSignetKeys(true));
  assert.equal(new Set(accounts.map(account => account.address)).size, 5);
  assert.ok(accounts.every(account => account.bitcoinAddress.startsWith('tb1p')));
  let sent = 0;
  let receiptAvailable = false;
  const client = {
    getHealth: async () => ({ status: 'ok' }),
    bitcoinRPC: async () => ({ result: { chain: 'signet' } }),
    evmCall: async () => ({ status: 1, gas_used: 100_000, return_data: '0x' }),
    getAddressVtxos: async () => ({ vtxos: [{ id: 'ab'.repeat(32), spent: false, locked: false, amount: 300 }] }),
    getEvmNonce: async () => 5n,
    getEvmReceipt: async () => {
      if (!receiptAvailable) throw new Error('pending');
      return { status: 1, gas_used: 98_000, fee_sats: 98, contract_address: `0x${'11'.repeat(20)}`, logs: [] };
    },
    sendEvmTx: async (tx: EVMTx) => {
      sent++;
      assert.equal(tx.nonce, 5n);
      assert.equal(tx.gasLimit, 120_000n);
      assert.equal(tx.outputs[0].amount, 180n);
      assert.equal(tx.signature?.length, 64);
      const record = JSON.parse(readFileSync(join(directory, 'signet/journal.json'), 'utf8')).counter;
      assert.equal(record.status, 'prepared');
      assert.match(record.hash, /^[\da-f]{64}$/i);
      throw new Error('Connection interrupted after send');
    },
  } as unknown as TachiClient;

  const chain = await signetChain(client);
  const build = deployBuild('Counter');
  await assert.rejects(chain.send('owner', 'counter', 'Counter', build), /Broadcast outcome unknown/);
  await assert.rejects(chain.send('owner', 'second', 'Counter', build), /Reconcile the pending transaction/);
  receiptAvailable = true;
  const [operation] = await syncSignetJournal(client);
  assert.equal(operation.status, 'committed');
  assert.equal(operation.feeSats, 98);
  assert.equal((await chain.send('owner', 'counter', 'Counter', build)).contract, `0x${'11'.repeat(20)}`);
  assert.equal(sent, 1);
});
