import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PLAYER_HTML,
  createChromeMock,
  createDom,
  cssModuleStubPlugin,
  dispatchKey,
  getBridgeBundle,
  getContentBundle,
  loadCjs,
  loadCjsAsync,
  makeMockAudioContext,
  tick,
  waitFor,
  withJsdomGlobals,
} from './helpers.mjs';

async function withMutedConsole(fn) {
  const origError = console.error;
  const origWarn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try {
    return await fn();
  } finally {
    console.error = origError;
    console.warn = origWarn;
  }
}

test('audio graph wires booster soft-clipper, orders ramps safely, and applies 60ms Skip Silence delay', async () => {
  const { dom } = createDom('<!DOCTYPE html><html><body><video></video><video></video></body></html>', {
    url: 'https://www.pw.live/watch',
  });
  let lastCtx = null;

  await withJsdomGlobals(
    dom,
    {
      chrome: createChromeMock().chrome,
      AudioWorkletNode: class { connect() {} },
      URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    },
    async (win, doc) => {
      win.AudioContext = function MockAudioContext() {
        lastCtx = makeMockAudioContext({ omitWorklet: false });
        return lastCtx;
      };

      const { state, getOrCreateAudioGraph, applyVolumeBoosterToGraph } = loadCjs({
        stdin: {
          contents: `
            export { state } from './src/content/state';
            export { getOrCreateAudioGraph } from './src/content/modules/audio/audio-graph';
            export { applyVolumeBoosterToGraph } from './src/content/modules/audio/volume-booster';
          `,
        },
      });

      const videos = doc.querySelectorAll('video');
      state.extensionEnabled = true;
      state.skipSilenceEnabled = false;
      state.volumeBoosterEnabled = true;
      state.volumeBoosterLevel = 100;

      const graphOff = await getOrCreateAudioGraph(videos[0]);
      assert.ok(graphOff);
      assert.equal(graphOff.delayNode.delayTime.value, 0);
      assert.equal(graphOff.boosterGainNode.gain.value, 1);
      assert.equal(graphOff.boosterDryGainNode.gain.value, 1);
      assert.equal(graphOff.boosterWetGainNode.gain.value, 0);
      assert.equal(graphOff.boosterShaperNode.oversample, '2x');
      assert.ok(graphOff.boosterShaperNode.curve instanceof Float32Array || graphOff.boosterShaperNode.curve?.length > 0);

      // Verify audio wiring actually connects shaper -> gain -> destination
      assert.ok(lastCtx.__edges.some(([from, to]) => from === 'shaper' && to === 'gain'));
      assert.ok(lastCtx.__edges.some(([from, to]) => from === 'gain' && to === 'destination'));

      // Raising boost cancels scheduled ramps BEFORE calling setTargetAtTime with positive timeConstant
      graphOff.boosterGainNode.gain.calls.length = 0;
      state.volumeBoosterLevel = 250;
      applyVolumeBoosterToGraph(graphOff);
      assert.equal(graphOff.boosterGainNode.gain.value, 2.5);
      assert.equal(graphOff.boosterDryGainNode.gain.value, 0);
      assert.equal(graphOff.boosterWetGainNode.gain.value, 1);
      const calls = graphOff.boosterGainNode.gain.calls;
      const cancelIdx = calls.findIndex((c) => c.op === 'cancelScheduledValues');
      const targetIdx = calls.findIndex((c) => c.op === 'setTargetAtTime');
      assert.ok(cancelIdx !== -1 && targetIdx > cancelIdx, 'cancelScheduledValues must precede setTargetAtTime');
      assert.ok(calls[targetIdx].timeConstant > 0, 'timeConstant must be positive');

      // Case 2: Skip Silence enabled -> 60ms delay applied at startup
      state.skipSilenceEnabled = true;
      const graphSS = await getOrCreateAudioGraph(videos[1]);
      assert.ok(graphSS);
      assert.equal(graphSS.delayNode.delayTime.value, 0.06);
    },
  );
});

