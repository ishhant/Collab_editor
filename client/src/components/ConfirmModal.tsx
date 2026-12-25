import { useState, useEffect } from 'react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  impactSummary?: string;
  variant?: 'danger' | 'warning' | 'primary';
  confirmLabel?: string;
  confirmTextToType?: string;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonValue?: string;
  onReasonChange?: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal = ({
  open,
  title,
  description,
  impactSummary = '',
  variant = 'danger',
  confirmLabel = 'Delete',
  confirmTextToType = '',
  reasonLabel = '',
  reasonPlaceholder = '',
  reasonValue = '',
  onReasonChange,
  onConfirm,
  onCancel
}: ConfirmModalProps) => {
  const [typedText, setTypedText] = useState('');

  useEffect(() => {
    if (open) {
      setTypedText('');
    }
  }, [open, confirmTextToType]);

  if (!open) return null;

  const requiresTypedConfirm = Boolean(confirmTextToType.trim());
  const typedMatches = !requiresTypedConfirm || typedText.trim() === confirmTextToType.trim();

  const calloutClass = variant === 'danger'
    ? 'cs-callout-danger'
    : variant === 'warning'
      ? 'cs-callout-warning'
      : 'cs-callout-neutral';

  const confirmStyle = !typedMatches
    ? {
        backgroundColor: 'var(--surface-muted)',
        color: 'var(--text-disabled)',
        border: '1px solid var(--border)',
        cursor: 'not-allowed'
      }
    : variant === 'danger'
      ? {
          backgroundColor: '#DC2626',
          color: '#FFFFFF',
          border: '1px solid #DC2626',
          cursor: 'pointer'
        }
      : {
          backgroundColor: 'var(--primary)',
          color: 'var(--primary-fg)',
          border: '1px solid var(--primary)',
          cursor: 'pointer'
        };

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'var(--backdrop)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        zIndex: 1500
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="cs-modal"
        style={{
          width: '100%',
          maxWidth: '440px',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px'
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text)' }}>
            {title}
          </h3>
          <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {description}
          </p>
        </div>

        {impactSummary && (
          <div
            className={calloutClass}
            style={{
              padding: '10px 12px',
              borderRadius: '6px',
              fontSize: '12.5px',
              lineHeight: 1.45
            }}
          >
            {impactSummary}
          </div>
        )}

        {onReasonChange && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
              {reasonLabel || 'Reason (optional)'}
            </label>
            <input
              type="text"
              value={reasonValue}
              onChange={(e) => onReasonChange(e.target.value)}
              placeholder={reasonPlaceholder || 'Add context for the audit log...'}
              className="cs-input"
              style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13px' }}
            />
          </div>
        )}

        {requiresTypedConfirm && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
              Type <span style={{ fontFamily: 'monospace', color: 'var(--danger-text)' }}>{confirmTextToType}</span> to confirm
            </label>
            <input
              autoFocus
              type="text"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder={confirmTextToType}
              className="cs-input"
              style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13px' }}
            />
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
          <button
            onClick={onCancel}
            className="cs-btn-secondary"
            style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={!typedMatches}
            style={{
              height: '36px',
              padding: '0 16px',
              fontSize: '13px',
              fontWeight: 500,
              borderRadius: '6px',
              ...confirmStyle
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
