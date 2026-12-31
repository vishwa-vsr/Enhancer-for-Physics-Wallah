import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.resolve(__dirname, '../..');

export const cssModuleStubPlugin = {
  name: 'css-module-stub',
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, (args) => {
      const isModule = /\.module\.css$/.test(args.path);
      return {
        contents: isModule
          ? 'export default new Proxy({}, { get: (_, prop) => String(prop) });'
          : 'export default {};',
        loader: 'js',
      };
    });
  },
};

const bundleCache = new Map();

function buildOptions({ entry, stdin, format = 'cjs', plugins = [], target = 'chrome90', jsxFactory, jsxFragment }) {
  const opts = {
    bundle: true,
    write: false,
    format,
    target,
    plugins,
  };
  if (entry) opts.entryPoints = [path.isAbsolute(entry) ? entry : path.join(rootDir, entry)];
  if (stdin) opts.stdin = { resolveDir: rootDir, loader: 'ts', ...stdin };
  if (jsxFactory) opts.jsxFactory = jsxFactory;
  if (jsxFragment) opts.jsxFragment = jsxFragment;
  return opts;
}

export function bundleCode(options) {
  return esbuild.buildSync(buildOptions(options)).outputFiles[0].text;
}

export async function bundleCodeAsync(options) {
  const result = await esbuild.build(buildOptions(options));
  return result.outputFiles[0].text;
}

export function loadCjs(options) {
  const code = typeof options === 'string' ? bundleCode({ entry: options }) : bundleCode(options);
  const mod = { exports: {} };
  new Function('exports', 'module', code)(mod.exports, mod);
  return mod.exports;
}

export async function loadCjsAsync(options) {
  const code = typeof options === 'string' ? await bundleCodeAsync({ entry: options }) : await bundleCodeAsync(options);
  const mod = { exports: {} };
  new Function('exports', 'module', code)(mod.exports, mod);
  return mod.exports;
}

export function getContentBundle() {
  if (!bundleCache.has('content')) {
    bundleCache.set(
      'content',
      bundleCode({ entry: 'src/content/index.ts', format: 'iife' }),
    );
  }
  return bundleCache.get('content');
}

export function getBridgeBundle() {
  if (!bundleCache.has('bridge')) {
    bundleCache.set(
      'bridge',
      bundleCode({ entry: 'src/content/engine-bridge.ts', format: 'iife' }),
    );
  }
  return bundleCache.get('bridge');
}

export function createChromeMock(seed = {}, opts = {}) {
  const state = { ...seed };
  const sets = [];
  const removes = [];
  const requestedKeys = [];
  const listeners = [];

  const getKeys = (keys) => {
    if (Array.isArray(keys)) {
      requestedKeys.push(...keys);
      const out = {};
      for (const key of keys) {
        if (key in state) out[key] = state[key];
      }
      return out;
    }
    if (typeof keys === 'string') {
      requestedKeys.push(keys);
      return keys in state ? { [keys]: state[keys] } : {};
    }
    if (keys && typeof keys === 'object') {
      const out = { ...keys };
      for (const key of Object.keys(keys)) {
        requestedKeys.push(key);
        if (key in state) out[key] = state[key];
      }
      return out;
    }
    return { ...state };
  };

  const chrome = {
    runtime: {
      id: opts.runtimeId ?? 'safety-test',
      lastError: null,
      getURL: (p) => `chrome-extension://safety-test/${p}`,
      getManifest: () => ({ version: opts.manifestVersion ?? '1.2.0.0' }),
    },
    storage: {
      local: {
        get(keys, cb) {
          const out = getKeys(keys);
          if (opts.onGet) opts.onGet(keys, out);
          if (typeof cb === 'function') {
            cb(out);
            return undefined;
          }
          return Promise.resolve(out);
        },
        set(items, cb) {
          sets.push({ ...items });
          Object.assign(state, items);
          if (opts.onSet) opts.onSet(items);
          if (typeof cb === 'function') {
            cb();
            return undefined;
          }
          return Promise.resolve();
        },
        remove(keys, cb) {
          const list = Array.isArray(keys) ? keys : [keys];
          removes.push(...list);
          for (const key of list) delete state[key];
          if (typeof cb === 'function') {
            cb();
            return undefined;
          }
          return Promise.resolve();
        },
      },
      onChanged: {
        addListener(fn) {
          listeners.push(fn);
        },
        removeListener(fn) {
          const idx = listeners.indexOf(fn);
          if (idx !== -1) listeners.splice(idx, 1);
        },
      },
    },
  };

  return {
    chrome,
    state,
    sets,
    removes,
    requestedKeys,
    listeners,
    emitChange(patch, area = 'local') {
      assert.ok(listeners.length > 0, 'Expected at least one chrome.storage.onChanged listener');
      const changes = {};
      for (const [k, v] of Object.entries(patch)) {
        const oldValue = state[k];
        const newValue = v && typeof v === 'object' && 'newValue' in v ? v.newValue : v;
        if (newValue === undefined) delete state[k];
        else state[k] = newValue;
        changes[k] = { oldValue, newValue };
      }
      for (const fn of [...listeners]) fn(changes, area);
    },
  };
}

