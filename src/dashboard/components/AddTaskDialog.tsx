import { useState, useEffect, useRef } from 'preact/hooks';
import {
  subjects,
  chapters,
  addChapter,
  addTask,
  updateTask,
  deleteTask,
  activeView,
  customTags,
  getLocalDateStr,
} from '../store';
import { Task } from '../types';
import { Modal } from '@shared/components/Modal';
import { ConfirmDeleteButton } from '@shared/components/ConfirmDeleteButton';
import { DatePicker } from './DatePicker';
import { SelectDropdown } from '@shared/components/SelectDropdown';
import { StudyIcon } from '@shared/components/StudyIcons';
import { DescriptionView } from './DescriptionView';
import {
  FormatAction,
  applyDescriptionFormat,
  handleListEnter,
  toggleCheckboxLine,
} from '../utils/description';
import styles from './AddTaskDialog.module.css';
import modalActions from './ModalActions.module.css';

const renderStudyIcon = (name: string, size: number, color: string) => (
  <StudyIcon name={name} size={size} color={color} />
);

interface AddTaskDialogProps {
  open: boolean;
  onClose: () => void;
  defaultSubjectId?: string;
  defaultChapterId?: string;
  editingTask?: Task | null;
  onDelete?: (task: Task) => void | Promise<void>;
}

