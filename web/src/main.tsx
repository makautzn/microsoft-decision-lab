import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './global.css';
import { App } from './App';
import { SessionProvider } from './shell/SessionContext';
import { ShellProvider } from './shell/ShellContext';

const container = document.getElementById('root');
if (!container) throw new Error('The page has no #root element to render into.');

createRoot(container).render(
  <StrictMode>
    <ShellProvider>
      <SessionProvider>
        <App />
      </SessionProvider>
    </ShellProvider>
  </StrictMode>,
);
