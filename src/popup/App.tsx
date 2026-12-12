import { useEffect } from 'preact/hooks';
import { TabBar } from '@shared/components/TabBar';
import { initTheme } from '@shared/theme';
import { initPopupScrollbars } from '@shared/scrollbars';
import { initStore, activeTab, isLoading, extensionEnabled } from './store';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import styles from './App.module.css';

const LoadingOverlay = () => (
  <div class={styles.loadingOverlay}>
    <div class={styles.spinner}></div>
  </div>
);

import { SpeedTab } from '@shared/features/settings/SpeedTab';
import { FocusTab } from '@shared/features/settings/FocusTab';
import { SilenceTab } from '@shared/features/settings/SilenceTab';
import { POPUP_FEATURE_TABS } from '@shared/features/settings/tabs';
import { ReviewModal } from './features/review/ReviewModal';
import { RefreshModal } from './features/refresh/RefreshModal';

export const App = () => {
  useEffect(() => {
    initTheme();
    initPopupScrollbars();
    initStore();
  }, []);

  return (
    <div class={styles.popupContainer}>
      {isLoading.value && <LoadingOverlay />}
      <Header />
      <div class={!isLoading.value && !extensionEnabled.value ? styles.pausedBody : styles.activeBody}>
        <TabBar
          tabs={POPUP_FEATURE_TABS}
          activeTab={activeTab.value}
          onTabChange={(id) => {
            activeTab.value = id;
          }}
        />
        <main class={styles.popupContent}>
          {activeTab.value === 'speed-tab' && (
            <div class={styles.tabPanel}>
              <SpeedTab />
            </div>
          )}
          {activeTab.value === 'focus-tab' && (
            <div class={styles.tabPanel}>
              <FocusTab />
            </div>
          )}
          {activeTab.value === 'silence-tab' && (
            <div class={styles.tabPanel}>
              <SilenceTab />
            </div>
          )}
        </main>
      </div>
      <Footer />
      <ReviewModal />
      <RefreshModal />
    </div>
  );
};
