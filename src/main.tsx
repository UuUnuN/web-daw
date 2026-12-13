import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/theme.css';
import './styles/light.css';
import { useDAW } from './state/store';
import { engine } from './audio/engine';
import { DEMO_LIBRARY, createDemoProject } from './state/demos';
import { renderProject, bufferPeak } from './audio/exporter';

if (import.meta.env.DEV) {
  // Development-only handles used for automated acceptance checks.
  const w = window as unknown as Record<string, unknown>;
  w.__daw = useDAW;
  w.__engine = engine;
  w.__demo = createDemoProject;
  w.__demos = DEMO_LIBRARY;
  w.__test = { renderProject, bufferPeak };
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
