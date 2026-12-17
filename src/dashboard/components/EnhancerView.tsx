import { Toggle } from '@shared/components/Toggle';
import { saveSetting } from '@shared/storage';
import { extensionEnabled, isLoading as isSettingsLoading } from '@shared/settingsStore';
import { SpeedTab } from '@shared/features/settings/SpeedTab';
import { FocusTab } from '@shared/features/settings/FocusTab';
import { SilenceTab } from '@shared/features/settings/SilenceTab';
import { FocusIcon, MediaIcon, PlaybackIcon } from '@shared/features/settings/tabs';
import { activeEnhancerTab, EnhancerTabId } from '../store';
import styles from './EnhancerView.module.css';

const ENHANCER_TABS: Array<{
  id: EnhancerTabId;
  label: string;
  icon: () => preact.JSX.Element;
}> = [
  { id: 'playback', label: 'Playback', icon: PlaybackIcon },
  { id: 'focus', label: 'Focus', icon: FocusIcon },
  { id: 'media', label: 'Media', icon: MediaIcon },
];

export const EnhancerView = () => {
  const currentTab = activeEnhancerTab.value;

  const toggleExtensionEnabled = (next: boolean) => {
    extensionEnabled.value = next;
    saveSetting('extensionEnabled', next);
  };

  return (
    <div class={styles.container}>
      <div class={styles.topBar}>
        <div class={styles.tabList} role="tablist" aria-label="Enhancer Categories">
          {ENHANCER_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                class={`${styles.tabBtn} ${isActive ? styles.tabBtnActive : ''}`}
                onClick={() => {
                  activeEnhancerTab.value = tab.id;
                }}
              >
                <span class={styles.tabIcon}>
                  <Icon />
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div
          class={styles.masterSwitchCard}
          title={extensionEnabled.value ? 'Pause Enhancer for PW' : 'Turn on Enhancer for PW'}
        >
          <span
            class={styles.masterSwitchLabel}
            onClick={() => toggleExtensionEnabled(!extensionEnabled.value)}
          >
            Enhancer for PW
          </span>
          <Toggle
            checked={extensionEnabled.value}
            onChange={toggleExtensionEnabled}
            ariaLabel="Toggle Enhancer for PW"
            variant="monochrome"
          />
        </div>
      </div>

      {isSettingsLoading.value ? (
        <div class={styles.loadingState} role="status" aria-label="Loading settings">
          <div class={styles.spinner} />
        </div>
      ) : (
        <div
          class={`${styles.featureTabContent} ${
            !extensionEnabled.value ? styles.featureTabPaused : ''
          }`}
        >
          {currentTab === 'playback' && <SpeedTab layout="dashboard" />}
          {currentTab === 'focus' && <FocusTab layout="dashboard" />}
          {currentTab === 'media' && <SilenceTab layout="dashboard" />}
        </div>
      )}
    </div>
  );
};
