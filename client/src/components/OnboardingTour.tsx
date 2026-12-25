import { useState, useEffect } from 'react';

export interface TourStep {
  target: string;
  title: string;
  description: string;
}

interface OnboardingTourProps {
  open: boolean;
  steps: TourStep[];
  onFinish: () => void;
  onSkip: () => void;
}

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export const OnboardingTour = ({ open, steps, onFinish, onSkip }: OnboardingTourProps) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);

  useEffect(() => {
    if (!open) {
      setStepIndex(0);
      return;
    }

    const updatePosition = () => {
      const currentStep = steps[stepIndex];
      if (!currentStep) return;
      const el = document.querySelector(`[data-tour="${currentStep.target}"]`) as HTMLElement | null;
      if (!el) {
        setTargetRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) {
        setTargetRect(null);
        return;
      }
      setTargetRect({
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height
      });
    };

    updatePosition();
    const timer = setTimeout(updatePosition, 80);
    window.addEventListener('resize', updatePosition);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, stepIndex, steps]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onSkip]);

  if (!open || steps.length === 0) return null;

  const step = steps[stepIndex] || steps[0];
  const isLast = stepIndex === steps.length - 1;
  const cardWidth = 320;
  const cardEstimatedHeight = 175;

  const getPopoverStyle = (): React.CSSProperties => {
    if (!targetRect) {
      return {
        position: 'fixed',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        width: `${cardWidth}px`
      };
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let top = targetRect.top + targetRect.height + 14;
    let left = targetRect.left;

    if (top + cardEstimatedHeight > vh - 16) {
      top = Math.max(16, targetRect.top - cardEstimatedHeight - 14);
    }

    if (targetRect.left + cardWidth > vw - 16) {
      left = Math.max(16, targetRect.left + targetRect.width - cardWidth);
    }

    if ((targetRect.width < 120 || targetRect.height > vh * 0.55) && targetRect.left + targetRect.width + cardWidth + 24 < vw && targetRect.left < 120) {
      left = targetRect.left + targetRect.width + 16;
      top = Math.max(72, Math.min(targetRect.top + 24, vh - cardEstimatedHeight - 16));
    }

    left = Math.max(16, Math.min(left, vw - cardWidth - 16));
    top = Math.max(16, Math.min(top, vh - cardEstimatedHeight - 16));

    return {
      position: 'fixed',
      top: `${top}px`,
      left: `${left}px`,
      width: `${cardWidth}px`
    };
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1800, pointerEvents: 'auto' }}>
      {targetRect ? (
        <div
          style={{
            position: 'fixed',
            top: `${targetRect.top - 4}px`,
            left: `${targetRect.left - 4}px`,
            width: `${targetRect.width + 8}px`,
            height: `${targetRect.height + 8}px`,
            borderRadius: '8px',
            border: '2px solid var(--accent)',
            boxShadow: '0 0 0 9999px var(--backdrop)',
            pointerEvents: 'none',
            transition: 'all 0.2s ease'
          }}
        />
      ) : (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'var(--backdrop)',
            pointerEvents: 'none'
          }}
        />
      )}

      <div
        className="cs-modal"
        style={{
          ...getPopoverStyle(),
          padding: '18px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          zIndex: 1810
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)' }}>
            Step {stepIndex + 1} of {steps.length}
          </span>
          <button
            onClick={onSkip}
            className="cs-btn-ghost"
            style={{ height: '24px', padding: '0 8px', fontSize: '12px' }}
          >
            Skip
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text)' }}>
            {step.title}
          </h3>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {step.description}
          </p>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '2px' }}>
          <div style={{ display: 'flex', gap: '4px' }}>
            {steps.map((s, idx) => (
              <span
                key={s.target}
                style={{
                  width: idx === stepIndex ? '16px' : '6px',
                  height: '6px',
                  borderRadius: '999px',
                  backgroundColor: idx === stepIndex ? 'var(--primary)' : 'var(--border-strong)',
                  transition: 'width 0.2s ease'
                }}
              />
            ))}
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            {stepIndex > 0 && (
              <button
                onClick={() => setStepIndex(prev => prev - 1)}
                className="cs-btn-secondary"
                style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
              >
                Back
              </button>
            )}
            <button
              onClick={() => {
                if (isLast) onFinish();
                else setStepIndex(prev => prev + 1);
              }}
              className="cs-btn-primary"
              style={{ height: '32px', padding: '0 14px', fontSize: '12.5px' }}
            >
              {isLast ? 'Got it' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
