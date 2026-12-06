import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import './styles.css';
import { Landing } from './landing.tsx';
import { BenchmarkDemo } from './demo.tsx';
import { Workspace } from './workspace.tsx';

import { OperatorWorkspace } from './operator.tsx';

const path = location.pathname.replace(/\/$/, '');
const workspace = import.meta.env.MODE === 'hosted' ? <OperatorWorkspace /> : <Workspace />;
const page = path === '/demo' ? <BenchmarkDemo /> : path === '/workspace' ? workspace : <Landing />;
createRoot(document.getElementById('root')!).render(page);
