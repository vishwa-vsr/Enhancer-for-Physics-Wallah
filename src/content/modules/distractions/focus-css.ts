import { HideSettings } from '../../types';
import { state } from '../../state';
import { shouldHideNativeTime } from '../../../shared/time-display';
import { getActiveVideo, getCachedVideo, isVideoPageContext } from '../video/detector';
import {
  findSettingsButton,
  getOuterPlayerContainer,
  setHidden,
  isProtectedPlayerStructure,
  resolvePlayerToolbarSlots,
  syncTimelineVisibility,
  findTimeTexts,
  hideTimeSeparators,
  findDoubtButton,
  findChatButton,
  findAskAIButton,
} from './elements';

function shouldHideDistraction(
  key: keyof HideSettings,
  currentSettings: HideSettings,
  onVideoPage = isVideoPageContext(),
): boolean {
  return state.extensionEnabled && onVideoPage && currentSettings[key] === true;
}

// Toggle mapping keys to documentElement class names
export const classMap: Record<keyof HideSettings, string> = {
  hideAskAI: 'pwc-hide-ask-ai',
  hideDoubt: 'pwc-hide-doubt',
  hideChat: 'pwc-hide-chat',
  hideNotes: 'pwc-hide-notes',
  hideNoteTimeline: 'pwc-hide-notetimeline',
  hideTimeLine: 'pwc-hide-timeline',
  hideSetting: 'pwc-hide-setting',
  hidePlayPause: 'pwc-hide-play-pause',
  hideRewind: 'pwc-hide-rewind',
  hideForward: 'pwc-hide-forward',
  hideVolume: 'pwc-hide-volume',
};

// Helper to detect if the active video is a live stream
export function isLiveVideo(video: HTMLVideoElement): boolean {
  if (video.duration === Infinity) return true;

  const player = video.closest('.video-js, [class*="video-player" i], #video-player-container');
  if (player) {
    if (
      player.classList.contains('vjs-live') ||
      player.classList.contains('vjs-liveui') ||
      player.classList.contains('vjs-live-streaming') ||
      player.querySelector('.vjs-live-display, .vjs-live-control') !== null
    ) {
      return true;
    }
  }

  const liveBadge = document.querySelector(
    '.player-header [class*="live" i], .video-player-app [class*="live" i], [class*="live-tag" i], [class*="live-badge" i], [class*="live-indicator" i]',
  );
  if (liveBadge && (liveBadge.textContent || '').trim().toUpperCase().includes('LIVE')) {
    return true;
  }

  return false;
}

// On live lectures, 'simple' and 'detailed' keep PW's native live time visible; only 'none' hides it.
export function shouldHideNativeTimeForCurrentVideo(video?: HTMLVideoElement | null): boolean {
  if (!state.timeDisplayEnabled) return false;
  const mode = state.timeDisplayMode;
  if (mode === 'none') return true;
  if (!shouldHideNativeTime(mode)) return false;
  const activeVideo = video ?? getCachedVideo() ?? getActiveVideo();
  if (activeVideo && isLiveVideo(activeVideo)) {
    return false;
  }
  return true;
}

// Apply layout class tags to documentElement for zero-flicker hiding
export function applySettingsHTML(settings?: HideSettings): void {
  const root = document.documentElement;
  const currentSettings = settings || state.hideSettings;
  const onVideoPage = isVideoPageContext();

  (Object.keys(classMap) as (keyof HideSettings)[]).forEach((key) => {
    const className = classMap[key];
    const shouldHide = shouldHideDistraction(key, currentSettings, onVideoPage);
    if (shouldHide) {
      root.classList.add(className);
    } else {
      root.classList.remove(className);
    }
  });

  const hideTimeText =
    state.extensionEnabled &&
    state.timeDisplayEnabled &&
    onVideoPage &&
    shouldHideNativeTimeForCurrentVideo();
  root.classList.toggle('pwc-hide-timetext', hideTimeText);

  const isTimeModeNone =
    state.extensionEnabled &&
    state.timeDisplayEnabled &&
    onVideoPage &&
    state.timeDisplayMode === 'none';
  root.classList.toggle('pwc-time-mode-none', isTimeModeNone);

  if (state.extensionEnabled && onVideoPage && state.allowShortcutsWhenHidden) {
    root.classList.add('pwc-allow-hidden-shortcuts');
  } else {
    root.classList.remove('pwc-allow-hidden-shortcuts');
  }
}

