import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createChromeMock,
  createDom,
  cssModuleStubPlugin,
  loadCjs,
  loadCjsAsync,
  tick,
  waitFor,
  withJsdomGlobals,
} from './helpers.mjs';

const pngStubPlugin = {
  name: 'png-dataurl',
  setup(build) {
    build.onLoad({ filter: /\.png$/ }, () => ({
      contents: 'export default "data:image/png;base64,";',
      loader: 'js',
    }));
  },
};

function makeAndroidChromeMock(initialData = {}, { includeGetBytesInUse = true } = {}) {
  const mock = createChromeMock(initialData);
  mock.chrome.runtime.getPlatformInfo = (cb) => {
    const info = { os: 'android', arch: 'arm' };
    if (typeof cb === 'function') cb(info);
    return Promise.resolve(info);
  };
  if (!includeGetBytesInUse) {
    delete mock.chrome.storage.local.getBytesInUse;
  }
  return mock;
}

test('Android platform detection (even with desktop UA) dims & locks off desktop-only settings without mutating storage', async () => {
  const initial = {
    videoSpeedEnabled: true,
    speedScrollEnabled: true,
    enableHotkeys: true,
    holdSpaceSpeedUp: true,
    enableSlideViewer: true,
    volumeScrollEnabled: true,
    autoHideControls: true,
    enableFocusShortcuts: true,
    autoPauseOnHide: true,
    nativePdfViewer: true,
    showDashboardScrollbars: true,
    showPopupScrollbar: true,
  };
  const mock = makeAndroidChromeMock(initial, { includeGetBytesInUse: false });
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/dashboard.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (_win, doc) => {
    const {
      h,
      render,
      initPlatformDetection,
      ANDROID_HTML_CLASS,
      initStore,
      SpeedTab,
      FocusTab,
      SettingsView,
      ImportModal,
    } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { ANDROID_HTML_CLASS, initPlatformDetection } from './src/shared/platform';
          import { initStore } from './src/popup/store';
          import { SpeedTab } from './src/shared/features/settings/SpeedTab';
          import { FocusTab } from './src/shared/features/settings/FocusTab';
          import { SettingsView } from './src/dashboard/components/SettingsView';
          import { ImportModal } from './src/dashboard/components/BackupModal';
          export {
            h,
            render,
            initPlatformDetection,
            ANDROID_HTML_CLASS,
            initStore,
            SpeedTab,
            FocusTab,
            SettingsView,
            ImportModal,
          };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin, pngStubPlugin],
    });

    const detected = await initPlatformDetection();
    assert.equal(detected, true);
    assert.equal(doc.documentElement.classList.contains(ANDROID_HTML_CLASS), true);

    await initStore();
    const mount = doc.getElementById('app');

    // 1. SpeedTab
    render(h(SpeedTab, null), mount);
    try {
      await waitFor(() => mount.querySelector('input[aria-label="Toggle Scroll to Adjust Speed"]'));
      const lockedLabels = [
        'Toggle Scroll to Adjust Speed',
        'Toggle Speed Keyboard Shortcuts',
        'Toggle Hold to Speed Up',
        'Toggle Timeline Slide Viewer (Fullscreen)',
        'Toggle Scroll to Adjust Volume',
      ];
      for (const aria of lockedLabels) {
        const input = mount.querySelector(`input[aria-label="${aria}"]`);
        assert.ok(input, `Missing ${aria}`);
        assert.equal(input.disabled, true, `${aria} must be disabled on Android`);
        assert.equal(input.checked, false, `${aria} must render unchecked on Android`);
        assert.ok(
          input.closest('[aria-disabled="true"]'),
          `${aria} row must carry aria-disabled="true"`,
        );
      }
      assert.ok((mount.textContent || '').includes('Desktop only'));

      // Native PDF Viewer & Auto-Pause remain enabled and checked
      for (const aria of [
        'Toggle Native Browser PDF Viewer',
        'Toggle Auto-pause on Tab Switch',
      ]) {
        const input = mount.querySelector(`input[aria-label="${aria}"]`);
        assert.ok(input, `Missing ${aria}`);
        assert.equal(input.disabled, false, `${aria} must stay enabled on Android`);
        assert.equal(input.checked, true, `${aria} must keep saved value on Android`);
      }
    } finally {
      render(null, mount);
    }

    // 2. FocusTab
    render(h(FocusTab, null), mount);
    try {
      await waitFor(() => mount.querySelector('input[aria-label="Toggle Enable Keyboard Shortcuts"]'));
      const shortcutsToggle = mount.querySelector(
        'input[aria-label="Toggle Enable Keyboard Shortcuts"]',
      );
      assert.equal(shortcutsToggle.disabled, true);
      assert.equal(shortcutsToggle.checked, false);

      const autoHideToggle = mount.querySelector('input[aria-label="Toggle Auto-Hide Controls & Cursor"]');
      assert.ok(autoHideToggle, 'Auto-Hide Controls & Cursor toggle must render on Android');
      assert.equal(autoHideToggle.disabled, true);
      assert.equal(autoHideToggle.checked, false);
      assert.ok(
        autoHideToggle.closest('[aria-disabled="true"]'),
        'Auto-Hide row must carry aria-disabled="true"',
      );
      const instantHideToggle = mount.querySelector('input[aria-label="Toggle Instant Hide Button"]');
      assert.ok(instantHideToggle, 'Instant Hide Button must stay enabled on Android');
      assert.equal(instantHideToggle.disabled, false);
    } finally {
      render(null, mount);
    }

    // 3. SettingsView: scrollbar toggles locked off + storage meter fallback computes real bytes
    render(h(SettingsView, null), mount);
    try {
      await waitFor(() => mount.querySelector('input[aria-label="Toggle Dashboard Scrollbar"]'));
      for (const aria of ['Toggle Dashboard Scrollbar', 'Toggle Popup Scrollbar']) {
        const input = mount.querySelector(`input[aria-label="${aria}"]`);
        assert.ok(input);
        assert.equal(input.disabled, true);
        assert.equal(input.checked, false);
      }
      await waitFor(() => !(mount.textContent || '').includes('0 B'));
      assert.ok(
        (mount.textContent || '').includes('B') || (mount.textContent || '').includes('KB'),
        'Storage meter should show non-zero usage when getBytesInUse is missing',
      );
    } finally {
      render(null, mount);
    }

    // 4. BackupModal file picker accept broadened on Android
    render(h(ImportModal, { open: true, onClose: () => {} }), mount);
    try {
      const fileInput = await waitFor(() => mount.querySelector('input[type="file"]'));
      assert.ok(fileInput.accept.includes('application/json'));
      assert.ok(fileInput.accept.includes('*/*'));
    } finally {
      render(null, mount);
      await tick(25);
    }

    // None of the locked-off controls mutated storage
    assert.equal(mock.sets.length, 0);
  });
});

