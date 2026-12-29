import { state, safeSetSettings } from '../../state';
import { getActiveVideo, getCachedVideo, isVideoPageContext } from '../video/detector';
import { getBaseNormalSpeed } from '../video/controller';
import { getOuterPlayerContainer } from '../distractions/elements';
import {
  applyDistractorsState,
  applySettingsHTML,
  isLiveVideo,
  shouldHideNativeTimeForCurrentVideo,
} from '../distractions/focus-css';
import {
  getNextTimeDisplayMode,
  isDetailedFinishTime,
  shouldHideNativeTime,
  shouldShowFinishTime,
} from '../../../shared/time-display';

export { isLiveVideo };

const TIME_DISPLAY_GROUP_CLASS = 'pwc-time-display-group';
const TIME_DISPLAY_CLICKABLE_CLASS = 'pwc-time-display-clickable';
const TIME_BADGE_VISIBLE_CLASS = 'pwc-time-badge-visible';
const TIME_DISPLAY_EMPTY_CLASS = 'pwc-time-display-empty';
const TIME_DISPLAY_CYCLE_TITLE = 'Click to change time display';
const SCALE_CLASSES = ['pwc-time-compact', 'pwc-time-tight', 'pwc-time-xs'] as const;

const boundCycleHosts = new WeakSet<Element>();
let timeDisplayResizeObserver: ResizeObserver | null = null;
let observedResizeContainer: Element | null = null;
let trackedScaleHost: HTMLElement | null = null;
let trackedInteractiveElements: HTMLElement[] = [];

interface TimeDisplayTarget {
  host: HTMLElement;
  insertAfter: Element | null;
  resizeContainer: Element | null;
  isVjsFallback: boolean;
  timeItemElements: HTMLElement[];
  scopeToItems: boolean;
}

function isTimeDisplayFeatureActive(): boolean {
  return state.extensionEnabled && state.timeDisplayEnabled;
}

function hasVisibleHostButton(host: HTMLElement): boolean {
  const buttons = host.querySelectorAll('button');
  for (let i = 0; i < buttons.length; i++) {
    const btn = buttons[i];
    if (
      btn.hidden ||
      btn.hasAttribute('hidden') ||
      btn.getAttribute('aria-hidden') === 'true' ||
      btn.style.display === 'none' ||
      btn.style.visibility === 'hidden'
    ) {
      continue;
    }
    return true;
  }
  return false;
}

function updateScaleClasses(el: HTMLElement, width: number): void {
  if (width <= 0) return;
  el.classList.toggle('pwc-time-compact', width <= 720);
  el.classList.toggle('pwc-time-tight', width <= 520);
  el.classList.toggle('pwc-time-xs', width <= 400);
}

function disconnectResizeObserver(): void {
  if (timeDisplayResizeObserver) {
    timeDisplayResizeObserver.disconnect();
    timeDisplayResizeObserver = null;
  }
  observedResizeContainer = null;
  if (trackedScaleHost) {
    trackedScaleHost.classList.remove(...SCALE_CLASSES);
    trackedScaleHost = null;
  }
}

function syncResizeObserver(scaleHost: HTMLElement, resizeContainer: Element | null): void {
  const container = resizeContainer || scaleHost.parentElement || scaleHost;
  const width = (container as HTMLElement).clientWidth || 0;

  if (typeof ResizeObserver === 'undefined') {
    trackedScaleHost = scaleHost;
    updateScaleClasses(scaleHost, width);
    return;
  }

  if (
    observedResizeContainer === container &&
    trackedScaleHost === scaleHost &&
    timeDisplayResizeObserver
  ) {
    updateScaleClasses(scaleHost, width);
    return;
  }

  disconnectResizeObserver();
  observedResizeContainer = container;
  trackedScaleHost = scaleHost;
  updateScaleClasses(scaleHost, width);

  timeDisplayResizeObserver = new ResizeObserver((entries) => {
    if (!trackedScaleHost || !trackedScaleHost.isConnected) {
      disconnectResizeObserver();
      return;
    }
    const nextWidth = entries[0]?.contentRect?.width ?? (container as HTMLElement).clientWidth;
    updateScaleClasses(trackedScaleHost, nextWidth);
  });
  timeDisplayResizeObserver.observe(container);
}

