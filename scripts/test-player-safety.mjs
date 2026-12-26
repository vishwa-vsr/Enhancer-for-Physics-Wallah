import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import esbuild from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const TOTAL_TESTS = 21;
let currentTest = 0;
function logTest(label) {
  currentTest += 1;
  console.log(`[Test ${currentTest}/${TOTAL_TESTS}] ${label}`);
}

console.log('--- Running Pre-Build Video Player Safety Tests ---');

// ============================================================================
// Layer 1: Source Code Static Guardrails
// ============================================================================
logTest('Checking observer.ts for dangerous watcher patterns...');

const observerPath = path.join(rootDir, 'src/content/modules/dom/observer.ts');
const observerCode = fs.readFileSync(observerPath, 'utf8');

// Guard 1: Never allow attributes: true on document.documentElement with subtree: true
const hasDangerousRootAttributes =
  /observer\.observe\s*\(\s*document\.documentElement\s*,\s*\{[^}]*attributes\s*:\s*true/s.test(
    observerCode,
  ) ||
  /attributes\s*:\s*true[^}]*observer\.observe\s*\(\s*document\.documentElement/s.test(
    observerCode,
  );

if (hasDangerousRootAttributes) {
  console.error(
    'FAIL: Found dangerous "attributes: true" watching on document.documentElement!\n' +
      'Watching all attribute changes across the entire page causes infinite loops with video players.',
  );
  process.exit(1);
}

// Guard 2: Ensure self-injected pwc elements are filtered before treating drawer as relevant
const pwcFilterIdx = observerCode.indexOf("id.startsWith('pwc-') || cls.includes('pwc-')");
const timelineDrawerIdx = observerCode.indexOf(
  "target.id === 'timeline-wrapper' || target.closest('#timeline-wrapper')",
);

if (pwcFilterIdx === -1 || timelineDrawerIdx === -1 || pwcFilterIdx > timelineDrawerIdx) {
  console.error(
    'FAIL: Injected pwc element filter must run before timeline drawer checks in startDomObserver!\n' +
      'Otherwise, injecting badges into cards will trigger recursive mutation loops.',
  );
  process.exit(1);
}

// Guard 3: Ensure every key in DEFAULT_HIDE_SETTINGS is requested by safeGetSettings()
const sharedTypesPath = path.join(rootDir, 'src/shared/types.ts');
const sharedTypesCode = fs.readFileSync(sharedTypesPath, 'utf8');
const hideMatch = sharedTypesCode.match(/export const DEFAULT_HIDE_SETTINGS[\s\S]*?=\s*\{([\s\S]*?)\};/);
if (!hideMatch) {
  console.error('FAIL: Could not locate DEFAULT_HIDE_SETTINGS in src/shared/types.ts.');
  process.exit(1);
}
const defaultHideKeys = [...hideMatch[1].matchAll(/^\s*([a-zA-Z0-9_]+)\s*:/gm)].map((m) => m[1]);
let requestedStorageKeys = [];
const stateBuild = esbuild.buildSync({
  entryPoints: [path.join(rootDir, 'src/content/state.ts')],
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
});
const stateModule = { exports: {} };
new Function('exports', 'module', stateBuild.outputFiles[0].text)(
  stateModule.exports,
  stateModule,
);
globalThis.chrome = {
  runtime: { id: 'safety-test' },
  storage: {
    local: {
      get: (keys) => {
        requestedStorageKeys = Array.isArray(keys) ? keys : [];
      },
    },
  },
};
stateModule.exports.safeGetSettings(() => {});
delete globalThis.chrome;
const safeGetKeys = new Set(requestedStorageKeys);
const missingHideKeys = defaultHideKeys.filter((k) => !safeGetKeys.has(k));
if (missingHideKeys.length > 0) {
  console.error(
    `FAIL: DEFAULT_HIDE_SETTINGS keys missing from safeGetSettings() in state.ts: ${missingHideKeys.join(', ')}`,
  );
  process.exit(1);
}

console.log('PASS: Static watcher and settings guardrails passed.');

// ============================================================================
// Layer 2: Live Video Player Simulation in JSDOM
// ============================================================================
logTest('Simulating lecture video playback in JSDOM...');

// Build content.js in-memory
let contentBundle;
try {
  const result = esbuild.buildSync({
    entryPoints: [path.join(rootDir, 'src/content/index.ts')],
    bundle: true,
    write: false,
    target: 'chrome90',
    format: 'iife',
  });
  contentBundle = result.outputFiles[0].text;
} catch (err) {
  console.error('FAIL: Could not build content script for simulation:', err);
  process.exit(1);
}

const html = `<!DOCTYPE html>
<html>
<head><title>Physics Wallah - Watch</title></head>
<body>
  <div id="video-player-container">
    <div class="video-js vjs-waiting">
      <video id="my-video" class="vjs-tech" src="blob:http://example.com/test"></video>
      <div id="interactive-layer-wrapper">
        <div class="player-header"><button aria-label="Back">Back</button></div>
        <div id="player-footer-controls">
          <div class="player-footer">
            <div id="footer-left-section"></div>
            <div id="footer-right-section">
              <button title="Add note">Note</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

const dom = new JSDOM(html, {
  url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
  runScripts: 'dangerously',
});

const win = dom.window;

win.chrome = {
  runtime: { id: 'safety-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (keys, cb) =>
        cb({
          extensionEnabled: true,
          enableSlideViewer: true,
          autoHideControls: true,
        }),
      set: (obj, cb) => cb && cb(),
    },
    onChanged: { addListener: () => {} },
  },
};

win.HTMLMediaElement.prototype.play = () => Promise.resolve();
win.HTMLMediaElement.prototype.pause = () => {};

let throttledCallCount = 0;
const origSetTimeout = win.setTimeout;
win.setTimeout = function (fn, delay) {
  if (typeof fn === 'function' && delay === 150) {
    throttledCallCount++;
    if (throttledCallCount > 10) {
      console.error(
        `FAIL: Runaway loop detected! throttledMonitor scheduled ${throttledCallCount} times during initial load.`,
      );
      process.exit(1);
    }
  }
  return origSetTimeout.apply(this, arguments);
};

// Evaluate content script
try {
  win.eval(contentBundle);
} catch (err) {
  console.error('FAIL: Content script threw during startup:', err);
  process.exit(1);
}

// Simulate browser events
const video = win.document.querySelector('video');
const player = win.document.querySelector('.video-js');

video.dispatchEvent(new win.Event('loadstart'));
video.dispatchEvent(new win.Event('play'));
video.dispatchEvent(new win.Event('timeupdate'));
player.className = 'video-js vjs-waiting vjs-seeking';

// Allow any microtasks / timers to cycle
await new Promise((resolve) => setTimeout(resolve, 350));

if (throttledCallCount > 5) {
  console.error(
    `FAIL: Video player triggered ${throttledCallCount} monitor calls. Normal threshold is <= 5.`,
  );
  process.exit(1);
}

console.log(
  `PASS: Video player simulation completed with healthy activity (${throttledCallCount} cycles).`,
);
dom.window.close();

// ============================================================================
// Layer 3: Regression Checks for Timeline/Time Hiding & Speed Wheel Guards
// ============================================================================
logTest('Verifying hideTimeLine, hideTimeText, and speed wheel behavior...');

const featureHtml = `<!DOCTYPE html>
<html>
<head><title>Physics Wallah - Watch</title></head>
<body>
  <div id="video-player-container">
    <div class="video-js">
      <video id="my-video" class="vjs-tech" src="blob:http://example.com/test"></video>
      <div id="interactive-layer-wrapper">
        <div id="player-footer-controls">
          <div id="progress-placeholder">
            <div class="flex items-center">
              <div id="current-time-placeholder"><div class="vjs-current-time"><span class="vjs-control-text">Current Time </span><span class="vjs-current-time-display">7:10</span></div></div>
              <div id="total-time-placeholder">/<div class="vjs-duration"><span class="vjs-control-text">Duration </span><span class="vjs-duration-display">44:19</span></div></div>
            </div>
            <div id="progress-control" class="vjs-progress-control"></div>
          </div>
          <div class="player-footer">
            <div id="footer-left-section"></div>
            <div id="footer-right-section">
              <button id="setting-icon">Settings</button>
              <button aria-label="Full screen">Fullscreen</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

const featureDom = new JSDOM(featureHtml, {
  url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
  runScripts: 'dangerously',
});
const fWin = featureDom.window;
fWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
fWin.HTMLMediaElement.prototype.pause = () => {};
let featureOnChangedListener = null;
const dispatchedBridgeEvents = [];
for (const evtName of ['PWC_SET_CONSTANT_QUALITY_ENABLED', 'PWC_SET_QUALITY']) {
  fWin.addEventListener(evtName, (e) => {
    dispatchedBridgeEvents.push({ type: evtName, detail: e.detail });
  });
}
fWin.chrome = {
  runtime: { id: 'feature-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (keys, cb) => {
        const keyList = Array.isArray(keys) ? keys : [];
        if (!keyList.includes('hideTimeLine') || !keyList.includes('hideTimeText')) {
          throw new Error('safeGetSettings missed hideTimeLine or hideTimeText');
        }
        cb({
          extensionEnabled: true,
          preferredSpeed: 1.0,
          speedScrollEnabled: true,
          hideTimeLine: true,
          hideTimeText: true,
        });
      },
      set: (obj, cb) => cb && cb(),
    },
    onChanged: {
      addListener: (fn) => {
        featureOnChangedListener = fn;
      },
    },
  },
};

fWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 100));

const fDoc = fWin.document;
const progressEl = fDoc.getElementById('progress-control');
const curTimeEl = fDoc.getElementById('current-time-placeholder');
const totTimeEl = fDoc.getElementById('total-time-placeholder');
const speedContainer = fDoc.getElementById('pwc-speed-control');
const fVideo = fDoc.querySelector('video');

if (
  !fDoc.documentElement.classList.contains('pwc-hide-timeline') ||
  progressEl?.style.display !== 'none'
) {
  console.error('FAIL: hideTimeLine did not hide #progress-control on startup!');
  process.exit(1);
}

if (
  !fDoc.documentElement.classList.contains('pwc-hide-timetext') ||
  curTimeEl?.style.display !== 'none' ||
  totTimeEl?.style.display !== 'none'
) {
  console.error(
    'FAIL: hideTimeText did not hide #current-time-placeholder and #total-time-placeholder (including "/")!',
  );
  process.exit(1);
}

if (!speedContainer) {
  console.error('FAIL: #pwc-speed-control was not injected!');
  process.exit(1);
}

// Horizontal wheel must NOT adjust speed
speedContainer.dispatchEvent(
  new fWin.WheelEvent('wheel', { deltaX: 120, deltaY: 0, bubbles: true, cancelable: true }),
);
if (Math.abs(fVideo.playbackRate - 1.0) > 0.01) {
  console.error(`FAIL: Horizontal wheel changed playbackRate to ${fVideo.playbackRate}`);
  process.exit(1);
}

// Ctrl+wheel (zoom) must NOT adjust speed
speedContainer.dispatchEvent(
  new fWin.WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true }),
);
if (Math.abs(fVideo.playbackRate - 1.0) > 0.01) {
  console.error(`FAIL: Ctrl+wheel changed playbackRate to ${fVideo.playbackRate}`);
  process.exit(1);
}

// Mouse wheel up increases speed by 0.1x
speedContainer.dispatchEvent(
  new fWin.WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }),
);
if (Math.abs(fVideo.playbackRate - 1.1) > 0.01) {
  console.error(`FAIL: Mouse wheel up expected 1.1x, got ${fVideo.playbackRate}`);
  process.exit(1);
}

// Mouse wheel down decreases speed back to 1.0x
speedContainer.dispatchEvent(
  new fWin.WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }),
);
if (Math.abs(fVideo.playbackRate - 1.0) > 0.01) {
  console.error(`FAIL: Mouse wheel down expected 1.0x, got ${fVideo.playbackRate}`);
  process.exit(1);
}

// Small trackpad micro-scroll should accumulate without instant jitter, then step at threshold
speedContainer.dispatchEvent(
  new fWin.WheelEvent('wheel', { deltaY: -10, bubbles: true, cancelable: true }),
);
if (Math.abs(fVideo.playbackRate - 1.0) > 0.01) {
  console.error(`FAIL: Tiny trackpad scroll (-10px) jumped immediately to ${fVideo.playbackRate}`);
  process.exit(1);
}
speedContainer.dispatchEvent(
  new fWin.WheelEvent('wheel', { deltaY: -20, bubbles: true, cancelable: true }),
);
if (Math.abs(fVideo.playbackRate - 1.1) > 0.01) {
  console.error(
    `FAIL: Accumulated trackpad scroll (-30px) expected 1.1x, got ${fVideo.playbackRate}`,
  );
  process.exit(1);
}

console.log('PASS: Timeline/time hiding and speed wheel regression tests passed.');

// Quality guard when extensionEnabled is false + slider pointercancel recovery
if (!featureOnChangedListener) {
  console.error('FAIL: storage.onChanged listener was not registered in featureDom!');
  process.exit(1);
}
featureOnChangedListener({ extensionEnabled: { newValue: false } }, 'local');
dispatchedBridgeEvents.length = 0;
featureOnChangedListener({ constantVideoQuality: { newValue: true } }, 'local');
featureOnChangedListener({ preferredQuality: { newValue: '480p' } }, 'local');
const leakedQualityEnable = dispatchedBridgeEvents.some(
  (e) =>
    (e.type === 'PWC_SET_CONSTANT_QUALITY_ENABLED' && e.detail?.enabled === true) ||
    e.type === 'PWC_SET_QUALITY',
);
if (leakedQualityEnable) {
  console.error(
    'FAIL: Constant quality activated while extensionEnabled was false!',
    dispatchedBridgeEvents,
  );
  process.exit(1);
}

featureOnChangedListener({ extensionEnabled: { newValue: true } }, 'local');
const enabledAfterToggle = dispatchedBridgeEvents.some(
  (e) => e.type === 'PWC_SET_CONSTANT_QUALITY_ENABLED' && e.detail?.enabled === true,
);
const appliedPreferredAfterToggle = dispatchedBridgeEvents.some(
  (e) => e.type === 'PWC_SET_QUALITY' && e.detail?.quality === '480p',
);
if (!enabledAfterToggle || !appliedPreferredAfterToggle) {
  console.error(
    'FAIL: Constant quality did not re-sync when extensionEnabled flipped back to true!',
    dispatchedBridgeEvents,
  );
  process.exit(1);
}

const fSlider = speedContainer.querySelector('.pwc-speed-slider');
if (!fSlider) {
  console.error('FAIL: .pwc-speed-slider missing inside #pwc-speed-control!');
  process.exit(1);
}
fSlider.dispatchEvent(new fWin.Event('pointerdown', { bubbles: true }));
fSlider.dispatchEvent(new fWin.Event('mousedown', { bubbles: true }));
fSlider.value = '500';
featureOnChangedListener({ preferredSpeed: { newValue: 1.8 } }, 'local');
if (fSlider.value !== '500') {
  console.error(`FAIL: Active drag slider value was overwritten mid-drag (${fSlider.value})!`);
  process.exit(1);
}
fWin.dispatchEvent(new fWin.Event('pointercancel'));
if (fSlider.value !== '533') {
  console.error(`FAIL: pointercancel did not unlock and sync slider value (got ${fSlider.value})!`);
  process.exit(1);
}
console.log('PASS: Extension-off quality guard and slider pointercancel recovery tests passed.');
featureDom.window.close();

// ============================================================================
// Layer 4: Regression Checks for Native PDF Viewer Safety & Scoping
// ============================================================================
logTest('Verifying PDF URL allowlist, stale localStorage, double-fetch, and notes-only isolation...');

const pdfBuild = esbuild.buildSync({
  entryPoints: [path.join(rootDir, 'src/shared/pdf.ts')],
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
});
const pdfMod = { exports: {} };
new Function('exports', 'module', pdfBuild.outputFiles[0].text)(pdfMod.exports, pdfMod);

// Bug 2: Reject non-PDF external URLs and insecure http:// URLs; allow https .pdf and official PW hosts
const blockedExample = pdfMod.exports.extractPdfUrlFromNotesUrl(
  'https://www.pw.live/study-v2/notes?pdf=https://example.com',
);
const blockedHttp = pdfMod.exports.extractPdfUrlFromNotesUrl(
  'https://www.pw.live/study-v2/notes?pdf=http://static.pw.live/file.pdf',
);
const allowedPwPdf = pdfMod.exports.extractPdfUrlFromNotesUrl(
  'https://www.pw.live/study-v2/notes?pdf=https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/4043a0c4-faa9-4c4a-9445-08ab030723ff.pdf&permissions=eyJkb3dubG9hZCI6dHJ1ZSwicHJpbnQiOnRydWV9',
);
const allowedCdnPdf = pdfMod.exports.extractPdfUrlFromNotesUrl(
  'https://www.pw.live/study-v2/notes?pdf=https://d2bps9p1kiy4ka.cloudfront.net/lecture/notes.pdf?Signature=abc',
);

if (blockedExample !== null || blockedHttp !== null) {
  console.error('FAIL: Unsafe ?pdf= URL was not blocked!', { blockedExample, blockedHttp });
  process.exit(1);
}
if (!allowedPwPdf || !allowedCdnPdf) {
  console.error('FAIL: Valid HTTPS .pdf URL was unexpectedly blocked!', {
    allowedPwPdf,
    allowedCdnPdf,
  });
  process.exit(1);
}

