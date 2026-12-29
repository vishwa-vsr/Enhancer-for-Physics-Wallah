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
      timeDisplayMode: 'default-detailed',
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

test('Time Display presets, bottom-left placement, click-to-cycle, live/ended handling, and narrow scaling', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { rootDir } = await import('./helpers.mjs');
  const td = loadCjs('src/shared/time-display.ts');

  assert.deepEqual(
    [...td.TIME_DISPLAY_MODES],
    ['none', 'default', 'default-simple', 'default-detailed', 'simple', 'detailed'],
  );
  assert.deepEqual(
    [...td.TIME_DISPLAY_CYCLE_ORDER],
    ['default', 'default-simple', 'default-detailed', 'simple', 'detailed'],
  );
  assert.equal(td.DEFAULT_TIME_DISPLAY_MODE, 'default-simple');
  assert.equal(td.getNextTimeDisplayMode('none'), 'default');
  assert.equal(td.getNextTimeDisplayMode('default'), 'default-simple');
  assert.equal(td.getNextTimeDisplayMode('default-simple'), 'default-detailed');
  assert.equal(td.getNextTimeDisplayMode('default-detailed'), 'simple');
  assert.equal(td.getNextTimeDisplayMode('simple'), 'detailed');
  assert.equal(td.getNextTimeDisplayMode('detailed'), 'default');

  const html = `<!doctype html>
  <html>
    <body>
      <div id="video-player-container">
        <div class="video-js" id="vjs_video_3">
          <video id="video-player" src="https://example.com/lecture.mp4"></video>
          <div id="progress-placeholder" class="relative">
            <div class="flex justify-between gap-4 items-center px-[24px] mb-4 pb-[16px]">
              <div class="flex space-x-2 items-center flex-1 min-w-0">
                <div class="flex items-center">
                  <button type="button" aria-label="Watching live" tabindex="-1" hidden>Live</button>
                  <div id="current-time-placeholder" class="font-semibold">10:00</div>
                  <div id="total-time-placeholder" class="ml-1 flex items-center gap-1">/ 20:00</div>
                </div>
              </div>
            </div>
            <div id="progress-control" class="vjs-progress-control"></div>
          </div>
          <div id="footer-right-section">
            <button id="setting-icon" type="button">Settings</button>
          </div>
        </div>
      </div>
    </body>
  </html>`;

  const { dom } = createDom(html, {
    url: 'https://www.pw.live/watch/?type=recorded',
    runScripts: true,
  });
  try {
    const win = dom.window;
    const doc = win.document;

    const resizeCallbacks = [];
    win.ResizeObserver = class MockResizeObserver {
      constructor(cb) {
        resizeCallbacks.push(cb);
      }
      observe() {}
      disconnect() {}
    };
    const triggerResize = (width) => {
      for (const cb of resizeCallbacks) {
        cb([{ contentRect: { width } }]);
      }
    };

    const video = doc.getElementById('video-player');
    let mockDuration = 1200; // 20m
    let mockCurrentTime = 600; // 10m remaining -> 10m left at 1.0x
    let mockSeekable = null;
    Object.defineProperty(video, 'duration', { get: () => mockDuration, configurable: true });
    Object.defineProperty(video, 'currentTime', {
      get: () => mockCurrentTime,
      set: (v) => { mockCurrentTime = v; },
      configurable: true,
    });
    Object.defineProperty(video, 'seekable', {
      get: () => mockSeekable,
      configurable: true,
    });
    Object.defineProperty(video, 'readyState', { value: 4, configurable: true });

    const mock = createChromeMock({
      extensionEnabled: true,
      videoSpeedEnabled: true,
      preferredSpeed: 1.0,
      timeDisplayMode: 'default-simple',
      hideTimeLine: true,
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());

    await waitFor(
      () => doc.getElementById('pwc-finish-time-badge') && doc.getElementById('pwc-controls-tray'),
    );
    const group = doc.getElementById('total-time-placeholder').parentElement;
    const curEl = doc.getElementById('current-time-placeholder');
    const totEl = doc.getElementById('total-time-placeholder');
    const progressEl = doc.getElementById('progress-control');
    const badge = () => doc.getElementById('pwc-finish-time-badge');
    const tray = () => doc.getElementById('pwc-controls-tray');

    // Bottom-right tray must NEVER contain #pwc-finish-time-badge
    assert.ok(tray(), '#pwc-controls-tray should exist');
    assert.equal(tray().querySelector('#pwc-finish-time-badge'), null);
    assert.equal(badge().parentElement, group);
    assert.equal(badge().previousElementSibling, totEl);

    // hideTimeLine: true hides progress-control but keeps bottom-left time display visible
    assert.ok(doc.documentElement.classList.contains('pwc-hide-timeline'));
    assert.equal(progressEl.style.display, 'none');
    assert.notEqual(curEl.style.display, 'none');
    assert.notEqual(totEl.style.display, 'none');
    assert.equal(badge().style.display, 'inline-flex');

    // Check all 6 presets and exact formatting
    const readBadge = () => {
      const b = badge();
      if (!b) return null;
      return {
        display: b.style.display,
        hasSepClass: b.classList.contains('pwc-finish-has-sep'),
        sep: b.querySelector('.pwc-finish-sep')?.textContent || '',
        sepDisplay: b.querySelector('.pwc-finish-sep')?.style.display || '',
        prefix: b.querySelector('.pwc-finish-prefix')?.textContent || '',
        clock: b.querySelector('.pwc-finish-clock')?.textContent || '',
        left: b.querySelector('.pwc-finish-left')?.textContent || '',
        leftDisplay: b.querySelector('.pwc-finish-left')?.style.display || '',
      };
    };

    // 1. default-simple
    let info = readBadge();
    assert.equal(doc.documentElement.classList.contains('pwc-hide-timetext'), false);
    assert.equal(info.display, 'inline-flex');
    assert.equal(info.hasSepClass, true);
    assert.equal(info.sep, '|');
    assert.equal(info.sepDisplay, '');
    assert.equal(info.prefix, 'Ends at ');
    assert.match(info.clock, /^\d{1,2}:\d{2} (AM|PM)$/);
    assert.equal(info.left, '');
    assert.equal(info.leftDisplay, 'none');

    // 2. default-detailed
    mock.emitChange({ timeDisplayMode: 'default-detailed' });
    await waitFor(() => readBadge()?.left === ' • 10m left');
    info = readBadge();
    assert.equal(doc.documentElement.classList.contains('pwc-hide-timetext'), false);
    assert.equal(info.hasSepClass, true);
    assert.equal(info.sep, '|');
    assert.equal(info.prefix, 'Ends at ');
    assert.match(info.clock, /^\d{1,2}:\d{2} (AM|PM)$/);
    assert.equal(info.leftDisplay, '');

    // 3. simple (no native time, no leading |)
    mock.emitChange({ timeDisplayMode: 'simple' });
    await waitFor(() => doc.documentElement.classList.contains('pwc-hide-timetext'));
    info = readBadge();
    assert.equal(info.display, 'inline-flex');
    assert.equal(info.hasSepClass, false);
    assert.equal(info.sep, '');
    assert.equal(info.sepDisplay, 'none');
    assert.equal(info.prefix, 'Ends at ');
    assert.match(info.clock, /^\d{1,2}:\d{2} (AM|PM)$/);
    assert.equal(info.left, '');
    assert.equal(info.leftDisplay, 'none');

    // 4. detailed (no native time, no leading |, shows left)
    mock.emitChange({ timeDisplayMode: 'detailed' });
    await waitFor(() => readBadge()?.left === ' • 10m left');
    info = readBadge();
    assert.equal(doc.documentElement.classList.contains('pwc-hide-timetext'), true);
    assert.equal(info.hasSepClass, false);
    assert.equal(info.sep, '');
    assert.equal(info.sepDisplay, 'none');
    assert.equal(info.prefix, 'Ends at ');
    assert.match(info.clock, /^\d{1,2}:\d{2} (AM|PM)$/);
    assert.equal(info.leftDisplay, '');

    // 5. default (native time shown, badge removed, still clickable)
    mock.emitChange({ timeDisplayMode: 'default' });
    await waitFor(() => !badge() && !doc.documentElement.classList.contains('pwc-hide-timetext'));
    assert.ok(group.classList.contains('pwc-time-display-clickable'));

    // 6. none (native time hidden, badge removed, NOT clickable)
    mock.emitChange({ timeDisplayMode: 'none' });
    await waitFor(
      () =>
        !badge() &&
        doc.documentElement.classList.contains('pwc-hide-timetext') &&
        !group.classList.contains('pwc-time-display-clickable'),
    );

    // Click-to-cycle order from 'default' -> 'default-simple' -> 'default-detailed' -> 'simple' -> 'detailed' -> 'default' (skips 'none')
    mock.emitChange({ timeDisplayMode: 'default' });
    await waitFor(() => group.classList.contains('pwc-time-display-clickable'));

    let parentClicks = 0;
    group.parentElement.addEventListener('click', () => { parentClicks += 1; });

    // Clicking a button inside the group does NOT cycle (and lets the button's click bubble normally)
    const liveBtn = group.querySelector('button[aria-label="Watching live"]');
    liveBtn.hidden = false;
    mock.sets.length = 0;
    liveBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(mock.sets.filter((s) => 'timeDisplayMode' in s).length, 0);
    liveBtn.hidden = true;

    parentClicks = 0;
    const expectedOrder = ['default-simple', 'default-detailed', 'simple', 'detailed', 'default'];
    for (const expected of expectedOrder) {
      mock.sets.length = 0;
      const evt = new win.MouseEvent('click', { bubbles: true, cancelable: true });
      const notPrevented = curEl.dispatchEvent(evt);
      assert.equal(notPrevented, false, 'Click to cycle should preventDefault');
      assert.equal(parentClicks, 0, 'Click to cycle must stopPropagation');
      assert.deepEqual(
        mock.sets.filter((s) => 'timeDisplayMode' in s),
        [{ timeDisplayMode: expected }],
      );
      // Mirror Chrome's immediate onChanged echo so recentLocalWrites is consumed cleanly
      mock.emitChange({ timeDisplayMode: expected });
      assert.equal(doc.querySelector('.pwc-toast'), null, 'Click-to-cycle must be silent with no toast');
    }

    // Recorded lecture ended (remainingSec <= 0.5) hides badge cleanly (no trailing |)
    mock.emitChange({ timeDisplayMode: 'default-simple' });
    await waitFor(() => badge()?.style.display === 'inline-flex');
    mockCurrentTime = 1199.7;
    video.dispatchEvent(new win.Event('timeupdate'));
    await waitFor(() => badge()?.style.display === 'none');
    assert.equal(badge().classList.contains('pwc-finish-has-sep'), false);

    mock.emitChange({ timeDisplayMode: 'simple' });
    await waitFor(() => group.classList.contains('pwc-time-display-empty'));
    assert.equal(badge().style.display, 'none');

    // Live stream: caught up hides badge completely, while simple keeps PW native live time visible
    mockDuration = Infinity;
    mockCurrentTime = 1000;
    mockSeekable = { length: 1, start: () => 0, end: () => 1005 };
    video.dispatchEvent(new win.Event('timeupdate'));
    await waitFor(
      () =>
        badge()?.style.display === 'none' &&
        !doc.documentElement.classList.contains('pwc-hide-timetext'),
    );
    assert.equal((badge().textContent || '').includes('Live Class'), false);
    assert.equal(group.classList.contains('pwc-time-display-empty'), false);

    // Live stream: behind live (180s behind -> -3m) keeps native time + '|' in simple when no Go Live button
    mockSeekable = { length: 1, start: () => 0, end: () => 1180 };
    video.dispatchEvent(new win.Event('timeupdate'));
    await waitFor(() => badge()?.style.display === 'inline-flex');
    assert.equal(badge().querySelector('.pwc-finish-prefix').textContent, 'Behind Live (-3m)');
    assert.equal(badge().classList.contains('pwc-finish-has-sep'), true);
    assert.equal(badge().querySelector('.pwc-finish-sep').textContent, '|');
    assert.equal(group.classList.contains('pwc-time-display-empty'), false);

    mock.emitChange({ timeDisplayMode: 'default-simple' });
    await waitFor(() => badge()?.classList.contains('pwc-finish-has-sep'));
    assert.equal(badge().querySelector('.pwc-finish-sep').textContent, '|');
    assert.equal(badge().querySelector('.pwc-finish-prefix').textContent, 'Behind Live (-3m)');

    mock.emitChange({ timeDisplayMode: 'default' });
    await waitFor(() => !badge());

    // Narrow-width scaling classes via ResizeObserver
    mockDuration = 1200;
    mockCurrentTime = 600;
    mockSeekable = null;
    mock.emitChange({ timeDisplayMode: 'default-detailed' });
    await waitFor(() => badge()?.style.display === 'inline-flex');
    assert.ok(resizeCallbacks.length > 0, 'ResizeObserver should be registered for time display container');

    triggerResize(800);
    assert.equal(group.classList.contains('pwc-time-compact'), false);
    assert.equal(group.classList.contains('pwc-time-tight'), false);
    assert.equal(group.classList.contains('pwc-time-xs'), false);

    triggerResize(700);
    assert.equal(group.classList.contains('pwc-time-compact'), true);
    assert.equal(group.classList.contains('pwc-time-tight'), false);
    assert.equal(group.classList.contains('pwc-time-xs'), false);

    triggerResize(500);
    assert.equal(group.classList.contains('pwc-time-compact'), true);
    assert.equal(group.classList.contains('pwc-time-tight'), true);
    assert.equal(group.classList.contains('pwc-time-xs'), false);

    triggerResize(380);
    assert.equal(group.classList.contains('pwc-time-compact'), true);
    assert.equal(group.classList.contains('pwc-time-tight'), true);
    assert.equal(group.classList.contains('pwc-time-xs'), true);

    // CSS guard: narrow-width rules scale font sizes without hiding Ends at / • Xm left
    const css = fs.readFileSync(path.join(rootDir, 'src/content.css'), 'utf8');
    assert.match(css, /\.pwc-time-compact[\s\S]*?font-size:\s*14px/);
    assert.match(css, /\.pwc-time-tight[\s\S]*?font-size:\s*12\.5px/);
    assert.match(css, /\.pwc-time-xs[\s\S]*?font-size:\s*11px/);
    assert.equal(/\.pwc-finish-(prefix|left)\s*\{\s*display:\s*none/.test(css), false);
    assert.equal(/\.pwc-controls-tray[\s\S]{0,120}#pwc-finish-time-badge/.test(css), false);

    mock.emitChange({ extensionEnabled: false });
    await tick(20);
  } finally {
    dom.window.close();
  }
});

test('Live player (live.html / live1.html): font overrides, simple/detailed keep native time, none hides buttons, scoped hover pill, and -Xm behind', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { rootDir } = await import('./helpers.mjs');

  // CSS guards for live font-size / line-height normalization, w-0 margin zero, none button hiding, and scoped hover pill
  const css = fs.readFileSync(path.join(rootDir, 'src/content.css'), 'utf8');
  assert.match(
    css,
    /\.pwc-time-display-group\s+\.vjs-time-control[\s\S]*?font-size:\s*16px\s*!important;[\s\S]*?line-height:\s*1\.4\s*!important;/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group\.pwc-time-compact\s+\.vjs-time-control[\s\S]*?font-size:\s*14px\s*!important;[\s\S]*?line-height:\s*1\.4\s*!important;/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group\.pwc-time-tight\s+\.vjs-time-control[\s\S]*?font-size:\s*12\.5px\s*!important;[\s\S]*?line-height:\s*1\.4\s*!important;/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group\.pwc-time-xs\s+\.vjs-time-control[\s\S]*?font-size:\s*11px\s*!important;[\s\S]*?line-height:\s*1\.4\s*!important;/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group\s+#total-time-placeholder\.w-0\s*\{\s*margin-left:\s*0\s*!important;/,
  );
  assert.match(
    css,
    /html\.pwc-time-mode-none\s+#progress-placeholder\s+button\[aria-label='Watching live'\s+i\]/,
  );
  assert.match(
    css,
    /html\.pwc-time-mode-none\s+#progress-placeholder\s+button\[aria-label='Go live'\s+i\]/,
  );
  assert.match(css, /html\.pwc-time-mode-none\s+\.pwc-time-display-group\s*>\s*button/);
  assert.match(css, /\.pwc-time-display-group\s+#current-time-placeholder\.pwc-time-display-clickable/);
  assert.match(css, /\.pwc-time-display-group\s+#total-time-placeholder\.pwc-time-display-clickable/);
  assert.match(css, /\.pwc-time-display-group\s+#pwc-finish-time-badge\.pwc-time-display-clickable/);
  // Seamless joined hover pill guards (zero seam, synchronized :has hover, outer rounded corners, w-0 zeroed)
  assert.match(
    css,
    /\.pwc-time-display-group\.pwc-time-badge-visible\s+#current-time-placeholder\.pwc-time-display-clickable[\s\S]*?border-radius:\s*6px\s+0\s+0\s+6px;/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group\.pwc-time-badge-visible\s+#total-time-placeholder\.pwc-time-display-clickable\.w-0\s*\{\s*padding:\s*0\s*!important;\s*margin:\s*0\s*!important;\s*border-radius:\s*0\s*!important;/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group\.pwc-time-badge-visible\s+#pwc-finish-time-badge\.pwc-time-display-clickable\.pwc-finish-has-sep[\s\S]*?margin-left:\s*0\s*!important;[\s\S]*?border-radius:\s*0\s+6px\s+6px\s+0;/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group:has\(\.pwc-time-display-clickable:hover\)\s+#current-time-placeholder\.pwc-time-display-clickable/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group:has\(\.pwc-time-display-clickable:hover\)\s+#total-time-placeholder\.pwc-time-display-clickable/,
  );
  assert.match(
    css,
    /\.pwc-time-display-group:has\(\.pwc-time-display-clickable:hover\)\s+#pwc-finish-time-badge\.pwc-time-display-clickable/,
  );
  assert.equal(/\.pwc-time-display-group\s+#(?:current-time-placeholder|total-time-placeholder|pwc-finish-time-badge)\.pwc-time-display-clickable:hover/.test(css), false);
  assert.match(css, /\.vjs-control-bar\s+\.pwc-time-display-clickable:hover/);

  // 1. Caught-up live stream matching pages/live.html
  const caughtUpHtml = `<!doctype html>
  <html>
    <body>
      <div id="video-player-container">
        <div class="video-js vjs-live vjs-liveui vjs-live-streaming" id="vjs_video_3">
          <video id="video-player" src="https://example.com/live.m3u8"></video>
          <div id="progress-placeholder" class="relative">
            <div class="flex justify-between gap-4 items-center px-[24px] mb-4 pb-[16px]">
              <div class="flex space-x-2 items-center flex-1 min-w-0">
                <div class="flex items-center">
                  <button type="button" aria-label="Watching live" tabindex="0" class="cursor-pointer text-white flex items-center mr-1"></button>
                  <div id="current-time-placeholder" class="font-semibold min-w-8 text-base !ml-1"><div class="vjs-current-time vjs-time-control vjs-control"><span class="vjs-current-time-display">13:22</span></div></div>
                  <div id="total-time-placeholder" class="ml-1 w-0 h-0 opacity-0 overflow-hidden">/<div class="vjs-duration vjs-time-control vjs-control"><span class="vjs-duration-display">-:-:-</span></div></div>
                </div>
              </div>
            </div>
            <div id="progress-control" class="vjs-progress-control"></div>
          </div>
          <div id="footer-right-section">
            <button id="setting-icon" type="button">Settings</button>
          </div>
        </div>
      </div>
    </body>
  </html>`;

  const { dom: liveDom } = createDom(caughtUpHtml, {
    url: 'https://www.pw.live/watch/?type=live',
    runScripts: true,
  });
  try {
    const win = liveDom.window;
    const doc = win.document;
    const video = doc.getElementById('video-player');
    Object.defineProperty(video, 'duration', { value: 804, configurable: true });
    Object.defineProperty(video, 'currentTime', { value: 802, configurable: true, writable: true });
    Object.defineProperty(video, 'seekable', {
      value: { length: 1, start: () => 0, end: () => 804 },
      configurable: true,
    });

    const mock = createChromeMock({
      extensionEnabled: true,
      timeDisplayMode: 'simple',
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());

    await waitFor(() => doc.getElementById('pwc-finish-time-badge'));
    const curEl = doc.getElementById('current-time-placeholder');
    const totEl = doc.getElementById('total-time-placeholder');
    const group = curEl.parentElement;
    const watchingBtn = group.querySelector('button[aria-label="Watching live"]');
    const badge = () => doc.getElementById('pwc-finish-time-badge');

    // Caught up on live in 'simple': native time stays visible, badge hidden, no empty state
    assert.equal(doc.documentElement.classList.contains('pwc-hide-timetext'), false);
    assert.equal(doc.documentElement.classList.contains('pwc-time-mode-none'), false);
    assert.notEqual(curEl.style.display, 'none');
    assert.equal(badge().style.display, 'none');
    assert.equal(group.classList.contains('pwc-time-display-empty'), false);
    assert.equal(group.classList.contains('pwc-time-badge-visible'), false);

    // Hover pill & tooltip scoped strictly to #current-time-placeholder (not host, not button, not w-0 total)
    assert.equal(group.classList.contains('pwc-time-display-clickable'), false);
    assert.equal(group.getAttribute('title'), null);
    assert.equal(watchingBtn.classList.contains('pwc-time-display-clickable'), false);
    assert.equal(watchingBtn.getAttribute('title'), null);
    assert.equal(totEl.classList.contains('pwc-time-display-clickable'), false);
    assert.equal(curEl.classList.contains('pwc-time-display-clickable'), true);
    assert.equal(curEl.getAttribute('title'), 'Click to change time display');

    // 'detailed' behaves the same on caught-up live
    mock.emitChange({ timeDisplayMode: 'detailed' });
    await tick(20);
    assert.equal(doc.documentElement.classList.contains('pwc-hide-timetext'), false);
    assert.notEqual(curEl.style.display, 'none');
    assert.equal(badge().style.display, 'none');
    assert.equal(group.classList.contains('pwc-time-badge-visible'), false);

    // 'none' adds both pwc-hide-timetext and pwc-time-mode-none, removes badge & clickable cues
    mock.emitChange({ timeDisplayMode: 'none' });
    await waitFor(
      () =>
        !badge() &&
        doc.documentElement.classList.contains('pwc-hide-timetext') &&
        doc.documentElement.classList.contains('pwc-time-mode-none'),
    );
    assert.equal(curEl.classList.contains('pwc-time-display-clickable'), false);
    assert.equal(group.classList.contains('pwc-time-display-clickable'), false);
    assert.equal(group.classList.contains('pwc-time-badge-visible'), false);

    mock.emitChange({ extensionEnabled: false });
    await waitFor(() => !doc.documentElement.classList.contains('pwc-time-mode-none'));
    await tick(20);
  } finally {
    liveDom.window.close();
  }

  // 2. Behind-live stream matching pages/live1.html (Go Live button, 8:24 of 14:11)
  const behindHtml = `<!doctype html>
  <html>
    <body>
      <div id="video-player-container">
        <div class="video-js vjs-live vjs-liveui vjs-live-streaming" id="vjs_video_3">
          <video id="video-player" src="https://example.com/live.m3u8"></video>
          <div id="progress-placeholder" class="relative">
            <div class="flex justify-between gap-4 items-center px-[24px] mb-4 pb-[16px]">
              <div class="flex space-x-2 items-center flex-1 min-w-0">
                <div class="flex items-center">
                  <button type="button" aria-label="Go live" tabindex="0" class="cursor-pointer text-white">Go Live</button>
                  <div id="current-time-placeholder" class="font-semibold min-w-8 text-base !ml-1"><div class="vjs-current-time vjs-time-control vjs-control"><span class="vjs-current-time-display">8:24</span></div></div>
                  <div id="total-time-placeholder" class="ml-1 w-0 h-0 opacity-0 overflow-hidden">/<div class="vjs-duration vjs-time-control vjs-control"><span class="vjs-duration-display">-:-:-</span></div></div>
                </div>
              </div>
            </div>
            <div id="progress-control" class="vjs-progress-control"></div>
          </div>
          <div id="footer-right-section">
            <button id="setting-icon" type="button">Settings</button>
          </div>
        </div>
      </div>
    </body>
  </html>`;

  const { dom: live1Dom } = createDom(behindHtml, {
    url: 'https://www.pw.live/watch/?type=live',
    runScripts: true,
  });
  try {
    const win = live1Dom.window;
    const doc = win.document;
    const video = doc.getElementById('video-player');
    let mockSeekable = { length: 1, start: () => 0, end: () => 851 }; // 14:11
    let mockDuration = 851;
    let mockCurrentTime = 504; // 8:24 -> 347s behind (~6m)
    Object.defineProperty(video, 'duration', { get: () => mockDuration, configurable: true });
    Object.defineProperty(video, 'currentTime', {
      get: () => mockCurrentTime,
      set: (v) => { mockCurrentTime = v; },
      configurable: true,
    });
    Object.defineProperty(video, 'seekable', { get: () => mockSeekable, configurable: true });

    const mock = createChromeMock({
      extensionEnabled: true,
      timeDisplayMode: 'simple',
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());

    await waitFor(() => doc.getElementById('pwc-finish-time-badge')?.style.display === 'inline-flex');
    const curEl = doc.getElementById('current-time-placeholder');
    const totEl = doc.getElementById('total-time-placeholder');
    const group = curEl.parentElement;
    const goLiveBtn = group.querySelector('button[aria-label="Go live"]');
    const badge = () => doc.getElementById('pwc-finish-time-badge');

    // In 'simple' & 'detailed' on behind-live stream: native time stays visible AND shows "| -6m behind"
    for (const mode of ['default-simple', 'default-detailed', 'simple', 'detailed']) {
      mock.emitChange({ timeDisplayMode: mode });
      await waitFor(() => badge()?.style.display === 'inline-flex');
      assert.equal(doc.documentElement.classList.contains('pwc-hide-timetext'), false, `${mode} should keep live time visible`);
      assert.equal(badge().classList.contains('pwc-finish-has-sep'), true, `${mode} should show '|'`);
      assert.equal(badge().querySelector('.pwc-finish-sep').textContent, '|');
      assert.equal(badge().querySelector('.pwc-finish-prefix').textContent, '-6m behind');
      assert.equal(badge().classList.contains('pwc-time-display-clickable'), true);
      assert.equal(badge().getAttribute('title'), 'Click to change time display');
      assert.equal(curEl.classList.contains('pwc-time-display-clickable'), true);
      assert.equal(totEl.classList.contains('pwc-time-display-clickable'), false);
      assert.equal(group.classList.contains('pwc-time-display-clickable'), false);
      assert.equal(goLiveBtn.classList.contains('pwc-time-display-clickable'), false);
      assert.equal(goLiveBtn.getAttribute('title'), null);
      assert.equal(group.classList.contains('pwc-time-badge-visible'), true);
    }

    // Clicking Go Live works normally (does not cycle time display)
    let goLiveClicks = 0;
    goLiveBtn.addEventListener('click', () => { goLiveClicks += 1; });
    mock.sets.length = 0;
    goLiveBtn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(goLiveClicks, 1);
    assert.equal(mock.sets.filter((s) => 'timeDisplayMode' in s).length, 0);

    // Clicking #current-time-placeholder cycles with preventDefault & stopPropagation
    let parentClicks = 0;
    group.parentElement.addEventListener('click', () => { parentClicks += 1; });
    mock.sets.length = 0;
    const cycleEvt = new win.MouseEvent('click', { bubbles: true, cancelable: true });
    assert.equal(curEl.dispatchEvent(cycleEvt), false);
    assert.equal(parentClicks, 0);
    assert.deepEqual(mock.sets.filter((s) => 'timeDisplayMode' in s), [{ timeDisplayMode: 'default' }]);
    mock.emitChange({ timeDisplayMode: 'default' });
    await waitFor(() => !badge());
    assert.equal(group.classList.contains('pwc-time-badge-visible'), false);

    // Go Live button visible with unknown / <= 25s lag -> shows "| Behind Live"
    mock.emitChange({ timeDisplayMode: 'default-simple' });
    await waitFor(() => badge()?.style.display === 'inline-flex');
    mockSeekable = { length: 0, start: () => 0, end: () => 0 };
    mockDuration = Infinity;
    video.dispatchEvent(new win.Event('timeupdate'));
    await waitFor(() => badge()?.querySelector('.pwc-finish-prefix').textContent === 'Behind Live');
    assert.equal(badge().querySelector('.pwc-finish-sep').textContent, '|');
    assert.equal(group.classList.contains('pwc-time-badge-visible'), true);

    // 'none' hides Go Live button via pwc-time-mode-none root class and clears badge-visible
    mock.emitChange({ timeDisplayMode: 'none' });
    await waitFor(() => doc.documentElement.classList.contains('pwc-time-mode-none') && !badge());
    assert.equal(group.classList.contains('pwc-time-badge-visible'), false);

    // timeDisplayEnabled: false disables the entire feature on live pages (leaves Go Live & native time untouched)
    mock.emitChange({ timeDisplayEnabled: false });
    await waitFor(
      () =>
        !doc.documentElement.classList.contains('pwc-time-mode-none') &&
        !doc.documentElement.classList.contains('pwc-hide-timetext') &&
        !group.classList.contains('pwc-time-display-group'),
    );
    assert.equal(badge(), null);
    assert.equal(curEl.classList.contains('pwc-time-display-clickable'), false);
    assert.equal(curEl.getAttribute('title'), null);
    assert.equal(group.classList.contains('pwc-time-display-clickable'), false);
    assert.equal(group.classList.contains('pwc-time-badge-visible'), false);

    // Turning timeDisplayEnabled back ON restores 'none' behavior
    mock.emitChange({ timeDisplayEnabled: true });
    await waitFor(
      () =>
        doc.documentElement.classList.contains('pwc-time-mode-none') &&
        doc.documentElement.classList.contains('pwc-hide-timetext'),
    );

    mock.emitChange({ extensionEnabled: false });
    await waitFor(() => !doc.documentElement.classList.contains('pwc-time-mode-none'));
    assert.equal(group.classList.contains('pwc-time-badge-visible'), false);
    await tick(20);
  } finally {
    live1Dom.window.close();
  }
});

test('timeDisplayEnabled: false leaves recorded player time completely untouched and re-enables cleanly', async () => {
  const html = `<!doctype html>
  <html>
    <body>
      <div id="video-player-container">
        <div class="video-js" id="vjs_video_3">
          <video id="video-player" src="https://example.com/lecture.mp4"></video>
          <div id="progress-placeholder" class="relative">
            <div class="flex items-center">
              <div id="current-time-placeholder">10:00</div>
              <div id="total-time-placeholder">/ 20:00</div>
            </div>
            <div id="progress-control" class="vjs-progress-control"></div>
          </div>
          <div id="footer-right-section">
            <button id="setting-icon" type="button">Settings</button>
          </div>
        </div>
      </div>
    </body>
  </html>`;

  const { dom } = createDom(html, {
    url: 'https://www.pw.live/watch/?type=recorded',
    runScripts: true,
  });
  try {
    const win = dom.window;
    const doc = win.document;
    const video = doc.getElementById('video-player');
    Object.defineProperty(video, 'duration', { value: 1200, configurable: true });
    Object.defineProperty(video, 'currentTime', { value: 600, configurable: true });

    const mock = createChromeMock({
      extensionEnabled: true,
      timeDisplayEnabled: true,
      timeDisplayMode: 'simple',
    });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());

    await waitFor(() => doc.getElementById('pwc-finish-time-badge')?.style.display === 'inline-flex');
    const curEl = doc.getElementById('current-time-placeholder');
    const totEl = doc.getElementById('total-time-placeholder');
    const group = curEl.parentElement;

    assert.ok(doc.documentElement.classList.contains('pwc-hide-timetext'));
    assert.ok(group.classList.contains('pwc-time-display-group'));
    assert.ok(group.classList.contains('pwc-time-badge-visible'));

    // Toggle OFF: remove badge, clear all pwc- classes/title, restore native time, block click-to-cycle
    mock.emitChange({ timeDisplayEnabled: false });
    await waitFor(
      () =>
        !doc.getElementById('pwc-finish-time-badge') &&
        !doc.documentElement.classList.contains('pwc-hide-timetext') &&
        !group.classList.contains('pwc-time-display-group'),
    );
    assert.equal(doc.documentElement.classList.contains('pwc-time-mode-none'), false);
    assert.equal(group.classList.contains('pwc-time-display-clickable'), false);
    assert.equal(group.classList.contains('pwc-time-badge-visible'), false);
    assert.equal(group.classList.contains('pwc-time-display-empty'), false);
    assert.equal(group.classList.contains('pwc-time-compact'), false);
    assert.equal(group.getAttribute('title'), null);
    assert.notEqual(curEl.style.display, 'none');
    assert.notEqual(totEl.style.display, 'none');

    mock.sets.length = 0;
    curEl.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(mock.sets.filter((s) => 'timeDisplayMode' in s).length, 0);

    // Toggle back ON: restores badge, hiding, classes, and click-to-cycle
    mock.emitChange({ timeDisplayEnabled: true });
    await waitFor(() => doc.getElementById('pwc-finish-time-badge')?.style.display === 'inline-flex');
    assert.ok(doc.documentElement.classList.contains('pwc-hide-timetext'));
    assert.ok(group.classList.contains('pwc-time-display-group'));
    assert.ok(group.classList.contains('pwc-time-display-clickable'));

    mock.emitChange({ extensionEnabled: false });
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
