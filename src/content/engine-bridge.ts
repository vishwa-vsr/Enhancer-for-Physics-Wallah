// Main World Engine Bridge for Video.js
// Runs in the webpage context (world: MAIN, run_at: document_start)
// Directly interacts with Video.js, VHS, and stream quality levels

import {
  PW_OPEN_DPP_NEW_TAB_EVENT,
  PW_OPEN_DPP_NEW_TAB_REQUEST_EVENT,
  PW_OPEN_DPP_URL_EVENT,
  shouldInterceptDppNavigation,
} from '../shared/dpp';
import {
  LEGACY_PW_NATIVE_PDF_STORAGE_KEY,
  PW_NATIVE_PDF_EVENT,
  PW_NATIVE_PDF_REQUEST_EVENT,
  extractPdfUrlFromNotesUrl,
  isDirectPdfAssetUrl,
  isPwNotesViewerPath,
  redirectToNativePdfIfOnNotesPage,
} from '../shared/pdf';

(function initPwcEngineBridge() {
  interface VhsOptions {
    bandwidth?: number;
    limitRenditionByPlayerDimensions?: boolean;
    enableLowInitialPlaylist?: boolean;
    useBandwidthFromLocalStorage?: boolean;
    [key: string]: unknown;
  }

  interface PlaylistAttributes {
    RESOLUTION?: {
      width?: number;
      height?: number;
    };
    BANDWIDTH?: number;
    [key: string]: unknown;
  }

  interface PlaylistEntry {
    attributes?: PlaylistAttributes;
    uri?: string;
    [key: string]: unknown;
  }

  interface MasterPlaylist {
    playlists?: PlaylistEntry[];
    [key: string]: unknown;
  }

  interface VhsRepresentation {
    height?: number;
    width?: number;
    bandwidth?: number;
    enabled?: (enable?: boolean) => boolean;
    [key: string]: unknown;
  }

  interface VhsTech {
    bandwidth?: number;
    playlists?: {
      master?: MasterPlaylist;
      media?: (playlist?: PlaylistEntry) => PlaylistEntry | undefined;
      [key: string]: unknown;
    };
    selectPlaylist?: () => PlaylistEntry | undefined;
    representations?: () => VhsRepresentation[];
    mainSegmentLoader_?: {
      abort?: () => void;
      reset_?: () => void;
      [key: string]: unknown;
    };
    masterPlaylistController_?: {
      mediaSource?: MediaSource;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  }

  interface QualityLevel {
    id?: string;
    label?: string;
    width?: number;
    height?: number;
    bitrate?: number;
    enabled?: boolean;
    [key: string]: unknown;
  }

  interface QualityLevelList {
    length: number;
    [index: number]: QualityLevel;
    on?: (event: string, callback: () => void) => void;
    addEventListener?: (event: string, callback: () => void) => void;
    __pwc_attached?: boolean;
    [key: string]: unknown;
  }

  interface PlayerTech extends VhsTech {
    vhs?: VhsTech;
    representations?: () => VhsRepresentation[];
  }

  interface VideoJsPlayer {
    tech?: (options?: { IWillNotUseThisInPlugins?: boolean }) => PlayerTech | null;
    qualityLevels?: () => QualityLevelList | null;
    currentTime?: (time?: number) => number;
    paused?: () => boolean;
    __pwc_abr_hooked?: boolean;
    [key: string]: unknown;
  }

  interface VideoJsGlobal {
    options?: {
      vhs?: VhsOptions;
      html5?: {
        vhs?: VhsOptions;
        [key: string]: unknown;
      };
      [key: string]: unknown;
    };
    players?: Record<string, VideoJsPlayer>;
    getAllPlayers?: () => VideoJsPlayer[];
    [key: string]: unknown;
  }

  interface PwcWindow {
    __PWC_ENGINE_BRIDGE_INITIALIZED__?: boolean;
    __PWC_LAST_TARGET_QUALITY__?: string;
    videojs?: VideoJsGlobal;
  }

  const BRIDGE_LOADED_ATTR = 'pwcBridgeLoaded';

  function markBridgeLoaded(): boolean {
    if (document.documentElement) {
      document.documentElement.dataset[BRIDGE_LOADED_ATTR] = '1';
      return true;
    }
    return false;
  }

  const pwcWin = window as unknown as PwcWindow;
  if (
    pwcWin.__PWC_ENGINE_BRIDGE_INITIALIZED__ ||
    document.documentElement?.dataset?.[BRIDGE_LOADED_ATTR] === '1'
  ) {
    markBridgeLoaded();
    return;
  }
  pwcWin.__PWC_ENGINE_BRIDGE_INITIALIZED__ = true;
  if (!markBridgeLoaded()) {
    document.addEventListener(
      'readystatechange',
      () => {
        markBridgeLoaded();
      },
      { once: true },
    );
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        markBridgeLoaded();
      },
      { once: true },
    );
  }

  // ===== Quick Exit & beforeunload Silencing Setup (Issue #14) =====
  let isQuickExiting = false;
  let quickExitResetTimer: ReturnType<typeof setTimeout> | undefined;

  function getCaptureFlag(
    options?: boolean | AddEventListenerOptions | EventListenerOptions,
  ): boolean {
    return typeof options === 'boolean' ? options : Boolean(options?.capture);
  }

  interface BeforeUnloadRecord {
    target: EventTarget;
    type: string;
    orig: EventListenerOrEventListenerObject;
    wrapped: EventListenerOrEventListenerObject;
    options?: boolean | AddEventListenerOptions;
  }

  const registeredBeforeUnloadRecords: BeforeUnloadRecord[] = [];
  const beforeUnloadListenerMap = new WeakMap<object, EventListenerOrEventListenerObject>();

  const origEventTargetAddEventListener = EventTarget.prototype.addEventListener;
  const origEventTargetRemoveEventListener = EventTarget.prototype.removeEventListener;

  EventTarget.prototype.addEventListener = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (type === 'beforeunload' && listener) {
      const key = typeof listener === 'object' ? listener : (listener as object);
      let wrapped = beforeUnloadListenerMap.get(key);
      if (!wrapped) {
        wrapped = function (this: unknown, event: Event) {
          if (isQuickExiting) {
            // Silently suppress - prevents PW's handler from setting returnValue or calling preventDefault
            return;
          }
          return typeof listener === 'function'
            ? listener.call(this, event)
            : listener.handleEvent(event);
        };
        beforeUnloadListenerMap.set(key, wrapped);
      }

      const capture = getCaptureFlag(options);
      const alreadyTracked = registeredBeforeUnloadRecords.some(
        (r) => r.target === this && r.orig === listener && getCaptureFlag(r.options) === capture,
      );
      if (!alreadyTracked) {
        registeredBeforeUnloadRecords.push({
          target: this,
          type,
          orig: listener,
          wrapped,
          options,
        });
      }

      return origEventTargetAddEventListener.call(this, type, wrapped, options);
    }
    return origEventTargetAddEventListener.call(this, type, listener, options);
  };

  EventTarget.prototype.removeEventListener = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | EventListenerOptions,
  ) {
    if (type === 'beforeunload' && listener) {
      const wrapped = beforeUnloadListenerMap.get(listener);
      if (wrapped) {
        const capture = getCaptureFlag(options);
        const idx = registeredBeforeUnloadRecords.findIndex(
          (r) =>
            r.target === this &&
            (r.orig === listener || r.wrapped === wrapped) &&
            getCaptureFlag(r.options) === capture,
        );
        if (idx !== -1) {
          registeredBeforeUnloadRecords.splice(idx, 1);
        }
        return origEventTargetRemoveEventListener.call(this, type, wrapped, options);
      }
    }
    return origEventTargetRemoveEventListener.call(this, type, listener, options);
  };

  // Intercept window.onbeforeunload property assignment
  let customOnBeforeUnload: ((this: Window, ev: BeforeUnloadEvent) => unknown) | null = null;
  try {
    const winProto = Object.getPrototypeOf(window);
    const desc =
      Object.getOwnPropertyDescriptor(window, 'onbeforeunload') ||
      Object.getOwnPropertyDescriptor(winProto, 'onbeforeunload');

    Object.defineProperty(window, 'onbeforeunload', {
      configurable: true,
      enumerable: true,
      get() {
        if (isQuickExiting) return null;
        return customOnBeforeUnload;
      },
      set(val: ((this: Window, ev: BeforeUnloadEvent) => unknown) | null) {
        if (typeof val === 'function') {
          customOnBeforeUnload = function (this: Window, ev: BeforeUnloadEvent) {
            if (isQuickExiting) return undefined;
            return val.call(this, ev);
          };
        } else {
          customOnBeforeUnload = val;
        }
        if (desc && desc.set) {
          try {
            desc.set.call(window, customOnBeforeUnload);
          } catch {
            /* ignore */
          }
        }
      },
    });
  } catch {
    /* ignore */
  }

  let targetQuality: string = pwcWin.__PWC_LAST_TARGET_QUALITY__ || '720p';
  let activePollTimer: number | undefined = undefined;
  let hasModifiedQuality = false;

  let isConstantQualityEnabled: boolean = false;
  try {
    isConstantQualityEnabled = localStorage.getItem('pwc_constant_quality') === 'true';
  } catch {
    // Ignored: localStorage unavailable
  }

  let isBlockRecordedPollsEnabled: boolean = false;
  try {
    isBlockRecordedPollsEnabled = localStorage.getItem('pwc_block_recorded_polls') === 'true';
  } catch {
    // Ignored: localStorage unavailable
  }

  // Path A: Neutralize recorded poll cuepoints/text tracks if scheduled via Video.js / HTMLMediaElement
  try {
    if (typeof TextTrack !== 'undefined' && TextTrack.prototype && TextTrack.prototype.addCue) {
      const origAddCue = TextTrack.prototype.addCue;
      TextTrack.prototype.addCue = function (cue: TextTrackCue) {
        if (isBlockRecordedPollsEnabled) {
          const cueObj = cue as unknown as { id?: string; text?: string };
          const cueText = (cueObj.text || cueObj.id || '').toLowerCase();
          const trackLabel = (this.label || this.id || '').toLowerCase();
          if (cueText.includes('poll') || trackLabel.includes('poll')) {
            return;
          }
        }
        return origAddCue.call(this, cue);
      };
    }
  } catch {
    // Ignored: TextTrack API unavailable
  }

  // 1. Pre-seed localStorage bandwidth for VHS before player boots (only if constant quality is active)
  if (isConstantQualityEnabled) {
    try {
      const existing = localStorage.getItem('videojs-vhs');
      const data = existing ? JSON.parse(existing) : {};
      data.bandwidth = 100000000; // 100 Mbps
      localStorage.setItem('videojs-vhs', JSON.stringify(data));
    } catch {
      // Ignored: localStorage unavailable
    }
  }

  // Helper to configure high bandwidth options on VHS instances
  function applyHighBandwidthProfile(vhs: VhsOptions): void {
    vhs.bandwidth = 100000000; // 100 Mbps
    vhs.limitRenditionByPlayerDimensions = false;
    vhs.enableLowInitialPlaylist = false;
    vhs.useBandwidthFromLocalStorage = true;
  }

  // 2. Pre-configure global Video.js defaults to prevent low-res startup (only if constant quality is active)
  function seedVideoJsOptions(vjs: VideoJsGlobal): void {
    if (!isConstantQualityEnabled || !vjs || !vjs.options) return;
    try {
      vjs.options.vhs = vjs.options.vhs || {};
      applyHighBandwidthProfile(vjs.options.vhs);

      if (vjs.options.html5) {
        vjs.options.html5.vhs = vjs.options.html5.vhs || {};
        applyHighBandwidthProfile(vjs.options.html5.vhs);
      }
    } catch {
      // Ignored: VHS options not configurable
    }
  }

  if (pwcWin.videojs) {
    seedVideoJsOptions(pwcWin.videojs);
  } else {
    let _vjs: VideoJsGlobal | undefined = pwcWin.videojs;
    try {
      Object.defineProperty(window, 'videojs', {
        configurable: true,
        enumerable: true,
        get() {
          return _vjs;
        },
        set(val: VideoJsGlobal) {
          _vjs = val;
          seedVideoJsOptions(val);
        },
      });
    } catch {
      // Ignored: window.videojs property already sealed
    }
  }

  function getPlayer(): VideoJsPlayer | null {
    try {
      // 1. Check video elements and parents
      const videoEl = document.querySelector('video') as
        (HTMLVideoElement & { player?: VideoJsPlayer }) | null;
      if (videoEl && videoEl.player) {
        return videoEl.player;
      }
      if (
        videoEl?.parentElement &&
        (videoEl.parentElement as HTMLElement & { player?: VideoJsPlayer }).player
      ) {
        return (videoEl.parentElement as HTMLElement & { player?: VideoJsPlayer }).player!;
      }

      // 2. Check Video.js containers
      const vjsEl = document.querySelector('.video-js, .video-player-app, [id^="vjs_video_"]') as
        (HTMLElement & { player?: VideoJsPlayer }) | null;
      if (vjsEl && vjsEl.player) {
        return vjsEl.player;
      }

      // 3. Check window.videojs players registry
      const vjs = (window as unknown as { videojs?: VideoJsGlobal }).videojs;
      if (vjs) {
        if (vjs.players) {
          const keys = Object.keys(vjs.players);
          if (keys.length > 0) return vjs.players[keys[0]];
        }
        if (typeof vjs.getAllPlayers === 'function') {
          const all = vjs.getAllPlayers();
          if (all && all.length > 0) return all[0];
        }
      }

      // 4. Scan for any DOM element holding a .player property
      const elements = document.querySelectorAll('.video-js, [class*="vjs-"], video');
      for (let i = 0; i < elements.length; i++) {
        const p = (elements[i] as HTMLElement & { player?: VideoJsPlayer }).player;
        if (p) return p;
      }
    } catch {
      // Ignored: DOM query error
    }
    return null;
  }

  function getQualityLevels(): QualityLevelList | null {
    const player = getPlayer();
    if (player && typeof player.qualityLevels === 'function') {
      return player.qualityLevels() || null;
    }
    return null;
  }

  // Shared helper to find the closest item index by resolution height
  function findClosestIndexByHeight(
    items: Array<{ height?: number }>,
    targetHeight: number,
  ): number {
    if (!items || items.length === 0) return -1;
    const exact = items.findIndex((item) => item.height === targetHeight);
    if (exact !== -1) return exact;

    let closestIdx = 0;
    let minDiff = Infinity;
    for (let i = 0; i < items.length; i++) {
      const h = items[i]?.height || 0;
      const diff = Math.abs(h - targetHeight);
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = i;
      }
    }
    return closestIdx;
  }

  // Hook VHS selectPlaylist early so chunk 0 downloads in 720p directly
  function hookPlayerABR(player: VideoJsPlayer) {
    if (!isConstantQualityEnabled || !player || player.__pwc_abr_hooked) return;
    player.__pwc_abr_hooked = true;

    try {
      const tech =
        typeof player.tech === 'function' ? player.tech({ IWillNotUseThisInPlugins: true }) : null;
      const vhs = tech?.vhs;
      if (vhs && typeof vhs.selectPlaylist === 'function') {
        const origSelectPlaylist = vhs.selectPlaylist;
        let initialChunkSelected = false;

        vhs.selectPlaylist = function (...args: unknown[]) {
          if (!isConstantQualityEnabled) {
            return origSelectPlaylist.apply(this, args as Parameters<typeof origSelectPlaylist>);
          }
          if (!initialChunkSelected && targetQuality && targetQuality !== 'auto') {
            initialChunkSelected = true;
            const clean = targetQuality.replace('p', '');
            const targetHeight = parseInt(clean, 10);
            const master = vhs.playlists?.master;
            const playlists =
              args && args[0] && Array.isArray(args[0])
                ? (args[0] as PlaylistEntry[])
                : master && Array.isArray(master.playlists)
                  ? master.playlists
                  : null;
            if (playlists && playlists.length > 0) {
              const heights = playlists.map((p) => ({ height: p.attributes?.RESOLUTION?.height }));
              const bestIdx = findClosestIndexByHeight(heights, targetHeight);
              if (bestIdx >= 0 && playlists[bestIdx]) {
                const chosen = playlists[bestIdx];
                return chosen;
              }
            }
          }
          return origSelectPlaylist.apply(this, args as Parameters<typeof origSelectPlaylist>);
        };
        if (typeof player.on === 'function') {
          player.on('loadstart', () => {
            initialChunkSelected = false;
          });
        }
      }
    } catch {
      // Ignored: VHS ABR hook not supported on this player
    }
  }

  function attachLevelsListeners(levels: QualityLevelList | null) {
    if (!levels || levels.__pwc_attached) return;
    levels.__pwc_attached = true;

    const onAdd = () => {
      if (isConstantQualityEnabled && targetQuality) applyQuality(targetQuality);
    };

    try {
      if (typeof levels.on === 'function') {
        levels.on('addqualitylevel', onAdd);
      }
      if (typeof levels.addEventListener === 'function') {
        levels.addEventListener('addqualitylevel', onAdd);
      }
    } catch {
      // Ignored: quality level listeners failed
    }
  }

  function applyQuality(quality: string): boolean {
    const normalized = (quality || 'auto').toLowerCase().trim();
    const clean = normalized.replace('p', '');
    const isAuto = clean === 'auto';
    if (!isAuto) {
      targetQuality = normalized;
      pwcWin.__PWC_LAST_TARGET_QUALITY__ = targetQuality;
    }

    const player = getPlayer();
    if (player && isConstantQualityEnabled) {
      hookPlayerABR(player);
    }

    const targetHeight = isAuto ? 0 : parseInt(clean, 10);

    let applied = false;

    // Layer 1: Apply via player.qualityLevels()
    const levels = getQualityLevels();
    if (levels && levels.length > 0) {
      if (isConstantQualityEnabled) {
        attachLevelsListeners(levels);
      }

      if (isAuto) {
        for (let i = 0; i < levels.length; i++) {
          levels[i].enabled = true;
        }
        applied = true;
      } else {
        const levelItems: Array<{ height?: number }> = [];
        for (let i = 0; i < levels.length; i++) {
          levelItems.push({ height: levels[i]?.height });
        }
        const matchIdx = findClosestIndexByHeight(levelItems, targetHeight);

        for (let i = 0; i < levels.length; i++) {
          if (levels[i]) {
            levels[i].enabled = i === matchIdx;
          }
        }
        applied = matchIdx !== -1;
        if (applied) {
          hasModifiedQuality = true;
        }
      }
    }

    // Layer 2: Apply via VHS representations API (fallback if qualityLevels not present)
    if (!applied && player) {
      try {
        const tech =
          typeof player.tech === 'function'
            ? player.tech({ IWillNotUseThisInPlugins: true })
            : null;
        const reps = tech?.vhs?.representations
          ? tech.vhs.representations()
          : typeof tech?.representations === 'function'
            ? tech.representations()
            : null;
        if (reps && reps.length > 0) {
          if (isAuto) {
            reps.forEach(
              (r: VhsRepresentation) => typeof r.enabled === 'function' && r.enabled(true),
            );
            applied = true;
          } else {
            const matchIdx = findClosestIndexByHeight(reps, targetHeight);
            const matchRep = matchIdx >= 0 ? reps[matchIdx] : null;
            if (matchRep) {
              reps.forEach((r: VhsRepresentation) => {
                if (typeof r.enabled === 'function') {
                  r.enabled(r === matchRep);
                }
              });
              applied = true;
              hasModifiedQuality = true;
            }
          }
        }
      } catch {
        // Ignored: VHS representations API not accessible
      }
    }

    return applied;
  }

  // Active polling loop: retries every 250ms for up to 15 seconds after video begins loading
  function startQualityEnforcementLoop() {
    if (!isConstantQualityEnabled) return;
    if (activePollTimer !== undefined) clearInterval(activePollTimer);
    let attempts = 0;
    activePollTimer = window.setInterval(() => {
      attempts++;
      const player = getPlayer();
      if (player) {
        hookPlayerABR(player);
      }
      const levels = getQualityLevels();
      const hasLevels = levels && levels.length > 0;
      if (hasLevels) {
        attachLevelsListeners(levels);
        const success = applyQuality(targetQuality);
        if (success || attempts > 20) {
          if (activePollTimer !== undefined) {
            clearInterval(activePollTimer);
            activePollTimer = undefined;
          }
        }
      } else if (attempts > 60) {
        if (activePollTimer !== undefined) {
          clearInterval(activePollTimer);
          activePollTimer = undefined;
        }
      }
    }, 250);
  }

  // Listen for quality commands from PWC content script
  window.addEventListener('PWC_SET_QUALITY', (event: Event) => {
    if (!isConstantQualityEnabled) return;
    const customEvt = event as CustomEvent<{ quality?: string }>;
    if (customEvt && customEvt.detail && customEvt.detail.quality) {
      applyQuality(customEvt.detail.quality);
    }
  });

  window.addEventListener('PWC_SET_CONSTANT_QUALITY_ENABLED', (event: Event) => {
    const customEvt = event as CustomEvent<{ enabled?: boolean }>;
    if (customEvt && customEvt.detail !== undefined) {
      isConstantQualityEnabled = !!customEvt.detail.enabled;
      try {
        localStorage.setItem('pwc_constant_quality', isConstantQualityEnabled ? 'true' : 'false');
      } catch {
        // Ignored: localStorage not writable
      }

      if (isConstantQualityEnabled) {
        if (pwcWin.videojs) {
          seedVideoJsOptions(pwcWin.videojs);
        }
        const player = getPlayer();
        if (player) {
          hookPlayerABR(player);
        }
        if (document.querySelector('video') || getPlayer()) {
          startQualityEnforcementLoop();
        }
        applyQuality(targetQuality);
      } else {
        if (activePollTimer !== undefined) {
          clearInterval(activePollTimer);
          activePollTimer = undefined;
        }
        if (hasModifiedQuality) {
          applyQuality('auto');
          hasModifiedQuality = false;
        }
      }
    }
  });

  window.addEventListener('PWC_SET_BLOCK_RECORDED_POLLS', (event: Event) => {
    const customEvt = event as CustomEvent<{ enabled?: boolean }>;
    if (customEvt && customEvt.detail !== undefined) {
      isBlockRecordedPollsEnabled = !!customEvt.detail.enabled;
      try {
        localStorage.setItem(
          'pwc_block_recorded_polls',
          isBlockRecordedPollsEnabled ? 'true' : 'false',
        );
      } catch {
        // Ignored: localStorage not writable
      }
    }
  });

  // Start initial enforcement loop only if constant quality is enabled and a video or player already exists
  if (isConstantQualityEnabled && (document.querySelector('video') || getPlayer())) {
    startQualityEnforcementLoop();
  }

  // Monitor video lifecycle events: loadstart and loadedmetadata only
  document.addEventListener(
    'loadstart',
    (e: Event) => {
      if (isConstantQualityEnabled && e.target instanceof HTMLVideoElement) {
        startQualityEnforcementLoop();
      }
    },
    true,
  );

  document.addEventListener(
    'loadedmetadata',
    (e: Event) => {
      if (isConstantQualityEnabled && e.target instanceof HTMLVideoElement) {
        const player = getPlayer();
        if (player) hookPlayerABR(player);
        applyQuality(targetQuality);
      }
    },
    true,
  );

  // ===== Native Browser PDF Viewer Bypass =====
  let isNativePdfViewerEnabled = false;
  try {
    localStorage.removeItem(LEGACY_PW_NATIVE_PDF_STORAGE_KEY);
  } catch {
    // Ignored: localStorage unavailable
  }

  function syncNativePdfForCurrentUrl(): boolean {
    syncFetchInterceptor();
    if (!isNativePdfViewerEnabled) return false;
    return redirectToNativePdfIfOnNotesPage();
  }

  let origFetch: typeof window.fetch | null = null;
  let wrappedFetch: typeof window.fetch | null = null;

  function isPlainUnauthenticatedGetFetch(input: RequestInfo | URL, init?: RequestInit): boolean {
    const method = (
      init?.method ||
      (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    if (method !== 'GET') return false;

    const hasAuthHeader = (headers: HeadersInit | undefined): boolean => {
      if (!headers) return false;
      if (typeof Headers !== 'undefined' && headers instanceof Headers) {
        return headers.has('authorization');
      }
      if (Array.isArray(headers)) {
        return headers.some(([k]) => k.toLowerCase() === 'authorization');
      }
      return Object.keys(headers).some((k) => k.toLowerCase() === 'authorization');
    };

    if (hasAuthHeader(init?.headers)) return false;
    if (
      typeof Request !== 'undefined' &&
      input instanceof Request &&
      hasAuthHeader(input.headers)
    ) {
      return false;
    }
    return true;
  }

  // Fallback for ?contentId=... notes URLs where PW resolves the PDF via API and fetches it in react-pdf.
  // Only wrap window.fetch on notes pages while Native PDF Viewer is enabled so PW fetch errors on video pages aren't blamed on this bridge.
  function syncFetchInterceptor(): void {
    const shouldIntercept =
      isNativePdfViewerEnabled && isPwNotesViewerPath(window.location.pathname);
    try {
      if (shouldIntercept) {
        if (wrappedFetch || typeof window.fetch !== 'function') return;
        const currentFetch = window.fetch;
        const nextFetch: typeof window.fetch = function (
          this: Window,
          input: RequestInfo | URL,
          init?: RequestInit,
        ): Promise<Response> {
          if (
            isNativePdfViewerEnabled &&
            isPwNotesViewerPath(window.location.pathname) &&
            !extractPdfUrlFromNotesUrl(window.location.href) &&
            isPlainUnauthenticatedGetFetch(input, init)
          ) {
            const rawUrl =
              typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
            if (rawUrl) {
              const pdfAssetUrl = isDirectPdfAssetUrl(rawUrl, window.location.origin);
              if (pdfAssetUrl && pdfAssetUrl !== window.location.href) {
                window.location.replace(pdfAssetUrl);
                return new Promise<Response>(() => {});
              }
            }
          }
          return currentFetch.call(this ?? window, input, init);
        };
        window.fetch = nextFetch;
        origFetch = currentFetch;
        wrappedFetch = nextFetch;
      } else if (wrappedFetch && origFetch && window.fetch === wrappedFetch) {
        window.fetch = origFetch;
        origFetch = null;
        wrappedFetch = null;
      }
    } catch {
      // Ignored: fetch non-configurable
    }
  }

  window.addEventListener(PW_NATIVE_PDF_EVENT, (event: Event) => {
    const customEvt = event as CustomEvent<{ enabled?: boolean }>;
    if (customEvt && customEvt.detail !== undefined) {
      isNativePdfViewerEnabled = !!customEvt.detail.enabled;
      syncNativePdfForCurrentUrl();
    }
  });

  // ===== Open DPP in New Tab Interception (Issue #71) =====
  let isOpenDppNewTabEnabled = false;
  let lastDispatchedDppUrl = '';
  let lastDispatchedDppAt = 0;

  interface NavigationNavigateEventLike extends Event {
    readonly hashChange?: boolean;
    readonly downloadRequest?: string | null;
    readonly formData?: FormData | null;
    readonly navigationType?: string;
    readonly destination?: { readonly url?: string };
  }

  interface NavigationApiLike {
    addEventListener?: (
      type: string,
      listener: (event: NavigationNavigateEventLike) => void,
    ) => void;
  }

  const navigationApi = (window as unknown as { navigation?: NavigationApiLike }).navigation;
  const hasNavigationApi = typeof navigationApi?.addEventListener === 'function';

  function isSameTabOpenTarget(target?: string): boolean {
    const normalized = (target || '').trim().toLowerCase();
    return (
      normalized === '' ||
      normalized === '_self' ||
      normalized === '_top' ||
      normalized === '_parent'
    );
  }

  function dispatchOpenDppUrl(targetUrl: string): void {
    const now = Date.now();
    if (targetUrl === lastDispatchedDppUrl && now - lastDispatchedDppAt < 500) {
      return;
    }
    lastDispatchedDppUrl = targetUrl;
    lastDispatchedDppAt = now;
    try {
      window.dispatchEvent(new CustomEvent(PW_OPEN_DPP_URL_EVENT, { detail: { url: targetUrl } }));
    } catch {
      // Ignored
    }
  }

  window.addEventListener(PW_OPEN_DPP_NEW_TAB_EVENT, (event: Event) => {
    const customEvt = event as CustomEvent<{ enabled?: boolean }>;
    if (customEvt && customEvt.detail !== undefined) {
      isOpenDppNewTabEnabled = !!customEvt.detail.enabled;
    }
  });

  // Primary interception on Chromium (102+): catches location.href/assign/replace, pushState, and link clicks cleanly
  if (hasNavigationApi && navigationApi?.addEventListener) {
    try {
      navigationApi.addEventListener('navigate', (event: NavigationNavigateEventLike) => {
        if (!isOpenDppNewTabEnabled) return;
        if (event.hashChange || event.downloadRequest || event.formData) return;
        if (event.navigationType === 'traverse' || event.navigationType === 'reload') return;
        if (!event.cancelable) return;
        const destUrl = event.destination?.url;
        if (!destUrl) return;
        const targetDppUrl = shouldInterceptDppNavigation(destUrl, window.location.href);
        if (!targetDppUrl) return;
        event.preventDefault();
        dispatchOpenDppUrl(targetDppUrl);
      });
    } catch {
      // Ignored: navigation listener unavailable
    }
  }

  // Catch plain left-clicks on real <a href="/practice-v2/dpp/..."> links across all browsers
  document.addEventListener(
    'click',
    (event: MouseEvent) => {
      if (!isOpenDppNewTabEnabled) return;
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (!isSameTabOpenTarget(anchor.getAttribute('target') || undefined)) return;
      const targetDppUrl = shouldInterceptDppNavigation(anchor.href, window.location.href);
      if (!targetDppUrl) return;
      event.preventDefault();
      event.stopPropagation();
      dispatchOpenDppUrl(targetDppUrl);
    },
    true,
  );

  // Request current state if the bridge loaded after the content script (e.g. Firefox)
  try {
    window.dispatchEvent(new CustomEvent(PW_NATIVE_PDF_REQUEST_EVENT));
    window.dispatchEvent(new CustomEvent(PW_OPEN_DPP_NEW_TAB_REQUEST_EVENT));
    window.dispatchEvent(new CustomEvent('PWC_REQUEST_BRIDGE_STATE'));
  } catch {
    // Ignored
  }

  // Intercept PW opening /study-v2/notes?pdf=... or same-tab DPP quiz URLs
  try {
    if (typeof window.open === 'function') {
      const origWindowOpen = window.open;
      window.open = function (
        this: Window,
        url?: string | URL,
        target?: string,
        features?: string,
      ): Window | null {
        const ctx = this ?? window;
        if (url !== undefined && url !== null) {
          const urlStr = String(url);
          if (isOpenDppNewTabEnabled && isSameTabOpenTarget(target)) {
            const targetDppUrl = shouldInterceptDppNavigation(urlStr, window.location.href);
            if (targetDppUrl) {
              dispatchOpenDppUrl(targetDppUrl);
              return null;
            }
          }
          if (isNativePdfViewerEnabled) {
            const directPdf = extractPdfUrlFromNotesUrl(urlStr, window.location.origin);
            if (directPdf) {
              return origWindowOpen.call(ctx, directPdf, target, features);
            }
          }
        }
        return origWindowOpen.call(ctx, url, target, features);
      };
    }
  } catch {
    // Ignored: window.open non-configurable
  }

  // Intercept client-side SPA navigations (and fall back for DPP quizzes when Navigation API is absent)
  function wrapHistoryMethod(methodName: 'pushState' | 'replaceState'): void {
    const original = history[methodName];
    history[methodName] = function (this: History, ...args: unknown[]) {
      if (
        isOpenDppNewTabEnabled &&
        !hasNavigationApi &&
        args.length >= 3 &&
        args[2] !== undefined &&
        args[2] !== null
      ) {
        const targetDppUrl = shouldInterceptDppNavigation(String(args[2]), window.location.href);
        if (targetDppUrl) {
          dispatchOpenDppUrl(targetDppUrl);
          return undefined;
        }
      }
      const result = original.apply(this, args as Parameters<History['pushState']>);
      syncNativePdfForCurrentUrl();
      return result;
    };
  }

  try {
    wrapHistoryMethod('pushState');
    wrapHistoryMethod('replaceState');
    window.addEventListener('popstate', () => {
      syncNativePdfForCurrentUrl();
    });
  } catch {
    // Ignored: history API non-configurable
  }

  // ===== Quick Exit & beforeunload Silencing (Issue #14) =====
  function purgeBeforeUnload(): void {
    isQuickExiting = true;

    // 1. Physically unregister all active beforeunload listeners
    while (registeredBeforeUnloadRecords.length > 0) {
      const r = registeredBeforeUnloadRecords.pop()!;
      try {
        origEventTargetRemoveEventListener.call(r.target, r.type, r.wrapped, r.options);
      } catch {
        /* ignore */
      }
      try {
        origEventTargetRemoveEventListener.call(r.target, r.type, r.orig, r.options);
      } catch {
        /* ignore */
      }
    }

    // 2. Clear property handlers on window, document, and top
    try {
      window.onbeforeunload = null;
    } catch {
      /* ignore */
    }
    try {
      (document as unknown as { onbeforeunload: unknown }).onbeforeunload = null;
    } catch {
      /* ignore */
    }
    if (document.body) {
      try {
        (document.body as unknown as { onbeforeunload: unknown }).onbeforeunload = null;
      } catch {
        /* ignore */
      }
    }
    try {
      if (window.top && window.top !== window) {
        window.top.onbeforeunload = null;
      }
    } catch {
      /* ignore */
    }
  }

  window.addEventListener('PWC_QUICK_EXIT', () => {
    if (document.documentElement?.classList?.contains('pwc-android')) {
      return;
    }
    purgeBeforeUnload();

    const currentUrl = window.location.href;

    // 1. Locate PW's top-left back button and trigger clean exit
    const header = document.querySelector('.player-header');
    const backBtn =
      document.querySelector('.player-header path[d*="M19 12H5"]')?.closest('svg') ||
      header?.querySelector('svg.player-icon, button, svg, [role="button"]') ||
      document.querySelector(
        '[class*="back-icon" i], [class*="back-btn" i], [aria-label*="back" i]',
      );

    let clickAttempted = false;
    if (backBtn instanceof HTMLElement) {
      try {
        backBtn.click();
        clickAttempted = true;
      } catch {
        /* ignore */
      }
    } else if (backBtn instanceof SVGElement) {
      try {
        backBtn.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, view: window }),
        );
        clickAttempted = true;
      } catch {
        /* ignore */
      }
    }

    // 2. Fallback navigation: if button was not found or click did not navigate away, trigger browser back
    setTimeout(
      () => {
        purgeBeforeUnload();
        if (window.location.href === currentUrl) {
          try {
            window.history.back();
          } catch {
            /* ignore */
          }
        }
      },
      clickAttempted ? 120 : 0,
    );

    // Keep suppression active for 4 seconds during exit navigation
    if (quickExitResetTimer !== undefined) {
      clearTimeout(quickExitResetTimer);
    }
    quickExitResetTimer = setTimeout(() => {
      quickExitResetTimer = undefined;
      isQuickExiting = false;
    }, 4000);
  });
})();
