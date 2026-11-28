import {
  LEGACY_PW_NATIVE_PDF_STORAGE_KEY,
  PW_NATIVE_PDF_EVENT,
  PW_NATIVE_PDF_REQUEST_EVENT,
  redirectToNativePdfIfOnNotesPage,
} from '../../../shared/pdf';
import { state } from '../../state';

let isRequestListenerBound = false;

export function isNativePdfViewerActive(): boolean {
  return Boolean(state.extensionEnabled && state.nativePdfViewer);
}

function clearLegacyLocalStorageFlag(): void {
  try {
    localStorage.removeItem(LEGACY_PW_NATIVE_PDF_STORAGE_KEY);
  } catch {
    // Ignored: localStorage unavailable
  }
}

function dispatchNativePdfState(enabled: boolean): void {
  try {
    window.dispatchEvent(
      new CustomEvent(PW_NATIVE_PDF_EVENT, {
        detail: { enabled },
      }),
    );
  } catch {
    // Ignored
  }
}

function ensureBridgeRequestListener(): void {
  if (isRequestListenerBound || typeof window === 'undefined') {
    return;
  }
  isRequestListenerBound = true;
  window.addEventListener(PW_NATIVE_PDF_REQUEST_EVENT, () => {
    dispatchNativePdfState(isNativePdfViewerActive());
  });
}

/**
 * Redirects away from PW's custom react-pdf viewer (/study-v2/notes?pdf=...)
 * to the raw PDF URL so the browser's built-in native PDF viewer handles it.
 */
export function redirectIfPwNotesPage(): boolean {
  if (!isNativePdfViewerActive()) {
    return false;
  }
  return redirectToNativePdfIfOnNotesPage();
}

/**
 * Syncs Native Browser PDF Viewer setting to the MAIN-world engine bridge,
 * and redirects immediately if currently on a PW notes viewer page.
 */
export function syncNativePdfViewer(): void {
  const enabled = isNativePdfViewerActive();

  clearLegacyLocalStorageFlag();
  ensureBridgeRequestListener();
  dispatchNativePdfState(enabled);

  if (enabled) {
    redirectToNativePdfIfOnNotesPage();
  }
}