test('SilenceTab booster warning, slider input, markers, reset, and Silence Threshold controls', async () => {
  const mock = createChromeMock({
    volumeBoosterEnabled: true,
    volumeBoosterLevel: 350,
    skipSilenceEnabled: true,
    skipSilenceDynamicThreshold: false,
  });
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/popup.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (win, doc) => {
    const { h, render, initStore, volumeBoosterLevel, SilenceTab } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { initStore, volumeBoosterLevel } from './src/popup/store';
          import { SilenceTab } from './src/shared/features/settings/SilenceTab';
          export { h, render, initStore, volumeBoosterLevel, SilenceTab };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin],
    });

    await initStore();
    const mount = doc.getElementById('app');
    render(h(SilenceTab, null), mount);
    try {
      await waitFor(() => (mount.textContent || '').includes('High boost levels may sound harsh'));

      volumeBoosterLevel.value = 300;
      await waitFor(() => !(mount.textContent || '').includes('High boost levels may sound harsh'));

      const boosterSlider = mount.querySelector('input[aria-label="Volume Booster Slider"]');
      assert.ok(boosterSlider);
      assert.equal(boosterSlider.getAttribute('min'), '100');
      assert.equal(boosterSlider.getAttribute('max'), '500');
      assert.equal(boosterSlider.getAttribute('step'), '10');
      assert.equal(boosterSlider.getAttribute('aria-valuetext'), '300%');

      // Direct slider input updates and saves
      mock.sets.length = 0;
      boosterSlider.value = '420';
      boosterSlider.dispatchEvent(new win.Event('input', { bubbles: true }));
      await waitFor(() => volumeBoosterLevel.value === 420);
      assert.equal(mock.sets.some((s) => s.volumeBoosterLevel === 420), true);

      // Marker 200%
      mock.sets.length = 0;
      const marker200 = Array.from(mount.querySelectorAll('button')).find(
        (b) => (b.textContent || '').trim() === '200%',
      );
      assert.ok(marker200);
      marker200.click();
      await waitFor(() => volumeBoosterLevel.value === 200);
      assert.deepEqual(mock.sets.filter((s) => 'volumeBoosterLevel' in s), [{ volumeBoosterLevel: 200 }]);

      // Reset returns boost to 100%
      mock.sets.length = 0;
      const resetBtn = mount.querySelector('button[aria-label="Reset volume boost"]');
      assert.ok(resetBtn);
      resetBtn.click();
      await waitFor(() => volumeBoosterLevel.value === 100);
      assert.deepEqual(mock.sets.filter((s) => 'volumeBoosterLevel' in s), [{ volumeBoosterLevel: 100 }]);

      // Re-read live textContent for Silence Threshold labels
      const thresholdSlider = mount.querySelector('input[aria-label="Silence Threshold Slider"]');
      assert.ok(thresholdSlider);
      const currentText = mount.textContent || '';
      assert.ok(currentText.includes('Strict') && currentText.includes('Aggressive'));
    } finally {
      render(null, mount);
    }
  });
});

