import { useEffect, useState, type FormEvent } from 'react';
import { PageFooter, PageHeader } from './shell.tsx';
import { Workspace } from './workspace.tsx';

export function OperatorWorkspace() {
  const [status, setStatus] = useState<'loading' | 'locked' | 'open'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const lock = () => setStatus('locked');
    window.addEventListener('mira-session-expired', lock);
    void fetch('/api/session').then(response => setStatus(response.ok ? 'open' : 'locked')).catch(lock);
    return () => window.removeEventListener('mira-session-expired', lock);
  }, []);
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get('password');
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
      if (!response.ok) throw new Error((await response.json()).error);
      setStatus('open');
    } catch (e) { setError(e instanceof Error ? e.message : 'Sign-in failed.'); }
    finally { setBusy(false); }
  }
  async function signOut() {
    const response = await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (response.ok || response.status === 401) setStatus('locked');
    else window.alert('Sign-out failed. Please try again.');
  }
  if (status === 'open') return <Workspace onSignOut={() => { void signOut().catch(() => window.alert('Sign-out failed. Please try again.')); }} />;
  return <div className="workspace" id="top"><PageHeader label="Project navigation" action={<a className="button button-outline" href="/demo">Benchmark demo</a>}><a href="/">Project home</a></PageHeader>
    <main className="shell workspace-body" id="main-content"><div className="workspace-title"><h1>Operator sign-in</h1>
      <p>Sign in to evaluate offers and authorize payments from the hosted Signet wallets.</p></div>
      {status === 'loading' ? <p role="status">Checking session…</p> : <form className="panel operator-form" onSubmit={signIn}>
        <label htmlFor="operator-password">Operator password</label>
        <span className="input-wrap"><input id="operator-password" name="password" type="password" autoComplete="current-password" required /></span>
        {error && <p role="alert">{error}</p>}<button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>}
    </main><PageFooter home /></div>;
}
