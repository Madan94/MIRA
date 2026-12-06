import { join } from 'node:path';
import { formatEther, parseEther, stringToHex, type Address, type Hex } from 'viem';
import { defaultPolicy, type Diagnosis, type Evaluation, type Evidence, type Policy, type ProviderKey, type Quote, type Role, type Run } from '../shared/types.ts';
import { contractCall, deployBuild, explainRevert, read, type Build, type Chain, type ContractName, type Contracts } from './contracts.ts';
import { ml } from './ml.ts';
import { selectOffer } from './selection.ts';
import { canonical, hashBytes, saveRun, stateDir, writeText } from './storage.ts';

export const providerKeys: ProviderKey[] = ['atlas', 'signal'];
const mask = 1023;
const serviceKey = (provider: ProviderKey) => stringToHex(`mira:${provider}`, { size: 32 });
const unixTime = () => Math.floor(Date.now() / 1000);

type OnchainProvider = { account: Address; capabilities: number; active: boolean; service: Hex };
type OnchainRun = { owner: Address; policy: Hex; available: bigint; reserved: bigint; spent: bigint; closed: boolean };
type OnchainJob = { provider: Address; amount: bigint; status: number; quote: Hex; dataset: Hex; evaluation: Hex };
type Deployment = { contracts: Contracts; evidence: Evidence[] };
export type Pack = { dataset: string; datasetHash: Hex };
export type OfferPack = Pick<Quote, 'name' | 'offer' | 'price' | 'sampleCount' | 'histogram' | 'datasetHash'>;

export function validatePolicy(input: unknown): Policy {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid run settings.');
  const values = input as Record<string, unknown>;
  const policy: Policy = { ...defaultPolicy };
  const ranges = { budget: [1, 10_000], targetRecall: [1, 10_000], minimumGain: [0, 10_000], accuracyTolerance: [0, 10_000], imbalanceDigit: [0, 9], seed: [0, 2 ** 32 - 1] };
  for (const field of Object.keys(defaultPolicy) as (keyof Policy)[]) {
    const value = values[field] ?? defaultPolicy[field];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < ranges[field][0] || value > ranges[field][1]) {
      throw new Error(`Run setting ${field} is outside its supported range.`);
    }
    policy[field] = value;
  }
  return policy;
}

export async function installContracts(chain: Chain, prefix: string): Promise<Deployment> {
  const evidence: Evidence[] = [];
  async function deploy(name: ContractName, args: readonly unknown[] = []) {
    const step = await chain.send('owner', `${prefix}:deploy:${name}`, `Deploy ${name}`, deployBuild(name, args));
    if (!step.contract || await chain.code(step.contract) === '0x') throw new Error(`${name} deployment bytecode could not be verified.`);
    evidence.push(step);
    return step.contract;
  }
  const token = await deploy('MiraTestToken');
  const registry = await deploy('ProviderRegistry');
  const escrow = await deploy('ProcurementEscrow', [token, registry]);
  for (const provider of providerKeys) {
    const operation = `${prefix}:register:${provider}`;
    evidence.push(await chain.send(provider, operation, `Register ${provider === 'atlas' ? 'Atlas Data' : 'Signal Labs'}`,
      contractCall(registry, 'ProviderRegistry', 'register', [serviceKey(provider), mask])));
    if (!await read<bigint>(chain, registry, 'ProviderRegistry', 'providerId', [chain.addresses[provider]])) {
      throw new Error(`Registration state missing for ${provider}.`);
    }
  }
  return { contracts: { token, registry, escrow }, evidence };
}

export async function verifyContracts(chain: Chain, contracts: Contracts) {
  for (const address of Object.values(contracts)) {
    if (!/^0x[\da-f]{40}$/i.test(address) || await chain.code(address) === '0x') throw new Error('A deployment address has no contract code.');
  }
  const token = await read<Address>(chain, contracts.escrow, 'ProcurementEscrow', 'token');
  const registry = await read<Address>(chain, contracts.escrow, 'ProcurementEscrow', 'registry');
  if (token.toLowerCase() !== contracts.token.toLowerCase() || registry.toLowerCase() !== contracts.registry.toLowerCase()) {
    throw new Error('Escrow dependencies do not match the deployment manifest.');
  }
}

