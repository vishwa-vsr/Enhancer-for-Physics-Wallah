import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  createChromeMock,
  createDom,
  cssModuleStubPlugin,
  loadCjs,
  loadCjsAsync,
  parseCssRules,
  rootDir,
  waitFor,
  withJsdomGlobals,
} from './helpers.mjs';

function findRule(rules, selector) {
  const normalized = selector.replace(/\s+/g, ' ').trim();
  return rules.find((rule) => rule.selectors.includes(normalized));
}

test('default settings and constants include dark overlay defaults', () => {
  const { DEFAULT_SETTINGS, CONTENT_STORAGE_KEYS } = loadCjs('src/shared/types.ts');
  const overlay = loadCjs('src/shared/overlay.ts');

  assert.equal(overlay.DARK_OVERLAY_DEFAULT_OPACITY, 30);
  assert.equal(overlay.DARK_OVERLAY_MIN_OPACITY, 0);
  assert.equal(overlay.DARK_OVERLAY_MAX_OPACITY, 100);
  assert.equal(overlay.DARK_OVERLAY_STEP, 10);

  assert.equal(DEFAULT_SETTINGS.removeDarkOverlay, false);
  assert.equal(DEFAULT_SETTINGS.darkOverlayOpacity, 30);
  assert.ok(CONTENT_STORAGE_KEYS.includes('removeDarkOverlay'));
  assert.ok(CONTENT_STORAGE_KEYS.includes('darkOverlayOpacity'));
});

test('sanitizeDarkOverlayOpacity preserves 0, clamps, rounds, and handles invalid input', () => {
  const { sanitizeDarkOverlayOpacity } = loadCjs('src/shared/overlay.ts');

  // Preserve valid 0 (must not treat 0 as falsy)
  assert.equal(Object.is(sanitizeDarkOverlayOpacity(0), 0), true);
  assert.equal(Object.is(sanitizeDarkOverlayOpacity('0'), 0), true);
  assert.equal(Object.is(sanitizeDarkOverlayOpacity(-0), 0), true);

  // Clamp negatives to 0 and values > 100 to 100
  assert.equal(sanitizeDarkOverlayOpacity(-1), 0);
  assert.equal(sanitizeDarkOverlayOpacity(-50), 0);
  assert.equal(sanitizeDarkOverlayOpacity('-10'), 0);
  assert.equal(sanitizeDarkOverlayOpacity(-0.4), 0);
  assert.equal(sanitizeDarkOverlayOpacity(100), 100);
  assert.equal(sanitizeDarkOverlayOpacity(101), 100);
  assert.equal(sanitizeDarkOverlayOpacity(250), 100);
  assert.equal(sanitizeDarkOverlayOpacity('150'), 100);
  assert.equal(sanitizeDarkOverlayOpacity(99.6), 100);

  // Round fractional values
  assert.equal(sanitizeDarkOverlayOpacity(25.4), 25);
  assert.equal(sanitizeDarkOverlayOpacity(25.5), 26);
  assert.equal(sanitizeDarkOverlayOpacity('40'), 40);
  assert.equal(sanitizeDarkOverlayOpacity(' 60 '), 60);

  // Invalid / missing values fall back to default 30
  for (const bad of [
    NaN,
    Infinity,
    -Infinity,
    undefined,
    null,
    '',
    '   ',
    'abc',
    {},
    [],
    false,
    true,
  ]) {
    assert.equal(
      sanitizeDarkOverlayOpacity(bad),
      30,
      `Expected ${String(bad)} to sanitize to default 30`,
    );
  }
});

