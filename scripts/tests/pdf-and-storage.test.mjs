import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  createChromeMock,
  createDom,
  getBridgeBundle,
  getContentBundle,
  loadCjs,
  rootDir,
  tick,
  withJsdomGlobals,
} from './helpers.mjs';

test('PDF URL allowlist accepts valid HTTPS PDFs/base64 and blocks unsafe URLs', () => {
  const { extractPdfUrlFromNotesUrl } = loadCjs('src/shared/pdf.ts');

  const pwPdf =
    'https://static.pw.live/5eb393ee95fab7468a79d189/ADMIN/4043a0c4-faa9-4c4a-9445-08ab030723ff.pdf';
  const cdnPdf = 'https://d2bps9p1kiy4ka.cloudfront.net/lecture/notes.pdf?Signature=abc';
  const base64Pdf = Buffer.from(pwPdf, 'utf8').toString('base64');

  assert.equal(
    extractPdfUrlFromNotesUrl('https://www.pw.live/study-v2/notes?pdf=https://example.com'),
    null,
  );
  assert.equal(
    extractPdfUrlFromNotesUrl('https://www.pw.live/study-v2/notes?pdf=http://static.pw.live/file.pdf'),
    null,
  );
  assert.equal(
    extractPdfUrlFromNotesUrl('https://www.pw.live/study-v2/notes?pdf=https://evil-pw.live/file'),
    null,
  );
  assert.equal(
    extractPdfUrlFromNotesUrl(
      `https://www.pw.live/study-v2/notes?pdf=${pwPdf}&permissions=eyJkb3dubG9hZCI6dHJ1ZSwicHJpbnQiOnRydWV9`,
    ),
    pwPdf,
  );
  assert.equal(
    extractPdfUrlFromNotesUrl(`https://www.pw.live/study-v2/notes?pdf=${cdnPdf}`),
    cdnPdf,
  );
  assert.equal(
    extractPdfUrlFromNotesUrl(`https://www.pw.live/study-v2/notes?pdf=${encodeURIComponent(base64Pdf)}`),
    pwPdf,
  );
  assert.equal(
    extractPdfUrlFromNotesUrl('https://www.pw.live/study-v2/notes?pdf=https://static.pw.live/viewer'),
    'https://static.pw.live/viewer',
  );
});

