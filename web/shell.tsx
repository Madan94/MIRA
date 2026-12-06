import { ArrowRight, ArrowUp, Menu, X } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';

function Brand() {
  return <a href="/" className="brand" aria-label="MIRA home">
    <img className="brand-mark" src="/mira-logo.png" width="32" height="32" alt="" />
    MIRA<span className="brand-dot">.</span>
  </a>;
}

export function PageHeader({ label, children, action }: { label: string; children: ReactNode; action: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  return <header className="page-header" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (open && event.key === 'Escape') { setOpen(false); toggle.current?.focus(); } }}>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <div className="shell nav-inner"><Brand />
      <nav id={id} data-open={open} aria-label={label} onClick={() => setOpen(false)}>{children}</nav>
      {action}
      <button type="button" className="mobile-menu" ref={toggle} aria-controls={id} aria-expanded={open} aria-label={open ? 'Close navigation' : 'Open navigation'} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
    </div>
  </header>;
}

export function PageFooter({ home = false }: { home?: boolean }) {
  return <footer className="page-footer"><div className="shell footer-inner"><Brand />
    {home ? <a href="/">Project home <ArrowRight size={18} /></a> : <a href="#top">Back to top <ArrowUp size={18} /></a>}
  </div></footer>;
}
