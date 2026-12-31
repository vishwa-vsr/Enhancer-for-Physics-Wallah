import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLAYER_HTML,
  createChromeMock,
  createDom,
  dispatchKey,
  getBridgeBundle,
  getContentBundle,
  tick,
  waitFor,
} from './helpers.mjs';

const ANDROID_UA =
  'Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0';
const DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';

function attachPlatformMessageHandler(mock, isAndroidValue) {
  mock.chrome.runtime.sendMessage = (message, callback) => {
    if (message && message.type === 'PWC_GET_PLATFORM') {
      if (typeof callback === 'function') {
        callback({ isAndroid: isAndroidValue });
      }
      return Promise.resolve({ isAndroid: isAndroidValue });
    }
    if (typeof callback === 'function') callback(undefined);
    return Promise.resolve(undefined);
  };
}

function makePlayerWithTimelineHtml() {
  return PLAYER_HTML.replace(
    '</body>',
    `<div id="timeline-wrapper">
      <div id="timeline-1" data-slide-id="slide-1" style="background-image: url('data:image/png;base64,iVBORw0KGgo=')">
        <div>Slide No. 1</div>
      </div>
    </div></body>`,
  );
}

test('Android UA locks off shortcuts, hold-key, wheel scroll, slide viewer, and keeps native touch 2x + auto-pause', async () => {
  const { dom } = createDom(makePlayerWithTimelineHtml(), {
    url: 'https://www.pw.live/watch/?batchSlug=test&scheduleId=test',
    runScripts: true,
    userAgent: ANDROID_UA,
  });

  try {
    const win = dom.window;
    const doc = win.document;

    let pauseCalls = 0;
    let playCalls = 0;
    const video = doc.querySelector('video');
    let paused = false;
    Object.defineProperty(video, 'paused', {
      get: () => paused,
      configurable: true,
    });
    video.pause = () => {
      paused = true;
      pauseCalls += 1;
    };
    video.play = () => {
      paused = false;
      playCalls += 1;
      return Promise.resolve();
    };
    video.volume = 0.5;
    video.muted = false;

    const mock = createChromeMock({
      extensionEnabled: true,
      videoSpeedEnabled: true,
      preferredSpeed: 1.0,
      enableHotkeys: true,
      keySpeedUp: 'h',
      keySlowDown: 'j',
      keyReset: 'l',
      enableFocusShortcuts: true,
      enableKeyFullscreen: true,
      enableKeyExit: true,
      enableKeyChat: true,
      holdSpaceSpeedUp: true,
      holdSpaceSpeed: 2.5,
      holdSpeedKey: ' ',
      speedScrollEnabled: true,
      volumeScrollEnabled: true,
      volumeScrollMouseStep: 10,
      enableSlideViewer: true,
      keySlideViewer: 't',
      autoPauseOnHide: true,
      autoHideControls: true,
      autoHideDelay: 0.2,
    });
    attachPlatformMessageHandler(mock, true);
    win.chrome = mock.chrome;

    let quickExitFired = 0;
    win.addEventListener('PWC_QUICK_EXIT', () => {
      quickExitFired += 1;
    });

    win.eval(getContentBundle());
    await waitFor(() => doc.getElementById('pwc-speed-control'));

    // pwc-android class applied immediately
    assert.equal(doc.documentElement.classList.contains('pwc-android'), true);

    // Slide viewer badge must NOT be injected on Android
    assert.equal(doc.querySelector('.pwc-slide-actions'), null);

    // Keyboard shortcuts (H speed up, E quick exit, Shift+T slide viewer) must be ignored
    dispatchKey(win, 'keydown', 'h', { target: doc });
    dispatchKey(win, 'keydown', 'e', { target: doc });
    dispatchKey(win, 'keydown', 'T', { target: doc, shiftKey: true, code: 'KeyT' });
    assert.equal(video.playbackRate, 1.0);
    assert.equal(quickExitFired, 0);
    assert.equal(doc.getElementById('pwc-slide-viewer-modal'), null);

    // Hold-Space speed-up must be ignored on Android
    dispatchKey(win, 'keydown', ' ', { target: doc, code: 'Space' });
    await tick(360);
    assert.equal(video.playbackRate, 1.0);
    dispatchKey(win, 'keyup', ' ', { target: doc, code: 'Space' });

    // Wheel volume scroll & speed scroll must be ignored on Android
    const speedContainer = doc.getElementById('pwc-speed-control');
    speedContainer.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
    video.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
    assert.equal(video.playbackRate, 1.0);
    assert.equal(video.volume, 0.5);

    // Native touch hold 2x detection must STILL work on Android
    const playerContainer = doc.getElementById('video-player-container') || video.parentElement;
    playerContainer.dispatchEvent(new win.Event('touchstart', { bubbles: true }));
    await tick(450);
    video.playbackRate = 2.0;
    video.dispatchEvent(new win.Event('ratechange'));
    playerContainer.dispatchEvent(new win.Event('touchend', { bubbles: true }));
    await tick(100);
    assert.ok(Math.abs(video.playbackRate - 1.0) < 0.01);

    // Auto-Pause + Resume must STILL work identically on Android
    Object.defineProperty(doc, 'hidden', { value: true, configurable: true });
    doc.dispatchEvent(new win.Event('visibilitychange'));
    assert.equal(pauseCalls, 1);
    Object.defineProperty(doc, 'hidden', { value: false, configurable: true });
    doc.dispatchEvent(new win.Event('visibilitychange'));
    assert.equal(playCalls, 1);

    // Speed badge tap toggles .pwc-expanded and does NOT focus the text input
    const badge = speedContainer.querySelector('.pwc-speed-badge');
    const speedInput = speedContainer.querySelector('.pwc-speed-badge-input');
    assert.equal(speedContainer.classList.contains('pwc-expanded'), false);
    badge.click();
    assert.equal(speedContainer.classList.contains('pwc-expanded'), true);
    assert.equal(speedInput.hidden, true);
    assert.notEqual(doc.activeElement, speedInput);
    // Tapping outside closes the expanded speed bar
    doc.body.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    assert.equal(speedContainer.classList.contains('pwc-expanded'), false);
    badge.click();
    assert.equal(speedContainer.classList.contains('pwc-expanded'), true);
    badge.click();
    assert.equal(speedContainer.classList.contains('pwc-expanded'), false);

    // Auto-Hide Controls is completely desktop-only and must stay disabled on Android
    const footerRight = doc.getElementById('footer-right-section');
    footerRight.dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true }));
    await tick(350);
    assert.equal(doc.querySelector('.pwc-autohide-inactive'), null);
    assert.equal(doc.querySelector('.pwc-autohide-boss'), null);

    mock.emitChange({ extensionEnabled: false });
    await tick(20);
  } finally {
    dom.window.close();
  }
});