function setCycleCue(el: HTMLElement, enabled: boolean): void {
  if (enabled) {
    el.classList.add(TIME_DISPLAY_CLICKABLE_CLASS);
    if (el.getAttribute('title') !== TIME_DISPLAY_CYCLE_TITLE) {
      el.setAttribute('title', TIME_DISPLAY_CYCLE_TITLE);
    }
    if (!boundCycleHosts.has(el)) {
      boundCycleHosts.add(el);
      el.addEventListener('click', handleTimeDisplayClick);
    }
  } else {
    el.classList.remove(TIME_DISPLAY_CLICKABLE_CLASS);
    if (el.getAttribute('title') === TIME_DISPLAY_CYCLE_TITLE) {
      el.removeAttribute('title');
    }
  }
}

function resetElementState(el: HTMLElement): void {
  setCycleCue(el, false);
  el.classList.remove(
    TIME_DISPLAY_GROUP_CLASS,
    TIME_DISPLAY_EMPTY_CLASS,
    TIME_BADGE_VISIBLE_CLASS,
    ...SCALE_CLASSES,
  );
}

function clearTrackedInteractiveState(): void {
  trackedInteractiveElements.forEach(resetElementState);
  trackedInteractiveElements = [];
}

function handleTimeDisplayClick(e: Event): void {
  if (!isTimeDisplayFeatureActive() || state.timeDisplayMode === 'none') return;
  const target = e.target instanceof Element ? e.target : null;
  if (target && target.closest('button, a, input, select, textarea')) return;

  e.preventDefault();
  e.stopPropagation();

  const next = getNextTimeDisplayMode(state.timeDisplayMode);
  state.timeDisplayMode = next;
  safeSetSettings({ timeDisplayMode: next });
  applySettingsHTML();
  applyDistractorsState();
  injectFinishTimeBadge();
  updateFinishTime();
}

function findTimeDisplayTarget(): TimeDisplayTarget | null {
  const outer = getOuterPlayerContainer();
  const currentTimeEl =
    outer?.querySelector<HTMLElement>('#current-time-placeholder') ||
    document.getElementById('current-time-placeholder');
  const totalTimeEl =
    outer?.querySelector<HTMLElement>('#total-time-placeholder') ||
    document.getElementById('total-time-placeholder');

  if (totalTimeEl || currentTimeEl) {
    const anchor = totalTimeEl || currentTimeEl;
    const host =
      totalTimeEl?.parentElement &&
      currentTimeEl?.parentElement &&
      totalTimeEl.parentElement === currentTimeEl.parentElement
        ? totalTimeEl.parentElement
        : anchor?.parentElement;
    if (host && host.isConnected) {
      const resizeContainer =
        host.closest('#progress-placeholder, #player-footer-controls, .player-footer, .vjs-control-bar') ||
        outer ||
        host.parentElement;
      const timeItemElements = [currentTimeEl, totalTimeEl].filter(
        (el): el is HTMLElement => el !== null && !el.classList.contains('w-0'),
      );
      return {
        host,
        insertAfter: anchor,
        resizeContainer,
        isVjsFallback: false,
        timeItemElements,
        scopeToItems: hasVisibleHostButton(host),
      };
    }
  }

  const video = getCachedVideo() || getActiveVideo();
  const controlBar =
    outer?.querySelector<HTMLElement>('.vjs-control-bar') ||
    video?.closest('.video-js')?.querySelector<HTMLElement>('.vjs-control-bar') ||
    document.querySelector<HTMLElement>('.vjs-control-bar');

  if (controlBar && controlBar.isConnected) {
    const durationEl = controlBar.querySelector<HTMLElement>('.vjs-duration');
    const remainingEl = controlBar.querySelector<HTMLElement>('.vjs-remaining-time');
    const vjsCurrentEl = controlBar.querySelector<HTMLElement>('.vjs-current-time');
    const vjsDividerEl = controlBar.querySelector<HTMLElement>('.vjs-time-divider');
    const timeItemElements = [vjsCurrentEl, vjsDividerEl, durationEl, remainingEl].filter(
      (el): el is HTMLElement => el !== null,
    );
    return {
      host: controlBar,
      insertAfter: durationEl || remainingEl || vjsCurrentEl,
      resizeContainer: controlBar,
      isVjsFallback: true,
      timeItemElements,
      scopeToItems: true,
    };
  }

  return null;
}