export function createDom(html, { url = 'https://www.pw.live/watch?type=recorded', runScripts = false, onJsdomError } = {}) {
  const virtualConsole = new VirtualConsole();
  const jsdomErrors = [];
  virtualConsole.on('jsdomError', (err) => {
    jsdomErrors.push(err);
    if (onJsdomError) onJsdomError(err);
  });
  const opts = { url, virtualConsole };
  if (runScripts) opts.runScripts = 'dangerously';
  const dom = new JSDOM(html, opts);
  dom.window.HTMLMediaElement.prototype.play = function () {
    return Promise.resolve();
  };
  dom.window.HTMLMediaElement.prototype.pause = function () {};
  return { dom, jsdomErrors };
}

export async function withJsdomGlobals(dom, extras, fn) {
  const win = dom.window;
  const patches = {
    window: win,
    document: win.document,
    HTMLElement: win.HTMLElement,
    HTMLInputElement: win.HTMLInputElement,
    HTMLVideoElement: win.HTMLVideoElement,
    Element: win.Element,
    Node: win.Node,
    Event: win.Event,
    CustomEvent: win.CustomEvent,
    EventTarget: win.EventTarget,
    MouseEvent: win.MouseEvent,
    KeyboardEvent: win.KeyboardEvent,
    FocusEvent: win.FocusEvent,
    WheelEvent: win.WheelEvent,
    MutationObserver: win.MutationObserver,
    localStorage: win.localStorage,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    ...extras,
  };

  const saved = new Map();
  for (const [key, value] of Object.entries(patches)) {
    const hadOwn = Object.prototype.hasOwnProperty.call(globalThis, key);
    saved.set(key, { hadOwn, descriptor: hadOwn ? Object.getOwnPropertyDescriptor(globalThis, key) : undefined });
    try {
      Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
    } catch {
      globalThis[key] = value;
    }
  }

  try {
    return await fn(win, win.document);
  } finally {
    for (const [key, info] of saved.entries()) {
      try {
        if (info.hadOwn && info.descriptor) {
          Object.defineProperty(globalThis, key, info.descriptor);
        } else if (!info.hadOwn) {
          delete globalThis[key];
        }
      } catch {
        // Non-configurable global in Node
      }
    }
    win.close();
  }
}

export function withMockLocalStorage(seed, fn) {
  const map = new Map(Object.entries(seed || {}));
  const hadOwn = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
  const prevDesc = hadOwn ? Object.getOwnPropertyDescriptor(globalThis, 'localStorage') : undefined;
  const mock = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: mock, writable: true, configurable: true });
  return Promise.resolve()
    .then(() => fn(map, mock))
    .finally(() => {
      if (hadOwn && prevDesc) {
        Object.defineProperty(globalThis, 'localStorage', prevDesc);
      } else if (!hadOwn) {
        delete globalThis.localStorage;
      }
    });
}

