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

  const btnStyle = variant === 'primary'
    ? {
        border: '1px solid var(--accent)',
        backgroundColor: 'var(--accent)',
        color: '#FFFFFF'
      }
    : variant === 'warning'
      ? {
          border: '1px solid var(--warning)',
          backgroundColor: 'var(--warning)',
          color: '#0B0D10'
        }
      : {
          border: '1px solid var(--danger)',
          backgroundColor: 'var(--danger)',
          color: '#0B0D10'
        };

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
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
          borderRadius: '12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px'
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text)' }}>
            {title}
          </h3>
          <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--muted)', lineHeight: 1.55 }}>
            {description}
          </p>
        </div>

        {impactSummary && (
          <div style={{
            padding: '10px 12px',
            borderRadius: '8px',
            backgroundColor: variant === 'danger' ? 'var(--danger-soft)' : variant === 'warning' ? 'var(--warning-soft)' : 'var(--accent-soft)',
            border: `1px solid ${variant === 'danger' ? 'rgba(248, 113, 113, 0.32)' : variant === 'warning' ? 'rgba(251, 191, 36, 0.32)' : 'rgba(99, 102, 241, 0.32)'}`,
            fontSize: '12.5px',
            color: variant === 'danger' ? 'var(--danger)' : variant === 'warning' ? 'var(--warning)' : '#C7D2FE',
            lineHeight: 1.45
          }}>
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
              Type <span style={{ fontFamily: 'monospace', color: 'var(--danger)' }}>{confirmTextToType}</span> to confirm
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
              fontWeight: 600,
              borderRadius: '6px',
              cursor: typedMatches ? 'pointer' : 'not-allowed',
              opacity: typedMatches ? 1 : 0.42,
              ...btnStyle
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
