import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { Drive, Sandbox } from '@vercel/sandbox';

const drive = await Drive.getOrCreate({ name: 'mira-checkout-data' });
const sandbox = await Sandbox.getOrCreate({
  name: 'mira-checkout', persistent: true, ports: [], mounts: { '/mnt/mira': drive },
  timeout: 15 * 60_000, snapshotExpiration: 0, keepLastSnapshots: { count: 1 },
});
const files = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'ml/requirements.txt', 'ml/experiment.py',
  'contracts/Mira.sol', 'scripts/signet.ts', 'scripts/checkout-request.ts',
  ...['shared', 'server'].flatMap(dir => readdirSync(dir).filter(name => name.endsWith('.ts')).sort().map(name => dir + '/' + name))];
const source = files.map(path => ({ path, content: readFileSync(path) }));
const digest = createHash('sha256');
for (const file of source) digest.update(file.path).update('\0').update(file.content).update('\0');
const release = '/vercel/mira-releases/' + digest.digest('hex').slice(0, 16);
const stateDir = '/mnt/mira/state';

async function command(cmd, args, options = {}) {
  const result = await sandbox.runCommand({ cmd, args, ...options });
  if (result.exitCode !== 0) throw new Error(`${cmd} exited ${result.exitCode}: ${(await result.stderr()).slice(-1800)}`);
}
await command('install', ['-d', '-m', '700', '-o', 'ubuntu', '-g', 'ubuntu', stateDir], { sudo: true });
await command('mkdir', ['-p', release]);
await sandbox.writeFiles(source.map(file => ({ ...file, path: release + '/' + file.path })));
console.log('Installing the pinned Node and Python dependencies.');
await command('npx', ['--yes', 'pnpm@12.26.0', 'install', '--frozen-lockfile'], { cwd: release });
await command('uv', ['python', 'install', '3.12']);
await command('uv', ['venv', '--allow-existing', '--python', '3.12', '.venv'], { cwd: release });
await command('uv', ['pip', 'install', '--python', '.venv/bin/python', '-r', 'ml/requirements.txt'], { cwd: release });
await command('node', ['--import', 'tsx', 'scripts/signet.ts', 'accounts'], { cwd: release, env: { MIRA_STATE_DIR: stateDir } });
await command('node', ['--import', 'tsx', 'scripts/checkout-request.ts', 'GET', '/api/runs'], { cwd: release, env: { MIRA_STATE_DIR: stateDir } });
await command('ln', ['-sfn', release, release + '.link']);
await command('mv', ['-Tf', release + '.link', '/vercel/mira-current']);
console.log('Private checkout backend ready.');
