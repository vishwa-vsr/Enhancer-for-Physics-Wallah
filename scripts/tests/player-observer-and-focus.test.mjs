import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createChromeMock,
  createDom,
  getContentBundle,
  loadCjs,
  tick,
  waitFor,
  withJsdomGlobals,
} from './helpers.mjs';

const ALL_HIDE_CLASSES = [
  'pwc-hide-timeline',
  'pwc-hide-setting',
  'pwc-hide-ask-ai',
  'pwc-hide-chat',
  'pwc-allow-hidden-shortcuts',
  'pwc-block-recorded-polls',
];

const FEATURE_HTML = `<!DOCTYPE html>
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
              <span class="vjs-time-divider">/</span>
              <div id="total-time-placeholder"><div class="vjs-duration"><span class="vjs-control-text">Duration </span><span class="vjs-duration-display">44:19</span></div></div>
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

test('observer never watches attributes on documentElement and ignores self-injected pwc- mutations', async () => {
  const { dom } = createDom(FEATURE_HTML);
  const observeCalls = [];

  await withJsdomGlobals(dom, {}, async (win, doc) => {
    const OrigObserver = win.MutationObserver;
    let capturedCallback = null;
    class RecordingObserver extends OrigObserver {
      constructor(cb) {
        super(cb);
        capturedCallback = cb;
      }
      observe(target, options) {
        observeCalls.push({ target, options });
        return super.observe(target, options);
      }
    }
    win.MutationObserver = RecordingObserver;
    globalThis.MutationObserver = RecordingObserver;

    const mock = createChromeMock({ extensionEnabled: true });
    globalThis.chrome = mock.chrome;

    const { startDomObserver, stopDomObserver } = loadCjs('src/content/modules/dom/observer.ts');
    startDomObserver();
    try {
      const dangerous = observeCalls.find(
        (c) => c.target === doc.documentElement && c.options?.attributes === true,
      );
      assert.equal(
        dangerous,
        undefined,
        'observer.ts must never watch attributes: true on document.documentElement',
      );
      assert.ok(capturedCallback, 'startDomObserver should register a MutationObserver callback');

      let scheduled150 = 0;
      const origSetTimeout = globalThis.setTimeout;
      globalThis.setTimeout = function (fn, delay, ...rest) {
        if (typeof fn === 'function' && delay === 150) scheduled150 += 1;
        return origSetTimeout.call(this, fn, delay, ...rest);
      };
      try {
        const wrapper = doc.createElement('div');
        wrapper.id = 'timeline-wrapper';
        doc.body.appendChild(wrapper);

        const selfInjected = doc.createElement('span');
        selfInjected.className = 'pwc-slide-badge';
        capturedCallback([
          {
            type: 'childList',
            target: wrapper,
            addedNodes: [selfInjected],
            removedNodes: [],
          },
        ]);
        assert.equal(scheduled150, 0, 'Self-injected pwc- nodes inside #timeline-wrapper must be ignored');
      } finally {
        globalThis.setTimeout = origSetTimeout;
      }
    } finally {
      stopDomObserver();
    }
  });
});

test('every DEFAULT_HIDE_SETTINGS key is requested by safeGetSettings()', () => {
  const { HIDE_SETTING_KEYS } = loadCjs('src/shared/types.ts');
  const { safeGetSettings } = loadCjs('src/content/state.ts');
  const mock = createChromeMock();
  const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', { value: mock.chrome, writable: true, configurable: true });
  try {
    safeGetSettings(() => {});
  } finally {
    if (prevDesc) Object.defineProperty(globalThis, 'chrome', prevDesc);
    else delete globalThis.chrome;
  }
  const requested = new Set(mock.requestedKeys);
  const missing = HIDE_SETTING_KEYS.filter((k) => !requested.has(k));
  assert.deepEqual(missing, [], `DEFAULT_HIDE_SETTINGS keys missing from safeGetSettings(): ${missing.join(', ')}`);
});

test('live player simulation stays calm under events and childList mutations', async () => {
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
              <div id="footer-right-section"><button title="Add note">Note</button></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
  </html>`;

  const { dom } = createDom(html, {
    url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
    runScripts: true,
  });
  try {
    const win = dom.window;
    const mock = createChromeMock({
      extensionEnabled: true,
      enableSlideViewer: true,
      autoHideControls: true,
    });
    win.chrome = mock.chrome;

    let scheduledMonitorCount = 0;
    const origSetTimeout = win.setTimeout;
    win.setTimeout = function (fn, delay) {
      if (typeof fn === 'function' && delay === 150) scheduledMonitorCount += 1;
      return origSetTimeout.apply(this, arguments);
    };

    win.eval(getContentBundle());

    const video = win.document.querySelector('video');
    const rightSection = win.document.getElementById('footer-right-section');
    video.dispatchEvent(new win.Event('loadstart'));
    video.dispatchEvent(new win.Event('play'));
    video.dispatchEvent(new win.Event('timeupdate'));
    const extraBtn = win.document.createElement('button');
    extraBtn.textContent = 'Quality';
    rightSection.appendChild(extraBtn);

    await tick(260);
    assert.ok(
      scheduledMonitorCount <= 5,
      `Expected calm monitor activity (<= 5 cycles), got ${scheduledMonitorCount}`,
    );
  } finally {
    dom.window.close();
  }
});

