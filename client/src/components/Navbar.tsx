import { useState, useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ActiveUser } from '../pages/Room';
import type { AuthUser } from '../context/AuthContext';
import type { ConnectionQuality } from '../hooks/useVoiceChat';
import { Avatar } from './Avatar';
import { CustomSelect } from './CustomSelect';
import { ThemeModeToggle } from './ThemeModeToggle';
import { useToast } from './Toast';
import { formatCompactTime } from '../utils/format';
import {
  BrandMark,
  PlusIcon,
  SearchIcon,
  MicIcon,
  MoreHorizontalIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  CheckIcon,
  CommandIcon,
  DownloadIcon,
  KeyboardIcon,
  CompassIcon,
  FolderIcon,
  SettingsIcon,
  ShieldIcon,
  ArrowRightIcon,
  GitBranchIcon,
  LayersIcon,
  LogOutIcon
} from './Icons';

export interface SwitcherWorkspaceItem {
  roomId: string;
  name: string;
  shareCode?: string;
  languageColor?: string;
  updatedAt?: string;
}

interface NavbarProps {
  roomTitle?: string;
  pageLabel?: string;
  shareCode?: string;
  selfId?: string;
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
  currentRoomId?: string;
  switcherWorkspaces?: SwitcherWorkspaceItem[];
  onSelectWorkspace?: (ws: SwitcherWorkspaceItem) => void;
  onCreateWorkspace?: () => void;
  onLogoClick?: () => void;
  containerMaxWidth?: string;
  planLabel?: string;
  storageSummary?: string;
  storageWarningPercent?: number | null;
  centerSearch?: {
    value: string;
    onChange: (value: string) => void;
    inputRef?: RefObject<HTMLInputElement | null>;
    placeholder?: string;
  };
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
  onOpenSettings?: () => void;
  onLogout?: () => void;
}

