import '@fontsource-variable/manrope';
import '@meety-labs/ui/styles.css';
import '@meety-labs/nexus-client/views.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { DesktopBridge } from '../shared/bridge';
import { Desktop } from './Desktop';

declare global {
  interface Window {
    desktop: DesktopBridge;
  }
}

// Counted for the checks of the program: the page policy must never be broken.
let violations = 0;
document.addEventListener('securitypolicyviolation', () => {
  violations++;
  document.body.dataset.policyViolations = String(violations);
});

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element');
}
createRoot(root).render(
  <StrictMode>
    <Desktop bridge={window.desktop} />
  </StrictMode>,
);
