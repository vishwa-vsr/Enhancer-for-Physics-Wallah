import { state, sanitizeSnapPoints } from '../../state';
import { isMobilePhoneViewport } from '../../../shared/device';
import { applyDistractorsState } from '../distractions/focus-css';
import {
  isSpeedAdjustmentBlocked,
  saveSpeed,
  stepSpeed,
  togglePlayPause,
} from '../video/controller';
import { updateFinishTime } from './finish-time';
import {
  findControlsToolbar,
  isInsideControlsTray,
  placeControlInTray,
  removeControlsTrayIfEmpty,
} from './toast';

const MIN_SPEED = 0.5;
const MAX_SPEED = 4.0;

function formatSpeed(speed: number): string {
  return speed.toFixed(2).replace(/0$/, '');
}

function parseTypedSpeed(value: string): number | null {
  const normalized = value.trim().replace(/x$/i, '').trim();
  if (!normalized) return null;

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;

  const clamped = Math.min(MAX_SPEED, Math.max(MIN_SPEED, parsed));
  return Math.round(clamped * 100) / 100;
}

function setExpanded(container: HTMLElement, expanded: boolean): void {
  if (expanded) {
    container.classList.remove('pwc-escape-collapsed');
  }
  container.classList.toggle('pwc-expanded', expanded);
  container.querySelectorAll<HTMLButtonElement>('.pwc-speed-badge').forEach((trigger) => {
    trigger.setAttribute('aria-expanded', String(expanded));
  });
}

function setBadgeEditing(container: HTMLElement, editing: boolean): void {
  const badge = container.querySelector<HTMLButtonElement>('.pwc-speed-badge');
  const input = container.querySelector<HTMLInputElement>('.pwc-speed-badge-input');
  if (!badge || !input) return;

  container.classList.toggle('pwc-speed-editing', editing);
  badge.hidden = editing;
  input.hidden = !editing;
}

function collapseOnEscape(container: HTMLElement): void {
  if (state.alwaysExpandWidget) return;
  container.classList.add('pwc-escape-collapsed');
  setExpanded(container, false);
}

// Equal-distance 4-point segmented slider interpolation functions
// Points: [p0, p1, p2, p3] mapped at 0%, 33.3333%, 66.6667%, 100%
export function speedToSliderPercent(speed: number | string, points?: number[]): number {
  const pts = points && points.length === 4 ? points : [1.0, 1.5, 2.0, 2.5];
  const s = typeof speed === 'number' ? speed : parseFloat(speed);
  if (isNaN(s) || s <= pts[0]) return 0;
  if (s >= pts[3]) return 100;
  if (s <= pts[1]) {
    const span = pts[1] - pts[0];
    const frac = span > 0 ? (s - pts[0]) / span : 0;
    return frac * (100 / 3);
  }
  if (s <= pts[2]) {
    const span = pts[2] - pts[1];
    const frac = span > 0 ? (s - pts[1]) / span : 0;
    return 100 / 3 + frac * (100 / 3);
  }
  const span = pts[3] - pts[2];
  const frac = span > 0 ? (s - pts[2]) / span : 0;
  return 200 / 3 + frac * (100 / 3);
}

export function sliderPercentToSpeed(pct: number | string, points?: number[]): number {
  const pts = points && points.length === 4 ? points : [1.0, 1.5, 2.0, 2.5];
  const p = Math.max(0, Math.min(100, typeof pct === 'number' ? pct : parseFloat(pct)));
  let raw = pts[0];
  if (p <= 0) {
    raw = pts[0];
  } else if (p >= 100) {
    raw = pts[3];
  } else if (p <= 100 / 3) {
    const frac = p / (100 / 3);
    raw = pts[0] + frac * (pts[1] - pts[0]);
  } else if (p <= 200 / 3) {
    const frac = (p - 100 / 3) / (100 / 3);
    raw = pts[1] + frac * (pts[2] - pts[1]);
  } else {
    const frac = (p - 200 / 3) / (100 / 3);
    raw = pts[2] + frac * (pts[3] - pts[2]);
  }
  return Math.round(raw * 10) / 10;
}

