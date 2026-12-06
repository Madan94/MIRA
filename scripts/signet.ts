import { EVM_CHAIN_ID } from '@tachibtc/tachi-sdk-ts';
import { compileContracts, compilerVersion, contractCall, read, type Contracts } from '../server/contracts.ts';
import { readSignetKeys } from '../server/keys.ts';
import { addEvidence, verifyContracts } from '../server/procurement.ts';
import { balances, manifestPath, publicSignetAccounts, signetChain, signetClient, signetRpc, syncSignetJournal, verifyNetwork, withSignetLock } from '../server/signet-chain.ts';
import { readJson, readRun, saveRun } from '../server/storage.ts';
import type { Address } from 'viem';
import type { Evidence } from '../shared/types.ts';

type Manifest = { network: 'signet'; compiler: string; evm: 'cancun'; chainId: string; contracts: Contracts; evidence: Evidence[] };
const [, , command, ...args] = process.argv;
const broadcast = args.includes('--broadcast');
const argument = (flag: string) => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;

function show(result: unknown) { console.log(JSON.stringify(result, (_, value) => typeof value === 'bigint' ? value.toString() : value, 2)); }

async function main() {
  if (command === 'compile') {
    show({ compiler: compilerVersion(), evm: 'cancun', runtimeBytes: Object.fromEntries(Object.entries(compileContracts()).map(([name, artifact]) => [name, artifact.runtimeSize])) });
    return;
  }
  if (command === 'accounts') {
    show({ network: 'signet', accounts: publicSignetAccounts(readSignetKeys(true)), keyFile: '.mira/signet/accounts.json (0600)' });
    return;
  }
  const client = signetClient();
  if (command === 'doctor') {
    const network = await verifyNetwork(client);
    show({ ...network, network: 'signet', rpc: signetRpc, chainId: `0x${EVM_CHAIN_ID.toString(16)}`, accounts: await balances(client),
      deployment: readJson<Manifest>(manifestPath)?.contracts ?? null });
    return;
  }
  if (command === 'recover' && !broadcast) {
    await verifyNetwork(client);
    await withSignetLock(async () => show(await syncSignetJournal(client)));
    return;
  }
  if (command !== 'recover') throw new Error('Unknown Signet command. Open the workspace for native Signet purchases.');

  await withSignetLock(async () => {
    await verifyNetwork(client);
    await syncSignetJournal(client);
    const id = argument('--close');
    const run = id ? readRun(id) : undefined;
    if (run?.mode !== 'signet' || !run.contracts) throw new Error('Provide the funded Signet run ID with --close <run-id> --broadcast.');
    const escrow = run.contracts.escrow;
    const chain = await signetChain(client, entry => addEvidence(run, entry));
    await verifyContracts(chain, run.contracts);
    type RunState = { owner: Address; available: bigint; reserved: bigint; closed: boolean };
    const current = await read<RunState>(chain, escrow, 'ProcurementEscrow', 'getRun', [run.chainRunId]);
    if (current.owner.toLowerCase() !== chain.addresses.owner.toLowerCase()) throw new Error('The local owner does not control this funded run.');
    if (current.reserved > 0n) {
      if (!run.jobId) throw new Error('The reservation has no recorded job ID. Inspect the Signet journal.');
      await chain.send('owner', `${run.id}:expire`, 'Expire unresolved job', contractCall(escrow, 'ProcurementEscrow', 'expireJob', [run.jobId]));
    }
    const recovered = await read<RunState>(chain, escrow, 'ProcurementEscrow', 'getRun', [run.chainRunId]);
    if (!recovered.closed) {
      await chain.send('owner', `${run.id}:close`, 'Return unspent tokens and close run', contractCall(escrow, 'ProcurementEscrow', 'closeRun', [run.chainRunId]));
    }
    const closed = await read<RunState>(chain, escrow, 'ProcurementEscrow', 'getRun', [run.chainRunId]);
    if (!closed.closed) throw new Error('Recovery closing was not confirmed.');
    run.funds.returned += Number(recovered.available / 10n ** 18n);
    run.funds.available = 0;
    run.funds.reserved = 0;
    run.activity.push({ time: new Date().toISOString(), actor: 'Operator', title: 'Run closed during recovery', description: 'Signet confirms that the run is closed and holds no reservation.' });
    saveRun(run);
    show({ id: run.id, closed: true, evidence: run.evidence });
  });
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Signet command failed.');
  process.exitCode = 1;
});
