import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';
import App from './App';
import Overlay from './Overlay';
import { StoreProvider } from './store';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <StoreProvider>
        <TooltipProvider>
          {location.hash.startsWith('#/overlay') ? <Overlay /> : <App />}
        </TooltipProvider>
      </StoreProvider>
    </HashRouter>
  </StrictMode>,
);