test('hideTimeLine, timeDisplayMode native time hiding, speed wheel guards, quality off-guard, and slider pointercancel', async () => {
  const { dom } = createDom(FEATURE_HTML, {
    url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
    runScripts: true,
  });
  try {
    const win = dom.window;
    const doc = win.document;
    const dispatchedBridgeEvents = [];
    for (const evtName of ['PWC_SET_CONSTANT_QUALITY_ENABLED', 'PWC_SET_QUALITY']) {
      win.addEventListener(evtName, (e) => {
        dispatchedBridgeEvents.push({ type: evtName, detail: e.detail });
      });
    }

    const mock = createChromeMock({
      extensionEnabled: true,
      preferredSpeed: 1.0,
      speedScrollEnabled: true,
      hideTimeLine: true,
      timeDisplayMode: 'simple',
    });
    win.chrome = mock.chrome;

    win.eval(getContentBundle());
    await waitFor(() => doc.getElementById('pwc-speed-control'), {
      message: '#pwc-speed-control was not injected',
    });

    assert.ok(mock.requestedKeys.includes('hideTimeLine'), 'safeGetSettings missed hideTimeLine');
    assert.ok(mock.requestedKeys.includes('timeDisplayMode'), 'safeGetSettings missed timeDisplayMode');
    assert.equal(mock.requestedKeys.includes('hideTimeText'), true, 'safeGetSettings should include legacy keys for migration');

    const progressEl = doc.getElementById('progress-control');
    const curTimeEl = doc.getElementById('current-time-placeholder');
    const totTimeEl = doc.getElementById('total-time-placeholder');
    const dividerEl = doc.querySelector('.vjs-time-divider');
    const speedContainer = doc.getElementById('pwc-speed-control');
    const fVideo = doc.querySelector('video');

    assert.ok(doc.documentElement.classList.contains('pwc-hide-timeline'));
    assert.equal(progressEl.style.display, 'none');
    assert.ok(doc.documentElement.classList.contains('pwc-hide-timetext'));
    assert.equal(curTimeEl.style.display, 'none');
    assert.equal(totTimeEl.style.display, 'none');
    assert.equal(dividerEl.style.display, 'none', 'Standalone "/" divider should also be hidden');

    // Bottom-right tray must never contain #pwc-finish-time-badge
    const tray = doc.getElementById('pwc-controls-tray');
    assert.ok(tray);
    assert.equal(tray.querySelector('#pwc-finish-time-badge'), null);

    // Switching timeDisplayMode to 'default' restores native time while hideTimeLine stays true
    mock.emitChange({ timeDisplayMode: 'default' });
    await waitFor(() => !doc.documentElement.classList.contains('pwc-hide-timetext'), {
      message: 'pwc-hide-timetext did not clear for default mode',
    });
    assert.ok(doc.documentElement.classList.contains('pwc-hide-timeline'));
    assert.equal(progressEl.style.display, 'none');
    assert.notEqual(curTimeEl.style.display, 'none');
    assert.notEqual(totTimeEl.style.display, 'none');
    assert.equal(doc.getElementById('pwc-finish-time-badge'), null);

    // Switching hideTimeLine off restores progress bar
    mock.emitChange({ hideTimeLine: false });
    await waitFor(() => !doc.documentElement.classList.contains('pwc-hide-timeline'), {
      message: 'pwc-hide-timeline did not clear when toggled off',
    });
    assert.notEqual(progressEl.style.display, 'none');
    assert.notEqual(curTimeEl.style.display, 'none');

    // Wheel guards: horizontal, Ctrl, Alt, Meta must not adjust speed
    const wheel = (init) =>
      speedContainer.dispatchEvent(new win.WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }));
    for (const ignored of [
      { deltaX: 120, deltaY: 0 },
      { deltaY: -120, ctrlKey: true },
      { deltaY: -120, altKey: true },
      { deltaY: -120, metaKey: true },
    ]) {
      wheel(ignored);
      assert.equal(fVideo.playbackRate, 1.0, `Ignored wheel changed speed: ${JSON.stringify(ignored)}`);
    }

    wheel({ deltaY: -120 });
    assert.ok(Math.abs(fVideo.playbackRate - 1.1) < 0.01);
    wheel({ deltaY: 120 });
    assert.ok(Math.abs(fVideo.playbackRate - 1.0) < 0.01);

    // Trackpad micro-scroll accumulates before stepping
    wheel({ deltaY: -10 });
    assert.ok(Math.abs(fVideo.playbackRate - 1.0) < 0.01);
    wheel({ deltaY: -20 });
    assert.ok(Math.abs(fVideo.playbackRate - 1.1) < 0.01);

    // Extension OFF keeps constantVideoQuality asleep; turning ON re-syncs
    mock.emitChange({ extensionEnabled: false });
    dispatchedBridgeEvents.length = 0;
    mock.emitChange({ constantVideoQuality: true, preferredQuality: '480p' });
    assert.equal(
      dispatchedBridgeEvents.some(
        (e) =>
          (e.type === 'PWC_SET_CONSTANT_QUALITY_ENABLED' && e.detail?.enabled === true) ||
          e.type === 'PWC_SET_QUALITY',
      ),
      false,
      'Constant quality activated while extensionEnabled was false',
    );
    mock.emitChange({ extensionEnabled: true });
    assert.ok(
      dispatchedBridgeEvents.some((e) => e.type === 'PWC_SET_CONSTANT_QUALITY_ENABLED' && e.detail?.enabled === true),
    );
    assert.ok(
      dispatchedBridgeEvents.some((e) => e.type === 'PWC_SET_QUALITY' && e.detail?.quality === '480p'),
    );

    // Slider pointercancel recovery tested separately for pointerdown and mousedown
    // Default snap points are [1.0, 1.5, 2.0, 2.5]: 1.8x sits 3/5 into [1.5, 2.0] => Math.round((1/3 + (3/5)*(1/3))*1000) = 533
    const expectedSlider18 = String(Math.round(((1 + (1.8 - 1.5) / 0.5) / 3) * 1000));
    const fSlider = speedContainer.querySelector('.pwc-speed-slider');
    assert.ok(fSlider, '.pwc-speed-slider missing inside #pwc-speed-control');
    for (const startEvt of ['pointerdown', 'mousedown']) {
      mock.emitChange({ preferredSpeed: 1.0 });
      fSlider.dispatchEvent(new win.Event(startEvt, { bubbles: true }));
      fSlider.value = '500';
      mock.emitChange({ preferredSpeed: 1.8 });
      assert.equal(fSlider.value, '500', `${startEvt}: active drag was overwritten mid-drag`);
      win.dispatchEvent(new win.Event('pointercancel'));
      assert.equal(fSlider.value, expectedSlider18, `${startEvt}: pointercancel did not unlock slider`);
    }
  } finally {
    dom.window.close();
  }
});

