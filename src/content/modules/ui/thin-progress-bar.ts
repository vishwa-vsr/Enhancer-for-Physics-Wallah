import { state } from '../../state';
import { clamp } from '../../../shared/utils';
import { sanitizeHexColor, sanitizeThinBarHeight } from '../../../shared/colors';
import { getActiveVideo, getCachedVideo } from '../video/detector';
import { getOuterPlayerContainer } from '../distractions/elements';
import { isLiveVideo } from './finish-time';
import { resolvePlayerOverlayMount } from './player-banner';

export const THIN_PROGRESS_BAR_ID = 'pwc-thin-progress-bar';

const VISIBLE_CLASS = 'pwc-thin-progress-visible';
const HIDING_CLASSES = ['!hidden', 'hidden', 'invisible', 'h-0'] as const;

let barElement: HTMLElement | null = null;
let bufferedFill: HTMLElement | null = null;
let progressFill: HTMLElement | null = null;

let footerAttrObserver: MutationObserver | null = null;
let observedElementsKey = '';
let isTransitionListenerBound = false;
let lastAppliedHeight = '';
let lastAppliedColor = '';

function disconnectFooterObserver(): void {
  if (footerAttrObserver) {
    footerAttrObserver.disconnect();
    footerAttrObserver = null;
  }
  observedElementsKey = '';
}

function isElementVisuallyHidden(el: Element): boolean {
  for (let i = 0; i < HIDING_CLASSES.length; i++) {
    if (el.classList.contains(HIDING_CLASSES[i])) {
      return true;
    }
  }

  // PW keeps base `opacity-0` alongside `opacity-100` while controls are visible.
  if (el.classList.contains('opacity-0') && !el.classList.contains('opacity-100')) {
    return true;
  }

  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return false;
  }

  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return true;
  }

  const opacity = parseFloat(style.opacity);
  return Number.isFinite(opacity) && opacity < 0.05;
}

function collectPwFooterChain(container: HTMLElement): HTMLElement[] {
  const pwFooterControls = container.querySelector<HTMLElement>('#player-footer-controls');
  const pwPlayerFooter = container.querySelector<HTMLElement>('.player-footer');
  const rootFooter = pwFooterControls || pwPlayerFooter;
  if (!rootFooter) return [];

  const chain: HTMLElement[] = [rootFooter];
  if (pwPlayerFooter && pwPlayerFooter !== rootFooter) {
    chain.push(pwPlayerFooter);
  }
  const interactiveLayer = container.querySelector('#interactive-layer-wrapper');
  let curr: HTMLElement | null = rootFooter.parentElement;
  let steps = 0;

  while (
    curr &&
    curr !== container &&
    curr !== interactiveLayer &&
    curr !== document.body &&
    steps < 3
  ) {
    chain.push(curr);
    curr = curr.parentElement;
    steps++;
  }

  return chain;
}

function arePlayerControlsHidden(container: HTMLElement | null): boolean {
  if (!container) return false;

  const outer = getOuterPlayerContainer();
  const hasHiddenClass = (el: HTMLElement | null): boolean =>
    Boolean(
      el &&
      (el.classList.contains('pwc-collapsed-state') ||
        el.classList.contains('pwc-autohide-inactive')),
    );

  if (hasHiddenClass(container) || hasHiddenClass(outer)) {
    return true;
  }

  // When extension Auto-Hide is active, .pwc-autohide-boss keeps controls visible until inactive.
  if (state.autoHideControls) {
    return false;
  }

  const footerScope =
    outer && container !== outer && outer.contains(container) === false && container.contains(outer)
      ? outer
      : container;
  const footerChain = collectPwFooterChain(footerScope);
  if (footerChain.length > 0) {
    return footerChain.some((el) => isElementVisuallyHidden(el));
  }

  const vjsRoot = container.classList.contains('video-js')
    ? container
    : container.querySelector<HTMLElement>('.video-js');
  if (vjsRoot?.classList.contains('vjs-user-inactive')) {
    return true;
  }

  const vjsBar = container.querySelector<HTMLElement>('.vjs-control-bar');
  return vjsBar ? isElementVisuallyHidden(vjsBar) : false;
}

