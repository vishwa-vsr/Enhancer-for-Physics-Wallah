import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import esbuild from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

console.log('--- Running Pre-Build Video Player Safety Tests ---');

// ============================================================================
// Layer 1: Source Code Static Guardrails
// ============================================================================
console.log('[Test 1/2] Checking observer.ts for dangerous watcher patterns...');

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
const pwcFilterIdx = observerCode.indexOf('Skip mutations where only pwc elements were added');
const timelineDrawerIdx = observerCode.indexOf('Always treat timeline drawer mounts');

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
console.log('[Test 2/2] Simulating lecture video playback in JSDOM...');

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

// ============================================================================
// Layer 3: Regression Checks for Timeline/Time Hiding & Speed Wheel Guards
// ============================================================================
console.log('[Test 3/3] Verifying hideTimeLine, hideTimeText, and speed wheel behavior...');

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

// ============================================================================
// Layer 4: Regression Checks for Native PDF Viewer Safety & Scoping
// ============================================================================
console.log('[Test 4/4] Verifying PDF URL allowlist, stale localStorage, double-fetch, and notes-only isolation...');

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
nbWin.fetch = () => {
  underlyingFetchCalls++;
  return Promise.resolve({ ok: true });
};
nbWin.eval(bridgeBuild.outputFiles[0].text);

if (nbWin.localStorage.getItem('pwc_native_pdf_viewer') !== null || navigationCount !== 0) {
  console.error('FAIL: Stale localStorage triggered or was not cleared on startup!');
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

// ============================================================================
// Layer 5: Popup SpeedTab Snap-Point Escape/Enter Regression Checks
// ============================================================================
console.log('[Test 5/5] Verifying SpeedTab snap-point Escape cancellation and single Enter save...');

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
      import { SpeedTab } from './src/popup/features/speed/SpeedTab';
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
} finally {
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
console.log('[Test 6/6] Verifying Volume Booster soft-clipper bypass, delay, and warning...');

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
  globalThis.window = prevAWin;
  globalThis.document = prevADoc;
  globalThis.chrome = prevAChrome;
}