export const Navbar = ({
  roomTitle,
  pageLabel,
  shareCode,
  selfId = '',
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
  currentRoomId = '',
  switcherWorkspaces = [],
  onSelectWorkspace,
  onCreateWorkspace,
  onLogoClick,
  containerMaxWidth,
  planLabel = '',
  storageSummary = '',
  storageWarningPercent = null,
  centerSearch,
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
  onOpenSettings,
  onLogout
}: NavbarProps) => {
  const [openMenu, setOpenMenu] = useState<'share' | 'more' | 'profile' | 'switcher' | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteEmailInput, setInviteEmailInput] = useState('');
  const [inviteError, setInviteError] = useState('');
  const navigate = useNavigate();
  const { showToast } = useToast();
  const navRef = useRef<HTMLDivElement | null>(null);
  const internalSearchRef = useRef<HTMLInputElement | null>(null);
  const resolvedSearchRef = centerSearch?.inputRef || internalSearchRef;

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        if (document.activeElement === resolvedSearchRef.current) {
          resolvedSearchRef.current?.blur();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && centerSearch && !showRoomControls) {
        e.preventDefault();
        resolvedSearchRef.current?.focus();
        resolvedSearchRef.current?.select();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [centerSearch, showRoomControls, resolvedSearchRef]);

  const inviteUrl = shareCode ? `${window.location.origin}/join/${shareCode}` : window.location.href;

  const handleCopyInvite = () => {
    navigator.clipboard.writeText(inviteUrl);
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
        return { color: 'var(--danger-dot)', label: 'Audio connection: Poor — check your network' };
      case 'fair':
        return { color: 'var(--warning-dot)', label: 'Audio connection: Fair' };
      case 'good':
      default:
        return { color: 'var(--success-dot)', label: 'Audio connection: Good' };
    }
  };

  const qualityMeta = getQualityMeta();

  return (
    <header
      ref={navRef}
      style={{
        height: '56px',
        minHeight: '56px',
        display: 'flex',
        alignItems: 'center',
        backgroundColor: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
        color: 'var(--text)',
        position: 'relative',
        zIndex: 50
      }}
    >
      <div style={{
        width: '100%',
        maxWidth: containerMaxWidth || 'none',
        margin: containerMaxWidth ? '0 auto' : undefined,
        padding: containerMaxWidth ? '0 24px' : '0 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px'
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        {showRoomControls ? (
          <>
            <button
              type="button"
              onClick={() => navigate('/')}
              title="Back to workspaces"
              aria-label="Back to workspaces"
              className="cs-btn-ghost"
              style={{
                padding: '2px',
                borderRadius: '6px',
                flexShrink: 0
              }}
            >
              <BrandMark size={28} />
            </button>

            <div style={{ position: 'relative', minWidth: 0 }}>
              <button
                type="button"
                aria-expanded={openMenu === 'switcher'}
                aria-haspopup="menu"
                onClick={() => setOpenMenu((prev) => (prev === 'switcher' ? null : 'switcher'))}
                className="cs-btn-ghost"
                style={{
                  height: '36px',
                  padding: '0 8px',
                  gap: '6px',
                  color: 'var(--text)',
                  fontSize: '14px',
                  fontWeight: 600,
                  maxWidth: '280px'
                }}
              >
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {roomTitle || 'Workspace'}
                </span>
                <ChevronDownIcon size={14} color="var(--text-secondary)" />
              </button>

              {openMenu === 'switcher' && (
                <div
                  role="menu"
                  className="cs-popover"
                  style={{
                    position: 'absolute',
                    top: '38px',
                    left: 0,
                    width: '280px',
                    padding: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                    zIndex: 250
                  }}
                >
                  <div style={{ padding: '4px 8px 6px', fontSize: '11px', fontWeight: 600, letterSpacing: '0.04em', color: 'var(--text-secondary)' }}>
                    RECENT WORKSPACES
                  </div>
                  {switcherWorkspaces.length === 0 ? (
                    <div style={{ padding: '8px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                      No other workspaces yet
                    </div>
                  ) : (
                    <div style={{ maxHeight: '240px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      {switcherWorkspaces.slice(0, 8).map((item) => {
                        const isCurrent = item.roomId === currentRoomId;
                        return (
                          <button
                            key={item.roomId}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenu(null);
                              if (isCurrent) return;
                              if (onSelectWorkspace) {
                                onSelectWorkspace(item);
                              } else {
                                navigate(`/workspace/${item.roomId}`, { state: { roomName: item.name, shareCode: item.shareCode } });
                              }
                            }}
                            className="cs-nav-item"
                            style={{
                              width: '100%',
                              padding: '7px 8px',
                              fontSize: '13px',
                              textAlign: 'left',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              backgroundColor: isCurrent ? 'var(--surface-hover)' : 'transparent',
                              color: isCurrent ? 'var(--text)' : 'var(--text-secondary)',
                              fontWeight: isCurrent ? 500 : 400
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                              <span
                                style={{
                                  width: '7px',
                                  height: '7px',
                                  borderRadius: '50%',
                                  backgroundColor: item.languageColor || '#71717A',
                                  flexShrink: 0
                                }}
                              />
                              <span style={{ color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {item.name}
                              </span>
                            </span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                              {item.updatedAt && (
                                <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                                  {formatCompactTime(item.updatedAt)}
                                </span>
                              )}
                              {isCurrent && <CheckIcon size={13} color="var(--text)" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      navigate('/');
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text)' }}
                  >
                    <FolderIcon size={14} color="var(--text-secondary)" />
                    <span>All workspaces</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      if (onCreateWorkspace) {
                        onCreateWorkspace();
                      } else {
                        navigate('/?action=new');
                      }
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text)' }}
                  >
                    <PlusIcon size={14} color="var(--text-secondary)" />
                    <span>New workspace</span>
                  </button>
                </div>
              )}
            </div>

            {isAdminView ? (
              <span className="cs-pill" style={{ flexShrink: 0 }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--accent)' }} />
                Admin view (read-only)
              </span>
            ) : userRole === 'viewer' ? (
              <span className="cs-pill" style={{ flexShrink: 0 }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--warning-dot)' }} />
                View-only
              </span>
            ) : null}
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                if (onLogoClick) {
                  onLogoClick();
                } else {
                  navigate('/');
                }
              }}
              className="cs-btn-ghost"
              style={{
                padding: '2px 8px 2px 2px',
                gap: '9px',
                fontSize: '15px',
                fontWeight: 600,
                color: 'var(--text)',
                letterSpacing: '-0.2px',
                flexShrink: 0
              }}
            >
              <BrandMark size={28} />
              <span>CoSync</span>
            </button>

            {pageLabel === 'Admin Console' && (
              <>
                <span style={{ color: 'var(--border-strong)', fontSize: '14px' }}>/</span>
                <span style={{ color: 'var(--text)', fontSize: '13.5px', fontWeight: 500 }}>
                  {pageLabel}
                </span>
              </>
            )}
          </>
        )}
      </div>

      {!showRoomControls && centerSearch && (
        <div
          className="cs-hide-mobile"
          style={{
            position: 'relative',
            flex: '0 1 320px',
            width: '320px',
            maxWidth: '100%'
          }}
        >
          <SearchIcon
            size={14}
            color="var(--text-secondary)"
            style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          />
          <input
            ref={resolvedSearchRef}
            type="text"
            placeholder={centerSearch.placeholder || 'Search workspaces...'}
            value={centerSearch.value}
            onChange={(e) => centerSearch.onChange(e.target.value)}
            className="cs-input"
            style={{
              width: '100%',
              height: '36px',
              padding: centerSearch.value ? '0 28px 0 30px' : '0 56px 0 30px',
              fontSize: '13px',
              backgroundColor: 'var(--bg)'
            }}
          />
          {centerSearch.value ? (
            <button
              type="button"
              onClick={() => centerSearch.onChange('')}
              aria-label="Clear search"
              className="cs-btn-ghost"
              style={{
                position: 'absolute',
                right: '4px',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '24px',
                height: '24px',
                padding: 0
              }}
            >
              <CloseIcon size={12} />
            </button>
          ) : (
            <kbd
              style={{
                position: 'absolute',
                right: '8px',
                top: '50%',
                transform: 'translateY(-50%)',
                fontSize: '11px',
                fontFamily: 'inherit',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: '4px',
                padding: '1px 5px',
                pointerEvents: 'none'
              }}
            >
              Ctrl K
            </kbd>
          )}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        {typeof storageWarningPercent === 'number' && storageWarningPercent > 70 && (
          <button
            type="button"
            onClick={() => onOpenPlans?.()}
            className="cs-pill"
            style={{
              cursor: onOpenPlans ? 'pointer' : 'default',
              borderColor: 'var(--warning-border)',
              backgroundColor: 'var(--warning-bg)',
              color: 'var(--warning-text)',
              fontSize: '12px',
              fontWeight: 500
            }}
          >
            Storage {Math.round(storageWarningPercent)}% full
          </button>
        )}
        {showRoomControls && onJoinVoice && (
          <div data-tour="tour-voice" style={{ display: 'inline-flex', alignItems: 'center' }}>
            {!voiceJoined ? (
              <button
                onClick={onJoinVoice}
                title="Join voice chat (starts muted)"
                className="cs-btn-secondary"
                style={{ height: '36px', padding: '0 12px', fontSize: '13px' }}
              >
                <MicIcon size={15} muted={false} />
                <span className="cs-hide-mobile">Join voice</span>
              </button>
            ) : (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                backgroundColor: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                height: '36px',
                padding: '0 4px',
                gap: '4px'
              }}>
                <span
                  title={qualityMeta.label}
                  style={{
                    width: '7px',
                    height: '7px',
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
                    backgroundColor: !isMuted ? 'var(--success-bg)' : 'transparent',
                    color: !isMuted ? 'var(--success-text)' : 'var(--text-secondary)'
                  }}
                >
                  <MicIcon size={14} muted={isMuted} />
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
                      fontSize: '12px',
                      fontWeight: 500,
                      backgroundColor: followSpeaker ? 'var(--accent-soft)' : 'transparent',
                      color: followSpeaker ? 'var(--accent)' : 'var(--text-secondary)'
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
                    style={{ width: '24px', height: '24px', padding: 0 }}
                  >
                    <CloseIcon size={14} />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {showRoomControls && activeUsers.length > 0 && (
          <div aria-label={onlineLabel || `${activeUsers.length} online`} style={{ display: 'flex', alignItems: 'center', marginRight: '2px' }}>
            {activeUsers.slice(0, 4).map((activeUser, index) => {
              const speaking = Boolean(speakingUserIds[activeUser.id]);
              const isSelf = Boolean(selfId && activeUser.id === selfId);
              const locationText = activeUser.activeFile
                ? `${activeUser.activeFile}${activeUser.activeLine ? `:${activeUser.activeLine}` : ''}`
                : '';
              const tooltip = `${activeUser.name}${isSelf ? ' (you)' : ''}${speaking ? ' — speaking' : ''}${locationText ? ` · ${locationText}` : ''}${!isSelf && activeUser.activeFileId ? ' (click to jump)' : ''}`;

              return (
                <button
                  key={activeUser.id}
                  onClick={() => !isSelf && onJumpToUser?.(activeUser)}
                  title={tooltip}
                  style={{
                    marginLeft: index > 0 ? '-6px' : '0',
                    zIndex: speaking ? 20 : activeUsers.length - index,
                    padding: 0,
                    border: 'none',
                    background: 'transparent',
                    cursor: !isSelf && activeUser.activeFileId ? 'pointer' : 'default',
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
                color: 'var(--text-secondary)',
                fontWeight: 500
              }}>
                +{activeUsers.length - 4}
              </span>
            )}
          </div>
        )}

        {showRoomControls && (
          <div data-tour="tour-share" style={{ position: 'relative' }}>
            <button
              onClick={() => setOpenMenu(prev => (prev === 'share' ? null : 'share'))}
              className="cs-btn-primary"
              style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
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
                  width: '360px',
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
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Manage link access and active collaborators.
                    </div>
                  </div>
                  {isOwner && onRegenerateLink && (
                    <button
                      disabled={!permissionsLoaded || isUpdatingSharing}
                      onClick={async () => {
                        await onRegenerateLink();
                      }}
                      title="Revoke old invite links and issue a new short link"
                      className="cs-btn-ghost"
                      style={{ height: '26px', padding: '0 8px', fontSize: '12px', color: 'var(--accent)' }}
                    >
                      Reset link
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    readOnly
                    value={inviteUrl}
                    className="cs-input"
                    style={{ flex: 1, height: '34px', padding: '0 10px', fontSize: '12px', fontFamily: 'monospace' }}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                  />
                  <button
                    onClick={handleCopyInvite}
                    className="cs-btn-primary"
                    style={{ height: '34px', minWidth: '94px', padding: '0 12px', fontSize: '12px' }}
                  >
                    {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                    <span>{copied ? 'Copied' : 'Copy link'}</span>
                  </button>
                </div>

                {!permissionsLoaded || !shareVisibility || !shareRole ? (
                  <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                    <span className="cs-spinner" />
                    <span>Loading permissions...</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                      <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>Link access</span>
                      <CustomSelect
                        ariaLabel="Link access"
                        disabled={!isOwner || !permissionsLoaded || isUpdatingSharing}
                        value={shareVisibility}
                        onChange={(val) => onUpdateSharing?.({ shareVisibility: val as 'signed-in' | 'invited' })}
                        menuAlign="right"
                        style={{ height: '32px', fontSize: '12.5px', width: '176px' }}
                        options={[
                          { value: 'invited', label: 'Invited only' },
                          { value: 'signed-in', label: 'Anyone with the link' }
                        ]}
                      />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                      <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>Permission</span>
                      <CustomSelect
                        ariaLabel="Permission"
                        disabled={!isOwner || !permissionsLoaded || isUpdatingSharing}
                        value={shareRole}
                        onChange={(val) => onUpdateSharing?.({ shareRole: val as 'editor' | 'viewer' })}
                        menuAlign="right"
                        style={{ height: '32px', fontSize: '12.5px', width: '176px' }}
                        options={[
                          { value: 'viewer', label: 'Can view' },
                          { value: 'editor', label: 'Can edit' }
                        ]}
                      />
                    </div>

                    <div style={{
                      fontSize: '12px',
                      color: 'var(--text-secondary)',
                      backgroundColor: 'var(--surface-muted)',
                      border: '1px solid var(--border)',
                      borderRadius: '6px',
                      padding: '6px 10px'
                    }}>
                      {shareVisibility === 'signed-in'
                        ? (shareRole === 'editor' ? 'Anyone signed in with the link can edit.' : 'Anyone signed in with the link can view.')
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
                          borderColor: (inviteValidationError || inviteError) ? 'var(--danger-dot)' : undefined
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
                      <div style={{ fontSize: '12px', color: 'var(--danger-text)' }}>{inviteValidationError || inviteError}</div>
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
                          <div key={email} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text)', backgroundColor: 'var(--surface-muted)', padding: '4px 8px', borderRadius: '6px' }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{email}</span>
                            <button
                              onClick={() => handleRemoveInviteEmail(email)}
                              title="Revoke access"
                              className="cs-btn-ghost cs-btn-danger"
                              style={{ padding: '0 4px', height: '20px' }}
                            >
                              <CloseIcon size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeUsers.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '10px', borderTop: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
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
                                fontSize: '12px',
                                color: 'var(--text-muted)',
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
              style={{ width: '36px', height: '36px', padding: 0 }}
            >
              <MoreHorizontalIcon size={16} />
            </button>

            {openMenu === 'more' && (
              <div
                className="cs-popover"
                style={{
                  position: 'absolute',
                  top: '40px',
                  right: 0,
                  width: '220px',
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
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <CommandIcon size={15} color="var(--text-muted)" />
                      <span>Command Palette</span>
                    </span>
                    <span className="cs-kbd">Ctrl+K</span>
                  </button>
                )}
                {onDownloadZip && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onDownloadZip();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <DownloadIcon size={15} color="var(--text-muted)" />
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
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <KeyboardIcon size={15} color="var(--text-muted)" />
                      <span>Keyboard Shortcuts</span>
                    </span>
                    <span className="cs-kbd">?</span>
                  </button>
                )}
                {onOpenTour && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenTour();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <CompassIcon size={15} color="var(--text-muted)" />
                    <span>Workspace Tour</span>
                  </button>
                )}
                <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    navigate('/');
                  }}
                  className="cs-nav-item"
                  style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                >
                  <FolderIcon size={15} color="var(--text-muted)" />
                  <span>All Workspaces</span>
                </button>
              </div>
            )}
          </div>
        )}

        {user && (
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => setOpenMenu(prev => (prev === 'profile' ? null : 'profile'))}
              title={user.name}
              aria-label="Account menu"
              className="cs-btn-secondary"
              style={{
                height: '36px',
                padding: '0 9px 0 4px',
                borderRadius: '999px',
                gap: '6px'
              }}
            >
              <Avatar name={user.name} picture={user.picture} size={24} />
              {user.isAdmin && pageLabel === 'Admin Console' && (
                <span className="cs-pill cs-hide-mobile" style={{ padding: '1px 7px' }}>
                  <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: 'var(--text)' }} />
                  Admin
                </span>
              )}
              <ChevronDownIcon size={13} color="var(--text-secondary)" />
            </button>

            {openMenu === 'profile' && (
              <div
                className="cs-popover"
                style={{
                  position: 'absolute',
                  top: '40px',
                  right: 0,
                  width: '272px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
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
                      {planLabel && (
                        <span className="cs-pill" style={{ padding: '1px 6px', fontSize: '11px', flexShrink: 0 }}>
                          {planLabel}
                        </span>
                      )}
                      {user.isAdmin && pageLabel === 'Admin Console' && (
                        <span className="cs-pill" style={{ padding: '1px 6px', flexShrink: 0 }}>
                          Admin
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {user.email}
                    </div>
                    {storageSummary && (
                      <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                        {storageSummary}
                      </div>
                    )}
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
                      color: 'var(--text)',
                      fontWeight: 500,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                      <ShieldIcon size={15} color="var(--text-muted)" />
                      <span>{pageLabel === 'Admin Console' ? 'Workspaces' : 'Admin Console'}</span>
                    </span>
                    <ArrowRightIcon size={14} color="var(--text-muted)" />
                  </button>
                )}

                <button
                  onClick={() => {
                    setOpenMenu(null);
                    if (onOpenSettings) {
                      onOpenSettings();
                    } else {
                      navigate('/?tab=settings');
                    }
                  }}
                  className="cs-nav-item"
                  style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '8px' }}
                >
                  <SettingsIcon size={15} color="var(--text-secondary)" />
                  <span>Settings</span>
                </button>

                {!onOpenSettings && (onConnectGithub || onDisconnectGithub) && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 0 8px', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--text)', minWidth: 0 }}>
                      <GitBranchIcon size={15} color="var(--text-secondary)" />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {githubExpired
                          ? `@${githubUsername || 'GitHub'} (expired)`
                          : githubConnected && githubUsername
                            ? `@${githubUsername}`
                            : githubUsername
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
                        style={{ height: '26px', padding: '0 8px', fontSize: '12px', flexShrink: 0 }}
                      >
                        Reconnect
                      </button>
                    ) : githubConnected && onDisconnectGithub ? (
                      <button
                        onClick={() => {
                          setOpenMenu(null);
                          onDisconnectGithub();
                        }}
                        className="cs-btn-secondary"
                        style={{ height: '26px', padding: '0 8px', fontSize: '12px', flexShrink: 0 }}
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
                        style={{ height: '26px', padding: '0 8px', fontSize: '12px', flexShrink: 0 }}
                      >
                        Connect
                      </button>
                    ) : null}
                  </div>
                )}

                {!onOpenSettings && (
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    padding: '6px 0 8px',
                    borderBottom: '1px solid var(--border)'
                  }}>
                    <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                      Appearance
                    </span>
                    <ThemeModeToggle compact />
                  </div>
                )}

                {onOpenPlans && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenPlans();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <LayersIcon size={15} color="var(--text-secondary)" />
                    <span>Plans & limits</span>
                  </button>
                )}

                {!onOpenSettings && onOpenTour && (
                  <button
                    onClick={() => {
                      setOpenMenu(null);
                      onOpenTour();
                    }}
                    className="cs-nav-item"
                    style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                    <CompassIcon size={15} color="var(--text-secondary)" />
                    <span>Quick tour</span>
                  </button>
                )}

                {onLogout && (
                  <>
                    <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '2px 0' }} />
                    <button
                      onClick={() => {
                        setOpenMenu(null);
                        onLogout();
                      }}
                      className="cs-nav-item cs-btn-danger"
                      style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                    >
                      <LogOutIcon size={15} color="currentColor" />
                      <span>Sign out</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {!user && (
          <ThemeModeToggle compact fullWidth={false} />
        )}
      </div>
      </div>
    </header>
  );
};