function writeActivity(run: Run, actor: string, title: string, description: string, phase?: Run['status']) {
  if (phase) run.status = phase;
  run.activity.push({ time: new Date().toISOString(), actor, title, description });
  saveRun(run);
}

export function addEvidence(run: Run, entry: Evidence) {
  const index = entry.hash ? run.evidence.findIndex(item => item.hash === entry.hash) : -1;
  // Keep journaling internals and signed request parameters out of the browser payload.
  const { label, role, status, gas, feeSats, hash, explorer, contract, detail } = entry;
  const publicEntry = { label, role, status, gas, feeSats, hash, explorer, contract, detail };
  if (index === -1) run.evidence.push(publicEntry);
  else run.evidence[index] = publicEntry;
  saveRun(run);
}

export function quoteCommitment(quote: Omit<Quote, 'hash' | 'signature'>, run: Run) {
  const asset = run.native ? { asset: 'signet-sats' } : {};
  const buyer = run.native?.buyerPublicKey ? { buyer: run.native.buyerPublicKey } : {};
  return hashBytes(canonical({ domain: 'MIRA provider quote v1', chain: run.mode, run: run.chainRunId, policy: run.policyHash, ...asset, ...buyer, quote }));
}

async function discoverOffers(chain: Chain, contracts: Contracts, run: Run, digit: number) {
  const offers: Quote[] = [];
  const { registry } = contracts;
  for (const provider of providerKeys) {
    const registered = await read<bigint>(chain, registry, 'ProviderRegistry', 'providerId', [chain.addresses[provider]]);
    if (!registered) continue;
    const record = await read<OnchainProvider>(chain, registry, 'ProviderRegistry', 'getProvider', [registered]);
    if (!record.active || record.account.toLowerCase() !== chain.addresses[provider].toLowerCase()
      || (record.capabilities & (1 << digit)) === 0 || record.service !== serviceKey(provider)) continue;
    const pack = await ml<OfferPack>('quote', { ...run.policy, provider, digit });
    const terms = { ...pack, provider, providerId: registered.toString(), address: record.account,
      targetCount: pack.histogram[digit], expiresAt: unixTime() + 1800 };
    const hash = quoteCommitment(terms, run);
    offers.push({ ...terms, hash, signature: chain.attestOffer(provider, hash) });
  }
  return offers;
}

const amount = (value: number) => parseEther(String(value));
const tokens = (value: bigint) => Number(formatEther(value));