// Dynamically redraw tick marks inside player UI at exact equal distances (0%, 33.33%, 66.67%, 100%)
export function updatePlayerTicks(points?: number[]): void {
  state.snapPoints = sanitizeSnapPoints(points || state.snapPoints);
  const stops = [0, 100 / 3, 200 / 3, 100];
  document.querySelectorAll<HTMLElement>('.pwc-slider-ticks').forEach((ticksContainer) => {
    ticksContainer.textContent = '';
    state.snapPoints.forEach((pt, index) => {
      const pct =
        stops[index] !== undefined ? stops[index] : (index / (state.snapPoints.length - 1)) * 100;
      const tickLabel = document.createElement('span');
      tickLabel.className = 'pwc-tick-label';
      tickLabel.style.left = `${pct}%`;
      tickLabel.textContent = `${pt.toFixed(1).replace(/\.0$/, '')}x`;
      ticksContainer.appendChild(tickLabel);
    });
  });
  updateUI();
}

export function applyAlwaysExpandState(targetContainer?: HTMLElement | null): void {
  const container = targetContainer || document.getElementById('pwc-speed-control');
  if (container) {
    if (state.alwaysExpandWidget) {
      container.classList.add('pwc-always-expanded');
      setExpanded(container, true);
    } else {
      const wasAlwaysExpanded = container.classList.contains('pwc-always-expanded');
      container.classList.remove('pwc-always-expanded');
      if (wasAlwaysExpanded) setExpanded(container, false);
    }
  }
}

// Track the slider element currently being dragged so updateUI never overwrites its value mid-drag (critical in Firefox)
let activeDraggingSlider: HTMLInputElement | null = null;

