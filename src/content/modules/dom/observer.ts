import { state } from '../../state';
import { getActiveVideo, clearVideoCache, isVideoPageContext } from '../video/detector';
import {
  getActiveVideoElement,
  setupVideoListeners,
  setActiveVideoElement,
} from '../video/controller';
import { resetDistractionCaches } from '../distractions/elements';
import { handlePromoAds } from '../distractions/promo-skipper';
import { handleRecordedPolls } from '../distractions/poll-blocker';
import { applyDistractorsState, applySettingsHTML, classMap } from '../distractions/focus-css';
import { injectSpeedControl } from '../ui/speed-hud';
import { injectSkipSilenceButton } from '../ui/silence-hud';
import {
  injectVolumeBoostControl,
  isVolumeBoostControlHealthy,
  removeVolumeBoostControl,
} from '../ui/volume-boost-hud';
import {
  exitCollapsedState,
  injectInstantHideButton,
  isInstantHideButtonHealthy,
} from '../ui/focus-mode';
import { injectFinishTimeBadge } from '../ui/finish-time';
import {
  THIN_PROGRESS_BAR_ID,
  isThinProgressBarHealthy,
  removeThinProgressBar,
  syncThinProgressBar,
} from '../ui/thin-progress-bar';
import { syncAutoHideBossClass } from '../ui/autohide';
import {
  syncTimelineSlideActions,
  scheduleTimelineSlideSync,
  removeAllSlideActions,
  cancelPendingSlideLoad,
  closeSlideViewer,
} from '../ui/slide-viewer';
import { hideVolumeHudImmediately } from '../ui/volume-hud';
import { ssDestroy } from '../audio/skip-silence';
import { cancelPointerHold, cancelSpaceHold } from '../shortcuts/space-hold';
import {
  CONTROLS_TRAY_ID,
  areTrayControlsOrdered,
  clearControlsTray,
  findControlsToolbar,
  isInsideControlsTray,
  removeControlsTrayIfEmpty,
} from '../ui/toast';
import { ensureAudioPipelineIfNeeded } from '../audio/audio-graph';
import { redirectIfPwNotesPage } from '../pdf/native-pdf-viewer';
import { syncPwDarkMode } from '../ui/dark-mode';
import { isUserTyping } from '../shortcuts/keyboard';

let isModifyingDOM = false;
let hasActiveVideoSession = false;
let monitorTimeout: ReturnType<typeof setTimeout> | null = null;
let monitorIntervalId: ReturnType<typeof setInterval> | null = null;
let observer: MutationObserver | null = null;

function hasLeakedRootClasses(): boolean {
  if (typeof document === 'undefined' || !document.documentElement) return false;
  const cls = document.documentElement.classList;
  if (
    cls.contains('pwc-allow-hidden-shortcuts') ||
    cls.contains('pwc-block-recorded-polls') ||
    cls.contains('pwc-collapsed-state')
  ) {
    return true;
  }
  return Object.values(classMap).some((name) => cls.contains(name));
}

function cleanupLeftVideoPage(): void {
  const wasActive = hasActiveVideoSession;
  if (wasActive) {
    hasActiveVideoSession = false;
    cancelPointerHold();
    cancelSpaceHold();
    ssDestroy();
    cancelPendingSlideLoad();
    closeSlideViewer({ closeSidebar: true });
    hideVolumeHudImmediately();
    removeVolumeBoostControl();
    exitCollapsedState();
    clearControlsTray();
    removeAllSlideActions();
    removeThinProgressBar();
    syncAutoHideBossClass();
    setActiveVideoElement(null);
    clearVideoCache();
    resetDistractionCaches();
  }

  if (!isVideoPageContext() && (wasActive || hasLeakedRootClasses())) {
    applySettingsHTML();
    applyDistractorsState();
    handleRecordedPolls();
    document.documentElement?.classList.remove('pwc-collapsed-state');
  }
}

// Helper to check if all necessary extension controls are already placed, grouped, and ordered in #pwc-controls-tray
export function areControlsHealthy(): boolean {
  if (!state.extensionEnabled) {
    return (
      !document.getElementById(CONTROLS_TRAY_ID) &&
      !document.getElementById('pwc-speed-control') &&
      !document.getElementById('pwc-ss-container') &&
      !document.getElementById('pwc-finish-time-badge') &&
      !document.getElementById('pwc-instant-hide-btn') &&
      !document.getElementById(THIN_PROGRESS_BAR_ID) &&
      isVolumeBoostControlHealthy()
    );
  }

  const toolbar = findControlsToolbar();
  const tray = document.getElementById(CONTROLS_TRAY_ID);
  if (!toolbar || !tray || !tray.isConnected || tray.parentElement !== toolbar) {
    return false;
  }

  const speedCtrl = document.getElementById('pwc-speed-control');
  if (state.videoSpeedEnabled) {
    if (!isInsideControlsTray(speedCtrl)) return false;
  } else if (speedCtrl) {
    return false;
  }

  const ssCtrl = document.getElementById('pwc-ss-container');
  if (state.skipSilenceEnabled) {
    if (!isInsideControlsTray(ssCtrl)) return false;
  } else if (ssCtrl) {
    return false;
  }

  const finishBadge = document.getElementById('pwc-finish-time-badge');
  const needsFinishBadge =
    state.lectureTimeEnabled && (state.showFinishTime || state.showLiveCatchUp);
  if (needsFinishBadge) {
    if (!isInsideControlsTray(finishBadge)) return false;
  } else if (finishBadge) {
    return false;
  }

  const hideBtn = document.getElementById('pwc-instant-hide-btn');
  if (state.enableInstantHide) {
    if (!isInstantHideButtonHealthy()) return false;
  } else if (hideBtn) {
    return false;
  }

  if (!isThinProgressBarHealthy()) return false;
  if (!isVolumeBoostControlHealthy()) return false;

  return areTrayControlsOrdered(tray);
}

