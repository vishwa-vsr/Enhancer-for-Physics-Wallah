import { signal } from '@preact/signals';

export * from '@shared/settingsStore';
export { initSettingsStore as initStore } from '@shared/settingsStore';

// ===== Popup UI state signals =====
export const activeTab = signal('speed-tab');
