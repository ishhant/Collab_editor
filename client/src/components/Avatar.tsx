import { useState } from 'react';

interface AvatarProps {
  name: string;
  picture?: string;
  size?: number;
  ringColor?: string;
  showStatusDot?: boolean;
  isSpeaking?: boolean;
  title?: string;
}

export const Avatar = ({
  name,
  picture,
  size = 28,
  ringColor,
  showStatusDot = false,
  isSpeaking = false,
  title
}: AvatarProps) => {
  const [imgFailed, setImgFailed] = useState(false);

  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';

  const useImage = Boolean(picture) && !imgFailed;

  return (
    <div
      title={title || name}
      className={isSpeaking ? 'cs-avatar-speaking' : undefined}
      style={{
        position: 'relative',
        width: `${size}px`,
        height: `${size}px`,
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}
    >
      {useImage ? (
        <img
          src={picture}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: '50%',
            objectFit: 'cover',
            border: isSpeaking ? '2px solid var(--success)' : (ringColor ? `2px solid ${ringColor}` : '1px solid var(--border)'),
            backgroundColor: 'var(--accent)'
          }}
        />
      ) : (
        <div style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '50%',
          backgroundColor: 'var(--accent)',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: `${Math.max(10, Math.round(size * 0.38))}px`,
          fontWeight: 600,
          border: isSpeaking ? '2px solid var(--success)' : (ringColor ? `2px solid ${ringColor}` : '1px solid var(--border)'),
          letterSpacing: '0.3px',
          userSelect: 'none'
        }}>
          {initials}
        </div>
      )}

      {showStatusDot && (
        <span style={{
          position: 'absolute',
          right: '-1px',
          bottom: '-1px',
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          backgroundColor: 'var(--success)',
          border: '2px solid var(--surface)'
        }} />
      )}
    </div>
  );
};
