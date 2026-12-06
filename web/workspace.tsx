import { ConnectWallet } from './wallet.tsx';
import { signTaurusPayment, TaurusWallet, type TaurusAccount } from './taurus.tsx';
import { BenchmarkExample } from './landing.tsx';
import { ArrowRight, ChevronDown, CircleAlert, Download, FlaskConical, Plus, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { defaultPolicy, type Policy, type Run, type TaurusPaymentTerms } from '../shared/types.ts';
import { PageFooter, PageHeader } from './shell.tsx';
import { Badge, Blank, Code, formatDate, Overview, Providers, RunBadge, shortId, Transactions } from './report.tsx';

const tabs = [
  { id: 'overview', label: 'Overview', title: 'Procurement workspace', description: 'Find your classifier’s weakest digit, evaluate a training pack, and approve its purchase.' },
  { id: 'providers', label: 'Providers', title: 'Training providers', description: 'Compare prices and labeled samples before choosing an offer to evaluate.' },
  { id: 'runs', label: 'Runs', title: 'Order history', description: 'Open an order to review its model results, provider decision, and payments.' },
  { id: 'transactions', label: 'Transactions', title: 'Transaction records', description: 'Inspect the selected order’s transaction status, commitments, and receipts.' },
] as const;
type Tab = (typeof tabs)[number]['id'];
type RunSummary = Pick<Run, 'id' | 'mode' | 'status' | 'date' | 'policy' | 'funds' | 'selected'> & { digit?: number; native: boolean };
type CheckoutAction = 'evaluate' | 'request' | 'pay' | 'check';
type FundingAccount = { role: string; bitcoinAddress: string; tachiPublicKey: string; spendableSats: string };

let visitorSession: Promise<Response> | undefined;
async function startSession() {
  if (import.meta.env.MODE !== 'hosted') return;
  visitorSession ??= fetch('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  try {
    if (!(await visitorSession).ok) throw new Error('Could not open this browser’s workspace.');
  } catch (error) { visitorSession = undefined; throw error; }
}

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  await startSession();
  const response = await fetch(path, options);
  if (response.status === 401) visitorSession = undefined;
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Unable to contact the MIRA service.'), { status: response.status });
  return data as T;
}

function RunForm({ onClose, onStart, starting, error, buyer }: {
  onClose: () => void; onStart: (policy: Policy) => void; starting: boolean; error: string; buyer?: TaurusAccount;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const fields = [
    { key: 'budget', label: 'Data budget cap', unit: 'sats', min: 1, max: 10_000, step: 1, factor: 1 },
    { key: 'targetRecall', label: 'Target class recall', unit: '%', min: 0.01, max: 100, step: 0.01, factor: 100 },
    { key: 'minimumGain', label: 'Minimum recall gain', unit: 'pp', min: 0, max: 100, step: 0.01, factor: 100 },
    { key: 'accuracyTolerance', label: 'Maximum accuracy drop', unit: 'pp', min: 0, max: 100, step: 0.01, factor: 100 },
  ] as const;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const policy = { ...defaultPolicy };
    for (const field of fields) policy[field.key] = Math.round(Number(data.get(field.key)) * field.factor);
    policy.seed = Number(data.get('seed'));
    policy.imbalanceDigit = Number(data.get('imbalanceDigit'));
    onStart(policy);
  }
  return <dialog className="run-dialog" ref={dialog} aria-labelledby="new-run-title" onCancel={event => { event.preventDefault(); if (!starting) onClose(); }}>
    <div className="dialog-heading"><div className="provider-icon"><FlaskConical size={21} /></div><button type="button" className="icon-button" aria-label="Close new run" onClick={onClose} disabled={starting}><X size={20} /></button></div>
    <h2 id="new-run-title">New training-data order</h2><p>Set the purchase cap and evaluation criteria, then review the provider offers.</p>
    <form onSubmit={submit}>
      <div className="fields">{fields.map(field => <label key={field.key}>{field.label}<span className="input-wrap"><input name={field.key} type="number" required min={field.min} max={field.max} step={field.step} defaultValue={defaultPolicy[field.key] / field.factor} /><span>{field.unit}</span></span></label>)}</div>
      <details className="advanced"><summary>Benchmark settings <ChevronDown size={15} /></summary><div className="fields">
        <label>Training imbalance digit<span className="input-wrap"><input name="imbalanceDigit" type="number" required min="0" max="9" defaultValue={defaultPolicy.imbalanceDigit} /></span></label>
        <label>Split seed<span className="input-wrap"><input name="seed" type="number" required min="0" max="4294967295" defaultValue={defaultPolicy.seed} /></span></label></div>
      </details>
      <div className="run-mode-note"><Badge tone="gold">Tachi Signet</Badge>
        <small>{buyer ? `Buyer · TAURUS ${shortId(buyer.publicKey)}` : 'Buyer · MIRA checkout wallet'}</small>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="button button-outline" type="button" onClick={onClose} disabled={starting}>Cancel</button>
        <button className="button button-primary" type="submit" disabled={starting}>{starting ? 'Analyzing…' : 'Analyze classifier'}<ArrowRight size={17} /></button></div>
    </form>
  </dialog>;
}

