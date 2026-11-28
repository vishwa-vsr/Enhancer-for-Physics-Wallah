declare const cloneInto: ((obj: unknown, targetScope: object) => unknown) | undefined;

export const PWC_REQUEST_BRIDGE_STATE_EVENT = 'PWC_REQUEST_BRIDGE_STATE';

/**
 * Dispatches a CustomEvent from the isolated content script to the MAIN-world engine bridge.
 * On Firefox, clones object payloads across the Xray wrapper boundary via `cloneInto`
 * so page-world listeners can read `event.detail` without permission errors.
 * On Chrome, Edge, and other Chromium browsers, dispatches the exact same payload unchanged.
 */
export function dispatchToBridge<T>(eventName: string, detail?: T): void {
  if (typeof window === 'undefined') return;
  try {
    if (detail === undefined) {
      window.dispatchEvent(new CustomEvent(eventName));
      return;
    }

    const firefoxCloneInto =
      typeof cloneInto === 'function'
        ? cloneInto
        : (
            globalThis as unknown as {
              cloneInto?: (obj: unknown, targetScope: object) => unknown;
            }
          ).cloneInto;

    const safeDetail =
      typeof firefoxCloneInto === 'function' ? firefoxCloneInto(detail, window) : detail;

    window.dispatchEvent(new CustomEvent(eventName, { detail: safeDetail }));
  } catch {
    // Ignore if window or event dispatch is unavailable
  }
}