// Bind mouse drag and input events to a speed control container
export function setupUIEventListeners(container: HTMLElement): void {
  const slider = container.querySelector<HTMLInputElement>('.pwc-speed-slider');
  const badge = container.querySelector<HTMLButtonElement>('.pwc-speed-badge');
  const speedInput = container.querySelector<HTMLInputElement>('.pwc-speed-badge-input');
  if (!slider || !badge || !speedInput) return;

  container.dataset.pwcInitialized = 'true';
  slider.tabIndex = -1;
  badge.tabIndex = -1;

  let mouseLeaveTimer: ReturnType<typeof setTimeout> | null = null;
  let wheelDeltaAccumulator = 0;
  let wheelResetTimer: ReturnType<typeof setTimeout> | null = null;
  let activeDragCleanup: (() => void) | null = null;
  let touchIdleCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let isTouchOpened = false;
  let lastInteractionWasTouch = false;
  let ignoreSyntheticMouseEnterUntil = 0;
  let outsideTouchCleanup: (() => void) | null = null;

  const clearTouchIdleCloseTimer = () => {
    if (touchIdleCloseTimer) {
      clearTimeout(touchIdleCloseTimer);
      touchIdleCloseTimer = null;
    }
  };

  const removeOutsideTouchListener = () => {
    if (outsideTouchCleanup) {
      outsideTouchCleanup();
      outsideTouchCleanup = null;
    }
  };

  const closeTouchExpanded = () => {
    clearTouchIdleCloseTimer();
    removeOutsideTouchListener();
    isTouchOpened = false;
    if (container.classList.contains('pwc-speed-editing')) {
      saveAndCloseEditing(false);
    }
    if (!state.alwaysExpandWidget) {
      setExpanded(container, false);
    }
  };

  const scheduleTouchAutoClose = () => {
    clearTouchIdleCloseTimer();
    if (!isTouchOpened || state.alwaysExpandWidget) return;
    touchIdleCloseTimer = setTimeout(() => {
      touchIdleCloseTimer = null;
      if (activeDraggingSlider === slider || container.classList.contains('pwc-speed-editing')) {
        return;
      }
      closeTouchExpanded();
    }, 3000);
  };

  const bindOutsideTouchListener = () => {
    if (outsideTouchCleanup) return;
    const onOutsidePointer = (evt: Event) => {
      if (!container.isConnected) {
        removeOutsideTouchListener();
        return;
      }
      const target = evt.target;
      if (target instanceof Node && container.contains(target)) {
        return;
      }
      closeTouchExpanded();
    };
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('touchstart', onOutsidePointer, true);
    outsideTouchCleanup = () => {
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      document.removeEventListener('touchstart', onOutsidePointer, true);
    };
  };

  const releaseSliderFocus = () => {
    if (activeDraggingSlider === slider) return;
    if (document.activeElement === slider) {
      slider.blur();
    }
  };

  const onSliderInteractionEnd = () => {
    if (activeDragCleanup) {
      activeDragCleanup();
      return;
    }
    if (activeDraggingSlider === slider) {
      activeDraggingSlider = null;
    }
    const pct = speedToSliderPercent(state.currentSpeed, state.snapPoints);
    slider.value = String(Math.round(pct * 10));
    releaseSliderFocus();
    window.setTimeout(releaseSliderFocus, 0);
    if (isTouchOpened) {
      scheduleTouchAutoClose();
    }
  };

  const resetTypedSpeed = () => {
    speedInput.value = formatSpeed(state.currentSpeed);
    speedInput.removeAttribute('aria-invalid');
  };

  const commitTypedSpeed = (): boolean => {
    const speed = parseTypedSpeed(speedInput.value);
    if (speed === null) {
      speedInput.setAttribute('aria-invalid', 'true');
      return false;
    }

    speedInput.removeAttribute('aria-invalid');
    speedInput.value = formatSpeed(speed);
    saveSpeed(speed);
    return true;
  };

  const closeEditing = (focusBadge = false) => {
    setBadgeEditing(container, false);
    speedInput.blur();
    if (focusBadge) {
      badge.focus();
    } else {
      badge.blur();
    }
  };

  const cancelAndCloseEditing = (focusBadge = false) => {
    resetTypedSpeed();
    closeEditing(focusBadge);
  };

  const saveAndCloseEditing = (focusBadge = false) => {
    if (!commitTypedSpeed()) {
      resetTypedSpeed();
    }
    closeEditing(focusBadge);
  };

  container.addEventListener(
    'touchstart',
    () => {
      lastInteractionWasTouch = true;
      ignoreSyntheticMouseEnterUntil = Date.now() + 800;
      if (isTouchOpened) {
        scheduleTouchAutoClose();
      }
    },
    { passive: true, capture: true },
  );

  container.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.pointerType && e.pointerType !== 'mouse') {
        lastInteractionWasTouch = true;
        ignoreSyntheticMouseEnterUntil = Date.now() + 800;
        if (isTouchOpened) {
          scheduleTouchAutoClose();
        }
      } else if (e.pointerType === 'mouse') {
        lastInteractionWasTouch = false;
      }
    },
    true,
  );

  container.addEventListener('mouseenter', () => {
    if (Date.now() < ignoreSyntheticMouseEnterUntil) return;
    lastInteractionWasTouch = false;
    isTouchOpened = false;
    clearTouchIdleCloseTimer();
    removeOutsideTouchListener();
    if (mouseLeaveTimer) {
      clearTimeout(mouseLeaveTimer);
      mouseLeaveTimer = null;
    }
    setExpanded(container, true);
  });

  container.addEventListener('mouseleave', () => {
    if (isTouchOpened) return;
    container.classList.remove('pwc-escape-collapsed');
    if (activeDraggingSlider === slider) return;
    releaseSliderFocus();
    if (state.alwaysExpandWidget) return;
    mouseLeaveTimer = setTimeout(() => {
      if (activeDraggingSlider === slider) return;
      if (container.classList.contains('pwc-speed-editing')) saveAndCloseEditing(false);
      releaseSliderFocus();
      if (document.activeElement === badge) badge.blur();
      setExpanded(container, false);
    }, 250);
  });

  badge.addEventListener('mousedown', (e: MouseEvent) => {
    e.preventDefault();
  });

  badge.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    const isHoverUnsupported =
      typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches;
    const useTouchTwoTap = lastInteractionWasTouch || isHoverUnsupported;
    const alreadyExpanded =
      container.classList.contains('pwc-expanded') || state.alwaysExpandWidget;

    // On touchscreens, 1st tap expands the slider and 2nd tap opens the text box
    if (useTouchTwoTap && !alreadyExpanded) {
      isTouchOpened = true;
      setExpanded(container, true);
      bindOutsideTouchListener();
      scheduleTouchAutoClose();
      return;
    }

    clearTouchIdleCloseTimer();
    isTouchOpened = false;
    setExpanded(container, true);
    speedInput.value = formatSpeed(state.currentSpeed);
    setBadgeEditing(container, true);
    speedInput.focus();
    speedInput.select();
  });

  badge.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      badge.click();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      badge.blur();
      collapseOnEscape(container);
    }
  });

  const bindWindowSliderRelease = () => {
    activeDraggingSlider = slider;
    clearTouchIdleCloseTimer();
    if (container.classList.contains('pwc-speed-editing')) {
      saveAndCloseEditing(false);
    }
    if (activeDragCleanup) return;
    const cleanup = () => {
      activeDragCleanup = null;
      window.removeEventListener('pointerup', cleanup, true);
      window.removeEventListener('pointercancel', cleanup, true);
      window.removeEventListener('mouseup', cleanup, true);
      window.removeEventListener('touchend', cleanup, true);
      window.removeEventListener('touchcancel', cleanup, true);
      window.removeEventListener('blur', cleanup);
      onSliderInteractionEnd();
    };
    activeDragCleanup = cleanup;
    window.addEventListener('pointerup', cleanup, true);
    window.addEventListener('pointercancel', cleanup, true);
    window.addEventListener('mouseup', cleanup, true);
    window.addEventListener('touchend', cleanup, true);
    window.addEventListener('touchcancel', cleanup, true);
    window.addEventListener('blur', cleanup);
  };

  slider.addEventListener('pointerdown', bindWindowSliderRelease);
  slider.addEventListener('mousedown', bindWindowSliderRelease);
  slider.addEventListener('touchstart', bindWindowSliderRelease, { passive: true });
  slider.addEventListener('change', onSliderInteractionEnd);
  slider.addEventListener('mouseup', onSliderInteractionEnd);
  slider.addEventListener('pointerup', onSliderInteractionEnd);
  slider.addEventListener('touchend', onSliderInteractionEnd, { passive: true });
  slider.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    onSliderInteractionEnd();
  });

  slider.addEventListener('input', (e: Event) => {
    const target = e.target as HTMLInputElement;
    if (isSpeedAdjustmentBlocked()) {
      const pct = speedToSliderPercent(state.currentSpeed, state.snapPoints);
      target.value = String(Math.round(pct * 10));
      return;
    }
    const percent = parseFloat(target.value) / 10;
    let val = sliderPercentToSpeed(percent, state.snapPoints);

    // Magnetic attraction snapping (~7px pull zone on 186px track) with live center lock on the dot
    const snapPercents = [0, 100 / 3, 200 / 3, 100];
    for (let i = 0; i < snapPercents.length; i++) {
      if (Math.abs(percent - snapPercents[i]) <= 3.8) {
        val = state.snapPoints[i];
        const snapSliderVal = String(Math.round(snapPercents[i] * 10));
        if (target.value !== snapSliderVal) {
          target.value = snapSliderVal;
        }
        break;
      }
    }

    target.setAttribute('aria-valuetext', `${formatSpeed(val)}x`);
    saveSpeed(val);
  });

  speedInput.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
  });

  speedInput.addEventListener('input', () => {
    speedInput.removeAttribute('aria-invalid');
  });

  speedInput.addEventListener('focus', () => {
    setExpanded(container, true);
  });

  speedInput.addEventListener('keydown', (e: KeyboardEvent) => {
    e.stopPropagation();

    if (e.key === 'Enter') {
      e.preventDefault();
      if (commitTypedSpeed()) {
        closeEditing(false);
      } else {
        speedInput.select();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelAndCloseEditing(false);
      collapseOnEscape(container);
    } else if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) {
        saveAndCloseEditing(false);
        togglePlayPause();
      }
    }
  });

  speedInput.addEventListener('blur', (e: FocusEvent) => {
    if (speedInput.hidden) return;
    clearTouchIdleCloseTimer();
    removeOutsideTouchListener();
    isTouchOpened = false;
    saveAndCloseEditing();

    const nextTarget = e.relatedTarget;
    if (!(nextTarget instanceof Node) || !container.contains(nextTarget)) {
      setExpanded(container, false);
    }
  });

  slider.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      releaseSliderFocus();
      collapseOnEscape(container);
      return;
    }

    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      e.stopPropagation();
      releaseSliderFocus();
      if (!e.repeat && !state.holdSpaceSpeedUp) {
        togglePlayPause();
      }
      return;
    }

    if (
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown'
    ) {
      e.preventDefault();
      e.stopPropagation();
      releaseSliderFocus();
      if (document.body) {
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: e.key,
            code: e.code,
            keyCode: e.keyCode,
            which: e.which,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    }
  });

  container.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      if (
        !state.extensionEnabled ||
        !state.speedScrollEnabled ||
        isSpeedAdjustmentBlocked() ||
        isMobilePhoneViewport()
      ) {
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target === speedInput || container.classList.contains('pwc-speed-editing')) return;
      if (e.deltaY === 0) return;

      e.preventDefault();
      e.stopPropagation();

      const absDelta = Math.abs(e.deltaY);
      const isMouseWheel =
        e.deltaMode !== 0 ||
        (Number.isInteger(e.deltaY) &&
          absDelta >= 100 &&
          (absDelta % 100 === 0 || absDelta % 120 === 0));

      let direction = 0;
      if (isMouseWheel) {
        wheelDeltaAccumulator = 0;
        direction = e.deltaY < 0 ? 1 : -1;
      } else {
        const TRACKPAD_STEP_THRESHOLD = 28;
        if (
          wheelDeltaAccumulator !== 0 &&
          Math.sign(e.deltaY) !== Math.sign(wheelDeltaAccumulator)
        ) {
          wheelDeltaAccumulator = 0;
        }
        wheelDeltaAccumulator += e.deltaY;
        if (wheelResetTimer) clearTimeout(wheelResetTimer);
        wheelResetTimer = setTimeout(() => {
          wheelDeltaAccumulator = 0;
        }, 150);

        if (Math.abs(wheelDeltaAccumulator) >= TRACKPAD_STEP_THRESHOLD) {
          const rawSteps = Math.trunc(wheelDeltaAccumulator / TRACKPAD_STEP_THRESHOLD);
          wheelDeltaAccumulator -= rawSteps * TRACKPAD_STEP_THRESHOLD;
          direction = rawSteps < 0 ? 1 : -1;
        }
      }

      if (direction === 0) return;
      const val = stepSpeed(direction);
      saveSpeed(val);
    },
    { passive: false, capture: true },
  );
}