// Bug 1 & Bug 3: Stale localStorage must not trigger redirect; contentId fetch must not double-fetch
const bridgeBuild = esbuild.buildSync({
  entryPoints: [path.join(rootDir, 'src/content/engine-bridge.ts')],
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'iife',
});
let openedUrls = [];
let navigationCount = 0;
let underlyingFetchCalls = 0;
const vc = new VirtualConsole();
vc.on('jsdomError', (err) => {
  if (err && String(err.message).includes('Not implemented: navigation')) {
    navigationCount++;
  }
});
const notesBridgeDom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
  url: 'https://www.pw.live/study-v2/notes?contentId=abc123',
  runScripts: 'dangerously',
  virtualConsole: vc,
});
const nbWin = notesBridgeDom.window;
nbWin.localStorage.setItem('pwc_native_pdf_viewer', 'true');
nbWin.open = (u) => {
  openedUrls.push(String(u));
  return null;
};
const origNbFetch = () => {
  underlyingFetchCalls++;
  return Promise.resolve({ ok: true });
};
nbWin.fetch = origNbFetch;
nbWin.eval(bridgeBuild.outputFiles[0].text);

if (nbWin.localStorage.getItem('pwc_native_pdf_viewer') !== null || navigationCount !== 0) {
  console.error('FAIL: Stale localStorage triggered or was not cleared on startup!');
  process.exit(1);
}
if (nbWin.fetch !== origNbFetch) {
  console.error('FAIL: window.fetch was wrapped while nativePdfViewer was off!');
  process.exit(1);
}

// When nativePdfViewer is enabled via event, window.open blocks example.com, redirects .pdf, and contentId fetch avoids double-fetch
nbWin.dispatchEvent(
  new nbWin.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: true } }),
);
nbWin.open('/study-v2/notes?pdf=https://static.pw.live/lecture.pdf');
nbWin.open('/study-v2/notes?pdf=https://example.com');
if (
  openedUrls[0] !== 'https://static.pw.live/lecture.pdf' ||
  openedUrls[1] !== '/study-v2/notes?pdf=https://example.com'
) {
  console.error('FAIL: window.open PDF filtering behaved unexpectedly!', { openedUrls });
  process.exit(1);
}

nbWin.fetch('https://static.pw.live/admin/test-notes.pdf');
if (navigationCount !== 1 || underlyingFetchCalls !== 0) {
  console.error('FAIL: contentId fetch did not redirect cleanly or double-fetched!', {
    navigationCount,
    underlyingFetchCalls,
  });
  process.exit(1);
}

// Toggling nativePdfViewer off restores the original window.fetch
nbWin.dispatchEvent(
  new nbWin.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: false } }),
);
if (nbWin.fetch !== origNbFetch) {
  console.error('FAIL: window.fetch was not restored when nativePdfViewer was turned off!');
  process.exit(1);
}

// Navigating off notes to /watch/ restores window.fetch even when nativePdfViewer stays ON, and returning re-enables it
nbWin.dispatchEvent(
  new nbWin.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: true } }),
);
nbWin.history.pushState({}, '', '/watch/?batchSlug=test-batch');
if (nbWin.fetch !== origNbFetch) {
  console.error('FAIL: window.fetch stayed wrapped on /watch/ while nativePdfViewer was on!');
  process.exit(1);
}
nbWin.history.pushState({}, '', '/study-v2/notes?contentId=abc123');
if (nbWin.fetch === origNbFetch) {
  console.error('FAIL: window.fetch was not wrapped after SPA navigation to /study-v2/notes!');
  process.exit(1);
}
nbWin.dispatchEvent(
  new nbWin.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: false } }),
);
if (nbWin.fetch !== origNbFetch) {
  console.error('FAIL: window.fetch was not restored when nativePdfViewer turned off after SPA nav!');
  process.exit(1);
}

// Re-enabling after another script wraps window.fetch must not clobber that script on disable
nbWin.dispatchEvent(
  new nbWin.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: true } }),
);
const prevWrappedFetch = nbWin.fetch;
const thirdPartyFetch = (...args) => prevWrappedFetch(...args);
nbWin.fetch = thirdPartyFetch;
nbWin.dispatchEvent(
  new nbWin.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: false } }),
);
if (nbWin.fetch !== thirdPartyFetch) {
  console.error('FAIL: Disabling nativePdfViewer overwrote another script\'s fetch wrapper!');
  process.exit(1);
}
// When disabled, calls pass through to the original fetch without redirecting
nbWin.fetch('https://static.pw.live/admin/test-notes.pdf');
if (navigationCount !== 1 || underlyingFetchCalls !== 1) {
  console.error('FAIL: Disabled nativePdfViewer still intercepted a fetch call!', {
    navigationCount,
    underlyingFetchCalls,
  });
  process.exit(1);
}

// Bug 4: Video tools must stay asleep on /study-v2/notes when nativePdfViewer is off
const notesContentDom = new JSDOM(
  '<!DOCTYPE html><html><body><div id="root"></div></body></html>',
  {
    url: 'https://www.pw.live/study-v2/notes?pdf=https://static.pw.live/notes.pdf',
    runScripts: 'dangerously',
  },
);
const ncWin = notesContentDom.window;
ncWin.chrome = {
  runtime: { id: 'notes-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (_keys, cb) => cb({ extensionEnabled: true, nativePdfViewer: false }),
      set: (_obj, cb) => cb && cb(),
    },
    onChanged: { addListener: () => {} },
  },
};
ncWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 80));
if (
  ncWin.document.getElementById('pwc-speed-control') ||
  ncWin.document.getElementById('pwc-engine-bridge-script')
) {
  console.error('FAIL: Video player tools or bridge woke up on a PDF notes page!');
  process.exit(1);
}

console.log('PASS: Native PDF viewer safety and notes-only isolation tests passed.');
notesBridgeDom.window.close();
notesContentDom.window.close();

// ============================================================================
// Layer 5: Popup SpeedTab Snap-Point Escape/Enter Regression Checks
// ============================================================================
logTest('Verifying SpeedTab snap-point Escape cancellation and single Enter save...');

const cssModuleStubPlugin = {
  name: 'css-module-stub',
  setup(build) {
    build.onResolve({ filter: /\.module\.css$/ }, (args) => ({
      path: args.path,
      namespace: 'css-stub',
    }));
    build.onLoad({ filter: /.*/, namespace: 'css-stub' }, () => ({
      contents: 'export default new Proxy({}, { get: (_, prop) => String(prop) });',
      loader: 'js',
    }));
  },
};

const speedTabBuild = await esbuild.build({
  stdin: {
    contents: `
      import { h, render } from 'preact';
      import { SpeedTab } from './src/shared/features/settings/SpeedTab';
      export { h, render, SpeedTab };
    `,
    resolveDir: rootDir,
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
  jsx: 'automatic',
  jsxImportSource: 'preact',
  plugins: [cssModuleStubPlugin],
});

const popupDom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
  url: 'https://example.invalid/popup.html',
  runScripts: 'dangerously',
});
const pWin = popupDom.window;
const pDoc = pWin.document;
const popupStorageSets = [];

const prevWindow = globalThis.window;
const prevDocument = globalThis.document;
const prevHTMLElement = globalThis.HTMLElement;
const prevHTMLInputElement = globalThis.HTMLInputElement;
const prevChrome = globalThis.chrome;

globalThis.window = pWin;
globalThis.document = pDoc;
globalThis.HTMLElement = pWin.HTMLElement;
globalThis.HTMLInputElement = pWin.HTMLInputElement;
globalThis.chrome = {
  runtime: { id: 'popup-test-id' },
  storage: {
    local: {
      get: (_keys, cb) => cb({ snapPoints: [1.0, 1.5, 2.0, 2.5], preferredSpeed: 1.0 }),
      set: (obj, cb) => {
        popupStorageSets.push(obj);
        if (cb) cb();
      },
    },
    onChanged: { addListener: () => {} },
  },
};