test('computeDarkOverlayAlphas scales main (0.7) and legacy vjs (0.4) alphas accurately', () => {
  const { computeDarkOverlayAlphas } = loadCjs('src/shared/overlay.ts');

  assert.deepEqual(computeDarkOverlayAlphas(0), { main: 0, vjs: 0 });
  assert.deepEqual(computeDarkOverlayAlphas(30), { main: 0.21, vjs: 0.12 });
  assert.deepEqual(computeDarkOverlayAlphas(50), { main: 0.35, vjs: 0.2 });
  assert.deepEqual(computeDarkOverlayAlphas(100), { main: 0.7, vjs: 0.4 });

  // Edge values go through sanitizer
  assert.deepEqual(computeDarkOverlayAlphas(-20), { main: 0, vjs: 0 });
  assert.deepEqual(computeDarkOverlayAlphas(180), { main: 0.7, vjs: 0.4 });
  assert.deepEqual(computeDarkOverlayAlphas(NaN), { main: 0.21, vjs: 0.12 });
});

test('syncDarkOverlay toggles documentElement class and CSS alpha variables and preserves 0', async () => {
  const mock = createChromeMock({ removeDarkOverlay: true, darkOverlayOpacity: 0 });
  const { dom } = createDom('<!doctype html><html><body></body></html>', {
    url: 'https://www.pw.live/watch?type=recorded',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (_win, doc) => {
    const mod = loadCjs({
      stdin: {
        contents: `
          export {
            REMOVE_DARK_OVERLAY_CLASS,
            DARK_OVERLAY_MAIN_ALPHA_VAR,
            DARK_OVERLAY_VJS_ALPHA_VAR,
            syncDarkOverlay,
          } from './src/content/modules/ui/dark-overlay';
          export { state, initState } from './src/content/state';
        `,
      },
    });

    const {
      REMOVE_DARK_OVERLAY_CLASS,
      DARK_OVERLAY_MAIN_ALPHA_VAR,
      DARK_OVERLAY_VJS_ALPHA_VAR,
      syncDarkOverlay,
      state,
      initState,
    } = mod;

    const root = doc.documentElement;
    assert.equal(REMOVE_DARK_OVERLAY_CLASS, 'pwc-remove-dark-overlay');
    assert.equal(DARK_OVERLAY_MAIN_ALPHA_VAR, '--pwc-overlay-alpha-main');
    assert.equal(DARK_OVERLAY_VJS_ALPHA_VAR, '--pwc-overlay-alpha-vjs');

    // Default state (removeDarkOverlay: false) -> class and CSS vars absent
    assert.equal(state.removeDarkOverlay, false);
    assert.equal(state.darkOverlayOpacity, 30);
    assert.equal(syncDarkOverlay(), false);
    assert.equal(root.classList.contains(REMOVE_DARK_OVERLAY_CLASS), false);
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_MAIN_ALPHA_VAR), '');
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_VJS_ALPHA_VAR), '');

    // Enabled at 0% -> class present, vars set to 0
    state.extensionEnabled = true;
    state.removeDarkOverlay = true;
    state.darkOverlayOpacity = 0;
    assert.equal(syncDarkOverlay(), true);
    assert.equal(root.classList.contains(REMOVE_DARK_OVERLAY_CLASS), true);
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_MAIN_ALPHA_VAR), '0');
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_VJS_ALPHA_VAR), '0');

    // Enabled at 30% -> class present, vars set to 0.21 / 0.12
    state.darkOverlayOpacity = 30;
    assert.equal(syncDarkOverlay(), true);
    assert.equal(root.classList.contains(REMOVE_DARK_OVERLAY_CLASS), true);
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_MAIN_ALPHA_VAR), '0.21');
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_VJS_ALPHA_VAR), '0.12');

    // Enabled at 100% -> class present, vars set to 0.7 / 0.4
    state.darkOverlayOpacity = 100;
    assert.equal(syncDarkOverlay(), true);
    assert.equal(root.classList.contains(REMOVE_DARK_OVERLAY_CLASS), true);
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_MAIN_ALPHA_VAR), '0.7');
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_VJS_ALPHA_VAR), '0.4');

    // extensionEnabled: false -> class and vars removed
    state.extensionEnabled = false;
    assert.equal(syncDarkOverlay(), false);
    assert.equal(root.classList.contains(REMOVE_DARK_OVERLAY_CLASS), false);
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_MAIN_ALPHA_VAR), '');
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_VJS_ALPHA_VAR), '');

    // Re-enable, then removeDarkOverlay: false -> class and vars removed
    state.extensionEnabled = true;
    assert.equal(syncDarkOverlay(), true);
    assert.equal(root.classList.contains(REMOVE_DARK_OVERLAY_CLASS), true);
    state.removeDarkOverlay = false;
    assert.equal(syncDarkOverlay(), false);
    assert.equal(root.classList.contains(REMOVE_DARK_OVERLAY_CLASS), false);
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_MAIN_ALPHA_VAR), '');
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_VJS_ALPHA_VAR), '');

    // Storage hydration via initState() and onChanged preserves darkOverlayOpacity: 0
    await new Promise((resolve) => initState(resolve));
    assert.equal(state.removeDarkOverlay, true);
    assert.equal(state.darkOverlayOpacity, 0);
    assert.equal(syncDarkOverlay(), true);
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_MAIN_ALPHA_VAR), '0');
    assert.equal(root.style.getPropertyValue(DARK_OVERLAY_VJS_ALPHA_VAR), '0');

    mock.emitChange({ darkOverlayOpacity: 50 });
    assert.equal(state.darkOverlayOpacity, 50);
    mock.emitChange({ darkOverlayOpacity: 0 });
    assert.equal(state.darkOverlayOpacity, 0);
    mock.emitChange({ darkOverlayOpacity: 'invalid' });
    assert.equal(state.darkOverlayOpacity, 30);
  });
});

