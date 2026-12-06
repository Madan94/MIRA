import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { parseEther } from 'viem';

const directory = mkdtempSync(join(tmpdir(), 'mira-test-'));
process.env.MIRA_STATE_DIR = directory;
delete process.env.OPENAI_API_KEY;
const { createRun, readRun, hashBytes } = await import('../server/storage.ts');
const { contractCall, explainRevert, read } = await import('../server/contracts.ts');
const { localChain } = await import('../server/local-chain.ts');
const { installContracts, runProcurement, validatePolicy } = await import('../server/procurement.ts');
after(() => rmSync(directory, { recursive: true, force: true }));

test('Cancun escrow binds policy, rejects unauthorized and duplicate actions, and refunds an expired job', async () => {
  let now = 1_800_000_000;
  const chain = await localChain(() => now);
  const { contracts: { token, registry, escrow }, evidence } = await installContracts(chain, 'guard-test');
  assert.ok(evidence.every(item => item.gas && item.gas <= 1_000_000));
  const runId = hashBytes('run');
  const jobId = hashBytes('job');
  const policyHash = hashBytes('policy');
  const datasetHash = hashBytes('dataset');
  const quote = hashBytes('quote');
  const provider = await read<bigint>(chain, registry, 'ProviderRegistry', 'providerId', [chain.addresses.atlas]);
  const cap = parseEther('100');
  const price = parseEther('64');
  const deadline = BigInt(now + 300);
  await chain.send('owner', 'approve', 'approve', contractCall(token, 'MiraTestToken', 'approve', [escrow, cap]));
  await chain.send('owner', 'open', 'open', contractCall(escrow, 'ProcurementEscrow', 'openRun', [runId, chain.addresses.agent, chain.addresses.evaluator, cap, policyHash]));
  const jobBuild = (terms = policyHash, total = price, id = jobId) => contractCall(escrow, 'ProcurementEscrow', 'createJob', [runId, id, provider, quote, terms, total, deadline]);
  assert.equal(explainRevert((await chain.simulate('owner', jobBuild())).data), 'Unauthorized');
  assert.equal(explainRevert((await chain.simulate('agent', jobBuild(hashBytes('different-policy')))).data), 'InvalidTerms');
  assert.equal(explainRevert((await chain.simulate('agent', jobBuild(policyHash, cap + 1n))).data), 'BudgetExceeded');
  assert.equal((await chain.simulate('agent', jobBuild())).ok, true);
  await chain.send('agent', 'reserve', 'reserve', jobBuild());
  assert.equal(explainRevert((await chain.simulate('agent', jobBuild())).data), 'InvalidState');
  const submit = contractCall(escrow, 'ProcurementEscrow', 'submitWork', [jobId, datasetHash]);
  assert.equal(explainRevert((await chain.simulate('signal', submit)).data), 'Unauthorized');
  await chain.send('atlas', 'submit', 'submit', submit);
  const settle = contractCall(escrow, 'ProcurementEscrow', 'settle', [jobId, true, hashBytes('evaluation')]);
  assert.equal(explainRevert((await chain.simulate('agent', settle)).data), 'Unauthorized');
  const close = contractCall(escrow, 'ProcurementEscrow', 'closeRun', [runId]);
  assert.equal(explainRevert((await chain.simulate('owner', close)).data), 'InvalidState');
  now = Number(deadline);
  assert.equal(explainRevert((await chain.simulate('evaluator', settle)).data), 'InvalidState');
  await chain.send('owner', 'expire', 'expire', contractCall(escrow, 'ProcurementEscrow', 'expireJob', [jobId]));
  const status = await read<{ available: bigint; reserved: bigint; spent: bigint }>(chain, escrow, 'ProcurementEscrow', 'getRun', [runId]);
  assert.deepEqual([status.available, status.reserved, status.spent], [cap, 0n, 0n]);
  await chain.send('owner', 'close', 'close', close);
  assert.equal(await read(chain, token, 'MiraTestToken', 'balanceOf', [escrow]), 0n);
});

test('full local benchmark selects a provider, verifies artifacts, and pays once', async () => {
  const run = createRun(validatePolicy({}), 'local');
  await runProcurement(run, async () => {
    const chain = await localChain();
    return { chain, ...await installContracts(chain, run.id) };
  });
  assert.equal(run.status, 'completed', run.error);
  assert.ok(run.diagnosis && run.evaluation);
  assert.equal(run.evaluation.accepted, true);
  assert.equal(run.selection?.type, 'rule-based');
  const digit = run.diagnosis.weakestDigit;
  const landingExample = JSON.parse(readFileSync(new URL('../web/benchmark-example.json', import.meta.url), 'utf8'));
  assert.deepEqual({
    digit,
    diagnosisAccuracy: run.diagnosis.metrics.accuracy,
    diagnosisDigit: run.diagnosis.metrics.classes[digit],
    finalTest: { baseline: run.evaluation.finalTest.baseline.classes[digit], candidate: run.evaluation.finalTest.candidate.classes[digit] },
    acceptance: { target: run.policy.targetRecall, measured: run.evaluation.acceptance.candidate.classes[digit].recall },
    quotes: run.quotes.map(({ name, provider, price, targetCount, sampleCount }) => ({ name, provider, price, targetCount, sampleCount })),
    selected: run.selected,
    funds: { budget: run.policy.budget, paid: run.funds.spent, returned: run.funds.returned },
  }, landingExample, 'Landing page benchmark must match a reproduced default run');
  assert.equal(run.funds.providerDelta, 64);
  assert.ok(run.evidence.some(entry => entry.status === 'simulation-rejected' && entry.detail === 'BudgetExceeded'));
  assert.ok(run.evidence.every(entry => !entry.hash && !entry.explorer));
  assert.equal(readRun(run.id)?.status, 'completed');
  for (const [artifact, digest] of [['dataset', run.datasetHash], ['evaluation', run.evaluationHash]]) {
    assert.equal(hashBytes(readFileSync(join(directory, 'artifacts', run.id, `${artifact}.json`), 'utf8')), digest);
  }
});

test('a lower cap selects Atlas and a failed acceptance check refunds the whole budget', async () => {
  const run = createRun(validatePolicy({ budget: 50, targetRecall: 10000 }), 'local');
  await runProcurement(run, async () => {
    const chain = await localChain();
    return { chain, ...await installContracts(chain, run.id) };
  });
  assert.equal(run.status, 'rejected', run.error);
  assert.equal(run.selected, 'atlas');
  assert.equal(run.evaluation?.accepted, false);
  assert.equal(run.funds.providerDelta, 0);
  assert.equal(run.funds.returned, 50);
  assert.equal(run.funds.reserved, 0);
});