try {
  const speedTabMod = { exports: {} };
  new Function('exports', 'module', speedTabBuild.outputFiles[0].text)(
    speedTabMod.exports,
    speedTabMod,
  );
  const { h, render, SpeedTab } = speedTabMod.exports;
  const mount = pDoc.getElementById('app');
  render(h(SpeedTab, null), mount);
  await new Promise((resolve) => setTimeout(resolve, 20));

  const pt1Input = mount.querySelector('input[aria-label="Snap point 1 speed"]');
  if (!pt1Input) {
    console.error('FAIL: Snap point 1 input not rendered in SpeedTab!');
    process.exit(1);
  }

  // Pressing Escape must cancel edit without committing stale draft on synchronous blur
  pt1Input.focus();
  pt1Input.dispatchEvent(new pWin.FocusEvent('focus', { bubbles: true }));
  pt1Input.value = '3.3';
  pt1Input.dispatchEvent(new pWin.Event('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 10));
  pt1Input.dispatchEvent(
    new pWin.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));

  const snapSavesAfterEscape = popupStorageSets.filter((s) => 'snapPoints' in s);
  if (snapSavesAfterEscape.length !== 0 || pt1Input.value !== '1.0') {
    console.error('FAIL: Escape in snap point input committed stale draft or failed to revert!', {
      snapSavesAfterEscape,
      value: pt1Input.value,
    });
    process.exit(1);
  }

  // Pressing Enter must save once (not twice via onBlur)
  pt1Input.focus();
  pt1Input.dispatchEvent(new pWin.FocusEvent('focus', { bubbles: true }));
  pt1Input.value = '2.2';
  pt1Input.dispatchEvent(new pWin.Event('input', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 10));
  pt1Input.dispatchEvent(
    new pWin.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));

  const snapSavesAfterEnter = popupStorageSets.filter((s) => 'snapPoints' in s);
  if (
    snapSavesAfterEnter.length !== 1 ||
    JSON.stringify(snapSavesAfterEnter[0].snapPoints) !== JSON.stringify([1.5, 2.0, 2.2, 2.5])
  ) {
    console.error('FAIL: Enter in snap point input did not save exactly once cleanly!', {
      snapSavesAfterEnter,
    });
    process.exit(1);
  }

  // Show Speed Widget was merged into Video Speed; Always Expand, Scroll to Adjust, Volume Scroll & Smart Lecture Tools sit in Player
  const speedText = mount.textContent || '';
  if (
    mount.querySelector('input[aria-label="Toggle Show Speed Widget"]') ||
    !mount.querySelector('input[aria-label="Toggle Always Expand Speed Bar"]') ||
    !mount.querySelector('input[aria-label="Toggle Scroll to Adjust Speed"]') ||
    !mount.querySelector('[aria-label="Smart Lecture Tools"]') ||
    !speedText.includes('Scroll to Adjust Volume') ||
    !speedText.includes('Auto-pause on Tab Switch') ||
    speedText.includes('Volume Scroll')
  ) {
    console.error('FAIL: Player tab card layout mismatch (expected Smart Lecture Tools, Volume Scroll merged into Extra Controls, and Auto-pause)!', {
      speedText,
    });
    process.exit(1);
  }

  // Video Speed master switch collapses card body, hides Reset/Gear buttons, and persists videoSpeedEnabled
  const videoSpeedToggle = mount.querySelector('input[aria-label="Toggle Video Speed"]');
  if (!videoSpeedToggle || !mount.querySelector('button[aria-label="Reset speed"]')) {
    console.error('FAIL: Video Speed toggle or Reset speed button missing in SpeedTab!');
    process.exit(1);
  }
  videoSpeedToggle.checked = false;
  videoSpeedToggle.dispatchEvent(new pWin.Event('change', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  const videoSpeedSaves = popupStorageSets.filter((s) => 'videoSpeedEnabled' in s);
  if (
    videoSpeedSaves.length !== 1 ||
    videoSpeedSaves[0].videoSpeedEnabled !== false ||
    mount.querySelector('button[aria-label="Reset speed"]') ||
    mount.querySelector('button[aria-label="Customize Speed Snap Points"]')
  ) {
    console.error('FAIL: Turning Video Speed OFF did not save or hide header controls!', {
      videoSpeedSaves,
      hasReset: !!mount.querySelector('button[aria-label="Reset speed"]'),
    });
    process.exit(1);
  }
} finally {
  popupDom.window.close();
  globalThis.window = prevWindow;
  globalThis.document = prevDocument;
  globalThis.HTMLElement = prevHTMLElement;
  globalThis.HTMLInputElement = prevHTMLInputElement;
  globalThis.chrome = prevChrome;
}

console.log('PASS: SpeedTab snap-point Escape cancellation and single Enter save tests passed.');

// ============================================================================
// Layer 6: Audio Booster Bypass, Skip-Silence Delay & Warning Persistence Tests
// ============================================================================
logTest('Verifying Volume Booster soft-clipper bypass, delay, and warning...');

const audioGraphBuild = await esbuild.build({
  stdin: {
    contents: `
      import { state } from './src/content/state';
      import { getOrCreateAudioGraph } from './src/content/modules/audio/audio-graph';
      import { applyVolumeBoosterToGraph } from './src/content/modules/audio/volume-booster';
      export { state, getOrCreateAudioGraph, applyVolumeBoosterToGraph };
    `,
    resolveDir: rootDir,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
});

const audioDom = new JSDOM('<!DOCTYPE html><html><body><video></video><video></video></body></html>', {
  url: 'https://www.pw.live/watch',
});
const aWin = audioDom.window;
const aDoc = aWin.document;

function makeParam(initial = 0) {
  return {
    value: initial,
    cancelled: 0,
    targets: [],
    cancelScheduledValues() {
      this.cancelled += 1;
    },
    setTargetAtTime(val, _t, _tc) {
      this.targets.push(val);
      this.value = val;
    },
  };
}

function makeMockAudioContext() {
  const mkNode = (extra = {}) => ({
    connect() {},
    ...extra,
  });
  return {
    state: 'running',
    currentTime: 1.0,
    destination: {},
    resume: () => Promise.resolve(),
    createMediaElementSource: () => mkNode(),
    createDelay: () => mkNode({ delayTime: makeParam(0) }),
    createDynamicsCompressor: () =>
      mkNode({
        threshold: makeParam(0),
        knee: makeParam(0),
        ratio: makeParam(1),
        attack: makeParam(0.003),
        release: makeParam(0.25),
      }),
    createGain: () => mkNode({ gain: makeParam(1) }),
    createWaveShaper: () => mkNode({ curve: null, oversample: 'none' }),
    createAnalyser: () => mkNode({ fftSize: 256 }),
  };
}

const prevAWin = globalThis.window;
const prevADoc = globalThis.document;
const prevAChrome = globalThis.chrome;

globalThis.window = aWin;
globalThis.document = aDoc;
globalThis.chrome = { runtime: { id: 'audio-test-id' }, storage: { local: { get: () => {} } } };
aWin.AudioContext = function MockAudioContext() {
  return makeMockAudioContext();
};

try {
  const audioMod = { exports: {} };
  new Function('exports', 'module', audioGraphBuild.outputFiles[0].text)(
    audioMod.exports,
    audioMod,
  );
  const { state: audioState, getOrCreateAudioGraph, applyVolumeBoosterToGraph } = audioMod.exports;
  const videos = aDoc.querySelectorAll('video');

  // Case 1: Skip Silence disabled, Volume Booster at 100% -> 0ms delay and soft clipper bypassed
  audioState.extensionEnabled = true;
  audioState.skipSilenceEnabled = false;
  audioState.volumeBoosterEnabled = true;
  audioState.volumeBoosterLevel = 100;

  const graphOff = await getOrCreateAudioGraph(videos[0]);
  if (
    !graphOff ||
    graphOff.delayNode.delayTime.value !== 0 ||
    graphOff.boosterDryGainNode.gain.value !== 1 ||
    graphOff.boosterWetGainNode.gain.value !== 0
  ) {
    console.error('FAIL: Expected 0ms delay and soft-clipper bypass when boost is 100% and Skip Silence is off!', {
      delay: graphOff?.delayNode?.delayTime?.value,
      dry: graphOff?.boosterDryGainNode?.gain?.value,
      wet: graphOff?.boosterWetGainNode?.gain?.value,
    });
    process.exit(1);
  }

  // Raising boost to 250% cancels scheduled ramps and routes through soft clipper
  audioState.volumeBoosterLevel = 250;
  applyVolumeBoosterToGraph(graphOff);
  if (
    graphOff.boosterGainNode.gain.value !== 2.5 ||
    graphOff.boosterGainNode.gain.cancelled < 2 ||
    graphOff.boosterDryGainNode.gain.value !== 0 ||
    graphOff.boosterWetGainNode.gain.value !== 1
  ) {
    console.error('FAIL: Expected 2.5x gain, cancelled prior ramps, and active soft clipper at 250%!', {
      gain: graphOff.boosterGainNode.gain.value,
      cancelled: graphOff.boosterGainNode.gain.cancelled,
      dry: graphOff.boosterDryGainNode.gain.value,
      wet: graphOff.boosterWetGainNode.gain.value,
    });
    process.exit(1);
  }

  // Case 2: Skip Silence enabled -> 60ms delay applied at startup
  audioState.skipSilenceEnabled = true;
  const graphSS = await getOrCreateAudioGraph(videos[1]);
  if (!graphSS || graphSS.delayNode.delayTime.value !== 0.06) {
    console.error('FAIL: Expected 0.06s delay when Skip Silence is enabled at graph creation!', {
      delay: graphSS?.delayNode?.delayTime?.value,
    });
    process.exit(1);
  }
} finally {
  audioDom.window.close();
  globalThis.window = prevAWin;
  globalThis.document = prevADoc;
  globalThis.chrome = prevAChrome;
}

const silenceTabBuild = await esbuild.build({
  stdin: {
    contents: `
      import { h, render } from 'preact';
      import { initStore, volumeBoosterLevel } from './src/popup/store';
      import { SilenceTab } from './src/shared/features/settings/SilenceTab';
      export { h, render, initStore, volumeBoosterLevel, SilenceTab };
    `,
    resolveDir: rootDir,
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
  jsx: 'automatic',
  jsxImportSource: 'preact',
  plugins: [cssModuleStubPlugin],
});

const silenceDom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
  url: 'https://example.invalid/popup.html',
});
const sWin = silenceDom.window;
const sDoc = sWin.document;

globalThis.window = sWin;
globalThis.document = sDoc;
globalThis.HTMLElement = sWin.HTMLElement;
globalThis.HTMLInputElement = sWin.HTMLInputElement;
const savedBoosterSettings = [];
globalThis.chrome = {
  runtime: { id: 'silence-test-id' },
  storage: {
    local: {
      get: (_keys, cb) => cb({ volumeBoosterEnabled: true, volumeBoosterLevel: 350 }),
      set: (obj, cb) => {
        savedBoosterSettings.push(obj);
        if (cb) cb();
      },
    },
    onChanged: { addListener: () => {} },
  },
};

try {
  const silenceTabMod = { exports: {} };
  new Function('exports', 'module', silenceTabBuild.outputFiles[0].text)(
    silenceTabMod.exports,
    silenceTabMod,
  );
  const { h, render, initStore, volumeBoosterLevel, SilenceTab } = silenceTabMod.exports;
  await initStore();
  const mount = sDoc.getElementById('app');
  render(h(SilenceTab, null), mount);
  await new Promise((resolve) => setTimeout(resolve, 20));

  const statusText = mount.textContent || '';
  if (
    !statusText.includes('High boost levels may sound harsh') ||
    statusText.includes('Enable Ear Protection above to tame sudden shouting') ||
    !mount.querySelector('.boosterValueWarning')
  ) {
    console.error('FAIL: SilenceTab high-boost warning text/amber value missing or misleading!', {
      statusText,
      hasWarningValue: Boolean(mount.querySelector('.boosterValueWarning')),
    });
    process.exit(1);
  }

  // Dropping to threshold hides the warning message and amber color immediately
  volumeBoosterLevel.value = 300;
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (
    (mount.textContent || '').includes('High boost levels may sound harsh') ||
    mount.querySelector('.boosterValueWarning')
  ) {
    console.error('FAIL: SilenceTab high-boost warning text/amber value should hide at 300!');
    process.exit(1);
  }

  // Verify new Volume Booster slider, markers, value text, and Reset button
  const boosterSlider = mount.querySelector('input[aria-label="Volume Booster Slider"]');
  const boosterMarkerButtons = Array.from(mount.querySelectorAll('button')).filter((b) =>
    ['100%', '200%', '300%', '400%', '500%'].includes((b.textContent || '').trim()),
  );
  const resetBoosterBtn = mount.querySelector('button[aria-label="Reset volume boost"]');
  if (
    !boosterSlider ||
    boosterSlider.getAttribute('min') !== '100' ||
    boosterSlider.getAttribute('max') !== '500' ||
    boosterSlider.getAttribute('step') !== '10' ||
    boosterSlider.getAttribute('aria-valuetext') !== '300%' ||
    boosterMarkerButtons.length !== 5 ||
    !resetBoosterBtn
  ) {
    console.error('FAIL: SilenceTab Volume Booster slider, markers, or Reset button invalid!', {
      hasSlider: Boolean(boosterSlider),
      markers: boosterMarkerButtons.map((b) => b.textContent),
      hasReset: Boolean(resetBoosterBtn),
    });
    process.exit(1);
  }

  // Clicking a marker jumps straight to that boost level and saves it
  const marker200 = boosterMarkerButtons.find((b) => (b.textContent || '').trim() === '200%');
  marker200.click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (
    volumeBoosterLevel.value !== 200 ||
    !savedBoosterSettings.some((entry) => entry.volumeBoosterLevel === 200)
  ) {
    console.error('FAIL: Clicking 200% marker did not update/save Volume Booster level!', {
      level: volumeBoosterLevel.value,
      savedBoosterSettings,
    });
    process.exit(1);
  }

  // Clicking Reset returns boost to 100% and saves it
  resetBoosterBtn.click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (
    volumeBoosterLevel.value !== 100 ||
    !savedBoosterSettings.some((entry) => entry.volumeBoosterLevel === 100)
  ) {
    console.error('FAIL: Clicking Reset volume boost did not reset to 100%!', {
      level: volumeBoosterLevel.value,
      savedBoosterSettings,
    });
    process.exit(1);
  }

  // Silence Threshold slider renders cleanly with Strict / Aggressive labels
  const thresholdSlider = mount.querySelector('input[aria-label="Silence Threshold Slider"]');
  if (!thresholdSlider || !statusText.includes('Strict') || !statusText.includes('Aggressive')) {
    console.error('FAIL: SilenceTab Silence Threshold slider or Strict/Aggressive labels missing!');
    process.exit(1);
  }
} finally {
  silenceDom.window.close();
  globalThis.window = prevWindow;
  globalThis.document = prevDocument;
  globalThis.HTMLElement = prevHTMLElement;
  globalThis.HTMLInputElement = prevHTMLInputElement;
  globalThis.chrome = prevChrome;
}

// Verify in-player Volume Booster slider math, mute preservation, sync, and cleanup
const vbHudBuild = await esbuild.build({
  stdin: {
    contents: `
      import { state } from './src/content/state';
      import {
        VOLUME_BOOST_CONTROL_ID,
        VOLUME_BOOST_HOST_CLASS,
        volumeBoostToSliderValue,
        sliderValueToVolumeAndBoost,
        stepVolumeAndBoost,
        injectVolumeBoostControl,
        removeVolumeBoostControl,
      } from './src/content/modules/ui/volume-boost-hud';
      export {
        state,
        VOLUME_BOOST_CONTROL_ID,
        VOLUME_BOOST_HOST_CLASS,
        volumeBoostToSliderValue,
        sliderValueToVolumeAndBoost,
        stepVolumeAndBoost,
        injectVolumeBoostControl,
        removeVolumeBoostControl,
      };
    `,
    resolveDir: rootDir,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
});

const vbDom = new JSDOM(
  '<!DOCTYPE html><html><body><div class="video-js"><video></video><div id="footer-left-section"><div id="volume-btn-icon"><button type="button" aria-label="Mute"></button><input type="range" min="0" max="100" value="100" aria-label="Volume" /></div></div></div></body></html>',
  { url: 'https://www.pw.live/watch/123' },
);
const vbWin = vbDom.window;
const vbDoc = vbWin.document;
const vbSaved = [];

const prevVbEvent = globalThis.Event;
const prevVbNode = globalThis.Node;
const prevVbElement = globalThis.Element;
globalThis.window = vbWin;
globalThis.document = vbDoc;
globalThis.HTMLElement = vbWin.HTMLElement;
globalThis.HTMLInputElement = vbWin.HTMLInputElement;
globalThis.Event = vbWin.Event;
globalThis.Node = vbWin.Node;
globalThis.Element = vbWin.Element;
globalThis.chrome = {
  runtime: { id: 'vb-hud-test-id' },
  storage: {
    local: {
      get: (_keys, cb) => cb({}),
      set: (obj, cb) => {
        vbSaved.push(obj);
        if (cb) cb();
      },
    },
    onChanged: { addListener: () => {} },
  },
};

try {
  const vbMod = { exports: {} };
  new Function('exports', 'module', vbHudBuild.outputFiles[0].text)(vbMod.exports, vbMod);
  const {
    state: vbState,
    VOLUME_BOOST_CONTROL_ID,
    VOLUME_BOOST_HOST_CLASS,
    volumeBoostToSliderValue,
    sliderValueToVolumeAndBoost,
    stepVolumeAndBoost,
    injectVolumeBoostControl,
    removeVolumeBoostControl,
  } = vbMod.exports;

  // Mapping math: 0..500 is normal 0..100%, 500..1000 is boost 100..500%
  if (
    volumeBoostToSliderValue(0.5, 100, false) !== 250 ||
    volumeBoostToSliderValue(1, 300, false) !== 750 ||
    volumeBoostToSliderValue(1, 500, false) !== 1000 ||
    volumeBoostToSliderValue(1, 350, true) !== 0 ||
    volumeBoostToSliderValue(0.6, 350, false) !== 300
  ) {
    console.error('FAIL: volumeBoostToSliderValue math incorrect!');
    process.exit(1);
  }
  const midBoost = sliderValueToVolumeAndBoost(750, true);
  const clampedUnsupported = sliderValueToVolumeAndBoost(900, false);
  const steppedUp = stepVolumeAndBoost(0.95, 100, false, 1, true);
  const steppedIntoBoost = stepVolumeAndBoost(1, 100, false, 1, true);
  const steppedDownOutOfBoost = stepVolumeAndBoost(1, 110, false, -1, true);
  if (
    midBoost.volume !== 1 ||
    midBoost.boostLevel !== 300 ||
    clampedUnsupported.volume !== 1 ||
    clampedUnsupported.boostLevel !== 100 ||
    steppedUp.volume !== 1 ||
    steppedUp.boostLevel !== 100 ||
    steppedIntoBoost.boostLevel !== 110 ||
    steppedDownOutOfBoost.boostLevel !== 100
  ) {
    console.error('FAIL: sliderValueToVolumeAndBoost or stepVolumeAndBoost math incorrect!', {
      midBoost,
      clampedUnsupported,
      steppedUp,
      steppedIntoBoost,
      steppedDownOutOfBoost,
    });
    process.exit(1);
  }

  const video = vbDoc.querySelector('video');
  Object.defineProperty(video, 'volume', { value: 1, writable: true });
  Object.defineProperty(video, 'muted', { value: false, writable: true });
  const host = vbDoc.getElementById('volume-btn-icon');

  // When Volume Booster is OFF, native PW slider stays untouched
  vbState.extensionEnabled = true;
  vbState.volumeBoosterEnabled = false;
  vbState.volumeBoosterLevel = 350;
  injectVolumeBoostControl();
  if (vbDoc.getElementById(VOLUME_BOOST_CONTROL_ID) || host.classList.contains(VOLUME_BOOST_HOST_CLASS)) {
    console.error('FAIL: In-player Volume Booster injected while volumeBoosterEnabled is false!');
    process.exit(1);
  }

  // When ON at 350%, slider injects in boosted state (yellow dot) with no trailing text pill
  vbState.volumeBoosterEnabled = true;
  injectVolumeBoostControl();
  const control = vbDoc.getElementById(VOLUME_BOOST_CONTROL_ID);
  const slider = control?.querySelector('.pwc-vb-slider');
  const fill = control?.querySelector('.pwc-vb-fill');
  if (
    !control ||
    !host.classList.contains(VOLUME_BOOST_HOST_CLASS) ||
    control.dataset.boosted !== 'true' ||
    control.querySelector('.pwc-vb-pill') !== null ||
    slider?.getAttribute('aria-valuetext') !== '350%' ||
    !fill
  ) {
    console.error('FAIL: In-player Volume Booster initial boosted state invalid!', {
      boosted: control?.dataset.boosted,
      valueText: slider?.getAttribute('aria-valuetext'),
      hasPill: Boolean(control?.querySelector('.pwc-vb-pill')),
    });
    process.exit(1);
  }

  // Crossing the middle 100% line flips boosted state (purple dot at 100%, yellow dot at 110%)
  slider.value = '500';
  slider.dispatchEvent(new vbWin.Event('input', { bubbles: true }));
  const boostedAt100 = control.dataset.boosted;
  slider.value = '513';
  slider.dispatchEvent(new vbWin.Event('input', { bubbles: true }));
  const boostedAt110 = control.dataset.boosted;
  if (boostedAt100 !== 'false' || boostedAt110 !== 'true' || vbState.volumeBoosterLevel !== 110) {
    console.error('FAIL: Dot did not flip to boosted right after crossing 100%!', {
      boostedAt100,
      boostedAt110,
      level: vbState.volumeBoosterLevel,
    });
    process.exit(1);
  }
  // Restore 350% before mute preservation check
  slider.value = '813';
  slider.dispatchEvent(new vbWin.Event('input', { bubbles: true }));

  // Muting shows 0% on the slider while preserving boost level for unmute
  video.muted = true;
  video.dispatchEvent(new vbWin.Event('volumechange'));
  if (
    slider.getAttribute('aria-valuetext') !== 'Muted' ||
    fill.style.width !== '0%' ||
    control.dataset.boosted !== 'false' ||
    vbState.volumeBoosterLevel !== 350
  ) {
    console.error('FAIL: Muting did not preserve boost level or zero slider!', {
      valueText: slider.getAttribute('aria-valuetext'),
      width: fill.style.width,
      boosted: control.dataset.boosted,
      boost: vbState.volumeBoosterLevel,
    });
    process.exit(1);
  }
  video.muted = false;
  video.dispatchEvent(new vbWin.Event('volumechange'));
  if (slider.getAttribute('aria-valuetext') !== '350%' || control.dataset.boosted !== 'true') {
    console.error('FAIL: Unmuting did not restore 350% boost state!');
    process.exit(1);
  }

  // Dragging below 500 lowers volume to 50% and drops/saves boost back to 100%, and pointerup releases drag/focus
  slider.dispatchEvent(new vbWin.Event('pointerdown', { bubbles: true }));
  slider.value = '250';
  slider.dispatchEvent(new vbWin.Event('input', { bubbles: true }));
  vbWin.dispatchEvent(new vbWin.Event('pointerup'));
  if (
    video.volume !== 0.5 ||
    vbState.volumeBoosterLevel !== 100 ||
    !vbSaved.some((entry) => entry.volumeBoosterLevel === 100) ||
    slider.getAttribute('aria-valuetext') !== '50%' ||
    host.classList.contains('pwc-vb-dragging') ||
    vbDoc.activeElement === slider
  ) {
    console.error('FAIL: Dragging below 100% or releasing drag failed!', {
      vol: video.volume,
      boost: vbState.volumeBoosterLevel,
      vbSaved,
      valueText: slider.getAttribute('aria-valuetext'),
      stillDragging: host.classList.contains('pwc-vb-dragging'),
      stillFocused: vbDoc.activeElement === slider,
    });
    process.exit(1);
  }

  // Window blur mid-drag (e.g. Alt+Tab) must also unlock dragging and blur the slider
  slider.focus();
  slider.dispatchEvent(new vbWin.Event('pointerdown', { bubbles: true }));
  vbWin.dispatchEvent(new vbWin.Event('blur'));
  if (host.classList.contains('pwc-vb-dragging') || vbDoc.activeElement === slider) {
    console.error('FAIL: Window blur mid-drag did not release Volume Booster slider!');
    process.exit(1);
  }

  // Turning off removes control and restores PW's native volume area
  removeVolumeBoostControl();
  if (vbDoc.getElementById(VOLUME_BOOST_CONTROL_ID) || host.classList.contains(VOLUME_BOOST_HOST_CLASS)) {
    console.error('FAIL: removeVolumeBoostControl did not clean up cleanly!');
    process.exit(1);
  }
} finally {
  vbDom.window.close();
  globalThis.window = prevWindow;
  globalThis.document = prevDocument;
  globalThis.HTMLElement = prevHTMLElement;
  globalThis.HTMLInputElement = prevHTMLInputElement;
  globalThis.Event = prevVbEvent;
  globalThis.Node = prevVbNode;
  globalThis.Element = prevVbElement;
  globalThis.chrome = prevChrome;
}

console.log('PASS: Volume Booster bypass, delay, and persistent warning tests passed.');

// ============================================================================
// Layer 7: Persistent Thin Progress Bar (Issue #57) Tests
// ============================================================================
logTest('Verifying persistent thin progress bar behavior across hidden modes...');

const thinBarHtml = `<!DOCTYPE html>
<html>
<head><title>Physics Wallah - Watch</title></head>
<body>
  <div id="fullscreen-outer-wrapper">
    <div id="video-player-container">
      <div class="video-js">
        <video id="my-video" class="vjs-tech" src="blob:http://example.com/test"></video>
        <div id="interactive-layer-wrapper">
          <div id="player-footer-controls">
            <div id="progress-control" class="vjs-progress-control"></div>
            <div class="player-footer">
              <div id="footer-left-section"></div>
              <div id="footer-right-section">
                <button id="setting-icon">Settings</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

const thinBarDom = new JSDOM(thinBarHtml, {
  url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
  runScripts: 'dangerously',
});
const tbWin = thinBarDom.window;
const tbDoc = tbWin.document;
tbWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
tbWin.HTMLMediaElement.prototype.pause = () => {};

let tbOnChangedListener = null;
tbWin.chrome = {
  runtime: { id: 'thin-bar-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (keys, cb) => {
        const keyList = Array.isArray(keys) ? keys : [];
        if (!keyList.includes('thinProgressBar')) {
          throw new Error('safeGetSettings missed thinProgressBar');
        }
        cb({
          extensionEnabled: true,
          autoHideControls: false,
          hideTimeLine: true,
          thinProgressBar: false,
        });
      },
      set: (_obj, cb) => cb && cb(),
    },
    onChanged: {
      addListener: (fn) => {
        tbOnChangedListener = fn;
      },
    },
  },
};

tbWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 100));

if (tbDoc.getElementById('pwc-thin-progress-bar')) {
  console.error('FAIL: Thin progress bar should be OFF and absent by default!');
  process.exit(1);
}

const tbVideo = tbDoc.getElementById('my-video');
Object.defineProperty(tbVideo, 'duration', { value: 200, configurable: true });
Object.defineProperty(tbVideo, 'currentTime', { value: 50, configurable: true, writable: true });
Object.defineProperty(tbVideo, 'buffered', {
  value: {
    length: 1,
    start: () => 0,
    end: () => 120,
  },
  configurable: true,
});

const tbContainer = tbDoc.getElementById('video-player-container');
const tbFooter = tbDoc.getElementById('player-footer-controls');

// Enable thinProgressBar via storage change
tbOnChangedListener({ thinProgressBar: { newValue: true } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 40));

const thinBar = tbDoc.getElementById('pwc-thin-progress-bar');
if (!thinBar || thinBar.parentElement !== tbContainer) {
  console.error('FAIL: #pwc-thin-progress-bar was not mounted inside #video-player-container!');
  process.exit(1);
}

if (thinBar.classList.contains('pwc-thin-progress-visible')) {
  console.error('FAIL: Thin progress bar should stay hidden while controls are visible!');
  process.exit(1);
}

// 0. Real PW markup quirk: #player-footer-controls keeps base `opacity-0` alongside `opacity-100` when visible
tbFooter.className =
  'mt-auto flex w-full flex-col opacity-0 transition-all duration-200 animate-in slide-in-from-bottom opacity-100';
await new Promise((resolve) => setTimeout(resolve, 40));
if (thinBar.classList.contains('pwc-thin-progress-visible')) {
  console.error(
    'FAIL: Thin progress bar stayed visible when PW footer had both opacity-0 and opacity-100!',
  );
  process.exit(1);
}

// 1. Native PW fade (removing opacity-100 leaves opacity-0 on #player-footer-controls), even with hideTimeLine: true
tbFooter.className = 'mt-auto flex w-full flex-col opacity-0 transition-all duration-200 pointer-events-none';
await new Promise((resolve) => setTimeout(resolve, 40));
if (!thinBar.classList.contains('pwc-thin-progress-visible')) {
  console.error('FAIL: Thin progress bar did not appear when PW native controls faded out!');
  process.exit(1);
}

const fillEl = thinBar.querySelector('.pwc-thin-progress-fill');
const bufEl = thinBar.querySelector('.pwc-thin-progress-buffered');
if (fillEl?.style.transform !== 'scaleX(0.25)' || bufEl?.style.transform !== 'scaleX(0.6)') {
  console.error('FAIL: Thin progress bar ratios did not match expected 0.25 and 0.6!', {
    fill: fillEl?.style.transform,
    buffered: bufEl?.style.transform,
  });
  process.exit(1);
}

// Wake native controls -> bar disappears when Always Keep Visible is OFF (even with base opacity-0 still present)
tbFooter.className =
  'mt-auto flex w-full flex-col opacity-0 transition-all duration-200 animate-in slide-in-from-bottom opacity-100';
await new Promise((resolve) => setTimeout(resolve, 40));
if (thinBar.classList.contains('pwc-thin-progress-visible')) {
  console.error('FAIL: Thin progress bar did not hide when PW native controls woke up!');
  process.exit(1);
}

// Native PW hard hide (!hidden while opacity-100 is still in className, as seen in page19/page20)
tbFooter.classList.add('!hidden');
await new Promise((resolve) => setTimeout(resolve, 40));
if (!thinBar.classList.contains('pwc-thin-progress-visible')) {
  console.error('FAIL: Thin progress bar did not appear when PW footer had !hidden!');
  process.exit(1);
}
tbFooter.className = '';
await new Promise((resolve) => setTimeout(resolve, 40));
if (thinBar.classList.contains('pwc-thin-progress-visible')) {
  console.error('FAIL: Thin progress bar did not hide after clearing !hidden!');
  process.exit(1);
}

// Always Keep Visible ON -> bar stays visible even while full controls are open
tbOnChangedListener({ thinProgressBarAlwaysVisible: { newValue: true } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 20));
if (!thinBar.classList.contains('pwc-thin-progress-visible')) {
  console.error('FAIL: Thin progress bar should stay visible when Always Keep Visible is ON!');
  process.exit(1);
}
tbOnChangedListener({ thinProgressBarAlwaysVisible: { newValue: false } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 20));
if (thinBar.classList.contains('pwc-thin-progress-visible')) {
  console.error('FAIL: Thin progress bar did not hide again when Always Keep Visible turned OFF!');
  process.exit(1);
}

// 2. Extension Instant Hide (.pwc-collapsed-state) + timeupdate
tbContainer.classList.add('pwc-collapsed-state');
tbVideo.currentTime = 100;
tbVideo.dispatchEvent(new tbWin.Event('timeupdate'));
if (
  !thinBar.classList.contains('pwc-thin-progress-visible') ||
  fillEl?.style.transform !== 'scaleX(0.5)'
) {
  console.error('FAIL: Thin progress bar failed during Instant Hide or timeupdate!', {
    visible: thinBar.classList.contains('pwc-thin-progress-visible'),
    fill: fillEl?.style.transform,
  });
  process.exit(1);
}

// 3. Fullscreen on ancestor wrapper (like PW's layout in page33.html) + custom height & played color
const fsWrapper = tbDoc.getElementById('fullscreen-outer-wrapper');
Object.defineProperty(tbDoc, 'fullscreenElement', {
  value: fsWrapper,
  configurable: true,
});
tbContainer.classList.remove('pwc-collapsed-state');
tbContainer.classList.add('pwc-autohide-inactive');
tbOnChangedListener(
  {
    autoHideControls: { newValue: true },
    thinProgressBarHeight: { newValue: 5 },
    thinProgressBarColor: { newValue: '#ef4444' },
  },
  'local',
);
tbDoc.dispatchEvent(new tbWin.Event('fullscreenchange'));
if (
  thinBar.parentElement !== tbContainer ||
  !thinBar.classList.contains('pwc-thin-progress-visible') ||
  thinBar.style.height !== '5px' ||
  !fillEl?.style.background.includes('239, 68, 68')
) {
  console.error('FAIL: Fullscreen ancestor wrapper or custom height/color failed!', {
    parentId: thinBar.parentElement?.id,
    visible: thinBar.classList.contains('pwc-thin-progress-visible'),
    height: thinBar.style.height,
    background: fillEl?.style.background,
  });
  process.exit(1);
}

// 4. Disabling thinProgressBar removes the bar completely
Object.defineProperty(tbDoc, 'fullscreenElement', {
  value: null,
  configurable: true,
});
tbOnChangedListener({ thinProgressBar: { newValue: false } }, 'local');
if (tbDoc.getElementById('pwc-thin-progress-bar')) {
  console.error('FAIL: Disabling thinProgressBar did not remove #pwc-thin-progress-bar!');
  process.exit(1);
}

console.log('PASS: Persistent thin progress bar tests passed.');
thinBarDom.window.close();

// ============================================================================
// Layer 8: Video Speed Toggle Switch & Independent Shortcuts Checks
// ============================================================================
logTest('Verifying videoSpeedEnabled toggle, reset to 1.0x, and independent shortcuts...');

const vsHtml = `<!DOCTYPE html>
<html>
<head><title>Physics Wallah - Watch</title></head>
<body>
  <div id="video-player-container">
    <div class="video-js">
      <video id="my-video" class="vjs-tech" src="blob:http://example.com/test"></video>
      <div id="interactive-layer-wrapper">
        <div id="player-footer-controls">
          <div class="player-footer">
            <div id="footer-left-section"></div>
            <div id="footer-right-section">
              <button aria-label="Full screen">Fullscreen</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

const vsDom = new JSDOM(vsHtml, {
  url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
  runScripts: 'dangerously',
});
const vsWin = vsDom.window;
const vsDoc = vsWin.document;
vsWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
vsWin.HTMLMediaElement.prototype.pause = () => {};
let vsOnChangedListener = null;
const vsStorageSets = [];
vsWin.chrome = {
  runtime: { id: 'vs-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (_keys, cb) =>
        cb({
          extensionEnabled: true,
          videoSpeedEnabled: true,
          preferredSpeed: 1.8,
          enableHotkeys: true,
          keySpeedUp: 'h',
          keySlowDown: 'j',
          keyReset: 'l',
          holdSpaceSpeedUp: true,
          holdSpaceSpeed: 2.5,
        }),
      set: (obj, cb) => {
        vsStorageSets.push(obj);
        if (cb) cb();
      },
    },
    onChanged: {
      addListener: (fn) => {
        vsOnChangedListener = fn;
      },
    },
  },
};

vsWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 100));

