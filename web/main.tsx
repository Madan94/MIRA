import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import './styles.css';
import { Landing } from './landing.tsx';
import { BenchmarkDemo } from './demo.tsx';
import { Workspace } from './workspace.tsx';

const path = location.pathname.replace(/\/$/, '');
const page = path === '/demo' ? <BenchmarkDemo /> : path === '/workspace' ? <Workspace /> : <Landing />;
createRoot(document.getElementById('root')!).render(page);
