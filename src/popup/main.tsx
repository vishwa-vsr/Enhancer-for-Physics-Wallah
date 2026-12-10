import '@shared/tokens.css';
import { isMobilePhoneViewport } from '@shared/device';
import { render } from 'preact';
import { App } from './App';

if (isMobilePhoneViewport(window)) {
  document.documentElement.classList.add('pwc-phone-popup');
}

// Suppress benign browser ResizeObserver notification loop warnings from causing Chrome extension error badges
window.addEventListener('error', (e) => {
  if (e.message && e.message.includes('ResizeObserver loop')) {
    e.stopImmediatePropagation();
    e.preventDefault();
  }
});

render(<App />, document.getElementById('app')!);