function createFinishTimeBadge(): HTMLElement {
  const badge = document.createElement('div');
  badge.id = 'pwc-finish-time-badge';
  badge.className = 'pwc-finish-time-badge';
  for (const part of ['sep', 'prefix', 'clock', 'left']) {
    const span = document.createElement('span');
    span.className = `pwc-finish-${part}`;
    badge.appendChild(span);
  }
  return badge;
}

function setBadgeSpan(el: HTMLElement | null, text: string): void {
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
  const desiredDisplay = text ? '' : 'none';
  if (el.style.display !== desiredDisplay) el.style.display = desiredDisplay;
}

function renderBadge(
  badge: HTMLElement,
  opts: { sep: string; prefix: string; clock: string; left: string; live: boolean; showSep: boolean },
): void {
  let sepEl = badge.querySelector<HTMLElement>('.pwc-finish-sep');
  const prefixEl = badge.querySelector<HTMLElement>('.pwc-finish-prefix');
  if (!sepEl && prefixEl) {
    sepEl = document.createElement('span');
    sepEl.className = 'pwc-finish-sep';
    badge.insertBefore(sepEl, prefixEl);
  }
  setBadgeSpan(sepEl, opts.sep);
  setBadgeSpan(prefixEl, opts.prefix);
  setBadgeSpan(badge.querySelector<HTMLElement>('.pwc-finish-clock'), opts.clock);
  setBadgeSpan(badge.querySelector<HTMLElement>('.pwc-finish-left'), opts.left);
  badge.style.display = 'inline-flex';
  badge.classList.toggle('pwc-finish-live', opts.live);
  badge.classList.toggle('pwc-finish-has-sep', opts.showSep);
}

function hideBadge(badge: HTMLElement, isLive = false): void {
  badge.style.display = 'none';
  badge.classList.remove('pwc-finish-live', 'pwc-finish-has-sep');
  syncHostVisibilityClasses(false, isLive);
}

function syncHostVisibilityClasses(badgeVisible: boolean, isLive = false): void {
  const isEmpty = !isLive && shouldHideNativeTime(state.timeDisplayMode) && !badgeVisible;
  for (const el of trackedInteractiveElements) {
    if (el.classList.contains(TIME_DISPLAY_GROUP_CLASS)) {
      el.classList.toggle(TIME_DISPLAY_EMPTY_CLASS, isEmpty);
      el.classList.toggle(TIME_BADGE_VISIBLE_CLASS, badgeVisible);
    }
  }
}

function syncHostState(target: TimeDisplayTarget, badge: HTMLElement | null): void {
  const canCycle = isTimeDisplayFeatureActive() && state.timeDisplayMode !== 'none';
  const nextTracked = target.scopeToItems
    ? [...(target.isVjsFallback ? [] : [target.host]), ...target.timeItemElements, ...(badge ? [badge] : [])]
    : [target.host];

  trackedInteractiveElements.forEach((el) => {
    if (!nextTracked.includes(el)) resetElementState(el);
  });
  trackedInteractiveElements = nextTracked;

  if (!target.isVjsFallback) {
    target.host.classList.add(TIME_DISPLAY_GROUP_CLASS);
    if (target.scopeToItems) {
      target.host.classList.remove(TIME_DISPLAY_EMPTY_CLASS);
    }
    if (!badge) {
      target.host.classList.remove(TIME_BADGE_VISIBLE_CLASS);
      if (!target.scopeToItems) target.host.classList.remove(TIME_DISPLAY_EMPTY_CLASS);
    }
    setCycleCue(target.host, !target.scopeToItems && canCycle);
  }

  if (target.scopeToItems) {
    target.timeItemElements.forEach((el) => setCycleCue(el, canCycle));
    if (badge) setCycleCue(badge, canCycle);
  } else if (badge) {
    setCycleCue(badge, false);
  }

  syncResizeObserver(target.host, target.resizeContainer);
}

