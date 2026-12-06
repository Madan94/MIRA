import { Activity, ArrowRight, ArrowUpRight, Check, CircleAlert, Copy, Database, FlaskConical, ReceiptText, ShieldCheck, Terminal, Wallet } from 'lucide-react';
import { useState } from 'react';
import type { Evidence, Metrics, ProviderKey, Run, Sample } from '../shared/types.ts';

export const percent = (value: number) => `${(value / 100).toFixed(1)}%`;
export const shortId = (value: string) => `${value.slice(0, 8)}…${value.slice(-5)}`;
export const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
export const phaseLabel: Record<Run['status'], string> = { queued: 'Queued', diagnosing: 'Diagnosing', discovering: 'Discovering', funding: 'Funding', training: 'Training', settling: 'Settling', completed: 'Completed', rejected: 'Rejected', blocked: 'Blocked', failed: 'Failed' };

export function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: string }) {
  return <span className={`badge badge-${tone}`}><i />{children}</span>;
}

export function RunBadge({ status }: { status: Run['status'] }) {
  return <Badge tone={status === 'completed' ? 'green' : ['rejected', 'failed'].includes(status) ? 'red' : 'gold'}>{phaseLabel[status]}</Badge>;
}

export function Blank({ title, description, children, icon: Icon = FlaskConical }: { title: string; description: string; children?: React.ReactNode; icon?: typeof FlaskConical }) {
  return <div className="blank"><div className="blank-icon"><Icon size={24} strokeWidth={1.55} /></div>
    <h3>{title}</h3><p>{description}</p>{children}</div>;
}

function Metric({ label, value, description, icon: Icon }: { label: string; value: string; description: string; icon: typeof Wallet }) {
  return <article className="metric"><div className="metric-label"><span>{label}</span><Icon size={17} /></div><strong>{value}</strong><small>{description}</small></article>;
}

function RecallBars({ baseline, candidate, digit }: { baseline: Metrics; candidate?: Metrics; digit: number }) {
  return <div className="recall-bars" aria-label="Per digit recall">
    <div className="chart-legend"><span><i />Baseline</span>{candidate && <span><i className="candidate" />Candidate</span>}</div>
    {baseline.classes.map(item => {
      const next = candidate?.classes[item.digit];
      return <div className={`bar-row${item.digit === digit ? ' bar-weak' : ''}`} key={item.digit}>
        <span>{item.digit}</span><div className="bar-tracks" title={`Digit ${item.digit}, baseline ${percent(item.recall)}${next ? `, candidate ${percent(next.recall)}` : ''}`}>
          <div className="bar-track"><i style={{ width: percent(item.recall) }} /></div>
          {next && <div className="bar-track"><i className="candidate" style={{ width: percent(next.recall) }} /></div>}
        </div><small>{percent(next?.recall ?? item.recall)}</small>
      </div>;
    })}
  </div>;
}

function Confusion({ metrics, digit }: { metrics: Metrics; digit: number }) {
  return <div className="confusion"><p>Rows are actual labels. Columns are predicted labels.</p>
    <div className="table-scroll"><table aria-label="Diagnosis confusion matrix"><thead><tr><th scope="col">Actual</th>{metrics.classes.map(row => <th scope="col" key={row.digit}>{row.digit}</th>)}</tr></thead>
      <tbody>{metrics.confusion.map((row, index) => <tr key={index} className={index === digit ? 'weak-digit' : ''}><th scope="row">{index}</th>
        {row.map((count, predicted) => <td key={predicted} style={{ '--intensity': count / Math.max(1, metrics.classes[index].support) } as React.CSSProperties} title={`Actual ${index}, predicted ${predicted}, count ${count}`}>{count}</td>)}</tr>)}</tbody>
    </table></div></div>;
}

function Digit({ sample }: { sample: Sample }) {
  return <div className="digit" aria-label={`Handwritten digit ${sample.label}`} role="img">{sample.pixels.map((value, i) => <i key={i} style={{ opacity: value / 16 }} />)}</div>;
}