test('engine-bridge clears stale PDF flag, scopes fetch wrapper to notes, and avoids clobbering', async () => {
  const bridgeBundle = getBridgeBundle();
  const openedUrls = [];
  const navigationErrors = [];
  let underlyingFetchCalls = 0;

  const { dom, jsdomErrors } = createDom('<!DOCTYPE html><html><body></body></html>', {
    url: 'https://www.pw.live/study-v2/notes?contentId=abc123',
    runScripts: true,
    onJsdomError: (err) => {
      if (String(err?.message || '').includes('Not implemented: navigation')) {
        navigationErrors.push(String(err.message));
      }
    },
  });

  try {
    const win = dom.window;
    win.localStorage.setItem('pwc_native_pdf_viewer', 'true');
    win.open = (u) => {
      openedUrls.push(String(u));
      return null;
    };
    const origFetch = () => {
      underlyingFetchCalls += 1;
      return Promise.resolve({ ok: true });
    };
    win.fetch = origFetch;
    win.eval(bridgeBundle);

    assert.equal(win.localStorage.getItem('pwc_native_pdf_viewer'), null);
    assert.equal(navigationErrors.length, 0);
    assert.equal(win.fetch, origFetch, 'window.fetch must stay untouched while nativePdfViewer is off');

    win.dispatchEvent(new win.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: true } }));
    win.open('/study-v2/notes?pdf=https://static.pw.live/lecture.pdf');
    win.open('/study-v2/notes?pdf=https://example.com');
    assert.deepEqual(openedUrls, [
      'https://static.pw.live/lecture.pdf',
      '/study-v2/notes?pdf=https://example.com',
    ]);

    let pendingSettled = false;
    const redirectPromise = win.fetch('https://static.pw.live/admin/test-notes.pdf');
    assert.equal(typeof redirectPromise?.then, 'function');
    redirectPromise.then(
      () => { pendingSettled = true; },
      () => { pendingSettled = true; },
    );
    await tick(10);
    assert.equal(pendingSettled, false, 'Redirected PDF fetch should stay pending');
    assert.equal(navigationErrors.length, 1);
    assert.equal(underlyingFetchCalls, 0);

    win.dispatchEvent(new win.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: false } }));
    assert.equal(win.fetch, origFetch);

    win.dispatchEvent(new win.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: true } }));
    win.history.pushState({}, '', '/watch/?batchSlug=test-batch');
    assert.equal(win.fetch, origFetch, 'window.fetch must restore when leaving notes');
    win.history.pushState({}, '', '/study-v2/notes?contentId=abc123');
    assert.notEqual(win.fetch, origFetch, 'window.fetch must re-wrap on SPA return to notes');
    win.dispatchEvent(new win.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: false } }));
    assert.equal(win.fetch, origFetch);

    win.dispatchEvent(new win.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: true } }));
    const prevWrappedFetch = win.fetch;
    const thirdPartyFetch = (...args) => prevWrappedFetch(...args);
    win.fetch = thirdPartyFetch;
    win.dispatchEvent(new win.CustomEvent('PWC_SET_NATIVE_PDF_VIEWER', { detail: { enabled: false } }));
    assert.equal(win.fetch, thirdPartyFetch, 'Disabling must not overwrite another script fetch wrapper');

    await win.fetch('https://static.pw.live/admin/test-notes.pdf');
    assert.equal(navigationErrors.length, 1);
    assert.equal(underlyingFetchCalls, 1);

    const unexpectedErrors = jsdomErrors.filter(
      (err) => !String(err?.message || '').includes('Not implemented: navigation'),
    );
    assert.deepEqual(unexpectedErrors, []);
  } finally {
    dom.window.close();
  }
});

test('video player features stay asleep on notes pages when no player is present', async () => {
  const { dom, jsdomErrors } = createDom('<!DOCTYPE html><html><body><div id="root"></div></body></html>', {
    url: 'https://www.pw.live/study-v2/notes?pdf=https://static.pw.live/notes.pdf',
    runScripts: true,
  });
  try {
    const win = dom.window;
    const mock = createChromeMock({ extensionEnabled: true, nativePdfViewer: false });
    win.chrome = mock.chrome;
    win.eval(getContentBundle());
    await tick(40);
    assert.equal(win.document.getElementById('pwc-speed-control'), null);
    assert.equal(win.document.getElementById('pwc-engine-bridge-script'), null);
    assert.equal(win.document.getElementById('pwc-controls-tray'), null);
    assert.equal(win.document.documentElement.classList.contains('pwc-hide-timeline'), false);
    assert.deepEqual(jsdomErrors, []);
  } finally {
    dom.window.close();
  }
});