test('Android volume boost bar toggles on tap and stays open while dragging', async () => {
  const html = `<!DOCTYPE html><html><body>
    <div id="video-player-container">
      <div class="video-js">
        <video src="blob:http://example.com/v"></video>
        <div id="footer-left-section">
          <div id="volume-btn-icon">
            <button type="button" id="mute-btn" aria-label="Mute"></button>
            <input type="range" min="0" max="100" value="100" />
          </div>
        </div>
        <div id="footer-right-section"><button id="setting-icon">Settings</button></div>
      </div>
    </div>
  </body></html>`;

  const { dom } = createDom(html, {
    url: 'https://www.pw.live/watch/123',
    runScripts: true,
    userAgent: ANDROID_UA,
  });

  try {
    const win = dom.window;
    const doc = win.document;
    const mock = createChromeMock({
      extensionEnabled: true,
      volumeBoosterEnabled: true,
      volumeBoosterLevel: 150,
    });
    attachPlatformMessageHandler(mock, true);
    win.chrome = mock.chrome;

    let muteBtnClicks = 0;
    doc.getElementById('mute-btn').addEventListener('click', () => {
      muteBtnClicks += 1;
    });

    win.eval(getContentBundle());
    await waitFor(() => doc.getElementById('pwc-vb-control'));

    const host = doc.getElementById('volume-btn-icon');
    const muteBtn = doc.getElementById('mute-btn');
    const slider = doc.querySelector('.pwc-vb-slider');

    // First tap on speaker icon expands boost slider instead of triggering mute
    muteBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(host.classList.contains('pwc-vb-expanded'), true);
    assert.equal(muteBtnClicks, 0);

    // Tapping/dragging inside slider control must NOT collapse it
    slider.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    assert.equal(host.classList.contains('pwc-vb-dragging'), true);
    slider.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(host.classList.contains('pwc-vb-expanded'), true);
    win.dispatchEvent(new win.Event('pointerup'));
    assert.equal(host.classList.contains('pwc-vb-dragging'), false);
    assert.equal(host.classList.contains('pwc-vb-expanded'), true);

    // Tapping outside closes the expanded boost slider
    doc.body.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    assert.equal(host.classList.contains('pwc-vb-expanded'), false);

    // Re-open and confirm second tap on speaker icon closes boost slider
    muteBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(host.classList.contains('pwc-vb-expanded'), true);
    muteBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(host.classList.contains('pwc-vb-expanded'), false);

    mock.emitChange({ extensionEnabled: false });
    await tick(20);
  } finally {
    dom.window.close();
  }
});