export function makeMockParam(initial = 0) {
  const calls = [];
  return {
    value: initial,
    calls,
    setValueAtTime(v, t) {
      calls.push({ op: 'setValueAtTime', value: v, time: t });
      this.value = v;
    },
    setTargetAtTime(v, t, tc) {
      calls.push({ op: 'setTargetAtTime', value: v, time: t, timeConstant: tc });
      this.value = v;
    },
    linearRampToValueAtTime(v, t) {
      calls.push({ op: 'linearRampToValueAtTime', value: v, time: t });
      this.value = v;
    },
    cancelScheduledValues(t) {
      calls.push({ op: 'cancelScheduledValues', time: t });
    },
  };
}

export function makeMockAudioContext(opts = {}) {
  const edges = [];
  const makeNode = (type, extra = {}) => ({
    nodeType: type,
    connect(dest) {
      edges.push([type, dest?.nodeType || 'unknown']);
      return dest;
    },
    disconnect() {},
    ...extra,
  });

  const ctx = {
    state: opts.state ?? 'running',
    currentTime: 0,
    sampleRate: 48000,
    destination: { nodeType: 'destination' },
    resume: () => {
      ctx.state = 'running';
      return Promise.resolve();
    },
    close: () => {
      ctx.state = 'closed';
      return Promise.resolve();
    },
    createGain: () => makeNode('gain', { gain: makeMockParam(1) }),
    createDelay: () => makeNode('delay', { delayTime: makeMockParam(0) }),
    createDynamicsCompressor: () =>
      makeNode('compressor', {
        threshold: makeMockParam(0),
        knee: makeMockParam(0),
        ratio: makeMockParam(1),
        attack: makeMockParam(0),
        release: makeMockParam(0),
      }),
    createWaveShaper: () => makeNode('shaper', { curve: null, oversample: 'none' }),
    createAnalyser: () =>
      makeNode('analyser', {
        fftSize: 2048,
        frequencyBinCount: 1024,
        getByteTimeDomainData() {},
        getFloatTimeDomainData() {},
      }),
    createMediaElementSource: (el) => {
      if (opts.onCreateSource) opts.onCreateSource(el, ctx);
      return makeNode('source');
    },
    createMediaStreamSource: (stream) => makeNode('streamSource', { stream }),
    audioWorklet: {
      addModule: (url) => {
        if (opts.onAddModule) return opts.onAddModule(url, ctx);
        return Promise.resolve();
      },
    },
    __edges: edges,
  };

  if (opts.omitWorklet) {
    delete ctx.audioWorklet;
  }
  return ctx;
}

export const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor(predicate, { timeoutMs = 1500, intervalMs = 10, message = 'Timed out waiting for condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const result = predicate();
    if (result) return result;
    if (Date.now() >= deadline) {
      throw new Error(message);
    }
    await tick(intervalMs);
  }
}

export function dispatchKey(win, type, key, extra = {}) {
  const target = extra.target || win.document.body;
  const ev = new win.KeyboardEvent(type, {
    key,
    code: extra.code ?? (key === ' ' ? 'Space' : undefined),
    bubbles: true,
    cancelable: true,
    ...extra.init,
  });
  return target.dispatchEvent(ev);
}

export function splitTopLevelSelectors(selectorText) {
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

export function parseCssRules(cssText, { expandIs = false } = {}) {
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
      const baseSelectors = splitTopLevelSelectors(selectorText);
      const selectors = expandIs ? baseSelectors.flatMap(expandSimpleIsSelectors) : baseSelectors;
      const normalizedBody = body.replace(/\s+/g, ' ').trim().toLowerCase();
      rules.push({ selectors, body: normalizedBody });
    }
    i = j;
  }
  return rules;
}

export const PLAYER_HTML = `
  <!doctype html>
  <html>
    <body>
      <div id="video-player-container">
        <div class="video-js" id="vjs_video_3">
          <video id="video-player" src="https://example.com/lecture.mp4"></video>
          <div id="progress-control" class="vjs-progress-control"></div>
          <div id="footer-left-section">
            <span id="current-time-placeholder">00:10</span>
            <span class="vjs-time-divider">/</span>
            <span id="total-time-placeholder">01:00:00</span>
          </div>
          <div id="footer-right-section">
            <button id="setting-icon" type="button">Settings</button>
          </div>
        </div>
      </div>
    </body>
  </html>
`;
