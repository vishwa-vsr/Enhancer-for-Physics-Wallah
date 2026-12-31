import '@shared/tokens.css';
import { ANDROID_HTML_CLASS, initPlatformDetection, isAndroidUserAgent } from '@shared/platform';
import { render } from 'preact';
import { App } from './App';

if (typeof document !== 'undefined' && isAndroidUserAgent()) {
  document.documentElement.classList.add(ANDROID_HTML_CLASS);
}
void initPlatformDetection();

// Suppress benign browser ResizeObserver notification loop warnings from causing Chrome extension error badges
window.addEventListener('error', (e) => {
  if (e.message && e.message.includes('ResizeObserver loop')) {
    e.stopImmediatePropagation();
    e.preventDefault();
  }
});

render(<App />, document.getElementById('app')!);