export function Overview({ run, onStart }: { run?: Run; onStart: () => void }) {
  const [split, setSplit] = useState<'diagnosis' | 'acceptance' | 'finalTest'>('diagnosis');
  const diagnosis = run?.diagnosis;
  const digit = diagnosis?.weakestDigit;
  const baseline = digit === undefined ? undefined : diagnosis?.metrics.classes[digit];
  const selectedSplit = run?.evaluation && split !== 'diagnosis' ? run.evaluation[split] : undefined;
  const activeSplit = selectedSplit ? split : 'diagnosis';
  const evaluated = digit === undefined ? undefined : run?.evaluation?.acceptance.candidate.classes[digit];
  if (!run) return <section className="panel baseline-intro">
    <div><h2>Start with a baseline</h2><p>Find the digit your classifier misses most often. Set a budget and recall target to compare training packs for that digit.</p>
      <button className="button button-primary" onClick={onStart}>New order <ArrowRight size={17} /></button></div>
    <div className="baseline-art" aria-hidden="true"><img src="/mira-hero.webp" alt="" width="1672" height="941" /></div>
  </section>;
  return <>
    <div className="metric-grid">
      <Metric icon={Activity} label="Baseline accuracy" value={diagnosis ? percent(diagnosis.metrics.accuracy) : '—'} description={diagnosis ? `${diagnosis.metrics.count} diagnosis samples` : 'Held-out diagnosis split'} />
      <Metric icon={FlaskConical} label="Weakest-class recall" value={baseline ? percent(baseline.recall) : '—'} description={baseline ? `Digit ${digit} · ${baseline.correct} of ${baseline.support} correct` : 'Measured by class'} />
      <Metric icon={Wallet} label="Budget cap" value={run ? `${run.policy.budget}` : '—'} description={run ? `${run.funds.spent} ${run.native ? 'sats' : 'test MIRA'} paid` : 'Buyer-authorized Signet sats'} />
      <Metric icon={ShieldCheck} label="Candidate recall" value={evaluated ? percent(evaluated.recall) : '—'} description={evaluated ? `Digit ${digit} · acceptance split` : 'Independent acceptance split'} />
    </div>
    <div className="report-grid">
      <section className="panel chart-panel"><div className="panel-header"><div><h2>Model performance</h2><p>Class-wise recall across held-out splits.</p></div>
        {diagnosis && <label className="select-label"><span className="sr-only">Evaluation split</span><select value={activeSplit} onChange={event => setSplit(event.target.value as typeof split)}>
          <option value="diagnosis">Diagnosis</option><option value="acceptance" disabled={!run?.evaluation}>Acceptance</option><option value="finalTest" disabled={!run?.evaluation}>Final test</option></select></label>}</div>
        {diagnosis && digit !== undefined ? <><RecallBars baseline={selectedSplit?.baseline ?? diagnosis.metrics} candidate={selectedSplit?.candidate} digit={digit} />
          {activeSplit === 'diagnosis' && <details className="matrix-details"><summary>View confusion matrix</summary><Confusion metrics={diagnosis.metrics} digit={digit} /></details>}</>
          : <Blank title="No baseline yet" description="The diagnosis results will appear here when the classifier has been evaluated." />}
      </section>
      <section className="panel activity-panel"><div className="panel-header"><div><h2>Order activity</h2></div><Activity size={18} /></div>
        {run?.activity.length ? <ol className="timeline" aria-label="Run activity log">{run.activity.map((event, index) => <li key={`${event.time}-${index}`}><i /><div><div className="event-meta">{event.actor}<time dateTime={event.time}>{new Date(event.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><strong>{event.title}</strong><p>{event.description}</p></div></li>)}</ol>
          : <Blank icon={Activity} title="No activity yet" description="Diagnosis, provider selection, and contract actions will appear here." />}
      </section>
    </div>
    {run?.evaluation && <div className="report-grid details-grid">
      <section className="panel"><div className="panel-header"><div><h2>Acceptance policy</h2><p>{run.native ? 'Criteria selected before payment.' : 'Criteria committed before the agent reserved funds.'}</p></div><Badge tone={run.evaluation.accepted ? 'green' : 'red'}>{run.evaluation.accepted ? 'Accepted' : 'Rejected'}</Badge></div>
        <ul className="check-list">{run.evaluation.checks.map(check => <li key={check.label}><span>{check.pass ? <Check size={17} className="green" /> : <CircleAlert size={17} className="red" />}{check.label}</span>
          <strong>{check.unit === 'samples' ? check.actual : `${(check.actual / 100).toFixed(1)} ${check.unit}`} <small>≥ {check.unit === 'samples' ? check.required : `${(check.required / 100).toFixed(1)} ${check.unit}`}</small></strong></li>)}</ul>
        {!run.native && <div className="ledger">{Object.entries({ Reserved: run.funds.reserved, Paid: run.funds.spent, Returned: run.funds.returned }).map(([label, value]) => <div key={label}><small>{label}</small><strong>{value} MIRA</strong></div>)}</div>}
      </section>
      <section className="panel"><div className="panel-header"><div><h2>Candidate predictions</h2><p>Recorded examples from the untouched final test split.</p></div><Database size={19} /></div>
        <div className="examples">{run.evaluation.examples.map(sample => <div className="example" key={sample.id}><Digit sample={sample} /><small>Label {sample.label}</small><strong className={sample.candidate === sample.label ? 'green' : 'red'}>{sample.baseline} <ArrowRight size={12} /> {sample.candidate}</strong></div>)}</div>
        <p className="example-legend">Baseline prediction <ArrowRight size={13} /> Candidate prediction</p>
      </section>
    </div>}
  </>;
}

export function Providers({ run, onStart, onReview, busy }: { run?: Run; onStart: () => void; onReview: (provider: ProviderKey) => void; busy: boolean }) {
  if (!run?.quotes.length) return <section className="panel"><Blank icon={Database} title="No provider offers" description="Analyze the classifier to see training packs for its weakest digit.">
    {!run && <button className="button button-primary compact" onClick={onStart}>New order <ArrowRight size={17} /></button>}</Blank></section>;
  return <section className="panel"><div className="panel-header"><div><h2>Provider offers</h2><p>Signed training-data offers for digit {run.diagnosis?.weakestDigit}.</p></div><Badge>{run.native ? 'Signet sats' : run.mode === 'signet' ? 'Signet registry' : 'Local registry'}</Badge></div>
    <div className="provider-grid">{run.quotes.map(offer => <article className={`provider-card${run.selected === offer.provider ? ' chosen' : ''}`} key={offer.provider}>
      <div className="provider-top"><span className="provider-icon"><Database size={20} /></span>{run.selected === offer.provider && <Badge tone="gold">Selected</Badge>}</div>
      <h3>{offer.name}</h3><p>{offer.offer}</p><Code value={offer.address} />
      <dl><div><dt>Targeted samples</dt><dd>{offer.targetCount}</dd></div><div><dt>Total samples</dt><dd>{offer.sampleCount}</dd></div><div><dt>Quote price</dt><dd>{offer.price} {run.native ? 'sats' : 'MIRA'}</dd></div></dl>
      <p className="muted">Quote expires {formatDate(new Date(offer.expiresAt * 1000).toISOString())}.</p>
      {run.native && !run.native.requestId && run.status !== 'failed' && (offer.price > run.policy.budget
        ? <p>Above budget cap</p>
        : <button type="button" className="button button-outline compact" disabled={busy} onClick={() => onReview(offer.provider)}>Evaluate offer <ArrowRight size={15} /></button>)}
    </article>)}</div>
    {run.selection && <div className="selection-note"><Badge tone="gold">{run.selection.type === 'llm' ? 'LLM tool selection' : 'Rule-based selection'}</Badge><p>{run.selection.summary}</p></div>}
    {!!run.evaluation?.samples.length && <div className="delivered"><h3>Delivered training samples</h3><div className="examples">{run.evaluation.samples.map(sample => <div key={sample.id} className="example"><Digit sample={sample} /><small>Label {sample.label}</small></div>)}</div></div>}
  </section>;
}

export function Code({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return <span className="hash"><code title={value}>{shortId(value)}</code><button type="button" aria-label={copied ? 'Copied' : `Copy ${value}`} title={copied ? 'Copied' : 'Copy'} onClick={() => void navigator.clipboard.writeText(value).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800); }).catch(() => {})}>{copied ? <Check size={13} /> : <Copy size={13} />}</button></span>;
}

