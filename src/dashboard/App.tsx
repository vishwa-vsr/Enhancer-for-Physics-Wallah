import { useEffect, useState, useRef } from 'preact/hooks';
import { initTheme, isLightTheme, toggleTheme } from '@shared/theme';
import { initDashboardScrollbars } from '@shared/scrollbars';
import { initSettingsStore } from '@shared/settingsStore';
import {
  loadPlannerData,
  subjects,
  chapters,
  activeView,
  filteredTasks,
  groupedTasks,
  currentDisplaySettings,
  getViewKey,
  collapsedGroups,
  toggleGroupCollapsed,
  deleteSubject,
  deleteChapter,
  deleteTask,
  rescheduleTasks,
  isSidebarCollapsed,
  isMobileSidebarOpen,
  viewportMode,
  syncViewportMode,
  closeMobileSidebar,
  toggleSidebarCollapsed,
} from './store';
import { Subject, Chapter, Task, TaskGroup } from './types';
import { Sidebar } from './components/Sidebar';
import { TaskItem } from './components/TaskItem';
import { DisplayMenu } from './components/DisplayMenu';
import { DatePicker } from './components/DatePicker';
import { AddTaskDialog } from './components/AddTaskDialog';
import { AddSubjectModal } from './components/AddSubjectModal';
import { AddChapterModal } from './components/AddChapterModal';
import { EnhancerView } from './components/EnhancerView';
import { SettingsView } from './components/SettingsView';
import styles from './App.module.css';

