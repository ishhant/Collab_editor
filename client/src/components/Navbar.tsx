import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ActiveUser } from '../pages/Room';
import type { AuthUser } from '../context/AuthContext';
import type { ConnectionQuality } from '../hooks/useVoiceChat';
import { Avatar } from './Avatar';
import { useToast } from './Toast';

interface NavbarProps {
  roomTitle?: string;
  pageLabel?: string;
  activeUsers?: ActiveUser[];
  speakingUserIds?: Record<string, boolean>;
  showRoomControls?: boolean;
  isOwner?: boolean;
  userRole?: 'editor' | 'viewer';
  permissionsLoaded?: boolean;
  isUpdatingSharing?: boolean;
  shareVisibility?: 'signed-in' | 'invited' | null;
  shareRole?: 'editor' | 'viewer' | null;
  invitedEmails?: string[];
  onlineLabel?: string;
  onUpdateSharing?: (updates: {
    shareVisibility?: 'signed-in' | 'invited';
    shareRole?: 'editor' | 'viewer';
    invitedEmails?: string[];
  }) => Promise<void>;
  onRegenerateLink?: () => Promise<void>;
  voiceJoined?: boolean;
  isMuted?: boolean;
  pttActive?: boolean;
  connectionQuality?: ConnectionQuality;
  followSpeaker?: boolean;
  onJoinVoice?: () => void;
  onLeaveVoice?: () => void;
  onToggleMute?: () => void;
  onToggleFollowSpeaker?: () => void;
  onJumpToUser?: (user: ActiveUser) => void;
  user?: AuthUser | null;
  githubConnected?: boolean;
  githubExpired?: boolean;
  githubUsername?: string;
  isAdminView?: boolean;
  onConnectGithub?: () => void;
  onDisconnectGithub?: () => void;
  onDownloadZip?: () => void;
  onOpenShortcuts?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenTour?: () => void;
  onOpenPlans?: () => void;
  onLogout?: () => void;
}

const GithubMark = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

