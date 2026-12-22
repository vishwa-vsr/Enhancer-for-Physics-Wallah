import { state } from '../../state';
import { getActiveVideo } from '../video/detector';
import { getOuterPlayerContainer } from '../distractions/elements';

export type PlayerBannerIcon =
  | 'volume-mute'
  | 'volume-low'
  | 'volume-med'
  | 'volume-high'
  | 'skip-silence'
  | 'warning'
  | 'info'
  | 'none';

export interface PlayerBannerOptions {
  /** Optional stable identifier used to update or dismiss a specific banner. */
  key?: string;
  /** Visual icon rendered on the left of the banner. */
  icon?: PlayerBannerIcon;
  /** Text message or metric label (e.g. '65%', 'Skip Silence ON'). */
  text: string;
  /** Optional 0–100 progress bar (used by Volume Scroll HUD). */
  progressPercent?: number;
  /** Auto-dismiss delay in ms. Defaults to 1800ms. */
  durationMs?: number;
}

const BANNER_ID = 'pwc-player-banner';
const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_DURATION_MS = 1800;

// Physics Wallah native speaker path geometry (Heroicons solid speaker-wave)
const PW_SPEAKER_CONE_PATH =
  'M13.5 4.06c0-1.336-1.616-2.005-2.56-1.06l-4.5 4.5H4.508c-1.141 0-2.318.664-2.66 1.905A9.76 9.76 0 0 0 1.5 12c0 .898.121 1.768.35 2.595.341 1.24 1.518 1.905 2.659 1.905h1.93l4.5 4.5c.945.945 2.561.276 2.561-1.06V4.06Z';
const PW_SPEAKER_INNER_WAVE_PATH =
  'M15.932 7.757a.75.75 0 0 1 1.061 0 6 6 0 0 1 0 8.486.75.75 0 0 1-1.06-1.061 4.5 4.5 0 0 0 0-6.364.75.75 0 0 1 0-1.06Z';
const PW_SPEAKER_OUTER_WAVE_PATH =
  'M18.584 5.106a.75.75 0 0 1 1.06 0c3.808 3.807 3.808 9.98 0 13.788a.75.75 0 0 1-1.06-1.06 8.25 8.25 0 0 0 0-11.668.75.75 0 0 1 0-1.06Z';

let bannerElement: HTMLElement | null = null;
let iconWrapper: HTMLElement | null = null;
let barWrapper: HTMLElement | null = null;
let barFill: HTMLElement | null = null;
let textLabel: HTMLElement | null = null;

let hideTimeout: ReturnType<typeof setTimeout> | null = null;
let activeBannerKey: string | null = null;
let lastRenderedIcon: PlayerBannerIcon | null = null;

function createSvgElement(tag: string, attrs: Record<string, string>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val);
  }
  return el;
}

function renderSpeakerSvg(level: 'mute' | 'low' | 'med' | 'high'): SVGElement {
  const svg = createSvgElement('svg', {
    viewBox: '0 0 24 24',
    width: '20',
    height: '20',
    fill: 'currentColor',
    'aria-hidden': 'true',
  });

  svg.appendChild(createSvgElement('path', { d: PW_SPEAKER_CONE_PATH }));

  if (level === 'mute') {
    svg.appendChild(
      createSvgElement('line', {
        x1: '21',
        y1: '9',
        x2: '16',
        y2: '15',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
      }),
    );
    svg.appendChild(
      createSvgElement('line', {
        x1: '16',
        y1: '9',
        x2: '21',
        y2: '15',
        stroke: 'currentColor',
        'stroke-width': '2',
        'stroke-linecap': 'round',
      }),
    );
  } else if (level === 'low') {
    svg.appendChild(createSvgElement('path', { d: PW_SPEAKER_INNER_WAVE_PATH }));
  } else {
    svg.appendChild(createSvgElement('path', { d: PW_SPEAKER_INNER_WAVE_PATH }));
    svg.appendChild(createSvgElement('path', { d: PW_SPEAKER_OUTER_WAVE_PATH }));
  }

  return svg;
}