test('strict backup validation, legacy hideSpeed import, and thin bar bounds', async () => {
  const mock = createChromeMock(
    { preferredSpeed: 1.5, installDate: 123456, hideSpeed: true },
    { manifestVersion: '1.1.1.3' },
  );
  const { dom } = createDom('<!doctype html><html><body></body></html>');

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async () => {
    const { validateSettingsString, exportSettings, importSettings, sanitizeThinBarHeight } =
      loadCjs({
        stdin: {
          contents: `
            export * from './src/shared/storage';
            export { sanitizeThinBarHeight } from './src/shared/colors';
          `,
        },
      });

    const exported = await exportSettings();
    assert.equal(exported.version, '1.1.1.3');
    assert.equal(exported.settings.preferredSpeed, 1.5);
    assert.equal('installDate' in exported.settings, false);

    const badCases = [
      [JSON.stringify({ preferredSpeed: '1.5' }), 'preferredSpeed'],
      [JSON.stringify({ holdSpaceSpeedUp: 'false' }), 'holdSpaceSpeedUp'],
      [JSON.stringify({ holdSpaceSpeed: 0 }), 'holdSpaceSpeed'],
      [JSON.stringify({ snapPoints: [2.0, 1.5, 2.5, 3.0] }), 'snapPoints'],
      [JSON.stringify({ holdSpeedKey: 'c' }), 'c'],
      [JSON.stringify({ hideSpeed: 'true' }), 'hideSpeed'],
    ];
    for (const [raw, expectedHint] of badCases) {
      const res = validateSettingsString(raw);
      assert.equal(res.valid, false, `Expected invalid backup to fail: ${raw}`);
      assert.ok(
        (res.error || '').toLowerCase().includes(expectedHint.toLowerCase()),
        `Expected error for ${raw} to mention "${expectedHint}", got "${res.error}"`,
      );
    }

    const legacyRes = validateSettingsString(
      JSON.stringify({ version: '1.1.1.2', settings: { hideSpeed: true, preferredSpeed: 1.7 } }),
    );
    assert.equal(legacyRes.valid, true);
    assert.equal(legacyRes.count, 1);
    assert.equal(legacyRes.settings.preferredSpeed, 1.7);
    assert.equal('hideSpeed' in legacyRes.settings, false);
    assert.equal('videoSpeedEnabled' in legacyRes.settings, false);

    await importSettings(legacyRes.settings);
    assert.ok(mock.removes.includes('hideSpeed'), 'importSettings should remove legacy hideSpeed key');

    const onlyLegacy = validateSettingsString(JSON.stringify({ hideSpeed: true }));
    assert.equal(onlyLegacy.valid, false);
    assert.ok((onlyLegacy.error || '').includes('hideSpeed'));

    assert.equal(sanitizeThinBarHeight(null), 3);
    assert.equal(sanitizeThinBarHeight(false), 3);
    assert.equal(sanitizeThinBarHeight(''), 3);
    assert.equal(sanitizeThinBarHeight('   '), 3);
    assert.equal(sanitizeThinBarHeight(NaN), 3);
    assert.equal(sanitizeThinBarHeight(0), 1);
    assert.equal(sanitizeThinBarHeight(-5), 1);
    assert.equal(sanitizeThinBarHeight(99), 8);
    assert.equal(sanitizeThinBarHeight(6), 6);
  });
});