function HistoryTable({ runs, selected, onChoose }: { runs: RunSummary[]; selected?: string; onChoose: (id: string) => void }) {
  return <section className="panel" aria-label="Recorded orders">
    {runs.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Started</th><th>Network</th><th>Weakest digit</th><th>Spent / cap</th><th>Status</th><th><span className="sr-only">Open run</span></th></tr></thead>
      <tbody>{runs.map(run => <tr key={run.id} className={selected === run.id ? 'current-row' : ''}><td data-label="Started"><strong>{formatDate(run.date)}</strong><small>{shortId(run.id)}</small></td>
        <td data-label="Network">{run.mode === 'signet' ? 'Tachi Signet' : 'Local EVM'}</td><td data-label="Weakest digit">{run.digit ?? '—'}</td><td data-label="Spent / cap">{run.funds.spent} / {run.policy.budget} {run.native ? 'sats' : 'MIRA'}</td><td data-label="Status"><RunBadge status={run.status} /></td>
        <td data-label="Order"><button className="text-link" onClick={() => onChoose(run.id)} aria-label={`Open run from ${formatDate(run.date)}`}>Open <ArrowRight size={14} /></button></td></tr>)}</tbody></table></div>
      : <Blank title="No runs yet" description="Each benchmark records its policy, model metrics, provider decision and contract actions here." />}
  </section>;
}