export const App = () => {
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [chapterModalOpen, setChapterModalOpen] = useState(false);
  const [chapterModalSubjectId, setChapterModalSubjectId] = useState('');

  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  const boardRef = useRef<HTMLDivElement>(null);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const wasMobileDrawerOpenRef = useRef(false);

  useEffect(() => {
    initTheme();
    initDashboardScrollbars();
    loadPlannerData();
    initSettingsStore();
  }, []);

  // Track viewport breakpoints without overwriting saved desktop sidebar state
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mobileQuery = window.matchMedia('(max-width: 640px)');
    const mediumQuery = window.matchMedia('(min-width: 641px) and (max-width: 1023px)');

    const handleChange = () => syncViewportMode();
    handleChange();

    mobileQuery.addEventListener('change', handleChange);
    mediumQuery.addEventListener('change', handleChange);
    return () => {
      mobileQuery.removeEventListener('change', handleChange);
      mediumQuery.removeEventListener('change', handleChange);
    };
  }, []);

  const currentView = activeView.value;
  const taskList = filteredTasks.value;
  const groups = groupedTasks.value;
  const { layout, groupBy } = currentDisplaySettings.value;
  const currentCollapsedIds = collapsedGroups.value[getViewKey(currentView)] || [];
  const isNonPlannerView = currentView.type === 'settings' || currentView.type === 'enhancer';
  const isBoardView = !isNonPlannerView && layout === 'board';
  const isMobile = viewportMode.value === 'mobile';
  const mobileDrawerOpen = isMobileSidebarOpen.value;
  const sidebarCollapsed = isSidebarCollapsed.value;
  const [themeSwapped, setThemeSwapped] = useState(false);

  // Mobile drawer Escape handling and focus restoration
  useEffect(() => {
    const anyModalOpen = taskModalOpen || subjectModalOpen || chapterModalOpen;
    if (isMobile && mobileDrawerOpen) {
      wasMobileDrawerOpenRef.current = true;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !anyModalOpen) {
          e.stopPropagation();
          closeMobileSidebar();
        }
      };
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.removeEventListener('keydown', onKeyDown);
      };
    }

    if (wasMobileDrawerOpenRef.current) {
      wasMobileDrawerOpenRef.current = false;
      if (isMobile && !anyModalOpen) {
        sidebarToggleRef.current?.focus();
      }
    }
  }, [isMobile, mobileDrawerOpen, taskModalOpen, subjectModalOpen, chapterModalOpen]);

  // Smooth left-click drag-to-scroll for board view
  useEffect(() => {
    const el = boardRef.current;
    if (!el || layout !== 'board') return;

    let isDown = false;
    let startX = 0;
    let scrollLeft = 0;
    let hasDragged = false;

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'button, a, input, textarea, select, [contenteditable="true"], [data-task-card]',
        )
      ) {
        return;
      }

      isDown = true;
      hasDragged = false;
      startX = e.pageX - el.offsetLeft;
      scrollLeft = el.scrollLeft;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDown) return;
      const x = e.pageX - el.offsetLeft;
      const walk = (x - startX) * 1.2;

      if (!hasDragged && Math.abs(x - startX) > 4) {
        hasDragged = true;
        el.classList.add(styles.boardDragging);
      }

      if (hasDragged) {
        e.preventDefault();
        el.scrollLeft = scrollLeft - walk;
      }
    };

    const onMouseUp = () => {
      if (!isDown) return;
      isDown = false;
      el.classList.remove(styles.boardDragging);

      if (hasDragged) {
        const captureClick = (e: MouseEvent) => {
          e.stopPropagation();
          e.preventDefault();
        };
        window.addEventListener('click', captureClick, { capture: true, once: true });
      }
    };

    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      el.classList.remove(styles.boardDragging);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [layout]);

  // Scroll-aware edge fade masks for board view
  useEffect(() => {
    const el = boardRef.current;
    if (!el || !isBoardView) return;

    const updateEdgeFades = () => {
      const hasOverflow = el.scrollWidth > el.clientWidth + 1;
      const fadeLeft = hasOverflow && el.scrollLeft > 1;
      const fadeRight = hasOverflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      if (fadeLeft) {
        el.dataset.fadeLeft = 'true';
      } else {
        delete el.dataset.fadeLeft;
      }
      if (fadeRight) {
        el.dataset.fadeRight = 'true';
      } else {
        delete el.dataset.fadeRight;
      }
    };

    updateEdgeFades();
    el.addEventListener('scroll', updateEdgeFades, { passive: true });
    window.addEventListener('resize', updateEdgeFades);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateEdgeFades);
      observer.observe(el);
    }

    return () => {
      el.removeEventListener('scroll', updateEdgeFades);
      window.removeEventListener('resize', updateEdgeFades);
      observer?.disconnect();
      delete el.dataset.fadeLeft;
      delete el.dataset.fadeRight;
    };
  }, [
    isBoardView,
    groupBy,
    groups.length,
    taskList.length,
    currentView.type,
    currentView.subjectId,
    currentView.chapterId,
    sidebarCollapsed,
  ]);

  const activeSubject =
    currentView.type === 'chapter'
      ? subjects.value.find((s) => s.id === currentView.subjectId)
      : null;
  const activeChapter =
    currentView.type === 'chapter'
      ? chapters.value.find((c) => c.id === currentView.chapterId)
      : null;

  // View title calculation
  let title = 'Tasks';
  if (currentView.type === 'today_only') {
    title = 'Today';
  } else if (currentView.type === 'today') {
    title = 'Tasks';
  } else if (currentView.type === 'inbox') {
    title = 'Inbox Tasks';
  } else if (currentView.type === 'chapter') {
    title = activeChapter ? `${activeChapter.name} Tasks` : 'Chapter Tasks';
  } else if (currentView.type === 'enhancer') {
    title = 'Enhancer';
  } else if (currentView.type === 'settings') {
    title = 'Settings';
  }

  const handleOpenAddSubject = () => {
    setEditingSubject(null);
    setSubjectModalOpen(true);
  };

  const handleOpenAddChapter = (subId: string) => {
    setChapterModalSubjectId(subId);
    setEditingChapter(null);
    setChapterModalOpen(true);
  };

  const handleRenameSubject = (sub: Subject) => {
    setEditingSubject(sub);
    setSubjectModalOpen(true);
  };

  const handleDeleteSubject = async (sub: Subject) => {
    await deleteSubject(sub.id);
  };

  const handleRenameChapter = (chap: Chapter) => {
    setChapterModalSubjectId(chap.subjectId);
    setEditingChapter(chap);
    setChapterModalOpen(true);
  };

  const handleDeleteChapter = async (chap: Chapter) => {
    await deleteChapter(chap.id);
  };

  const handleDeleteTask = async (task: Task) => {
    await deleteTask(task.id);
  };

  const handleFeedbackClick = () => {
    const url =
      'https://docs.google.com/forms/d/e/1FAIpQLSdquONSDYSILWZd-ubkmk9pi_TVNXa65b8G7fpbOCbO3UCHdg/viewform';
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, '_blank');
    }
  };

  const handleAddTaskClick = () => {
    if (currentView.type === 'chapter' && !currentView.chapterId && currentView.subjectId) {
      handleOpenAddChapter(currentView.subjectId);
    } else {
      setEditingTask(null);
      setTaskModalOpen(true);
    }
  };

  const handleEditTask = (t: Task) => {
    setEditingTask(t);
    setTaskModalOpen(true);
  };

  const renderRescheduleBtn = (group: TaskGroup) => {
    if (group.id !== '__overdue__' || group.tasks.length === 0) return null;
    return (
      <div class={styles.groupHeaderAction}>
        <DatePicker
          inline
          hideClear
          onChange={(nextDate) => {
            if (!nextDate) return;
            rescheduleTasks(
              group.tasks.map((t) => t.id),
              nextDate,
            );
          }}
          renderTrigger={({ toggle }) => (
            <button
              type="button"
              class={styles.rescheduleBtn}
              onClick={toggle}
              title={`Reschedule all ${group.tasks.length} overdue tasks`}
            >
              Reschedule
            </button>
          )}
        />
      </div>
    );
  };

  const showDisplayMenu =
    !isNonPlannerView && !(currentView.type === 'chapter' && !currentView.chapterId);

  const renderHeaderActions = () => (
    <div class={styles.headerActions}>
      <button
        type="button"
        class={styles.themeToggleBtn}
        onClick={() => {
          setThemeSwapped(true);
          toggleTheme();
        }}
        title={isLightTheme.value ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
        aria-label="Toggle Theme"
      >
        {isLightTheme.value ? (
          <svg
            key="moon"
            class={themeSwapped ? 'icon-swap' : undefined}
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
        ) : (
          <svg
            key="sun"
            class={themeSwapped ? 'icon-swap' : undefined}
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="5" />
            <line x1="12" y1="1" x2="12" y2="3" />
            <line x1="12" y1="21" x2="12" y2="23" />
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
            <line x1="1" y1="12" x2="3" y2="12" />
            <line x1="21" y1="12" x2="23" y2="12" />
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
          </svg>
        )}
      </button>

      <button
        type="button"
        class={styles.feedbackBtn}
        onClick={handleFeedbackClick}
        title="Feedback"
        aria-label="Feedback"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          width="15"
          height="15"
          class={styles.actionIcon}
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span>Feedback</span>
      </button>

      {showDisplayMenu && <DisplayMenu />}

      {!isNonPlannerView && (
        <button type="button" class={styles.addTaskBtn} onClick={handleAddTaskClick}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.1}
            strokeLinecap="round"
            strokeLinejoin="round"
            width="14"
            height="14"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          <span>
            {currentView.type === 'chapter' && !currentView.chapterId ? 'Add Chapter' : 'Add Task'}
          </span>
        </button>
      )}
    </div>
  );

  return (
    <div class={styles.dashboardContainer}>
      {/* Left Sidebar */}
      <Sidebar
        onOpenAddSubject={handleOpenAddSubject}
        onRenameSubject={handleRenameSubject}
        onOpenAddChapter={handleOpenAddChapter}
        onEditChapter={handleRenameChapter}
      />

      {/* Main Area */}
      <div
        class={styles.mainWrapper}
        inert={isMobile && mobileDrawerOpen ? true : undefined}
      >
        <header class={styles.pinnedHeader}>
          <div class={styles.headerTitleGroup}>
            <button
              ref={sidebarToggleRef}
              type="button"
              class={styles.sidebarToggleBtn}
              onClick={toggleSidebarCollapsed}
              title={
                isMobile
                  ? mobileDrawerOpen
                    ? 'Close navigation menu'
                    : 'Open navigation menu'
                  : sidebarCollapsed
                    ? 'Expand sidebar'
                    : 'Collapse sidebar'
              }
              aria-label={
                isMobile
                  ? mobileDrawerOpen
                    ? 'Close navigation menu'
                    : 'Open navigation menu'
                  : sidebarCollapsed
                    ? 'Expand sidebar'
                    : 'Collapse sidebar'
              }
              aria-expanded={isMobile ? mobileDrawerOpen : !sidebarCollapsed}
              aria-controls="dashboard-sidebar"
            >
              {isMobile ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                  width={16}
                  height={16}
                  aria-hidden="true"
                >
                  <line x1="4" y1="7" x2="20" y2="7" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="17" x2="20" y2="17" />
                </svg>
              ) : (
                <svg
                  class={`${styles.sidebarChevron} ${sidebarCollapsed ? styles.sidebarChevronCollapsed : ''}`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.3}
                  width={16}
                  height={16}
                  aria-hidden="true"
                >
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              )}
            </button>
            {currentView.type === 'chapter' && activeSubject ? (
              <div class={styles.chapterTitleBlock}>
                <span class={styles.breadcrumbSubject}>{activeSubject.name}</span>
                <h2 class={styles.viewTitle}>
                  {activeChapter ? `${activeChapter.name} Tasks` : `${activeSubject.name} Tasks`}
                </h2>
              </div>
            ) : (
              <h2 class={styles.viewTitle}>{title}</h2>
            )}
          </div>
          {renderHeaderActions()}
        </header>

        <main class={`${styles.scrollArea} ${isBoardView ? styles.scrollAreaBoard : ''}`}>
          <div
            class={`${
              isBoardView
                ? styles.contentBoardWidth
                : isNonPlannerView
                  ? styles.contentSettingsWidth
                  : styles.contentMaxWidth
            }`}
          >
            {currentView.type === 'enhancer' ? (
              <EnhancerView />
            ) : currentView.type === 'settings' ? (
              <SettingsView />
            ) : (
              <>
                {/* If in chapter view and no chapters exist yet in subject */}
                {currentView.type === 'chapter' && !currentView.chapterId ? (
                  <div class={styles.emptyTasksState}>
                    <p class={styles.emptyTasksText}>No chapters in this subject yet.</p>
                  </div>
                ) : taskList.length === 0 ? (
                  <div class={styles.emptyTasksState}>
                    <p class={styles.emptyTasksText}>
                      {currentView.type === 'chapter'
                        ? 'No tasks in this chapter yet.'
                        : currentView.type === 'inbox'
                          ? 'Your Inbox is empty. Add a quick task without needing a subject or chapter.'
                          : currentView.type === 'today_only'
                            ? 'Nothing due today.'
                            : 'No scheduled tasks yet.'}
                    </p>
                  </div>
                ) : layout === 'board' ? (
                  <div class={styles.boardContainer} ref={boardRef}>
                    {groups.map((group) => (
                      <div key={group.id} class={styles.boardColumn}>
                        <div class={styles.boardColumnHeader}>
                          {group.color && (
                            <span
                              class={styles.groupDot}
                              style={{ backgroundColor: group.color }}
                            />
                          )}
                          <span class={styles.groupTitle}>{group.title || 'Tasks'}</span>
                          <span class={styles.groupCount}>{group.tasks.length}</span>
                          {renderRescheduleBtn(group)}
                        </div>

                        <div class={styles.boardColumnCards}>
                          {group.tasks.map((task) => (
                            <TaskItem key={task.id} task={task} onEditRequest={handleEditTask} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class={styles.groupedListContainer}>
                    {groups.map((group) => {
                      const isGroupCollapsed = currentCollapsedIds.includes(group.id);
                      return (
                        <section key={group.id} class={styles.groupSection}>
                          <div
                            class={`${styles.groupHeader} ${isGroupCollapsed ? styles.groupHeaderCollapsed : ''}`}
                          >
                            <button
                              type="button"
                              class={styles.groupToggleBtn}
                              aria-expanded={!isGroupCollapsed}
                              onClick={() => toggleGroupCollapsed(group.id)}
                            >
                              <svg
                                aria-hidden="true"
                                class={`${styles.groupChevron} ${!isGroupCollapsed ? styles.groupChevronExpanded : ''}`}
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth={2.3}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                width={14}
                                height={14}
                              >
                                <polyline points="9 18 15 12 9 6" />
                              </svg>
                              {group.color && (
                                <span
                                  class={styles.groupDot}
                                  style={{ backgroundColor: group.color }}
                                />
                              )}
                              <span class={styles.groupTitle}>{group.title}</span>
                              <span class={styles.groupCount}>{group.tasks.length}</span>
                            </button>
                            {renderRescheduleBtn(group)}
                          </div>

                          {!isGroupCollapsed && (
                            <div class={styles.taskList}>
                              {group.tasks.map((task) => (
                                <TaskItem
                                  key={task.id}
                                  task={task}
                                  onEditRequest={handleEditTask}
                                />
                              ))}
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Modals */}
      {taskModalOpen && (
        <AddTaskDialog
          open={taskModalOpen}
          onClose={() => {
            setTaskModalOpen(false);
            setEditingTask(null);
          }}
          editingTask={editingTask}
          defaultSubjectId={currentView.subjectId}
          defaultChapterId={currentView.chapterId}
          onDelete={handleDeleteTask}
        />
      )}

      {subjectModalOpen && (
        <AddSubjectModal
          open={subjectModalOpen}
          onClose={() => {
            setSubjectModalOpen(false);
            setEditingSubject(null);
          }}
          editingSubject={editingSubject}
          onDelete={handleDeleteSubject}
        />
      )}

      {chapterModalOpen && (
        <AddChapterModal
          open={chapterModalOpen}
          subjectId={chapterModalSubjectId}
          onClose={() => {
            setChapterModalOpen(false);
            setEditingChapter(null);
          }}
          editingChapter={editingChapter}
          onDelete={handleDeleteChapter}
        />
      )}
    </div>
  );
};
