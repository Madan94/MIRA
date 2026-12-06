import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import './styles.css';
import { Landing } from './landing.tsx';
import { Workspace } from './workspace.tsx';

createRoot(document.getElementById('root')!).render(location.pathname.startsWith('/workspace') ? <Workspace /> : <Landing />);