// Throttled execution of DOM monitoring to optimize performance
export function throttledMonitor(): void {
  if (!state.extensionEnabled) {
    stopDomObserver();
    return;
  }
  checkUrlChange();
  handlePromoAds();
  handleRecordedPolls();
  if (monitorTimeout) return;
  monitorTimeout = setTimeout(() => {
    monitorTimeout = null;
    if (!state.extensionEnabled) {
      stopDomObserver();
      return;
    }
    checkUrlChange();
    handlePromoAds();
    handleRecordedPolls();
    monitor();
    manageMonitorInterval();
  }, 150);
}

export function isLecturePage(): boolean {
  return isVideoPageContext();
}

let lastUrl = typeof location !== 'undefined' ? location.href : '';

export function checkUrlChange(): void {
  if (typeof location === 'undefined') return;
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    onLectureChanged();
  }
}

export function onLectureChanged(): void {
  redirectIfPwNotesPage();
  syncPwDarkMode();
  clearVideoCache();
  setActiveVideoElement(null);
  resetDistractionCaches();
  if (!isVideoPageContext()) {
    cleanupLeftVideoPage();
  } else {
    applySettingsHTML();
    handleRecordedPolls();
  }
  throttledMonitor();
  manageMonitorInterval();
}

// Start or stop the safety-net interval: runs only while waiting for controls on lecture pages
export function manageMonitorInterval(): void {
  const onWatch = isLecturePage();
  const healthy = areControlsHealthy();

  // If extension is disabled or controls are healthy or away from lecture pages, stop timer completely
  if (!state.extensionEnabled || !onWatch || healthy) {
    if (monitorIntervalId !== null) {
      clearInterval(monitorIntervalId);
      monitorIntervalId = null;
    }
    return;
  }

  // If on a lecture page and controls are not yet healthy, pulse once a second
  if (!monitorIntervalId) {
    monitorIntervalId = setInterval(() => {
      checkUrlChange();
      if (!state.extensionEnabled || areControlsHealthy()) {
        // Stop timer completely once controls are in place and healthy to save CPU
        if (monitorIntervalId !== null) {
          clearInterval(monitorIntervalId);
          monitorIntervalId = null;
        }
        return;
      }
      throttledMonitor();
    }, 1000);
  }
}

let wakeupInitialized = false;

// Global wake-up triggers on user interaction, navigation, and video playback
export function initWakeupTriggers(): void {
  if (wakeupInitialized || typeof window === 'undefined') return;
  wakeupInitialized = true;

  const onInteractionOrPlay = (e?: Event) => {
    if (!state.extensionEnabled) return;
    checkUrlChange();
    handlePromoAds();
    if (!isVideoPageContext() && !hasActiveVideoSession) {
      return;
    }
    if (state.enableSlideViewer && e) {
      const target = e.target instanceof Element ? e.target : null;
      if (
        target &&
        (target.closest('#timeline-wrapper') ||
          target.closest('[aria-label*="timeline" i]') ||
          target.closest('[title*="timeline" i]') ||
          target.closest('#footer-right-section') ||
          target.closest('[class*="slide-in" i]') ||
          target.closest('[data-drawer-close]'))
      ) {
        scheduleTimelineSlideSync();
      }
    }
    if (areControlsHealthy()) return;
    throttledMonitor();
  };

  // User interactions: click, touch, or keypress anywhere on the page
  window.addEventListener('pointerdown', onInteractionOrPlay, { capture: true, passive: true });
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (isUserTyping()) return;
      onInteractionOrPlay(e);
    },
    { capture: true, passive: true },
  );

  // Media play event: capture play events from any video on the page
  window.addEventListener('play', () => onInteractionOrPlay(), { capture: true, passive: true });

  // Browser back/forward navigation
  window.addEventListener('popstate', () => onInteractionOrPlay(), { passive: true });
}

