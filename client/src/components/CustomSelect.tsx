import { useState, useRef, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { ChevronDownIcon, CheckIcon } from './Icons';

export interface CustomSelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  id?: string;
  disabled?: boolean;
  style?: CSSProperties;
  menuAlign?: 'left' | 'right';
}

export const CustomSelect = ({
  value,
  options,
  onChange,
  ariaLabel,
  id,
  disabled = false,
  style,
  menuAlign = 'left'
}: CustomSelectProps) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const selected = options.find((opt) => opt.value === value) || options[0];

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-block', ...(style?.width ? { width: style.width } : {}), ...(style?.flex ? { flex: style.flex } : {}) }}>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className="cs-btn-secondary"
        style={{
          height: '36px',
          padding: '0 10px 0 12px',
          fontSize: '13px',
          justifyContent: 'space-between',
          gap: '8px',
          width: '100%',
          fontWeight: 400,
          ...style
        }}
      >
        <span style={{
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          textAlign: 'left',
          fontFamily: style?.fontFamily
        }}>
          {selected?.label ?? value}
        </span>
        <ChevronDownIcon size={14} color="var(--text-muted)" />
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          className="cs-popover"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            ...(menuAlign === 'right' ? { right: 0 } : { left: 0 }),
            minWidth: '100%',
            width: 'max-content',
            maxWidth: '280px',
            maxHeight: '240px',
            overflowY: 'auto',
            padding: '4px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            zIndex: 400
          }}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className="cs-nav-item"
                style={{
                  width: '100%',
                  padding: '6px 8px',
                  fontSize: '13px',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  backgroundColor: isSelected ? 'var(--surface-hover)' : 'transparent',
                  color: isSelected ? 'var(--text)' : 'var(--text-secondary)',
                  fontWeight: isSelected ? 500 : 400,
                  fontFamily: style?.fontFamily
                }}
              >
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {opt.label}
                </span>
                {isSelected && <CheckIcon size={14} color="var(--text)" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