test('Time Display legacy migration covers all 6 combinations, defaults, loadSettings, initState, and backup import', async () => {
  const td = loadCjs('src/shared/time-display.ts');

  // Brand-new install (no timeDisplayMode, no legacy keys) -> undefined -> defaults to 'default-simple'
  assert.equal(td.migrateLegacyTimeDisplay({}), undefined);
  assert.equal(td.migrateLegacyTimeDisplay({ hideTimeText: undefined }), undefined);
  assert.equal(td.DEFAULT_TIME_DISPLAY_MODE, 'default-simple');

  // Already migrated value wins
  assert.equal(td.migrateLegacyTimeDisplay({ timeDisplayMode: 'detailed', hideTimeText: false }), 'detailed');

  // All 6 legacy combinations
  const combos = [
    [{ hideTimeText: true, lectureTimeEnabled: false }, 'none'],
    [{ hideTimeText: true, showFinishTime: false }, 'none'],
    [{ hideTimeText: false, lectureTimeEnabled: false }, 'default'],
    [{ hideTimeText: false, showFinishTime: false }, 'default'],
    [{ hideTimeText: false, lectureTimeEnabled: true, showFinishTime: true, finishTimeFormat: 'clock' }, 'default-simple'],
    [{ hideTimeText: false, lectureTimeEnabled: true, showFinishTime: true, finishTimeFormat: 'full' }, 'default-detailed'],
    [{ hideTimeText: true, lectureTimeEnabled: true, showFinishTime: true, finishTimeFormat: 'clock' }, 'simple'],
    [{ hideTimeText: true, lectureTimeEnabled: true, showFinishTime: true, finishTimeFormat: 'full' }, 'detailed'],
    // Partial legacy payloads apply legacy defaults
    [{ showLiveCatchUp: true }, 'default-simple'],
    [{ finishTimeFormat: 'full' }, 'default-detailed'],
    [{ hideTimeText: true }, 'simple'],
  ];
  for (const [raw, expected] of combos) {
    assert.equal(td.migrateLegacyTimeDisplay(raw), expected, `Failed for ${JSON.stringify(raw)}`);
  }

  // loadSettings() migrates legacy keys, strips them from returned object, persists timeDisplayMode, and removes legacy keys
  const legacyMock = createChromeMock({
    hideTimeText: true,
    lectureTimeEnabled: true,
    showFinishTime: true,
    finishTimeFormat: 'full',
    showLiveCatchUp: false,
  });
  const { dom } = createDom('<!doctype html><html><body></body></html>');
  await withJsdomGlobals(dom, { chrome: legacyMock.chrome }, async () => {
    const { loadSettings, validateSettingsString, importSettings } = loadCjs('src/shared/storage.ts');
    const loaded = await loadSettings();
    assert.equal(loaded.timeDisplayMode, 'detailed');
    assert.equal(loaded.timeDisplayEnabled, true);
    for (const key of td.LEGACY_TIME_DISPLAY_KEYS) {
      assert.equal(key in loaded, false, `Returned settings leaked legacy key ${key}`);
    }
    assert.ok(
      legacyMock.sets.some((s) => s.timeDisplayMode === 'detailed' && s.timeDisplayEnabled === true),
    );
    for (const key of td.LEGACY_TIME_DISPLAY_KEYS) {
      assert.ok(legacyMock.removes.includes(key), `loadSettings() should remove legacy key ${key}`);
    }

    // Old backup import migrates legacy keys cleanly
    const migratedBackup = validateSettingsString(
      JSON.stringify({
        version: '1.1.3.0',
        settings: {
          hideTimeText: true,
          lectureTimeEnabled: true,
          showFinishTime: true,
          finishTimeFormat: 'clock',
        },
      }),
    );
    assert.equal(migratedBackup.valid, true);
    assert.equal(migratedBackup.settings.timeDisplayMode, 'simple');
    for (const key of td.LEGACY_TIME_DISPLAY_KEYS) {
      assert.equal(key in migratedBackup.settings, false);
    }

    // Invalid timeDisplayEnabled, timeDisplayMode, and legacy values are rejected clearly
    const badEnabled = validateSettingsString(JSON.stringify({ timeDisplayEnabled: 'false' }));
    assert.equal(badEnabled.valid, false);
    assert.ok((badEnabled.error || '').includes('timeDisplayEnabled'));

    const validEnabled = validateSettingsString(JSON.stringify({ timeDisplayEnabled: false }));
    assert.equal(validEnabled.valid, true);
    assert.equal(validEnabled.settings.timeDisplayEnabled, false);

    const badMode = validateSettingsString(JSON.stringify({ timeDisplayMode: 'bogus' }));
    assert.equal(badMode.valid, false);
    assert.ok((badMode.error || '').includes('timeDisplayMode'));

    const badLegacyFormat = validateSettingsString(JSON.stringify({ finishTimeFormat: 'verbose' }));
    assert.equal(badLegacyFormat.valid, false);
    assert.ok((badLegacyFormat.error || '').includes('finishTimeFormat'));

    const badLegacyBool = validateSettingsString(JSON.stringify({ hideTimeText: 'yes' }));
    assert.equal(badLegacyBool.valid, false);
    assert.ok((badLegacyBool.error || '').includes('hideTimeText'));

    // importSettings cleans up legacy keys
    legacyMock.removes.length = 0;
    await importSettings({ timeDisplayMode: 'default-detailed' });
    for (const key of td.LEGACY_TIME_DISPLAY_KEYS) {
      assert.ok(legacyMock.removes.includes(key), `importSettings() should remove legacy key ${key}`);
    }
  });

  // Brand-new install via loadSettings() defaults to 'default-simple' without writing migration
  const freshMock = createChromeMock({});
  const { dom: freshDom } = createDom('<!doctype html><html><body></body></html>');
  await withJsdomGlobals(freshDom, { chrome: freshMock.chrome }, async () => {
    const { loadSettings } = loadCjs('src/shared/storage.ts');
    const loaded = await loadSettings();
    assert.equal(loaded.timeDisplayMode, 'default-simple');
    assert.equal(loaded.timeDisplayEnabled, true);
    assert.equal(freshMock.sets.length, 0);
  });

  // Content initState() migrates legacy keys and removes them
  const contentLegacyMock = createChromeMock({
    hideTimeText: false,
    lectureTimeEnabled: true,
    showFinishTime: false,
  });
  const { dom: contentDom } = createDom('<!doctype html><html><body></body></html>');
  await withJsdomGlobals(contentDom, { chrome: contentLegacyMock.chrome }, async () => {
    const { initState, state } = loadCjs('src/content/state.ts');
    await new Promise((resolve) => initState(resolve));
    assert.equal(state.timeDisplayMode, 'default');
    assert.equal(state.timeDisplayEnabled, true);
    assert.ok(
      contentLegacyMock.sets.some(
        (s) => s.timeDisplayMode === 'default' && s.timeDisplayEnabled === true,
      ),
    );
    for (const key of td.LEGACY_TIME_DISPLAY_KEYS) {
      assert.ok(contentLegacyMock.removes.includes(key), `initState() should remove legacy key ${key}`);
    }
  });
});

