import { ArrowDown, ArrowRight, ArrowUpRight, Cpu, Network, Plus, ReceiptText, Terminal, Wallet } from 'lucide-react';
import { ArchitectureFlow, HeroFlow } from './architecture.tsx';
import benchmark from './benchmark-example.json';
import { percent } from './report.tsx';
import { RealTimeScenario } from './scenario.tsx';
import { PageHeader, PageFooter } from './shell.tsx';
import './landing.css';

const { digit, diagnosisAccuracy, diagnosisDigit, finalTest, acceptance, quotes, selected } = benchmark;
const chosenOffer = quotes.find(quote => quote.provider === selected)!;
const publicDemo = import.meta.env.MODE === 'public-demo';
const workspaceUrl = publicDemo ? '/demo' : '/workspace';
const workspaceAction = publicDemo ? 'Explore benchmark' : 'Open workspace';
const tachiDocs = 'https://docs.tachibtc.com/vault/payment-requests/';
const sections = [['Scenario', '#real-time-scenario'], ['Benchmark', '#benchmark'], ['Architecture', '#architecture'], ['Tachi integration', '#tachi'], ['FAQ', '#faq']];
const tachiComponents = [
  { icon: Terminal, name: 'Tachi SDK', text: 'The workspace uses the SDK to sign the provider’s request and the buyer’s payment when you authorize each action.', color: 'red' },
  { icon: Wallet, name: 'TAURUS VTXOs', text: 'These fund the buyer and provider wallets on Signet. The buyer pays the quoted price directly to the provider in sats.', color: 'gold' },
  { icon: Cpu, name: 'Payment requests', text: 'The provider requests the quoted amount. MIRA verifies the request on Signet before enabling payment.', color: 'copper' },
  { icon: ReceiptText, name: 'TachiScan', text: 'Open the request and payment receipts from the workspace. Payment confirmation unlocks the training pack.', color: 'red' },
];
const questions = [
  ['How does MIRA decide which digit needs more data?', 'MIRA trains a baseline classifier and measures recall for each digit on a separate diagnosis split. The digit with the lowest recall becomes the target for a training pack.'],
  ['Who supplies the training packs?', 'Atlas Data and Signal Labs are project-operated providers. Each has its own signing key and sample pool from the public digits dataset. The workspace shows the signed offers so you can choose which pack to evaluate.'],
  ['When do I authorize a payment?', 'Set the spending cap before evaluating an offer. Once the candidate meets your acceptance target, you can authorize the provider request, review the price, and approve the buyer’s payment in the workspace.'],
  ['What runs locally and what runs on Signet?', 'Diagnosis, retraining, and evaluation run locally. The funded provider and buyer wallets submit the payment request and payment to Tachi Signet. Checking confirmation unlocks the download for that order.'],
];

function Hero() {
  return <section className="hero" aria-labelledby="hero-title"><div className="shell">
    <div className="hero-copywrap">
      <a className="hero-powered" href="#tachi"><Network size={14} /> Powered by Tachi. <ArrowUpRight size={13} /></a>
      <h1 id="hero-title"><span className="sr-only">MIRA. </span>Intelligence that acquires <br /><em>what it lacks.</em></h1>
      <p>MIRA finds the digit your classifier misses, evaluates targeted training data, and lets you approve the purchase on Bitcoin Signet.</p>
      <div className="hero-actions"><a className="button button-primary" href={workspaceUrl}>{workspaceAction} <ArrowRight size={16} /></a><a className="button button-secondary" href="#architecture">See how it works <ArrowDown size={15} /></a></div>
    </div>
    <HeroFlow />
  </div></section>;
}