const vsVideo = vsDoc.querySelector('video');
if (Math.abs(vsVideo.playbackRate - 1.8) > 0.01 || !vsDoc.getElementById('pwc-speed-control')) {
  console.error('FAIL: Initial videoSpeedEnabled=true did not apply 1.8x or inject #pwc-speed-control!', {
    rate: vsVideo.playbackRate,
    hasCtrl: !!vsDoc.getElementById('pwc-speed-control'),
  });
  process.exit(1);
}

// Even if legacy hideSpeed is stored as true in chrome.storage, Video Speed ON shows the speed widget
vsOnChangedListener({ hideSpeed: { newValue: true } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 20));
if (!vsDoc.getElementById('pwc-speed-control')) {
  console.error('FAIL: Legacy hideSpeed still hid #pwc-speed-control when videoSpeedEnabled=true!');
  process.exit(1);
}

// Turning Video Speed OFF resets to 1.0x and removes custom speed widget
vsOnChangedListener({ videoSpeedEnabled: { newValue: false } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 40));

if (
  Math.abs(vsVideo.playbackRate - 1.0) > 0.01 ||
  vsDoc.getElementById('pwc-speed-control')
) {
  console.error('FAIL: Turning videoSpeedEnabled=false did not reset to 1.0x or remove #pwc-speed-control!', {
    rate: vsVideo.playbackRate,
    hasCtrl: !!vsDoc.getElementById('pwc-speed-control'),
  });
  process.exit(1);
}

// Simulate PW native menu setting 1.5x + play event while Video Speed is OFF -> must NOT overwrite 1.5x
vsVideo.playbackRate = 1.5;
vsVideo.dispatchEvent(new vsWin.Event('ratechange'));
vsVideo.dispatchEvent(new vsWin.Event('play'));
await new Promise((resolve) => setTimeout(resolve, 260));
if (Math.abs(vsVideo.playbackRate - 1.5) > 0.01) {
  console.error(`FAIL: Play event overwrote native 1.5x speed while videoSpeedEnabled=false (got ${vsVideo.playbackRate})!`);
  process.exit(1);
}

// Independent speed shortcut (H) steps from current 1.5x -> 1.6x without saving preferredSpeed
vsStorageSets.length = 0;
vsDoc.dispatchEvent(new vsWin.KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }));
await new Promise((resolve) => setTimeout(resolve, 30));
if (
  Math.abs(vsVideo.playbackRate - 1.6) > 0.01 ||
  vsStorageSets.some((s) => 'preferredSpeed' in s)
) {
  console.error('FAIL: Independent H shortcut failed or overwrote preferredSpeed while videoSpeedEnabled=false!', {
    rate: vsVideo.playbackRate,
    vsStorageSets,
  });
  process.exit(1);
}