const MicIcon = ({ muted }: { muted: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    {muted ? (
      <>
        <line x1="1" y1="1" x2="23" y2="23" />
        <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
        <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </>
    ) : (
      <>
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </>
    )}
  </svg>
);

export const Navbar = ({
  roomTitle,
  pageLabel,
  activeUsers = [],
  speakingUserIds = {},
  showRoomControls = false,
  isOwner = true,
  userRole = 'editor',
  permissionsLoaded = true,
  isUpdatingSharing = false,
  shareVisibility = null,
  shareRole = null,
  invitedEmails = [],
  onlineLabel = '',
  onUpdateSharing,
  onRegenerateLink,
  voiceJoined = false,
  isMuted = true,
  pttActive = false,
  connectionQuality = 'idle',
  followSpeaker = false,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleFollowSpeaker,
  onJumpToUser,
  user = null,
  githubConnected = false,
  githubExpired = false,
  githubUsername = '',
  isAdminView = false,
  onConnectGithub,
  onDisconnectGithub,
  onDownloadZip,
  onOpenShortcuts,
  onOpenCommandPalette,
  onOpenTour,
  onOpenPlans,
  onLogout
}: NavbarProps) => {
  const [openMenu, setOpenMenu] = useState<'share' | 'more' | 'profile' | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteEmailInput, setInviteEmailInput] = useState('');
  const [inviteError, setInviteError] = useState('');
  const navigate = useNavigate();
  const { showToast } = useToast();
  const navRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleCopyInvite = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    showToast('Invite link copied');
    setTimeout(() => setCopied(false), 2000);
  };

  const isValidInviteEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());

  const trimmedInviteInput = inviteEmailInput.trim().toLowerCase();
  const inviteValidationError = trimmedInviteInput.length === 0
    ? ''
    : !isValidInviteEmail(trimmedInviteInput)
      ? 'Enter a valid email address'
      : invitedEmails.includes(trimmedInviteInput)
        ? 'Email already invited'
        : '';

  const handleAddInviteEmail = async () => {
    const email = inviteEmailInput.trim().toLowerCase();
    if (!email || !isValidInviteEmail(email)) {
      setInviteError('Enter a valid email address');
      return;
    }
    if (invitedEmails.includes(email)) {
      setInviteError('Email already invited');
      return;
    }
    setInviteError('');
    setInviteEmailInput('');
    await onUpdateSharing?.({ invitedEmails: [...invitedEmails, email] });
  };

  const handleRemoveInviteEmail = async (email: string) => {
    await onUpdateSharing?.({ invitedEmails: invitedEmails.filter((e) => e !== email) });
  };

  const getQualityMeta = () => {
    switch (connectionQuality) {
      case 'poor':
        return { color: 'var(--danger)', label: 'Audio connection: Poor — check your network' };
      case 'fair':
        return { color: 'var(--warning)', label: 'Audio connection: Fair' };
      case 'good':
      default:
        return { color: 'var(--success)', label: 'Audio connection: Good' };
    }
  };

  const qualityMeta = getQualityMeta();

  return (
    <header
      ref={navRef}
      style={{
        height: '52px',
        minHeight: '52px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 20px',
        backgroundColor: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
        color: 'var(--text)',
        position: 'relative',
        zIndex: 50
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
        <button
          onClick={() => navigate('/')}
          className="cs-btn-ghost"
          style={{
            padding: '4px 8px 4px 4px',
            fontSize: '15px',
            fontWeight: 600,
            color: 'var(--text)',
            letterSpacing: '-0.2px',
            flexShrink: 0
          }}
        >
          <svg width="22" height="22" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="8" fill="#6366F1" />
            <path d="M21.5 11.2A6.8 6.8 0 0 0 16.3 9C12.3 9 9.5 11.9 9.5 16s2.8 7 6.8 7c2.1 0 3.9-.8 5.2-2.2" fill="none" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
          </svg>
          <span>CoSync</span>
        </button>

        {pageLabel && !showRoomControls && (
          <>
            <span style={{ color: 'var(--border-hover)', fontSize: '14px' }}>/</span>
            <span style={{ color: 'var(--text)', fontSize: '13.5px', fontWeight: 500 }}>
              {pageLabel}
            </span>
          </>
        )}

        {showRoomControls && (
          <>
            <span style={{ color: 'var(--border-hover)', fontSize: '14px' }}>/</span>
            <button
              onClick={() => navigate('/')}
              className="cs-btn-ghost cs-hide-mobile"
              style={{ padding: '4px 8px', fontSize: '13px', flexShrink: 0 }}
            >
              Workspaces
            </button>
            <span className="cs-hide-mobile" style={{ color: 'var(--border-hover)', fontSize: '14px' }}>/</span>
            <span
              title={roomTitle || 'Workspace'}
              style={{
                color: 'var(--text)',
                fontSize: '13.5px',
                fontWeight: 500,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
            >
              {roomTitle || 'Workspace'}
            </span>
            {isAdminView ? (
              <span style={{
                fontSize: '11px',
                fontWeight: 600,
                color: '#C7D2FE',
                backgroundColor: 'var(--accent-soft)',
                border: '1px solid rgba(99, 102, 241, 0.38)',
                padding: '2px 8px',
                borderRadius: '999px',
                flexShrink: 0
              }}>
                Admin view (read-only)
              </span>
            ) : userRole === 'viewer' ? (
              <span style={{
                fontSize: '11px',
                fontWeight: 600,
                color: 'var(--warning)',
                backgroundColor: 'var(--warning-soft)',
                border: '1px solid rgba(251, 191, 36, 0.35)',
                padding: '2px 8px',
                borderRadius: '999px',
                flexShrink: 0
              }}>
                View-only
              </span>
            ) : null}
          </>
        )}
      </div>

      {showRoomControls && (
        <div
          className="cs-hide-mobile"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '4px 10px',
            borderRadius: '999px',
            backgroundColor: 'var(--bg)',
            border: '1px solid var(--border)',
            fontSize: '12px',
            color: 'var(--muted)'
          }}
        >
          <span style={{
            width: '7px',
            height: '7px',
            borderRadius: '50%',
            backgroundColor: activeUsers.length > 0 ? 'var(--success)' : 'var(--warning)'
          }} />
          <span>{onlineLabel || `${activeUsers.length} online`}</span>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        {showRoomControls && activeUsers.length > 0 && (
          <div aria-label={onlineLabel || `${activeUsers.length} online`} style={{ display: 'flex', alignItems: 'center', marginRight: '4px' }}>
            {activeUsers.slice(0, 4).map((activeUser, index) => {
              const speaking = Boolean(speakingUserIds[activeUser.id]);
              const locationText = activeUser.activeFile
                ? `${activeUser.activeFile}${activeUser.activeLine ? `:${activeUser.activeLine}` : ''}`
                : '';
              const tooltip = speaking
                ? `${activeUser.name} — speaking${locationText ? ` in ${locationText}` : ''} (click to jump)`
                : `${activeUser.name}${locationText ? ` — ${locationText}` : ' — online'} (click to jump)`;

              return (
                <button
                  key={activeUser.id}
                  onClick={() => onJumpToUser?.(activeUser)}
                  title={tooltip}
                  style={{
                    marginLeft: index > 0 ? '-6px' : '0',
                    zIndex: speaking ? 20 : activeUsers.length - index,
                    padding: 0,
                    border: 'none',
                    background: 'transparent',
                    cursor: activeUser.activeFileId ? 'pointer' : 'default',
                    borderRadius: '50%'
                  }}
                >
                  <Avatar
                    name={activeUser.name}
                    picture={activeUser.picture}
                    size={28}
                    ringColor={activeUser.color}
                    showStatusDot={true}
                    isSpeaking={speaking}
                    title={tooltip}
                  />
                </button>
              );
            })}
            {activeUsers.length > 4 && (
              <span style={{
                marginLeft: '6px',
                fontSize: '12px',
                color: 'var(--muted)',
                fontWeight: 500
              }}>
                +{activeUsers.length - 4}
              </span>
            )}
          </div>
        )}

        {showRoomControls && onJoinVoice && (
          <div data-tour="tour-voice" style={{ display: 'inline-flex', alignItems: 'center' }}>
            {!voiceJoined ? (
              <button
                onClick={onJoinVoice}
                title="Join voice chat (starts muted)"
                className="cs-btn-secondary"
                style={{ height: '32px', padding: '0 11px', fontSize: '12.5px' }}
              >
                <MicIcon muted={true} />
                <span className="cs-hide-mobile">Voice</span>
              </button>
            ) : (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                backgroundColor: 'var(--raised)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                height: '32px',
                padding: '0 4px',
                gap: '4px'
              }}>
                <span
                  title={qualityMeta.label}
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: qualityMeta.color,
                    marginLeft: '6px',
                    marginRight: '2px',
                    flexShrink: 0
                  }}
                />

                <button
                  onClick={onToggleMute}
                  title="Toggle mute · Hold Space (outside editor) or Alt+Space anywhere for Push-to-Talk"
                  style={{
                    height: '24px',
                    padding: '0 8px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    fontSize: '12px',
                    fontWeight: 500,
                    backgroundColor: !isMuted ? 'var(--success-soft)' : 'transparent',
                    color: !isMuted ? 'var(--success)' : 'var(--muted)'
                  }}
                >
                  <MicIcon muted={isMuted} />
                  <span>{pttActive ? 'PTT' : (isMuted ? 'Muted' : 'Live')}</span>
                </button>

                {onToggleFollowSpeaker && (
                  <button
                    onClick={onToggleFollowSpeaker}
                    title="Auto-jump to whichever collaborator is speaking"
                    style={{
                      height: '24px',
                      padding: '0 8px',
                      borderRadius: '4px',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '11.5px',
                      fontWeight: 500,
                      backgroundColor: followSpeaker ? 'var(--accent-soft)' : 'transparent',
                      color: followSpeaker ? 'var(--text)' : 'var(--muted)'
                    }}
                  >
                    Follow
                  </button>
                )}

                {onLeaveVoice && (
                  <button
                    onClick={onLeaveVoice}
                    title="Leave voice chat"
                    className="cs-btn-ghost cs-btn-danger"
                    style={{ width: '24px', height: '24px', padding: 0, fontSize: '14px' }}
                  >
                    ×
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {showRoomControls && (
          <div data-tour="tour-share" style={{ position: 'relative' }}>
            <button
              onClick={() => setOpenMenu(prev => (prev === 'share' ? null : 'share'))}
              className="cs-btn-primary"
              style={{ height: '32px', padding: '0 14px', fontSize: '12.5px' }}
            >
              Share
            </button>

            {openMenu === 'share' && (
              <div
                className="cs-popover"
                style={{
                  position: 'absolute',
                  top: '40px',
                  right: 0,
                  width: '350px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                  zIndex: 200
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>
                      Share workspace
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                      Manage link access and active collaborators.
                    </div>
                  </div>
                  {isOwner && onRegenerateLink && (
                    <button
                      disabled={!permissionsLoaded || isUpdatingSharing}
                      onClick={async () => {
                        await onRegenerateLink();
                        setOpenMenu(null);
                      }}
                      title="Invalidate old links and generate a new invite URL"
                      className="cs-btn-ghost"
                      style={{ height: '26px', padding: '0 8px', fontSize: '11.5px', color: 'var(--accent)' }}
                    >
                      Regenerate
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    readOnly
                    value={window.location.href}
                    className="cs-input"
                    style={{ flex: 1, height: '34px', padding: '0 10px', fontSize: '12px', fontFamily: 'monospace' }}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                  />
                  <button
                    onClick={handleCopyInvite}
                    className="cs-btn-primary"
                    style={{ height: '34px', minWidth: '88px', padding: '0 12px', fontSize: '12px' }}
                  >
                    {copied ? 'Copied' : 'Copy link'}
                  </button>
                </div>

                {!permissionsLoaded || !shareVisibility || !shareRole ? (
                  <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: 'var(--muted)' }}>
                    <span className="cs-spinner" />
                    <span>Loading permissions…</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                      <span style={{ fontSize: '12.5px', color: 'var(--muted)' }}>Link access</span>
                      <select
                        aria-label="Link access"
                        disabled={!isOwner || !permissionsLoaded || isUpdatingSharing}
                        value={shareVisibility}
                        onChange={(e) => onUpdateSharing?.({ shareVisibility: e.target.value as 'signed-in' | 'invited' })}
                        className="cs-select"
                        style={{ height: '32px', fontSize: '12px', backgroundColor: 'var(--raised)' }}
                      >
                        <option value="signed-in">Anyone with the link</option>
                        <option value="invited">Invited only</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                      <span style={{ fontSize: '12.5px', color: 'var(--muted)' }}>Permission</span>
                      <select
                        aria-label="Permission"
                        disabled={!isOwner || !permissionsLoaded || isUpdatingSharing}
                        value={shareRole}
                        onChange={(e) => onUpdateSharing?.({ shareRole: e.target.value as 'editor' | 'viewer' })}
                        className="cs-select"
                        style={{ height: '32px', fontSize: '12px', backgroundColor: 'var(--raised)' }}
                      >
                        <option value="editor">Can edit</option>
                        <option value="viewer">Can view</option>
                      </select>
                    </div>

                    <div style={{
                      fontSize: '12px',
                      color: 'var(--muted)',
                      backgroundColor: 'var(--bg)',
                      border: '1px solid var(--border)',
                      borderRadius: '6px',
                      padding: '6px 10px'
                    }}>
                      {shareVisibility === 'signed-in'
                        ? (shareRole === 'editor' ? 'Anyone with the link can edit.' : 'Anyone with the link can view.')
                        : (shareRole === 'editor' ? 'Only invited accounts can edit.' : 'Only invited accounts can view.')}
                    </div>
                  </div>
                )}

                {permissionsLoaded && isOwner && shareVisibility === 'invited' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="email"
                        placeholder="Invite by email..."
                        value={inviteEmailInput}
                        disabled={isUpdatingSharing}
                        onChange={(e) => {
                          setInviteEmailInput(e.target.value);
                          setInviteError('');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && trimmedInviteInput && !inviteValidationError) {
                            handleAddInviteEmail();
                          }
                        }}
                        className="cs-input"
                        style={{
                          flex: 1,
                          height: '32px',
                          padding: '0 10px',
                          fontSize: '12px',
                          borderColor: (inviteValidationError || inviteError) ? 'var(--danger)' : undefined
                        }}
                      />
                      <button
                        onClick={handleAddInviteEmail}
                        disabled={!trimmedInviteInput || Boolean(inviteValidationError) || isUpdatingSharing}
                        className="cs-btn-secondary"
                        style={{ height: '32px', padding: '0 12px', fontSize: '12px' }}
                      >
                        Invite
                      </button>
                    </div>
                    {(inviteValidationError || inviteError) && (
                      <div style={{ fontSize: '11.5px', color: 'var(--danger)' }}>{inviteValidationError || inviteError}</div>
                    )}
                    {invitedEmails.length > 0 && (
                      <div style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        maxHeight: '104px',
                        overflowY: invitedEmails.length > 3 ? 'auto' : 'visible',
                        paddingRight: invitedEmails.length > 3 ? '4px' : '0'
                      }}>
                        {invitedEmails.map((email) => (
                          <div key={email} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text)', backgroundColor: 'var(--bg)', padding: '4px 8px', borderRadius: '4px' }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{email}</span>
                            <button
                              onClick={() => handleRemoveInviteEmail(email)}
                              title="Revoke access"
                              className="cs-btn-ghost cs-btn-danger"
                              style={{ padding: '0 6px', fontSize: '13px', height: '20px' }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeUsers.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
                      Active now ({activeUsers.length})
                    </div>
                    <div style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      maxHeight: '148px',
                      overflowY: activeUsers.length > 4 ? 'auto' : 'visible',
                      padding: '2px 0',
                      paddingRight: activeUsers.length > 4 ? '6px' : '0'
                    }}>
                      {activeUsers.map((u) => (
                        <div key={u.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <Avatar name={u.name} picture={u.picture} size={24} showStatusDot={true} isSpeaking={Boolean(speakingUserIds[u.id])} />
                            <span style={{ fontSize: '12.5px', color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {u.name}
                            </span>
                          </div>
                          {u.activeFile && (
                            <span
                              title={`${u.activeFile}${u.activeLine ? `:${u.activeLine}` : ''}`}
                              style={{
                                fontSize: '11px',
                                color: 'var(--muted)',
                                fontFamily: 'monospace',
                                flexShrink: 0,
                                maxWidth: '120px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                              }}
                            >
                              {u.activeFile}{u.activeLine ? `:${u.activeLine}` : ''}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {showRoomControls && (
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setOpenMenu(prev => (prev === 'more' ? null : 'more'))}
              title="More workspace actions"
              className="cs-btn-secondary"
              style={{ width: '32px', height: '32px', padding: 0, fontSize: '15px' }}
            >
              ⋯
            </button>

            {openMenu === 'more' && (
              <div
                className="cs-popover"
                style={{
                  position: 'absolute',
                  top: '40px',
                  right: 0,
                  width: '210px',
                  padding: '6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                  zIndex: 200
                }}
              >
                {onOpenCommandPalette && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenCommandPalette();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <span>Command Palette</span>
                    <span style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace' }}>Ctrl+K</span>
                  </button>
                )}
                {onDownloadZip && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onDownloadZip();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <span>Export ZIP</span>
                  </button>
                )}
                {onOpenShortcuts && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenShortcuts();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <span>Keyboard Shortcuts</span>
                    <span style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace' }}>?</span>
                  </button>
                )}
                {onOpenTour && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenTour();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left' }}
                  >
                    Workspace Tour
                  </button>
                )}
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    navigate('/');
                  }}
                  className="cs-nav-item"
                  style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left' }}
                >
                  All Workspaces
                </button>
              </div>
            )}
          </div>
        )}

        {user && (
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setOpenMenu(prev => (prev === 'profile' ? null : 'profile'))}
              title="Account menu"
              className="cs-btn-secondary"
              style={{
                height: '32px',
                padding: '0 10px 0 4px',
                borderRadius: '999px',
                gap: '8px'
              }}
            >
              <Avatar name={user.name} picture={user.picture} size={24} />
              <span className="cs-hide-mobile" style={{ fontSize: '12.5px', fontWeight: 500 }}>
                {user.name}
              </span>
              {user.isAdmin && (
                <span className="cs-hide-mobile" style={{
                  fontSize: '10px',
                  fontWeight: 600,
                  color: '#C7D2FE',
                  backgroundColor: 'rgba(99, 102, 241, 0.2)',
                  border: '1px solid rgba(99, 102, 241, 0.4)',
                  padding: '1px 6px',
                  borderRadius: '999px'
                }}>
                  Admin
                </span>
              )}
              <span style={{ fontSize: '10px', color: 'var(--muted)' }}>▾</span>
            </button>

            {openMenu === 'profile' && (
              <div
                className="cs-popover"
                style={{
                  position: 'absolute',
                  top: '40px',
                  right: 0,
                  width: '250px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  zIndex: 200
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingBottom: '10px', borderBottom: '1px solid var(--border)' }}>
                  <Avatar name={user.name} picture={user.picture} size={32} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {user.name}
                      </span>
                      {user.isAdmin && (
                        <span style={{
                          fontSize: '10px',
                          fontWeight: 600,
                          color: '#C7D2FE',
                          backgroundColor: 'rgba(99, 102, 241, 0.2)',
                          padding: '1px 6px',
                          borderRadius: '999px',
                          flexShrink: 0
                        }}>
                          Admin
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {user.email}
                    </div>
                  </div>
                </div>

                {user.isAdmin && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      navigate(pageLabel === 'Admin Console' ? '/' : '/admin');
                    }}
                    className="cs-nav-item"
                    style={{
                      width: '100%',
                      padding: '7px 8px',
                      fontSize: '13px',
                      textAlign: 'left',
                      color: '#C7D2FE',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <span>{pageLabel === 'Admin Console' ? 'Workspaces' : 'Admin Console'}</span>
                    <span style={{ fontSize: '11px', color: 'var(--muted)' }}>→</span>
                  </button>
                )}

                {(onConnectGithub || onDisconnectGithub) && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', paddingBottom: '10px', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--text)', minWidth: 0 }}>
                      <GithubMark />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {githubExpired
                          ? `@${githubUsername || 'GitHub'} (expired)`
                          : githubConnected
                            ? `@${githubUsername}`
                            : 'GitHub not linked'}
                      </span>
                    </div>
                    {githubExpired && onConnectGithub ? (
                      <button
                        onClick={() => {
                          setOpenMenu(null);
                          onConnectGithub();
                        }}
                        className="cs-btn-primary"
                        style={{ height: '26px', padding: '0 8px', fontSize: '11.5px', flexShrink: 0 }}
                      >
                        Reconnect
                      </button>
                    ) : githubConnected && onDisconnectGithub ? (
                      <button
                        onClick={() => {
                          setOpenMenu(null);
                          onDisconnectGithub();
                        }}
                        className="cs-btn-danger-outline"
                        style={{ height: '26px', padding: '0 8px', fontSize: '11.5px', flexShrink: 0 }}
                      >
                        Disconnect
                      </button>
                    ) : onConnectGithub ? (
                      <button
                        onClick={() => {
                          setOpenMenu(null);
                          onConnectGithub();
                        }}
                        className="cs-btn-secondary"
                        style={{ height: '26px', padding: '0 8px', fontSize: '11.5px', flexShrink: 0 }}
                      >
                        Connect
                      </button>
                    ) : null}
                  </div>
                )}

                {onOpenPlans && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenPlans();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', color: 'var(--text)' }}
                  >
                    Plans & limits
                  </button>
                )}

                {onOpenTour && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenTour();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', color: 'var(--text)' }}
                  >
                    Quick tour
                  </button>
                )}

                {onLogout && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onLogout();
                    }}
                    className="cs-nav-item cs-btn-danger"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', color: 'var(--muted)' }}
                  >
                    Sign out
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
