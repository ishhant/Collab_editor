import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import JSZip from 'jszip';
import { useAuth } from '../context/AuthContext';
import { Navbar } from '../components/Navbar';
import { Avatar } from '../components/Avatar';
import { ConfirmModal } from '../components/ConfirmModal';
import { OnboardingTour } from '../components/OnboardingTour';
import type { TourStep } from '../components/OnboardingTour';
import { useToast } from '../components/Toast';

interface WorkspaceSummary {
  roomId: string;
  name: string;
  githubRepo?: string;
  githubBranch?: string;
  isPinned?: boolean;
  fileCount: number;
  totalBytes?: number;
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

interface TemplateDef {
  id: string;
  label: string;
  description: string;
  files: Array<{ name: string; type: 'file' | 'folder'; content: string }>;
}

const TEMPLATES: TemplateDef[] = [
  {
    id: 'blank',
    label: 'Blank',
    description: 'Empty workspace',
    files: []
  },
  {
    id: 'react',
    label: 'React + Vite',
    description: 'JSX starter',
    files: [
      { name: 'src', type: 'folder', content: '' },
      { name: 'index.html', type: 'file', content: '<!doctype html>\n<html>\n  <body>\n    <div id="root"></div>\n  </body>\n</html>\n' },
      { name: 'src/App.jsx', type: 'file', content: 'export default function App() {\n  return <h1>Hello CoSync</h1>;\n}\n' },
      { name: 'src/styles.css', type: 'file', content: 'body {\n  font-family: system-ui, sans-serif;\n  margin: 24px;\n}\n' },
      { name: 'package.json', type: 'file', content: '{\n  "name": "react-starter",\n  "private": true,\n  "version": "1.0.0"\n}\n' }
    ]
  },
  {
    id: 'web',
    label: 'HTML / CSS / JS',
    description: 'Browser runnable',
    files: [
      { name: 'index.html', type: 'file', content: '<div class="card">\n  <h1>Hello Web</h1>\n  <p id="msg">Ready to run</p>\n</div>\n' },
      { name: 'styles.css', type: 'file', content: '.card {\n  font-family: system-ui, sans-serif;\n  padding: 20px;\n}\n' },
      { name: 'main.js', type: 'file', content: 'console.log("App started!");\n' }
    ]
  },
  {
    id: 'python',
    label: 'Python',
    description: 'Script + README',
    files: [
      { name: 'main.py', type: 'file', content: 'def greet(name):\n    return f"Hello, {name}!"\n\nprint(greet("CoSync"))\n' },
      { name: 'README.md', type: 'file', content: '# Python Workspace\n\nWrite and collaborate on Python code.\n' }
    ]
  }
];

const IGNORED_ZIP_SEGMENTS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', '.venv']);
const BINARY_ZIP_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'pdf', 'zip', 'exe', 'woff', 'woff2', 'ttf', 'mp4', 'mp3']);
const WORKSPACE_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9-_ ]{0,39}$/;

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const GITHUB_CLIENT_ID = import.meta.env.VITE_GITHUB_CLIENT_ID || '';

const validateWorkspaceName = (value: string, required: boolean) => {
  const trimmed = value.trim();
  if (!trimmed) {
    return required ? 'Workspace name is required' : '';
  }
  if (!WORKSPACE_NAME_REGEX.test(trimmed)) {
    return 'Use letters, numbers, spaces, hyphens, or underscores (max 40 chars)';
  }
  return '';
};

