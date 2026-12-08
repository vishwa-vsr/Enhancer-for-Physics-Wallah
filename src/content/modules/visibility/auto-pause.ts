import { state } from '../../state';
import { getActiveVideo } from '../video/detector';
import { cancelSpaceHold } from '../shortcuts/space-hold';

let wasPausedByExtension = false;
let isInitialized = false;

export function initAutoPause(): void {
  if (isInitialized) return;
  isInitialized = true;

  document.addEventListener('visibilitychange', () => {
    if (!state.extensionEnabled) {
      wasPausedByExtension = false;
      return;
    }

    const video = getActiveVideo();

    if (document.hidden) {
      // Auto-pause on tab hide (user setting).
      if (state.autoPauseOnHide && video && !video.paused) {
        try {
          video.pause();
        } catch (_e) {
          // Ignored: video already paused or interrupted
        }
        wasPausedByExtension = true;
      } else {
        wasPausedByExtension = false;
      }

      cancelSpaceHold();
    } else {
      // Resume playback on return only for regular auto-pause
      if (state.autoPauseOnHide && video && video.paused && wasPausedByExtension) {
        video.play().catch(() => {});
      }
      wasPausedByExtension = false;
    }
  });
}
