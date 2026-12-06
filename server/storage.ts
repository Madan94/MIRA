import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Mode, Policy, Run } from '../shared/types.ts';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const stateDir = resolve(root, process.env.MIRA_STATE_DIR ?? '.mira');
const runsDir = join(stateDir, 'runs');
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

export function writeJson(path: string, data: unknown) {
  writeText(path, JSON.stringify(data, null, 2) + '\n');
}

export function writeText(path: string, data: string) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, data, { mode: 0o600 });
  renameSync(temp, path);
}

export function hashBytes(data: string): `0x${string}` {
  return `0x${createHash('sha256').update(data).digest('hex')}`;
}

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).sort(([left], [right]) => left < right ? -1 : Number(left > right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function createRun(policy: Policy, mode: Mode) {
  const id = randomUUID();
  const run: Run = {
    id, mode, policy, date: new Date().toISOString(), status: 'queued',
    chainRunId: hashBytes(`mira:run:${id}`), policyHash: hashBytes(canonical({ version: 1, minSupport: 20, ...policy })),
    quotes: [], funds: { available: 0, reserved: 0, spent: 0, returned: 0 }, activity: [], evidence: [],
  };
  saveRun(run);
  return run;
}

export function saveRun(run: Run) {
  if (!uuid.test(run.id)) throw new Error('Invalid run identifier');
  writeJson(join(runsDir, `${run.id}.json`), run);
}

export function readRun(id: string) {
  if (!uuid.test(id)) return undefined;
  return readJson<Run>(join(runsDir, `${id}.json`));
}

export function listRuns() {
  mkdirSync(runsDir, { recursive: true, mode: 0o700 });
  return readdirSync(runsDir).filter(file => file.endsWith('.json')).flatMap(file => {
    const run = readRun(file.slice(0, -5));
    return run ? [run] : [];
  }).sort((left, right) => right.date.localeCompare(left.date));
}