test('new default-ON toggles apply to fresh installs while background update migration preserves existing users', async () => {
  const { DEFAULT_SETTINGS } = loadCjs('src/shared/types.ts');
  const defaultOnKeys = [
    'constantVideoQuality',
    'enableInstantHide',
    'nativePdfViewer',
    'openDppInNewTab',
    'volumeScrollEnabled',
    'holdSpaceSpeedUp',
  ];
  for (const key of defaultOnKeys) {
    assert.equal(DEFAULT_SETTINGS[key], true, `Expected ${key} to default to true`);
  }
  assert.equal(DEFAULT_SETTINGS.pwDarkMode, false);
  assert.equal(DEFAULT_SETTINGS.preferredQuality, '720p');

  const bgSource = fs.readFileSync(path.join(rootDir, 'src/background.js'), 'utf8');

  function runBgInstall(initialData, details) {
    const store = { ...initialData };
    const sets = [];
    let onInstalledListener = null;
    const mockChrome = {
      runtime: {
        lastError: null,
        setUninstallURL: async () => {},
        onInstalled: {
          addListener(fn) {
            onInstalledListener = fn;
          },
        },
        onMessage: { addListener() {} },
      },
      storage: {
        local: {
          async get(keys) {
            const list = Array.isArray(keys) ? keys : [keys];
            const out = {};
            for (const k of list) {
              if (k in store) out[k] = store[k];
            }
            return out;
          },
          async set(obj) {
            sets.push(obj);
            Object.assign(store, obj);
          },
          async remove() {},
        },
      },
    };
    new Function('chrome', bgSource)(mockChrome);
    assert.equal(typeof onInstalledListener, 'function');
    onInstalledListener(details);
    return new Promise((resolve) => setTimeout(() => resolve({ store, sets }), 20));
  }

  // 1. Existing user updating: untouched keys are pinned to false, explicit true stays true
  const existing = await runBgInstall(
    { installDate: 12345, holdSpaceSpeedUp: true, nativePdfViewer: false },
    { reason: 'update' },
  );
  assert.equal(existing.store.holdSpaceSpeedUp, true);
  assert.equal(existing.store.nativePdfViewer, false);
  assert.equal(existing.store.constantVideoQuality, false);
  assert.equal(existing.store.enableInstantHide, false);
  assert.equal(existing.store.openDppInNewTab, false);
  assert.equal(existing.store.volumeScrollEnabled, false);
  assert.equal(existing.store.hasMigratedDefaultOnToggles, true);

  // 2. Fresh install: keys remain unset so defaults (true) apply, and flag is set
  const fresh = await runBgInstall({}, { reason: 'install' });
  for (const key of defaultOnKeys) {
    assert.equal(key in fresh.store, false, `Fresh install should not write ${key}`);
  }
  assert.equal(fresh.store.hasMigratedDefaultOnToggles, true);
  assert.ok(fresh.store.installDate > 0);

  // 3. Subsequent update after fresh install: flag prevents downgrading untouched keys to false
  const laterUpdate = await runBgInstall(fresh.store, { reason: 'update' });
  for (const key of defaultOnKeys) {
    assert.equal(key in laterUpdate.store, false, `Later update must not force ${key} to false`);
  }
});