export async function runProcurement(run: Run, getDeployment: () => Promise<{ chain: Chain } & Deployment>) {
  try {
    writeActivity(run, 'Diagnostics', 'Training baseline', 'A CPU SVM is fitted on the deliberately imbalanced digits training split.', 'diagnosing');
    const diagnosis = await ml<Diagnosis>('diagnose', run.policy);
    const digit = diagnosis.weakestDigit;
    run.diagnosis = diagnosis;
    writeActivity(run, 'Diagnostics', `Digit ${digit} needs more training data`, `${diagnosis.metrics.classes[digit].correct} of ${diagnosis.metrics.classes[digit].support} diagnosis samples were classified correctly.`, 'discovering');
    const { chain, contracts, evidence } = await getDeployment();
    run.contracts = contracts;
    for (const entry of evidence) addEvidence(run, entry);
    const { token, escrow } = contracts;
    const offers = await discoverOffers(chain, contracts, run, digit);
    run.quotes = offers;
    writeActivity(run, 'Registry', 'Provider offers collected', `${offers.length} active providers returned signed offers for digit ${digit}.`);
    if (!offers.some(offer => offer.price <= run.policy.budget && offer.targetCount > 0)) {
      writeActivity(run, 'Procurement', 'No offer within budget', 'Funding was skipped. Increase the test-token cap or change the experiment.', 'blocked');
      return;
    }
    const selection = await selectOffer(offers, digit, run.policy.budget);
    const quote = offers.find(offer => offer.provider === selection.provider)!;
    const { hash, signature, ...terms } = quote;
    if (quote.price > run.policy.budget || quote.expiresAt <= unixTime() || hash !== quoteCommitment(terms, run)
      || !chain.verifyOffer(quote.provider, hash, signature)) throw new Error('The chosen quote failed deterministic checks.');
    run.selected = quote.provider;
    run.selection = selection;
    writeActivity(run, selection.type === 'llm' ? 'LLM tool' : 'Rule-based selection', `Selected ${quote.name}`, selection.summary, 'funding');

    async function send(role: Role, key: string, label: string, build: Build) {
      addEvidence(run, await chain.send(role, `${run.id}:${key}`, label, build));
    }
    const cap = amount(run.policy.budget);
    await send('owner', 'approve', 'Approve run funding', contractCall(token, 'MiraTestToken', 'approve', [escrow, cap]));
    await send('owner', 'open', 'Open funded run', contractCall(escrow, 'ProcurementEscrow', 'openRun',
      [run.chainRunId, chain.addresses.agent, chain.addresses.evaluator, cap, run.policyHash]));
    const opened = await read<OnchainRun>(chain, escrow, 'ProcurementEscrow', 'getRun', [run.chainRunId]);
    if (opened.available !== cap || opened.policy !== run.policyHash) throw new Error('Confirmed funding differs from the approved run policy.');
    run.funds.available = tokens(opened.available);
    const jobId = hashBytes(`mira:job:${run.id}`);
    run.jobId = jobId;
    saveRun(run);
    const price = amount(quote.price);
    await send('agent', 'job', 'Reserve acquisition budget', contractCall(escrow, 'ProcurementEscrow', 'createJob',
      [run.chainRunId, jobId, BigInt(quote.providerId), quote.hash, run.policyHash, price, BigInt(quote.expiresAt)]));
    const funded = await read<OnchainJob>(chain, escrow, 'ProcurementEscrow', 'getJob', [jobId]);
    if (funded.status !== 1 || funded.provider.toLowerCase() !== quote.address.toLowerCase() || funded.quote !== quote.hash || funded.amount !== price) {
      throw new Error('Provider delivery was blocked because job terms did not match confirmed funding.');
    }
    const reserved = await read<OnchainRun>(chain, escrow, 'ProcurementEscrow', 'getRun', [run.chainRunId]);
    run.funds.available = tokens(reserved.available);
    run.funds.reserved = tokens(reserved.reserved);
    writeActivity(run, 'Escrow', 'Training data reserved', `${quote.price} test MIRA is reserved for the selected provider.`);

    const pack = await ml<Pack>('deliver', { ...run.policy, provider: quote.provider, digit });
    if (pack.datasetHash !== quote.datasetHash || hashBytes(pack.dataset) !== quote.datasetHash) throw new Error('Provider data failed the signed digest check.');
    run.datasetHash = pack.datasetHash;
    await send(quote.provider, 'submit', 'Commit delivered dataset', contractCall(escrow, 'ProcurementEscrow', 'submitWork', [jobId, run.datasetHash]));
    const submitted = await read<OnchainJob>(chain, escrow, 'ProcurementEscrow', 'getJob', [jobId]);
    if (submitted.status !== 2 || submitted.dataset !== pack.datasetHash) throw new Error('The escrow did not commit the delivered dataset.');
    writeActivity(run, quote.name, 'Dataset delivered', `The ${quote.sampleCount}-sample pack matches the provider’s committed SHA-256 digest.`, 'training');
    const evaluation = await ml<Evaluation>('evaluate', { ...run.policy, provider: quote.provider, digit, policy: run.policy, ...pack });
    run.evaluation = evaluation;
    const envelope = { jobId, evaluator: chain.addresses.evaluator, policyHash: run.policyHash, datasetHash: run.datasetHash, evaluation };
    run.evaluationHash = hashBytes(canonical(envelope));
    writeText(join(stateDir, 'artifacts', run.id, 'dataset.json'), pack.dataset);
    writeText(join(stateDir, 'artifacts', run.id, 'evaluation.json'), canonical(envelope));
    writeActivity(run, 'Evaluator', evaluation.accepted ? 'Candidate accepted' : 'Candidate rejected',
      `${evaluation.checks.filter(check => check.pass).length} of ${evaluation.checks.length} precommitted checks passed on the evaluator split.`, 'settling');

    const before = await read<bigint>(chain, token, 'MiraTestToken', 'balanceOf', [quote.address]);
    await send('evaluator', 'settle', evaluation.accepted ? 'Settle provider payment' : 'Reject and return reservation',
      contractCall(escrow, 'ProcurementEscrow', 'settle', [jobId, evaluation.accepted, run.evaluationHash]));
    const after = await read<bigint>(chain, token, 'MiraTestToken', 'balanceOf', [quote.address]);
    const finalJob = await read<OnchainJob>(chain, escrow, 'ProcurementEscrow', 'getJob', [jobId]);
    const finalRun = await read<OnchainRun>(chain, escrow, 'ProcurementEscrow', 'getRun', [run.chainRunId]);
    if (after - before !== (evaluation.accepted ? price : 0n) || finalJob.status !== (evaluation.accepted ? 3 : 4)
      || finalJob.evaluation !== run.evaluationHash || finalRun.reserved !== 0n || finalRun.available + finalRun.spent !== cap) {
      throw new Error('Settlement receipt and escrow accounting did not agree.');
    }
    run.funds = { available: tokens(finalRun.available), reserved: 0, spent: tokens(finalRun.spent), returned: 0, providerDelta: tokens(after - before) };
    saveRun(run);

    const probe = await chain.simulate('agent', contractCall(escrow, 'ProcurementEscrow', 'createJob',
      [run.chainRunId, hashBytes(`mira:overspend:${run.id}`), BigInt(quote.providerId), quote.hash,
        run.policyHash, finalRun.available + 1n, BigInt(unixTime() + 1800)]));
    if (probe.ok || (probe.error !== 'BudgetExceeded' && explainRevert(probe.data) !== 'BudgetExceeded')) {
      throw new Error('The escrow did not return the expected BudgetExceeded error.');
    }
    addEvidence(run, { label: 'Overspend guard', role: 'agent', status: 'simulation-rejected', gas: probe.gas, detail: 'BudgetExceeded' });
    await send('owner', 'close', 'Return unspent tokens and close run', contractCall(escrow, 'ProcurementEscrow', 'closeRun', [run.chainRunId]));
    const closed = await read<OnchainRun>(chain, escrow, 'ProcurementEscrow', 'getRun', [run.chainRunId]);
    if (!closed.closed || closed.available !== 0n || closed.spent !== finalRun.spent) throw new Error('Run closing was not confirmed.');
    run.funds.returned = run.funds.available;
    run.funds.available = 0;
    writeActivity(run, 'Escrow', evaluation.accepted ? 'Provider paid and run closed' : 'Run closed with no payout',
      `${run.funds.spent} test MIRA paid to the provider. ${run.funds.returned} returned to the owner. An overspend was rejected in simulation.`,
      evaluation.accepted ? 'completed' : 'rejected');
  } catch (error) {
    run.error = error instanceof Error ? error.message : 'The workflow failed.';
    writeActivity(run, 'MIRA', 'Run interrupted', run.error, run.mode === 'signet' ? 'blocked' : 'failed');
  }
}
