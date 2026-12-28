import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  createDom,
  getBridgeBundle,
  loadCjs,
  rootDir,
} from './helpers.mjs';

const REAL_DPP_URLS = [
  'https://www.pw.live/practice-v2/dpp/6a1ade3101248195ba4cc4db?type=Resume&source=BATCH_QUIZ&scheduleId=6a1adfc6c40f22e1e838b26c&batchId=6779345c20fa0756e4a7fd08&attemptMode=BATCH_QUIZ&chapterId=69d1e84d5d37ef7032108d4f&subjectId=69beb1defa18934d859e3526',
  'https://www.pw.live/practice-v2/dpp/6a202e634a51bc6336815544?type=Start&source=BATCH_QUIZ&scheduleId=6a1a98be763d657bbfec4997&batchId=6779345c20fa0756e4a7fd08&attemptMode=BATCH_QUIZ&chapterId=69d1e84d5d37ef7032108d4f&subjectId=688dd9660fb5f084935d611f',
  'https://www.pw.live/practice-v2/dpp/6ad0bd8b6e60e1343e4400bf?type=Start&source=DPP_QUIZ_MODE&scheduleId=6acf60bf9b2474b2cb3a9fcd&batchId=6779345c20fa0756e4a7fd08&attemptMode=DPP_QUIZ_MODE&chapterId=69d1e84d5d37ef7032108d9e&subjectId=688ddaa9f06be6d3ed36ad34',
  'https://www.pw.live/practice-v2/dpp/6ac61c04026df90edaf9d4e6?type=Start&source=BATCH_QUIZ&scheduleId=6ac504f7e14c8c26f990915a&batchId=6779345c20fa0756e4a7fd08&attemptMode=BATCH_QUIZ&chapterId=69d1e84d5d37ef7032108d9e&subjectId=688ddaa9f06be6d3ed36ad34',
];

test('DPP URL allowlist matches Start/Resume/Result/Solution quizzes and rejects non-quizzes', () => {
  const { resolvePwDppQuizUrl, shouldInterceptDppNavigation } = loadCjs('src/shared/dpp.ts');

  for (const url of REAL_DPP_URLS) {
    assert.equal(resolvePwDppQuizUrl(url), url);
    assert.equal(
      shouldInterceptDppNavigation(url, 'https://www.pw.live/study-v2/batches/test/contents'),
      url,
    );
    assert.equal(
      shouldInterceptDppNavigation(url, 'https://www.pw.live/watch/?scheduleId=abc'),
      url,
    );
  }

  const resultUrl =
    'https://www.pw.live/practice-v2/dpp/6a1ade3101248195ba4cc4db/result?type=Result&source=BATCH_QUIZ';
  const solutionUrl =
    'https://www.pw.live/practice-v2/dpp/6a1ade3101248195ba4cc4db/solution?source=BATCH_QUIZ';
  const relativeDpp = '/practice-v2/dpp/6a1ade3101248195ba4cc4db?type=Start';
  const legacyDpp = 'https://www.pw.live/practice/dpp/6a1ade3101248195ba4cc4db?type=Reattempt';

  assert.equal(resolvePwDppQuizUrl(resultUrl), resultUrl);
  assert.equal(resolvePwDppQuizUrl(solutionUrl), solutionUrl);
  assert.equal(
    resolvePwDppQuizUrl(relativeDpp, 'https://www.pw.live'),
    'https://www.pw.live/practice-v2/dpp/6a1ade3101248195ba4cc4db?type=Start',
  );
  assert.equal(resolvePwDppQuizUrl(legacyDpp), legacyDpp);

  // Stay inside the already-open DPP tab during quiz -> result -> solution transitions
  assert.equal(shouldInterceptDppNavigation(resultUrl, REAL_DPP_URLS[0]), null);
  assert.equal(shouldInterceptDppNavigation(solutionUrl, resultUrl), null);

  // Reject non-quiz / unsafe URLs
  assert.equal(resolvePwDppQuizUrl('https://www.pw.live/practice-v2/dpp'), null);
  assert.equal(resolvePwDppQuizUrl('https://www.pw.live/practice-v2/dpp/'), null);
  assert.equal(resolvePwDppQuizUrl('https://www.pw.live/study-v2/notes?pdf=https://static.pw.live/dpp.pdf'), null);
  assert.equal(resolvePwDppQuizUrl('https://www.pw.live/watch/?scheduleId=6a1a98be763d657bbfec4997'), null);
  assert.equal(resolvePwDppQuizUrl('https://evil-pw.live/practice-v2/dpp/abc'), null);
  assert.equal(resolvePwDppQuizUrl('http://www.pw.live/practice-v2/dpp/abc'), null);
});