test('in-player Volume Booster slider math, mute preservation, drag focus release, and cleanup', async () => {
  const mock = createChromeMock();
  const { dom } = createDom(
    '<!DOCTYPE html><html><body><div class="video-js"><video></video><div id="footer-left-section"><div id="volume-btn-icon"><button type="button" aria-label="Mute"></button><input type="range" min="0" max="100" value="100" aria-label="Volume" /></div></div></div></body></html>',
    { url: 'https://www.pw.live/watch/123' },
  );

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (win, doc) => {
    const {
      state,
      VOLUME_BOOST_CONTROL_ID,
      VOLUME_BOOST_HOST_CLASS,
      volumeBoostToSliderValue,
      sliderValueToVolumeAndBoost,
      stepVolumeAndBoost,
      injectVolumeBoostControl,
      removeVolumeBoostControl,
    } = loadCjs({
      stdin: {
        contents: `
          export { state } from './src/content/state';
          export {
            VOLUME_BOOST_CONTROL_ID,
            VOLUME_BOOST_HOST_CLASS,
            volumeBoostToSliderValue,
            sliderValueToVolumeAndBoost,
            stepVolumeAndBoost,
            injectVolumeBoostControl,
            removeVolumeBoostControl,
          } from './src/content/modules/ui/volume-boost-hud';
        `,
      },
    });

    assert.equal(volumeBoostToSliderValue(0.5, 100, false), 250);
    assert.equal(volumeBoostToSliderValue(1, 300, false), 750);
    assert.equal(volumeBoostToSliderValue(1, 500, false), 1000);
    assert.equal(volumeBoostToSliderValue(1, 350, true), 0);
    assert.equal(volumeBoostToSliderValue(0.6, 350, false), 300);

    assert.deepEqual(sliderValueToVolumeAndBoost(750, true), { volume: 1, boostLevel: 300 });
    assert.deepEqual(sliderValueToVolumeAndBoost(900, false), { volume: 1, boostLevel: 100 });
    assert.deepEqual(stepVolumeAndBoost(0.95, 100, false, 1, true), { volume: 1, boostLevel: 100 });
    assert.deepEqual(stepVolumeAndBoost(1, 100, false, 1, true), { volume: 1, boostLevel: 110 });
    assert.deepEqual(stepVolumeAndBoost(1, 110, false, -1, true), { volume: 1, boostLevel: 100 });
    assert.deepEqual(stepVolumeAndBoost(1, 500, false, 1, true), { volume: 1, boostLevel: 500 });
    assert.deepEqual(stepVolumeAndBoost(0, 100, false, -1, true), { volume: 0, boostLevel: 100 });

    const video = doc.querySelector('video');
    Object.defineProperty(video, 'volume', { value: 1, writable: true });
    Object.defineProperty(video, 'muted', { value: false, writable: true });
    const host = doc.getElementById('volume-btn-icon');

    state.extensionEnabled = true;
    state.volumeBoosterEnabled = false;
    state.volumeBoosterLevel = 350;
    injectVolumeBoostControl();
    assert.equal(doc.getElementById(VOLUME_BOOST_CONTROL_ID), null);
    assert.equal(host.classList.contains(VOLUME_BOOST_HOST_CLASS), false);

    state.volumeBoosterEnabled = true;
    injectVolumeBoostControl();
    const control = doc.getElementById(VOLUME_BOOST_CONTROL_ID);
    const slider = control.querySelector('.pwc-vb-slider');
    const fill = control.querySelector('.pwc-vb-fill');
    assert.ok(host.classList.contains(VOLUME_BOOST_HOST_CLASS));
    assert.equal(control.dataset.boosted, 'true');
    assert.equal(slider.getAttribute('aria-valuetext'), '350%');
    assert.equal(fill.style.width, '81.3%');

    // Crossing 100% flips boosted dot state
    slider.value = '500';
    slider.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.equal(control.dataset.boosted, 'false');
    slider.value = String(volumeBoostToSliderValue(1, 110, false));
    slider.dispatchEvent(new win.Event('input', { bubbles: true }));
    assert.equal(control.dataset.boosted, 'true');
    assert.equal(state.volumeBoosterLevel, 110);

    // Restore 350% using helper math, then test mute preservation
    slider.value = String(volumeBoostToSliderValue(1, 350, false));
    slider.dispatchEvent(new win.Event('input', { bubbles: true }));
    video.muted = true;
    video.dispatchEvent(new win.Event('volumechange'));
    assert.equal(slider.getAttribute('aria-valuetext'), 'Muted');
    assert.equal(fill.style.width, '0%');
    assert.equal(control.dataset.boosted, 'false');
    assert.equal(state.volumeBoosterLevel, 350);
    video.muted = false;
    video.dispatchEvent(new win.Event('volumechange'));
    assert.equal(slider.getAttribute('aria-valuetext'), '350%');
    assert.equal(control.dataset.boosted, 'true');

    // Actually focus slider BEFORE pointerdown so pointerup blur is genuinely tested
    slider.focus();
    assert.equal(doc.activeElement, slider);
    slider.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    slider.value = '250';
    slider.dispatchEvent(new win.Event('input', { bubbles: true }));
    win.dispatchEvent(new win.Event('pointerup'));
    assert.equal(video.volume, 0.5);
    assert.equal(state.volumeBoosterLevel, 100);
    assert.ok(mock.sets.some((entry) => entry.volumeBoosterLevel === 100));
    assert.equal(slider.getAttribute('aria-valuetext'), '50%');
    assert.equal(host.classList.contains('pwc-vb-dragging'), false);
    assert.notEqual(doc.activeElement, slider, 'pointerup must blur slider');

    // Window blur mid-drag releases drag and blurs slider
    slider.focus();
    slider.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    win.dispatchEvent(new win.Event('blur'));
    assert.equal(host.classList.contains('pwc-vb-dragging'), false);
    assert.notEqual(doc.activeElement, slider);

    removeVolumeBoostControl();
    assert.equal(doc.getElementById(VOLUME_BOOST_CONTROL_ID), null);
    assert.equal(host.classList.contains(VOLUME_BOOST_HOST_CLASS), false);
  });
});

