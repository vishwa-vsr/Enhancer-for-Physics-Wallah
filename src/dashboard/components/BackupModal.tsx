import { useState, useEffect, useRef } from 'preact/hooks';
import { Modal } from '@shared/components/Modal';
import { ConfirmDeleteButton } from '@shared/components/ConfirmDeleteButton';
import { ResetIcon } from '@shared/components/ResetIcon';
import { useIsAndroid } from '@shared/components/useIsAndroid';
import {
  exportSettings,
  validateBackupString,
  importBackup,
  resetSettingsToDefault,
  BackupValidationResult,
} from '@shared/storage';
import { loadPlannerData } from '../store';
import styles from './BackupModal.module.css';

// ----------------- Icons -----------------

const CopyIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width="15"
    height="15"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const CheckIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width="15"
    height="15"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.5}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const DownloadIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width="15"
    height="15"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

const UploadFileIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    class={styles.uploadIcon}
  >
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
);

// ----------------- Export Modal -----------------

export interface ExportModalProps {
  open: boolean;
  onClose: () => void;
}

export const ExportModal = ({ open, onClose }: ExportModalProps) => {
  const [includePopupSettings, setIncludePopupSettings] = useState(true);
  const [includeChapters, setIncludeChapters] = useState(false);
  const [includeTasks, setIncludeTasks] = useState(false);
  const [includeLabels, setIncludeLabels] = useState(false);
  const [jsonString, setJsonString] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copySwapped, setCopySwapped] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const hasSelection = includePopupSettings || includeChapters || includeTasks || includeLabels;

  useEffect(() => {
    if (open) {
      setExportError(null);
      if (!hasSelection) {
        setJsonString('');
        return;
      }
      exportSettings({
        includePopupSettings,
        includeChapters,
        includeTasks,
        includeLabels,
      })
        .then((payload) => {
          setJsonString(JSON.stringify(payload, null, 2));
        })
        .catch(() => {
          setJsonString('');
          setExportError('Could not load your current settings from browser storage.');
        });
      setCopied(false);
      setCopySwapped(false);
    }
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, [open, includePopupSettings, includeChapters, includeTasks, includeLabels, hasSelection]);

  const handleCopy = async () => {
    if (!jsonString) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(jsonString);
      } else {
        const ta = document.createElement('textarea');
        ta.value = jsonString;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopySwapped(true);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setExportError('Could not copy to clipboard. Please select and copy the code manually.');
    }
  };

  const handleDownload = () => {
    if (!jsonString) return;
    try {
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().split('T')[0];
      a.href = url;
      a.download = `enhancer-pw-settings-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setExportError('Could not download the backup file. Please copy the code instead.');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Export Extension Backup" size="md">
      <div class={styles.modalBody}>
        <div class={styles.checkboxGrid}>
          {[
            { label: 'Pop-up Settings', checked: includePopupSettings, toggle: () => setIncludePopupSettings((v) => !v) },
            { label: 'Chapters & Subjects', checked: includeChapters, toggle: () => setIncludeChapters((v) => !v) },
            { label: 'All Tasks', checked: includeTasks, toggle: () => setIncludeTasks((v) => !v) },
            { label: 'Study Labels', checked: includeLabels, toggle: () => setIncludeLabels((v) => !v) },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              role="checkbox"
              aria-checked={item.checked}
              class={styles.checkboxItem}
              onClick={item.toggle}
            >
              <span class={`${styles.taskCheckbox} ${item.checked ? styles.taskCheckboxChecked : ''}`}>
                {item.checked && (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3}
                    width="12"
                    height="12"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <textarea
          class={styles.codeArea}
          readOnly
          placeholder={hasSelection ? '' : 'Select at least one option above to generate a backup.'}
          value={jsonString}
          onClick={(e) => (e.target as HTMLTextAreaElement).select()}
        />

        {exportError && (
          <div class={`${styles.infoBanner} ${styles.infoError}`} role="alert">
            <span>{exportError}</span>
          </div>
        )}

        <div class={styles.actionsRow}>
          <div class={styles.leftActions}>
            <button
              type="button"
              class={styles.btnSecondary}
              onClick={handleDownload}
              disabled={!hasSelection || !jsonString}
              title="Download backup file"
            >
              <DownloadIcon />
              Download File
            </button>
            <button
              type="button"
              class={styles.btnSecondary}
              onClick={handleCopy}
              disabled={!hasSelection || !jsonString}
              title="Copy code to clipboard"
            >
              {copied ? (
                <>
                  <span key="copied" class={copySwapped ? 'icon-swap' : undefined}>
                    <CheckIcon />
                  </span>
                  Copied!
                </>
              ) : (
                <>
                  <span key="copy" class={copySwapped ? 'icon-swap' : undefined}>
                    <CopyIcon />
                  </span>
                  Copy Code
                </>
              )}
            </button>
          </div>
          <button type="button" class={styles.btnPrimary} onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
};

// ----------------- Import Modal -----------------

export interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (count: number) => void;
}

export const ImportModal = ({ open, onClose, onSuccess }: ImportModalProps) => {
  const isAndroid = useIsAndroid();
  const [inputText, setInputText] = useState('');
  const [step, setStep] = useState<'input' | 'confirm'>('input');
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('merge');
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [validationResult, setValidationResult] = useState<BackupValidationResult | null>(null);

  useEffect(() => {
    if (open) {
      setInputText('');
      setStep('input');
      setImportMode('merge');
      setIsApplying(false);
      setApplyError(null);
      setValidationResult(null);
    }
  }, [open]);

  const handleTextChange = (text: string) => {
    setInputText(text);
    setApplyError(null);
    if (!text.trim()) {
      setValidationResult(null);
      return;
    }
    const res = validateBackupString(text);
    setValidationResult(res);
  };

  const handleFileUpload = (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (file.size === 0) {
      setInputText('');
      setApplyError(null);
      setValidationResult({
        valid: false,
        error: 'The selected backup file is empty.',
      });
      input.value = '';
      return;
    }

    if (file.size > 1024 * 1024) {
      setValidationResult({
        valid: false,
        error: 'The selected file is too large (over 1MB). Please select a valid settings backup.',
      });
      input.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = typeof event.target?.result === 'string' ? event.target.result : '';
      if (!content.trim()) {
        setInputText('');
        setApplyError(null);
        setValidationResult({
          valid: false,
          error: 'The selected backup file is empty.',
        });
        return;
      }
      handleTextChange(content);
    };
    reader.onerror = () => {
      setApplyError(null);
      setValidationResult({
        valid: false,
        error: 'Could not read the selected file. Please check file permissions or paste the code directly.',
      });
    };
    reader.readAsText(file);
    input.value = '';
  };

  const handleProceedToConfirm = () => {
    if (validationResult?.valid) {
      setApplyError(null);
      setStep('confirm');
    }
  };

  const handleApplyImport = async () => {
    if (!validationResult?.valid || isApplying) return;

    setIsApplying(true);
    setApplyError(null);
    try {
      const count = validationResult.count ?? 0;
      await importBackup(validationResult, importMode);
      await loadPlannerData();
      onClose();
      if (onSuccess) onSuccess(count);
    } catch (err) {
      setApplyError(
        err instanceof Error ? err.message : 'Failed to save imported backup to browser storage.',
      );
    } finally {
      setIsApplying(false);
    }
  };

  const hasPlannerData = Boolean(
    validationResult?.subjects !== undefined ||
      validationResult?.chapters !== undefined ||
      validationResult?.tasks !== undefined ||
      validationResult?.tags !== undefined,
  );

  const formatSummary = () => {
    const s = validationResult?.summary;
    if (!s) return 'Ready to import.';
    const parts: string[] = [];
    if (s.hasSettings) parts.push(`Pop-up Settings (${s.settingsCount})`);
    if (validationResult?.subjects !== undefined || validationResult?.chapters !== undefined) {
      parts.push(`Chapters & Subjects (${s.subjectsCount + s.chaptersCount})`);
    }
    if (validationResult?.tasks !== undefined) parts.push(`Tasks (${s.tasksCount})`);
    if (validationResult?.tags !== undefined) parts.push(`Study Labels (${s.labelsCount})`);
    return `Found: ${parts.join(', ')}`;
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        step === 'confirm'
          ? hasPlannerData
            ? 'Confirm Backup Import'
            : 'Confirm Settings Replace'
          : 'Import Extension Backup'
      }
      size="md"
    >
      <div class={styles.modalBody}>
        {step === 'input' && (
          <>
            <label class={styles.uploadZone}>
              <UploadFileIcon />
              <span class={styles.uploadText}>Click to choose a backup file (.json)</span>
              <input
                type="file"
                accept={isAndroid ? 'application/json,.json,text/plain,*/*' : '.json,text/plain'}
                class={styles.fileInputHidden}
                onChange={handleFileUpload}
              />
            </label>

            <div class={styles.orDivider}>or paste code</div>

            <textarea
              class={styles.codeArea}
              placeholder="Paste your settings code here..."
              value={inputText}
              onInput={(e) => handleTextChange((e.target as HTMLTextAreaElement).value)}
            />

            <div
              class={`${styles.infoBanner} ${
                !validationResult
                  ? styles.infoNeutral
                  : validationResult.valid
                    ? styles.infoValid
                    : styles.infoError
              }`}
              role="status"
            >
              <span>
                {!validationResult
                  ? 'Paste your backup code or choose a .json file to validate.'
                  : validationResult.valid
                    ? `✓ ${formatSummary()}`
                    : validationResult.error}
              </span>
            </div>

            <div class={styles.actionsRow}>
              <button type="button" class={styles.btnSecondary} onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                class={styles.btnPrimary}
                disabled={!validationResult?.valid}
                onClick={handleProceedToConfirm}
              >
                Review & Apply
              </button>
            </div>
          </>
        )}

        {step === 'confirm' && (
          <>
            {hasPlannerData && (
              <div class={styles.modeSelector}>
                <div class={styles.modeLabel}>How should Chapters, Tasks &amp; Labels be imported?</div>
                {[
                  {
                    value: 'merge' as const,
                    title: 'Merge (Recommended)',
                    desc: 'Keep existing items and skip duplicates',
                  },
                  {
                    value: 'replace' as const,
                    title: 'Replace',
                    desc: 'Overwrite existing items with the backup',
                  },
                ].map((opt) => {
                  const selected = importMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      class={styles.modeOption}
                      onClick={() => setImportMode(opt.value)}
                    >
                      <span class={`${styles.taskCheckbox} ${selected ? styles.taskCheckboxChecked : ''}`}>
                        {selected && (
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={3}
                            width="12"
                            height="12"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        )}
                      </span>
                      <span class={styles.modeOptionText}>
                        <span class={styles.modeOptionTitle}>{opt.title}</span>
                        <span class={styles.modeOptionDesc}>{opt.desc}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <p class={styles.description}>
              {hasPlannerData
                ? `This will import ${validationResult?.count} items from your backup.`
                : (
                  <>
                    Replace your current video speed, shortcuts, and focus settings with these{' '}
                    <strong>{validationResult?.count} imported settings</strong> without changing your
                    Study Planner tasks and subjects?
                  </>
                )}
            </p>

            {applyError && (
              <div class={`${styles.infoBanner} ${styles.infoError}`} role="alert">
                <span>{applyError}</span>
              </div>
            )}

            <div class={styles.actionsRow}>
              <button
                type="button"
                class={styles.btnSecondary}
                disabled={isApplying}
                onClick={() => setStep('input')}
              >
                Back
              </button>
              <ConfirmDeleteButton
                onConfirm={handleApplyImport}
                label={
                  hasPlannerData
                    ? isApplying
                      ? 'Importing...'
                      : importMode === 'merge'
                        ? 'Yes, Merge & Import'
                        : 'Yes, Replace & Import'
                    : isApplying
                      ? 'Replacing...'
                      : 'Yes, Replace Settings'
                }
                requireConfirm={false}
                disabled={isApplying}
                className={styles.modalDangerBtn}
                icon={null}
              />
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

// ----------------- Reset Defaults Confirmation Modal -----------------

export interface ResetModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const ResetModal = ({ open, onClose, onSuccess }: ResetModalProps) => {
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setIsResetting(false);
      setResetError(null);
    }
  }, [open]);

  const handleResetConfirm = async () => {
    if (isResetting) return;
    setIsResetting(true);
    setResetError(null);
    try {
      await resetSettingsToDefault();
      onClose();
      if (onSuccess) onSuccess();
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Failed to reset settings in browser storage.',
      );
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Reset to Defaults?" size="sm">
      <div class={styles.modalBody}>
        <p class={styles.description}>
          Resets video &amp; player settings to defaults. Your tasks, chapters, and study labels{' '}
          <strong>won&apos;t</strong> be touched.
        </p>

        {resetError && (
          <div class={`${styles.infoBanner} ${styles.infoError}`} role="alert">
            <span>{resetError}</span>
          </div>
        )}

        <div class={styles.actionsRow}>
          <button type="button" class={styles.btnSecondary} disabled={isResetting} onClick={onClose}>
            Cancel
          </button>
          <ConfirmDeleteButton
            onConfirm={handleResetConfirm}
            label={isResetting ? 'Resetting...' : 'Reset to Defaults'}
            confirmLabel="Confirm?"
            disabled={isResetting}
            className={styles.modalDangerBtn}
            icon={<ResetIcon size={14} strokeWidth={2} />}
          />
        </div>
      </div>
    </Modal>
  );
};