// Programmatically construct the speedometer control without innerHTML
export function buildSpeedControl(container: HTMLElement): void {
  container.textContent = '';

  // Create slider container first so it expands right-to-left while keeping the badge pinned on the right
  const sliderContainer = document.createElement('div');
  sliderContainer.className = 'pwc-speed-slider-container';

  const sliderWrapper = document.createElement('div');
  sliderWrapper.className = 'pwc-slider-wrapper';

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.className = 'pwc-speed-slider';
  slider.tabIndex = -1;
  slider.min = '0';
  slider.max = '1000';
  slider.step = '1';
  slider.value = String(
    Math.round(speedToSliderPercent(state.currentSpeed, state.snapPoints) * 10),
  );
  slider.setAttribute('aria-label', 'Playback speed slider');
  slider.setAttribute('aria-valuetext', `${formatSpeed(state.currentSpeed)}x`);
  sliderWrapper.appendChild(slider);

  const ticks = document.createElement('div');
  ticks.className = 'pwc-slider-ticks';

  // Add ticks dynamically at equal distances (0%, 33.33%, 66.67%, 100%)
  const stops = [0, 100 / 3, 200 / 3, 100];
  state.snapPoints.forEach((pt, index) => {
    const pct =
      stops[index] !== undefined ? stops[index] : (index / (state.snapPoints.length - 1)) * 100;
    const tickLabel = document.createElement('span');
    tickLabel.className = 'pwc-tick-label';
    tickLabel.style.left = `${pct}%`;
    tickLabel.textContent = `${pt.toFixed(1).replace(/\.0$/, '')}x`;
    ticks.appendChild(tickLabel);
  });

  sliderWrapper.appendChild(ticks);
  sliderContainer.appendChild(sliderWrapper);
  container.appendChild(sliderContainer);

  // Speed badge doubles as the precise-entry trigger on the right side
  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'pwc-speed-badge';
  badge.tabIndex = -1;
  badge.dataset.editHint = 'Click to edit';
  badge.setAttribute('aria-label', 'Click to edit playback speed');
  badge.setAttribute('aria-expanded', 'false');
  badge.textContent = `${formatSpeed(state.currentSpeed)}x`;
  container.appendChild(badge);

  const speedInput = document.createElement('input');
  speedInput.type = 'text';
  speedInput.className = 'pwc-speed-badge-input';
  speedInput.inputMode = 'decimal';
  speedInput.autocomplete = 'off';
  speedInput.spellcheck = false;
  speedInput.hidden = true;
  speedInput.value = formatSpeed(state.currentSpeed);
  speedInput.setAttribute('aria-label', `Playback speed, ${MIN_SPEED} to ${MAX_SPEED}`);
  container.appendChild(speedInput);

  applyAlwaysExpandState(container);
}