function syncNativeFooterObserver(container: HTMLElement): void {
  if (
    !state.extensionEnabled ||
    !state.thinProgressBar ||
    state.thinProgressBarAlwaysVisible ||
    state.autoHideControls
  ) {
    disconnectFooterObserver();
    return;
  }

  if (typeof MutationObserver === 'undefined') return;

  const targets: HTMLElement[] = collectPwFooterChain(container);
  if (targets.length === 0) {
    const vjsRoot = container.classList.contains('video-js')
      ? container
      : container.querySelector<HTMLElement>('.video-js');
    const vjsBar = container.querySelector<HTMLElement>('.vjs-control-bar');
    if (vjsRoot) targets.push(vjsRoot);
    if (vjsBar) targets.push(vjsBar);
  }

  if (targets.length === 0) {
    disconnectFooterObserver();
    return;
  }

  const nextKey = targets.map((el) => `${el.tagName}#${el.id}.${el.className}`).join('|');
  if (footerAttrObserver && observedElementsKey === nextKey) {
    return;
  }

  disconnectFooterObserver();
  observedElementsKey = nextKey;
  footerAttrObserver = new MutationObserver(() => {
    syncThinProgressBar();
  });

  for (const el of targets) {
    footerAttrObserver.observe(el, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
  }
}

function ensureTransitionListener(): void {
  if (isTransitionListenerBound || typeof document === 'undefined') return;
  isTransitionListenerBound = true;
  document.addEventListener(
    'transitionend',
    (e: TransitionEvent) => {
      if (
        !state.extensionEnabled ||
        !state.thinProgressBar ||
        state.thinProgressBarAlwaysVisible ||
        state.autoHideControls
      ) {
        return;
      }
      if (e.propertyName !== 'opacity' && e.propertyName !== 'visibility') return;
      const mount = resolvePlayerOverlayMount();
      if (mount && e.target instanceof Node && mount.contains(e.target)) {
        syncThinProgressBar();
      }
    },
    true,
  );
}

function findBufferedEnd(video: HTMLVideoElement, currentTime: number): number {
  try {
    const buffered = video.buffered;
    if (!buffered || buffered.length === 0) return 0;

    let bestEnd = 0;
    for (let i = 0; i < buffered.length; i++) {
      const start = buffered.start(i);
      const end = buffered.end(i);
      if (start <= currentTime + 0.5 && end >= currentTime) {
        bestEnd = Math.max(bestEnd, end);
      }
    }
    if (bestEnd > 0) return bestEnd;
    return currentTime;
  } catch (_e) {
    return currentTime;
  }
}

function computeWindowRatios(
  curr: number,
  bufferedEnd: number,
  start: number,
  end: number,
): { progress: number; buffered: number } {
  const span = end - start;
  const progress = clamp((curr - start) / span, 0, 1);
  const buffered = clamp(Math.max(progress, (bufferedEnd - start) / span), 0, 1);
  return { progress, buffered };
}

function computeProgressRatios(video: HTMLVideoElement): { progress: number; buffered: number } {
  const curr = Math.max(0, video.currentTime || 0);
  const bufferedEnd = findBufferedEnd(video, curr);

  if (isLiveVideo(video)) {
    try {
      if (video.seekable && video.seekable.length > 0) {
        const liveStart = video.seekable.start(0);
        const liveEnd = video.seekable.end(video.seekable.length - 1);
        if (Number.isFinite(liveEnd) && liveEnd > liveStart) {
          return computeWindowRatios(curr, bufferedEnd, liveStart, liveEnd);
        }
      }
    } catch (_e) {
      // Fall back to duration or pinned live edge below
    }

    if (Number.isFinite(video.duration) && video.duration > 0) {
      return computeWindowRatios(curr, bufferedEnd, 0, video.duration);
    }

    return { progress: 1, buffered: 1 };
  }

  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    return { progress: 0, buffered: 0 };
  }

  return computeWindowRatios(curr, bufferedEnd, 0, video.duration);
}

function ensureThinProgressBarElement(parent: HTMLElement): HTMLElement {
  if (barElement && barElement.isConnected && bufferedFill && progressFill) {
    if (barElement.parentElement !== parent) {
      parent.appendChild(barElement);
    }
    return barElement;
  }

  const existing = document.getElementById(THIN_PROGRESS_BAR_ID);
  if (existing) {
    existing.remove();
  }

  const bar = document.createElement('div');
  bar.id = THIN_PROGRESS_BAR_ID;
  bar.className = 'pwc-thin-progress-bar';
  bar.setAttribute('aria-hidden', 'true');

  const buffered = document.createElement('div');
  buffered.className = 'pwc-thin-progress-buffered';

  const fill = document.createElement('div');
  fill.className = 'pwc-thin-progress-fill';

  bar.appendChild(buffered);
  bar.appendChild(fill);
  parent.appendChild(bar);

  barElement = bar;
  bufferedFill = buffered;
  progressFill = fill;
  lastAppliedHeight = '';
  lastAppliedColor = '';

  return bar;
}

export function removeThinProgressBar(): void {
  disconnectFooterObserver();
  const existing = barElement || document.getElementById(THIN_PROGRESS_BAR_ID);
  if (existing) {
    existing.remove();
  }
  barElement = null;
  bufferedFill = null;
  progressFill = null;
  lastAppliedHeight = '';
  lastAppliedColor = '';
}

export function isThinProgressBarHealthy(): boolean {
  if (!state.extensionEnabled || !state.thinProgressBar) {
    return !document.getElementById(THIN_PROGRESS_BAR_ID);
  }
  const mount = resolvePlayerOverlayMount();
  const video = getCachedVideo() || getActiveVideo();
  if (!mount || !video) return true;

  const bar = document.getElementById(THIN_PROGRESS_BAR_ID);
  return Boolean(bar && bar.isConnected && bar.parentElement === mount);
}

/** Sync mount, visibility, and current/buffered playback ratios for the thin bottom progress bar. */
export function syncThinProgressBar(): void {
  if (!state.extensionEnabled || !state.thinProgressBar) {
    removeThinProgressBar();
    return;
  }

  const video = getCachedVideo() || getActiveVideo();
  const mount = resolvePlayerOverlayMount();
  if (!video || !mount) {
    removeThinProgressBar();
    return;
  }

  ensureTransitionListener();
  syncNativeFooterObserver(mount);

  const bar = ensureThinProgressBarElement(mount);
  const nextHeight = `${sanitizeThinBarHeight(state.thinProgressBarHeight)}px`;
  if (lastAppliedHeight !== nextHeight) {
    bar.style.setProperty('height', nextHeight, 'important');
    lastAppliedHeight = nextHeight;
  }

  if (progressFill) {
    const playedColor = sanitizeHexColor(state.thinProgressBarColor);
    if (lastAppliedColor !== playedColor) {
      progressFill.style.setProperty('background', playedColor, 'important');
      lastAppliedColor = playedColor;
    }
  }

  const shouldShow = state.thinProgressBarAlwaysVisible || arePlayerControlsHidden(mount);
  bar.classList.toggle(VISIBLE_CLASS, shouldShow);

  if (shouldShow && bufferedFill && progressFill) {
    const { progress, buffered } = computeProgressRatios(video);
    bufferedFill.style.transform = `scaleX(${buffered})`;
    progressFill.style.transform = `scaleX(${progress})`;
  }
}