test('Firefox Android Desktop-site spoofed UA flips to Android mode via PWC_GET_PLATFORM and cleans up slide viewer', async () => {
  const { dom } = createDom(makePlayerWithTimelineHtml(), {
    url: 'https://www.pw.live/watch/?batchSlug=test&scheduleId=test',
    runScripts: true,
    userAgent: DESKTOP_UA,
  });

  try {
    const win = dom.window;
    const doc = win.document;

    let resolvePlatform;
    const mock = createChromeMock({
      extensionEnabled: true,
      videoSpeedEnabled: true,
      preferredSpeed: 1.0,
      enableHotkeys: true,
      keySpeedUp: 'h',
      enableSlideViewer: true,
    });
    mock.chrome.runtime.sendMessage = (message, callback) => {
      if (message && message.type === 'PWC_GET_PLATFORM') {
        resolvePlatform = () => {
          if (typeof callback === 'function') callback({ isAndroid: true });
        };
        return undefined;
      }
      if (typeof callback === 'function') callback(undefined);
      return Promise.resolve(undefined);
    };
    win.chrome = mock.chrome;

    win.eval(getContentBundle());
    await waitFor(() => doc.querySelector('.pwc-slide-actions'));
    assert.equal(doc.documentElement.classList.contains('pwc-android'), false);

    // Now async getPlatformInfo() reveals it is actually Android
    assert.equal(typeof resolvePlatform, 'function');
    resolvePlatform();
    await waitFor(() => doc.documentElement.classList.contains('pwc-android'));
    await waitFor(() => doc.querySelector('.pwc-slide-actions') === null);

    // Shortcuts now blocked even though initial UA looked like desktop
    const video = doc.querySelector('video');
    dispatchKey(win, 'keydown', 'h', { target: doc });
    assert.equal(video.playbackRate, 1.0);

    mock.emitChange({ extensionEnabled: false });
    await tick(20);
  } finally {
    dom.window.close();
  }
});

test('engine-bridge ignores PWC_QUICK_EXIT when pwc-android class is present', async () => {
  const { dom } = createDom('<!DOCTYPE html><html><body class="test"></body></html>', {
    url: 'https://www.pw.live/watch/?test=1',
    runScripts: true,
  });

  try {
    const win = dom.window;
    const doc = win.document;
    let backCalls = 0;
    win.history.back = () => {
      backCalls += 1;
    };

    doc.documentElement.classList.add('pwc-android');
    win.eval(getBridgeBundle());

    win.dispatchEvent(new win.CustomEvent('PWC_QUICK_EXIT'));
    await tick(200);
    assert.equal(backCalls, 0);
  } finally {
    dom.window.close();
  }
});