// Calculate how many seconds behind the live edge the student currently is
export function getLiveStreamLag(video: HTMLVideoElement): number | null {
  try {
    if (video.seekable && video.seekable.length > 0) {
      const liveEnd = video.seekable.end(video.seekable.length - 1);
      if (isFinite(liveEnd) && liveEnd > 0) {
        return Math.max(0, liveEnd - video.currentTime);
      }
    }
  } catch {
    // Ignore seekable read errors
  }

  if (isFinite(video.duration) && video.duration > 0) {
    return Math.max(0, video.duration - video.currentTime);
  }
  return null;
}

// Check if PW has a visible "Go Live" button inside the active player container
export function hasGoLiveButton(): boolean {
  const outer = getOuterPlayerContainer();
  const scope =
    outer?.querySelector('#progress-placeholder') ||
    document.getElementById('progress-placeholder') ||
    outer?.querySelector('#player-footer-controls, .vjs-control-bar') ||
    outer;
  if (!scope) return false;

  const candidates = scope.querySelectorAll(
    '#live-poll, button, [role="button"], .vjs-live-control, [class*="live-control" i]',
  );
  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
    const text = (el.textContent || '').trim().toLowerCase();
    if (aria === 'go live' || text === 'go live' || text.startsWith('go live')) {
      return true;
    }
  }
  return false;
}

