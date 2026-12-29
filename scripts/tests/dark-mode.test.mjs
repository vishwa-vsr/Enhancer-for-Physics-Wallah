import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  createDom,
  loadCjs,
  rootDir,
  withJsdomGlobals,
} from './helpers.mjs';

function splitTopLevelSelectors(selectorText) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let idx = 0; idx < selectorText.length; idx += 1) {
    const ch = selectorText[idx];
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;
    else if (ch === ',' && depth === 0) {
      const part = selectorText.slice(start, idx).replace(/\s+/g, ' ').trim();
      if (part) parts.push(part);
      start = idx + 1;
    }
  }
  const tail = selectorText.slice(start).replace(/\s+/g, ' ').trim();
  if (tail) parts.push(tail);
  return parts;
}

function expandSimpleIsSelectors(selector) {
  const idx = selector.indexOf(':is(');
  if (idx === -1) return [selector];
  const open = idx + 3;
  let depth = 1;
  let j = open + 1;
  while (j < selector.length && depth > 0) {
    if (selector[j] === '(') depth += 1;
    else if (selector[j] === ')') depth -= 1;
    j += 1;
  }
  const before = selector.slice(0, idx);
  const inner = selector.slice(open + 1, j - 1);
  const after = selector.slice(j);
  return splitTopLevelSelectors(inner).flatMap((part) =>
    expandSimpleIsSelectors(`${before}${part}${after}`.replace(/\s+/g, ' ').trim()),
  );
}

function parseCssRules(cssText) {
  const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  let i = 0;
  while (i < withoutComments.length) {
    const braceStart = withoutComments.indexOf('{', i);
    if (braceStart === -1) break;
    const selectorText = withoutComments.slice(i, braceStart).trim();
    let depth = 1;
    let j = braceStart + 1;
    while (j < withoutComments.length && depth > 0) {
      if (withoutComments[j] === '{') depth += 1;
      else if (withoutComments[j] === '}') depth -= 1;
      j += 1;
    }
    const body = withoutComments.slice(braceStart + 1, j - 1).trim();
    if (!selectorText.startsWith('@')) {
      const selectors = splitTopLevelSelectors(selectorText).flatMap(expandSimpleIsSelectors);
      const normalizedBody = body.replace(/\s+/g, ' ').trim().toLowerCase();
      rules.push({ selectors, body: normalizedBody });
    }
    i = j;
  }
  return rules;
}

function hasRuleWithDecl(rules, selector, prop, expectedValue) {
  const normalizedSelector = selector.replace(/\s+/g, ' ').trim();
  const declRe = new RegExp(
    `(?:^|;)\\s*${prop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*${expectedValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(?:;|$)`,
    'i',
  );
  return rules.some(
    (rule) => rule.selectors.includes(normalizedSelector) && declRe.test(rule.body),
  );
}

function hasRuleWithFilter(rules, selector, expectedFilter) {
  return hasRuleWithDecl(rules, selector, 'filter', expectedFilter);
}

test('isPwDarkModeExcludedPath excludes Pi and notes viewer paths and allows regular PW pages', () => {
  const { isPwDarkModeExcludedPath } = loadCjs('src/shared/darkMode.ts');

  const excludedPaths = [
    '/study-v2/pi',
    '/study-v2/pi/',
    '/STUDY-V2/PI',
    '/study-v2/pi/chat',
    '/study/pi',
    '/study-v2/notes',
    '/study/notes',
    '/notes',
  ];
  for (const p of excludedPaths) {
    assert.equal(isPwDarkModeExcludedPath(p), true, `Expected path to be excluded: ${p}`);
  }

  const allowedPaths = [
    '/',
    '/study-v2',
    '/study-v2/batches/123',
    '/practice-v2',
    '/study-v2/my-batches',
    '/study-v2/pi-notes',
  ];
  for (const p of allowedPaths) {
    assert.equal(isPwDarkModeExcludedPath(p), false, `Expected path to be allowed: ${p}`);
  }

  // Query string and hash are ignored when callers pass new URL(...).pathname
  const excludedUrls = [
    'https://www.pw.live/study-v2/pi?source=nav_bar',
    'https://www.pw.live/study-v2/pi/#chat',
    'https://www.pw.live/study-v2/notes?pdf=https://static.pw.live/test.pdf&permissions=abc',
  ];
  for (const rawUrl of excludedUrls) {
    const pathname = new URL(rawUrl).pathname;
    assert.equal(isPwDarkModeExcludedPath(pathname), true, `Expected URL pathname excluded: ${rawUrl}`);
  }

  const allowedUrls = [
    'https://www.pw.live/study-v2/batches/123?redirect=/study-v2/pi#top',
    'https://www.pw.live/study-v2/pi-notes?tab=recent',
  ];
  for (const rawUrl of allowedUrls) {
    const pathname = new URL(rawUrl).pathname;
    assert.equal(isPwDarkModeExcludedPath(pathname), false, `Expected URL pathname allowed: ${rawUrl}`);
  }
});