function renderSkipSilenceSvg(): SVGElement {
  const svg = createSvgElement('svg', {
    viewBox: '0 0 24 24',
    width: '18',
    height: '18',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.1',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });

  svg.appendChild(createSvgElement('line', { x1: '3', y1: '10', x2: '3', y2: '14' }));
  svg.appendChild(createSvgElement('line', { x1: '7', y1: '6', x2: '7', y2: '18' }));
  svg.appendChild(createSvgElement('line', { x1: '11', y1: '3', x2: '11', y2: '21' }));
  svg.appendChild(createSvgElement('polyline', { points: '15 8 19 12 15 16' }));
  svg.appendChild(createSvgElement('line', { x1: '21', y1: '8', x2: '21', y2: '16' }));

  return svg;
}

function renderWarningSvg(): SVGElement {
  const svg = createSvgElement('svg', {
    viewBox: '0 0 24 24',
    width: '18',
    height: '18',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.1',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });

  svg.appendChild(
    createSvgElement('path', {
      d: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
    }),
  );
  svg.appendChild(createSvgElement('line', { x1: '12', y1: '9', x2: '12', y2: '13' }));
  svg.appendChild(
    createSvgElement('circle', {
      cx: '12',
      cy: '17',
      r: '0.6',
      fill: 'currentColor',
    }),
  );

  return svg;
}

function renderInfoSvg(): SVGElement {
  const svg = createSvgElement('svg', {
    viewBox: '0 0 24 24',
    width: '18',
    height: '18',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.1',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });

  svg.appendChild(createSvgElement('circle', { cx: '12', cy: '12', r: '9' }));
  svg.appendChild(createSvgElement('line', { x1: '12', y1: '16', x2: '12', y2: '12' }));
  svg.appendChild(
    createSvgElement('circle', {
      cx: '12',
      cy: '8.5',
      r: '0.6',
      fill: 'currentColor',
    }),
  );

  return svg;
}

function renderBannerIcon(container: HTMLElement, icon: PlayerBannerIcon): void {
  if (icon === 'none') {
    container.hidden = true;
    if (lastRenderedIcon !== 'none') {
      container.textContent = '';
      lastRenderedIcon = 'none';
    }
    return;
  }

  container.hidden = false;
  container.className = 'pwc-player-banner-icon';
  if (icon === 'warning') {
    container.classList.add('pwc-banner-icon-warning');
  } else if (icon === 'skip-silence' || icon === 'info') {
    container.classList.add('pwc-banner-icon-accent');
  }

  if (lastRenderedIcon === icon && container.childElementCount > 0) {
    return;
  }

  const prevIcon = lastRenderedIcon;
  container.textContent = '';
  lastRenderedIcon = icon;

  let nextSvg: SVGElement | null = null;
  switch (icon) {
    case 'volume-mute':
      nextSvg = renderSpeakerSvg('mute');
      break;
    case 'volume-low':
      nextSvg = renderSpeakerSvg('low');
      break;
    case 'volume-med':
      nextSvg = renderSpeakerSvg('med');
      break;
    case 'volume-high':
      nextSvg = renderSpeakerSvg('high');
      break;
    case 'skip-silence':
      nextSvg = renderSkipSilenceSvg();
      break;
    case 'warning':
      nextSvg = renderWarningSvg();
      break;
    case 'info':
      nextSvg = renderInfoSvg();
      break;
  }

  if (nextSvg) {
    const isSameSpeakerVisual =
      (prevIcon === 'volume-med' && icon === 'volume-high') ||
      (prevIcon === 'volume-high' && icon === 'volume-med');
    if (prevIcon !== null && prevIcon !== 'none' && !isSameSpeakerVisual) {
      nextSvg.classList.add('pwc-icon-swap');
    }
    container.appendChild(nextSvg);
  }
}

/** Resolve the active player overlay container (prefers outer player when fullscreened inside an ancestor). */
export function resolvePlayerOverlayMount(): HTMLElement | null {
  const video = getActiveVideo();
  const outer = getOuterPlayerContainer();

  if (document.fullscreenElement instanceof HTMLElement) {
    if (outer && document.fullscreenElement.contains(outer)) {
      return outer;
    }
    if (
      document.fullscreenElement.tagName === 'VIDEO' &&
      document.fullscreenElement.parentElement
    ) {
      return document.fullscreenElement.parentElement;
    }
    return document.fullscreenElement;
  }

  return outer || video?.parentElement || null;
}

function ensureBannerElement(): HTMLElement | null {
  const parent = resolvePlayerOverlayMount();
  if (!parent) return null;

  if (bannerElement && bannerElement.isConnected) {
    if (bannerElement.parentElement !== parent) {
      parent.appendChild(bannerElement);
    }
    return bannerElement;
  }

  const existing = document.getElementById(BANNER_ID);
  if (existing) {
    existing.remove();
  }

  const banner = document.createElement('div');
  banner.id = BANNER_ID;
  banner.className = 'pwc-player-banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  const wrapper = document.createElement('div');
  wrapper.className = 'pwc-player-banner-content';

  const icon = document.createElement('div');
  icon.className = 'pwc-player-banner-icon';

  const barWrap = document.createElement('div');
  barWrap.className = 'pwc-player-banner-bar';
  barWrap.hidden = true;
  const fill = document.createElement('div');
  fill.className = 'pwc-player-banner-bar-fill';
  barWrap.appendChild(fill);

  const text = document.createElement('span');
  text.className = 'pwc-player-banner-text';

  wrapper.appendChild(icon);
  wrapper.appendChild(barWrap);
  wrapper.appendChild(text);

  banner.appendChild(wrapper);
  parent.appendChild(banner);

  bannerElement = banner;
  iconWrapper = icon;
  barWrapper = barWrap;
  barFill = fill;
  textLabel = text;
  lastRenderedIcon = null;

  return banner;
}

function renderBannerContent(options: PlayerBannerOptions): HTMLElement | null {
  const banner = ensureBannerElement();
  if (!banner || !iconWrapper || !barWrapper || !barFill || !textLabel) {
    return null;
  }

  const wasVisible = banner.classList.contains('pwc-banner-visible');
  const hasProgress = typeof options.progressPercent === 'number';

  banner.classList.toggle('pwc-banner-has-progress', hasProgress);

  renderBannerIcon(iconWrapper, options.icon ?? 'none');

  if (hasProgress) {
    const clamped = Math.max(0, Math.min(100, Math.round(options.progressPercent!)));
    barWrapper.hidden = false;
    barFill.style.width = `${clamped}%`;
  } else {
    barWrapper.hidden = true;
    barFill.style.width = '0%';
  }

  textLabel.textContent = options.text;

  if (!wasVisible) {
    // Trigger reflow only when transitioning from hidden -> visible so scroll updates never flicker
    void banner.offsetHeight;
    banner.classList.add('pwc-banner-visible');
  }

  return banner;
}

function clearHideTimeout(): void {
  if (hideTimeout) {
    clearTimeout(hideTimeout);
    hideTimeout = null;
  }
}

function dismissVisibleBanner(): void {
  clearHideTimeout();
  activeBannerKey = null;
  if (bannerElement) {
    bannerElement.classList.remove('pwc-banner-visible');
  }
}

/**
 * Show the shared top-center in-player banner (Volume Scroll, Skip Silence, etc.).
 * Enforces single-slot visibility: temporary banners replace each other.
 */
export function showPlayerBanner(options: PlayerBannerOptions): void {
  clearHideTimeout();

  activeBannerKey = options.key ?? null;
  const rendered = renderBannerContent(options);
  if (!rendered) return;

  const delayMs = Math.max(150, Math.round(options.durationMs ?? DEFAULT_DURATION_MS));
  hideTimeout = setTimeout(() => {
    hideTimeout = null;
    dismissVisibleBanner();
  }, delayMs);
}

/**
 * Dismiss the currently visible banner.
 * If `key` is provided, only dismisses the banner if it matches that key.
 */
export function hidePlayerBanner(key?: string): void {
  if (!key || activeBannerKey === key) {
    dismissVisibleBanner();
  }
}

/**
 * Display a snappy in-player feedback pill when a keyboard shortcut triggers
 * (e.g. '1.5x', '1.0x Normal', 'Fullscreen', 'Live Chat').
 * Respects state.showShortcutAlerts and auto-dismisses after 1800ms.
 */
export function showShortcutBanner(text: string): void {
  if (!state.showShortcutAlerts) return;
  showPlayerBanner({
    key: 'shortcut-alert',
    text,
    durationMs: DEFAULT_DURATION_MS,
    icon: 'none',
  });
}
