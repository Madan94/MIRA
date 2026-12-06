import { useEffect, useId, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpRight, ChartNoAxesColumnIncreasing, Database, FileSignature, FlaskConical, Focus, Pause, Play, ScanLine, ShieldCheck, Wallet } from 'lucide-react';
import benchmark from './benchmark-example.json';
import { percent } from './report.tsx';

const { digit, finalTest, quotes, selected, acceptance } = benchmark;
const chosen = quotes.find(q => q.provider === selected)!;
const inputs = [
  { icon: Focus, label: `Digit ${digit} errors`, href: '#benchmark', color: 'red' },
  { icon: Database, label: 'Training offers', href: '#packs', color: 'gold' },
  { icon: ShieldCheck, label: 'Buyer budget', href: '#safeguards', color: 'copper' },
];
const outputs = [
  { icon: ChartNoAxesColumnIncreasing, label: `${percent(finalTest.candidate.recall)} recall`, href: '#benchmark', color: 'gold' },
  { icon: Wallet, label: 'Signet payment', href: '#tachi', color: 'red' },
  { icon: ArrowDownToLine, label: 'Training pack', href: '#architecture', color: 'copper' },
];

function MapNodes({ nodes, label }: { nodes: typeof inputs; label: string }) {
  return <ul className="map-nodes" aria-label={label}>{nodes.map(({ icon: Icon, label: title, href, color }) =>
    <li key={title}><a href={href} className={`map-node tone-${color}`}><span className="node-icon"><Icon size={19} strokeWidth={1.7} /></span>
      <strong>{title}</strong></a></li>
  )}</ul>;
}

function Wires({ outgoing = false }: { outgoing?: boolean }) {
  const marker = useId();
  return <div className="map-wires" aria-hidden="true">{['wide', 'tall'].map(layout => {
    const horizontal = layout === 'wide';
    const tip = `${marker}-${layout}`;
    return <svg key={layout} className={`wires-${layout}`} viewBox="0 0 180 180" preserveAspectRatio="none">
      <defs><marker id={tip} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1 L6 3.5 L1 6" fill="none" stroke="currentColor" strokeLinecap="round" /></marker></defs>
      {[30, 90, 150].map((slot, index) => {
        const a = outgoing ? 90 : slot;
        const b = outgoing ? slot : 90;
        const path = horizontal ? `M0,${a} C82,${a} 98,${b} 178,${b}` : `M${a},0 C${a},82 ${b},98 ${b},178`;
        return <g key={slot}><path className="wire-track" d={path} markerEnd={`url(#${tip})`}/>
          <path className={`wire-pulse wire-${index}`} d={path} pathLength="100" style={{ animationDelay: `${(outgoing ? 1.9 : 0) + index * .22}s` }}/></g>;
      })}
    </svg>;
  })}</div>;
}

export function HeroFlow() {
  const [paused, setPaused] = useState(false);
  return <figure className="hero-flow" data-paused={paused}>
    <div className="map-layout">
      <MapNodes nodes={inputs} label="Inputs to MIRA" /><Wires />
      <a href="#architecture" className="map-core" aria-label="Explore MIRA’s purchase workflow">
        <span className="core-orbit" aria-hidden="true" /><span className="core-art"><img src="/mira-hero.webp" alt="" width="1672" height="941" fetchPriority="high" /></span>
        <span className="core-name">MIRA <ArrowUpRight size={12} /></span>
      </a>
      <Wires outgoing /><MapNodes nodes={outputs} label="Evaluation and purchase outputs" />
    </div>
    <figcaption><span>Model Improvement and Resource Acquisition</span>
      <button type="button" className="motion-control" onClick={() => setPaused(!paused)} aria-label={paused ? 'Resume diagram animation' : 'Pause diagram animation'} title={paused ? 'Resume diagram animation' : 'Pause diagram animation'}>{paused ? <Play size={13} /> : <Pause size={13} />}</button>
    </figcaption>
  </figure>;
}

const steps = [
  { icon: ScanLine, title: 'Diagnose the model', description: 'Train the baseline classifier and find the digit it misses most often.', evidence: `Digit ${digit} had the lowest recall during diagnosis.`, color: 'red' },
  { icon: FlaskConical, title: 'Evaluate a training pack', description: 'Choose a signed offer, retrain the classifier, and compare the result with the acceptance target.', evidence: `${chosen.name} supplied ${chosen.targetCount} labeled eights. Acceptance recall reached ${percent(acceptance.measured)}.`, color: 'gold' },
  { icon: FileSignature, title: 'Open the payment request', description: 'Authorize the provider to open a request on Tachi Signet for the quoted amount.', evidence: 'The workspace verifies the committed request before enabling payment.', color: 'copper' },
  { icon: Wallet, title: 'Approve the spend', description: 'Review the price and authorize the buyer’s payment in native Signet sats.', evidence: 'The Transactions tab links the signed payment to its TachiScan record.', color: 'red' },
  { icon: ArrowDownToLine, title: 'Download the data', description: 'Check confirmation to unlock the purchased training pack in the workspace.', evidence: 'A confirmed payment unlocks the dataset for that order.', color: 'gold' },
];

export function ArchitectureFlow() {
  const rail = useRef<HTMLOListElement>(null);
  const [active, setActive] = useState(0);
  const [pinned, setPinned] = useState<number | null>(null);
  useEffect(() => {
    if (pinned !== null || !rail.current) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    let timer: number | undefined;
    function schedule() {
      window.clearInterval(timer);
      if (visible && !document.hidden && !preference.matches) {
        timer = window.setInterval(() => setActive(i => (i + 1) % steps.length), 4200);
      }
    }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); });
    observer.observe(rail.current);
    preference.addEventListener('change', schedule);
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearInterval(timer);
      observer.disconnect();
      preference.removeEventListener('change', schedule);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [pinned]);
  const current = pinned ?? active;
  return <div className="rail-layout">
    <div className="rail-copy"><h2 id="architecture-title">One data purchase, step by step.</h2>
      <p>Follow a training pack from the first misclassified digit to a confirmed Signet payment. Select a step to hold it in view.</p>
      <div className="step-insight" id="step-insight">
        {steps.map((s, i) => <p key={s.title} aria-hidden={i !== current}>{s.evidence}</p>)}</div>
    </div>
    <ol className="purchase-flow" ref={rail} aria-label="Purchase workflow steps">{steps.map(({ icon: Icon, title, description, color }, i) =>
      <li key={title} className={`tone-${color}`} data-current={i === current}>
        <button type="button" aria-pressed={pinned === i} aria-controls="step-insight" onClick={() => { setActive(i); setPinned(pinned === i ? null : i); }}>
          <span className="step-number" aria-hidden="true">{i + 1}</span><span className="node-icon"><Icon size={20} /></span>
          <span className="step-text"><strong>{title}</strong><span>{description}</span></span>
        </button>
      </li>)}</ol>
  </div>;
}