test('videoSpeedEnabled toggle resets to 1.0x and keeps H/J/L/Hold shortcuts independent', async () => {
  const { dom } = createDom(PLAYER_HTML, { runScripts: true });
  try {
    const win = dom.window;
    const doc = win.document;
    const mock = createChromeMock({
      extensionEnabled: true,
      videoSpeedEnabled: true,
      preferredSpeed: 1.8,
      enableHotkeys: true,
      keySpeedUp: 'h',
      keySlowDown: 'j',
      keyReset: 'l',
      holdSpaceSpeedUp: true,
      holdSpaceSpeed: 2.5,
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());

    await waitFor(() => doc.getElementById('pwc-speed-control'));
    const video = doc.querySelector('video');
    assert.ok(Math.abs(video.playbackRate - 1.8) < 0.01);

    mock.emitChange({ videoSpeedEnabled: false });
    await waitFor(() => !doc.getElementById('pwc-speed-control'));
    assert.ok(Math.abs(video.playbackRate - 1.0) < 0.01);

    // Native PW speed 1.5x must survive play/ratechange when videoSpeedEnabled is false
    video.playbackRate = 1.5;
    video.dispatchEvent(new win.Event('ratechange'));
    video.dispatchEvent(new win.Event('play'));
    await tick(220);
    assert.ok(Math.abs(video.playbackRate - 1.5) < 0.01);

    // H (up), J (down), L (reset) must not write preferredSpeed even AFTER the 150ms save debounce
    mock.sets.length = 0;
    dispatchKey(win, 'keydown', 'h', { target: doc });
    assert.ok(Math.abs(video.playbackRate - 1.6) < 0.01);
    dispatchKey(win, 'keydown', 'j', { target: doc });
    assert.ok(Math.abs(video.playbackRate - 1.5) < 0.01);
    dispatchKey(win, 'keydown', 'l', { target: doc });
    assert.ok(Math.abs(video.playbackRate - 1.0) < 0.01);
    await tick(210);
    assert.equal(
      mock.sets.some((s) => 'preferredSpeed' in s),
      false,
      'Independent shortcuts must not overwrite preferredSpeed after 150ms debounce',
    );

    // Step back to 1.6x, then verify Hold Space works independently
    dispatchKey(win, 'keydown', 'h', { target: doc });
    const startRate = video.playbackRate;
    dispatchKey(win, 'keydown', ' ', { target: doc, code: 'Space' });
    await waitFor(() => Math.abs(video.playbackRate - 2.5) < 0.01, { timeoutMs: 700 });
    dispatchKey(win, 'keyup', ' ', { target: doc, code: 'Space' });
    assert.ok(Math.abs(video.playbackRate - startRate) < 0.01);

    // Custom hold key X works independently
    mock.emitChange({ holdSpeedKey: 'x' });
    dispatchKey(win, 'keydown', 'x', { target: doc });
    assert.ok(Math.abs(video.playbackRate - 2.5) < 0.01);
    dispatchKey(win, 'keyup', 'x', { target: doc });
    assert.ok(Math.abs(video.playbackRate - startRate) < 0.01);

    // Turning videoSpeedEnabled back ON restores saved 1.8x
    mock.emitChange({ videoSpeedEnabled: true });
    await waitFor(() => doc.getElementById('pwc-speed-control'));
    assert.ok(Math.abs(video.playbackRate - 1.8) < 0.01);
  } finally {
    dom.window.close();
  }
});

test('custom hold-to-speed-up key helpers, content behavior, and SpeedTab picker', async () => {
  const sk = loadCjs('src/shared/shortcuts.ts');
  for (const [input, expected] of [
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
  ]) {
    assert.equal(sk.sanitizeHoldSpeedKey(input), expected);
  }
  assert.equal(sk.resolveSafeHoldSpeedKey('h', ['h', 'j']), ' ');
  assert.equal(sk.resolveSafeHoldSpeedKey('x', ['h', 'j']), 'x');
  assert.equal(sk.isHoldSpeedKeyEvent(' ', 'Space', ' '), true);
  assert.equal(sk.isHoldSpeedKeyEvent('x', 'KeyX', ' '), false);
  assert.equal(sk.isHoldSpeedKeyEvent('X', 'KeyX', 'x'), true);
  assert.equal(sk.isHoldSpeedKeyEvent('x', 'KeyX', 'y'), false);
  assert.equal(sk.formatHoldSpeedKey(' '), 'SPACE');
  assert.equal(sk.formatHoldSpeedKey('x'), 'X');

  // Content behavior
  const { dom } = createDom(PLAYER_HTML, { runScripts: true });
  try {
    const win = dom.window;
    const doc = win.document;
    let playCalls = 0;
    win.HTMLMediaElement.prototype.play = () => {
      playCalls += 1;
      return Promise.resolve();
    };
    const mock = createChromeMock({
      extensionEnabled: true,
      preferredSpeed: 1.0,
      holdSpaceSpeedUp: true,
      holdSpaceSpeed: 2.0,
      holdSpeedKey: 'x',
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());
    const video = doc.querySelector('video');
    await waitFor(() => video);

    assert.equal(dispatchKey(win, 'keydown', 'x', { target: doc }), false);
    assert.ok(Math.abs(video.playbackRate - 2.0) < 0.01);
    dispatchKey(win, 'keyup', 'x', { target: doc });
    assert.ok(Math.abs(video.playbackRate - 1.0) < 0.01);
    assert.equal(playCalls, 0);

    // Space stays native when custom key X is active
    assert.equal(dispatchKey(win, 'keydown', ' ', { target: doc, code: 'Space' }), true);
    dispatchKey(win, 'keyup', ' ', { target: doc, code: 'Space' });
    assert.equal(playCalls, 0);

    // Switch back to Space: tap toggles play/pause, hold boosts after 300ms
    mock.emitChange({ holdSpeedKey: ' ' });
    dispatchKey(win, 'keydown', ' ', { target: doc, code: 'Space' });
    dispatchKey(win, 'keyup', ' ', { target: doc, code: 'Space' });
    assert.equal(playCalls, 1);
    dispatchKey(win, 'keydown', ' ', { target: doc, code: 'Space' });
    await waitFor(() => Math.abs(video.playbackRate - 2.0) < 0.01, { timeoutMs: 700 });
    dispatchKey(win, 'keyup', ' ', { target: doc, code: 'Space' });
    assert.ok(Math.abs(video.playbackRate - 1.0) < 0.01);
    assert.equal(playCalls, 1);

    // Remap to Y at 2.5x: X is inert, Y is intercepted
    mock.emitChange({ holdSpeedKey: 'y', holdSpaceSpeed: 2.5 });
    assert.equal(dispatchKey(win, 'keydown', 'x', { target: doc }), true);
    assert.ok(Math.abs(video.playbackRate - 1.0) < 0.01);
    dispatchKey(win, 'keyup', 'x', { target: doc });
    assert.equal(dispatchKey(win, 'keydown', 'y', { target: doc }), false);
    assert.ok(Math.abs(video.playbackRate - 2.5) < 0.01);
    dispatchKey(win, 'keyup', 'y', { target: doc });
    assert.ok(Math.abs(video.playbackRate - 1.0) < 0.01);
  } finally {
    dom.window.close();
  }

  // Popup SpeedTab hold-key picker
  const hpMock = createChromeMock();
  const { dom: hpDom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/popup.html',
  });
  await withJsdomGlobals(hpDom, { chrome: hpMock.chrome }, async (win, doc) => {
    const { h, render, SpeedTab, holdSpaceSpeedUp, holdSpeedKey } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { SpeedTab } from './src/shared/features/settings/SpeedTab';
          import { holdSpaceSpeedUp, holdSpeedKey } from './src/popup/store';
          export { h, render, SpeedTab, holdSpaceSpeedUp, holdSpeedKey };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin],
    });
    holdSpaceSpeedUp.value = true;
    holdSpeedKey.value = 'x';
    const mount = doc.getElementById('app');
    render(h(SpeedTab, null), mount);
    try {
      const holdInput = await waitFor(() =>
        mount.querySelector('input[aria-label="Hold to Speed Up Key"]'),
      );
      assert.equal(holdInput.value, 'X');
      assert.ok((mount.textContent || '').includes('Hold X to Speed Up'));

      hpMock.sets.length = 0;
      holdInput.focus();
      dispatchKey(win, 'keydown', 'q', { target: holdInput });
      await waitFor(() => holdInput.value === 'Q');
      assert.ok(hpMock.sets.some((s) => s.holdSpeedKey === 'q'));

      hpMock.sets.length = 0;
      holdInput.focus();
      dispatchKey(win, 'keydown', ' ', { target: holdInput, code: 'Space' });
      await waitFor(() => holdInput.value === 'SPACE');
      assert.ok(hpMock.sets.some((s) => s.holdSpeedKey === ' '));

      hpMock.sets.length = 0;
      holdInput.focus();
      dispatchKey(win, 'keydown', 'h', { target: holdInput });
      await waitFor(() => (mount.textContent || '').includes('already used by Speed Up'));
      assert.equal(hpMock.sets.some((s) => 'holdSpeedKey' in s), false);
      assert.equal(holdInput.value, 'SPACE', 'Rejected conflict key must keep SPACE');
    } finally {
      render(null, mount);
    }
  });
});