test('settingsStore hydrates and syncs removeDarkOverlay and darkOverlayOpacity including 0', async () => {
  const mock = createChromeMock({ removeDarkOverlay: true, darkOverlayOpacity: 0 });
  const { dom } = createDom('<!doctype html><html><body></body></html>', {
    url: 'https://example.invalid/popup.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async () => {
    const store = loadCjs('src/shared/settingsStore.ts');
    await store.initSettingsStore();
    assert.equal(store.removeDarkOverlay.value, true);
    assert.equal(store.darkOverlayOpacity.value, 0);

    mock.emitChange({ darkOverlayOpacity: 70 });
    assert.equal(store.darkOverlayOpacity.value, 70);

    mock.emitChange({ darkOverlayOpacity: 0 });
    assert.equal(store.darkOverlayOpacity.value, 0);

    mock.emitChange({ removeDarkOverlay: false });
    assert.equal(store.removeDarkOverlay.value, false);

    mock.emitChange({ darkOverlayOpacity: 'bad' });
    assert.equal(store.darkOverlayOpacity.value, 30);
  });
});

test('src/content.css overrides player and autohide dark fades without shadows and matches real PW snapshots', () => {
  const cssText = fs.readFileSync(path.join(rootDir, 'src/content.css'), 'utf8');
  const rules = parseCssRules(cssText);

  const playerHeaderRule = findRule(rules, 'html.pwc-remove-dark-overlay .player-header');
  assert.ok(playerHeaderRule, 'Missing html.pwc-remove-dark-overlay .player-header rule');
  assert.match(
    playerHeaderRule.body,
    /background:\s*linear-gradient\([^;]*var\(--pwc-overlay-alpha-main,\s*0\.7\)[^;]*\)\s*!important/,
  );

  const playerFooterRule = findRule(rules, 'html.pwc-remove-dark-overlay .player-footer');
  assert.ok(playerFooterRule, 'Missing html.pwc-remove-dark-overlay .player-footer rule');
  assert.match(
    playerFooterRule.body,
    /background:\s*linear-gradient\([^;]*var\(--pwc-overlay-alpha-main,\s*0\.7\)[^;]*\)\s*!important/,
  );

  const vjsControlBarRule = findRule(rules, 'html.pwc-remove-dark-overlay .vjs-control-bar');
  assert.ok(vjsControlBarRule, 'Missing html.pwc-remove-dark-overlay .vjs-control-bar rule');
  assert.match(
    vjsControlBarRule.body,
    /background-image:\s*linear-gradient\([^;]*var\(--pwc-overlay-alpha-vjs,\s*0\.4\)[^;]*\)\s*!important/,
  );

  const vjsTitleRule = findRule(rules, 'html.pwc-remove-dark-overlay .vjs-title');
  assert.ok(vjsTitleRule, 'Missing html.pwc-remove-dark-overlay .vjs-title rule');
  assert.match(
    vjsTitleRule.body,
    /background-image:\s*linear-gradient\([^;]*var\(--pwc-overlay-alpha-vjs,\s*0\.4\)[^;]*\)\s*!important/,
  );

  // Auto-hide top fade rule must use --pwc-overlay-alpha-main, never hardcoded 0.7
  const autohideGradientRules = rules.filter(
    (rule) =>
      rule.selectors.some((s) => s.includes('.pwc-autohide-boss')) &&
      rule.body.includes('linear-gradient'),
  );
  assert.ok(autohideGradientRules.length >= 1, 'Expected .pwc-autohide-boss gradient rule');
  for (const rule of autohideGradientRules) {
    assert.match(
      rule.body,
      /var\(--pwc-overlay-alpha-main,\s*0\.7\)/,
      'Expected .pwc-autohide-boss top fade to read --pwc-overlay-alpha-main',
    );
    assert.equal(
      /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0?\.7\s*\)/.test(rule.body),
      false,
      'Auto-hide top fade must not hardcode rgba(0, 0, 0, 0.7)',
    );
  }

  // No text-shadow or drop-shadow anywhere inside remove-dark-overlay rules
  for (const rule of rules) {
    if (rule.selectors.some((s) => s.includes('pwc-remove-dark-overlay'))) {
      assert.equal(rule.body.includes('text-shadow'), false, 'Must not add text-shadow');
      assert.equal(rule.body.includes('drop-shadow'), false, 'Must not add drop-shadow');
    }
  }

  // Verify selectors match real saved PW player pages
  for (const rel of ['pages/lecture-player.html', 'pages/live.html', 'pages/live1.html']) {
    const filePath = path.join(rootDir, rel);
    if (!fs.existsSync(filePath)) continue;
    const html = fs.readFileSync(filePath, 'utf8');
    for (const cls of ['player-header', 'player-footer', 'vjs-control-bar', 'vjs-title']) {
      assert.ok(html.includes(cls), `Expected ${rel} to contain ${cls}`);
    }
  }
});