const evidenceLabel: Record<Evidence['status'], string> = { 'local-success': 'Local execution', 'simulation-rejected': 'Simulation rejected', prepared: 'Prepared', broadcast: 'Broadcast', committed: 'Committed', reverted: 'Reverted', 'checktx-rejected': 'CheckTx rejected' };

export function Transactions({ run }: { run?: Run }) {
  return <section className="panel"><div className="panel-header"><div><h2>Transactions and commitments</h2><p>{run?.mode === 'local' ? 'Historical local execution.' : 'Tachi Signet transaction status and explorer receipts.'}</p></div><Terminal size={18} /></div>
    {run && <div className="commitments">{Object.entries({ 'Test token': run.contracts?.token, Registry: run.contracts?.registry, Escrow: run.contracts?.escrow, 'TAURUS buyer': run.native?.buyerPublicKey, 'Payment request': run.native?.requestId, Policy: run.policyHash, Dataset: run.datasetHash, Evaluation: run.evaluationHash }).flatMap(([label, value]) => value ? [<div key={label}><small>{label}</small><Code value={value} /></div>] : [])}</div>}
    {run?.evidence.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Action</th><th>Actor</th><th>Status</th><th>Gas</th><th>Fee</th><th>Explorer</th></tr></thead>
      <tbody>{run.evidence.map((entry, index) => <tr key={entry.hash ?? `${entry.label}-${index}`}><td data-label="Action"><strong>{entry.label}</strong>{entry.detail && <small>{entry.detail}</small>}</td><td data-label="Actor">{entry.role}</td>
        <td data-label="Status"><Badge tone={entry.status === 'committed' || entry.status === 'local-success' ? 'green' : ['reverted', 'simulation-rejected', 'checktx-rejected'].includes(entry.status) ? 'red' : 'gold'}>{evidenceLabel[entry.status]}</Badge></td><td data-label="Gas">{entry.gas?.toLocaleString() ?? '—'}</td><td data-label="Fee">{entry.feeSats === undefined ? '—' : `${entry.feeSats} sats`}</td>
        <td data-label="Explorer">{entry.explorer ? <a className="text-link" href={entry.explorer} target="_blank" rel="noreferrer">Receipt <ArrowUpRight size={14} /></a> : <span className="muted">—</span>}</td></tr>)}</tbody></table></div>
      : <Blank icon={ReceiptText} title="No transactions recorded" description="Authorize a provider payment request to see it here." />}
  </section>;
}