// Independent Hold Space to Speed Up works while Video Speed is OFF and restores 1.6x on release
vsDoc.dispatchEvent(new vsWin.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
await new Promise((resolve) => setTimeout(resolve, 340));
if (Math.abs(vsVideo.playbackRate - 2.5) > 0.01) {
  console.error(`FAIL: Hold Space did not boost to 2.5x while videoSpeedEnabled=false (got ${vsVideo.playbackRate})!`);
  process.exit(1);
}
vsDoc.dispatchEvent(new vsWin.KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
await new Promise((resolve) => setTimeout(resolve, 30));
if (Math.abs(vsVideo.playbackRate - 1.6) > 0.01) {
  console.error(`FAIL: Releasing Hold Space did not restore 1.6x while videoSpeedEnabled=false (got ${vsVideo.playbackRate})!`);
  process.exit(1);
}

// Independent custom Hold Key (X) works while Video Speed is OFF and restores 1.6x on release
vsOnChangedListener({ holdSpeedKey: { newValue: 'x' } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 20));
vsDoc.dispatchEvent(new vsWin.KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
await new Promise((resolve) => setTimeout(resolve, 30));
if (Math.abs(vsVideo.playbackRate - 2.5) > 0.01) {
  console.error(`FAIL: Custom hold key X did not boost to 2.5x while videoSpeedEnabled=false (got ${vsVideo.playbackRate})!`);
  process.exit(1);
}
vsDoc.dispatchEvent(new vsWin.KeyboardEvent('keyup', { key: 'x', bubbles: true, cancelable: true }));
await new Promise((resolve) => setTimeout(resolve, 30));
if (Math.abs(vsVideo.playbackRate - 1.6) > 0.01) {
  console.error(`FAIL: Releasing custom hold key X did not restore 1.6x while videoSpeedEnabled=false (got ${vsVideo.playbackRate})!`);
  process.exit(1);
}
vsOnChangedListener({ holdSpeedKey: { newValue: ' ' } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 20));

// Flipping videoSpeedEnabled back ON restores saved 1.8x and re-injects speed control
vsOnChangedListener({ videoSpeedEnabled: { newValue: true } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 40));
if (Math.abs(vsVideo.playbackRate - 1.8) > 0.01 || !vsDoc.getElementById('pwc-speed-control')) {
  console.error('FAIL: Turning videoSpeedEnabled back ON did not restore 1.8x or #pwc-speed-control!', {
    rate: vsVideo.playbackRate,
    hasCtrl: !!vsDoc.getElementById('pwc-speed-control'),
  });
  process.exit(1);
}

console.log('PASS: videoSpeedEnabled toggle and independent shortcut tests passed.');
vsDom.window.close();

// ============================================================================
// Layer 9: Custom Hold-to-Speed-Up Key (Issue #81) Tests
// ============================================================================
logTest('Verifying custom hold-to-speed-up key (default Space)...');

const shortcutsBuild = esbuild.buildSync({
  entryPoints: [path.join(rootDir, 'src/shared/shortcuts.ts')],
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
});
const shortcutsMod = { exports: {} };
new Function('exports', 'module', shortcutsBuild.outputFiles[0].text)(shortcutsMod.exports, shortcutsMod);
const sk = shortcutsMod.exports;
const sanitizeCases = [
  ['x', 'x'],
  ['X', 'x'],
  ['7', '7'],
  [' ', ' '],
  ['space', ' '],
  ['Spacebar', ' '],
  ['', ' '],
  [undefined, ' '],
  [42, ' '],
  ['ab', ' '],
  ['ArrowLeft', ' '],
  ['Enter', ' '],
  ['Escape', ' '],
];
for (const [input, expected] of sanitizeCases) {
  const got = sk.sanitizeHoldSpeedKey(input);
  if (got !== expected) {
    console.error(`FAIL: sanitizeHoldSpeedKey(${JSON.stringify(input)}) expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
    process.exit(1);
  }
}
if (sk.resolveSafeHoldSpeedKey('h', ['h', 'j']) !== ' ') {
  console.error('FAIL: resolveSafeHoldSpeedKey must fall back to Space on conflict!');
  process.exit(1);
}
if (sk.resolveSafeHoldSpeedKey('x', ['h', 'j']) !== 'x') {
  console.error('FAIL: resolveSafeHoldSpeedKey must keep a free custom key!');
  process.exit(1);
}
if (
  !sk.isHoldSpeedKeyEvent(' ', 'Space', ' ') ||
  sk.isHoldSpeedKeyEvent('x', 'KeyX', ' ') ||
  !sk.isHoldSpeedKeyEvent('X', 'KeyX', 'x') ||
  sk.isHoldSpeedKeyEvent('x', 'KeyX', 'y')
) {
  console.error('FAIL: isHoldSpeedKeyEvent matched the wrong keys!');
  process.exit(1);
}
if (sk.formatHoldSpeedKey(' ') !== 'SPACE' || sk.formatHoldSpeedKey('x') !== 'X') {
  console.error('FAIL: formatHoldSpeedKey labels are wrong!');
  process.exit(1);
}
console.log('PASS: Hold-speed key sanitize/resolve/match helpers passed.');

// Live content-script check: custom key boosts while held, Space is left native
const holdKeyHtml = `<!DOCTYPE html>
<html><head><title>Physics Wallah - Watch</title></head><body>
<div id="video-player-container"><div class="video-js">
<video id="my-video" class="vjs-tech" src="blob:http://example.com/test"></video>
<div id="interactive-layer-wrapper">
  <div id="player-footer-controls">
    <div class="player-footer">
      <div id="footer-left-section"></div>
      <div id="footer-right-section"></div>
    </div>
  </div>
</div>
</div></div></body></html>`;
const holdDom = new JSDOM(holdKeyHtml, {
  url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
  runScripts: 'dangerously',
});
const hWin = holdDom.window;
const hDoc = hWin.document;
let holdPlayCalls = 0;
hWin.HTMLMediaElement.prototype.play = () => {
  holdPlayCalls++;
  return Promise.resolve();
};
hWin.HTMLMediaElement.prototype.pause = () => {};
let holdOnChangedListener = null;
hWin.chrome = {
  runtime: { id: 'hold-key-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (_keys, cb) =>
        cb({
          extensionEnabled: true,
          preferredSpeed: 1.0,
          holdSpaceSpeedUp: true,
          holdSpaceSpeed: 2.0,
          holdSpeedKey: 'x',
        }),
      set: (_obj, cb) => cb && cb(),
    },
    onChanged: {
      addListener: (fn) => {
        holdOnChangedListener = fn;
      },
    },
  },
};
hWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 100));
const hVideo = hDoc.getElementById('my-video');
const keydown = (key) =>
  hDoc.dispatchEvent(
    new hWin.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  );
const keyup = (key) =>
  hDoc.dispatchEvent(new hWin.KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));

// Custom key: keydown boosts immediately, keyup restores, no play/pause toggle
if (keydown('x') !== false || Math.abs(hVideo.playbackRate - 2.0) > 0.01) {
  console.error(`FAIL: Holding custom key X did not boost to 2.0x (rate=${hVideo.playbackRate})!`);
  process.exit(1);
}
keyup('x');
if (Math.abs(hVideo.playbackRate - 1.0) > 0.01 || holdPlayCalls !== 0) {
  console.error(`FAIL: Releasing custom key X did not restore 1.0x without toggling (rate=${hVideo.playbackRate}, playCalls=${holdPlayCalls})!`);
  process.exit(1);
}

// Space while a custom key is configured: left alone for native play/pause
if (keydown(' ') !== true) {
  console.error('FAIL: Space keydown was intercepted while a custom hold key is configured!');
  process.exit(1);
}
keyup(' ');
if (Math.abs(hVideo.playbackRate - 1.0) > 0.01 || holdPlayCalls !== 0) {
  console.error('FAIL: Space affected playback while custom hold key X is configured!');
  process.exit(1);
}

// Back to Space: tap toggles play/pause, long hold boosts after the 300ms delay
holdOnChangedListener({ holdSpeedKey: { newValue: ' ' } }, 'local');
keydown(' ');
keyup(' ');
if (holdPlayCalls !== 1 || Math.abs(hVideo.playbackRate - 1.0) > 0.01) {
  console.error(`FAIL: Tapping Space did not toggle play/pause (playCalls=${holdPlayCalls}, rate=${hVideo.playbackRate})!`);
  process.exit(1);
}
keydown(' ');
await new Promise((resolve) => setTimeout(resolve, 350));
if (Math.abs(hVideo.playbackRate - 2.0) > 0.01) {
  console.error(`FAIL: Holding Space did not boost to 2.0x after delay (rate=${hVideo.playbackRate})!`);
  process.exit(1);
}
keyup(' ');
if (Math.abs(hVideo.playbackRate - 1.0) > 0.01 || holdPlayCalls !== 1) {
  console.error('FAIL: Releasing held Space did not restore speed without toggling!');
  process.exit(1);
}

// Remapped again via storage: old key inert, new key boosts at the configured rate
holdOnChangedListener({ holdSpeedKey: { newValue: 'y' }, holdSpaceSpeed: { newValue: 2.5 } }, 'local');
keydown('x');
if (Math.abs(hVideo.playbackRate - 1.0) > 0.01) {
  console.error(`FAIL: Previous hold key X still boosted after remap to Y (rate=${hVideo.playbackRate})!`);
  process.exit(1);
}
keydown('y');
if (Math.abs(hVideo.playbackRate - 2.5) > 0.01) {
  console.error(`FAIL: Holding remapped key Y did not boost to 2.5x (rate=${hVideo.playbackRate})!`);
  process.exit(1);
}
keyup('y');
if (Math.abs(hVideo.playbackRate - 1.0) > 0.01) {
  console.error('FAIL: Releasing remapped key Y did not restore 1.0x!');
  process.exit(1);
}
console.log('PASS: Custom hold key content behavior tests passed.');
holdDom.window.close();

// Popup check: SpeedTab picker saves the custom key, Space, and rejects conflicts
const holdPopupBuild = await esbuild.build({
  stdin: {
    contents: `
      import { h, render } from 'preact';
      import { SpeedTab } from './src/shared/features/settings/SpeedTab';
      import { holdSpaceSpeedUp, holdSpeedKey } from './src/popup/store';
      export { h, render, SpeedTab, holdSpaceSpeedUp, holdSpeedKey };
    `,
    resolveDir: rootDir,
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
  jsx: 'automatic',
  jsxImportSource: 'preact',
  plugins: [cssModuleStubPlugin],
});
const holdPopupDom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
  url: 'https://example.invalid/popup.html',
  runScripts: 'dangerously',
});
const hpWin = holdPopupDom.window;
const hpDoc = hpWin.document;
const hpSets = [];
const prevHpWindow = globalThis.window;
const prevHpDocument = globalThis.document;
const prevHpHTMLElement = globalThis.HTMLElement;
const prevHpHTMLInputElement = globalThis.HTMLInputElement;
const prevHpChrome = globalThis.chrome;
globalThis.window = hpWin;
globalThis.document = hpDoc;
globalThis.HTMLElement = hpWin.HTMLElement;
globalThis.HTMLInputElement = hpWin.HTMLInputElement;
globalThis.chrome = {
  runtime: { id: 'hold-popup-test-id' },
  storage: {
    local: {
      get: (_keys, cb) => cb({}),
      set: (obj, cb) => {
        hpSets.push(obj);
        if (cb) cb();
      },
    },
    onChanged: { addListener: () => {} },
  },
};
try {
  const hpMod = { exports: {} };
  new Function('exports', 'module', holdPopupBuild.outputFiles[0].text)(hpMod.exports, hpMod);
  const { h, render, SpeedTab, holdSpaceSpeedUp: hpOn, holdSpeedKey: hpKey } = hpMod.exports;
  hpOn.value = true;
  hpKey.value = 'x';
  const mount = hpDoc.getElementById('app');
  render(h(SpeedTab, null), mount);
  await new Promise((resolve) => setTimeout(resolve, 20));

  const holdInput = mount.querySelector('input[aria-label="Hold to Speed Up Key"]');
  if (!holdInput) {
    console.error('FAIL: Hold-key picker not rendered in SpeedTab!');
    process.exit(1);
  }
  if (holdInput.value !== 'X' || !(mount.textContent || '').includes('Hold X to Speed Up')) {
    console.error('FAIL: Hold-key picker/label did not reflect custom key X!', {
      value: holdInput.value,
    });
    process.exit(1);
  }

  holdInput.focus();
  holdInput.dispatchEvent(
    new hpWin.KeyboardEvent('keydown', { key: 'q', bubbles: true, cancelable: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (!hpSets.some((s) => s.holdSpeedKey === 'q') || holdInput.value !== 'Q') {
    console.error('FAIL: Picking Q did not save holdSpeedKey=q!', { hpSets, value: holdInput.value });
    process.exit(1);
  }

  holdInput.focus();
  holdInput.dispatchEvent(
    new hpWin.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (!hpSets.some((s) => s.holdSpeedKey === ' ') || holdInput.value !== 'SPACE') {
    console.error("FAIL: Picking Space did not save holdSpeedKey=' '!", {
      hpSets,
      value: holdInput.value,
    });
    process.exit(1);
  }

  holdInput.focus();
  holdInput.dispatchEvent(
    new hpWin.KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (
    hpSets.filter((s) => 'holdSpeedKey' in s).length !== 2 ||
    !(mount.textContent || '').includes('already used by Speed Up')
  ) {
    console.error('FAIL: Conflicting hold key H was not rejected with a notice!', { hpSets });
    process.exit(1);
  }
} finally {
  holdPopupDom.window.close();
  globalThis.window = prevHpWindow;
  globalThis.document = prevHpDocument;
  globalThis.HTMLElement = prevHpHTMLElement;
  globalThis.HTMLInputElement = prevHpHTMLInputElement;
  globalThis.chrome = prevHpChrome;
}
console.log('PASS: SpeedTab hold-key picker tests passed.');

// ============================================================================
// Layer 10: Strict Backup Validation, v1.1.1.2 Upgrade & Sanitization Tests
// ============================================================================
logTest('Verifying strict backup validation, legacy hideSpeed handling, and thin bar bounds...');

const storageBuild = await esbuild.build({
  stdin: {
    contents: `
      export * from './src/shared/storage';
      export { sanitizeThinBarHeight } from './src/shared/colors';
    `,
    resolveDir: rootDir,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
});

const prevStChrome = globalThis.chrome;
globalThis.chrome = {
  runtime: {
    id: 'storage-test-id',
    getManifest: () => ({ version: '1.1.1.3' }),
  },
  storage: {
    local: {
      get: (_keys, cb) => cb({ preferredSpeed: 1.5 }),
      set: (_obj, cb) => cb && cb(),
      remove: (_key, cb) => cb && cb(),
    },
    onChanged: { addListener: () => {} },
  },
};

try {
  const stMod = { exports: {} };
  new Function('exports', 'module', storageBuild.outputFiles[0].text)(stMod.exports, stMod);
  const { validateSettingsString, exportSettings, sanitizeThinBarHeight } = stMod.exports;

  // Dynamic manifest version in exportSettings
  const exported = await exportSettings();
  if (exported.version !== '1.1.1.3') {
    console.error(`FAIL: exportSettings() did not read manifest version dynamically (got ${exported.version})!`);
    process.exit(1);
  }

  // Reject string numbers, string booleans, invalid snapPoints, and conflicting shortcuts
  const badInputs = [
    JSON.stringify({ preferredSpeed: '1.5' }),
    JSON.stringify({ holdSpaceSpeedUp: 'false' }),
    JSON.stringify({ holdSpaceSpeed: 0 }),
    JSON.stringify({ snapPoints: [2.0, 1.5, 2.5, 3.0] }),
    JSON.stringify({ holdSpeedKey: 'c' }), // conflicts with default keyChat: 'c'
  ];
  for (const raw of badInputs) {
    const res = validateSettingsString(raw);
    if (res.valid) {
      console.error(`FAIL: validateSettingsString unexpectedly accepted invalid backup: ${raw}`);
      process.exit(1);
    }
  }

  // Legacy v1.1.1.2 backup containing hideSpeed: true restores cleanly without turning videoSpeedEnabled off
  const legacyRes = validateSettingsString(
    JSON.stringify({ version: '1.1.1.2', settings: { hideSpeed: true, preferredSpeed: 1.7 } }),
  );
  if (
    !legacyRes.valid ||
    legacyRes.settings?.preferredSpeed !== 1.7 ||
    'hideSpeed' in (legacyRes.settings || {}) ||
    'videoSpeedEnabled' in (legacyRes.settings || {})
  ) {
    console.error('FAIL: Legacy v1.1.1.2 backup with hideSpeed did not validate/strip cleanly!', legacyRes);
    process.exit(1);
  }

  // Only hideSpeed alone gives a clear retired-key error
  const onlyLegacyRes = validateSettingsString(JSON.stringify({ hideSpeed: true }));
  if (onlyLegacyRes.valid || !(onlyLegacyRes.error || '').includes('hideSpeed')) {
    console.error('FAIL: Backup with only hideSpeed should explain it was retired!', onlyLegacyRes);
    process.exit(1);
  }

  // sanitizeThinBarHeight rejects null / false / "" back to 3px instead of clamping to 1px
  if (
    sanitizeThinBarHeight(null) !== 3 ||
    sanitizeThinBarHeight(false) !== 3 ||
    sanitizeThinBarHeight('') !== 3 ||
    sanitizeThinBarHeight(6) !== 6
  ) {
    console.error('FAIL: sanitizeThinBarHeight turned blank/false/null into 1px instead of 3px!');
    process.exit(1);
  }
} finally {
  globalThis.chrome = prevStChrome;
}
console.log('PASS: Strict backup validation, legacy hideSpeed, and sanitization tests passed.');

// ============================================================================
// Layer 11: Content Fixes & Idle-When-Disabled Tests
// ============================================================================
logTest('Verifying Finish Time speed, Hold Space cancel, Skip Silence native speed, and idle guards...');

const fixHtml = `<!DOCTYPE html>
<html>
<head><title>Physics Wallah - Watch</title></head>
<body>
  <div id="video-player-container">
    <div class="video-js">
      <video id="my-video" class="vjs-tech" src="blob:http://example.com/test"></video>
      <div id="interactive-layer-wrapper">
        <div id="player-footer-controls">
          <div class="player-footer">
            <div id="footer-left-section"></div>
            <div id="footer-right-section"></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

const fixDom = new JSDOM(fixHtml, {
  url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
  runScripts: 'dangerously',
});
const fxWin = fixDom.window;
const fxDoc = fxWin.document;
fxWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
fxWin.HTMLMediaElement.prototype.pause = () => {};

let audioCtxCreated = 0;
fxWin.AudioContext = function CountingMockAudioContext() {
  audioCtxCreated++;
  return makeMockAudioContext();
};

let fxOnChanged = null;
fxWin.chrome = {
  runtime: { id: 'fix-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (_keys, cb) =>
        cb({
          extensionEnabled: true,
          videoSpeedEnabled: false,
          preferredSpeed: 2.0,
          lectureTimeEnabled: true,
          showFinishTime: true,
          finishTimeFormat: 'full',
          holdSpaceSpeedUp: true,
          holdSpaceSpeed: 2.5,
          holdSpeedKey: ' ',
          skipSilenceEnabled: false,
          skipSilenceActive: false,
          volumeBalancerEnabled: false,
          volumeBoosterEnabled: false,
        }),
      set: (_obj, cb) => cb && cb(),
    },
    onChanged: {
      addListener: (fn) => {
        fxOnChanged = fn;
      },
    },
  },
};

const fxVideo = fxDoc.getElementById('my-video');
Object.defineProperty(fxVideo, 'duration', { value: 3600, configurable: true });
Object.defineProperty(fxVideo, 'currentTime', { value: 0, configurable: true, writable: true });

fxWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 100));

// 1. Clicking when all audio features are OFF must NOT spin up an AudioContext
fxDoc.dispatchEvent(new fxWin.MouseEvent('pointerdown', { bubbles: true }));
if (audioCtxCreated !== 0) {
  console.error(`FAIL: AudioContext created (${audioCtxCreated}) while all audio features were OFF!`);
  process.exit(1);
}

// 2. Finish Time with Video Speed OFF must predict 60m (1.0x), NOT 30m (saved 2.0x)
const finishLeft = fxDoc.querySelector('#pwc-finish-time-badge .pwc-finish-left')?.textContent || '';
if (!finishLeft.includes('1h left')) {
  console.error(`FAIL: Finish Time used disabled 2.0x speed instead of actual 1.0x (got "${finishLeft}")!`);
  process.exit(1);
}

// 3. Toggling holdSpaceSpeedUp OFF during Spacebar's 300ms hold window must NOT lock fast-forward
fxDoc.dispatchEvent(
  new fxWin.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
);
fxOnChanged({ holdSpaceSpeedUp: { newValue: false } }, 'local');
fxDoc.dispatchEvent(
  new fxWin.KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
);
await new Promise((resolve) => setTimeout(resolve, 350));
if (Math.abs(fxVideo.playbackRate - 1.0) > 0.01) {
  console.error(`FAIL: Hold Space locked fast-forward at ${fxVideo.playbackRate}x after toggling off mid-tap!`);
  process.exit(1);
}

// 4. Native PW speed change works when Video Speed is OFF and Skip Silence is ON
fxOnChanged({ skipSilenceEnabled: { newValue: true } }, 'local');
fxOnChanged({ skipSilenceActive: { newValue: true } }, 'local');
await new Promise((resolve) => setTimeout(resolve, 50));
fxVideo.playbackRate = 1.5;
fxVideo.dispatchEvent(new fxWin.Event('ratechange'));
await new Promise((resolve) => setTimeout(resolve, 40));
const finishLeftNative = fxDoc.querySelector('#pwc-finish-time-badge .pwc-finish-left')?.textContent || '';
if (Math.abs(fxVideo.playbackRate - 1.5) > 0.01 || !finishLeftNative.includes('40m left')) {
  console.error('FAIL: PW native 1.5x snapped back or Finish Time failed while Skip Silence was ON!', {
    rate: fxVideo.playbackRate,
    finishLeftNative,
  });
  process.exit(1);
}

fixDom.window.close();
console.log('PASS: Finish Time, Hold Space cancel, Skip Silence native speed, and idle guards passed.');

// ============================================================================
// Layer 12: Volume Scroll Mouse vs Trackpad Detection & Direction Tests
// ============================================================================
logTest('Verifying Volume Scroll scaled mouse sensitivity, direction, and trackpad isolation...');

const volDom = new JSDOM(fixHtml, {
  url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
  runScripts: 'dangerously',
});
const volWin = volDom.window;
const volDoc = volWin.document;
volWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
volWin.HTMLMediaElement.prototype.pause = () => {};

let volOnChanged = null;
volWin.chrome = {
  runtime: { id: 'vol-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (_keys, cb) =>
        cb({
          extensionEnabled: true,
          volumeScrollEnabled: true,
          volumeScrollMouseStep: 12,
          volumeScrollTrackpadStep: 2,
          showVolumeBubble: false,
        }),
      set: (_obj, cb) => cb && cb(),
    },
    onChanged: {
      addListener: (fn) => {
        volOnChanged = fn;
      },
    },
  },
};

const volVideo = volDoc.getElementById('my-video');
volVideo.volume = 0.5;
volVideo.muted = false;

volWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 100));

// 1. Mouse scroll UP at 125% Windows scaling (deltaY = -80) must INCREASE by Mouse Sensy (12%)
volVideo.dispatchEvent(new volWin.WheelEvent('wheel', { deltaY: -80, deltaX: 0, bubbles: true, cancelable: true }));
if (Math.abs(volVideo.volume - 0.62) > 0.001) {
  console.error(`FAIL: Mouse scroll up at 125% scaling gave volume ${volVideo.volume} (expected 0.62)`);
  process.exit(1);
}

// 2. Mouse scroll DOWN at 150% Windows scaling (deltaY = 66.666664) must DECREASE by Mouse Sensy (12%)
volVideo.dispatchEvent(
  new volWin.WheelEvent('wheel', { deltaY: 66.666664, deltaX: 0, bubbles: true, cancelable: true }),
);
if (Math.abs(volVideo.volume - 0.5) > 0.001) {
  console.error(`FAIL: Mouse scroll down at 150% scaling gave volume ${volVideo.volume} (expected 0.50)`);
  process.exit(1);
}

// 3. Changing Mouse Sensy to 18 must apply immediately to scaled mouse wheels (deltaY = -125)
volOnChanged({ volumeScrollMouseStep: { newValue: 18 } }, 'local');
volVideo.dispatchEvent(new volWin.WheelEvent('wheel', { deltaY: -125, deltaX: 0, bubbles: true, cancelable: true }));
if (Math.abs(volVideo.volume - 0.68) > 0.001) {
  console.error(`FAIL: Mouse Sensy update to 18 gave volume ${volVideo.volume} (expected 0.68)`);
  process.exit(1);
}

// 4. Trackpad two-finger swipe UP must stay in trackpad mode even if mid-swipe spike reaches 50
volVideo.dispatchEvent(new volWin.WheelEvent('wheel', { deltaY: 10, deltaX: 0.5, bubbles: true, cancelable: true }));
volVideo.dispatchEvent(new volWin.WheelEvent('wheel', { deltaY: 18, deltaX: 0, bubbles: true, cancelable: true }));
volVideo.dispatchEvent(new volWin.WheelEvent('wheel', { deltaY: 50, deltaX: 0, bubbles: true, cancelable: true }));
if (Math.abs(volVideo.volume - 0.78) > 0.001) {
  console.error(`FAIL: Trackpad swipe up gave volume ${volVideo.volume} (expected 0.78)`);
  process.exit(1);
}

// 5. After idle timeout, mouse scroll DOWN (deltaY = 80) uses Mouse Sensy (18%) again
await new Promise((resolve) => setTimeout(resolve, 180));
volVideo.dispatchEvent(new volWin.WheelEvent('wheel', { deltaY: 80, deltaX: 0, bubbles: true, cancelable: true }));
if (Math.abs(volVideo.volume - 0.6) > 0.001) {
  console.error(`FAIL: Mouse scroll down after trackpad idle gave volume ${volVideo.volume} (expected 0.60)`);
  process.exit(1);
}