test('Finish Time speed, Hold Space cancel without keyup, Skip Silence native speed, and idle audio guard', async () => {
  const { dom } = createDom(PLAYER_HTML, { runScripts: true });
  try {
    const win = dom.window;
    const doc = win.document;
    let audioCtxCreated = 0;
    win.AudioContext = function CountingMockAudioContext() {
      audioCtxCreated += 1;
      return makeMockAudioContext();
    };
    const mock = createChromeMock({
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
    });
    win.chrome = mock.chrome;

    const video = doc.querySelector('video');
    Object.defineProperty(video, 'duration', { value: 3600, configurable: true });
    Object.defineProperty(video, 'currentTime', { value: 0, configurable: true, writable: true });
    Object.defineProperty(video, 'paused', { value: false, configurable: true, writable: true });
    Object.defineProperty(video, 'readyState', { value: 4, configurable: true, writable: true });

    win.eval(getContentBundle());
    await waitFor(() => doc.querySelector('#pwc-finish-time-badge .pwc-finish-left'));

    // 1. Clicking when all audio features are OFF must not spin up an AudioContext
    doc.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
    assert.equal(audioCtxCreated, 0);

    // 2. Finish Time with Video Speed OFF predicts 1h (1.0x), not saved 2.0x
    const finishLeft = doc.querySelector('#pwc-finish-time-badge .pwc-finish-left').textContent || '';
    assert.ok(finishLeft.includes('1h left'), `Expected 1h left, got "${finishLeft}"`);

    // 3. Toggling holdSpaceSpeedUp OFF and back ON mid-hold (with NO keyup) cancels the pending hold timer
    dispatchKey(win, 'keydown', ' ', { target: doc, code: 'Space' });
    mock.emitChange({ holdSpaceSpeedUp: false });
    mock.emitChange({ holdSpaceSpeedUp: true });
    await tick(420);
    assert.ok(Math.abs(video.playbackRate - 1.0) < 0.01, `Pending hold timer leaked: ${video.playbackRate}x`);

    // 4. Native PW 1.5x speed works while Skip Silence engine is ACTUALLY started on a playing video
    mock.emitChange({ skipSilenceEnabled: true });
    mock.emitChange({ skipSilenceActive: true });
    await waitFor(() => audioCtxCreated > 0, {
      message: 'Skip Silence AudioContext never started on playing video',
    });
    video.playbackRate = 1.5;
    video.dispatchEvent(new win.Event('ratechange'));
    await waitFor(() => {
      const txt = doc.querySelector('#pwc-finish-time-badge .pwc-finish-left')?.textContent || '';
      return txt.includes('40m left');
    });
    assert.ok(Math.abs(video.playbackRate - 1.5) < 0.01);

    // Tear down Skip Silence before closing JSDOM so async audio init does not outlive the window
    mock.emitChange({ skipSilenceActive: false, skipSilenceEnabled: false, extensionEnabled: false });
    await tick(20);
  } finally {
    dom.window.close();
  }
});