test('engine-bridge intercepts DPP navigations via Navigation API, window.open, and anchor clicks', () => {
  const bridgeBundle = getBridgeBundle();
  const dispatched = [];
  const opened = [];
  const navListeners = [];

  const { dom, jsdomErrors } = createDom(
    `<!DOCTYPE html><html><body>
      <a id="dpp-link" href="${REAL_DPP_URLS[0]}">DPP 09</a>
      <a id="dpp-blank" href="${REAL_DPP_URLS[1]}" target="_blank">DPP 10</a>
    </body></html>`,
    {
      url: 'https://www.pw.live/study-v2/batches/lakshya-jee-2027/contents',
      runScripts: true,
    },
  );

  try {
    const win = dom.window;
    win.navigation = {
      addEventListener(type, listener) {
        if (type === 'navigate') navListeners.push(listener);
      },
    };
    win.open = (url, target) => {
      opened.push({ url: String(url), target });
      return null;
    };
    win.addEventListener('PWC_OPEN_DPP_URL', (evt) => {
      dispatched.push(evt.detail?.url);
    });

    win.eval(bridgeBundle);
    assert.equal(navListeners.length, 1, 'Expected Navigation API listener to register');

    // Does not intercept while disabled
    let prevented = false;
    navListeners[0]({
      cancelable: true,
      hashChange: false,
      downloadRequest: null,
      formData: null,
      navigationType: 'push',
      destination: { url: REAL_DPP_URLS[0] },
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, false);
    assert.equal(dispatched.length, 0);

    // Enable feature
    win.dispatchEvent(new win.CustomEvent('PWC_SET_OPEN_DPP_NEW_TAB', { detail: { enabled: true } }));

    // Intercepts Navigation API push navigation and leaves current page intact
    navListeners[0]({
      cancelable: true,
      hashChange: false,
      downloadRequest: null,
      formData: null,
      navigationType: 'push',
      destination: { url: REAL_DPP_URLS[0] },
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    assert.deepEqual(dispatched, [REAL_DPP_URLS[0]]);

    // Ignores browser traverse (back/forward)
    let traversePrevented = false;
    navListeners[0]({
      cancelable: true,
      hashChange: false,
      downloadRequest: null,
      formData: null,
      navigationType: 'traverse',
      destination: { url: REAL_DPP_URLS[1] },
      preventDefault() {
        traversePrevented = true;
      },
    });
    assert.equal(traversePrevented, false);

    // Intercepts window.open(_self), leaves window.open(_blank) untouched
    win.open(REAL_DPP_URLS[1], '_self');
    win.open(REAL_DPP_URLS[2], '_blank');
    assert.deepEqual(dispatched, [REAL_DPP_URLS[0], REAL_DPP_URLS[1]]);
    assert.deepEqual(opened, [{ url: REAL_DPP_URLS[2], target: '_blank' }]);

    // Intercepts plain left-click on <a href>, leaves target="_blank" and Ctrl+click untouched
    const dppLink = win.document.getElementById('dpp-link');
    const clickEvt = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    dppLink.href = REAL_DPP_URLS[3];
    dppLink.dispatchEvent(clickEvt);
    assert.equal(clickEvt.defaultPrevented, true);
    assert.deepEqual(dispatched, [REAL_DPP_URLS[0], REAL_DPP_URLS[1], REAL_DPP_URLS[3]]);

    // Deduplicates immediate duplicate dispatch of the same URL
    win.open(REAL_DPP_URLS[3], '_self');
    assert.equal(dispatched.length, 3);

    const blankLink = win.document.getElementById('dpp-blank');
    const blankEvt = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    blankLink.dispatchEvent(blankEvt);
    assert.equal(blankEvt.defaultPrevented, false);

    // Does not intercept non-DPP navigation (notes/PDF)
    let notesPrevented = false;
    navListeners[0]({
      cancelable: true,
      hashChange: false,
      downloadRequest: null,
      formData: null,
      navigationType: 'push',
      destination: { url: 'https://www.pw.live/study-v2/notes?pdf=https://static.pw.live/dpp.pdf' },
      preventDefault() {
        notesPrevented = true;
      },
    });
    assert.equal(notesPrevented, false);

    assert.deepEqual(jsdomErrors, []);
  } finally {
    dom.window.close();
  }
});

test('engine-bridge falls back to history.pushState interception when Navigation API is absent', () => {
  const bridgeBundle = getBridgeBundle();
  const dispatched = [];
  const { dom, jsdomErrors } = createDom('<!DOCTYPE html><html><body></body></html>', {
    url: 'https://www.pw.live/study-v2/batches/test/contents',
    runScripts: true,
  });

  try {
    const win = dom.window;
    win.addEventListener('PWC_OPEN_DPP_URL', (evt) => {
      dispatched.push(evt.detail?.url);
    });
    win.eval(bridgeBundle);
    win.dispatchEvent(new win.CustomEvent('PWC_SET_OPEN_DPP_NEW_TAB', { detail: { enabled: true } }));

    const beforeHref = win.location.href;
    win.history.pushState({}, '', '/practice-v2/dpp/6a202e634a51bc6336815544?type=Start');
    assert.equal(win.location.href, beforeHref, 'Original tab URL must stay unchanged');
    assert.deepEqual(dispatched, [
      'https://www.pw.live/practice-v2/dpp/6a202e634a51bc6336815544?type=Start',
    ]);
    assert.deepEqual(jsdomErrors, []);
  } finally {
    dom.window.close();
  }
});

test('background service worker opens only validated PW DPP URLs in a focused adjacent tab', () => {
  const bgSource = fs.readFileSync(path.join(rootDir, 'src/background.js'), 'utf8');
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
    },
    tabs: {
      create(props, cb) {
        createdTabs.push(props);
        if (cb) cb();
      },
    },
  };

  new Function('chrome', bgSource)(mockChrome);
  assert.equal(typeof messageListener, 'function');

  const responses = [];
  const validResult = messageListener(
    { type: 'PWC_OPEN_DPP_TAB', url: REAL_DPP_URLS[0] },
    { tab: { id: 42, index: 3 } },
    (res) => responses.push(res),
  );
  assert.equal(validResult, true);
  assert.deepEqual(createdTabs, [
    { url: REAL_DPP_URLS[0], active: true, index: 4, openerTabId: 42 },
  ]);
  assert.deepEqual(responses, [{ ok: true }]);

  // Reject unsafe URL and missing sender tab
  messageListener(
    { type: 'PWC_OPEN_DPP_TAB', url: 'https://example.com/practice-v2/dpp/123' },
    { tab: { id: 42, index: 3 } },
    (res) => responses.push(res),
  );
  messageListener(
    { type: 'PWC_OPEN_DPP_TAB', url: REAL_DPP_URLS[1] },
    {},
    (res) => responses.push(res),
  );
  assert.equal(createdTabs.length, 1);
  assert.deepEqual(responses, [{ ok: true }, { ok: false }, { ok: false }]);
});