// Main monitoring function
export function monitor(): void {
  if (isModifyingDOM) return;

  if (!state.extensionEnabled) {
    hasActiveVideoSession = false;
    isModifyingDOM = true;
    try {
      clearControlsTray();
      removeVolumeBoostControl();
      removeAllSlideActions();
      removeThinProgressBar();
      applyDistractorsState();
      syncAutoHideBossClass();
      setActiveVideoElement(null);
    } finally {
      isModifyingDOM = false;
    }
    return;
  }

  const video = getActiveVideo();
  const hasToolbar = !video && Boolean(findControlsToolbar());

  if (video || hasToolbar) {
    hasActiveVideoSession = true;
    if (video && video !== getActiveVideoElement()) {
      setupVideoListeners(video);
    }
    // Fast path: if all controls are already in the DOM and connected, still ensure Focus Toggles & Auto-Hide are enforced
    if (areControlsHealthy()) {
      isModifyingDOM = true;
      try {
        applySettingsHTML();
        applyDistractorsState();
        syncAutoHideBossClass();
        syncThinProgressBar();
        syncTimelineSlideActions();
      } finally {
        isModifyingDOM = false;
      }
      ensureAudioPipelineIfNeeded(video);
      return;
    }

    isModifyingDOM = true;
    try {
      injectFinishTimeBadge();
      injectSkipSilenceButton();
      injectVolumeBoostControl();
      injectSpeedControl();
      injectInstantHideButton();
      syncTimelineSlideActions();
      if (!state.extensionEnabled) {
        clearControlsTray();
        removeAllSlideActions();
      } else {
        removeControlsTrayIfEmpty();
      }
      applySettingsHTML();
      applyDistractorsState();
      syncAutoHideBossClass();
      syncThinProgressBar();
    } finally {
      isModifyingDOM = false;
    }
    ensureAudioPipelineIfNeeded(video);
  } else if (hasActiveVideoSession || (!isVideoPageContext() && hasLeakedRootClasses())) {
    isModifyingDOM = true;
    try {
      cleanupLeftVideoPage();
    } finally {
      isModifyingDOM = false;
    }
  }
}

export function stopDomObserver(): void {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (monitorTimeout) {
    clearTimeout(monitorTimeout);
    monitorTimeout = null;
  }
  if (monitorIntervalId !== null) {
    clearInterval(monitorIntervalId);
    monitorIntervalId = null;
  }
  monitor();
}

// Setup DOM Observer for dynamic injections and visibility synchronization
export function startDomObserver(): void {
  if (!state.extensionEnabled) {
    stopDomObserver();
    return;
  }
  if (observer) return;

  observer = new MutationObserver((mutations) => {
    if (isModifyingDOM || typeof document === 'undefined' || !state.extensionEnabled) return;

    let hasRelevantMutation = false;
    for (let i = 0; i < mutations.length; i++) {
      const mut = mutations[i];
      const target = mut.target as HTMLElement;

      // Skip mutations where only pwc elements were added
      if (mut.addedNodes.length > 0) {
        let onlySelf = true;
        for (let j = 0; j < mut.addedNodes.length; j++) {
          const node = mut.addedNodes[j] as HTMLElement;
          const id = node.id || '';
          const cls = typeof node.className === 'string' ? node.className : '';
          if (id.startsWith('pwc-') || cls.includes('pwc-')) continue;
          onlySelf = false;
          break;
        }
        if (onlySelf) continue;
      }

      // Always treat timeline drawer mounts and slide card additions as relevant
      if (
        state.enableSlideViewer &&
        target &&
        typeof target.closest === 'function' &&
        (target.id === 'timeline-wrapper' || target.closest('#timeline-wrapper'))
      ) {
        hasRelevantMutation = true;
        break;
      }

      if (mut.addedNodes.length > 0) {
        for (let j = 0; j < mut.addedNodes.length; j++) {
          const node = mut.addedNodes[j] as HTMLElement;
          if (
            state.enableSlideViewer &&
            node.nodeType === 1 &&
            (node.id === 'timeline-wrapper' ||
              node.querySelector?.('#timeline-wrapper, [data-slide-id], [id^="timeline-"]'))
          ) {
            hasRelevantMutation = true;
            break;
          }
        }
        if (hasRelevantMutation) break;
      }

      // Skip mutations strictly inside chat, doubt, comment, emote, or live interactive containers
      if (target && typeof target.closest === 'function') {
        const closestContainer = (selector: string): Element | null => {
          const match = target.closest(selector);
          return match && match !== document.documentElement && match !== document.body
            ? match
            : null;
        };
        if (
          closestContainer('[class*="chat" i]') ||
          closestContainer('[id*="chat" i]') ||
          closestContainer('[class*="doubt" i]') ||
          closestContainer('[class*="comment" i]') ||
          (!state.blockRecordedPolls && closestContainer('[class*="poll" i]')) ||
          closestContainer('[class*="emote" i]') ||
          closestContainer('[id*="emote" i]') ||
          closestContainer('#player-animation')
        ) {
          continue;
        }
      }

      hasRelevantMutation = true;
      break;
    }

    if (hasRelevantMutation) {
      throttledMonitor();
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  // Initial execution (sync SPA route state if URL changed while disabled)
  checkUrlChange();
  monitor();
  manageMonitorInterval();
}