// Inject floating widget directly inside the player's controls container
export function injectSpeedControl(): void {
  if (!state.extensionEnabled) {
    const container = document.getElementById('pwc-speed-control');
    if (container) container.remove();
    removeControlsTrayIfEmpty();
    return;
  }

  const existingContainer = document.getElementById('pwc-speed-control') as HTMLElement | null;
  if (existingContainer && isInsideControlsTray(existingContainer)) {
    placeControlInTray(existingContainer);
    if (existingContainer.dataset.pwcInitialized !== 'true') {
      setupUIEventListeners(existingContainer);
    }
    applyAlwaysExpandState(existingContainer);
    return;
  }

  const toolbar = findControlsToolbar();
  if (toolbar) {
    if (!existingContainer) {
      const container = document.createElement('div');
      container.id = 'pwc-speed-control';
      container.className = 'pwc-speed-container';
      buildSpeedControl(container);

      placeControlInTray(container);
      setupUIEventListeners(container);
      applyAlwaysExpandState(container);
    } else {
      placeControlInTray(existingContainer);
      if (existingContainer.dataset.pwcInitialized !== 'true') {
        setupUIEventListeners(existingContainer);
      }
      applyAlwaysExpandState(existingContainer);
    }
    applyDistractorsState();
  }
}

// Update speed badges, slider values, tick highlights, and needle angles in the UI
export function updateUI(): void {
  document.querySelectorAll<HTMLElement>('.pwc-speed-badge').forEach((badge) => {
    badge.textContent = `${formatSpeed(state.currentSpeed)}x`;
  });

  document.querySelectorAll<HTMLInputElement>('.pwc-speed-badge-input').forEach((input) => {
    if (document.activeElement !== input) {
      input.value = formatSpeed(state.currentSpeed);
      input.removeAttribute('aria-invalid');
    }
  });

  document.querySelectorAll<HTMLInputElement>('.pwc-speed-slider').forEach((slider) => {
    if (slider !== activeDraggingSlider) {
      const pct = speedToSliderPercent(state.currentSpeed, state.snapPoints);
      slider.value = String(Math.round(pct * 10));
    }
    slider.setAttribute('aria-valuetext', `${formatSpeed(state.currentSpeed)}x`);
  });

  document.querySelectorAll<HTMLElement>('.pwc-tick-label').forEach((label) => {
    const valText = (label.textContent || '').replace('x', '');
    const val = parseFloat(valText);
    if (!isNaN(val) && Math.abs(state.currentSpeed - val) < 0.06) {
      label.classList.add('pwc-active-tick');
    } else {
      label.classList.remove('pwc-active-tick');
    }
  });

  // Update lecture finish time badge
  updateFinishTime();
}