const silenceTabBuild = await esbuild.build({
  stdin: {
    contents: `
      import { h, render } from 'preact';
      import { initStore, volumeBoosterLevel } from './src/popup/store';
      import { SilenceTab } from './src/popup/features/silence/SilenceTab';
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
globalThis.chrome = {
  runtime: { id: 'silence-test-id' },
  storage: {
    local: {
      get: (_keys, cb) => cb({ volumeBoosterEnabled: true, volumeBoosterLevel: 350 }),
      set: (_obj, cb) => {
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
    statusText.includes('Enable Ear Protection above to tame sudden shouting')
  ) {
    console.error('FAIL: SilenceTab high-boost warning missing or still makes misleading Ear Protection promise!', {
      statusText,
    });
    process.exit(1);
  }

  // Dropping below threshold hides the warning immediately
  volumeBoosterLevel.value = 300;
  await new Promise((resolve) => setTimeout(resolve, 20));
  if ((mount.textContent || '').includes('High boost levels may sound harsh')) {
    console.error('FAIL: SilenceTab high-boost warning should hide at 300!');
    process.exit(1);
  }
} finally {
  globalThis.window = prevWindow;
  globalThis.document = prevDocument;
  globalThis.HTMLElement = prevHTMLElement;
  globalThis.HTMLInputElement = prevHTMLInputElement;
  globalThis.chrome = prevChrome;
}

console.log('PASS: Volume Booster bypass, delay, and persistent warning tests passed.');

// ============================================================================
// Layer 7: Persistent Thin Progress Bar (Issue #57) Tests
// ============================================================================
console.log('[Test 7/7] Verifying persistent thin progress bar behavior across hidden modes...');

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

// ============================================================================
// Layer 8: Firefox Android Phone/Tablet Gating & Touch Interaction Tests
// ============================================================================
console.log('[Test 8/8] Verifying phone/tablet gating, touch speed slider, and slide touch pan...');

const deviceBuild = esbuild.buildSync({
  entryPoints: [path.join(rootDir, 'src/shared/device.ts')],
  bundle: true,
  write: false,
  target: 'chrome90',
  format: 'cjs',
});
const deviceMod = { exports: {} };
new Function('exports', 'module', deviceBuild.outputFiles[0].text)(deviceMod.exports, deviceMod);
const { isMobilePhoneViewport } = deviceMod.exports;

const checkUa = (userAgent, innerWidth = 360, innerHeight = 740) =>
  isMobilePhoneViewport({ navigator: { userAgent }, innerWidth, innerHeight });

if (
  !checkUa('Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0', 360, 740) ||
  !checkUa('Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0', 740, 360) ||
  checkUa('Mozilla/5.0 (Android 14; Tablet; rv:142.0) Gecko/142.0 Firefox/142.0', 800, 1280) ||
  checkUa('Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0', 980, 1800) ||
  checkUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0', 500, 700)
) {
  console.error('FAIL: isMobilePhoneViewport misclassified phone, tablet, or desktop mode!');
  process.exit(1);
}

// 1. Phone mode disables keyboard shortcuts, wheel speed/volume, and slide viewer,
//    while speed badge requires 1st tap to expand slider and 2nd tap for text box.
const phoneHtml = `<!DOCTYPE html>
<html>
<body>
  <div id="video-player-container">
    <div class="video-js">
      <video id="my-video" src="blob:http://example.com/test"></video>
      <div id="player-footer-controls">
        <div class="player-footer">
          <div id="footer-right-section"></div>
        </div>
      </div>
    </div>
    <div id="timeline-wrapper">
      <div id="timeline-0" data-slide-id="s0" style="background-image:url('https://example.com/s0.png')">Slide 1</div>
    </div>
  </div>
</body>
</html>`;

const phoneDom = new JSDOM(phoneHtml, {
  url: 'https://www.pw.live/watch/?batchSlug=test',
  runScripts: 'dangerously',
});
const phWin = phoneDom.window;
Object.defineProperty(phWin.navigator, 'userAgent', {
  value: 'Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0',
  configurable: true,
});
phWin.matchMedia = () => ({ matches: true });
phWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
phWin.HTMLMediaElement.prototype.pause = () => {};
phWin.chrome = {
  runtime: { id: 'phone-test-id', getURL: (p) => p, onMessage: { addListener: () => {} } },
  storage: {
    local: {
      get: (_keys, cb) =>
        cb({
          extensionEnabled: true,
          preferredSpeed: 1.0,
          enableHotkeys: true,
          keySpeedUp: 'h',
          speedScrollEnabled: true,
          volumeScrollEnabled: true,
          enableSlideViewer: true,
        }),
      set: (_obj, cb) => cb && cb(),
    },
    onChanged: { addListener: () => {} },
  },
};

phWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 60));

const phDoc = phWin.document;
const phVideo = phDoc.querySelector('video');
phVideo.volume = 0.5;
const phSpeedContainer = phDoc.getElementById('pwc-speed-control');
const phBadge = phSpeedContainer?.querySelector('.pwc-speed-badge');
const phInput = phSpeedContainer?.querySelector('.pwc-speed-badge-input');

if (!phSpeedContainer || !phBadge || !phInput) {
  console.error('FAIL: Speed control missing on phone mode!');
  process.exit(1);
}

// Desktop-only actions must be blocked on phone
phDoc.dispatchEvent(new phWin.KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }));
phSpeedContainer.dispatchEvent(
  new phWin.WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }),
);
phVideo.dispatchEvent(
  new phWin.WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }),
);
if (
  Math.abs(phVideo.playbackRate - 1.0) > 0.01 ||
  Math.abs(phVideo.volume - 0.5) > 0.01 ||
  phDoc.querySelector('.pwc-slide-actions')
) {
  console.error('FAIL: Phone mode did not block desktop-only shortcuts, wheel, or slide viewer!', {
    rate: phVideo.playbackRate,
    volume: phVideo.volume,
    slideActionCount: phDoc.querySelectorAll('.pwc-slide-actions').length,
  });
  process.exit(1);
}

// Touch 1st tap expands slider (not editing); synthetic mouseenter right after touchstart is ignored;
// 2nd tap opens text box; tapping outside closes slider.
phSpeedContainer.dispatchEvent(new phWin.Event('touchstart', { bubbles: true }));
phSpeedContainer.dispatchEvent(new phWin.Event('mouseenter'));
phBadge.dispatchEvent(new phWin.MouseEvent('click', { bubbles: true }));
if (
  !phSpeedContainer.classList.contains('pwc-expanded') ||
  phSpeedContainer.classList.contains('pwc-speed-editing')
) {
  console.error('FAIL: 1st touch tap did not expand slider without opening text box!');
  process.exit(1);
}

phBadge.dispatchEvent(new phWin.MouseEvent('click', { bubbles: true }));
if (!phSpeedContainer.classList.contains('pwc-speed-editing') || phInput.hidden) {
  console.error('FAIL: 2nd touch tap did not open speed text box!');
  process.exit(1);
}

phDoc.body.dispatchEvent(new phWin.Event('touchstart', { bubbles: true }));
if (
  phSpeedContainer.classList.contains('pwc-expanded') ||
  phSpeedContainer.classList.contains('pwc-speed-editing')
) {
  console.error('FAIL: Outside tap did not close touch-expanded speed control!');
  process.exit(1);
}

// 2. Tablet mode enables Slide Viewer and supports 1-finger touch pan when zoomed in
const tabletDom = new JSDOM(phoneHtml, {
  url: 'https://www.pw.live/watch/?batchSlug=test',
  runScripts: 'dangerously',
});
const tabWin = tabletDom.window;
Object.defineProperty(tabWin.navigator, 'userAgent', {
  value: 'Mozilla/5.0 (Android 14; Tablet; rv:142.0) Gecko/142.0 Firefox/142.0',
  configurable: true,
});
tabWin.HTMLMediaElement.prototype.play = () => Promise.resolve();
tabWin.HTMLMediaElement.prototype.pause = () => {};
tabWin.chrome = {
  runtime: { id: 'tablet-test-id', getURL: (p) => p, onMessage: { addListener: () => {} } },
  storage: {
    local: {
      get: (_keys, cb) =>
        cb({
          extensionEnabled: true,
          enableSlideViewer: true,
        }),
      set: (_obj, cb) => cb && cb(),
    },
    onChanged: { addListener: () => {} },
  },
};

tabWin.eval(contentBundle);
await new Promise((resolve) => setTimeout(resolve, 60));

const tabDoc = tabWin.document;
const slideBtn = tabDoc.querySelector('.pwc-slide-actions');
if (!slideBtn) {
  console.error('FAIL: Tablet mode did not inject Slide Viewer button!');
  process.exit(1);
}
slideBtn.dispatchEvent(new tabWin.MouseEvent('click', { bubbles: true }));
const zoomInBtn = tabDoc.querySelector('.pwc-slide-zoom-in-btn');
const imgWrapper = tabDoc.querySelector('.pwc-slide-img-wrapper');
const slideImg = tabDoc.querySelector('.pwc-slide-img');
if (!zoomInBtn || !imgWrapper || !slideImg) {
  console.error('FAIL: Slide Viewer modal did not open on tablet!');
  process.exit(1);
}
zoomInBtn.dispatchEvent(new tabWin.MouseEvent('click', { bubbles: true }));

const mkTouchEvt = (type, clientX, clientY) => {
  const evt = new tabWin.Event(type, { bubbles: true, cancelable: true });
  evt.touches = type === 'touchend' ? [] : [{ clientX, clientY }];
  return evt;
};
imgWrapper.dispatchEvent(mkTouchEvt('touchstart', 100, 100));
tabWin.dispatchEvent(mkTouchEvt('touchmove', 145, 130));
tabWin.dispatchEvent(mkTouchEvt('touchend', 145, 130));

if (!slideImg.style.transform.includes('translate(45px, 30px)')) {
  console.error('FAIL: Tablet Slide Viewer touch drag did not pan zoomed image!', {
    transform: slideImg.style.transform,
  });
  process.exit(1);
}

console.log('PASS: Phone/tablet gating, touch speed slider, and slide touch pan tests passed.');
console.log('--- All Safety Tests Passed Cleanly! ---\n');