test('background PWC_GET_PLATFORM detects Android via getPlatformInfo and omits/retries openerTabId', async () => {
  const bgSource = fs.readFileSync(path.join(rootDir, 'src/background.js'), 'utf8');
  const dppUrl = 'https://www.pw.live/practice-v2/dpp/6a1ade3101248195ba4cc4db?type=Start';

  function loadBg({ os, getPlatformInfoMode = 'callback', userAgent = 'Mozilla/5.0 (Windows NT 10.0)', onCreate } = {}) {
    let messageListener = null;
    const createdTabs = [];
    const mockChrome = {
      runtime: {
        lastError: null,
        onInstalled: { addListener() {} },
        onMessage: {
          addListener(fn) {
            messageListener = fn;
          },
        },
        ...(getPlatformInfoMode !== 'missing'
          ? {
              getPlatformInfo(cb) {
                if (getPlatformInfoMode === 'promise') {
                  return Promise.resolve({ os });
                }
                if (cb) cb({ os });
                return undefined;
              },
            }
          : {}),
      },
      tabs: {
        create(props, cb) {
          createdTabs.push(props);
          if (onCreate) {
            onCreate(props, cb, mockChrome);
            return;
          }
          if (cb) cb();
        },
      },
    };
    const mockNav = { userAgent };
    new Function('chrome', 'navigator', bgSource)(mockChrome, mockNav);
    assert.equal(typeof messageListener, 'function');
    return { messageListener, createdTabs, mockChrome };
  }

  // 1. Desktop-site spoofed UA still detected as Android via callback getPlatformInfo
  const androidBg = loadBg({ os: 'android' });
  let platformRes = null;
  androidBg.messageListener({ type: 'PWC_GET_PLATFORM' }, {}, (res) => {
    platformRes = res;
  });
  assert.deepEqual(platformRes, { isAndroid: true });

  // Android omits openerTabId when creating DPP tab
  let dppRes = null;
  androidBg.messageListener(
    { type: 'PWC_OPEN_DPP_TAB', url: dppUrl },
    { tab: { id: 7, index: 2 } },
    (res) => {
      dppRes = res;
    },
  );
  assert.deepEqual(androidBg.createdTabs, [{ url: dppUrl, active: true, index: 3 }]);
  assert.deepEqual(dppRes, { ok: true });

  // 2. Promise-only getPlatformInfo works and returns async true
  const promiseAndroidBg = loadBg({ os: 'android', getPlatformInfoMode: 'promise' });
  const asyncRes = await new Promise((resolve) => {
    const keepOpen = promiseAndroidBg.messageListener({ type: 'PWC_GET_PLATFORM' }, {}, resolve);
    assert.equal(keepOpen, true);
  });
  assert.deepEqual(asyncRes, { isAndroid: true });

  // 3. Missing getPlatformInfo falls back to navigator.userAgent
  const uaFallbackBg = loadBg({
    getPlatformInfoMode: 'missing',
    userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0',
  });
  let uaRes = null;
  uaFallbackBg.messageListener({ type: 'PWC_GET_PLATFORM' }, {}, (res) => {
    uaRes = res;
  });
  assert.deepEqual(uaRes, { isAndroid: true });

  // 4. Retry without openerTabId when tabs.create fails with runtime.lastError
  const retryErrBg = loadBg({
    os: 'win',
    onCreate(props, cb, mockChrome) {
      if (props.openerTabId !== undefined) {
        mockChrome.runtime.lastError = { message: 'Property openerTabId is unsupported' };
        cb();
        mockChrome.runtime.lastError = null;
      } else {
        mockChrome.runtime.lastError = null;
        cb();
      }
    },
  });
  let retryErrRes = null;
  retryErrBg.messageListener(
    { type: 'PWC_OPEN_DPP_TAB', url: dppUrl },
    { tab: { id: 9, index: 1 } },
    (res) => {
      retryErrRes = res;
    },
  );
  assert.deepEqual(retryErrBg.createdTabs, [
    { url: dppUrl, active: true, index: 2, openerTabId: 9 },
    { url: dppUrl, active: true, index: 2 },
  ]);
  assert.deepEqual(retryErrRes, { ok: true });

  // 5. Retry without openerTabId when tabs.create throws synchronously
  const retryThrowBg = loadBg({
    os: 'win',
    onCreate(props, cb) {
      if (props.openerTabId !== undefined) {
        throw new Error('Property openerTabId is unsupported');
      }
      cb();
    },
  });
  let retryThrowRes = null;
  retryThrowBg.messageListener(
    { type: 'PWC_OPEN_DPP_TAB', url: dppUrl },
    { tab: { id: 11, index: 0 } },
    (res) => {
      retryThrowRes = res;
    },
  );
  assert.deepEqual(retryThrowBg.createdTabs, [
    { url: dppUrl, active: true, index: 1, openerTabId: 11 },
    { url: dppUrl, active: true, index: 1 },
  ]);
  assert.deepEqual(retryThrowRes, { ok: true });
});