function SignetFunding({ buyerPublicKey }: { buyerPublicKey?: string }) {
  const [accounts, setAccounts] = useState<FundingAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    setLoading(true);
    setError('');
    try { setAccounts(await api<FundingAccount[]>(`/api/signet/accounts${buyerPublicKey ? `/${buyerPublicKey}` : ''}`)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not read balances.'); }
    finally { setLoading(false); }
  }
  const names: Record<string, string> = { owner: buyerPublicKey ? 'TAURUS buyer' : 'MIRA buyer', atlas: 'Atlas Data', signal: 'Signal Labs' };
  return <details className="panel signet-details">
    <summary>Signet wallets and funding <ChevronDown size={15} /></summary>
    <p>Use spendable Tachi Signet sats for the purchase and a 1-sat buyer fee. Your chosen provider needs at least 2 sats. In TAURUS, use Send → Tachi and the provider’s Tachi key to fund the provider.</p>
    {import.meta.env.MODE === 'hosted' && <p>Keep this browser’s site data to retain access to your hosted orders and provider wallets.</p>}
    <div className="checkout-actions"><button type="button" className="button button-outline compact" disabled={loading} onClick={() => void load()}>
      {loading ? 'Reading Signet…' : 'Check spendable balances'}</button>
      <a className="text-link" href="https://docs.tachibtc.com/vtxo-quickstart/" target="_blank" rel="noreferrer">Funding guide <ArrowRight size={14} /></a></div>
    {error && <p role="alert">{error}</p>}
    {!!accounts.length && <div className="table-scroll"><table className="data-table funding-table"><thead><tr><th>Wallet</th><th>Signet address</th><th>Tachi key</th><th>Spendable sats</th></tr></thead>
      <tbody>{accounts.map(account => <tr key={account.role}><td data-label="Wallet">{names[account.role]}</td><td data-label="Signet address"><Code value={account.bitcoinAddress} /></td>
        <td data-label="Tachi key"><Code value={account.tachiPublicKey} /></td><td data-label="Spendable sats">{account.spendableSats}</td></tr>)}</tbody></table></div>}
  </details>;
}

function Purchase({ run, busy, connectedBuyer, canResend, onAction, onOffers }: {
  run: Run; busy: boolean; connectedBuyer?: string; canResend: boolean;
  onAction: (action: CheckoutAction, authorization?: string) => void; onOffers: () => void;
}) {
  const quote = run.quotes.find(offer => offer.provider === run.selected);
  const checkout = run.native;
  if (!checkout) return null;
  if (!quote || !run.evaluation?.accepted) return <section className="panel checkout-panel">
    <div><h2>Choose a training pack</h2><p>Pick a signed offer and review how it improves the classifier before authorizing payment.</p></div>
    <button type="button" className="button button-primary compact" onClick={onOffers}>Review offers <ArrowRight size={15} /></button>
  </section>;

  const confirmed = run.status === 'completed';
  const open = checkout.requestStatus === 'open';
  const pendingRequest = checkout.requestStatus === 'pending';
  const walletBuyer = checkout.buyerPublicKey;
  const needsWallet = Boolean(walletBuyer && walletBuyer !== connectedBuyer);
  return <section className="panel checkout-panel">
    <div><h2>{confirmed ? 'Payment confirmed' : `Purchase from ${quote.name}`}</h2>
      <p>{confirmed ? `${quote.name} received ${quote.price} sats on Signet.`
        : `${quote.price} Signet sats for ${quote.sampleCount} training samples, plus a 1-sat buyer fee.`}</p>
      {walletBuyer && <p>{confirmed ? 'Confirmed TAURUS payer' : 'TAURUS buyer'} <Code value={walletBuyer} /></p>}
      {open && !checkout.paymentHash && !canResend && needsWallet && <p>Connect the TAURUS account attached to this order to pay.</p>}
    </div>
    <div className="checkout-actions">
      {confirmed && <a className="button button-primary compact" href={`/api/runs/${run.id}/dataset`}>Download training pack <Download size={15} /></a>}
      {!checkout.requestId && !confirmed && <button type="button" className="button button-primary compact" disabled={busy} onClick={() => onAction('request', quote.hash)}>Open request · 1 sat provider fee</button>}
      {open && !checkout.paymentHash && <button type="button" className="button button-primary compact" disabled={busy || (needsWallet && !canResend)} onClick={() => onAction('pay', checkout.requestId)}>
        {canResend ? 'Resend signed payment' : `Pay ${quote.price} sats${walletBuyer ? ' with TAURUS' : ''}`} <ArrowRight size={15} />
      </button>}
      {!confirmed && (pendingRequest || checkout.paymentHash) && run.status !== 'failed' && <>
        <button type="button" className="button button-primary compact" disabled={busy} onClick={() => onAction('check')}>Check confirmation</button>
        <button type="button" className="button button-outline compact" disabled={busy} onClick={() => checkout.paymentHash ? onAction('pay', checkout.requestId) : onAction('request', quote.hash)}>Resend signed transaction</button>
      </>}
    </div>
  </section>;
}

function readSelection() {
  return new URLSearchParams(window.location.search).get('run') ?? '';
}

export function Workspace() {
  const [tab, setTab] = useState<Tab>('overview');
  const page = tabs.find(item => item.id === tab)!;
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [runId, setRunId] = useState(readSelection);
  const [run, setRun] = useState<Run>();
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<{ buyer?: TaurusAccount }>();
  const [starting, setStarting] = useState(false);
  const [formError, setFormError] = useState('');
  const [requestError, setRequestError] = useState('');
  const [actionStatus, setActionStatus] = useState('');
  const [taurus, setTaurus] = useState<TaurusAccount>();
  const signedPayment = useRef<{ runId: string; requestId: string; hex: string } | undefined>(undefined);
  const actionBusy = Boolean(actionStatus);
  const selected = run?.id === runId ? run : undefined;
  const pending = signedPayment.current;
  const canResend = Boolean(pending && pending.runId === selected?.id && pending.requestId === selected?.native?.requestId);

  function choose(id: string, openOverview = false) {
    const url = new URL(window.location.href);
    url.searchParams.set('run', id);
    window.history.replaceState(null, '', url);
    setRunId(id);
    if (openOverview) setTab('overview');
  }

  useEffect(() => {
    let alive = true;
    async function refresh() {
      try {
        const history = await api<RunSummary[]>('/api/runs');
        if (!alive) return;
        setRuns(history);
        const latest = history.find(item => item.native);
        if (!runId && latest) choose(latest.id);
        if (!runId) setRequestError('');
      } catch (error) {
        if (alive) setRequestError(error instanceof Error ? error.message : 'Unable to load the workspace.');
      } finally {
        if (alive) setLoading(false);
      }
    }
    void refresh();
    return () => { alive = false; };
  }, [runId]);

  useEffect(() => {
    if (!runId) return;
    let alive = true;
    const controller = new AbortController();
    async function refresh() {
      try {
        const current = await api<Run>(`/api/runs/${encodeURIComponent(runId)}`, { signal: controller.signal });
        if (!alive) return;
        setRun(current);
        setRequestError('');
      } catch (error) {
        if (!alive) return;
        setRequestError(error instanceof Error ? error.message : 'Failed to refresh run.');
      }
    }
    void refresh();
    return () => { alive = false; controller.abort(); };
  }, [runId]);

  const openForm = () => { setFormError(''); setDraft({ buyer: taurus }); };
  async function start(policy: Policy) {
    setFormError('');
    setStarting(true);
    try {
      const next = await api<Run>('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...policy, buyerPublicKey: draft?.buyer?.publicKey }) });
      setRun(next);
      choose(next.id, true);
      setDraft(undefined);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not start a run.');
    } finally { setStarting(false); }
  }

  async function advance(action: CheckoutAction, authorization?: string) {
    if (!selected || actionBusy) return;
    setRequestError('');
    setActionStatus('Processing checkout action…');
    const endpoint = `/api/runs/${selected.id}`;
    const headers = { 'Content-Type': 'application/json' };
    const post = (body: object): RequestInit => ({ method: 'POST', headers, body: JSON.stringify(body) });
    try {
      let signedTachiTxHex: string | undefined;
      const buyer = selected.native?.buyerPublicKey;
      if (action === 'pay' && buyer && authorization && !selected.native?.paymentHash) {
        if (canResend) signedTachiTxHex = pending?.hex;
        else {
          if (taurus?.publicKey !== buyer) throw new Error('Connect the TAURUS account attached to this order.');
          const terms = await api<TaurusPaymentTerms>(`${endpoint}/pay-terms`, post({ authorization }));
          setActionStatus('Review and approve this payment in TAURUS.');
          signedTachiTxHex = await signTaurusPayment(buyer, terms);
          signedPayment.current = { runId: selected.id, requestId: authorization, hex: signedTachiTxHex };
        }
        setActionStatus('Submitting the signed payment to Tachi Signet…');
      }
      const next = await api<Run>(`${endpoint}/${action}`, post({ authorization, signedTachiTxHex }));
      if (signedTachiTxHex !== undefined || next.native?.paymentHash) {
        if (signedPayment.current?.runId === selected.id) signedPayment.current = undefined;
      }
      setRun(next);
      setRuns(current => current.map(item => item.id === next.id ? { ...item, status: next.status, funds: next.funds } : item));
      if (action === 'evaluate') setTab('overview');
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'Checkout action failed.');
      const saved = await api<Run>(endpoint).catch(() => undefined);
      if (saved) setRun(saved);
      if (signedPayment.current?.runId === selected.id && (saved?.native?.paymentHash
        || (error instanceof Error && 'status' in error && error.status === 400))) signedPayment.current = undefined;
    } finally { setActionStatus(''); }
  }

  const loadingOrder = !selected && (loading || Boolean(runId && !requestError));
  return <div className="workspace" id="top">
    <PageHeader label="Workspace sections" action={<button type="button" className="button button-primary nav-launch" onClick={openForm} disabled={actionBusy}><Plus size={18} /> New order</button>}>
      {tabs.map(({ id, label }) => <button type="button" key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>{label}</button>)}
    </PageHeader>
    <main className="shell workspace-body" id="main-content">
      <div className="workspace-title"><h1>{page.title}</h1><p>{page.description}</p></div>
      <div className="run-bar"><Badge tone="gold">{selected?.mode === 'local' ? 'Historical local EVM' : 'Tachi Signet'}</Badge>
        {selected && <><span className="run-id">Run {shortId(selected.id)}</span><RunBadge status={selected.status} /></>}
        {loadingOrder && <span role="status">Loading order…</span>}
      </div>
      <TaurusWallet account={taurus} onAccount={setTaurus} />
      <SignetFunding key={taurus?.publicKey ?? 'mira'} buyerPublicKey={taurus?.publicKey} />
      {(requestError || selected?.error) && <div className="error-banner" role="status"><CircleAlert size={17} />{requestError || selected?.error}</div>}
      {actionBusy && <div className="run-bar" role="status"><span><Wallet size={16} /> {actionStatus}</span></div>}
      {tab === 'overview' && selected?.native && <Purchase run={selected} busy={actionBusy} connectedBuyer={taurus?.publicKey} canResend={canResend}
        onAction={(action, authorization) => void advance(action, authorization)} onOffers={() => setTab('providers')} />}
      {!loadingOrder && tab === 'overview' && <Overview key={selected?.id ?? 'empty'} run={selected} onStart={openForm} />}
      {!loadingOrder && tab === 'providers' && <Providers run={selected} onStart={openForm} busy={actionBusy} onReview={provider => void advance('evaluate', provider)} />}
      {tab === 'runs' && <HistoryTable runs={runs} selected={runId} onChoose={id => { if (!actionBusy) choose(id, true); }} />}
      {!loadingOrder && tab === 'transactions' && <Transactions run={selected} />}
      {!loadingOrder && !selected && !requestError && tab === 'overview' && <div className="workspace-example"><BenchmarkExample /></div>}
      {tab === 'overview' && <ConnectWallet />}
    </main>
    {draft && <RunForm onClose={() => setDraft(undefined)} onStart={policy => void start(policy)} starting={starting} error={formError} buyer={draft.buyer} />}
    <PageFooter home />
  </div>;
}