test('dashboard MOBILE_QUERY includes short landscape phones', () => {
  const store = loadCjs('src/dashboard/store.ts');
  assert.ok(store.MOBILE_QUERY.includes('max-width: 640px'));
  assert.ok(store.MOBILE_QUERY.includes('max-width: 960px'));
  assert.ok(store.MOBILE_QUERY.includes('max-height: 520px'));
});

test('scrollbars helper keeps scrollbars visible on Android even when stored preference hides them', async () => {
  const mock = makeAndroidChromeMock({
    showDashboardScrollbars: false,
    showPopupScrollbar: false,
  });
  const { dom } = createDom('<!DOCTYPE html><html><body></body></html>', {
    url: 'https://example.invalid/dashboard.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (_win, doc) => {
    const {
      initPlatformDetection,
      initDashboardScrollbars,
      initPopupScrollbars,
    } = await loadCjsAsync({
      stdin: {
        contents: `
          export { initPlatformDetection } from './src/shared/platform';
          export { initDashboardScrollbars, initPopupScrollbars } from './src/shared/scrollbars';
        `,
        loader: 'ts',
      },
    });

    await initPlatformDetection();
    await initDashboardScrollbars();
    await initPopupScrollbars();

    assert.equal(doc.body.classList.contains('hide-dashboard-scrollbars'), false);
    assert.equal(doc.body.classList.contains('show-dashboard-scrollbars'), true);
    assert.equal(doc.body.classList.contains('hide-popup-scrollbar'), false);
    assert.equal(doc.body.classList.contains('show-popup-scrollbar'), true);
    assert.equal(mock.sets.length, 0);
  });
});