export function BenchmarkExample() {
  const missed = diagnosisDigit.support - diagnosisDigit.correct;
  return <section id="benchmark" className="landing-section benchmark-section" aria-labelledby="benchmark-title"><div className="shell">
    <div className="center-heading"><h2 id="benchmark-title">The model kept missing eights.</h2>
      <p>Overall accuracy was {percent(diagnosisAccuracy)}, but the classifier missed {missed} of {diagnosisDigit.support} eights during diagnosis. Here’s what changed when it trained on {chosenOffer.targetCount} more.</p></div>
    <div className="benchmark-grid">
      <figure className="evaluation-card"><figcaption><h3>Same {finalTest.baseline.support} eights. Two models.</h3></figcaption>
        <div className="sample-rows">{[{ title: 'Baseline', result: finalTest.baseline }, { title: 'After retraining', result: finalTest.candidate }].map(({title, result}) =>
          <div className="sample-row" key={title}><div className="sample-label"><span>{title}</span><strong>{result.correct} / {result.support} correct</strong></div>
            <div className="sample-cells" aria-hidden="true" style={{gridTemplateColumns: `repeat(${result.support}, 1fr)`}}>{Array.from({length: result.support}, (_, i) => <i key={i} className={i < result.correct ? 'correct' : undefined} />)}</div>
          </div>)}</div>
        <p className="card-foot">Each filled square is a correct prediction on an image held out from training and the acceptance decision.</p>
      </figure>
      <article className="packs-card" id="packs"><h3>Two offers for digit {digit}.</h3>
        <ul className="pack-list">{quotes.map(q => <li key={q.provider}><strong>{q.name}</strong><span>{q.targetCount} labeled eights in {q.sampleCount} samples</span></li>)}</ul>
        <p className="card-foot">With the {chosenOffer.name} pack, recall reached {percent(acceptance.measured)} on the separate acceptance set. The target was {percent(acceptance.target)}.</p>
      </article>
    </div>
  </div></section>;
}

export function Landing() {
  return <div className="landing" id="top">
    <a className="benchmark-banner" href="#benchmark"><span>Digit {digit} recall rose from {percent(finalTest.baseline.recall)} to {percent(finalTest.candidate.recall)}.</span><ArrowRight size={17} aria-hidden="true" /></a>
    <PageHeader label="Main navigation" action={<a className="button button-primary nav-launch" href={workspaceUrl}>{publicDemo ? 'Benchmark demo' : 'Workspace'} <ArrowUpRight size={17} /></a>}>
      {sections.map(([title, href]) => <a key={href} href={href}>{title}</a>)}
    </PageHeader>
    <main id="main-content">
      <Hero />
      <RealTimeScenario />
      <BenchmarkExample />
      <section id="architecture" className="landing-section" aria-labelledby="architecture-title"><div className="shell" id="workflow"><ArchitectureFlow /></div></section>
      <section id="tachi" className="landing-section" aria-labelledby="components-title"><div className="shell">
        <div className="center-heading"><h2 id="components-title">How the provider gets paid.</h2>
          <p>Training happens locally. Tachi records the request and payment on Signet so the buyer can trace the purchase.</p>
          <a className="text-link" href={tachiDocs} target="_blank" rel="noreferrer">Explore Tachi payment requests <ArrowUpRight size={15} /></a></div>
        <div className="component-grid">{tachiComponents.map(({ icon: Icon, name, text, color }) => <article className={`component-card tone-${color}`} key={name}>
          <span className="component-art"><Icon size={30} strokeWidth={1.5} /></span><h3>{name}</h3><p>{text}</p></article>)}</div>
      </div></section>
      <section id="faq" className="landing-section" aria-labelledby="faq-title"><div className="shell faq-layout"><h2 id="faq-title">Before you run MIRA.</h2>
        <div className="landing-faq">{questions.map(([q,a]) => <details key={q}><summary>{q}<Plus size={18} aria-hidden="true" /></summary><p>{a}</p></details>)}</div>
      </div></section>
      <section id="safeguards" className="landing-section closing" aria-labelledby="safeguards-title"><div className="shell closing-inner">
        <h2 id="safeguards-title">You approve the payment.</h2><p>Set your budget and recall target, then review the model’s improvement before you spend.</p>
        <a className="button button-primary" href={workspaceUrl}>{workspaceAction} <ArrowRight size={16} /></a>
      </div></section>
    </main>
    <PageFooter />
  </div>;
}