volDom.window.close();
console.log('PASS: Volume Scroll scaled mouse sensitivity, direction, and trackpad isolation passed.');

// ============================================================================
// Layer 13: Dashboard DisplayMenu Grouping Dropdown Regression Tests
// ============================================================================
logTest('Verifying Dashboard DisplayMenu grouping selection, auto-close, and Escape order...');

const displayMenuBuild = await esbuild.build({
  stdin: {
    contents: `
      import { h, render } from 'preact';
      import { DisplayMenu } from './src/dashboard/components/DisplayMenu';
      import { currentDisplaySettings, activeView } from './src/dashboard/store';
      export { h, render, DisplayMenu, currentDisplaySettings, activeView };
    `,
    resolveDir: rootDir,
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
  jsx: 'automatic',
  jsxImportSource: 'preact',
  plugins: [cssModuleStubPlugin],
});

const dashDom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
  url: 'https://example.invalid/dashboard.html',
  runScripts: 'dangerously',
});
const dWin = dashDom.window;
const dDoc = dWin.document;

const prevDashWindow = globalThis.window;
const prevDashDocument = globalThis.document;
const prevDashElement = globalThis.Element;
const prevDashNode = globalThis.Node;
const prevDashHTMLElement = globalThis.HTMLElement;
const prevDashChrome = globalThis.chrome;

globalThis.window = dWin;
globalThis.document = dDoc;
globalThis.Element = dWin.Element;
globalThis.Node = dWin.Node;
globalThis.HTMLElement = dWin.HTMLElement;
globalThis.chrome = {
  runtime: { id: 'dash-test-id' },
  storage: {
    local: {
      get: async () => ({}),
      set: async () => {},
    },
    onChanged: { addListener: () => {} },
  },
};

try {
  const dashMod = { exports: {} };
  new Function('exports', 'module', displayMenuBuild.outputFiles[0].text)(dashMod.exports, dashMod);
  const { h, render, DisplayMenu, currentDisplaySettings } = dashMod.exports;

  const mount = dDoc.getElementById('app');
  render(h(DisplayMenu, null), mount);
  await new Promise((resolve) => setTimeout(resolve, 60));

  const openDisplay = async () => {
    const trigger = mount.querySelector('button[aria-label="Display options"]');
    if (!trigger) {
      console.error('FAIL: Display options trigger button not rendered!');
      process.exit(1);
    }
    trigger.click();
    await new Promise((resolve) => setTimeout(resolve, 40));
  };

  const openGrouping = async () => {
    const groupingBtn = mount.querySelector('button[aria-label="Grouping"]');
    if (!groupingBtn) {
      console.error('FAIL: Grouping dropdown trigger not rendered inside DisplayMenu!');
      process.exit(1);
    }
    groupingBtn.click();
    await new Promise((resolve) => setTimeout(resolve, 40));
    const menu = dDoc.querySelector('[data-pwc-dropdown-menu="true"]');
    if (!menu) {
      console.error('FAIL: Grouping SelectDropdown portal menu did not open!');
      process.exit(1);
    }
    return menu;
  };

  // 1. Escape while Grouping dropdown is open closes ONLY the dropdown, keeping Display open
  await openDisplay();
  await openGrouping();
  dDoc.dispatchEvent(new dWin.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 40));
  if (dDoc.querySelector('[data-pwc-dropdown-menu="true"]') || !mount.querySelector('button[aria-label="Grouping"]')) {
    console.error('FAIL: Escape closed DisplayMenu instead of closing only the Grouping dropdown!');
    process.exit(1);
  }

  // 2. Pointerdown + click on "Label" inside portal menu must NOT close DisplayMenu prematurely, must save, and then auto-close DisplayMenu
  let menu = await openGrouping();
  const labelOpt = Array.from(menu.querySelectorAll('[role="option"]')).find((el) =>
    el.textContent?.includes('Label'),
  );
  if (!labelOpt) {
    console.error('FAIL: Label option not found in Grouping menu!');
    process.exit(1);
  }
  labelOpt.dispatchEvent(new dWin.MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  if (!dDoc.querySelector('[data-pwc-dropdown-menu="true"]')) {
    console.error('FAIL: pointerdown on Grouping portal option closed DisplayMenu before click!');
    process.exit(1);
  }
  labelOpt.click();
  await new Promise((resolve) => setTimeout(resolve, 40));
  if (currentDisplaySettings.value.groupBy !== 'label' || mount.querySelector('button[aria-label="Grouping"]')) {
    console.error('FAIL: Selecting Label did not save groupBy="label" and auto-close DisplayMenu!', {
      groupBy: currentDisplaySettings.value.groupBy,
      stillOpen: !!mount.querySelector('button[aria-label="Grouping"]'),
    });
    process.exit(1);
  }

  // 3. Re-open and select "Date": pointerdown + click must save groupBy="date" and auto-close DisplayMenu
  await openDisplay();
  menu = await openGrouping();
  const dateOpt = Array.from(menu.querySelectorAll('[role="option"]')).find((el) =>
    el.textContent?.includes('Date'),
  );
  if (!dateOpt) {
    console.error('FAIL: Date option not found in Grouping menu!');
    process.exit(1);
  }
  dateOpt.dispatchEvent(new dWin.MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  dateOpt.click();
  await new Promise((resolve) => setTimeout(resolve, 40));
  if (currentDisplaySettings.value.groupBy !== 'date' || mount.querySelector('button[aria-label="Grouping"]')) {
    console.error('FAIL: Selecting Date did not save groupBy="date" and auto-close DisplayMenu!', {
      groupBy: currentDisplaySettings.value.groupBy,
      stillOpen: !!mount.querySelector('button[aria-label="Grouping"]'),
    });
    process.exit(1);
  }

  console.log('PASS: Dashboard DisplayMenu grouping selection, auto-close, and Escape order passed.');
  render(null, mount);
  await new Promise((resolve) => setTimeout(resolve, 40));
} finally {
  globalThis.window = prevDashWindow;
  globalThis.document = prevDashDocument;
  globalThis.Element = prevDashElement;
  globalThis.Node = prevDashNode;
  globalThis.HTMLElement = prevDashHTMLElement;
  globalThis.chrome = prevDashChrome;
  dashDom.window.close();
}

// ============================================================================
// Layer 14: Non-Video Page Isolation & Video-Exit Cleanup Regression Checks
// ============================================================================
logTest('Verifying non-video page isolation, promo skip retention, and exit cleanup...');

const nonVideoHtml = `<!DOCTYPE html>
<html>
<head><title>Physics Wallah - Batches</title></head>
<body>
  <div id="batch-page">
    <div class="progress-bar">60%</div>
    <button id="askAiIcon">Ask AI</button>
    <button class="setting-icon">Account Settings</button>
    <video id="promo-vid" src="https://static.pw.live/admin/offer.mp4"></video>
    <button id="promo-close" aria-label="Close advertisement">X</button>
  </div>
</body>
</html>`;

const nvDom = new JSDOM(nonVideoHtml, {
  url: 'https://www.pw.live/study/batches',
  runScripts: 'dangerously',
});
const nvWin = nvDom.window;
const nvDoc = nvWin.document;
nvWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
nvWin.HTMLMediaElement.prototype.pause = () => {};

let nvQuickExitCount = 0;
nvWin.addEventListener('PWC_QUICK_EXIT', () => {
  nvQuickExitCount++;
});

let nvPromoClosed = false;
nvDoc.getElementById('promo-close').addEventListener('click', () => {
  nvPromoClosed = true;
});

const nvStorageSets = [];
nvWin.chrome = {
  runtime: { id: 'nv-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (_keys, cb) =>
        cb({
          extensionEnabled: true,
          autoSkipPromoAds: true,
          blockRecordedPolls: true,
          hideTimeLine: true,
          hideSetting: true,
          hideAskAI: true,
          hideChat: true,
          allowShortcutsWhenHidden: true,
          enableHotkeys: true,
          enableFocusShortcuts: true,
          enableKeyExit: true,
          enableKeyChat: true,
          holdSpaceSpeedUp: true,
          preferredSpeed: 1.5,
        }),
      set: (obj, cb) => {
        nvStorageSets.push(obj);
        if (cb) cb();
      },
    },
    onChanged: { addListener: () => {} },
  },
};

nvWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 100));

if (!nvPromoClosed) {
  console.error('FAIL: Promo Ad Skipper stopped working on non-video batch page!');
  process.exit(1);
}

const leakedClasses = [
  'pwc-hide-timeline',
  'pwc-hide-setting',
  'pwc-hide-ask-ai',
  'pwc-hide-chat',
  'pwc-allow-hidden-shortcuts',
  'pwc-block-recorded-polls',
].filter((c) => nvDoc.documentElement.classList.contains(c));

if (leakedClasses.length > 0) {
  console.error('FAIL: Hiding or poll classes leaked onto non-video batch page:', leakedClasses);
  process.exit(1);
}

for (const keyInit of [
  { key: '>', shiftKey: true },
  { key: 'e' },
  { key: 'c' },
  { key: ' ', code: 'Space' },
]) {
  const evt = new nvWin.KeyboardEvent('keydown', { ...keyInit, bubbles: true, cancelable: true });
  const notPrevented = nvDoc.dispatchEvent(evt);
  if (!notPrevented || evt.defaultPrevented) {
    console.error(`FAIL: Key "${keyInit.key}" was swallowed on non-video batch page!`);
    process.exit(1);
  }
}

if (nvQuickExitCount !== 0 || nvStorageSets.some((s) => 'preferredSpeed' in s)) {
  console.error('FAIL: Shortcut actions fired on non-video batch page!', {
    nvQuickExitCount,
    nvStorageSets,
  });
  process.exit(1);
}

// Now mount a real Video.js player (e.g. test/DPP video solution modal) on the same page
const modal = nvDoc.createElement('div');
modal.id = 'solution-modal';
modal.innerHTML = `
  <div class="video-js">
    <video id="sol-video" class="vjs-tech" src="blob:http://example.com/sol"></video>
    <div class="vjs-control-bar"></div>
  </div>
`;
nvDoc.body.appendChild(modal);
await new Promise((resolve) => setTimeout(resolve, 260));

if (
  !nvDoc.documentElement.classList.contains('pwc-hide-timeline') ||
  !nvDoc.documentElement.classList.contains('pwc-block-recorded-polls') ||
  !nvDoc.getElementById('pwc-controls-tray')
) {
  console.error('FAIL: Video tools did not wake up when a real video player mounted!');
  process.exit(1);
}

// Non-video elements outside the video player box must never be hidden while a video modal is open
if (
  nvDoc.querySelector('#batch-page .progress-bar')?.hasAttribute('data-pwc-hidden') ||
  nvDoc.getElementById('askAiIcon')?.hasAttribute('data-pwc-hidden') ||
  nvDoc.querySelector('#batch-page .setting-icon')?.hasAttribute('data-pwc-hidden')
) {
  console.error('FAIL: Non-video page elements outside the player were hidden while modal was open!');
  process.exit(1);
}

// Remove the video player (closing the modal) and verify instant cleanup
modal.remove();
await new Promise((resolve) => setTimeout(resolve, 260));

const remainingClasses = [
  'pwc-hide-timeline',
  'pwc-hide-setting',
  'pwc-hide-ask-ai',
  'pwc-hide-chat',
  'pwc-allow-hidden-shortcuts',
  'pwc-block-recorded-polls',
].filter((c) => nvDoc.documentElement.classList.contains(c));

if (remainingClasses.length > 0 || nvDoc.getElementById('pwc-controls-tray')) {
  console.error('FAIL: Video classes or tray were not cleaned up after leaving video player!', {
    remainingClasses,
    hasTray: !!nvDoc.getElementById('pwc-controls-tray'),
  });
  process.exit(1);
}

console.log('PASS: Non-video page isolation, promo skip retention, and exit cleanup passed.');
nvDom.window.close();

// ============================================================================
// Layer 15: Dashboard Enhancer Sidebar & Simplified Settings Navigation Tests
// ============================================================================
logTest('Verifying Dashboard Enhancer tab, session sub-tab memory, and simplified Settings...');

const dashAppBuild = await esbuild.build({
  stdin: {
    contents: `
      import { h, render } from 'preact';
      import { App } from './src/dashboard/App';
      import { POPUP_FEATURE_TABS } from './src/shared/features/settings/tabs';
      import {
        activeView,
        activeEnhancerTab,
        isSidebarCollapsed,
        subjects,
        chapters,
      } from './src/dashboard/store';
      export {
        h,
        render,
        App,
        POPUP_FEATURE_TABS,
        activeView,
        activeEnhancerTab,
        isSidebarCollapsed,
        subjects,
        chapters,
      };
    `,
    resolveDir: rootDir,
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
  jsx: 'automatic',
  jsxImportSource: 'preact',
  loader: { '.png': 'dataurl' },
  plugins: [cssModuleStubPlugin],
});

const dAppDom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
  url: 'https://example.invalid/dashboard.html',
  runScripts: 'dangerously',
});
const daWin = dAppDom.window;
const daDoc = daWin.document;

const prevDaWin = globalThis.window;
const prevDaDoc = globalThis.document;
const prevDaEl = globalThis.Element;
const prevDaNode = globalThis.Node;
const prevDaHtmlEl = globalThis.HTMLElement;
const prevDaChrome = globalThis.chrome;
const prevDaLocalStorage = globalThis.localStorage;

globalThis.window = daWin;
globalThis.document = daDoc;
globalThis.Element = daWin.Element;
globalThis.Node = daWin.Node;
globalThis.HTMLElement = daWin.HTMLElement;
globalThis.localStorage = daWin.localStorage;
globalThis.chrome = {
  runtime: { id: 'dash-enhancer-test-id', getURL: (p) => p },
  storage: {
    local: {
      get: (_keys, cb) => {
        const res = { extensionEnabled: true };
        if (typeof cb === 'function') cb(res);
        return Promise.resolve(res);
      },
      set: (_obj, cb) => {
        if (typeof cb === 'function') cb();
        return Promise.resolve();
      },
    },
    onChanged: { addListener: () => {} },
  },
};

try {
  const dAppMod = { exports: {} };
  new Function('exports', 'module', dashAppBuild.outputFiles[0].text)(dAppMod.exports, dAppMod);
  const {
    h,
    render,
    App,
    POPUP_FEATURE_TABS,
    activeView,
    activeEnhancerTab,
    isSidebarCollapsed,
    subjects,
    chapters,
  } = dAppMod.exports;

  const popupTabLabels = POPUP_FEATURE_TABS.map((t) => t.label).join(',');
  if (popupTabLabels !== 'Player,Focus,Media') {
    console.error('FAIL: Expected popup feature tabs to be Player,Focus,Media!', { popupTabLabels });
    process.exit(1);
  }

  const mount = daDoc.getElementById('app');
  render(h(App, null), mount);
  await new Promise((resolve) => setTimeout(resolve, 60));

  // 1. Default view is Today, and Enhancer sits above Today and Tasks in the sidebar
  if (activeView.value.type !== 'today_only' || activeEnhancerTab.value !== 'player') {
    console.error('FAIL: Expected Dashboard to open on Today with Enhancer defaulting to Player!', {
      view: activeView.value,
      tab: activeEnhancerTab.value,
    });
    process.exit(1);
  }
  const sidebarButtons = [...mount.querySelectorAll('aside button')].map((b) =>
    (b.textContent || '').trim(),
  );
  if (
    sidebarButtons[0] !== 'Enhancer' ||
    !sidebarButtons[1]?.includes('Today') ||
    !sidebarButtons[2]?.startsWith('Tasks')
  ) {
    console.error('FAIL: Expected Enhancer -> Today -> Tasks at top of sidebar!', sidebarButtons);
    process.exit(1);
  }

  // 2. Click Enhancer -> opens Player/Focus/Media + master switch, hides Add Task
  mount.querySelectorAll('aside button')[0].click();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const enhancerTabs = [...mount.querySelectorAll('[role="tab"]')].map((t) =>
    (t.textContent || '').trim(),
  );
  if (
    enhancerTabs.join(',') !== 'Player,Focus,Media' ||
    !mount.querySelector('[aria-label="Toggle Enhancer for PW"]') ||
    mount.textContent.includes('Add Task')
  ) {
    console.error('FAIL: Enhancer view did not render expected tabs/switch or leaked Add Task!', {
      enhancerTabs,
    });
    process.exit(1);
  }

  // 3. Switch to Focus (Smart Lecture Tools should no longer live there), navigate away to Tasks, return to Enhancer -> Focus stays active
  mount.querySelectorAll('[role="tab"]')[1].click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  if (mount.querySelector('[aria-label="Smart Lecture Tools"]')) {
    console.error('FAIL: Smart Lecture Tools should have moved out of Focus tab!');
    process.exit(1);
  }
  mount.querySelectorAll('aside button')[1].click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  mount.querySelectorAll('aside button')[0].click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  if (activeEnhancerTab.value !== 'focus') {
    console.error('FAIL: Enhancer did not remember Focus tab within Dashboard session!', {
      tab: activeEnhancerTab.value,
    });
    process.exit(1);
  }

  // 4. Collapse sidebar -> Enhancer keeps aria-label="Enhancer" and clicking a Subject from Enhancer opens its chapter
  mount.querySelector('button[aria-label="Collapse sidebar"]').click();
  await new Promise((resolve) => setTimeout(resolve, 40));
  const collapsedEnhancerBtn = mount.querySelectorAll('aside button')[0];
  if (
    !isSidebarCollapsed.value ||
    collapsedEnhancerBtn?.getAttribute('aria-label') !== 'Enhancer'
  ) {
    console.error('FAIL: Folded sidebar Enhancer button is missing aria-label="Enhancer"!');
    process.exit(1);
  }
  mount.querySelector('button[aria-label="Expand sidebar"]').click();
  await new Promise((resolve) => setTimeout(resolve, 30));
  subjects.value = [{ id: 'sub_1', name: 'Physics', createdAt: 1 }];
  chapters.value = [{ id: 'chap_1', name: 'Kinematics', subjectId: 'sub_1', createdAt: 1 }];
  await new Promise((resolve) => setTimeout(resolve, 30));
  const physicsRow = [...mount.querySelectorAll('aside span')].find(
    (el) => el.textContent === 'Physics',
  );
  physicsRow.click();
  await new Promise((resolve) => setTimeout(resolve, 40));
  if (
    activeView.value.type !== 'chapter' ||
    activeView.value.subjectId !== 'sub_1' ||
    activeView.value.chapterId !== 'chap_1'
  ) {
    console.error('FAIL: Clicking a Subject from Enhancer did not switch to its chapter view!', {
      view: activeView.value,
    });
    process.exit(1);
  }

  // 5. Click Settings -> renders simplified single-page Settings with no tabs or master switch
  const settingsBtn = [...mount.querySelectorAll('aside button')].find((b) =>
    (b.textContent || '').includes('Settings'),
  );
  settingsBtn.click();
  await new Promise((resolve) => setTimeout(resolve, 50));
  if (
    mount.querySelectorAll('[role="tab"]').length !== 0 ||
    mount.querySelector('[aria-label="Toggle Enhancer for PW"]') ||
    !mount.textContent.includes('Appearance') ||
    !mount.textContent.includes('Storage & Data')
  ) {
    console.error('FAIL: Settings view still shows tabs/master switch or lost General cards!');
    process.exit(1);
  }
} finally {
  dAppDom.window.close();
  globalThis.window = prevDaWin;
  globalThis.document = prevDaDoc;
  globalThis.Element = prevDaEl;
  globalThis.Node = prevDaNode;
  globalThis.HTMLElement = prevDaHtmlEl;
  globalThis.chrome = prevDaChrome;
  globalThis.localStorage = prevDaLocalStorage;
}