test('persistent thin progress bar handles native fade, !hidden, autohide, fullscreen, and custom style', async () => {
  const html = `<!DOCTYPE html>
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
                <div id="footer-right-section"><button id="setting-icon">Settings</button></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
  </html>`;

  const { dom } = createDom(html, {
    url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
    runScripts: true,
  });
  try {
    const win = dom.window;
    const doc = win.document;
    const mock = createChromeMock({
      extensionEnabled: true,
      autoHideControls: false,
      hideTimeLine: true,
      thinProgressBar: false,
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());
    await tick(30);

    assert.ok(mock.requestedKeys.includes('thinProgressBar'));
    assert.equal(doc.getElementById('pwc-thin-progress-bar'), null);

    const video = doc.getElementById('my-video');
    Object.defineProperty(video, 'duration', { value: 200, configurable: true });
    Object.defineProperty(video, 'currentTime', { value: 50, configurable: true, writable: true });
    Object.defineProperty(video, 'buffered', {
      value: { length: 1, start: () => 0, end: () => 120 },
      configurable: true,
    });

    const container = doc.getElementById('video-player-container');
    const footer = doc.getElementById('player-footer-controls');
    const fsWrapper = doc.getElementById('fullscreen-outer-wrapper');

    mock.emitChange({ thinProgressBar: true });
    const thinBar = await waitFor(() => doc.getElementById('pwc-thin-progress-bar'), {
      message: '#pwc-thin-progress-bar was not mounted',
    });
    assert.equal(thinBar.parentElement, container);
    assert.equal(thinBar.classList.contains('pwc-thin-progress-visible'), false);

    // Base opacity-0 alongside opacity-100 stays hidden
    footer.className = 'mt-auto opacity-0 opacity-100';
    await tick(20);
    assert.equal(thinBar.classList.contains('pwc-thin-progress-visible'), false);

    // Native fade (opacity-0 without opacity-100) reveals bar with accurate ratios
    footer.className = 'mt-auto opacity-0 pointer-events-none';
    await waitFor(() => thinBar.classList.contains('pwc-thin-progress-visible'), {
      message: 'Thin progress bar did not appear on native fade',
    });
    const fillEl = thinBar.querySelector('.pwc-thin-progress-fill');
    const bufEl = thinBar.querySelector('.pwc-thin-progress-buffered');
    assert.equal(fillEl.style.transform, 'scaleX(0.25)');
    assert.equal(bufEl.style.transform, 'scaleX(0.6)');

    // Waking controls hides bar; !hidden reveals it; clearing hides it
    footer.className = 'mt-auto opacity-0 opacity-100';
    await waitFor(() => !thinBar.classList.contains('pwc-thin-progress-visible'));
    footer.classList.add('!hidden');
    await waitFor(() => thinBar.classList.contains('pwc-thin-progress-visible'));
    footer.className = '';
    await waitFor(() => !thinBar.classList.contains('pwc-thin-progress-visible'));

    // Always Keep Visible toggle
    mock.emitChange({ thinProgressBarAlwaysVisible: true });
    await waitFor(() => thinBar.classList.contains('pwc-thin-progress-visible'));
    mock.emitChange({ thinProgressBarAlwaysVisible: false });
    await waitFor(() => !thinBar.classList.contains('pwc-thin-progress-visible'));

    // With extension autoHideControls ON and pwc-autohide-inactive absent, native opacity-0 stays ignored
    footer.className = 'mt-auto opacity-0 pointer-events-none';
    mock.emitChange({ autoHideControls: true });
    await tick(20);
    assert.equal(thinBar.classList.contains('pwc-thin-progress-visible'), false);
    footer.className = '';

    // Instant Hide (.pwc-collapsed-state) + timeupdate
    container.classList.add('pwc-collapsed-state');
    video.currentTime = 100;
    video.dispatchEvent(new win.Event('timeupdate'));
    assert.ok(thinBar.classList.contains('pwc-thin-progress-visible'));
    assert.equal(fillEl.style.transform, 'scaleX(0.5)');

    // Fullscreen ancestor + custom height/color
    Object.defineProperty(doc, 'fullscreenElement', { value: fsWrapper, configurable: true });
    container.classList.remove('pwc-collapsed-state');
    container.classList.add('pwc-autohide-inactive');
    mock.emitChange({ thinProgressBarHeight: 5, thinProgressBarColor: '#ef4444' });
    doc.dispatchEvent(new win.Event('fullscreenchange'));
    assert.equal(thinBar.parentElement, container);
    assert.ok(thinBar.classList.contains('pwc-thin-progress-visible'));
    assert.equal(thinBar.style.height, '5px');
    assert.ok(fillEl.style.background.includes('239, 68, 68') || fillEl.style.background === '#ef4444');

    // Turning off removes the bar completely
    Object.defineProperty(doc, 'fullscreenElement', { value: null, configurable: true });
    mock.emitChange({ thinProgressBar: false });
    await waitFor(() => doc.getElementById('pwc-thin-progress-bar') === null);
  } finally {
    dom.window.close();
  }
});

test('non-video pages stay isolated while keeping promo skipper active, then wake and clean up on video modal', async () => {
  const html = `<!DOCTYPE html>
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

  const { dom } = createDom(html, { url: 'https://www.pw.live/study/batches', runScripts: true });
  try {
    const win = dom.window;
    const doc = win.document;
    let quickExitCount = 0;
    win.addEventListener('PWC_QUICK_EXIT', () => { quickExitCount += 1; });
    let promoClosed = false;
    doc.getElementById('promo-close').addEventListener('click', () => { promoClosed = true; });

    const mock = createChromeMock({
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
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());

    await waitFor(() => promoClosed, { message: 'Promo Ad Skipper did not close promo on batch page' });
    const promoVid = doc.getElementById('promo-vid');
    assert.equal(promoVid.muted, true, 'Promo video should be muted');
    assert.equal(promoVid.playbackRate, 16, 'Promo video should be fast-forwarded to 16x');

    for (const cls of ALL_HIDE_CLASSES) {
      assert.equal(doc.documentElement.classList.contains(cls), false, `Class ${cls} leaked onto batch page`);
    }

    for (const keyInit of [
      { key: '>', shiftKey: true },
      { key: 'e' },
      { key: 'c' },
      { key: ' ', code: 'Space' },
    ]) {
      const evt = new win.KeyboardEvent('keydown', { ...keyInit, bubbles: true, cancelable: true });
      const notPrevented = doc.dispatchEvent(evt);
      assert.ok(notPrevented && !evt.defaultPrevented, `Key "${keyInit.key}" swallowed on batch page`);
    }
    assert.equal(quickExitCount, 0);
    assert.equal(mock.sets.some((s) => 'preferredSpeed' in s), false);

    // Mount a real Video.js modal -> all 6 classes and tray activate, batch page stays untouched
    const modal = doc.createElement('div');
    modal.id = 'solution-modal';
    modal.innerHTML = `
      <div class="video-js">
        <video id="sol-video" class="vjs-tech" src="blob:http://example.com/sol"></video>
        <div class="vjs-control-bar"></div>
      </div>
    `;
    doc.body.appendChild(modal);
    await waitFor(() => doc.getElementById('pwc-controls-tray'), {
      message: 'Video tools did not wake up when a real video modal mounted',
    });
    for (const cls of ALL_HIDE_CLASSES) {
      assert.ok(doc.documentElement.classList.contains(cls), `Expected ${cls} to turn on when modal opened`);
    }
    assert.equal(doc.querySelector('#batch-page .progress-bar').hasAttribute('data-pwc-hidden'), false);
    assert.equal(doc.getElementById('askAiIcon').hasAttribute('data-pwc-hidden'), false);
    assert.equal(doc.querySelector('#batch-page .setting-icon').hasAttribute('data-pwc-hidden'), false);

    // Closing modal cleans up all classes and tray
    modal.remove();
    await waitFor(
      () =>
        !doc.getElementById('pwc-controls-tray') &&
        ALL_HIDE_CLASSES.every((cls) => !doc.documentElement.classList.contains(cls)),
      { message: 'Video tray or hide classes leaked after removing modal' },
    );
  } finally {
    dom.window.close();
  }
});

test('recorded poll auto-dismiss, focusin blur guard, and cancellable 200ms slide sync', async () => {
  const html = `<!DOCTYPE html>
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

  const { dom } = createDom(html, {
    url: 'https://www.pw.live/watch/?batchSlug=test-batch&batchSubjectId=test-subject',
    runScripts: true,
  });
  try {
    const win = dom.window;
    const doc = win.document;

    let scheduled200 = 0;
    let cleared200 = 0;
    const timerDelays = new Map();
    const origSetTimeout = win.setTimeout.bind(win);
    const origClearTimeout = win.clearTimeout.bind(win);
    win.setTimeout = (fn, delay, ...rest) => {
      const id = origSetTimeout(fn, delay, ...rest);
      if (delay === 200) {
        scheduled200 += 1;
        timerDelays.set(id, delay);
      }
      return id;
    };
    win.clearTimeout = (id) => {
      if (timerDelays.get(id) === 200) {
        cleared200 += 1;
        timerDelays.delete(id);
      }
      return origClearTimeout(id);
    };

    const mock = createChromeMock({
      extensionEnabled: true,
      blockRecordedPolls: true,
      enableSlideViewer: true,
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());
    await waitFor(() => doc.getElementById('record-poll-icon'));

    const pollBtn = doc.getElementById('record-poll-icon');
    // Verify pollBtn is focusable BEFORE auto-dismiss activates the blur guard
    pollBtn.focus();
    assert.equal(doc.activeElement, pollBtn, 'Expected poll button to accept focus initially');
    pollBtn.blur();

    let closeClicked = 0;
    const drawer = doc.createElement('div');
    drawer.innerHTML =
      '<div data-drawer-heading="true">Poll</div><button type="button" id="close-poll-wrapperIcon" aria-label="Close Poll" data-drawer-close="true">Close</button>';
    doc.body.appendChild(drawer);
    doc.getElementById('close-poll-wrapperIcon').addEventListener('click', () => { closeClicked += 1; });

    await waitFor(() => closeClicked === 1, {
      message: 'Recorded poll close button was not clicked once',
    });

    // JSDOM pollBtn.focus() already fires focusin once synchronously; guard runs in capture phase
    pollBtn.focus();
    assert.notEqual(doc.activeElement, pollBtn, 'Focus restoration on #record-poll-icon was not blurred');

    // Rapid timeline trigger clicks must cancel prior 200ms sync timers instead of stacking
    scheduled200 = 0;
    cleared200 = 0;
    const timelineBtn = doc.createElement('div');
    timelineBtn.id = 'timeline-wrapper';
    doc.body.appendChild(timelineBtn);
    timelineBtn.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    timelineBtn.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    timelineBtn.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    assert.equal(scheduled200, 3, 'Expected 3 timeline sync timers scheduled');
    assert.equal(cleared200, 2, 'Expected first 2 timeline sync timers to be cancelled');

    mock.emitChange({ extensionEnabled: false });
  } finally {
    dom.window.close();
  }
});

test('bottom-left hide toggles hide/restore controls including volume booster while keeping shortcuts and scroll working', async () => {
  const html = `<!DOCTYPE html>
  <html>
  <head><title>Physics Wallah - Watch</title></head>
  <body>
    <div id="video-player-container">
      <div class="video-js">
        <video id="my-video" class="vjs-tech" src="blob:http://example.com/test"></video>
        <div id="interactive-layer-wrapper">
          <div id="player-footer-controls">
            <div class="player-footer">
              <div id="footer-left-section" class="flex-1 space-x-1 sm:space-x-3 flex pl-[8px]">
                <button type="button" id="play-pause-action" aria-label="Play"></button>
                <button type="button" id="time_backward_button" aria-label="Seek back 10 seconds"></button>
                <button type="button" id="time_forward_button" aria-label="Seek forward 10 seconds"></button>
                <div id="volume-btn-icon" class="flex items-center pwc-volume-boost-active">
                  <button type="button" aria-label="Mute"></button>
                  <input type="range" aria-label="Volume" value="50" />
                  <div id="pwc-vb-control" class="pwc-vb-control"></div>
                </div>
              </div>
              <div id="footer-right-section">
                <button id="setting-icon">Settings</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
  </html>`;

  const { dom } = createDom(html, {
    url: 'https://www.pw.live/watch/?batchSlug=test&scheduleId=test',
    runScripts: true,
  });
  try {
    const win = dom.window;
    const doc = win.document;
    const video = doc.getElementById('my-video');
    video.volume = 0.5;
    video.muted = false;
    let playPauseClicks = 0;
    doc.getElementById('play-pause-action').addEventListener('click', () => {
      playPauseClicks += 1;
    });

    const mock = createChromeMock({
      extensionEnabled: true,
      volumeScrollEnabled: true,
      volumeScrollMouseStep: 10,
      volumeBoosterEnabled: true,
      hidePlayPause: true,
      hideRewind: true,
      hideForward: true,
      hideVolume: true,
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());

    await waitFor(
      () =>
        doc.documentElement.classList.contains('pwc-hide-play-pause') &&
        doc.documentElement.classList.contains('pwc-hide-rewind') &&
        doc.documentElement.classList.contains('pwc-hide-forward') &&
        doc.documentElement.classList.contains('pwc-hide-volume'),
      { message: 'Expected all 4 left-bar hide classes to apply on video page' },
    );

    const ids = ['play-pause-action', 'time_backward_button', 'time_forward_button', 'volume-btn-icon'];
    for (const id of ids) {
      const el = doc.getElementById(id);
      assert.equal(el.getAttribute('data-pwc-hidden'), 'true', `Expected #${id} to be hidden`);
      assert.equal(el.style.getPropertyValue('display'), 'none', `Expected #${id} inline display none`);
    }

    // Play/Pause hidden button remains clickable programmatically (used by Space/shortcut handler)
    doc.getElementById('play-pause-action').click();
    assert.equal(playPauseClicks, 1);

    // Wheel scrolling on the video still adjusts volume while Volume icon & boost slider are hidden
    video.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
    assert.ok(video.volume > 0.5, `Expected wheel up to raise volume above 0.5, got ${video.volume}`);

    // Turning all 4 OFF clears classes and restores elements cleanly
    mock.emitChange({
      hidePlayPause: false,
      hideRewind: false,
      hideForward: false,
      hideVolume: false,
    });
    await waitFor(
      () =>
        !doc.documentElement.classList.contains('pwc-hide-play-pause') &&
        !doc.documentElement.classList.contains('pwc-hide-rewind') &&
        !doc.documentElement.classList.contains('pwc-hide-forward') &&
        !doc.documentElement.classList.contains('pwc-hide-volume'),
      { message: 'Expected all 4 left-bar hide classes to clear when turned OFF' },
    );
    for (const id of ids) {
      const el = doc.getElementById(id);
      assert.equal(el.hasAttribute('data-pwc-hidden'), false, `Expected #${id} to be restored`);
      assert.equal(el.style.getPropertyValue('display'), '', `Expected #${id} inline display cleared`);
    }

    mock.emitChange({ extensionEnabled: false });
    await tick(20);
  } finally {
    dom.window.close();
  }
});