function formatLagTime(seconds: number): string {
  const roundedSec = Math.round(seconds);
  if (roundedSec < 60) return `${Math.max(1, roundedSec)}s`;
  const mins = Math.round(roundedSec / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

// Update dynamic lecture finish time or live catch-up text in the bottom-left time row
export function updateFinishTime(): void {
  const badge = document.getElementById('pwc-finish-time-badge') as HTMLElement | null;
  if (!badge) return;

  const mode = state.timeDisplayMode;
  if (!isTimeDisplayFeatureActive() || !shouldShowFinishTime(mode)) {
    hideBadge(badge);
    return;
  }

  const video = getCachedVideo() || getActiveVideo();
  if (!video) {
    hideBadge(badge);
    return;
  }

  // Keep pwc-hide-timetext in sync if live state flips after metadata loads
  const expectedHideTimeText =
    isTimeDisplayFeatureActive() &&
    isVideoPageContext() &&
    shouldHideNativeTimeForCurrentVideo(video);
  if (document.documentElement.classList.contains('pwc-hide-timetext') !== expectedHideTimeText) {
    applySettingsHTML();
    applyDistractorsState();
  }

  const isLive = isLiveVideo(video);
  // On live streams, 'simple' and 'detailed' keep PW's native live time visible, so always show '|'
  const showSep = !shouldHideNativeTime(mode) || isLive;
  const sep = showSep ? '|' : '';

  // Keep hover pill & tooltip scoping synced if a live button toggles visibility dynamically
  const target = findTimeDisplayTarget();
  if (target) syncHostState(target, badge);

  if (isLive) {
    const hasGoLive = hasGoLiveButton();
    const lagSec = getLiveStreamLag(video);
    if (!hasGoLive && (lagSec === null || lagSec <= 25)) {
      hideBadge(badge, true);
      return;
    }

    const prefix =
      lagSec !== null && lagSec > 25
        ? hasGoLive
          ? `-${formatLagTime(lagSec)} behind`
          : `Behind Live (-${formatLagTime(lagSec)})`
        : 'Behind Live';

    renderBadge(badge, { sep, prefix, clock: '', left: '', live: true, showSep });
    syncHostVisibilityClasses(true, true);
    return;
  }

  if (!isFinite(video.duration) || video.duration <= 0) {
    hideBadge(badge);
    return;
  }

  const remainingSec = Math.max(0, video.duration - (video.currentTime || 0));
  if (remainingSec <= 0.5) {
    hideBadge(badge);
    return;
  }

  const baseSpeed = getBaseNormalSpeed();
  const speed = baseSpeed > 0 ? baseSpeed : video.playbackRate || 1.0;
  const adjustedSec = remainingSec / speed;
  const finishDate = new Date(Date.now() + adjustedSec * 1000);

  let hours = finishDate.getHours();
  const minutes = finishDate.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;

  const totalRemMinutes = Math.round(adjustedSec / 60);
  const remStr =
    totalRemMinutes < 60
      ? `${totalRemMinutes}m`
      : totalRemMinutes % 60 > 0
        ? `${Math.floor(totalRemMinutes / 60)}h ${totalRemMinutes % 60}m`
        : `${Math.floor(totalRemMinutes / 60)}h`;

  renderBadge(badge, {
    sep,
    prefix: 'Ends at ',
    clock: `${hours}:${minutes} ${ampm}`,
    left: isDetailedFinishTime(mode) ? ` • ${remStr} left` : '',
    live: false,
    showSep,
  });
  syncHostVisibilityClasses(true);
}

// Cleanly remove finish time badge, click cues, host classes, and ResizeObserver
export function removeFinishTimeBadge(): void {
  document.getElementById('pwc-finish-time-badge')?.remove();
  clearTrackedInteractiveState();
  disconnectResizeObserver();
}

// Check whether bottom-left time display and finish-time badge match current state
export function isFinishTimeHealthy(): boolean {
  const badge = document.getElementById('pwc-finish-time-badge');
  if (!isTimeDisplayFeatureActive()) {
    return !badge && trackedInteractiveElements.length === 0 && !timeDisplayResizeObserver;
  }

  const target = findTimeDisplayTarget();
  const mode = state.timeDisplayMode;

  if (mode === 'none') {
    if (badge) return false;
    if (target) {
      if (!target.isVjsFallback && target.host.classList.contains(TIME_DISPLAY_CLICKABLE_CLASS)) {
        return false;
      }
      if (target.timeItemElements.some((el) => el.classList.contains(TIME_DISPLAY_CLICKABLE_CLASS))) {
        return false;
      }
    }
    return true;
  }

  if (!target) return !badge;

  if (!target.isVjsFallback && !target.host.classList.contains(TIME_DISPLAY_GROUP_CLASS)) {
    return false;
  }
  if (target.scopeToItems) {
    if (!target.isVjsFallback && target.host.classList.contains(TIME_DISPLAY_CLICKABLE_CLASS)) {
      return false;
    }
    if (target.timeItemElements.some((el) => !el.classList.contains(TIME_DISPLAY_CLICKABLE_CLASS))) {
      return false;
    }
  } else if (!target.host.classList.contains(TIME_DISPLAY_CLICKABLE_CLASS)) {
    return false;
  }

  if (!shouldShowFinishTime(mode)) return !badge;
  if (!badge || !badge.isConnected || badge.parentElement !== target.host) return false;
  if (target.insertAfter && badge.previousElementSibling !== target.insertAfter) return false;
  if (target.scopeToItems && !badge.classList.contains(TIME_DISPLAY_CLICKABLE_CLASS)) return false;

  return true;
}

// Inject finish time badge into the bottom-left time row and wire click-to-cycle + narrow scaling
export function injectFinishTimeBadge(): void {
  if (!isTimeDisplayFeatureActive()) {
    removeFinishTimeBadge();
    return;
  }

  const target = findTimeDisplayTarget();
  if (!shouldShowFinishTime(state.timeDisplayMode)) {
    document.getElementById('pwc-finish-time-badge')?.remove();
    if (target) {
      syncHostState(target, null);
    } else {
      clearTrackedInteractiveState();
      disconnectResizeObserver();
    }
    return;
  }

  if (!target) return;

  const badge =
    (document.getElementById('pwc-finish-time-badge') as HTMLElement | null) ||
    createFinishTimeBadge();

  if (target.insertAfter) {
    if (badge.parentElement !== target.host || badge.previousElementSibling !== target.insertAfter) {
      target.host.insertBefore(badge, target.insertAfter.nextSibling);
    }
  } else if (badge.parentElement !== target.host) {
    target.host.appendChild(badge);
  }

  syncHostState(target, badge);
  updateFinishTime();
}