console.log('PASS: Dashboard Enhancer tab, session sub-tab memory, and simplified Settings passed.');

// ============================================================================
// Layer 16: Playback Safety Guards (#77 / #90)
// ============================================================================
logTest('Verifying DRM try-first audio, worklet reuse, promo check, and quality off-guard...');

const safety16Build = await esbuild.build({
  stdin: {
    contents: `
      export { state } from './src/content/state';
      export { getOrCreateAudioGraph, getAudioGraphFailureReason } from './src/content/modules/audio/audio-graph';
      export { isPromoVideo } from './src/content/modules/distractions/promo-skipper';
    `,
    resolveDir: rootDir,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
});

const s16Dom = new JSDOM(
  `<!DOCTYPE html><html><body>
    <button aria-label="Skip Ad">Skip</button>
    <div class="lecture-wrap"><video id="lec"></video></div>
    <video id="lec2"></video>
    <video id="drmFail"></video>
    <video id="closedFail"></video>
  </body></html>`,
  { url: 'https://www.pw.live/watch/?lecture=1' },
);
const s16Win = s16Dom.window;
const s16Doc = s16Win.document;
const prev16 = {
  window: globalThis.window,
  document: globalThis.document,
  HTMLElement: globalThis.HTMLElement,
  URL: globalThis.URL,
  Blob: globalThis.Blob,
  AudioWorkletNode: globalThis.AudioWorkletNode,
  chrome: globalThis.chrome,
};
let addModuleCalls = 0;
let contextState = 'running';
let throwOnSource = null;
const s16MakeParam = () => ({ value: 0, setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
const s16MakeNode = () => ({ gain: s16MakeParam(), delayTime: s16MakeParam(), threshold: s16MakeParam(), knee: s16MakeParam(), ratio: s16MakeParam(), attack: s16MakeParam(), release: s16MakeParam(), connect() {} });
class S16FakeAudioContext {
  constructor() {
    this.state = contextState;
    this.currentTime = 0;
    this.destination = {};
    this.audioWorklet = {
      addModule: async () => {
        addModuleCalls += 1;
      },
    };
  }
  resume() {
    return Promise.resolve();
  }
  createMediaElementSource(video) {
    if (throwOnSource) throw throwOnSource;
    return { context: this, video, connect() {} };
  }
  createDelay() { return s16MakeNode(); }
  createDynamicsCompressor() { return s16MakeNode(); }
  createGain() { return s16MakeNode(); }
  createAnalyser() { return { fftSize: 256, connect() {} }; }
  addEventListener() {}
  removeEventListener() {}
}
s16Win.AudioContext = S16FakeAudioContext;
globalThis.window = s16Win;
globalThis.document = s16Doc;
globalThis.HTMLElement = s16Win.HTMLElement;
globalThis.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
globalThis.Blob = s16Win.Blob;
globalThis.AudioWorkletNode = class { connect() {} };
globalThis.chrome = { runtime: { id: 'test-16' }, storage: { local: { get: (_k, cb) => cb({}), set: (_v, cb) => cb && cb() }, onChanged: { addListener() {} } } };
try {
  const s16Mod = { exports: {} };
  new Function('exports', 'module', safety16Build.outputFiles[0].text)(s16Mod.exports, s16Mod);
  const { state: s16State, getOrCreateAudioGraph, getAudioGraphFailureReason, isPromoVideo } = s16Mod.exports;
  s16State.extensionEnabled = true;

  // 1. Document-level close button outside video ancestors must NOT mark a lecture as a promo
  const lec = s16Doc.getElementById('lec');
  if (isPromoVideo(lec)) {
    console.error('FAIL: Unrelated page Skip Ad button misclassified lecture as promo!');
    process.exit(1);
  }

  // 2. Video with mediaKeys is tried normally (not blocked upfront) and worklet loads once per AudioContext
  Object.defineProperty(lec, 'mediaKeys', { value: {}, configurable: true });
  const g1 = await getOrCreateAudioGraph(lec);
  const lec2 = s16Doc.getElementById('lec2');
  const g2 = await getOrCreateAudioGraph(lec2);
  if (!g1 || !g2 || getAudioGraphFailureReason(lec) !== null) {
    console.error('FAIL: Audio graph blocked a video with mediaKeys upfront instead of trying first!');
    process.exit(1);
  }
  if (addModuleCalls !== 1) {
    console.error(`FAIL: Expected audioWorklet.addModule once per AudioContext, got ${addModuleCalls}!`);
    process.exit(1);
  }

  // 3. When createMediaElementSource actually rejects on a DRM video, reason is recorded as 'drm'
  const drmFail = s16Doc.getElementById('drmFail');
  Object.defineProperty(drmFail, 'mediaKeys', { value: {}, configurable: true });
  throwOnSource = Object.assign(new Error('Operation is not supported'), { name: 'NotSupportedError' });
  const gFail = await getOrCreateAudioGraph(drmFail);
  if (gFail !== null || getAudioGraphFailureReason(drmFail) !== 'drm') {
    console.error('FAIL: Expected hard failure on DRM video to record reason "drm"!', {
      reason: getAudioGraphFailureReason(drmFail),
    });
    process.exit(1);
  }

  // 4. Rejecting on a closed AudioContext must NOT permanently blacklist the video
  const closedFail = s16Doc.getElementById('closedFail');
  const prevCreate = S16FakeAudioContext.prototype.createMediaElementSource;
  S16FakeAudioContext.prototype.createMediaElementSource = function () {
    this.state = 'closed';
    throw Object.assign(new Error('closed'), { name: 'InvalidStateError' });
  };
  await getOrCreateAudioGraph(closedFail);
  S16FakeAudioContext.prototype.createMediaElementSource = prevCreate;
  if (getAudioGraphFailureReason(closedFail) !== null) {
    console.error('FAIL: Failure on a closed AudioContext permanently blacklisted a healthy video!');
    process.exit(1);
  }
} finally {
  s16Dom.window.close();
  globalThis.window = prev16.window;
  globalThis.document = prev16.document;
  globalThis.HTMLElement = prev16.HTMLElement;
  globalThis.URL = prev16.URL;
  globalThis.Blob = prev16.Blob;
  globalThis.AudioWorkletNode = prev16.AudioWorkletNode;
  globalThis.chrome = prev16.chrome;
}

// 5. engine-bridge.ts must NOT touch player.qualityLevels() when constantVideoQuality is false
const s16BridgeBuild = await esbuild.build({
  entryPoints: [path.join(rootDir, 'src/content/engine-bridge.ts')],
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'iife',
});
let s16QualityLevelsTouched = 0;
const s16BridgeDom = new JSDOM('<!DOCTYPE html><html><body><video></video></body></html>', {
  url: 'https://www.pw.live/watch/?lecture=2',
});
s16BridgeDom.window.videojs = {
  getAllPlayers: () => [{
    qualityLevels: () => {
      s16QualityLevelsTouched += 1;
      return [{ height: 720, enabled: true }];
    },
    on() {},
    addEventListener() {},
  }],
};
new Function('window', 'document', 'localStorage', 'location', 'history', 'navigator', s16BridgeBuild.outputFiles[0].text)(
  s16BridgeDom.window,
  s16BridgeDom.window.document,
  s16BridgeDom.window.localStorage,
  s16BridgeDom.window.location,
  s16BridgeDom.window.history,
  s16BridgeDom.window.navigator,
);
s16BridgeDom.window.dispatchEvent(new s16BridgeDom.window.CustomEvent('PWC_SET_CONSTANT_QUALITY_ENABLED', { detail: { enabled: false } }));
s16BridgeDom.window.close();
if (s16QualityLevelsTouched !== 0) {
  console.error(`FAIL: engine-bridge touched qualityLevels() ${s16QualityLevelsTouched} times with constantVideoQuality OFF!`);
  process.exit(1);
}

console.log('PASS: DRM try-first audio, worklet reuse, promo check, and quality off-guard passed.');

// ============================================================================
// Layer 17: Responsive Sidebar Preference Isolation Regression Check
// ============================================================================
logTest('Verifying resizing/mobile drawer never overwrites saved desktop sidebar preference...');

const s17StoreBuild = await esbuild.build({
  entryPoints: [path.join(rootDir, 'src/dashboard/store.ts')],
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
});

const prev17LocalStorage = globalThis.localStorage;
const s17Map = new Map([['pw_sidebar_collapsed', 'false']]);
const s17Writes = [];
globalThis.localStorage = {
  getItem: (k) => (s17Map.has(k) ? s17Map.get(k) : null),
  setItem: (k, v) => {
    const val = String(v);
    s17Map.set(k, val);
    s17Writes.push([k, val]);
  },
  removeItem: (k) => s17Map.delete(k),
};

try {
  const s17Mod = { exports: {} };
  new Function('exports', 'module', s17StoreBuild.outputFiles[0].text)(s17Mod.exports, s17Mod);
  const {
    isSidebarCollapsed,
    isMobileSidebarOpen,
    syncViewportMode,
    toggleSidebarCollapsed,
    setSidebarCollapsed,
  } = s17Mod.exports;

  // Desktop starts expanded ("false")
  if (isSidebarCollapsed.value !== false) {
    console.error('FAIL: Expected desktop sidebar to start expanded!');
    process.exit(1);
  }

  // Medium auto-collapses without writing localStorage; manual session toggle also skips writes
  syncViewportMode('medium');
  if (isSidebarCollapsed.value !== true || s17Writes.length !== 0) {
    console.error('FAIL: Medium auto-collapse state or storage write incorrect!', {
      collapsed: isSidebarCollapsed.value,
      writes: s17Writes,
    });
    process.exit(1);
  }
  toggleSidebarCollapsed();
  if (isSidebarCollapsed.value !== false || s17Writes.length !== 0) {
    console.error('FAIL: Medium session toggle wrote localStorage or failed to expand!', {
      collapsed: isSidebarCollapsed.value,
      writes: s17Writes,
    });
    process.exit(1);
  }

  // Mobile opens/closes drawer without touching saved desktop preference
  syncViewportMode('mobile');
  if (isMobileSidebarOpen.value !== false || s17Writes.length !== 0) {
    console.error('FAIL: Entering mobile should keep drawer closed without writes!');
    process.exit(1);
  }
  toggleSidebarCollapsed();
  if (isMobileSidebarOpen.value !== true || s17Writes.length !== 0) {
    console.error('FAIL: Mobile toggle should open drawer without writing localStorage!');
    process.exit(1);
  }
  setSidebarCollapsed(true);
  if (isMobileSidebarOpen.value !== false || s17Writes.length !== 0) {
    console.error('FAIL: Mobile setSidebarCollapsed(true) should close drawer without writes!');
    process.exit(1);
  }

  // Back to desktop restores saved expanded state ("false")
  syncViewportMode('desktop');
  if (isSidebarCollapsed.value !== false || s17Map.get('pw_sidebar_collapsed') !== 'false') {
    console.error('FAIL: Returning to desktop did not restore saved expanded state!');
    process.exit(1);
  }

  // Desktop toggle persists "true", and resizing away & back preserves "true"
  toggleSidebarCollapsed();
  if (s17Map.get('pw_sidebar_collapsed') !== 'true') {
    console.error('FAIL: Desktop toggle did not persist collapsed state!');
    process.exit(1);
  }
  syncViewportMode('medium');
  toggleSidebarCollapsed();
  syncViewportMode('mobile');
  toggleSidebarCollapsed();
  syncViewportMode('desktop');
  if (isSidebarCollapsed.value !== true || s17Map.get('pw_sidebar_collapsed') !== 'true') {
    console.error('FAIL: Resizing after desktop collapse lost saved preference!');
    process.exit(1);
  }
} finally {
  globalThis.localStorage = prev17LocalStorage;
}

console.log('PASS: Responsive sidebar preference isolation passed.');

// ============================================================================
// Layer 18: Dashboard Today Tab Filtering, Grouping & Display Isolation
// ============================================================================
logTest('Verifying Dashboard Today tab filtering, grouping, and display settings...');

const prev18LocalStorage = globalThis.localStorage;
const s18Map = new Map();
globalThis.localStorage = {
  getItem: (k) => (s18Map.has(k) ? s18Map.get(k) : null),
  setItem: (k, v) => s18Map.set(k, String(v)),
  removeItem: (k) => s18Map.delete(k),
};

try {
  const s18Mod = { exports: {} };
  new Function('exports', 'module', s17StoreBuild.outputFiles[0].text)(s18Mod.exports, s18Mod);
  const {
    tasks,
    activeView,
    filteredTasks,
    groupedTasks,
    currentDisplaySettings,
    setViewLayout,
    rescheduleTasks,
    collapsedGroups,
    toggleGroupCollapsed,
    getLocalDateStr,
    getLocalTomorrowStr,
    isTaskPendingForToday,
  } = s18Mod.exports;

  const todayStr = getLocalDateStr();
  const tomorrowStr = getLocalTomorrowStr();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = getLocalDateStr(yesterday);

  tasks.value = [
    { id: 't_overdue', title: 'Overdue', completed: false, dueDate: yesterdayStr, tags: [], subjectId: 's1', chapterId: 'c1', createdAt: 1 },
    { id: 't_today', title: 'Today', completed: false, dueDate: todayStr, tags: [], subjectId: 's1', chapterId: 'c1', createdAt: 2 },
    { id: 't_inbox_today', title: 'Inbox Today', completed: false, dueDate: todayStr, tags: [], subjectId: '', chapterId: '', createdAt: 3 },
    { id: 't_tomorrow', title: 'Tomorrow', completed: false, dueDate: tomorrowStr, tags: [], subjectId: 's1', chapterId: 'c1', createdAt: 4 },
    { id: 't_undated', title: 'Undated', completed: false, tags: [], subjectId: 's1', chapterId: 'c1', createdAt: 5 },
    { id: 't_done_future_today', title: 'Done Early Today', completed: true, dueDate: tomorrowStr, completedDate: todayStr, tags: [], subjectId: 's1', chapterId: 'c1', createdAt: 6 },
    { id: 't_done_overdue_today', title: 'Done Overdue Today', completed: true, dueDate: yesterdayStr, completedDate: todayStr, tags: [], subjectId: 's1', chapterId: 'c1', createdAt: 7 },
    { id: 't_done_yesterday', title: 'Done Yesterday', completed: true, dueDate: todayStr, completedDate: yesterdayStr, tags: [], subjectId: 's1', chapterId: 'c1', createdAt: 8 },
  ];

  // Today view includes overdue, due today (incl. inbox), and tasks completed today only
  activeView.value = { type: 'today_only' };
  const todayIds = filteredTasks.value.map((t) => t.id).sort();
  const expectedTodayIds = [
    't_done_future_today',
    't_done_overdue_today',
    't_inbox_today',
    't_overdue',
    't_today',
  ];
  if (todayIds.join(',') !== expectedTodayIds.join(',')) {
    console.error('FAIL: Today tab filtered unexpected tasks!', { todayIds, expectedTodayIds });
    process.exit(1);
  }

  // Badge count matches pending overdue + today tasks only
  const badgeCount = tasks.value.filter((t) => isTaskPendingForToday(t, todayStr)).length;
  if (badgeCount !== 3) {
    console.error('FAIL: Expected Today badge count to be 3!', { badgeCount });
    process.exit(1);
  }

  // Date groups put overdue in __overdue__ and all completed-today tasks in date_<todayStr>
  const groups = groupedTasks.value;
  if (groups.length !== 2 || groups[0].id !== '__overdue__' || groups[1].id !== `date_${todayStr}`) {
    console.error('FAIL: Unexpected Today date groups!', groups.map((g) => g.id));
    process.exit(1);
  }

  // Display settings for Today stay isolated from Tasks
  await setViewLayout('board');
  activeView.value = { type: 'today' };
  if (currentDisplaySettings.value.layout !== 'list') {
    console.error('FAIL: Changing Today layout leaked into Tasks view!', currentDisplaySettings.value);
    process.exit(1);
  }
  if (!filteredTasks.value.some((t) => t.id === 't_tomorrow')) {
    console.error('FAIL: Tasks view lost tomorrow task!');
    process.exit(1);
  }

  // Bulk reschedule moves only specified overdue IDs and ignores empty date strings
  await rescheduleTasks(['t_overdue'], '');
  if (tasks.value.find((t) => t.id === 't_overdue')?.dueDate !== yesterdayStr) {
    console.error('FAIL: rescheduleTasks allowed empty dueDate to wipe date!');
    process.exit(1);
  }
  await rescheduleTasks(['t_overdue'], tomorrowStr);
  if (
    tasks.value.find((t) => t.id === 't_overdue')?.dueDate !== tomorrowStr ||
    tasks.value.find((t) => t.id === 't_today')?.dueDate !== todayStr ||
    tasks.value.find((t) => t.id === 't_undated')?.dueDate !== undefined
  ) {
    console.error('FAIL: rescheduleTasks updated the wrong tasks!');
    process.exit(1);
  }

  // Collapsible groups stay isolated per view and persist cleanly
  activeView.value = { type: 'today_only' };
  await toggleGroupCollapsed('__overdue__');
  if (!collapsedGroups.value.today_only?.includes('__overdue__')) {
    console.error('FAIL: toggleGroupCollapsed did not collapse __overdue__ in today_only!');
    process.exit(1);
  }
  activeView.value = { type: 'today' };
  if (collapsedGroups.value.today?.includes('__overdue__')) {
    console.error('FAIL: Collapsed group leaked from today_only into today!');
    process.exit(1);
  }
  activeView.value = { type: 'today_only' };
  await toggleGroupCollapsed('__overdue__');
  if (collapsedGroups.value.today_only !== undefined) {
    console.error('FAIL: Expanding last collapsed group should clear empty view entry!', collapsedGroups.value);
    process.exit(1);
  }
} finally {
  globalThis.localStorage = prev18LocalStorage;
}

console.log('PASS: Dashboard Today tab filtering, grouping, and display settings passed.');

// ============================================================================
// Layer 19: Dashboard Description Parser, Checklist & Toolbar Helpers
// ============================================================================
logTest('Verifying Dashboard Description parser, checklist toggle, and formatting...');

const s19DescBuild = await esbuild.build({
  entryPoints: [path.join(rootDir, 'src/dashboard/utils/description.ts')],
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
  tsconfig: path.join(rootDir, 'tsconfig.json'),
});

{
  const s19Mod = { exports: {} };
  new Function('exports', 'module', s19DescBuild.outputFiles[0].text)(s19Mod.exports, s19Mod);
  const {
    parseInlineTokens,
    parseDescriptionBlocks,
    getChecklistProgress,
    toggleCheckboxLine,
    handleListEnter,
    applyDescriptionFormat,
  } = s19Mod.exports;

  // Inline tokens: URL beats *, math stays plain, bold/italic parse cleanly
  const inline = parseInlineTokens('See https://a.com/x*y*z, **bold**, *ital*, and 2 * 3 * 4');
  if (
    inline[1].type !== 'link' ||
    inline[1].href !== 'https://a.com/x*y*z' ||
    inline[1].trailing !== ',' ||
    !inline.some((t) => t.type === 'bold' && t.value === 'bold') ||
    !inline.some((t) => t.type === 'italic' && t.value === 'ital') ||
    inline.some((t) => t.type === 'italic' && t.value.includes('3'))
  ) {
    console.error('FAIL: Unexpected inline tokens!', inline);
    process.exit(1);
  }

  // Blocks + checklist progress
  const sample = ['## Plan', '- [x] Q1', '- [ ] Q2', '- note', '1. step one', '', 'plain'].join('\n');
  const blocks = parseDescriptionBlocks(sample);
  const types = blocks.map((b) => b.type).join(',');
  if (types !== 'heading,checkbox,checkbox,bullet,number,empty,paragraph') {
    console.error('FAIL: Unexpected description block types!', types);
    process.exit(1);
  }
  const prog = getChecklistProgress(sample);
  if (!prog || prog.done !== 1 || prog.total !== 2) {
    console.error('FAIL: Unexpected checklist progress!', prog);
    process.exit(1);
  }
  if (getChecklistProgress('plain text only') !== null) {
    console.error('FAIL: Expected null progress when there are no checkboxes!');
    process.exit(1);
  }

  // Toggling checkbox only changes target line
  const toggled = toggleCheckboxLine(sample, 2);
  if (!toggled.includes('- [x] Q2') || !toggled.includes('- [x] Q1') || !toggled.includes('- note')) {
    console.error('FAIL: toggleCheckboxLine modified wrong lines!', toggled);
    process.exit(1);
  }

  // Smart Enter continuation & exit
  const enterNum = handleListEnter('1. first', 8, 8);
  if (!enterNum || enterNum.value !== '1. first\n2. ') {
    console.error('FAIL: handleListEnter did not increment number!', enterNum);
    process.exit(1);
  }
  const enterCb = handleListEnter('- [x] done', 10, 10);
  if (!enterCb || enterCb.value !== '- [x] done\n- [ ] ') {
    console.error('FAIL: handleListEnter did not insert unchecked box!', enterCb);
    process.exit(1);
  }
  const exitList = handleListEnter('- item\n- ', 9, 9);
  if (!exitList || exitList.value !== '- item\n') {
    console.error('FAIL: handleListEnter did not exit empty bullet!', exitList);
    process.exit(1);
  }
  if (handleListEnter('- item', 0, 0) !== null || handleListEnter('2. second', 1, 1) !== null) {
    console.error('FAIL: handleListEnter should ignore cursor inside or before list marker!');
    process.exit(1);
  }

  // Toolbar formatting replaces existing list prefix cleanly and skips blank lines
  const skipBlank = applyDescriptionFormat('- a\n\n- b', 0, 8, 'number');
  if (skipBlank.value !== '1. a\n\n2. b') {
    console.error('FAIL: Numbering turned blank line into list item!', skipBlank);
    process.exit(1);
  }
  const converted = applyDescriptionFormat('- a\n- b', 0, 7, 'checkbox');
  if (converted.value !== '- [ ] a\n- [ ] b') {
    console.error('FAIL: Converting bullets to checkboxes failed!', converted);
    process.exit(1);
  }
  const unwrapped = applyDescriptionFormat(converted.value, 0, converted.value.length, 'checkbox');
  if (unwrapped.value !== 'a\nb') {
    console.error('FAIL: Toggling checkboxes off failed!', unwrapped);
    process.exit(1);
  }
  const bolded = applyDescriptionFormat('hello world', 6, 11, 'bold');
  if (bolded.value !== 'hello **world**') {
    console.error('FAIL: Wrapping bold failed!', bolded);
    process.exit(1);
  }
  const unbolded = applyDescriptionFormat(bolded.value, 8, 13, 'bold');
  if (unbolded.value !== 'hello world') {
    console.error('FAIL: Unwrapping bold failed!', unbolded);
    process.exit(1);
  }
}

console.log('PASS: Dashboard Description parser, checklist toggle, and formatting passed.');

// ============================================================================
// Layer 20: Recorded Poll Auto-Dismiss, Focus Guard & Cancellable Slide Sync
// ============================================================================
logTest('Verifying poll auto-dismiss, focusin blur guard, and cancellable timeline sync...');

{
  const pollHtml = `<!DOCTYPE html>
  <html>
  <head><title>Physics Wallah - Watch</title></head>
  <body>
    <div id="video-player-container">
      <div class="video-js">
        <video id="my-video" class="vjs-tech" src="blob:http://example.com/test"></video>
        <div id="player-footer-controls">
          <div id="footer-right-section">
            <button id="record-poll-icon" aria-label="Poll">Poll</button>
          </div>
        </div>
      </div>
    </div>
  </body>
  </html>`;

  const pDom = new JSDOM(pollHtml, {
    url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
    runScripts: 'dangerously',
  });
  const pWin = pDom.window;
  let scheduledTimers = 0;
  let clearedTimers = 0;
  const origSetTimeout = pWin.setTimeout.bind(pWin);
  const origClearTimeout = pWin.clearTimeout.bind(pWin);
  pWin.setTimeout = (...args) => {
    scheduledTimers += 1;
    return origSetTimeout(...args);
  };
  pWin.clearTimeout = (id) => {
    clearedTimers += 1;
    return origClearTimeout(id);
  };
  pWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
  pWin.HTMLMediaElement.prototype.pause = () => {};
  pWin.chrome = {
    runtime: { id: 'poll-test-id', getURL: (p) => p },
    storage: {
      local: {
        get: (_keys, cb) =>
          cb({
            extensionEnabled: true,
            blockRecordedPolls: true,
            enableSlideViewer: true,
          }),
        set: (_obj, cb) => cb && cb(),
      },
      onChanged: {
        addListener: (fn) => {
          pWin.__pwcOnChanged = fn;
        },
      },
    },
  };

  pWin.eval(contentBundle);
  await new Promise((resolve) => setTimeout(resolve, 60));

  const pollBtn = pWin.document.getElementById('record-poll-icon');
  let closeClicked = 0;
  const drawer = pWin.document.createElement('div');
  drawer.innerHTML =
    '<div data-drawer-heading="true">Poll</div><button type="button" id="close-poll-wrapperIcon" aria-label="Close Poll" data-drawer-close="true">Close</button>';
  pWin.document.body.appendChild(drawer);
  const closeBtn = pWin.document.getElementById('close-poll-wrapperIcon');
  closeBtn.addEventListener('click', () => {
    closeClicked += 1;
  });

  await new Promise((resolve) => setTimeout(resolve, 60));

  if (closeClicked !== 1) {
    console.error(`FAIL: Expected recorded poll close button to be clicked once, got ${closeClicked}!`);
    process.exit(1);
  }

  // Simulate delayed React/HeadlessUI focus restoration back to the poll icon
  pollBtn.focus();
  pollBtn.dispatchEvent(new pWin.FocusEvent('focusin', { bubbles: true }));
  if (pWin.document.activeElement === pollBtn) {
    console.error('FAIL: Delayed focusin restoration on #record-poll-icon was not blurred!');
    process.exit(1);
  }

  // Rapid timeline trigger clicks must cancel prior sync timers instead of stacking
  scheduledTimers = 0;
  clearedTimers = 0;
  const timelineBtn = pWin.document.createElement('div');
  timelineBtn.id = 'timeline-wrapper';
  pWin.document.body.appendChild(timelineBtn);
  timelineBtn.dispatchEvent(new pWin.Event('pointerdown', { bubbles: true }));
  timelineBtn.dispatchEvent(new pWin.Event('pointerdown', { bubbles: true }));
  timelineBtn.dispatchEvent(new pWin.Event('pointerdown', { bubbles: true }));
  if (clearedTimers < 2 || scheduledTimers > 4) {
    console.error('FAIL: Timeline slide sync stacked duplicate timers instead of cancelling!', {
      scheduledTimers,
      clearedTimers,
    });
    process.exit(1);
  }

  if (typeof pWin.__pwcOnChanged === 'function') {
    pWin.__pwcOnChanged({ extensionEnabled: { newValue: false } }, 'local');
  }
  pDom.window.close();
}

console.log('PASS: Poll auto-dismiss, focusin blur guard, and cancellable timeline sync passed.');

// ============================================================================
// Layer 21: Deterministic Repo Guardrails (Timers, Disables, Stale Rule Paths)
// ============================================================================
logTest('Checking timer budgets, eslint-disable ban, vite config types, and rule paths...');

{
  const TIMER_BUDGET_BY_FILE = {
    'src/content/engine-bridge.ts': 3,
    'src/content/index.ts': 1,
    'src/content/modules/audio/skip-silence.ts': 2,
    'src/content/modules/distractions/poll-blocker.ts': 2,
    'src/content/modules/distractions/promo-skipper.ts': 1,
    'src/content/modules/dom/observer.ts': 2,
    'src/content/modules/shortcuts/keyboard.ts': 4,
    'src/content/modules/shortcuts/space-hold.ts': 3,
    'src/content/modules/ui/autohide.ts': 1,
    'src/content/modules/ui/player-banner.ts': 1,
    'src/content/modules/ui/silence-hud.ts': 1,
    'src/content/modules/ui/slide-viewer.ts': 6,
    'src/content/modules/ui/speed-hud.ts': 3,
    'src/content/modules/video/controller.ts': 4,
    'src/content/modules/video/volume-scroll.ts': 1,
    'src/dashboard/components/AddChapterModal.tsx': 1,
    'src/dashboard/components/AddSubjectModal.tsx': 1,
    'src/dashboard/components/AddTaskDialog.tsx': 3,
    'src/dashboard/components/BackupModal.tsx': 1,
    'src/dashboard/components/SettingsView.tsx': 2,
    'src/dashboard/components/TaskItem.tsx': 2,
    'src/popup/components/Footer.tsx': 1,
    'src/popup/features/refresh/RefreshModal.tsx': 1,
    'src/popup/features/review/ReviewModal.tsx': 1,
    'src/shared/components/ConfirmDeleteButton.tsx': 1,
    'src/shared/features/settings/FocusTab.tsx': 1,
    'src/shared/features/settings/SpeedTab.tsx': 3,
  };

  function collectFiles(dir, extRe) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...collectFiles(full, extRe));
      else if (extRe.test(entry.name)) out.push(full);
    }
    return out;
  }

  const srcFiles = collectFiles(path.join(rootDir, 'src'), /\.(ts|tsx|js)$/);
  const timerViolations = [];
  const disableViolations = [];

  for (const fullPath of srcFiles) {
    const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
    const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
    let timerCount = 0;
    let inBlock = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const trim = line.trim();
      if (line.includes('eslint-disable')) {
        disableViolations.push(`${rel}:${i + 1}`);
      }
      if (inBlock) {
        if (trim.includes('*/')) inBlock = false;
        continue;
      }
      if (trim.startsWith('//')) continue;
      if (trim.startsWith('/*')) {
        if (!trim.includes('*/')) inBlock = true;
        continue;
      }
      const codeOnly = line.replace(/\/\/.*$/, '');
      const matches = codeOnly.match(
        /\b(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\s*\(/g,
      );
      if (matches) timerCount += matches.length;
    }
    const allowed = TIMER_BUDGET_BY_FILE[rel] ?? 0;
    if (timerCount > allowed) {
      timerViolations.push(`${rel} has ${timerCount} timers (budget: ${allowed})`);
    }
  }

  if (disableViolations.length > 0) {
    console.error(
      'FAIL: Found eslint-disable comments in src/!\n' +
        'Fix the root cause or update .eslintrc.cjs instead of silencing checks:\n  - ' +
        disableViolations.join('\n  - '),
    );
    process.exit(1);
  }

  if (timerViolations.length > 0) {
    console.error(
      'FAIL: New timer call(s) exceeded TIMER_BUDGET_BY_FILE!\n' +
        'Prefer event listeners or MutationObserver over wait timers to avoid lag and leaks.\n' +
        'If PW genuinely requires a delay, document why and update TIMER_BUDGET_BY_FILE in scripts/test-player-safety.mjs:\n  - ' +
        timerViolations.join('\n  - '),
    );
    process.exit(1);
  }

  const viteConfig = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
  if (/:\s*any\b|\bas\s+any\b/.test(viteConfig)) {
    console.error(
      'FAIL: vite.config.ts contains an explicit "any" type. Define a minimal interface instead.',
    );
    process.exit(1);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const declaredDeps = new Set([
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ]);
  const nodeBuiltins = new Set([
    'fs',
    'path',
    'url',
    'crypto',
    'os',
    'child_process',
    'util',
    'events',
    'stream',
    'http',
    'https',
    'assert',
  ]);
  const importScanFiles = [
    ...collectFiles(path.join(rootDir, 'src'), /\.(ts|tsx|js|mjs)$/),
    ...collectFiles(path.join(rootDir, 'scripts'), /\.(js|mjs)$/),
    path.join(rootDir, 'vite.config.ts'),
  ];
  const undeclaredImports = [];
  for (const fullPath of importScanFiles) {
    const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
    const txt = fs.readFileSync(fullPath, 'utf8');
    for (const match of txt.matchAll(/\bimport\s+(?:[\s\S]*?\s+from\s+)?['"]([^'".][^'"]*)['"]/g)) {
      const raw = match[1];
      if (
        nodeBuiltins.has(raw) ||
        raw.startsWith('node:') ||
        raw.startsWith('@shared/') ||
        raw.startsWith('@popup/') ||
        raw.startsWith('@dashboard/')
      ) {
        continue;
      }
      const pkgName = raw.startsWith('@') ? raw.split('/').slice(0, 2).join('/') : raw.split('/')[0];
      if (!declaredDeps.has(pkgName)) {
        undeclaredImports.push(`${rel} -> ${pkgName}`);
      }
    }
  }
  if (undeclaredImports.length > 0) {
    console.error(
      'FAIL: Found import(s) of packages missing from package.json!\n' +
        'Add them to dependencies or devDependencies so clean installs and CI pass:\n  - ' +
        undeclaredImports.join('\n  - '),
    );
    process.exit(1);
  }

  const rulesDir = path.join(rootDir, '.agents', 'rules');
  if (fs.existsSync(rulesDir)) {
    const staleRefs = [];
    for (const entry of fs.readdirSync(rulesDir)) {
      if (!entry.endsWith('.md')) continue;
      const mdPath = path.join(rulesDir, entry);
      const md = fs.readFileSync(mdPath, 'utf8');
      for (const match of md.matchAll(/`(src\/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|css|json))`/g)) {
        const refPath = match[1];
        if (!fs.existsSync(path.join(rootDir, refPath))) {
          staleRefs.push(`.agents/rules/${entry} -> ${refPath}`);
        }
      }
    }
    if (staleRefs.length > 0) {
      console.error(
        'FAIL: .agents/rules/ references missing source file(s):\n  - ' +
          staleRefs.join('\n  - '),
      );
      process.exit(1);
    }
  }
}

console.log('PASS: Repo guardrails (timers, eslint-disable ban, vite config, declared imports, rule paths) passed.');

console.log('--- All Safety Tests Passed Cleanly! ---\n');
