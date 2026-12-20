import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';
import { Navbar } from '../components/Navbar';
import { Avatar } from '../components/Avatar';
import { ConfirmModal } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';

interface WorkspaceSummary {
  roomId: string;
  name: string;
  githubRepo?: string;
  githubBranch?: string;
  fileCount: number;
  languages?: string[];
  updatedAt: string;
}

interface GithubRepo {
  id: number;
  fullName: string;
  name: string;
  defaultBranch: string;
  private: boolean;
}

interface ImportPreview {
  fileCount: number;
  totalBytes: number;
  skippedCount: number;
  maxBytes: number;
  exceedsLimit: boolean;
}

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const GITHUB_CLIENT_ID = import.meta.env.VITE_GITHUB_CLIENT_ID || '';

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatRelativeTime = (isoString: string) => {
  try {
    const diffMs = Date.now() - new Date(isoString).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(isoString).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
};

const getLanguageDot = (lang: string) => {
  switch (lang) {
    case 'javascript':
    case 'javascriptreact': return { color: '#FACC15', label: lang === 'javascriptreact' ? 'JSX' : 'JS' };
    case 'typescript':
    case 'typescriptreact': return { color: '#38BDF8', label: lang === 'typescriptreact' ? 'TSX' : 'TS' };
    case 'python': return { color: '#60A5FA', label: 'Python' };
    case 'html': return { color: '#FB923C', label: 'HTML' };
    case 'css': return { color: '#C084FC', label: 'CSS' };
    case 'json': return { color: '#34D399', label: 'JSON' };
    case 'markdown': return { color: '#98A2B5', label: 'Markdown' };
    default: return { color: '#98A2B5', label: lang };
  }
};

export const Home = () => {
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, logout } = useAuth();
  const { showToast } = useToast();

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [roomsLoadedOnce, setRoomsLoadedOnce] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'name'>('updated');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createMode, setCreateMode] = useState<'empty' | 'github'>('empty');
  const [workspaceName, setWorkspaceName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [modalError, setModalError] = useState('');

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceSummary | null>(null);
  const [joinInput, setJoinInput] = useState('');
  const [authError, setAuthError] = useState('');

  const [githubConnected, setGithubConnected] = useState(false);
  const [githubUsername, setGithubUsername] = useState('');
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [repoSearch, setRepoSearch] = useState('');
  const [selectedRepo, setSelectedRepo] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('main');
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  const maxWorkspaces = 2;
  const isLimitReached = workspaces.length >= maxWorkspaces;
  const showDashboardSkeleton = isAuthLoading || (Boolean(user && token) && !roomsLoadedOnce);

  useEffect(() => {
    document.title = user ? 'Workspaces · CoSync' : 'Sign in · CoSync';
  }, [user]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenRowMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenRowMenuId(null);
        setShowCreateModal(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!user || !token) {
      setWorkspaces([]);
      setRoomsLoadedOnce(false);
      setGithubConnected(false);
      setGithubUsername('');
      setRepos([]);
      return;
    }

    const fetchWorkspaces = async () => {
      try {
        const res = await fetch(`${API_URL}/api/rooms`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 401) {
          logout();
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load workspaces');
        }
        setWorkspaces(data.rooms || []);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load workspaces', 'error');
      } finally {
        setRoomsLoadedOnce(true);
      }
    };

    const fetchGithubStatus = async () => {
      try {
        const res = await fetch(`${API_URL}/api/github/status`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setGithubConnected(Boolean(data.connected));
          setGithubUsername(data.githubUsername || '');
        }
      } catch {
      }
    };

    fetchWorkspaces();
    fetchGithubStatus();
  }, [user, token]);

  useEffect(() => {
    if (!githubConnected || !token) return;

    const fetchRepos = async () => {
      setIsLoadingRepos(true);
      try {
        const res = await fetch(`${API_URL}/api/github/repos`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data.repos)) {
          setRepos(data.repos);
          if (data.repos.length > 0) {
            setSelectedRepo(data.repos[0].fullName);
            setSelectedBranch(data.repos[0].defaultBranch || 'main');
          }
        }
      } catch {
      } finally {
        setIsLoadingRepos(false);
      }
    };

    fetchRepos();
  }, [githubConnected, token]);

  useEffect(() => {
    if (!showCreateModal || createMode !== 'github' || !githubConnected || !token || !selectedRepo) {
      setImportPreview(null);
      setPreviewError('');
      return;
    }

    const timer = setTimeout(async () => {
      setIsPreviewLoading(true);
      setPreviewError('');
      try {
        const res = await fetch(`${API_URL}/api/github/preview-import`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            repoFullName: selectedRepo,
            branch: selectedBranch.trim() || 'main'
          })
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to calculate import size');
        }
        setImportPreview(data);
      } catch (err) {
        setImportPreview(null);
        setPreviewError(err instanceof Error ? err.message : 'Failed to calculate import size');
      } finally {
        setIsPreviewLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [showCreateModal, createMode, githubConnected, token, selectedRepo, selectedBranch]);

  const handleConnectGithub = () => {
    if (!GITHUB_CLIENT_ID) {
      showToast('VITE_GITHUB_CLIENT_ID is not configured', 'error');
      return;
    }
    const redirectUri = `${window.location.origin}/github/callback`;
    const url = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=repo`;
    window.location.href = url;
  };

  const handleDisconnectGithub = async () => {
    if (!token) return;
    try {
      await fetch(`${API_URL}/api/github/disconnect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      setGithubConnected(false);
      setGithubUsername('');
      setRepos([]);
      setSelectedRepo('');
      showToast('GitHub disconnected', 'info');
    } catch {
      showToast('Failed to disconnect GitHub', 'error');
    }
  };

  const trimmedName = workspaceName.trim();
  const isNameValid = /^[a-zA-Z0-9][a-zA-Z0-9-_ ]{0,39}$/.test(trimmedName);
  const nameValidationError = nameTouched && createMode === 'empty'
    ? !trimmedName
      ? 'Workspace name is required'
      : !isNameValid
        ? 'Use letters, numbers, spaces, or hyphens only'
        : ''
    : '';

  const openCreateModal = () => {
    if (isLimitReached) return;
    setModalError('');
    setWorkspaceName('');
    setNameTouched(false);
    setShowCreateModal(true);
  };

  const handleCreateWorkspace = async () => {
    setNameTouched(true);
    if (!token || isCreating || isLimitReached || !trimmedName || !isNameValid) return;

    setIsCreating(true);
    setModalError('');

    try {
      const res = await fetch(`${API_URL}/api/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: trimmedName })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create workspace');
      }

      setWorkspaces(prev => [data.room, ...prev]);
      setShowCreateModal(false);
      showToast('Workspace created');
      navigate(`/room/${data.room.roomId}`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to create workspace');
    } finally {
      setIsCreating(false);
    }
  };

  const handleImportGithub = async () => {
    if (!token || isCreating || isLimitReached || !selectedRepo) return;
    setIsCreating(true);
    setModalError('');

    try {
      const res = await fetch(`${API_URL}/api/rooms/import-github`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          repoFullName: selectedRepo,
          branch: selectedBranch.trim() || 'main',
          workspaceName: workspaceName.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to import repository');
      }

      setWorkspaces(prev => [data.room, ...prev]);
      setShowCreateModal(false);
      showToast(`Imported ${data.room.fileCount} files`);
      navigate(`/room/${data.room.roomId}`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to import repository');
    } finally {
      setIsCreating(false);
    }
  };

  const confirmDeleteWorkspace = async () => {
    if (!token || !deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);

    try {
      const res = await fetch(`${API_URL}/api/rooms/${target.roomId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete workspace');
      }
      setWorkspaces(prev => prev.filter(w => w.roomId !== target.roomId));
      showToast('Workspace deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete workspace', 'error');
    }
  };

  const handleCopyLink = (roomId: string) => {
    const shareUrl = `${window.location.origin}/room/${roomId}`;
    navigator.clipboard.writeText(shareUrl);
    setCopiedId(roomId);
    showToast('Invite link copied');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const startRename = (ws: WorkspaceSummary) => {
    setOpenRowMenuId(null);
    setEditingRoomId(ws.roomId);
    setEditingName(ws.name);
  };

  const handleRenameWorkspace = async (roomId: string) => {
    if (!token) return;
    const trimmed = editingName.trim();
    if (!trimmed) {
      setEditingRoomId(null);
      return;
    }

    try {
      const res = await fetch(`${API_URL}/api/rooms/${roomId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: trimmed })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to rename workspace');
      }
      setWorkspaces(prev => prev.map(w => (w.roomId === roomId ? data.room : w)));
      setEditingRoomId(null);
      showToast('Workspace renamed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to rename workspace', 'error');
    }
  };

  const handleJoinRoom = () => {
    const raw = joinInput.trim();
    if (!raw) return;

    const match = raw.match(/\/room\/([^/?#]+)/);
    const targetId = match ? match[1] : raw;
    navigate(`/room/${targetId}`);
  };

  const filteredWorkspaces = workspaces
    .filter((ws) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return ws.name.toLowerCase().includes(q) || (ws.githubRepo || '').toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

  const filteredRepos = repos.filter((r) =>
    r.fullName.toLowerCase().includes(repoSearch.trim().toLowerCase())
  );

  return (
    <div style={{
      height: '100vh',
      width: '100vw',
      display: 'flex',
      flexDirection: 'column',
      backgroundColor: 'var(--bg)',
      color: 'var(--text)',
      overflow: 'hidden'
    }}>
      <Navbar
        user={user}
        githubConnected={githubConnected}
        githubUsername={githubUsername}
        onConnectGithub={user ? handleConnectGithub : undefined}
        onDisconnectGithub={user ? handleDisconnectGithub : undefined}
        onLogout={user ? logout : undefined}
      />

      {isAuthLoading ? (
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          <aside className="cs-hide-mobile" style={{ width: '264px', backgroundColor: 'var(--surface)', borderRight: '1px solid var(--border)', padding: '20px 16px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div className="cs-skeleton" style={{ height: '42px', width: '100%' }} />
            <div className="cs-skeleton" style={{ height: '90px', width: '100%' }} />
          </aside>
          <main style={{ flex: 1, padding: '32px 40px' }}>
            <div style={{ maxWidth: '960px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div className="cs-skeleton" style={{ height: '36px', width: '240px' }} />
              <div className="cs-skeleton" style={{ height: '92px', width: '100%' }} />
              <div className="cs-skeleton" style={{ height: '92px', width: '100%' }} />
            </div>
          </main>
        </div>
      ) : !user ? (
        <div style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          background: 'radial-gradient(circle at 50% 0%, rgba(99, 102, 241, 0.14), transparent 55%)'
        }}>
          <div
            className="cs-modal"
            style={{
              width: '100%',
              maxWidth: '400px',
              padding: '36px 32px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '20px'
            }}
          >
            <svg width="42" height="42" viewBox="0 0 32 32">
              <rect width="32" height="32" rx="8" fill="#6366F1" />
              <path d="M21.5 11.2A6.8 6.8 0 0 0 16.3 9C12.3 9 9.5 11.9 9.5 16s2.8 7 6.8 7c2.1 0 3.9-.8 5.2-2.2" fill="none" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
            </svg>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 600, letterSpacing: '-0.4px' }}>
                Sign in to CoSync
              </h1>
              <p style={{ margin: 0, fontSize: '14px', color: 'var(--muted)', lineHeight: 1.5 }}>
                Collaborative cloud editor with real-time sync and direct GitHub repository import.
              </p>
            </div>

            {hasGoogleClientId ? (
              <div style={{ width: '100%', display: 'flex', justifyContent: 'center', paddingTop: '4px' }}>
                <GoogleLogin
                  onSuccess={async (credentialResponse) => {
                    if (credentialResponse.credential) {
                      try {
                        setAuthError('');
                        await loginWithGoogle(credentialResponse.credential);
                      } catch (err) {
                        setAuthError(err instanceof Error ? err.message : 'Login failed');
                      }
                    }
                  }}
                  onError={() => setAuthError('Google Sign-In failed')}
                  theme="filled_black"
                  shape="rectangular"
                  text="continue_with"
                />
              </div>
            ) : (
              <div style={{ fontSize: '12.5px', color: 'var(--warning)' }}>
                Missing VITE_GOOGLE_CLIENT_ID
              </div>
            )}

            {authError && (
              <div style={{ color: 'var(--danger)', fontSize: '12.5px' }}>
                {authError}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="cs-stack-mobile" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          <aside
            className="cs-sidebar-mobile"
            style={{
              width: '264px',
              minWidth: '264px',
              backgroundColor: 'var(--surface)',
              borderRight: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: '20px 16px',
              overflowY: 'auto'
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.6px', textTransform: 'uppercase' }}>
                    Storage quota
                  </span>
                </div>
                {showDashboardSkeleton ? (
                  <div className="cs-skeleton" style={{ height: '24px', width: '100%' }} />
                ) : (
                  <>
                    <div style={{ fontSize: '12.5px', color: 'var(--text)', fontWeight: 500 }}>
                      {workspaces.length} of {maxWorkspaces} workspaces used
                    </div>
                    <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--bg)', borderRadius: '999px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                      <div style={{
                        width: `${(workspaces.length / maxWorkspaces) * 100}%`,
                        height: '100%',
                        backgroundColor: isLimitReached ? 'var(--warning)' : 'var(--accent)',
                        transition: 'width 0.25s ease'
                      }} />
                    </div>
                  </>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label
                  htmlFor="join-room-input"
                  style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.6px', textTransform: 'uppercase' }}
                >
                  Join by link or ID
                </label>
                <input
                  id="join-room-input"
                  type="text"
                  placeholder="Paste invite link or ID"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
                  className="cs-input"
                  style={{ width: '100%', height: '40px', padding: '0 12px', fontSize: '13px' }}
                />
                <button
                  onClick={handleJoinRoom}
                  disabled={!joinInput.trim()}
                  className="cs-btn-secondary"
                  style={{ width: '100%', height: '38px', fontSize: '13px' }}
                >
                  Join workspace
                </button>
              </div>
            </div>

            <div style={{ paddingTop: '16px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.6px', textTransform: 'uppercase' }}>
                GitHub integration
              </span>
              {githubConnected ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '13px', color: 'var(--text)', minWidth: 0 }}>
                    <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--success)', flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      @{githubUsername}
                    </span>
                  </div>
                  <button
                    onClick={handleDisconnectGithub}
                    className="cs-btn-danger-outline"
                    style={{ height: '28px', padding: '0 10px', fontSize: '12px', flexShrink: 0 }}
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleConnectGithub}
                  className="cs-btn-secondary"
                  style={{ width: '100%', height: '36px', fontSize: '12.5px' }}
                >
                  Connect GitHub
                </button>
              )}
            </div>
          </aside>

          <main
            ref={menuContainerRef}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '32px 32px'
            }}
          >
            <div style={{
              maxWidth: '960px',
              margin: '0 auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '24px'
            }}>
              <div style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '16px',
                paddingBottom: '20px',
                borderBottom: '1px solid var(--border)'
              }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: '28px', fontWeight: 600, letterSpacing: '-0.5px', color: 'var(--text)' }}>
                    Your Workspaces
                  </h1>
                  <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: '14px' }}>
                    Create a blank workspace, import from GitHub, or share an invite link.
                  </p>
                </div>

                <button
                  onClick={openCreateModal}
                  disabled={showDashboardSkeleton || isLimitReached}
                  title={isLimitReached ? 'Maximum 2 workspaces reached — delete one to create a new workspace' : 'Create or import a workspace'}
                  className="cs-btn-primary"
                  style={{ height: '40px', padding: '0 18px', fontSize: '14px' }}
                >
                  <span>+ New workspace</span>
                </button>
              </div>

              {!showDashboardSkeleton && workspaces.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', justifyContent: 'space-between' }}>
                  <input
                    type="text"
                    placeholder="Search workspaces..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="cs-input"
                    style={{ flex: 1, minWidth: '220px', maxWidth: '380px', height: '40px', padding: '0 12px', fontSize: '13.5px' }}
                  />
                  <select
                    aria-label="Sort workspaces"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'updated' | 'name')}
                    className="cs-input"
                    style={{ height: '40px', padding: '0 12px', fontSize: '13px', backgroundColor: 'var(--surface)' }}
                  >
                    <option value="updated">Recently updated</option>
                    <option value="name">Name (A–Z)</option>
                  </select>
                </div>
              )}

              {showDashboardSkeleton ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="cs-skeleton" style={{ height: '94px', width: '100%' }} />
                  <div className="cs-skeleton" style={{ height: '94px', width: '100%' }} />
                </div>
              ) : workspaces.length === 0 ? (
                <div
                  className="cs-card"
                  style={{
                    padding: '52px 24px',
                    textAlign: 'center',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '12px'
                  }}
                >
                  <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text)' }}>
                    No workspaces yet
                  </div>
                  <div style={{ fontSize: '14px', color: 'var(--muted)', maxWidth: '380px' }}>
                    Start a blank cloud workspace or import an existing GitHub repository to collaborate in real time.
                  </div>
                  <button
                    onClick={openCreateModal}
                    className="cs-btn-primary"
                    style={{ height: '40px', padding: '0 18px', fontSize: '14px', marginTop: '4px' }}
                  >
                    + New workspace
                  </button>
                </div>
              ) : filteredWorkspaces.length === 0 ? (
                <div className="cs-card" style={{ padding: '36px 24px', textAlign: 'center', color: 'var(--muted)', fontSize: '14px' }}>
                  No workspaces match "{searchQuery}".
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {filteredWorkspaces.map((ws) => {
                    const isEditing = editingRoomId === ws.roomId;
                    const langDots = (ws.languages || []).map(getLanguageDot);

                    return (
                      <div
                        key={ws.roomId}
                        onClick={() => {
                          if (!isEditing) navigate(`/room/${ws.roomId}`);
                        }}
                        className={`cs-card ${isEditing ? '' : 'cs-card-interactive'}`}
                        style={{
                          padding: '18px 20px',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '16px',
                          position: 'relative'
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: '220px', flex: 1 }}>
                          {isEditing ? (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              style={{ display: 'flex', alignItems: 'center', gap: '8px', maxWidth: '420px' }}
                            >
                              <input
                                autoFocus
                                type="text"
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleRenameWorkspace(ws.roomId);
                                  if (e.key === 'Escape') setEditingRoomId(null);
                                }}
                                className="cs-input"
                                style={{ flex: 1, height: '40px', padding: '0 12px', fontSize: '14px' }}
                              />
                              <button
                                onClick={() => handleRenameWorkspace(ws.roomId)}
                                className="cs-btn-primary"
                                style={{ height: '40px', padding: '0 14px', fontSize: '13px' }}
                              >
                                Save
                              </button>
                              <button
                                onClick={() => setEditingRoomId(null)}
                                className="cs-btn-secondary"
                                style={{ height: '40px', padding: '0 14px', fontSize: '13px' }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text)' }}>
                                  {ws.name}
                                </span>
                                {ws.githubRepo && (
                                  <span style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    fontSize: '12px',
                                    fontFamily: 'monospace',
                                    color: 'var(--muted)',
                                    backgroundColor: 'var(--bg)',
                                    border: '1px solid var(--border)',
                                    padding: '2px 8px',
                                    borderRadius: '6px'
                                  }}>
                                    <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                                      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
                                    </svg>
                                    {ws.githubRepo} · {ws.githubBranch || 'main'}
                                  </span>
                                )}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '12.5px', color: 'var(--muted)' }}>
                                <span>{ws.fileCount} {ws.fileCount === 1 ? 'file' : 'files'}</span>
                                {ws.updatedAt && <span>Updated {formatRelativeTime(ws.updatedAt)}</span>}
                                {langDots.length > 0 && (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                    {langDots.map((dot) => (
                                      <span key={dot.label} title={dot.label} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: dot.color }} />
                                      </span>
                                    ))}
                                  </span>
                                )}
                              </div>
                            </>
                          )}
                        </div>

                        {!isEditing && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{ display: 'flex', alignItems: 'center', gap: '10px' }}
                          >
                            <Avatar name={user.name} picture={user.picture} size={24} title={`Owner: ${user.name}`} />

                            <button
                              onClick={() => handleCopyLink(ws.roomId)}
                              className="cs-btn-secondary"
                              style={{ height: '34px', minWidth: '108px', padding: '0 12px', fontSize: '12.5px' }}
                            >
                              {copiedId === ws.roomId ? (
                                <>
                                  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="var(--success)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M3.5 8.5l3 3 6-6.5" />
                                  </svg>
                                  <span>Copied</span>
                                </>
                              ) : (
                                <span>Copy link</span>
                              )}
                            </button>

                            <div style={{ position: 'relative' }}>
                              <button
                                onClick={() => setOpenRowMenuId(prev => (prev === ws.roomId ? null : ws.roomId))}
                                title="Workspace actions"
                                className="cs-btn-secondary"
                                style={{ width: '34px', height: '34px', padding: 0, fontSize: '16px' }}
                              >
                                ⋯
                              </button>

                              {openRowMenuId === ws.roomId && (
                                <div
                                  className="cs-popover"
                                  style={{
                                    position: 'absolute',
                                    top: '40px',
                                    right: 0,
                                    width: '160px',
                                    padding: '6px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '2px',
                                    zIndex: 100
                                  }}
                                >
                                  <button
                                    onClick={() => {
                                      setOpenRowMenuId(null);
                                      navigate(`/room/${ws.roomId}`);
                                    }}
                                    className="cs-nav-item"
                                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left' }}
                                  >
                                    Open editor
                                  </button>
                                  <button
                                    onClick={() => startRename(ws)}
                                    className="cs-nav-item"
                                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left' }}
                                  >
                                    Rename
                                  </button>
                                  <button
                                    onClick={() => {
                                      setOpenRowMenuId(null);
                                      setDeleteTarget(ws);
                                    }}
                                    className="cs-nav-item cs-btn-danger"
                                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left', color: 'var(--danger)' }}
                                  >
                                    Delete
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </main>
        </div>
      )}

      {showCreateModal && (
        <div
          onClick={() => setShowCreateModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 1200
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{
              width: '100%',
              maxWidth: '520px',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
              transition: 'all 0.2s ease'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: 'var(--text)' }}>
                New workspace
              </h2>
              <button
                onClick={() => setShowCreateModal(false)}
                title="Close modal"
                className="cs-btn-ghost"
                style={{ width: '32px', height: '32px', padding: 0, fontSize: '18px' }}
              >
                ×
              </button>
            </div>

            <div style={{
              display: 'inline-flex',
              alignSelf: 'flex-start',
              backgroundColor: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: '6px',
              padding: '3px',
              gap: '4px'
            }}>
              <button
                onClick={() => {
                  setCreateMode('empty');
                  setModalError('');
                }}
                style={{
                  height: '30px',
                  padding: '0 12px',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  borderRadius: '4px',
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: createMode === 'empty' ? 'var(--raised)' : 'transparent',
                  color: createMode === 'empty' ? 'var(--text)' : 'var(--muted)'
                }}
              >
                Blank workspace
              </button>
              <button
                onClick={() => {
                  setCreateMode('github');
                  setModalError('');
                }}
                style={{
                  height: '30px',
                  padding: '0 12px',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  borderRadius: '4px',
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: createMode === 'github' ? 'var(--raised)' : 'transparent',
                  color: createMode === 'github' ? 'var(--text)' : 'var(--muted)'
                }}
              >
                Import from GitHub
              </button>
            </div>

            {createMode === 'empty' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label htmlFor="new-workspace-name" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                  Workspace name
                </label>
                <input
                  id="new-workspace-name"
                  autoFocus
                  type="text"
                  placeholder="e.g. react-interview-prep"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  onBlur={() => setNameTouched(true)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreateWorkspace()}
                  className="cs-input"
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 12px',
                    fontSize: '14px',
                    borderColor: nameValidationError ? 'var(--danger)' : undefined
                  }}
                />
                {nameValidationError ? (
                  <span style={{ fontSize: '12px', color: 'var(--danger)' }}>{nameValidationError}</span>
                ) : (
                  <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                    Letters, numbers, spaces and hyphens
                  </span>
                )}
              </div>
            ) : !githubConnected ? (
              <div style={{
                padding: '24px',
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: '12px'
              }}>
                <div style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text)' }}>
                  Connect GitHub to import repositories
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>
                  You can import public or private repositories up to 10 MB and push commits back.
                </div>
                <button
                  onClick={handleConnectGithub}
                  className="cs-btn-primary"
                  style={{ height: '38px', padding: '0 16px', fontSize: '13px' }}
                >
                  Connect GitHub
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="repo-search-input" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                    Select repository
                  </label>
                  <input
                    id="repo-search-input"
                    type="text"
                    placeholder="Search repositories..."
                    value={repoSearch}
                    onChange={(e) => setRepoSearch(e.target.value)}
                    className="cs-input"
                    style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13px' }}
                  />
                  <div style={{
                    maxHeight: '156px',
                    overflowY: 'auto',
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                    borderRadius: '6px',
                    padding: '4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px'
                  }}>
                    {isLoadingRepos ? (
                      <div style={{ padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', color: 'var(--muted)', fontSize: '12.5px' }}>
                        <span className="cs-spinner" />
                        <span>Loading repositories...</span>
                      </div>
                    ) : filteredRepos.length === 0 ? (
                      <div style={{ padding: '14px', textAlign: 'center', color: 'var(--muted)', fontSize: '12.5px' }}>
                        No repositories found
                      </div>
                    ) : (
                      filteredRepos.map((repo) => {
                        const isSelected = selectedRepo === repo.fullName;
                        return (
                          <button
                            key={repo.id}
                            type="button"
                            onClick={() => {
                              setSelectedRepo(repo.fullName);
                              setSelectedBranch(repo.defaultBranch || 'main');
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              width: '100%',
                              padding: '8px 10px',
                              borderRadius: '5px',
                              border: 'none',
                              backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                              color: isSelected ? 'var(--text)' : 'var(--muted)',
                              fontSize: '13px',
                              cursor: 'pointer',
                              textAlign: 'left'
                            }}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" style={{ flexShrink: 0 }}>
                                <path d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z" />
                              </svg>
                              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: 'monospace' }}>
                                {repo.fullName}
                              </span>
                            </span>
                            <span style={{
                              fontSize: '11px',
                              padding: '1px 7px',
                              borderRadius: '999px',
                              border: '1px solid var(--border)',
                              color: 'var(--muted)',
                              flexShrink: 0
                            }}>
                              {repo.private ? 'Private' : 'Public'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '12px' }}>
                  <div style={{ width: '140px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="branch-input" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                      Branch
                    </label>
                    <input
                      id="branch-input"
                      type="text"
                      value={selectedBranch}
                      onChange={(e) => setSelectedBranch(e.target.value)}
                      className="cs-input"
                      style={{ width: '100%', height: '40px', padding: '0 10px', fontSize: '13px', fontFamily: 'monospace' }}
                    />
                  </div>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="import-custom-name" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                      Workspace name (optional)
                    </label>
                    <input
                      id="import-custom-name"
                      type="text"
                      placeholder="Defaults to repo name"
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      className="cs-input"
                      style={{ width: '100%', height: '40px', padding: '0 12px', fontSize: '13px' }}
                    />
                  </div>
                </div>

                {selectedRepo && (
                  <div style={{
                    padding: '12px',
                    backgroundColor: 'var(--bg)',
                    border: `1px solid ${importPreview?.exceedsLimit ? 'rgba(248, 113, 113, 0.4)' : 'var(--border)'}`,
                    borderRadius: '8px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    fontSize: '12.5px'
                  }}>
                    {isPreviewLoading ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--muted)' }}>
                        <span className="cs-spinner" />
                        <span>Calculating import size...</span>
                      </div>
                    ) : previewError ? (
                      <span style={{ color: 'var(--danger)' }}>{previewError}</span>
                    ) : importPreview ? (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                          <span style={{ color: importPreview.exceedsLimit ? 'var(--danger)' : 'var(--text)', fontWeight: 500 }}>
                            {formatBytes(importPreview.totalBytes)} of 10 MB ({importPreview.fileCount} files)
                          </span>
                          {importPreview.skippedCount > 0 && (
                            <span style={{ color: 'var(--muted)', fontSize: '12px' }}>
                              {importPreview.skippedCount} skipped
                            </span>
                          )}
                        </div>
                        <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--surface)', borderRadius: '999px', overflow: 'hidden' }}>
                          <div style={{
                            width: `${Math.min(100, (importPreview.totalBytes / importPreview.maxBytes) * 100)}%`,
                            height: '100%',
                            backgroundColor: importPreview.exceedsLimit ? 'var(--danger)' : 'var(--accent)',
                            transition: 'width 0.2s ease'
                          }} />
                        </div>
                      </>
                    ) : null}
                  </div>
                )}
              </div>
            )}

            {modalError && (
              <div style={{ fontSize: '12.5px', color: 'var(--danger)' }}>{modalError}</div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
              <button
                onClick={() => setShowCreateModal(false)}
                className="cs-btn-secondary"
                style={{ height: '38px', padding: '0 14px', fontSize: '13px' }}
              >
                Cancel
              </button>
              {createMode === 'empty' ? (
                <button
                  onClick={handleCreateWorkspace}
                  disabled={isCreating || !trimmedName || !isNameValid}
                  className="cs-btn-primary"
                  style={{ height: '38px', padding: '0 18px', fontSize: '13px' }}
                >
                  {isCreating ? 'Creating...' : 'Create workspace'}
                </button>
              ) : githubConnected ? (
                <button
                  onClick={handleImportGithub}
                  disabled={isCreating || !selectedRepo || isPreviewLoading || Boolean(importPreview?.exceedsLimit)}
                  className="cs-btn-primary"
                  style={{ height: '38px', padding: '0 18px', fontSize: '13px' }}
                >
                  {isCreating
                    ? `Importing${importPreview ? ` (${formatBytes(importPreview.totalBytes)})` : '...'}`
                    : 'Import & open'}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete workspace"
        description={`Are you sure you want to permanently delete "${deleteTarget?.name || ''}"? All files in this workspace will be removed from the database.`}
        confirmLabel="Delete workspace"
        onConfirm={confirmDeleteWorkspace}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
