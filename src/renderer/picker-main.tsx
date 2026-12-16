import '@fontsource-variable/manrope';
import '@meety-labs/ui/styles.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeScope } from '@meety-labs/ui';
import type { PickerBridge } from '../shared/picker';
import { Picker } from './Picker';

declare global {
  interface Window {
    picker: PickerBridge;
  }
}

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element');
}
createRoot(root).render(
  <StrictMode>
    <ThemeScope theme="system">
      <Picker bridge={window.picker} />
    </ThemeScope>
  </StrictMode>,
);