test('volume scroll distinguishes scaled mouse wheels from trackpad swipes and prevents page scroll', async () => {
  const { dom } = createDom(PLAYER_HTML, { runScripts: true });
  try {
    const win = dom.window;
    const doc = win.document;
    const mock = createChromeMock({
      extensionEnabled: true,
      volumeScrollEnabled: true,
      volumeScrollMouseStep: 12,
      volumeScrollTrackpadStep: 2,
      showVolumeBubble: false,
    });
    win.chrome = mock.chrome;
    const video = doc.querySelector('video');
    video.volume = 0.5;
    video.muted = false;

    win.eval(getContentBundle());
    await waitFor(() => doc.querySelector('video'));

    const wheel = (init) =>
      video.dispatchEvent(new win.WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }));

    assert.equal(wheel({ deltaY: -80, deltaX: 0 }), false);
    assert.ok(Math.abs(video.volume - 0.62) < 0.001);

    assert.equal(wheel({ deltaY: 66.666664, deltaX: 0 }), false);
    assert.ok(Math.abs(video.volume - 0.5) < 0.001);

    mock.emitChange({ volumeScrollMouseStep: 18 });
    assert.equal(wheel({ deltaY: -125, deltaX: 0 }), false);
    assert.ok(Math.abs(video.volume - 0.68) < 0.001);

    // Trackpad swipe stays in trackpad mode despite mid-swipe spike
    assert.equal(wheel({ deltaY: 10, deltaX: 0.5 }), false);
    assert.equal(wheel({ deltaY: 18, deltaX: 0 }), false);
    assert.equal(wheel({ deltaY: 50, deltaX: 0 }), false);
    assert.ok(Math.abs(video.volume - 0.78) < 0.001);

    // After idle reset (>150ms), mouse wheel uses mouse sensitivity again
    await tick(260);
    assert.equal(wheel({ deltaY: 80, deltaX: 0 }), false);
    assert.ok(Math.abs(video.volume - 0.6) < 0.001);
  } finally {
    dom.window.close();
  }
});

