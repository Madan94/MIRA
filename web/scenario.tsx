import { useEffect, useRef } from 'react';
import { ArrowUpRight, BrainCircuit, ClipboardCheck, Images, ScanLine, Tags } from 'lucide-react';
import inspectionImage from './assets/scenario-rare-crack.jpg';
import './scenario.css';

const steps = [
  { label: 'Identify the weakness', icon: ScanLine },
  { label: 'Acquire relevant images', icon: Images },
  { label: 'Annotate the defects', icon: Tags },
  { label: 'Evaluate data quality', icon: ClipboardCheck },
  { label: 'Retrain the model', icon: BrainCircuit },
];

export function RealTimeScenario() {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.setAttribute('data-scenario-visible', 'true');
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.2 });
    section.querySelectorAll('[data-scenario-motion]').forEach(target => observer.observe(target));
    return () => observer.disconnect();
  }, []);

  return <section id="real-time-scenario" className="landing-section scenario-section" aria-labelledby="scenario-title" ref={sectionRef}>
    <div className="shell">
      <div className="scenario-layout">
        <div className="scenario-copy">
          <h2 id="scenario-title">Real Time Scenario</h2>
          <p className="scenario-lead">Imagine a manufacturing company using computer vision to identify defective products.</p>
          <p>Its model performs well on common defects, but misses a <strong>rare type of crack</strong> because the training dataset contains too few examples.</p>
        </div>
        <figure className="scenario-inspection" data-scenario-motion>
          <div className="scenario-frame">
            <img src={inspectionImage} width={1536} height={1024} loading="lazy" decoding="async" alt="A hairline crack in a machined steel flange on an inspection fixture." />
            <span className="scenario-target" aria-hidden="true" />
            <span className="scenario-beam" aria-hidden="true" />
          </div>
          <figcaption><span><ScanLine size={16} aria-hidden="true" /> Visual inspection</span><strong><i aria-hidden="true" /> Rare crack missed</strong></figcaption>
        </figure>
      </div>

      <div className="scenario-process">
        <h3>Closing the training-data gap</h3>
        <ol className="scenario-steps" data-scenario-motion role="list">
          {steps.map(({ label, icon: Icon }) => <li key={label}>
            <span className="scenario-step-icon"><Icon size={20} aria-hidden="true" /></span><span>{label}</span>
          </li>)}
        </ol>
      </div>

      <div className="scenario-takeaway">
        <div>
          <p>Rare defective samples are difficult to obtain. That can leave industrial training datasets imbalanced and model performance unreliable on underrepresented defects.</p>
          <div className="scenario-sources">
            <a href="https://doi.org/10.1016/j.compind.2021.103459">Surface-defect study <ArrowUpRight size={14} aria-hidden="true" /></a>
            <a href="https://link.springer.com/article/10.1007/s11263-020-01400-4">MVTec AD study <ArrowUpRight size={14} aria-hidden="true" /></a>
          </div>
        </div>
        <p>A larger dataset can still leave that crack underrepresented. The company needs the <strong>right data</strong> for the defect its model misses.</p>
      </div>
    </div>
  </section>;
}