export const AddTaskDialog = ({
  open,
  onClose,
  defaultSubjectId,
  defaultChapterId,
  editingTask,
  onDelete,
}: AddTaskDialogProps) => {
  const currentView = activeView.value;
  const hideSubjectChapter = currentView.type === 'inbox';
  const isScheduledOverview = currentView.type === 'today' || currentView.type === 'today_only';

  const getDefaultSubjectId = () => {
    if (editingTask) return editingTask.subjectId || '';
    if (currentView.type === 'inbox' || isScheduledOverview) {
      return '';
    }
    return defaultSubjectId || currentView.subjectId || subjects.value[0]?.id || '';
  };

  const initialSubId = getDefaultSubjectId();
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(initialSubId);

  const availableChapters = selectedSubjectId
    ? chapters.value.filter((c) => c.subjectId === selectedSubjectId)
    : [];
  const initialChapId = editingTask
    ? editingTask.chapterId || ''
    : selectedSubjectId
      ? defaultChapterId || currentView.chapterId || availableChapters[0]?.id || ''
      : '';
  const [selectedChapterId, setSelectedChapterId] = useState<string>(initialChapId);

  const subjectOptions = [
    { value: '', label: 'No Subject' },
    ...subjects.value.map((s) => ({
      value: s.id,
      label: s.name,
      icon: s.icon || 'calculator',
      color: s.color || 'var(--accent-primary)',
    })),
  ];

  const chapterOptions = availableChapters.map((c) => ({
    value: c.id,
    label: c.name,
    icon: c.icon || 'file-text',
  }));

  const tagOptions = [
    { value: '', label: 'No Label' },
    ...customTags.value.map((t) => ({
      value: t.name,
      label: t.name,
    })),
  ];

  const getValidInitialTag = (task?: Task | null): string => {
    const rawTag = task?.tags?.[0];
    if (!rawTag) return '';
    const match = customTags.value.find((t) => t.name.toLowerCase() === rawTag.toLowerCase());
    return match ? match.name : '';
  };

  const defaultDueDate = editingTask
    ? editingTask.dueDate || ''
    : isScheduledOverview
      ? getLocalDateStr()
      : '';

  const [title, setTitle] = useState(editingTask?.title || '');
  const [dueDate, setDueDate] = useState(defaultDueDate);
  const [description, setDescription] = useState(editingTask?.description || '');
  const [isDescPreview, setIsDescPreview] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string>(getValidInitialTag(editingTask));
  const inputRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);

  const restoreDescSelection = (start: number, end: number) => {
    requestAnimationFrame(() => {
      const el = descRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
    });
  };

  const handleFormatAction = (action: FormatAction) => {
    const el = descRef.current;
    if (!el || isDescPreview) return;
    const start = el.selectionStart ?? description.length;
    const end = el.selectionEnd ?? description.length;
    const result = applyDescriptionFormat(description, start, end, action);
    setDescription(result.value);
    restoreDescSelection(result.selStart, result.selEnd);
  };

  const handleDescriptionKeyDown = (e: KeyboardEvent) => {
    const el = descRef.current;
    if (!el) return;

    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        handleFormatAction('bold');
        return;
      }
      if (key === 'i') {
        e.preventDefault();
        handleFormatAction('italic');
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const result = handleListEnter(
        description,
        el.selectionStart ?? description.length,
        el.selectionEnd ?? description.length,
      );
      if (result) {
        e.preventDefault();
        setDescription(result.value);
        restoreDescSelection(result.cursor, result.cursor);
      }
    }
  };

  useEffect(() => {
    if (open) {
      if (editingTask) {
        setTitle(editingTask.title);
        setDueDate(editingTask.dueDate || '');
        setSelectedSubjectId(editingTask.subjectId || '');
        setSelectedChapterId(editingTask.chapterId || '');
        setDescription(editingTask.description || '');
        setIsDescPreview(false);
        setSelectedTag(getValidInitialTag(editingTask));
      } else {
        setTitle('');
        setDueDate(isScheduledOverview ? getLocalDateStr() : '');
        setDescription('');
        setIsDescPreview(false);
        setSelectedTag('');
        const subId =
          currentView.type === 'inbox' || isScheduledOverview
            ? ''
            : defaultSubjectId || currentView.subjectId || subjects.value[0]?.id || '';
        setSelectedSubjectId(subId);
        const chaps = subId ? chapters.value.filter((c) => c.subjectId === subId) : [];
        setSelectedChapterId(
          subId ? defaultChapterId || currentView.chapterId || chaps[0]?.id || '' : '',
        );
      }

      const timer = setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const len = inputRef.current.value.length;
          inputRef.current.setSelectionRange(len, len);
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [open, editingTask]);

  useEffect(() => {
    if (!selectedSubjectId) {
      setSelectedChapterId('');
      return;
    }
    const chaps = chapters.value.filter((c) => c.subjectId === selectedSubjectId);
    if (chaps.length > 0) {
      if (!chaps.some((c) => c.id === selectedChapterId)) {
        setSelectedChapterId(chaps[0].id);
      }
    } else {
      setSelectedChapterId('');
    }
  }, [selectedSubjectId]);

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!title.trim()) return;

    const trimmedDesc = description.trim();
    const tagsArray = selectedTag ? [selectedTag] : [];
    const finalSubjectId = hideSubjectChapter || !selectedSubjectId ? '' : selectedSubjectId;
    let finalChapterId = hideSubjectChapter || !selectedSubjectId ? '' : selectedChapterId;

    if (finalSubjectId && !finalChapterId) {
      const newChap = await addChapter(finalSubjectId, 'Chapter 1');
      finalChapterId = newChap.id;
    }

    if (editingTask) {
      await updateTask(editingTask.id, {
        title: title.trim(),
        description: trimmedDesc || undefined,
        dueDate: dueDate || undefined,
        tags: tagsArray,
        subjectId: finalSubjectId,
        chapterId: finalChapterId,
      });
    } else {
      await addTask({
        title: title.trim(),
        description: trimmedDesc || undefined,
        completed: false,
        dueDate: dueDate || undefined,
        tags: tagsArray,
        subjectId: finalSubjectId,
        chapterId: finalChapterId,
      });
    }

    onClose();
  };

  const handleDelete = async () => {
    if (!editingTask) return;
    if (onDelete) {
      await onDelete(editingTask);
    } else {
      await deleteTask(editingTask.id);
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingTask ? 'Edit Task' : 'Add New Task'}
      size="lg"
    >
      <form onSubmit={handleSubmit} class={styles.dialogForm}>
        <div class={styles.columnsContainer}>
          {/* Left Column: Core Fields */}
          <div class={styles.leftColumn}>
            <div class={styles.formGroupFlush}>
              <label class={styles.label}>Task Title</label>
              <input
                ref={inputRef}
                type="text"
                class={styles.input}
                placeholder="What needs to be studied or completed?"
                value={title}
                onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
                required
              />
            </div>

            <div class={styles.formGroupFlush}>
              <label class={styles.label}>Description</label>
              <div class={styles.editorBox}>
                <div class={styles.editorToolbar}>
                  <div class={styles.toolbarButtons}>
                    <button
                      type="button"
                      class={styles.toolbarBtn}
                      title="Bullet list"
                      aria-label="Bullet list"
                      disabled={isDescPreview}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatAction('bullet')}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        width="14"
                        height="14"
                        aria-hidden="true"
                      >
                        <line x1="9" y1="6" x2="20" y2="6" />
                        <line x1="9" y1="12" x2="20" y2="12" />
                        <line x1="9" y1="18" x2="20" y2="18" />
                        <circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none" />
                        <circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
                        <circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      class={styles.toolbarBtn}
                      title="Numbered list"
                      aria-label="Numbered list"
                      disabled={isDescPreview}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatAction('number')}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        width="14"
                        height="14"
                        aria-hidden="true"
                      >
                        <line x1="10" y1="6" x2="21" y2="6" />
                        <line x1="10" y1="12" x2="21" y2="12" />
                        <line x1="10" y1="18" x2="21" y2="18" />
                        <text
                          x="4.5"
                          y="7.8"
                          fontSize="6.5"
                          fontWeight="700"
                          textAnchor="middle"
                          fill="currentColor"
                          stroke="none"
                        >
                          1
                        </text>
                        <text
                          x="4.5"
                          y="13.8"
                          fontSize="6.5"
                          fontWeight="700"
                          textAnchor="middle"
                          fill="currentColor"
                          stroke="none"
                        >
                          2
                        </text>
                        <text
                          x="4.5"
                          y="19.8"
                          fontSize="6.5"
                          fontWeight="700"
                          textAnchor="middle"
                          fill="currentColor"
                          stroke="none"
                        >
                          3
                        </text>
                      </svg>
                    </button>
                    <button
                      type="button"
                      class={styles.toolbarBtn}
                      title="Checklist"
                      aria-label="Checklist"
                      disabled={isDescPreview}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatAction('checkbox')}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        width="14"
                        height="14"
                        aria-hidden="true"
                      >
                        <rect x="3" y="4" width="18" height="16" rx="3" />
                        <polyline points="8 12 11 15 16.5 9" />
                      </svg>
                    </button>
                    <span class={styles.toolbarDivider} aria-hidden="true" />
                    <button
                      type="button"
                      class={styles.toolbarBtn}
                      title="Bold (Ctrl+B)"
                      aria-label="Bold"
                      disabled={isDescPreview}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatAction('bold')}
                    >
                      <span class={styles.toolbarGlyphBold}>B</span>
                    </button>
                    <button
                      type="button"
                      class={styles.toolbarBtn}
                      title="Italic (Ctrl+I)"
                      aria-label="Italic"
                      disabled={isDescPreview}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatAction('italic')}
                    >
                      <span class={styles.toolbarGlyphItalic}>I</span>
                    </button>
                    <button
                      type="button"
                      class={styles.toolbarBtn}
                      title="Heading"
                      aria-label="Heading"
                      disabled={isDescPreview}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleFormatAction('heading')}
                    >
                      <span class={styles.toolbarGlyphHeading}>H</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    class={`${styles.previewToggleBtn} ${isDescPreview ? styles.previewToggleBtnActive : ''}`}
                    onClick={() => {
                      const next = !isDescPreview;
                      setIsDescPreview(next);
                      if (!next) {
                        requestAnimationFrame(() => descRef.current?.focus());
                      }
                    }}
                  >
                    {isDescPreview ? 'Edit' : 'Preview'}
                  </button>
                </div>

                {isDescPreview ? (
                  <div class={styles.previewPane}>
                    {description.trim() ? (
                      <DescriptionView
                        text={description}
                        onToggleCheckbox={(lineIndex) => {
                          setDescription((prev) => toggleCheckboxLine(prev, lineIndex));
                        }}
                      />
                    ) : (
                      <span class={styles.previewEmpty}>Nothing to preview yet.</span>
                    )}
                  </div>
                ) : (
                  <textarea
                    ref={descRef}
                    class={styles.textarea}
                    placeholder="Add sub-topics, questions, or lecture notes..."
                    value={description}
                    onInput={(e) => setDescription((e.target as HTMLTextAreaElement).value)}
                    onKeyDown={handleDescriptionKeyDown}
                    rows={7}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Meta & Actions */}
          <div class={styles.rightColumn}>
            <div class={styles.rightMetaFields}>
              {/* Subject */}
              {!hideSubjectChapter && (
                <div class={styles.formGroupFlush}>
                  <label class={styles.label}>Subject</label>
                  <SelectDropdown
                    options={subjectOptions}
                    value={selectedSubjectId}
                    onChange={(val) => {
                      setSelectedSubjectId(val);
                      const chaps = val ? chapters.value.filter((c) => c.subjectId === val) : [];
                      setSelectedChapterId(chaps[0]?.id || '');
                    }}
                    placeholder="Select subject"
                    ariaLabel="Subject"
                    renderIcon={renderStudyIcon}
                  />
                </div>
              )}

              {/* Chapter */}
              {!hideSubjectChapter && selectedSubjectId && (
                <div class={styles.formGroupFlush}>
                  <label class={styles.label}>Chapter</label>
                  <SelectDropdown
                    options={chapterOptions}
                    value={selectedChapterId}
                    onChange={(val) => setSelectedChapterId(val)}
                    placeholder="Select chapter"
                    ariaLabel="Chapter"
                    emptyLabel="No chapters"
                    renderIcon={renderStudyIcon}
                  />
                </div>
              )}

              {/* Due Date */}
              <div class={styles.formGroupFlush}>
                <label class={styles.label}>Due Date</label>
                <DatePicker
                  value={dueDate}
                  onChange={(val) => setDueDate(val)}
                  placeholder="dd-mm-yyyy"
                />
              </div>

              {/* Study Label */}
              <div class={styles.formGroupFlush}>
                <label class={styles.label}>Study Label</label>
                <SelectDropdown
                  options={tagOptions}
                  value={selectedTag}
                  onChange={(val) => setSelectedTag(val)}
                  placeholder="No Label"
                  ariaLabel="Study Label"
                />
              </div>
            </div>

            {/* Modal Footer anchored at bottom of right column */}
            <div
              class={`${styles.taskModalFooter} ${modalActions.modalFooter} ${
                editingTask ? modalActions.modalFooterSpaceBetween : ''
              }`}
            >
              {editingTask && (
                <ConfirmDeleteButton
                  onConfirm={handleDelete}
                  label="Delete"
                  confirmLabel="Confirm?"
                />
              )}

              <div class={modalActions.footerRightActions}>
                <button type="button" class={modalActions.cancelBtn} onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" class={modalActions.submitBtn} disabled={!title.trim()}>
                  {editingTask ? 'Save Changes' : 'Add Task'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
};
