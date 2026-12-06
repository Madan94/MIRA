import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import './styles.css';
import { Landing } from './landing.tsx';
import { BenchmarkDemo } from './demo.tsx';
import { Workspace } from './workspace.tsx';

const path = location.pathname.replace(/\/$/, '');
const showDemo = path === '/demo' || (path === '/workspace' && import.meta.env.MODE === 'public-demo');
const page = showDemo ? <BenchmarkDemo /> : path === '/workspace' ? <Workspace /> : <Landing />;
createRoot(document.getElementById('root')!).render(page);