test('src/content/index.ts wires syncDarkOverlay on initial load and relevant state changes', () => {
  const indexText = fs.readFileSync(path.join(rootDir, 'src/content/index.ts'), 'utf8');

  assert.match(indexText, /import\s*\{\s*syncDarkOverlay\s*\}\s*from\s*'\.\/modules\/ui\/dark-overlay'/);
  assert.match(
    indexText,
    /const applyInitialState[\s\S]*?syncPwDarkMode\(\);[\s\S]*?syncDarkOverlay\(\);/,
    'applyInitialState (used for initial load and "*") must call syncDarkOverlay()',
  );
  assert.match(
    indexText,
    /if \(changedKeys\.includes\('extensionEnabled'\)\)[\s\S]*?syncDarkOverlay\(\);/,
    'extensionEnabled listener must call syncDarkOverlay()',
  );
  assert.match(
    indexText,
    /if\s*\(\s*changedKeys\.includes\('removeDarkOverlay'\)\s*\|\|\s*changedKeys\.includes\('darkOverlayOpacity'\)\s*\)\s*\{\s*syncDarkOverlay\(\);/,
    'removeDarkOverlay / darkOverlayOpacity listener must call syncDarkOverlay()',
  );
});

test('SpeedTab places Remove Dark Overlay right after Thin Progress Bar with exact copy and 0-100% stepper', async () => {
  const mock = createChromeMock({ removeDarkOverlay: false, darkOverlayOpacity: 30 });
  const { dom } = createDom('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
    url: 'https://example.invalid/popup.html',
  });

  await withJsdomGlobals(dom, { chrome: mock.chrome }, async (win, doc) => {
    const { h, render, initStore, SpeedTab } = await loadCjsAsync({
      stdin: {
        contents: `
          import { h, render } from 'preact';
          import { initStore } from './src/popup/store';
          import { SpeedTab } from './src/shared/features/settings/SpeedTab';
          export { h, render, initStore, SpeedTab };
        `,
        loader: 'tsx',
      },
      jsxFactory: 'h',
      jsxFragment: 'Fragment',
      plugins: [cssModuleStubPlugin],
    });

    await initStore();
    const mount = doc.getElementById('app');
    render(h(SpeedTab, null), mount);
    try {
      const extraCard = await waitFor(() => mount.querySelector('[aria-label="Extra Controls"]'));
      const text = extraCard.textContent || '';

      const thinIdx = text.indexOf('Thin Progress Bar');
      const overlayIdx = text.indexOf('Remove Dark Overlay');
      assert.ok(thinIdx !== -1, 'Thin Progress Bar must exist in Extra Controls');
      assert.ok(overlayIdx > thinIdx, 'Remove Dark Overlay must appear after Thin Progress Bar');
      assert.ok(
        text.includes('Adjust how dark the video edges look when controls show'),
        'Exact sublabel must be rendered',
      );
      assert.ok(text.includes('Overlay Darkness'), 'Sub-row label Overlay Darkness must exist');
      assert.ok(text.includes('New'), 'Remove Dark Overlay row must show the New badge');

      const toggle = extraCard.querySelector('input[aria-label="Toggle Remove Dark Overlay"]');
      assert.ok(toggle, 'Toggle Remove Dark Overlay must exist');
      assert.equal(toggle.checked, false);

      const opacityInput = [...extraCard.querySelectorAll('input[type="number"]')].find(
        (el) => el.getAttribute('min') === '0' && el.getAttribute('max') === '100',
      );
      assert.ok(opacityInput, 'Overlay Darkness stepper input (0-100) must exist');
      assert.equal(opacityInput.getAttribute('step'), '10');
      assert.equal(opacityInput.value, '30');

      const stepperBox = opacityInput.closest('.stepperBox');
      assert.ok(stepperBox, 'Stepper box wrapper must exist');
      assert.equal((stepperBox.textContent || '').trim(), '%');

      // Sub-row is collapsed when OFF
      assert.ok(opacityInput.closest('[aria-hidden="true"]'));

      // Toggle ON expands the sub-row
      toggle.checked = true;
      toggle.dispatchEvent(new win.Event('change', { bubbles: true }));
      await waitFor(() => !opacityInput.closest('[aria-hidden="true"]'));

      // Decrease 30 -> 20 -> 10 -> 0 and confirm 0 is saved cleanly
      const decBtn = stepperBox.querySelector('button[aria-label="Decrease"]');
      assert.ok(decBtn, 'Decrease button must exist');
      decBtn.click();
      await waitFor(() => opacityInput.value === '20');
      decBtn.click();
      await waitFor(() => opacityInput.value === '10');
      decBtn.click();
      await waitFor(() => opacityInput.value === '0');

      const opacitySaves = mock.sets.filter((s) => 'darkOverlayOpacity' in s);
      assert.deepEqual(opacitySaves, [
        { darkOverlayOpacity: 20 },
        { darkOverlayOpacity: 10 },
        { darkOverlayOpacity: 0 },
      ]);
    } finally {
      render(null, mount);
    }
  });
});
