export const GET_PLATFORM_MESSAGE_TYPE = 'PWC_GET_PLATFORM';
export const ANDROID_HTML_CLASS = 'pwc-android';

type PlatformListener = (android: boolean) => void;

const listeners = new Set<PlatformListener>();
let resolvedIsAndroid: boolean | null = null;
let pendingInit: Promise<boolean> | null = null;

export function isAndroidUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function isAndroid(): boolean {
  return resolvedIsAndroid !== null ? resolvedIsAndroid : isAndroidUserAgent();
}

function applyPlatformClass(android: boolean): void {
  if (typeof document === 'undefined' || !document.documentElement?.classList) return;
  document.documentElement.classList.toggle(ANDROID_HTML_CLASS, android);
}

function notifyListeners(android: boolean): void {
  for (const listener of listeners) {
    try {
      listener(android);
    } catch {
      // Isolate listener errors so remaining subscribers still update
    }
  }
}

function setResolvedPlatform(android: boolean, previous: boolean): boolean {
  resolvedIsAndroid = android;
  applyPlatformClass(android);
  if (android !== previous) {
    notifyListeners(android);
  }
  return android;
}

function queryRuntimePlatform(): Promise<boolean> {
  const fallback = isAndroidUserAgent();
  if (typeof chrome === 'undefined' || !chrome.runtime) {
    return Promise.resolve(fallback);
  }

  if (typeof chrome.runtime.getPlatformInfo === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      try {
        const maybePromise = chrome.runtime.getPlatformInfo((info) => {
          const os = info?.os;
          finish(typeof os === 'string' ? os.toLowerCase() === 'android' : fallback);
        }) as unknown as Promise<{ os?: string } | undefined> | undefined;
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(
            (info) => {
              const os = info?.os;
              finish(typeof os === 'string' ? os.toLowerCase() === 'android' : fallback);
            },
            () => finish(fallback),
          );
        }
      } catch {
        finish(fallback);
      }
    });
  }

  if (typeof chrome.runtime.sendMessage === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const handleResponse = (res: unknown) => {
        if (chrome.runtime?.lastError) {
          finish(fallback);
          return;
        }
        const value = (res as { isAndroid?: unknown } | null | undefined)?.isAndroid;
        finish(typeof value === 'boolean' ? value : fallback);
      };
      try {
        const maybePromise = chrome.runtime.sendMessage(
          { type: GET_PLATFORM_MESSAGE_TYPE },
          handleResponse,
        ) as unknown as Promise<unknown> | undefined;
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(handleResponse, () => finish(fallback));
        }
      } catch {
        finish(fallback);
      }
    });
  }

  return Promise.resolve(fallback);
}

export function initPlatformDetection(): Promise<boolean> {
  const current = isAndroid();
  applyPlatformClass(current);

  if (resolvedIsAndroid !== null) {
    return Promise.resolve(resolvedIsAndroid);
  }
  if (pendingInit) {
    return pendingInit;
  }

  const previous = current;
  pendingInit = queryRuntimePlatform()
    .then((android) => setResolvedPlatform(android, previous))
    .catch(() => setResolvedPlatform(isAndroidUserAgent(), previous))
    .finally(() => {
      pendingInit = null;
    });

  return pendingInit;
}

export function onPlatformDetected(listener: PlatformListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
