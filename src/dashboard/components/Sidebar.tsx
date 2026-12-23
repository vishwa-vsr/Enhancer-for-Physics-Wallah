import { useEffect, useRef } from 'preact/hooks';
import {
  subjects,
  chapters,
  tasks,
  activeView,
  expandedSubjects,
  toggleSubjectExpanded,
  isSidebarCollapsed,
  isMobileSidebarOpen,
  viewportMode,
  closeMobileSidebar,
  setSidebarCollapsed,
  getLocalDateStr,
  isTaskPendingForToday,
} from '../store';
import { Subject, Chapter } from '../types';
import { StudyIcon } from '@shared/components/StudyIcons';
import { getLightShade } from '@shared/theme';
import styles from './Sidebar.module.css';

interface SidebarProps {
  onOpenAddSubject: () => void;
  onRenameSubject: (subject: Subject) => void;
  onOpenAddChapter?: (subjectId: string) => void;
  onEditChapter?: (chapter: Chapter) => void;
}

const DotsMenuIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
    <circle cx="5" cy="12" r="2.4" />
    <circle cx="12" cy="12" r="2.4" />
    <circle cx="19" cy="12" r="2.4" />
  </svg>
);

export const Sidebar = ({
  onOpenAddSubject,
  onRenameSubject,
  onOpenAddChapter,
  onEditChapter,
}: SidebarProps) => {
  const currentView = activeView.value;
  const isMobile = viewportMode.value === 'mobile';
  const isMobileOpen = isMobileSidebarOpen.value;
  const isCollapsed = !isMobile && isSidebarCollapsed.value;
  const asideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (isMobile && isMobileOpen) {
      asideRef.current?.focus();
    }
  }, [isMobile, isMobileOpen]);

  // Accurate counts for Today (overdue + due today), Tasks (all pending dated), and Inbox views
  const todayStr = getLocalDateStr();
  const todayDayNum = new Date().getDate();
  const todayCount = tasks.value.filter((t) => isTaskPendingForToday(t, todayStr)).length;
  const tasksCount = tasks.value.filter((t) => !t.completed && !!t.dueDate).length;
  const inboxCount = tasks.value.filter(
    (t) => !t.completed && (!t.subjectId || !t.chapterId),
  ).length;

  const closeIfMobile = () => {
    if (isMobile) closeMobileSidebar();
  };

  return (
    <>
      {isMobile && (
        <div
          class={`${styles.backdrop} ${isMobileOpen ? styles.backdropOpen : ''}`}
          onClick={closeMobileSidebar}
          aria-hidden="true"
        />
      )}
      <aside
        id="dashboard-sidebar"
        ref={asideRef}
        tabIndex={isMobile && isMobileOpen ? -1 : undefined}
        role={isMobile && isMobileOpen ? 'dialog' : undefined}
        aria-modal={isMobile && isMobileOpen ? 'true' : undefined}
        aria-label="Sidebar navigation"
        aria-hidden={isMobile && !isMobileOpen ? true : undefined}
        class={`${styles.sidebar} ${isCollapsed ? styles.sidebarCollapsed : ''} ${isMobile && isMobileOpen ? styles.sidebarDrawerOpen : ''}`}
      >
      {/* Enhancer Quick View */}
      <div class={styles.enhancerSection}>
        <button
          type="button"
          class={`${styles.navItem} ${currentView.type === 'enhancer' ? styles.navItemActive : ''}`}
          onClick={() => {
            activeView.value = { type: 'enhancer' };
            closeIfMobile();
          }}
          title={isCollapsed ? 'Enhancer' : undefined}
          aria-label={isCollapsed ? 'Enhancer' : undefined}
        >
          <div class={styles.navLeft}>
            {/* Chevrons copied from assets/logo.svg so fill follows theme/active color */}
            <svg
              aria-hidden="true"
              viewBox="74 74 364 364"
              fill="currentColor"
              width={16}
              height={16}
            >
              <path d="M 111 100 L 183 100 L 293 256 L 183 412 L 111 412 L 221 256 Z" />
              <path d="M 219 100 L 291 100 L 401 256 L 291 412 L 219 412 L 329 256 Z" />
            </svg>
            {!isCollapsed && <span>Enhancer</span>}
          </div>
        </button>
      </div>

      <div class={styles.divider} />

      {/* Navigation Quick Views */}
      <nav class={styles.navSection}>
        <button
          type="button"
          class={`${styles.navItem} ${currentView.type === 'today_only' ? styles.navItemActive : ''}`}
          onClick={() => {
            activeView.value = { type: 'today_only' };
            closeIfMobile();
          }}
          title={isCollapsed ? `Today${todayCount > 0 ? ` (${todayCount})` : ''}` : undefined}
          aria-label={isCollapsed ? 'Today' : undefined}
        >
          <div class={styles.navLeft}>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              width={16}
              height={16}
            >
              <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
              <line x1="16" x2="16" y1="2" y2="6" />
              <line x1="8" x2="8" y1="2" y2="6" />
              <text
                x="12"
                y="13.5"
                textAnchor="middle"
                dominantBaseline="central"
                fill="currentColor"
                stroke="none"
                fontSize="10.5"
                fontWeight="700"
                fontFamily="inherit"
              >
                {todayDayNum}
              </text>
            </svg>
            {!isCollapsed && <span>Today</span>}
          </div>
          {!isCollapsed && todayCount > 0 && <span class={styles.badge}>{todayCount}</span>}
        </button>

        <button
          class={`${styles.navItem} ${currentView.type === 'today' ? styles.navItemActive : ''}`}
          onClick={() => {
            activeView.value = { type: 'today' };
            closeIfMobile();
          }}
          title={isCollapsed ? `Tasks${tasksCount > 0 ? ` (${tasksCount})` : ''}` : undefined}
        >
          <div class={styles.navLeft}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              width={16}
              height={16}
            >
              <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
              <line x1="16" x2="16" y1="2" y2="6" />
              <line x1="8" x2="8" y1="2" y2="6" />
              <line x1="3" x2="21" y1="10" y2="10" />
            </svg>
            {!isCollapsed && <span>Tasks</span>}
          </div>
          {!isCollapsed && tasksCount > 0 && <span class={styles.badge}>{tasksCount}</span>}
        </button>

        <button
          class={`${styles.navItem} ${currentView.type === 'inbox' ? styles.navItemActive : ''}`}
          onClick={() => {
            activeView.value = { type: 'inbox' };
            closeIfMobile();
          }}
          title={isCollapsed ? `Inbox${inboxCount > 0 ? ` (${inboxCount})` : ''}` : undefined}
        >
          <div class={styles.navLeft}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              width={16}
              height={16}
            >
              <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
              <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
            </svg>
            {!isCollapsed && <span>Inbox</span>}
          </div>
          {!isCollapsed && inboxCount > 0 && <span class={styles.badge}>{inboxCount}</span>}
        </button>
      </nav>

      <div class={styles.divider} />

      {/* Subjects & Chapters Section */}
      <div class={styles.subjectsSection}>
        {!isCollapsed && (
          <div class={styles.sectionHeader}>
            <span class={styles.sectionTitle}>Subjects</span>
            <button
              class={styles.addBtnSmall}
              onClick={() => {
                closeIfMobile();
                onOpenAddSubject();
              }}
              title="Add subject"
              aria-label="Add subject"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                width="15"
                height="15"
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          </div>
        )}

        {subjects.value.length === 0
          ? null
          : subjects.value.map((sub) => {
              const isExpanded = !isCollapsed && !!expandedSubjects.value[sub.id];
              const subChapters = chapters.value.filter((c) => c.subjectId === sub.id);
              const subColor = sub.color || '#6366f1';
              const chapterIconLightColor = getLightShade(subColor, 30);
              const isSubActive =
                currentView.type === 'chapter' && currentView.subjectId === sub.id;
              const isSubjectSelected =
                isSubActive && (!currentView.chapterId || subChapters.length === 0);

              return (
                <div key={sub.id} class={styles.subjectGroup}>
                  <div
                    class={`${styles.subjectItem} ${
                      isCollapsed && isSubActive ? styles.subjectItemActiveCollapsed : ''
                    } ${!isCollapsed && isSubjectSelected ? styles.subjectItemActive : ''}`}
                    title={isCollapsed ? sub.name : undefined}
                    onClick={() => {
                      if (isCollapsed) {
                        setSidebarCollapsed(false);
                        activeView.value = {
                          type: 'chapter',
                          subjectId: sub.id,
                          chapterId: subChapters.length > 0 ? subChapters[0].id : '',
                        };
                        if (!expandedSubjects.value[sub.id]) {
                          toggleSubjectExpanded(sub.id);
                        }
                      } else {
                        toggleSubjectExpanded(sub.id);
                        if (
                          activeView.value.type !== 'chapter' ||
                          activeView.value.subjectId !== sub.id
                        ) {
                          activeView.value = {
                            type: 'chapter',
                            subjectId: sub.id,
                            chapterId: subChapters.length > 0 ? subChapters[0].id : '',
                          };
                        }
                        if (subChapters.length === 0) {
                          closeIfMobile();
                        }
                      }
                    }}
                  >
                    <div class={styles.subjectLeft}>
                      <StudyIcon
                        name={sub.icon || 'book'}
                        size={16}
                        color={sub.color || 'var(--accent-primary)'}
                        class={styles.subjectBookIcon}
                      />
                      {!isCollapsed && <span class={styles.subjectName}>{sub.name}</span>}
                    </div>

                    {!isCollapsed && (
                      <button
                        type="button"
                        class={styles.subjectMenuBtn}
                        aria-label={`Options for ${sub.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          closeIfMobile();
                          onRenameSubject(sub);
                        }}
                      >
                        <DotsMenuIcon />
                      </button>
                    )}
                  </div>

                  {!isCollapsed && isExpanded && (
                    <div class={styles.chaptersList}>
                      {subChapters.map((chap) => {
                        const isChapActive =
                          currentView.type === 'chapter' && currentView.chapterId === chap.id;

                        return (
                          <div
                            key={chap.id}
                            class={`${styles.chapterItem} ${isChapActive ? styles.chapterItemActive : ''}`}
                            onClick={() => {
                              activeView.value = {
                                type: 'chapter',
                                subjectId: sub.id,
                                chapterId: chap.id,
                              };
                              closeIfMobile();
                            }}
                          >
                            <div class={styles.chapterLeft}>
                              <StudyIcon
                                name={chap.icon || 'file-text'}
                                size={13}
                                color={isChapActive ? subColor : chapterIconLightColor}
                                class={styles.chapterIcon}
                              />
                              <span class={styles.chapterName}>{chap.name}</span>
                            </div>

                            {onEditChapter && (
                              <button
                                type="button"
                                class={styles.chapterMenuBtn}
                                aria-label={`Options for ${chap.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  closeIfMobile();
                                  onEditChapter(chap);
                                }}
                              >
                                <DotsMenuIcon />
                              </button>
                            )}
                          </div>
                        );
                      })}

                      {onOpenAddChapter && (
                        <button
                          type="button"
                          class={styles.addChapterRowBtn}
                          onClick={(e) => {
                            e.stopPropagation();
                            closeIfMobile();
                            onOpenAddChapter(sub.id);
                          }}
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.8}
                            width="11"
                            height="11"
                          >
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                          <span>Add Chapter</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
      </div>

      {/* Settings at the very bottom */}
      <div class={styles.footer}>
        <button
          class={`${styles.settingsBtn} ${currentView.type === 'settings' ? styles.settingsBtnActive : ''}`}
          onClick={() => {
            activeView.value = { type: 'settings' };
            closeIfMobile();
          }}
          title={isCollapsed ? 'Settings' : undefined}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            width={16}
            height={16}
          >
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          {!isCollapsed && <span>Settings</span>}
        </button>
      </div>
    </aside>
    </>
  );
};