const parseGithubRepoInput = (value: string) => {
  const trimmed = value.trim();
  const urlMatch = trimmed.match(/github\.com\/([^/]+\/[^/?#]+)/i);
  if (urlMatch) {
    return urlMatch[1].replace(/\.git$/, '');
  }
  return trimmed;
};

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

const DASHBOARD_TOUR_STEPS: TourStep[] = [
  {
    target: 'tour-quota',
    title: 'Your workspace quota',
    description: 'You start with 2 persistent cloud workspaces (up to 10 MB each). Invite friends to unlock bonus slots.'
  },
  {
    target: 'tour-create',
    title: 'Create or import',
    description: 'Launch from a starter template, upload a ZIP archive, or import any GitHub repository.'
  },
  {
    target: 'tour-join',
    title: 'Join a collaborator',
    description: 'Paste any invite link or room ID to jump directly into a friend’s live coding session.'
  },
  {
    target: 'tour-referral',
    title: 'Invite a friend, +1 workspace',
    description: 'Share your referral link. Every friend who signs up unlocks +1 extra workspace slot for you.'
  }
];

export const Home = () => {
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, markTourCompleted, logout } = useAuth();
  const { showToast } = useToast();

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [roomsLoadedOnce, setRoomsLoadedOnce] = useState(false);
  const [maxWorkspaces, setMaxWorkspaces] = useState(2);
  const [referralCode, setReferralCode] = useState('');
  const [referralBonus, setReferralBonus] = useState(0);
  const [maxReferralBonus, setMaxReferralBonus] = useState(3);
  const [referralCopied, setReferralCopied] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [isLaunchingSample, setIsLaunchingSample] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'name'>('updated');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createMode, setCreateMode] = useState<'empty' | 'github' | 'zip'>('empty');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('blank');
  const [workspaceName, setWorkspaceName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [modalError, setModalError] = useState('');

  const [zipFiles, setZipFiles] = useState<Array<{ name: string; type: 'file' | 'folder'; content: string }>>([]);
  const [zipTotalBytes, setZipTotalBytes] = useState(0);
  const [zipSkippedCount, setZipSkippedCount] = useState(0);
  const [zipFileName, setZipFileName] = useState('');

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [renameError, setRenameError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceSummary | null>(null);
  const [joinInput, setJoinInput] = useState('');
  const [authError, setAuthError] = useState('');

  const [githubStatusLoaded, setGithubStatusLoaded] = useState(false);
  const [githubConnected, setGithubConnected] = useState(false);
  const [githubUsername, setGithubUsername] = useState('');
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [repoSearch, setRepoSearch] = useState('');
  const [githubUrlInput, setGithubUrlInput] = useState('');
  const [selectedRepo, setSelectedRepo] = useState('');
  const [branches, setBranches] = useState<string[]>(['main']);
  const [selectedBranch, setSelectedBranch] = useState('main');
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);
  const [reposError, setReposError] = useState('');
  const [reposNeedsReconnect, setReposNeedsReconnect] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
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
      setGithubStatusLoaded(false);
      setGithubConnected(false);
      setGithubUsername('');
      setRepos([]);
      setReposError('');
      setReposNeedsReconnect(false);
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
        if (typeof data.maxWorkspaces === 'number') setMaxWorkspaces(data.maxWorkspaces);
        if (typeof data.referralCode === 'string') setReferralCode(data.referralCode);
        if (typeof data.referralBonusWorkspaces === 'number') setReferralBonus(data.referralBonusWorkspaces);
        if (typeof data.maxReferralBonus === 'number') setMaxReferralBonus(data.maxReferralBonus);
        const alreadyDone = Boolean(data.hasCompletedTour) || localStorage.getItem('cosync_dashboard_tour_done') === 'true';
        if (!alreadyDone) {
          setShowTour(true);
        }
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
      } finally {
        setGithubStatusLoaded(true);
      }
    };

    fetchWorkspaces();
    fetchGithubStatus();
  }, [user, token]);

  const fetchRepos = useCallback(async () => {
    if (!token) return;
    setIsLoadingRepos(true);
    setReposError('');
    setReposNeedsReconnect(false);
    try {
      const res = await fetch(`${API_URL}/api/github/repos`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 || data.needsReconnect) {
          setReposNeedsReconnect(true);
        }
        setReposError(data.error || `Failed to load repositories (${res.status})`);
        setRepos([]);
        return;
      }
      if (Array.isArray(data.repos)) {
        setRepos(data.repos);
        if (data.repos.length > 0) {
          setSelectedRepo((prev) => {
            if (prev && data.repos.some((r: GithubRepo) => r.fullName === prev)) return prev;
            setSelectedBranch(data.repos[0].defaultBranch || 'main');
            return data.repos[0].fullName;
          });
        }
      }
    } catch (err) {
      setReposError(err instanceof Error ? err.message : 'Unable to reach server while loading repositories');
    } finally {
      setIsLoadingRepos(false);
    }
  }, [token]);

  useEffect(() => {
    if (!githubConnected || !token) return;
    fetchRepos();
  }, [githubConnected, token, fetchRepos]);

  const effectiveGithubRepo = githubUrlInput.trim()
    ? parseGithubRepoInput(githubUrlInput)
    : selectedRepo;

  useEffect(() => {
    if (!showCreateModal || createMode !== 'github' || !githubConnected || !token || !effectiveGithubRepo || !effectiveGithubRepo.includes('/')) {
      return;
    }

    fetch(`${API_URL}/api/github/branches?repo=${encodeURIComponent(effectiveGithubRepo)}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.branches) && data.branches.length > 0) {
          setBranches(data.branches);
          if (!data.branches.includes(selectedBranch)) {
            setSelectedBranch(data.branches[0]);
          }
        }
      })
      .catch(() => {
      });
  }, [showCreateModal, createMode, githubConnected, token, effectiveGithubRepo]);

  useEffect(() => {
    if (!showCreateModal || createMode !== 'github' || !githubConnected || !token || !effectiveGithubRepo || !effectiveGithubRepo.includes('/')) {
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
            repoFullName: effectiveGithubRepo,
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
  }, [showCreateModal, createMode, githubConnected, token, effectiveGithubRepo, selectedBranch]);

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
      setReposError('');
      setReposNeedsReconnect(false);
      setSelectedRepo('');
      showToast('GitHub disconnected', 'info');
    } catch {
      showToast('Failed to disconnect GitHub', 'error');
    }
  };

  const nameValidationError = createMode === 'github'
    ? (workspaceName.trim() ? validateWorkspaceName(workspaceName, false) : '')
    : (workspaceName.length > 0 ? validateWorkspaceName(workspaceName, true) : '');

  const openCreateModal = (mode: 'empty' | 'github' | 'zip' = 'empty', templateId = 'blank') => {
    if (isLimitReached) return;
    setModalError('');
    setWorkspaceName('');
    setCreateMode(mode);
    setSelectedTemplateId(templateId);
    setZipFiles([]);
    setZipTotalBytes(0);
    setZipSkippedCount(0);
    setZipFileName('');
    setGithubUrlInput('');
    setShowCreateModal(true);
    if (mode === 'github' && githubConnected && (repos.length === 0 || reposError)) {
      fetchRepos();
    }
  };

  const handleLaunchSample = async () => {
    if (!token || isLaunchingSample || isLimitReached) return;
    setIsLaunchingSample(true);
    try {
      const res = await fetch(`${API_URL}/api/rooms/sample`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to launch sample workspace');
      }
      setWorkspaces(prev => [data.room, ...prev]);
      showToast('Sample workspace ready');
      navigate(`/room/${data.room.roomId}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to launch sample', 'error');
    } finally {
      setIsLaunchingSample(false);
    }
  };

  const handleCopyReferral = () => {
    if (!referralCode) return;
    const url = `${window.location.origin}/?ref=${referralCode}`;
    navigator.clipboard.writeText(url);
    setReferralCopied(true);
    showToast('Referral link copied');
    setTimeout(() => setReferralCopied(false), 2000);
  };

  const handleFinishTour = async () => {
    setShowTour(false);
    await markTourCompleted();
  };

  const handleZipFileSelect = async (file: File | null) => {
    if (!file) return;
    setModalError('');
    setZipFileName(file.name);
    if (!workspaceName.trim()) {
      const clean = file.name.replace(/\.zip$/i, '').replace(/[^a-zA-Z0-9-_ ]/g, '-').slice(0, 40);
      setWorkspaceName(clean || 'uploaded-workspace');
    }

    try {
      const zip = await JSZip.loadAsync(file);
      const entries: Array<{ name: string; type: 'file' | 'folder'; content: string }> = [];
      const paths = Object.keys(zip.files);
      const nonEmptyRootPrefix = (() => {
        const firstParts = new Set(paths.map((p) => p.split('/')[0]).filter(Boolean));
        if (firstParts.size === 1) {
          const single = Array.from(firstParts)[0];
          const hasFilesInside = paths.some((p) => p.startsWith(`${single}/`) && p !== `${single}/`);
          if (hasFilesInside) return `${single}/`;
        }
        return '';
      })();

      let bytes = 0;
      let skipped = 0;

      for (const rawPath of paths) {
        const entry = zip.files[rawPath];
        const normalized = nonEmptyRootPrefix && rawPath.startsWith(nonEmptyRootPrefix)
          ? rawPath.slice(nonEmptyRootPrefix.length)
          : rawPath;
        const cleanPath = normalized.replace(/^\/+|\/+$/g, '');
        if (!cleanPath) continue;

        const parts = cleanPath.split('/');
        if (parts.some((p) => IGNORED_ZIP_SEGMENTS.has(p))) {
          if (!entry.dir) skipped += 1;
          continue;
        }

        if (entry.dir) {
          entries.push({ name: cleanPath, type: 'folder', content: '' });
          continue;
        }

        const ext = cleanPath.split('.').pop()?.toLowerCase() || '';
        if (BINARY_ZIP_EXTS.has(ext)) {
          skipped += 1;
          continue;
        }

        const content = await entry.async('string');
        const size = new Blob([content]).size;
        if (size > 1024 * 1024) {
          skipped += 1;
          continue;
        }
        bytes += size;
        entries.push({ name: cleanPath, type: 'file', content });
      }

      setZipFiles(entries);
      setZipTotalBytes(bytes);
      setZipSkippedCount(skipped);
      if (bytes > 10 * 1024 * 1024) {
        setModalError('Extracted workspace exceeds the 10 MB limit.');
      }
    } catch {
      setModalError('Failed to read ZIP archive.');
      setZipFiles([]);
    }
  };

  const handleCreateWorkspace = async () => {
    const err = validateWorkspaceName(workspaceName, true);
    if (err) {
      setModalError(err);
      return;
    }
    if (!token || isCreating || isLimitReached) return;

    setIsCreating(true);
    setModalError('');

    const payloadFiles = createMode === 'zip'
      ? zipFiles
      : (TEMPLATES.find((t) => t.id === selectedTemplateId)?.files || []);

    try {
      const res = await fetch(`${API_URL}/api/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: workspaceName.trim(),
          files: payloadFiles
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create workspace');
      }

      setWorkspaces(prev => [data.room, ...prev]);
      setShowCreateModal(false);
      showToast('Workspace created');
      navigate(`/room/${data.room.roomId}`);
    } catch (e) {
      setModalError(e instanceof Error ? e.message : 'Failed to create workspace');
    } finally {
      setIsCreating(false);
    }
  };

  const handleImportGithub = async () => {
    const nameErr = validateWorkspaceName(workspaceName, false);
    if (nameErr) {
      setModalError(nameErr);
      return;
    }
    if (!token || isCreating || isLimitReached || !effectiveGithubRepo) return;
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
          repoFullName: effectiveGithubRepo,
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

  const handleDuplicateWorkspace = async (ws: WorkspaceSummary) => {
    if (!token) return;
    setOpenRowMenuId(null);
    if (isLimitReached) {
      showToast('Maximum 2 workspaces reached', 'error');
      return;
    }
    try {
      const res = await fetch(`${API_URL}/api/rooms/${ws.roomId}/duplicate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to duplicate workspace');
      }
      setWorkspaces(prev => [data.room, ...prev]);
      showToast('Workspace duplicated');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to duplicate workspace', 'error');
    }
  };

  const handleTogglePin = async (ws: WorkspaceSummary) => {
    if (!token) return;
    setOpenRowMenuId(null);
    try {
      const res = await fetch(`${API_URL}/api/rooms/${ws.roomId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ isPinned: !ws.isPinned })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update workspace');
      }
      setWorkspaces(prev => prev.map(w => (w.roomId === ws.roomId ? data.room : w)));
      showToast(data.room.isPinned ? 'Pinned to top' : 'Unpinned');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update workspace', 'error');
    }
  };

  const handleExportWorkspaceZip = async (ws: WorkspaceSummary) => {
    if (!token) return;
    setOpenRowMenuId(null);
    try {
      const res = await fetch(`${API_URL}/api/room/${ws.roomId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to export workspace');
      }
      const zip = new JSZip();
      for (const item of data.files || []) {
        if (item.type === 'folder') {
          zip.folder(item.name);
        } else {
          zip.file(item.name, item.content || '');
        }
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeName = ws.name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace';
      link.href = url;
      link.download = `${safeName}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(`Exported ${safeName}.zip`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export ZIP', 'error');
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
    setRenameError('');
  };

  const handleRenameWorkspace = async (roomId: string) => {
    const err = validateWorkspaceName(editingName, true);
    if (err) {
      setRenameError(err);
      return;
    }
    if (!token) return;

    try {
      const res = await fetch(`${API_URL}/api/rooms/${roomId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: editingName.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to rename workspace');
      }
      setWorkspaces(prev => prev.map(w => (w.roomId === roomId ? data.room : w)));
      setEditingRoomId(null);
      setRenameError('');
      showToast('Workspace renamed');
    } catch (e) {
      setRenameError(e instanceof Error ? e.message : 'Failed to rename workspace');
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
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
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
        onConnectGithub={user && githubStatusLoaded ? handleConnectGithub : undefined}
        onDisconnectGithub={user && githubStatusLoaded ? handleDisconnectGithub : undefined}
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

            {Boolean(localStorage.getItem('pendingReferralCode')) && (
              <div style={{
                padding: '7px 12px',
                borderRadius: '999px',
                backgroundColor: 'rgba(99, 102, 241, 0.14)',
                border: '1px solid rgba(99, 102, 241, 0.32)',
                color: '#A5B4FC',
                fontSize: '12px',
                fontWeight: 500,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                alignSelf: 'center',
              }}>
                Invited by a friend — sign in to join and unlock their +1 bonus slot
              </div>
            )}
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
              <div data-tour="tour-quota" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.6px', textTransform: 'uppercase' }}>
                  Storage quota
                </span>
                {showDashboardSkeleton ? (
                  <div className="cs-skeleton" style={{ height: '24px', width: '100%' }} />
                ) : (
                  <>
                    <div style={{ fontSize: '12.5px', color: 'var(--text)', fontWeight: 500 }}>
                      {workspaces.length} of {maxWorkspaces} workspaces used
                    </div>
                    <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--bg)', borderRadius: '999px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                      <div style={{
                        width: `${Math.min(100, (workspaces.length / maxWorkspaces) * 100)}%`,
                        height: '100%',
                        backgroundColor: isLimitReached ? 'var(--warning)' : 'var(--accent)',
                        transition: 'width 0.25s ease'
                      }} />
                    </div>
                  </>
                )}
              </div>

              <div data-tour="tour-join" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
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

              <div
                data-tour="tour-referral"
                className="cs-card"
                style={{
                  padding: '12px',
                  backgroundColor: 'var(--bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text)' }}>
                    Invite a friend, +1 slot
                  </span>
                  {referralBonus > 0 && (
                    <span style={{
                      fontSize: '11px',
                      fontWeight: 600,
                      color: 'var(--success)',
                      backgroundColor: 'var(--success-soft)',
                      padding: '1px 6px',
                      borderRadius: '999px'
                    }}>
                      +{referralBonus}/{maxReferralBonus}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--muted)', lineHeight: 1.45 }}>
                  Earn +1 workspace when a friend signs up with your link (max {2 + maxReferralBonus} total).
                </div>
                <button
                  onClick={handleCopyReferral}
                  disabled={!referralCode}
                  className="cs-btn-secondary"
                  style={{ width: '100%', height: '32px', fontSize: '12px' }}
                >
                  {referralCopied ? 'Copied referral link' : 'Copy referral link'}
                </button>
              </div>
            </div>

            <div style={{ paddingTop: '16px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.6px', textTransform: 'uppercase' }}>
                  GitHub integration
                </span>
                <button
                  onClick={() => setShowTour(true)}
                  className="cs-btn-ghost"
                  style={{ height: '22px', padding: '0 6px', fontSize: '11px' }}
                >
                  Take tour
                </button>
              </div>
              {!githubStatusLoaded ? (
                <div className="cs-skeleton" style={{ height: '34px', width: '100%' }} />
              ) : githubConnected ? (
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
              padding: '32px'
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
                    Create from a template, import a GitHub repo, or upload a ZIP archive.
                  </p>
                </div>

                <button
                  data-tour="tour-create"
                  onClick={() => openCreateModal('empty', 'blank')}
                  disabled={showDashboardSkeleton || isLimitReached}
                  title={isLimitReached ? `Maximum ${maxWorkspaces} workspaces reached — delete one or invite a friend for +1 slot` : 'Create or import a workspace'}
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
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div
                    className="cs-card"
                    style={{
                      padding: '24px',
                      borderColor: 'rgba(99, 102, 241, 0.45)',
                      background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.12), var(--surface) 65%)',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '16px'
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '560px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent)', letterSpacing: '0.6px', textTransform: 'uppercase' }}>
                        Sample playground
                      </span>
                      <div style={{ fontSize: '18px', fontWeight: 600, color: 'var(--text)' }}>
                        Try editing with a friend
                      </div>
                      <div style={{ fontSize: '13.5px', color: 'var(--muted)', lineHeight: 1.5 }}>
                        Launch a pre-built interactive workspace with live JS console, HTML/CSS preview, and built-in voice chat. Share the link to test real-time sync immediately.
                      </div>
                    </div>
                    <button
                      onClick={handleLaunchSample}
                      disabled={isLaunchingSample}
                      className="cs-btn-primary"
                      style={{ height: '40px', padding: '0 18px', fontSize: '13.5px', flexShrink: 0 }}
                    >
                      {isLaunchingSample ? 'Launching...' : 'Launch sample workspace →'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
                      Or start from a template
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                      {[
                        { id: 'blank', mode: 'empty' as const, title: 'Blank Workspace', desc: 'Empty folder · Start from scratch', tag: 'Empty' },
                        { id: 'react', mode: 'empty' as const, title: 'React + Vite', desc: 'JSX component + CSS starter', tag: 'JSX' },
                        { id: 'web', mode: 'empty' as const, title: 'HTML / CSS / JS', desc: 'Live runnable web playground', tag: 'Web' },
                        { id: 'github', mode: 'github' as const, title: 'Import from GitHub', desc: 'Clone any repo up to 10 MB', tag: 'Git' }
                      ].map((card) => (
                        <button
                          key={card.id}
                          onClick={() => openCreateModal(card.mode, card.id === 'github' ? 'blank' : card.id)}
                          className="cs-card cs-card-interactive"
                          style={{
                            padding: '16px',
                            textAlign: 'left',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: '10px'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                            <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>{card.title}</span>
                            <span style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--muted)', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', padding: '1px 6px', borderRadius: '4px' }}>
                              {card.tag}
                            </span>
                          </div>
                          <span style={{ fontSize: '12.5px', color: 'var(--muted)', lineHeight: 1.45 }}>
                            {card.desc}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : filteredWorkspaces.length === 0 ? (
                <div className="cs-card" style={{ padding: '36px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                  <div style={{ color: 'var(--muted)', fontSize: '14px' }}>
                    No workspaces match "{searchQuery}".
                  </div>
                  <button
                    onClick={() => setSearchQuery('')}
                    className="cs-btn-secondary"
                    style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
                  >
                    Clear search
                  </button>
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
                              style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '420px' }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <input
                                  autoFocus
                                  type="text"
                                  value={editingName}
                                  onChange={(e) => {
                                    setEditingName(e.target.value);
                                    setRenameError(validateWorkspaceName(e.target.value, true));
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleRenameWorkspace(ws.roomId);
                                    if (e.key === 'Escape') {
                                      setEditingRoomId(null);
                                      setRenameError('');
                                    }
                                  }}
                                  className="cs-input"
                                  style={{
                                    flex: 1,
                                    height: '40px',
                                    padding: '0 12px',
                                    fontSize: '14px',
                                    borderColor: renameError ? 'var(--danger)' : undefined
                                  }}
                                />
                                <button
                                  onClick={() => handleRenameWorkspace(ws.roomId)}
                                  disabled={Boolean(validateWorkspaceName(editingName, true))}
                                  className="cs-btn-primary"
                                  style={{ height: '40px', padding: '0 14px', fontSize: '13px' }}
                                >
                                  Save
                                </button>
                                <button
                                  onClick={() => {
                                    setEditingRoomId(null);
                                    setRenameError('');
                                  }}
                                  className="cs-btn-secondary"
                                  style={{ height: '40px', padding: '0 14px', fontSize: '13px' }}
                                >
                                  Cancel
                                </button>
                              </div>
                              {renameError && (
                                <span style={{ fontSize: '12px', color: 'var(--danger)' }}>{renameError}</span>
                              )}
                            </div>
                          ) : (
                            <>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                {ws.isPinned && (
                                  <span style={{
                                    fontSize: '11px',
                                    fontWeight: 600,
                                    color: 'var(--accent)',
                                    backgroundColor: 'var(--accent-soft)',
                                    padding: '2px 7px',
                                    borderRadius: '4px'
                                  }}>
                                    Pinned
                                  </span>
                                )}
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
                                {typeof ws.totalBytes === 'number' && (
                                  <span>{formatBytes(ws.totalBytes)}</span>
                                )}
                                {ws.updatedAt && <span>Updated {formatRelativeTime(ws.updatedAt)}</span>}
                                {langDots.length > 0 && (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                    {langDots.map((dot) => (
                                      <span key={dot.label} title={dot.label} style={{ display: 'inline-flex', alignItems: 'center' }}>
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
                                    width: '168px',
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
                                    onClick={() => handleTogglePin(ws)}
                                    className="cs-nav-item"
                                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left' }}
                                  >
                                    {ws.isPinned ? 'Unpin' : 'Pin to top'}
                                  </button>
                                  <button
                                    onClick={() => startRename(ws)}
                                    className="cs-nav-item"
                                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left' }}
                                  >
                                    Rename
                                  </button>
                                  <button
                                    onClick={() => handleDuplicateWorkspace(ws)}
                                    className="cs-nav-item"
                                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left' }}
                                  >
                                    Duplicate
                                  </button>
                                  <button
                                    onClick={() => handleExportWorkspaceZip(ws)}
                                    className="cs-nav-item"
                                    style={{ width: '100%', padding: '8px 10px', fontSize: '13px', textAlign: 'left' }}
                                  >
                                    Export ZIP
                                  </button>
                                  <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />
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
              maxWidth: '540px',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
              maxHeight: '90vh',
              overflowY: 'auto'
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
              {([
                { id: 'empty', label: 'Template' },
                { id: 'github', label: 'Import GitHub' },
                { id: 'zip', label: 'Upload ZIP' }
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setCreateMode(tab.id);
                    setModalError('');
                    if (tab.id === 'github' && githubConnected && (repos.length === 0 || reposError)) {
                      fetchRepos();
                    }
                  }}
                  style={{
                    height: '30px',
                    padding: '0 12px',
                    fontSize: '12.5px',
                    fontWeight: 500,
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    backgroundColor: createMode === tab.id ? 'var(--raised)' : 'transparent',
                    color: createMode === tab.id ? 'var(--text)' : 'var(--muted)'
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {createMode === 'empty' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>Starter template</span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                    {TEMPLATES.map((tpl) => {
                      const active = selectedTemplateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => setSelectedTemplateId(tpl.id)}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '6px',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg)',
                            color: 'var(--text)',
                            textAlign: 'left',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '2px'
                          }}
                        >
                          <span style={{ fontSize: '13px', fontWeight: 600 }}>{tpl.label}</span>
                          <span style={{ fontSize: '12px', color: 'var(--muted)' }}>{tpl.description}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="new-workspace-name" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                    Workspace name
                  </label>
                  <input
                    id="new-workspace-name"
                    autoFocus
                    type="text"
                    placeholder="e.g. react-interview-prep"
                    value={workspaceName}
                    onChange={(e) => {
                      setWorkspaceName(e.target.value);
                      setModalError('');
                    }}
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
                      Letters, numbers, spaces, hyphens and underscores
                    </span>
                  )}
                </div>
              </div>
            ) : createMode === 'zip' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="zip-file-input" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                    Select ZIP archive (max 10 MB)
                  </label>
                  <input
                    id="zip-file-input"
                    type="file"
                    accept=".zip"
                    onChange={(e) => handleZipFileSelect(e.target.files?.[0] || null)}
                    className="cs-input"
                    style={{ padding: '8px 10px', fontSize: '13px' }}
                  />
                  {zipFileName && (
                    <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>
                      {zipFiles.filter((f) => f.type === 'file').length} files · {formatBytes(zipTotalBytes)} of 10 MB
                      {zipSkippedCount > 0 ? ` (${zipSkippedCount} ignored/binary skipped)` : ''}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="zip-workspace-name" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                    Workspace name
                  </label>
                  <input
                    id="zip-workspace-name"
                    type="text"
                    placeholder="e.g. my-uploaded-project"
                    value={workspaceName}
                    onChange={(e) => {
                      setWorkspaceName(e.target.value);
                      setModalError('');
                    }}
                    className="cs-input"
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      fontSize: '14px',
                      borderColor: nameValidationError ? 'var(--danger)' : undefined
                    }}
                  />
                  {nameValidationError && (
                    <span style={{ fontSize: '12px', color: 'var(--danger)' }}>{nameValidationError}</span>
                  )}
                </div>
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
                  Import public or private repositories up to 10 MB and push commits back.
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
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <label htmlFor="github-url-input" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                      GitHub URL or pick from your repositories
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {githubUsername && (
                        <span style={{ fontSize: '11.5px', color: 'var(--muted)', fontFamily: 'monospace' }}>
                          @{githubUsername}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={fetchRepos}
                        disabled={isLoadingRepos}
                        className="cs-btn-ghost"
                        style={{ height: '24px', padding: '0 8px', fontSize: '11.5px' }}
                      >
                        {isLoadingRepos ? 'Refreshing...' : 'Refresh'}
                      </button>
                      <button
                        type="button"
                        onClick={handleConnectGithub}
                        className="cs-btn-ghost"
                        style={{ height: '24px', padding: '0 8px', fontSize: '11.5px', color: '#A5B4FC' }}
                      >
                        Reconnect
                      </button>
                    </div>
                  </div>
                  <input
                    id="github-url-input"
                    type="text"
                    placeholder="Paste URL (https://github.com/user/repo) or leave blank to pick below"
                    value={githubUrlInput}
                    onChange={(e) => setGithubUrlInput(e.target.value)}
                    className="cs-input"
                    style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13px' }}
                  />
                  {!githubUrlInput.trim() && (
                    <>
                      <input
                        type="text"
                        placeholder="Filter your repositories..."
                        value={repoSearch}
                        onChange={(e) => setRepoSearch(e.target.value)}
                        className="cs-input"
                        style={{ width: '100%', height: '36px', padding: '0 12px', fontSize: '12.5px' }}
                      />
                      <div style={{
                        maxHeight: '160px',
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
                        ) : reposError ? (
                          <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '10px' }}>
                            <div style={{ fontSize: '12.5px', color: 'var(--danger)', lineHeight: 1.4 }}>
                              {reposError}
                            </div>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
                              <button
                                type="button"
                                onClick={fetchRepos}
                                className="cs-btn-secondary"
                                style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                              >
                                Retry
                              </button>
                              <button
                                type="button"
                                onClick={handleConnectGithub}
                                className="cs-btn-primary"
                                style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                              >
                                {reposNeedsReconnect ? 'Reconnect GitHub' : 'Re-authorize GitHub'}
                              </button>
                            </div>
                          </div>
                        ) : filteredRepos.length === 0 ? (
                          <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '8px' }}>
                            <div style={{ color: 'var(--muted)', fontSize: '12.5px' }}>
                              {repoSearch.trim()
                                ? `No repositories matching "${repoSearch.trim()}"`
                                : `No repositories found for ${githubUsername ? `@${githubUsername}` : 'this GitHub account'}`}
                            </div>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
                              {repoSearch.trim() ? (
                                <button
                                  type="button"
                                  onClick={() => setRepoSearch('')}
                                  className="cs-btn-secondary"
                                  style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                                >
                                  Clear filter
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={fetchRepos}
                                    className="cs-btn-secondary"
                                    style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                                  >
                                    Retry
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleConnectGithub}
                                    className="cs-btn-primary"
                                    style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                                  >
                                    Reconnect GitHub
                                  </button>
                                </>
                              )}
                            </div>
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
                    </>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '12px' }}>
                  <div style={{ width: '160px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="branch-select" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                      Branch
                    </label>
                    <select
                      id="branch-select"
                      value={selectedBranch}
                      onChange={(e) => setSelectedBranch(e.target.value)}
                      className="cs-input"
                      style={{ width: '100%', height: '40px', padding: '0 10px', fontSize: '13px', fontFamily: 'monospace', backgroundColor: 'var(--bg)' }}
                    >
                      {(branches.includes(selectedBranch) ? branches : [selectedBranch, ...branches]).map((b) => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </select>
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
                      onChange={(e) => {
                        setWorkspaceName(e.target.value);
                        setModalError('');
                      }}
                      className="cs-input"
                      style={{
                        width: '100%',
                        height: '40px',
                        padding: '0 12px',
                        fontSize: '13px',
                        borderColor: nameValidationError ? 'var(--danger)' : undefined
                      }}
                    />
                    {nameValidationError && (
                      <span style={{ fontSize: '12px', color: 'var(--danger)' }}>{nameValidationError}</span>
                    )}
                  </div>
                </div>

                {effectiveGithubRepo && (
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
              {createMode !== 'github' ? (
                <button
                  onClick={handleCreateWorkspace}
                  disabled={
                    isCreating ||
                    Boolean(validateWorkspaceName(workspaceName, true)) ||
                    (createMode === 'zip' && (zipFiles.length === 0 || zipTotalBytes > 10 * 1024 * 1024))
                  }
                  className="cs-btn-primary"
                  style={{ height: '38px', padding: '0 18px', fontSize: '13px' }}
                >
                  {isCreating ? 'Creating...' : 'Create workspace'}
                </button>
              ) : githubConnected ? (
                <button
                  onClick={handleImportGithub}
                  disabled={isCreating || !effectiveGithubRepo || isPreviewLoading || Boolean(importPreview?.exceedsLimit) || Boolean(nameValidationError)}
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

      <OnboardingTour
        open={showTour}
        steps={DASHBOARD_TOUR_STEPS}
        onFinish={handleFinishTour}
        onSkip={handleFinishTour}
      />
    </div>
  );
};
