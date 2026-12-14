import { useState, useEffect, useRef } from 'preact/hooks';
import { Modal } from '@shared/components/Modal';
import { ConfirmDeleteButton } from '@shared/components/ConfirmDeleteButton';
import { ResetIcon } from '@shared/components/ResetIcon';
import {
  exportSettings,
  validateSettingsString,
  importSettings,
  resetSettingsToDefault,
} from '@shared/storage';
import { PopupSettings } from '@shared/types';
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
  const [jsonString, setJsonString] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setExportError(null);
      exportSettings()
        .then((payload) => {
          setJsonString(JSON.stringify(payload, null, 2));
        })
        .catch(() => {
          setJsonString('');
          setExportError('Could not load your current settings from browser storage.');
        });
      setCopied(false);
    }
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, [open]);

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
    <Modal open={open} onClose={onClose} title="Export Extension Settings" size="md">
      <div class={styles.modalBody}>
        <textarea
          class={styles.codeArea}
          readOnly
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
              title="Download backup file"
            >
              <DownloadIcon />
              Download File
            </button>
            <button
              type="button"
              class={styles.btnSecondary}
              onClick={handleCopy}
              title="Copy code to clipboard"
            >
              {copied ? (
                <>
                  <CheckIcon />
                  Copied!
                </>
              ) : (
                <>
                  <CopyIcon />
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
  const [inputText, setInputText] = useState('');
  const [step, setStep] = useState<'input' | 'confirm'>('input');
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [validationResult, setValidationResult] = useState<{
    valid: boolean;
    settings?: Partial<PopupSettings>;
    error?: string;
    count?: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setInputText('');
      setStep('input');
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
    const res = validateSettingsString(text);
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
    if (validationResult?.valid && validationResult.settings) {
      setApplyError(null);
      setStep('confirm');
    }
  };

  const handleApplyImport = async () => {
    if (!validationResult?.valid || !validationResult.settings || isApplying) return;

    setIsApplying(true);
    setApplyError(null);
    try {
      const count = validationResult.count ?? Object.keys(validationResult.settings).length;
      await importSettings(validationResult.settings);
      onClose();
      if (onSuccess) onSuccess(count);
    } catch (err) {
      setApplyError(
        err instanceof Error ? err.message : 'Failed to save imported settings to browser storage.',
      );
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={step === 'confirm' ? 'Confirm Settings Replace' : 'Import Extension Settings'}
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
                accept=".json,text/plain"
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
                  ? 'Paste your settings code or choose a .json file to validate.'
                  : validationResult.valid
                    ? `✓ Valid settings code detected (${validationResult.count} options found).`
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
            <p class={styles.description}>
              Replace your current video speed, shortcuts, and focus settings with these{' '}
              <strong>{validationResult?.count} imported settings</strong> without changing your
              Study Planner tasks and subjects?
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
                label={isApplying ? 'Replacing...' : 'Yes, Replace Settings'}
                requireConfirm={false}
                disabled={isApplying}
                className={styles.modalDangerBtn}
                icon={<ResetIcon size={14} strokeWidth={2} />}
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
    <Modal open={open} onClose={onClose} title="Reset Extension to Default Settings?" size="sm">
      <div class={styles.modalBody}>
        <p class={styles.description}>
          This resets all video speeds, focus toggles, hotkeys, and player preferences to factory
          defaults, while your Study Planner tasks, subjects, and study labels will{' '}
          <strong>not</strong> be touched.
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
