import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import benchmark from './benchmark-example.json';
import { BenchmarkExample } from './landing.tsx';
import { PageFooter, PageHeader } from './shell.tsx';

export function BenchmarkDemo() {
  const { acceptance, quotes, selected } = benchmark;
  const offer = quotes.find(quote => quote.provider === selected)!;
  const [target, setTarget] = useState(acceptance.target / 100);
  const passes = acceptance.measured >= target * 100;
  useEffect(() => { document.title = 'Benchmark demo · MIRA'; }, []);

  return <div className="landing workspace" id="top">
    <PageHeader label="Benchmark navigation" action={<a className="button button-primary" href="https://github.com/Madan94/MIRA#run-locally">Run locally <ArrowUpRight size={17} /></a>}>
      <a href="/">Project home</a><a href="#benchmark">Model results</a>
    </PageHeader>
    <main id="main-content">
      <div className="shell workspace-title">
        <h1>Benchmark demo</h1>
        <p>Explore a recorded training-data purchase. Change the recall target to see whether the selected pack would pass your quality check. Live orders and Signet payments run in the local workspace.</p>
      </div>
      <section className="shell demo-policy" aria-label="Try a recall target">
        <div className="evaluation-card">
          <h3><label htmlFor="target-recall">Required recall on eights</label></h3>
          <div className="demo-slider"><input id="target-recall" type="range" min="0" max="100" step="1" value={target} aria-valuetext={target + ' percent'} onChange={event => setTarget(Number(event.target.value))} /><strong>{target}%</strong></div>
          <p role="status"><strong>{passes ? 'Meets the target.' : 'Below the target.'}</strong> The {offer.name} pack reached {(acceptance.measured / 100).toFixed(2)}% recall on the acceptance split.</p>
        </div>
      </section>
      <BenchmarkExample />
    </main>
    <PageFooter home />
  </div>;
}