// Hide or restore distracting elements depending on settings using the unified toolbar slot map.
export function applyDistractorsState(): void {
  const activeSettings: Record<string, boolean> = {};
  const onVideoPage = isVideoPageContext();
  const hideKeys = Object.keys(classMap) as (keyof HideSettings)[];
  for (const key of hideKeys) {
    activeSettings[key] = shouldHideDistraction(key, state.hideSettings, onVideoPage);
  }

  const video = getActiveVideo();
  if (video) {
    const settingsBtn = findSettingsButton();
    if (settingsBtn && !isProtectedPlayerStructure(settingsBtn)) {
      setHidden(settingsBtn, activeSettings.hideSetting);
    }

    const playerContainer = getOuterPlayerContainer();
    if (playerContainer) {
      const leftBarControls: Array<[string, boolean]> = [
        ['#play-pause-action, .vjs-play-control', activeSettings.hidePlayPause],
        ['#time_backward_button', activeSettings.hideRewind],
        ['#time_forward_button', activeSettings.hideForward],
        ['#volume-btn-icon, .vjs-volume-panel', activeSettings.hideVolume],
      ];
      for (const [selector, shouldHide] of leftBarControls) {
        playerContainer.querySelectorAll(selector).forEach((el) => {
          const isVolumeHost = el.id === 'volume-btn-icon';
          if (isVolumeHost || !isProtectedPlayerStructure(el)) {
            setHidden(el, shouldHide, isVolumeHost ? { allowVolumeControl: true } : undefined);
          }
        });
      }
    }

    const slots = resolvePlayerToolbarSlots();
    slots.notes.forEach((btn) => setHidden(btn, activeSettings.hideNotes));
    slots.notetimeline.forEach((btn) => setHidden(btn, activeSettings.hideNoteTimeline));

    const applySlotOrFallback = (
      matched: Element[],
      fallbackFinder: () => Element | null,
      slotName: string,
      shouldHide: boolean,
    ) => {
      if (matched.length > 0) {
        matched.forEach((btn) => setHidden(btn, shouldHide));
        return;
      }
      const fallback = fallbackFinder();
      if (fallback && !isProtectedPlayerStructure(fallback)) {
        if (fallback.getAttribute('data-pwc-slot') !== slotName) {
          fallback.setAttribute('data-pwc-slot', slotName);
        }
        setHidden(fallback, shouldHide);
      }
    };

    applySlotOrFallback(slots.doubt, findDoubtButton, 'doubt', activeSettings.hideDoubt);
    applySlotOrFallback(slots.chat, findChatButton, 'chat', activeSettings.hideChat);
    applySlotOrFallback(slots.askai, findAskAIButton, 'askai', activeSettings.hideAskAI);
  }

  // Sync injected Speed Widget visibility with master & Video Speed switches
  const container = document.getElementById('pwc-speed-control');
  if (container) {
    setHidden(container, !state.extensionEnabled || !state.videoSpeedEnabled);
  }

  // Handle Skip Silence icon hiding
  const ssContainer = document.getElementById('pwc-ss-container');
  if (ssContainer) {
    setHidden(ssContainer, !state.extensionEnabled || !state.skipSilenceEnabled);
  }

  // Handle timeline hiding and prevent duplicate progress bars on AI-chapter lectures
  syncTimelineVisibility(activeSettings.hideTimeLine);

  // Handle time display texts hiding (gated by timeDisplayEnabled, keeping native time on live simple/detailed)
  const hideTimeText =
    state.extensionEnabled &&
    state.timeDisplayEnabled &&
    onVideoPage &&
    shouldHideNativeTimeForCurrentVideo(video);
  const timeTexts = findTimeTexts();
  timeTexts.forEach((el) => {
    if (el.id === 'pwc-finish-time-badge' || el.closest?.('#pwc-finish-time-badge')) return;
    setHidden(el, hideTimeText);
    hideTimeSeparators(el, hideTimeText);
  });
}
