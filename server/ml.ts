import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { root } from './storage.ts';

type Action = 'diagnose' | 'quote' | 'deliver' | 'evaluate';

export function ml<Result>(action: Action, input: unknown): Promise<Result> {
  return new Promise((resolve, reject) => {
    const binary = process.env.MIRA_PYTHON ?? join(root, '.venv/bin/python');
    const child = spawn(binary, [join(root, 'ml/experiment.py'), action], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH, LC_ALL: 'C.UTF-8', OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' } });
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => child.kill('SIGKILL'), 45_000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (data: string) => {
      stdout += data;
      if (stdout.length > 1_000_000) child.kill('SIGKILL');
    });
    child.stderr.on('data', (data: string) => { if (stderr.length < 4000) stderr += data; });
    child.stdin.on('error', () => { /* the process error or exit reports the failure */ });
    child.on('error', error => {
      clearTimeout(timeout);
      reject(new Error((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Python environment missing. Install ml/requirements.txt first.' : 'Unable to start the ML service.'));
    });
    child.on('close', code => {
      clearTimeout(timeout);
      if (code !== 0) {
        const lastLine = stderr.trim().split('\n').at(-1);
        reject(new Error(lastLine || `The ${action} worker exceeded its time or output limit.`));
        return;
      }
      try { resolve(JSON.parse(stdout) as Result); }
      catch { reject(new Error(`The ${action} worker returned invalid JSON.`)); }
    });
    child.stdin.end(JSON.stringify(input));
  });
}