test('shared platform helper syncs pwc-android class and notifies listeners on async flip', async () => {
  const { dom } = createDom('<!doctype html><html><body></body></html>');
  const mockChrome = {
    runtime: {
      lastError: null,
      sendMessage(msg, cb) {
        assert.equal(msg.type, 'PWC_GET_PLATFORM');
        if (cb) {
          Promise.resolve().then(() => cb({ isAndroid: true }));
        }
      },
    },
  };

  await withJsdomGlobals(
    dom,
    {
      chrome: mockChrome,
      navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0' },
    },
    async () => {
      const platform = loadCjs('src/shared/platform.ts');
      assert.equal(platform.GET_PLATFORM_MESSAGE_TYPE, 'PWC_GET_PLATFORM');
      assert.equal(platform.ANDROID_HTML_CLASS, 'pwc-android');
      assert.equal(platform.isAndroidUserAgent(), false);
      assert.equal(platform.isAndroid(), false);

      const events = [];
      const unsubscribe = platform.onPlatformDetected((val) => events.push(val));

      const resolved = await platform.initPlatformDetection();
      assert.equal(resolved, true);
      assert.equal(platform.isAndroid(), true);
      assert.equal(dom.window.document.documentElement.classList.contains('pwc-android'), true);
      assert.deepEqual(events, [true]);

      unsubscribe();
      assert.equal(await platform.initPlatformDetection(), true);
      assert.deepEqual(events, [true]);
    },
  );
});
