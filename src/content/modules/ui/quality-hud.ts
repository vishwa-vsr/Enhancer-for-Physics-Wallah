// Quality HUD Module (Deprecated/Retired)
// The on-screen quality widget has been removed from the video player.
// Video quality is now applied and enforced automatically in the background.

export function injectQualityControl(): void {
  const container = document.getElementById('pwc-quality-control');
  if (container) {
    container.remove();
  }
}

export function updateQualityHUD(): void {
  const container = document.getElementById('pwc-quality-control');
  if (container) {
    container.remove();
  }
}