test('shouldEnablePwDarkMode and syncPwDarkMode toggle documentElement class with guards', async () => {
  const { dom } = createDom('<!doctype html><html><body></body></html>', {
    url: 'https://www.pw.live/study-v2/batches/123',
  });

  await withJsdomGlobals(dom, {}, async (win, doc) => {
    const mod = loadCjs({
      stdin: {
        contents: `
          export { PW_DARK_MODE_CLASS, PW_DARK_MODE_WATCH_CLASS, shouldEnablePwDarkMode, syncPwDarkMode } from './src/content/modules/ui/dark-mode';
          export { state } from './src/content/state';
        `,
      },
    });

    const {
      PW_DARK_MODE_CLASS,
      PW_DARK_MODE_WATCH_CLASS,
      shouldEnablePwDarkMode,
      syncPwDarkMode,
      state,
    } = mod;
    assert.equal(PW_DARK_MODE_CLASS, 'pwc-pw-dark-mode');
    assert.equal(PW_DARK_MODE_WATCH_CLASS, 'pwc-pw-watch-page');

    // Default (pwDarkMode: false) keeps both classes off
    assert.equal(state.pwDarkMode, false);
    assert.equal(shouldEnablePwDarkMode(), false);
    assert.equal(syncPwDarkMode(), false);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), false);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_WATCH_CLASS), false);

    // pwDarkMode: true on non-/watch allowed path adds pwc-pw-dark-mode only
    state.extensionEnabled = true;
    state.pwDarkMode = true;
    assert.equal(shouldEnablePwDarkMode(), true);
    assert.equal(syncPwDarkMode(), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_WATCH_CLASS), false);

    // /watch and /watch/ add pwc-pw-watch-page; /watch-later does not
    win.history.pushState({}, '', '/watch/?scheduleId=abc');
    assert.equal(syncPwDarkMode(), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_WATCH_CLASS), true);

    win.history.pushState({}, '', '/watch');
    assert.equal(syncPwDarkMode(), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_WATCH_CLASS), true);

    win.history.pushState({}, '', '/watch-later');
    assert.equal(syncPwDarkMode(), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_WATCH_CLASS), false);

    // Excluded paths remove both classes
    win.history.pushState({}, '', '/watch');
    assert.equal(syncPwDarkMode(), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_WATCH_CLASS), true);
    win.history.pushState({}, '', '/study-v2/pi?source=nav_bar');
    assert.equal(shouldEnablePwDarkMode(), false);
    assert.equal(syncPwDarkMode(), false);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), false);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_WATCH_CLASS), false);

    // Turn back on when leaving excluded path
    win.history.pushState({}, '', '/study-v2/my-batches');
    assert.equal(syncPwDarkMode(), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), true);

    win.history.pushState(
      {},
      '',
      '/study-v2/notes?pdf=https://static.pw.live/test.pdf&permissions=abc',
    );
    assert.equal(shouldEnablePwDarkMode(), false);
    assert.equal(syncPwDarkMode(), false);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), false);

    // extensionEnabled: false removes pwc-pw-dark-mode even on allowed path
    win.history.pushState({}, '', '/practice-v2');
    assert.equal(syncPwDarkMode(), true);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), true);
    state.extensionEnabled = false;
    assert.equal(shouldEnablePwDarkMode(), false);
    assert.equal(syncPwDarkMode(), false);
    assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), false);

    // Subframe guard (window.top !== window.self) keeps both classes off
    win.history.pushState({}, '', '/watch');
    state.extensionEnabled = true;
    state.pwDarkMode = true;
    doc.documentElement.classList.add(PW_DARK_MODE_CLASS, PW_DARK_MODE_WATCH_CLASS);
    const prevWindow = globalThis.window;
    const fakeTop = {};
    const subframeWindow = new Proxy(win, {
      get(target, prop) {
        if (prop === 'top') return fakeTop;
        const val = Reflect.get(target, prop, target);
        return typeof val === 'function' ? val.bind(target) : val;
      },
    });
    Object.defineProperty(globalThis, 'window', {
      value: subframeWindow,
      writable: true,
      configurable: true,
    });
    try {
      assert.equal(globalThis.window.top !== globalThis.window.self, true);
      assert.equal(shouldEnablePwDarkMode(), false);
      assert.equal(syncPwDarkMode(), false);
      assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_CLASS), false);
      assert.equal(doc.documentElement.classList.contains(PW_DARK_MODE_WATCH_CLASS), false);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: prevWindow,
        writable: true,
        configurable: true,
      });
    }
  });
});

