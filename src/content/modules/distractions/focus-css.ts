import { HideSettings } from '../../types';
import { state } from '../../state';
import { getActiveVideo, isVideoPageContext } from '../video/detector';
import {
  findSettingsButton,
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
  hideTimeText: 'pwc-hide-timetext',
  hideSetting: 'pwc-hide-setting',
};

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

  // Handle time display texts hiding
  const timeTexts = findTimeTexts();
  timeTexts.forEach((el) => {
    setHidden(el, activeSettings.hideTimeText);
    hideTimeSeparators(el, activeSettings.hideTimeText);
  });
}
