import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline support for the website / PWA (skipped inside native shells and sandboxed previews)
if ('serviceWorker' in navigator && location.protocol === 'https:' && !(window as any).Capacitor?.isNativePlatform?.()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* not allowed here */ });
  });
}

// Audio self-test for automated checks (npm run test:audio). Loaded only when the page is opened with ?selftest.
if (new URLSearchParams(location.search).has('selftest')) {
  void import('./studio/selftest').then((m) => { (window as unknown as { __selftest: unknown }).__selftest = m; });
}