test('src/content.css defines dark-mode inversion, re-inversion, nested resets, and fullscreen video reset', () => {
  const cssPath = path.join(rootDir, 'src/content.css');
  const cssText = fs.readFileSync(cssPath, 'utf8');
  const rules = parseCssRules(cssText);

  const invertFilter = 'invert(1) hue-rotate(180deg)';

  // Root dark mode inversion
  assert.ok(
    hasRuleWithFilter(rules, 'html.pwc-pw-dark-mode', invertFilter),
    'Expected html.pwc-pw-dark-mode to apply filter: invert(1) hue-rotate(180deg)',
  );

  // Avoid inverting PW's dark /watch loading screen before #video-player-container mounts
  for (const selector of [
    'html.pwc-pw-dark-mode.pwc-pw-watch-page:not(:has(#video-player-container))',
    'html.pwc-pw-dark-mode.pwc-pw-watch-page:not(:has(#video-player-container)) img',
    'html.pwc-pw-dark-mode.pwc-pw-watch-page:not(:has(#video-player-container)) video',
  ]) {
    assert.ok(
      hasRuleWithFilter(rules, selector, 'none'),
      `Expected ${selector} to reset filter: none`,
    );
  }

  // Override inline --overlay-modal-bg on html and light-scheme scopes so dimming backdrops stay dark
  for (const selector of [
    'html.pwc-pw-dark-mode',
    "html.pwc-pw-dark-mode [data-color-scheme='light']",
  ]) {
    assert.ok(
      hasRuleWithDecl(rules, selector, '--overlay-modal-bg', 'rgba(255, 255, 255, 0.75) !important'),
      `Expected ${selector} to override --overlay-modal-bg: rgba(255, 255, 255, 0.75) !important`,
    );
  }

  // Un-invert media, already-dark PW subtrees, and all top-level injected extension controls
  const reInvertedTargets = [
    'img',
    'video',
    '#mfe-shell-top-navigation',
    "[class*='headerContainerInfinity-']",
    '#video-player-container',
    '.video-player-app',
    '.vjs-modal-dialog',
    '.dark-theme',
    "#timeline-wrapper [id^='timeline-']:not(#timeline-wrapper)",
    '#timeline-wrapper [data-slide-id]',
    "#doubts-wrapper [id^='doubts-']",
    "#comments-wrapper [style*='background-image']",
    '#pwc-controls-tray',
    '#pwc-instant-hide-btn',
    '#pwc-player-banner',
    '#pwc-thin-progress-bar',
    '#pwc-slide-viewer-modal',
    '.pwc-slide-actions-badge',
    '#pwc-vb-control',
  ];
  for (const target of reInvertedTargets) {
    const selector = `html.pwc-pw-dark-mode ${target}`;
    assert.ok(
      hasRuleWithFilter(rules, selector, invertFilter),
      `Expected ${selector} to re-invert with filter: ${invertFilter}`,
    );
  }

  // Cancel redundant re-inversion inside already-restored PW player containers
  const playerSubtreeTargets = [
    'img',
    'video',
    '.vjs-modal-dialog',
    '#pwc-controls-tray',
    '#pwc-instant-hide-btn',
    '#pwc-player-banner',
    '#pwc-thin-progress-bar',
    '#pwc-slide-viewer-modal',
    '.pwc-slide-actions-badge',
    '#pwc-vb-control',
  ];
  for (const root of ['#video-player-container', '.video-player-app']) {
    for (const target of playerSubtreeTargets) {
      const selector = `html.pwc-pw-dark-mode ${root} ${target}`;
      assert.ok(
        hasRuleWithFilter(rules, selector, 'none'),
        `Expected ${selector} to reset filter: none`,
      );
    }
  }

  // Cancel redundant re-inversion inside already-restored .dark-theme subtrees
  for (const target of ['.dark-theme', 'img', 'video']) {
    const selector = `html.pwc-pw-dark-mode .dark-theme ${target}`;
    assert.ok(
      hasRuleWithFilter(rules, selector, 'none'),
      `Expected ${selector} to reset filter: none`,
    );
  }

  // Cancel redundant re-inversion of img/video inside restored Study/navbar/comment/doubt containers
  for (const container of [
    '#mfe-shell-top-navigation',
    "[class*='headerContainerInfinity-']",
    "#doubts-wrapper [id^='doubts-']",
    "#comments-wrapper [style*='background-image']",
  ]) {
    for (const media of ['img', 'video']) {
      const selector = `html.pwc-pw-dark-mode ${container} ${media}`;
      assert.ok(
        hasRuleWithFilter(rules, selector, 'none'),
        `Expected ${selector} to reset filter: none`,
      );
    }
  }

  // Cancel redundant re-inversion inside restored Timeline slide cards (incl. nested enlarge badge)
  for (const card of [
    "#timeline-wrapper [id^='timeline-']",
    '#timeline-wrapper [data-slide-id]',
  ]) {
    for (const child of ['img', 'video', '.pwc-slide-actions-badge']) {
      const selector = `html.pwc-pw-dark-mode ${card} ${child}`;
      assert.ok(
        hasRuleWithFilter(rules, selector, 'none'),
        `Expected ${selector} to reset filter: none`,
      );
    }
  }

  // Cancel nested re-inversion on img/video inside extension controls
  const nestedContainers = [
    '#pwc-controls-tray',
    '#pwc-slide-viewer-modal',
    '.pwc-slide-actions-badge',
    '#pwc-player-banner',
    '#pwc-vb-control',
  ];
  for (const container of nestedContainers) {
    for (const media of ['img', 'video']) {
      const selector = `html.pwc-pw-dark-mode ${container} ${media}`;
      assert.ok(
        hasRuleWithFilter(rules, selector, 'none'),
        `Expected ${selector} to reset filter: none`,
      );
    }
  }

  // Directly fullscreened video must not be double-inverted
  assert.ok(
    hasRuleWithFilter(rules, 'html.pwc-pw-dark-mode video:fullscreen', 'none'),
    'Expected html.pwc-pw-dark-mode video:fullscreen to reset filter: none',
  );

  // Left sidebar icons and labels render crisp white (pre-invert black) instead of PW purple/blue
  assert.ok(
    hasRuleWithFilter(
      rules,
      "html.pwc-pw-dark-mode [class*='menuOption-'] [class*='leftOptions-'] img",
      'brightness(0)',
    ),
    'Expected left sidebar icon imgs to use filter: brightness(0) so root invert makes them white',
  );
  assert.ok(
    hasRuleWithDecl(
      rules,
      "html.pwc-pw-dark-mode [class*='menuOption-'] [class*='optionTitle-']",
      'color',
      '#000 !important',
    ),
    'Expected left sidebar labels to use color: #000 !important so root invert makes them white',
  );
});