test('DRM try-first audio, worklet reuse, promo-skipper ancestor scoping, and quality off-guard', async () => {
  const { dom } = createDom(
    `<!DOCTYPE html><html><body>
      <button id="page-ad-btn" aria-label="Close advertisement">Close</button>
      <div class="video-js"><video id="lec"></video></div>
      <div class="promo-wrap">
        <video id="promo"></video>
        <button aria-label="Close advertisement">Close</button>
      </div>
      <video id="lec2"></video>
      <video id="drmFail"></video>
      <video id="closedFail"></video>
    </body></html>`,
    { url: 'https://www.pw.live/watch/?lecture=1' },
  );

  let addModuleCalls = 0;
  let throwOnSource = null;

  await withJsdomGlobals(
    dom,
    {
      URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
      AudioWorkletNode: class { connect() {} },
      chrome: createChromeMock().chrome,
    },
    async (win, doc) => {
      win.AudioContext = function UnifiedAudioContext() {
        return makeMockAudioContext({
          onAddModule: async () => {
            addModuleCalls += 1;
          },
          onCreateSource: (_el, ctx) => {
            if (throwOnSource) throwOnSource(ctx);
          },
        });
      };

      const { state, getOrCreateAudioGraph, getAudioGraphFailureReason, isPromoVideo } = loadCjs({
        stdin: {
          contents: `
            export { state } from './src/content/state';
            export { getOrCreateAudioGraph, getAudioGraphFailureReason } from './src/content/modules/audio/audio-graph';
            export { isPromoVideo } from './src/content/modules/distractions/promo-skipper';
          `,
        },
      });
      state.extensionEnabled = true;

      // 1. Real selector matches outside ancestor must NOT classify lecture as promo; inside ancestor MUST
      const lec = doc.getElementById('lec');
      const promo = doc.getElementById('promo');
      assert.equal(isPromoVideo(lec), false, 'Outside "Close advertisement" button must not mark lecture as promo');
      assert.equal(isPromoVideo(promo), true, 'Inside "Close advertisement" button must mark promo video');

      // 2. mediaKeys videos are tried normally; concurrent calls load worklet once per AudioContext
      Object.defineProperty(lec, 'mediaKeys', { value: {}, configurable: true });
      const lec2 = doc.getElementById('lec2');
      const [g1, g2] = await Promise.all([getOrCreateAudioGraph(lec), getOrCreateAudioGraph(lec2)]);
      assert.ok(g1 && g2);
      assert.equal(getAudioGraphFailureReason(lec), null);
      assert.equal(getAudioGraphFailureReason(lec2), null);
      assert.equal(addModuleCalls, 1, 'audioWorklet.addModule must run once per AudioContext');

      // 3. Hard NotSupportedError on DRM video records reason 'drm'
      const drmFail = doc.getElementById('drmFail');
      Object.defineProperty(drmFail, 'mediaKeys', { value: {}, configurable: true });
      await withMutedConsole(async () => {
        throwOnSource = () => {
          throw Object.assign(new Error('Operation is not supported'), { name: 'NotSupportedError' });
        };
        try {
          const gFail = await getOrCreateAudioGraph(drmFail);
          assert.equal(gFail, null);
          assert.equal(getAudioGraphFailureReason(drmFail), 'drm');
        } finally {
          throwOnSource = null;
        }
      });

      // 4. Failure on a closed AudioContext must NOT permanently blacklist a healthy video
      const closedFail = doc.getElementById('closedFail');
      await withMutedConsole(async () => {
        throwOnSource = (ctx) => {
          ctx.state = 'closed';
          throw Object.assign(new Error('closed'), { name: 'InvalidStateError' });
        };
        try {
          await getOrCreateAudioGraph(closedFail);
        } finally {
          throwOnSource = null;
        }
      });
      assert.equal(getAudioGraphFailureReason(closedFail), null);
    },
  );

  // 5. engine-bridge stays contained inside JSDOM (never patches Node's EventTarget.prototype)
  const { dom: bridgeDom } = createDom('<!DOCTYPE html><html><body><video id="v"></video></body></html>', {
    url: 'https://www.pw.live/watch/?lecture=2',
    runScripts: true,
  });
  const origNodeAdd = EventTarget.prototype.addEventListener;
  try {
    let qualityLevelsTouched = 0;
    const win = bridgeDom.window;
    win.videojs = {
      getAllPlayers: () => [
        {
          qualityLevels: () => {
            qualityLevelsTouched += 1;
            return [{ height: 720, enabled: true }];
          },
          on() {},
          addEventListener() {},
        },
      ],
    };
    win.eval(getBridgeBundle());
    assert.equal(
      EventTarget.prototype.addEventListener,
      origNodeAdd,
      'engine-bridge must never patch Node global EventTarget.prototype',
    );

    win.dispatchEvent(new win.CustomEvent('PWC_SET_CONSTANT_QUALITY_ENABLED', { detail: { enabled: false } }));
    win.dispatchEvent(new win.CustomEvent('PWC_SET_QUALITY', { detail: { quality: '480p' } }));
    const video = win.document.getElementById('v');
    video.dispatchEvent(new win.Event('loadstart'));
    video.dispatchEvent(new win.Event('loadedmetadata'));
    assert.equal(qualityLevelsTouched, 0);
  } finally {
    bridgeDom.window.close();
  }
});
