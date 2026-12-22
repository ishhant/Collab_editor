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
import { formatBytes, formatRelativeTime } from '../utils/format';

interface WorkspaceSummary {
  roomId: string;
  name: string;
  githubRepo?: string;
  githubBranch?: string;
  isPinned?: boolean;
  fileCount: number;
  totalBytes?: number;
  languages?: string[];
  languageStats?: Array<{ language: string; percent: number }>;
  updatedAt: string;
}

interface SharedWorkspaceSummary extends WorkspaceSummary {
  ownerName: string;
  ownerPicture?: string;
  sharedRole: 'editor' | 'viewer';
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
  limitReason?: string;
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
    label: 'Blank workspace',
    description: 'Empty directory from scratch',
    files: []
  },
  {
    id: 'react',
    label: 'React + Vite',
    description: 'React app with Vite',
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
    label: 'HTML, CSS & JS',
    description: 'Static web starter',
    files: [
      { name: 'index.html', type: 'file', content: '<div class="card">\n  <h1>Hello Web</h1>\n  <p id="msg">Ready to start</p>\n</div>\n' },
      { name: 'styles.css', type: 'file', content: '.card {\n  font-family: system-ui, sans-serif;\n  padding: 20px;\n}\n' },
      { name: 'main.js', type: 'file', content: 'console.log("App started!");\n' }
    ]
  },
  {
    id: 'python',
    label: 'Python',
    description: 'Python script starter',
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
    case 'markdown': return { color: '#A6B0C3', label: 'Markdown' };
    default: return { color: '#A6B0C3', label: lang };
  }
};

const TemplateIcon = ({ id }: { id: string }) => {
  if (id === 'react') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#38BDF8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="2.2" />
        <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(30 12 12)" />
        <ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-30 12 12)" />
      </svg>
    );
  }
  if (id === 'web') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FB923C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="8 6 2 12 8 18" />
        <polyline points="16 6 22 12 16 18" />
        <line x1="14" y1="4" x2="10" y2="20" />
      </svg>
    );
  }
  if (id === 'python') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#60A5FA" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="4 17 10 11 4 5" />
        <line x1="12" y1="19" x2="20" y2="19" />
      </svg>
    );
  }
  if (id === 'github') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#C7D2FE" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="18" cy="18" r="3" />
        <circle cx="6" cy="6" r="3" />
        <path d="M6 21V9a9 9 0 0 0 9 9" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#A6B0C3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
};

const DASHBOARD_TOUR_STEPS: TourStep[] = [
  {
    target: 'tour-quota',
    title: 'Your plan & storage',
    description: 'View active workspaces and track available cloud storage for your plan.'
  },
  {
    target: 'tour-create',
    title: 'Create or import',
    description: 'Start from a template, upload a ZIP archive, or import from GitHub.'
  },
  {
    target: 'tour-join',
    title: 'Join workspace',
    description: 'Paste a workspace link or ID to collaborate in real time.'
  },
  {
    target: 'tour-referral',
    title: 'Invite friends',
    description: 'Share your invite link — each friend who joins unlocks +1 extra workspace slot.'
  }
];

export const Home = () => {
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, markTourCompleted, logout } = useAuth();
  const { showToast } = useToast();

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [sharedWorkspaces, setSharedWorkspaces] = useState<SharedWorkspaceSummary[]>([]);
  const [roomsLoadedOnce, setRoomsLoadedOnce] = useState(false);
  const [baseWorkspacesLimit, setBaseWorkspacesLimit] = useState(2);
  const [maxWorkspaces, setMaxWorkspaces] = useState(2);
  const [totalStorageBytes, setTotalStorageBytes] = useState(0);
  const [totalStorageLimitBytes, setTotalStorageLimitBytes] = useState(10 * 1024 * 1024);
  const [freeTotalStorageMb, setFreeTotalStorageMb] = useState(10);
  const [plusTotalStorageMb, setPlusTotalStorageMb] = useState(50);
  const [isPlusPlan, setIsPlusPlan] = useState(false);
  const [showPlansModal, setShowPlansModal] = useState(false);
  const [systemStatus, setSystemStatus] = useState<{
    announcementText: string;
    announcementType: 'neutral' | 'green' | 'amber' | 'red';
    announcementAudience: 'all' | 'free' | 'admins';
    pauseNewSignups: boolean;
    pauseRoomCreation: boolean;
    maintenanceMode: boolean;
  }>({
    announcementText: '',
    announcementType: 'neutral',
    announcementAudience: 'all',
    pauseNewSignups: false,
    pauseRoomCreation: false,
    maintenanceMode: false
  });
  const [maintenanceError, setMaintenanceError] = useState('');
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
  const [nameTouched, setNameTouched] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [modalError, setModalError] = useState('');

  const [zipFiles, setZipFiles] = useState<Array<{ name: string; type: 'file' | 'folder'; content: string }>>([]);
  const [zipTotalBytes, setZipTotalBytes] = useState(0);
  const [zipSkippedCount, setZipSkippedCount] = useState(0);
  const [zipFileName, setZipFileName] = useState('');
  const [isZipDragOver, setIsZipDragOver] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [renameError, setRenameError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<WorkspaceSummary | null>(null);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [authError, setAuthError] = useState('');
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  const [githubStatusLoaded, setGithubStatusLoaded] = useState(false);
  const [githubConnected, setGithubConnected] = useState(false);
  const [githubExpired, setGithubExpired] = useState(false);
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
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  const isAdmin = Boolean(user?.isAdmin);
  const isPlus = isAdmin || isPlusPlan || user?.plan === 'plus';
  const isLimitReached = !isPlus && workspaces.length >= maxWorkspaces;
  const creationBlocked = !isAdmin && (systemStatus.pauseRoomCreation || systemStatus.maintenanceMode);
  const activeStorageLimitBytes = isPlus ? plusTotalStorageMb * 1024 * 1024 : Math.max(1024 * 1024, totalStorageLimitBytes || freeTotalStorageMb * 1024 * 1024);
  const totalStorageMb = Math.round(activeStorageLimitBytes / (1024 * 1024));
  const remainingStorageBytes = Math.max(0, activeStorageLimitBytes - totalStorageBytes);
  const showDashboardSkeleton = isAuthLoading || (Boolean(user && token) && !roomsLoadedOnce);

  useEffect(() => {
    document.title = user ? 'Workspaces · CoSync' : 'Sign in · CoSync';
  }, [user]);

  useEffect(() => {
    fetch(`${API_URL}/api/system/status`)
      .then((res) => res.json())
      .then((data) => {
        if (data && typeof data.announcementText === 'string') {
          setSystemStatus({
            announcementText: data.announcementText || '',
            announcementType: data.announcementType || 'neutral',
            announcementAudience: data.announcementAudience || 'all',
            pauseNewSignups: Boolean(data.pauseNewSignups),
            pauseRoomCreation: Boolean(data.pauseRoomCreation),
            maintenanceMode: Boolean(data.maintenanceMode)
          });
          if (data.limits) {
            if (typeof data.limits.baseWorkspaceLimit === 'number') setBaseWorkspacesLimit(data.limits.baseWorkspaceLimit);
            if (typeof data.limits.maxInviteBonus === 'number') setMaxReferralBonus(data.limits.maxInviteBonus);
            if (typeof data.limits.freeTotalStorageMb === 'number') setFreeTotalStorageMb(data.limits.freeTotalStorageMb);
            if (typeof data.limits.plusTotalStorageMb === 'number') setPlusTotalStorageMb(data.limits.plusTotalStorageMb);
          }
        }
      })
      .catch(() => {
      });
  }, []);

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
      setSharedWorkspaces([]);
      setRoomsLoadedOnce(false);
      setGithubStatusLoaded(false);
      setGithubConnected(false);
      setGithubExpired(false);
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
        if (res.status === 503 && data.maintenanceMode) {
          setMaintenanceError(data.error || 'CoSync is currently in maintenance mode.');
          return;
        }
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load workspaces');
        }
        setMaintenanceError('');
        setWorkspaces(data.rooms || []);
        setSharedWorkspaces(Array.isArray(data.sharedRooms) ? data.sharedRooms : []);
        if (typeof data.totalStorageBytes === 'number') setTotalStorageBytes(data.totalStorageBytes);
        if (typeof data.totalStorageLimitBytes === 'number') setTotalStorageLimitBytes(data.totalStorageLimitBytes);
        if (typeof data.baseWorkspacesLimit === 'number') setBaseWorkspacesLimit(data.baseWorkspacesLimit);
        if (typeof data.freeTotalStorageMb === 'number') setFreeTotalStorageMb(data.freeTotalStorageMb);
        if (typeof data.plusTotalStorageMb === 'number') setPlusTotalStorageMb(data.plusTotalStorageMb);
        setIsPlusPlan(Boolean(data.isPlus || data.plan === 'plus'));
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
          setGithubConnected(Boolean(data.connected && !data.needsReconnect));
          setGithubExpired(Boolean(data.needsReconnect));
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
          setGithubExpired(true);
          setGithubConnected(false);
        }
        setReposError(data.error || `Failed to load repositories (${res.status})`);
        setRepos([]);
        return;
      }
      if (Array.isArray(data.repos)) {
        setRepos(data.repos);
        setGithubExpired(false);
        setSelectedRepo((prev) =>
          prev && data.repos.some((r: GithubRepo) => r.fullName === prev) ? prev : ''
        );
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
    sessionStorage.setItem('github_return_to', '/');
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
      setGithubExpired(false);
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
    if (isLimitReached || creationBlocked) return;
    setModalError('');
    setWorkspaceName('');
    setNameTouched(false);
    setCreateMode(mode);
    setSelectedTemplateId(templateId);
    setZipFiles([]);
    setZipTotalBytes(0);
    setZipSkippedCount(0);
    setZipFileName('');
    setIsZipDragOver(false);
    setGithubUrlInput('');
    setRepoSearch('');
    setSelectedRepo('');
    setSelectedBranch('main');
    setBranches(['main']);
    setImportPreview(null);
    setPreviewError('');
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
      navigate(`/workspace/${data.room.roomId}`);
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
        bytes += size;
        entries.push({ name: cleanPath, type: 'file', content });
      }

      setZipFiles(entries);
      setZipTotalBytes(bytes);
      setZipSkippedCount(skipped);
      if (bytes > remainingStorageBytes) {
        setModalError(`Extracted workspace (${formatBytes(bytes)}) exceeds your remaining ${isPlus ? 'Plus' : 'Free'} plan storage (${formatBytes(remainingStorageBytes)} left of ${totalStorageMb} MB).`);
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
      setTotalStorageBytes(prev => prev + (data.room.totalBytes || 0));
      setShowCreateModal(false);
      showToast('Workspace created');
      navigate(`/workspace/${data.room.roomId}`);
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
      setTotalStorageBytes(prev => prev + (data.room.totalBytes || 0));
      setShowCreateModal(false);
      showToast(`Imported ${data.room.fileCount} files`);
      navigate(`/workspace/${data.room.roomId}`);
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
      showToast(`Maximum ${maxWorkspaces} workspaces reached`, 'error');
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
      setTotalStorageBytes(prev => Math.max(0, prev - (target.totalBytes || 0)));
      showToast('Workspace deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete workspace', 'error');
    }
  };

  const handleCopyLink = (roomId: string) => {
    const shareUrl = `${window.location.origin}/workspace/${roomId}`;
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

  const handleJoinRoom = async () => {
    const raw = joinInput.trim();
    if (!raw || isJoining) return;

    const match = raw.match(/\/(?:workspace|room)\/([^/?#]+)/);
    const targetId = (match ? match[1] : raw).trim();
    if (!targetId) return;

    if (!token) {
      navigate(`/workspace/${targetId}`);
      return;
    }

    setIsJoining(true);
    setJoinError('');
    try {
      const res = await fetch(`${API_URL}/api/room/${encodeURIComponent(targetId)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setJoinError(data.error || 'Workspace not found or you do not have access.');
        return;
      }
      navigate(`/workspace/${targetId}`);
    } catch {
      setJoinError('Unable to verify workspace. Try again.');
    } finally {
      setIsJoining(false);
    }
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
      {(isAuthLoading || user) && (
        <Navbar
          user={user}
          githubConnected={githubConnected}
          githubExpired={githubExpired}
          githubUsername={githubUsername}
          onConnectGithub={user && githubStatusLoaded ? handleConnectGithub : undefined}
          onDisconnectGithub={user && githubStatusLoaded ? handleDisconnectGithub : undefined}
          onOpenPlans={user ? () => setShowPlansModal(true) : undefined}
          onOpenTour={user ? () => setShowTour(true) : undefined}
          onLogout={user ? logout : undefined}
        />
      )}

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
          overflowY: 'auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px 48px',
          background: 'radial-gradient(circle at 18% 20%, rgba(99, 102, 241, 0.16), transparent 50%), radial-gradient(circle at 82% 82%, rgba(56, 189, 248, 0.1), transparent 46%)'
        }}>
          <div className="cs-auth-split">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <svg width="38" height="38" viewBox="0 0 32 32">
                  <rect width="32" height="32" rx="8" fill="#6366F1" />
                  <path d="M21.5 11.2A6.8 6.8 0 0 0 16.3 9C12.3 9 9.5 11.9 9.5 16s2.8 7 6.8 7c2.1 0 3.9-.8 5.2-2.2" fill="none" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
                </svg>
                <span style={{ fontSize: '21px', fontWeight: 600, letterSpacing: '-0.35px', color: 'var(--text)' }}>
                  CoSync
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <h1 style={{ margin: 0, fontSize: '44px', fontWeight: 600, lineHeight: 1.12, letterSpacing: '-1px', color: 'var(--text)' }}>
                  Code together,
                  <br />
                  without setup friction.
                </h1>
                <p style={{ margin: 0, fontSize: '16.5px', color: 'var(--muted)', lineHeight: 1.6, maxWidth: '560px' }}>
                  Open cloud workspaces in seconds with live cursor sync, built-in voice chat, and two-way GitHub repository integration.
                </p>
              </div>

              <div className="cs-auth-preview" style={{
                backgroundColor: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: '16px',
                overflow: 'hidden',
                boxShadow: '0 24px 60px rgba(0, 0, 0, 0.5)'
              }}>
                <div style={{
                  height: '40px',
                  padding: '0 16px',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: 'var(--raised)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#364052' }} />
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#364052' }} />
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#364052' }} />
                    </div>
                    <span style={{ fontSize: '12.5px', fontFamily: 'monospace', color: 'var(--text)', fontWeight: 500 }}>
                      src/collab.ts
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '11.5px', color: 'var(--success)', backgroundColor: 'var(--success-soft)', padding: '2px 9px', borderRadius: '999px', fontWeight: 500 }}>
                      Voice active
                    </span>
                    <span style={{ fontSize: '11.5px', color: '#A5B4FC', backgroundColor: 'var(--accent-soft)', padding: '2px 9px', borderRadius: '999px', fontWeight: 500 }}>
                      2 online
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', backgroundColor: 'var(--bg)' }}>
                  <div style={{
                    width: '148px',
                    borderRight: '1px solid var(--border)',
                    backgroundColor: 'var(--surface)',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    fontSize: '12px',
                    fontFamily: 'monospace'
                  }}>
                    <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--muted)', letterSpacing: '0.6px', fontFamily: 'inherit', marginBottom: '2px' }}>
                      FILES
                    </span>
                    <div style={{ padding: '4px 8px', borderRadius: '5px', backgroundColor: 'var(--raised)', color: 'var(--text)' }}>
                      collab.ts
                    </div>
                    <div style={{ padding: '4px 8px', color: 'var(--muted)' }}>
                      voice.ts
                    </div>
                    <div style={{ padding: '4px 8px', color: 'var(--muted)' }}>
                      github.ts
                    </div>
                  </div>
                  <pre style={{
                    flex: 1,
                    margin: 0,
                    padding: '16px 18px',
                    fontSize: '13px',
                    lineHeight: 1.7,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                    color: 'var(--text)',
                    overflowX: 'auto'
                  }}>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: '#4B5563', userSelect: 'none', width: '14px', textAlign: 'right' }}>1</span>
                      <span><span style={{ color: '#818CF8' }}>export function</span> <span style={{ color: '#38BDF8' }}>syncWorkspace</span>(roomId: <span style={{ color: '#34D399' }}>string</span>) {'{'}</span>
                    </div>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: '#4B5563', userSelect: 'none', width: '14px', textAlign: 'right' }}>2</span>
                      <span>  <span style={{ color: '#818CF8' }}>const</span> session = connectSocket(roomId);</span>
                    </div>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: '#4B5563', userSelect: 'none', width: '14px', textAlign: 'right' }}>3</span>
                      <span>  <span style={{ color: '#818CF8' }}>const</span> voice = joinAudioChannel(roomId);</span>
                    </div>
                    <div style={{ backgroundColor: 'rgba(99, 102, 241, 0.14)', borderRadius: '4px', padding: '0 6px', margin: '0 -6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ display: 'flex', gap: '16px' }}>
                        <span style={{ color: '#A5B4FC', userSelect: 'none', width: '14px', textAlign: 'right' }}>4</span>
                        <span>  session.broadcastEdits(<span style={{ color: '#34D399' }}>'live'</span>);</span>
                      </span>
                      <span style={{ fontSize: '11px', color: '#E0E7FF', backgroundColor: '#4F46E5', padding: '1px 7px', borderRadius: '4px', fontWeight: 500 }}>
                        Ishant · editing
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: '#4B5563', userSelect: 'none', width: '14px', textAlign: 'right' }}>5</span>
                      <span>  <span style={{ color: '#818CF8' }}>return</span> {'{'} session, voice {'}'};</span>
                    </div>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: '#4B5563', userSelect: 'none', width: '14px', textAlign: 'right' }}>6</span>
                      <span>{'}'}</span>
                    </div>
                  </pre>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px', fontSize: '13.5px', color: 'var(--muted)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--accent)' }} />
                  Live cursor presence
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--success)' }} />
                  Push-to-talk voice chat
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#38BDF8' }} />
                  GitHub branch sync
                </span>
              </div>
            </div>

            <div
              className="cs-modal"
              style={{
                width: '100%',
                padding: '40px 36px',
                borderRadius: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '24px'
              }}
            >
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
                  alignSelf: 'flex-start'
                }}>
                  You've been invited to CoSync — sign in to continue
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <h2 style={{ margin: 0, fontSize: '26px', fontWeight: 600, letterSpacing: '-0.45px', color: 'var(--text)' }}>
                  Welcome back
                </h2>
                <p style={{ margin: 0, fontSize: '14.5px', color: 'var(--muted)', lineHeight: 1.55 }}>
                  Sign in with your Google account to create or join collaborative workspaces.
                </p>
              </div>

              {hasGoogleClientId ? (
                <div
                  className="cs-focus-wrap"
                  style={{
                    width: '100%',
                    borderRadius: '10px',
                    overflow: 'hidden',
                    backgroundColor: '#FFFFFF',
                    display: 'flex',
                    justifyContent: 'center'
                  }}
                >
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
                    theme="outline"
                    size="large"
                    shape="rectangular"
                    text="continue_with"
                    logo_alignment="center"
                    width="368"
                  />
                </div>
              ) : (
                <div style={{ fontSize: '12.5px', color: 'var(--warning)' }}>
                  Missing VITE_GOOGLE_CLIENT_ID
                </div>
              )}

              {authError && (
                <div style={{ color: 'var(--danger)', fontSize: '13px' }}>
                  {authError}
                </div>
              )}

              <div style={{
                paddingTop: '16px',
                borderTop: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                fontSize: '13px',
                color: 'var(--muted)'
              }}>
                <div>
                  Starts with 2 free cloud workspaces · Invite teammates anytime.
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <button
                    type="button"
                    onClick={() => setLegalModal('privacy')}
                    className="cs-btn-ghost"
                    style={{ height: '24px', padding: '0 4px', fontSize: '12.5px' }}
                  >
                    Privacy
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setLegalModal('terms')}
                    className="cs-btn-ghost"
                    style={{ height: '24px', padding: '0 4px', fontSize: '12.5px' }}
                  >
                    Terms
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : !isAdmin && (systemStatus.maintenanceMode || Boolean(maintenanceError)) ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div className="cs-modal" style={{ width: '100%', maxWidth: '440px', padding: '32px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--warning)', backgroundColor: 'rgba(251, 191, 36, 0.12)', border: '1px solid rgba(251, 191, 36, 0.35)', padding: '3px 10px', borderRadius: '999px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Maintenance
            </span>
            <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>Scheduled Maintenance</h2>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--muted)', lineHeight: 1.55 }}>
              {maintenanceError || 'CoSync is temporarily undergoing maintenance. Please check back in a few minutes.'}
            </p>
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {systemStatus.announcementText &&
            (systemStatus.announcementAudience === 'all' ||
              (systemStatus.announcementAudience === 'admins' && isAdmin) ||
              (systemStatus.announcementAudience === 'free' && !isAdmin)) && (() => {
              const styleMap = {
                neutral: { bg: 'var(--accent-soft)', color: '#C7D2FE' },
                green: { bg: 'var(--success-soft)', color: 'var(--success)' },
                amber: { bg: 'var(--warning-soft)', color: 'var(--warning)' },
                red: { bg: 'var(--danger-soft)', color: 'var(--danger)' }
              };
              const colors = styleMap[systemStatus.announcementType] || styleMap.neutral;
              return (
                <div style={{
                  padding: '8px 20px',
                  fontSize: '13px',
                  fontWeight: 500,
                  textAlign: 'center',
                  borderBottom: '1px solid var(--border)',
                  backgroundColor: colors.bg,
                  color: colors.color
                }}>
                  {systemStatus.announcementText}
                </div>
              );
            })()}
          <div className="cs-stack-mobile" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          <aside
            className="cs-sidebar-mobile"
            style={{
              width: '272px',
              minWidth: '272px',
              backgroundColor: 'var(--surface)',
              borderRight: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
              padding: '20px 16px',
              overflowY: 'auto'
            }}
          >
            <div data-tour="tour-quota" className="cs-card" style={{ padding: '14px', backgroundColor: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{
                  fontSize: '11.5px',
                  fontWeight: 600,
                  color: isPlus ? '#C7D2FE' : 'var(--text)',
                  backgroundColor: isPlus ? 'var(--accent-soft)' : 'var(--raised)',
                  border: '1px solid var(--border)',
                  padding: '2px 8px',
                  borderRadius: '999px'
                }}>
                  {isPlus ? 'Plus plan' : 'Free plan'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPlansModal(true)}
                  className="cs-btn-ghost"
                  style={{ height: '24px', padding: '0 6px', fontSize: '12px', color: '#A5B4FC' }}
                >
                  See plans
                </button>
              </div>

              {showDashboardSkeleton ? (
                <div className="cs-skeleton" style={{ height: '64px', width: '100%' }} />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', color: 'var(--text)', fontWeight: 500 }}>
                      <span>Workspaces</span>
                      <span>{isPlus ? `${workspaces.length} · Unlimited` : `${workspaces.length} of ${maxWorkspaces}`}</span>
                    </div>
                    {!isPlus && (
                      <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--surface)', borderRadius: '999px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                        <div style={{
                          width: `${workspaces.length === 0 ? 0 : Math.min(100, (workspaces.length / Math.max(1, maxWorkspaces)) * 100)}%`,
                          height: '100%',
                          backgroundColor: isLimitReached ? 'var(--warning)' : 'var(--accent)',
                          transition: 'width 0.25s ease'
                        }} />
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', color: 'var(--text)', fontWeight: 500 }}>
                      <span>Storage</span>
                      <span>{formatBytes(totalStorageBytes)} of {totalStorageMb} MB</span>
                    </div>
                    <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--surface)', borderRadius: '999px', overflow: 'hidden', border: '1px solid var(--border)' }}>
                      <div style={{
                        width: `${totalStorageBytes === 0 ? 0 : Math.max(0.5, Math.min(100, (totalStorageBytes / Math.max(1, activeStorageLimitBytes)) * 100))}%`,
                        height: '100%',
                        backgroundColor: totalStorageBytes >= activeStorageLimitBytes ? 'var(--danger)' : 'var(--accent)',
                        transition: 'width 0.25s ease'
                      }} />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div data-tour="tour-join" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label
                htmlFor="join-room-input"
                style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted)' }}
              >
                Join workspace
              </label>
              <input
                id="join-room-input"
                type="text"
                placeholder="Paste workspace link or ID"
                value={joinInput}
                onChange={(e) => {
                  setJoinInput(e.target.value);
                  if (joinError) setJoinError('');
                }}
                onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
                className="cs-input"
                style={{
                  width: '100%',
                  height: '38px',
                  padding: '0 12px',
                  fontSize: '13px',
                  borderColor: joinError ? 'var(--danger)' : undefined
                }}
              />
              {joinError && (
                <div style={{ fontSize: '12px', color: 'var(--danger)', lineHeight: 1.4 }}>
                  {joinError}
                </div>
              )}
              <button
                onClick={handleJoinRoom}
                disabled={!joinInput.trim() || isJoining}
                className="cs-btn-secondary"
                style={{ width: '100%', height: '36px', fontSize: '13px' }}
              >
                {isJoining ? 'Joining...' : 'Join'}
              </button>
            </div>

            <div
              data-tour="tour-referral"
              className="cs-card"
              style={{
                padding: '14px',
                backgroundColor: 'var(--bg)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text)' }}>
                  Invite friends
                </span>
                <span style={{
                  fontSize: '11.5px',
                  fontWeight: 600,
                  color: referralBonus >= maxReferralBonus ? 'var(--success)' : '#C7D2FE',
                  backgroundColor: referralBonus >= maxReferralBonus ? 'var(--success-soft)' : 'var(--accent-soft)',
                  padding: '2px 7px',
                  borderRadius: '999px'
                }}>
                  {referralBonus >= maxReferralBonus
                    ? `${referralBonus} of ${maxReferralBonus} earned`
                    : `${Math.max(0, maxReferralBonus - referralBonus)} left`}
                </span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--muted)', lineHeight: 1.5 }}>
                Free plan: {baseWorkspacesLimit} workspaces. Invite friends to earn up to {maxReferralBonus} extra slots ({baseWorkspacesLimit + maxReferralBonus} total). Earned {referralBonus} of {maxReferralBonus}.
              </div>
              <button
                onClick={handleCopyReferral}
                disabled={!referralCode}
                className="cs-btn-secondary"
                style={{ width: '100%', height: '32px', fontSize: '12px' }}
              >
                {referralCopied ? 'Invite link copied' : 'Copy invite link'}
              </button>
            </div>

            <div style={{ paddingTop: '14px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '8px', marginTop: 'auto' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted)' }}>
                GitHub integration
              </span>
              {!githubStatusLoaded ? (
                <div className="cs-skeleton" style={{ height: '36px', width: '100%' }} />
              ) : githubExpired ? (
                <div style={{
                  padding: '10px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--warning-soft)',
                  border: '1px solid rgba(251, 191, 36, 0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12.5px', fontWeight: 500, color: 'var(--warning)' }}>
                    <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--warning)', flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {githubUsername ? `@${githubUsername} · ` : ''}Reconnect needed
                    </span>
                  </div>
                  <button
                    onClick={handleConnectGithub}
                    className="cs-btn-primary"
                    style={{ width: '100%', height: '32px', fontSize: '12px' }}
                  >
                    Reconnect GitHub
                  </button>
                </div>
              ) : githubConnected ? (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--bg)',
                  border: '1px solid var(--border)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12.5px', color: 'var(--text)', minWidth: 0 }}>
                    <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--success)', flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      @{githubUsername}
                    </span>
                  </div>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    color: 'var(--success)',
                    backgroundColor: 'var(--success-soft)',
                    padding: '1px 7px',
                    borderRadius: '999px',
                    flexShrink: 0
                  }}>
                    Connected
                  </span>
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
                    Workspaces
                  </h1>
                  <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: '14px' }}>
                    Create, import, and collaborate on workspaces in real time.
                  </p>
                </div>

                <button
                  data-tour="tour-create"
                  onClick={() => openCreateModal('empty', 'blank')}
                  disabled={showDashboardSkeleton || isLimitReached || creationBlocked}
                  title={
                    creationBlocked
                      ? 'Workspace creation is temporarily paused'
                      : isLimitReached
                        ? `Maximum ${maxWorkspaces} workspaces reached — delete one or invite a friend for +1 slot`
                        : 'Create or import a workspace'
                  }
                  className="cs-btn-primary"
                  style={{ height: '40px', padding: '0 18px', fontSize: '14px' }}
                >
                  <span>+ New workspace</span>
                </button>
              </div>

              {!showDashboardSkeleton && workspaces.length > 0 && (
                <div style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '10px',
                  alignItems: 'center',
                  padding: '8px',
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: '10px'
                }}>
                  <input
                    type="text"
                    placeholder="Search workspaces..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="cs-input"
                    style={{ flex: 1, minWidth: '200px', height: '38px', padding: '0 12px', fontSize: '13.5px' }}
                  />
                  <select
                    aria-label="Sort workspaces"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'updated' | 'name')}
                    className="cs-select"
                    style={{ height: '38px', fontSize: '13px', minWidth: '165px' }}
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
                        Quick start
                      </span>
                      <div style={{ fontSize: '18px', fontWeight: 600, color: 'var(--text)' }}>
                        Interactive playground
                      </div>
                      <div style={{ fontSize: '13.5px', color: 'var(--muted)', lineHeight: 1.5 }}>
                        Open a ready-to-edit web workspace with real-time sync and built-in voice chat.
                      </div>
                    </div>
                    <button
                      onClick={handleLaunchSample}
                      disabled={isLaunchingSample}
                      className="cs-btn-primary"
                      style={{ height: '40px', padding: '0 18px', fontSize: '13.5px', flexShrink: 0 }}
                    >
                      {isLaunchingSample ? 'Launching...' : 'Open playground →'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted)' }}>
                      Create a new workspace
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
                      {[
                        { id: 'blank', mode: 'empty' as const, title: 'Blank workspace', desc: 'Empty directory from scratch', tag: 'Empty' },
                        { id: 'react', mode: 'empty' as const, title: 'React + Vite', desc: 'React app with Vite', tag: 'JSX' },
                        { id: 'web', mode: 'empty' as const, title: 'HTML, CSS & JS', desc: 'Static web starter', tag: 'Web' },
                        { id: 'github', mode: 'github' as const, title: 'Import from GitHub', desc: 'Clone within remaining storage', tag: 'Git' }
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
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <TemplateIcon id={card.id} />
                              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>{card.title}</span>
                            </div>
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
                    const langStats = ws.languageStats && ws.languageStats.length > 0
                      ? ws.languageStats.map((s) => ({ ...getLanguageDot(s.language), percent: s.percent }))
                      : (ws.languages || []).map((l) => ({ ...getLanguageDot(l), percent: null as number | null }));

                    return (
                      <div
                        key={ws.roomId}
                        onClick={() => {
                          if (!isEditing) navigate(`/workspace/${ws.roomId}`);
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

                              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '12.5px', color: 'var(--muted)' }}>
                                <span>{ws.fileCount} {ws.fileCount === 1 ? 'file' : 'files'}</span>
                                {typeof ws.totalBytes === 'number' && (
                                  <>
                                    <span>·</span>
                                    <span>{formatBytes(ws.totalBytes)}</span>
                                  </>
                                )}
                                {ws.updatedAt && (
                                  <>
                                    <span>·</span>
                                    <span>Updated {formatRelativeTime(ws.updatedAt)}</span>
                                  </>
                                )}
                                {langStats.length > 0 && ((ws.totalBytes || 0) >= 1024 || ws.fileCount >= 4) && (
                                  <>
                                    <span>·</span>
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                      {langStats.map((dot) => (
                                        <span key={dot.label} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: 'var(--muted)' }}>
                                          <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: dot.color }} />
                                          <span>{dot.label}{dot.percent !== null ? ` ${dot.percent}%` : ''}</span>
                                        </span>
                                      ))}
                                    </span>
                                  </>
                                )}
                              </div>
                            </>
                          )}
                        </div>

                        {!isEditing && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                          >
                            <button
                              onClick={() => handleCopyLink(ws.roomId)}
                              className="cs-btn-ghost"
                              style={{ height: '34px', minWidth: '96px', padding: '0 10px', fontSize: '12.5px', border: '1px solid var(--border)' }}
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

                            <button
                              onClick={() => navigate(`/workspace/${ws.roomId}`)}
                              className="cs-btn-secondary"
                              style={{
                                height: '34px',
                                padding: '0 14px',
                                fontSize: '12.5px',
                                color: '#C7D2FE',
                                borderColor: 'rgba(99, 102, 241, 0.45)',
                                backgroundColor: 'rgba(99, 102, 241, 0.14)'
                              }}
                            >
                              Open →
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
                                      navigate(`/workspace/${ws.roomId}`);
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

              {!showDashboardSkeleton && sharedWorkspaces.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text)' }}>
                      Shared with you
                    </span>
                    <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                      {sharedWorkspaces.length} {sharedWorkspaces.length === 1 ? 'workspace' : 'workspaces'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {sharedWorkspaces.map((ws) => (
                      <div
                        key={ws.roomId}
                        onClick={() => navigate(`/workspace/${ws.roomId}`)}
                        className="cs-card cs-card-interactive"
                        style={{
                          padding: '16px 20px',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '14px'
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '220px', flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '15.5px', fontWeight: 600, color: 'var(--text)' }}>
                              {ws.name}
                            </span>
                            <span style={{
                              fontSize: '11px',
                              fontWeight: 600,
                              color: ws.sharedRole === 'editor' ? '#C7D2FE' : 'var(--warning)',
                              backgroundColor: ws.sharedRole === 'editor' ? 'var(--accent-soft)' : 'var(--warning-soft)',
                              padding: '2px 8px',
                              borderRadius: '999px'
                            }}>
                              {ws.sharedRole === 'editor' ? 'Can edit' : 'View-only'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '12.5px', color: 'var(--muted)' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                              <Avatar name={ws.ownerName} picture={ws.ownerPicture} size={18} />
                              <span>Owner: {ws.ownerName}</span>
                            </span>
                            <span>·</span>
                            <span>{ws.fileCount} {ws.fileCount === 1 ? 'file' : 'files'}</span>
                            {typeof ws.totalBytes === 'number' && (
                              <>
                                <span>·</span>
                                <span>{formatBytes(ws.totalBytes)}</span>
                              </>
                            )}
                            {ws.updatedAt && (
                              <>
                                <span>·</span>
                                <span>Updated {formatRelativeTime(ws.updatedAt)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/workspace/${ws.roomId}`);
                          }}
                          className="cs-btn-secondary"
                          style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
                        >
                          Open →
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!showDashboardSkeleton && workspaces.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--muted)' }}>
                      Create a new workspace
                    </span>
                    {isLimitReached && (
                      <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                        Limit reached ({workspaces.length} of {maxWorkspaces}) — invite a friend for +1 slot
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '10px' }}>
                    {[
                      { id: 'blank', mode: 'empty' as const, title: 'Blank workspace', desc: 'Empty directory from scratch' },
                      { id: 'react', mode: 'empty' as const, title: 'React + Vite', desc: 'React app with Vite' },
                      { id: 'web', mode: 'empty' as const, title: 'HTML, CSS & JS', desc: 'Static web starter' },
                      { id: 'github', mode: 'github' as const, title: 'Import from GitHub', desc: 'Import a GitHub repository' }
                    ].map((tpl) => (
                      <button
                        key={tpl.id}
                        disabled={isLimitReached || creationBlocked}
                        onClick={() => openCreateModal(tpl.mode, tpl.id === 'github' ? 'blank' : tpl.id)}
                        className={`cs-card ${isLimitReached || creationBlocked ? '' : 'cs-card-interactive'}`}
                        style={{
                          padding: '14px',
                          textAlign: 'left',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                          opacity: isLimitReached || creationBlocked ? 0.5 : 1,
                          cursor: isLimitReached || creationBlocked ? 'not-allowed' : 'pointer'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <TemplateIcon id={tpl.id} />
                          <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text)' }}>{tpl.title}</span>
                        </div>
                        <span style={{ fontSize: '12px', color: 'var(--muted)' }}>{tpl.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </main>
          </div>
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
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
              maxHeight: 'calc(100vh - 32px)',
              overflow: 'hidden'
            }}
          >
            <div style={{
              padding: '20px 24px 14px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              flexShrink: 0
            }}>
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
                  { id: 'github', label: 'Import from GitHub' },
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
            </div>

            <div style={{
              padding: '18px 24px',
              overflowY: 'auto',
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}>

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
                            position: 'relative',
                            padding: '10px 12px',
                            borderRadius: '8px',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg)',
                            color: 'var(--text)',
                            textAlign: 'left',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px'
                          }}
                        >
                          <div style={{
                            width: '34px',
                            height: '34px',
                            borderRadius: '7px',
                            backgroundColor: 'var(--surface)',
                            border: '1px solid var(--border)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0
                          }}>
                            <TemplateIcon id={tpl.id} />
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, paddingRight: '18px' }}>
                            <span style={{ fontSize: '13px', fontWeight: 600 }}>{tpl.label}</span>
                            <span style={{ fontSize: '12px', color: 'var(--muted)' }}>{tpl.description}</span>
                          </div>
                          {active && (
                            <span style={{
                              position: 'absolute',
                              top: '8px',
                              right: '8px',
                              width: '16px',
                              height: '16px',
                              borderRadius: '50%',
                              backgroundColor: 'var(--accent)',
                              color: '#FFFFFF',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '10px',
                              fontWeight: 700
                            }}>
                              ✓
                            </span>
                          )}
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
                    onBlur={() => setNameTouched(true)}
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
                      borderColor: (nameValidationError || (nameTouched && !workspaceName.trim())) ? 'var(--danger)' : undefined
                    }}
                  />
                  {(nameValidationError || (nameTouched && !workspaceName.trim())) ? (
                    <span style={{ fontSize: '12px', color: 'var(--danger)' }}>
                      {nameValidationError || 'Workspace name is required'}
                    </span>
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
                    ZIP archive
                  </label>
                  <input
                    ref={zipInputRef}
                    id="zip-file-input"
                    type="file"
                    accept=".zip"
                    onChange={(e) => handleZipFileSelect(e.target.files?.[0] || null)}
                    style={{ display: 'none' }}
                  />
                  <button
                    type="button"
                    onClick={() => zipInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsZipDragOver(true);
                    }}
                    onDragLeave={() => setIsZipDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsZipDragOver(false);
                      const dropped = e.dataTransfer.files?.[0] || null;
                      if (dropped) handleZipFileSelect(dropped);
                    }}
                    className="cs-dropzone"
                    style={{
                      borderColor: isZipDragOver ? 'var(--accent)' : undefined,
                      backgroundColor: isZipDragOver ? 'var(--accent-soft)' : undefined
                    }}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="17 8 12 3 7 8" />
                      <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                    <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                      {zipFileName ? zipFileName : 'Drop a .zip archive here, or click to browse'}
                    </span>
                    <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                      {zipFileName
                        ? `${zipFiles.filter((f) => f.type === 'file').length} files · ${formatBytes(zipTotalBytes)}${zipSkippedCount > 0 ? ` (${zipSkippedCount} skipped)` : ''} · Click or drop to replace`
                        : `ZIP archive · up to ${formatBytes(remainingStorageBytes)} remaining (${totalStorageMb} MB ${isPlus ? 'Plus' : 'Free'} plan).`}
                    </span>
                  </button>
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
                    onBlur={() => setNameTouched(true)}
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
                      borderColor: (nameValidationError || (nameTouched && !workspaceName.trim())) ? 'var(--danger)' : undefined
                    }}
                  />
                  {(nameValidationError || (nameTouched && !workspaceName.trim())) && (
                    <span style={{ fontSize: '12px', color: 'var(--danger)' }}>
                      {nameValidationError || 'Workspace name is required'}
                    </span>
                  )}
                </div>
              </div>
            ) : (githubExpired || reposNeedsReconnect) ? (
              <div style={{
                padding: '22px',
                backgroundColor: 'var(--warning-soft)',
                border: '1px solid rgba(251, 191, 36, 0.38)',
                borderRadius: '10px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: '10px'
              }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--warning)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <div style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--text)' }}>
                  GitHub connection expired{githubUsername ? ` (@${githubUsername})` : ''}
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--muted)', maxWidth: '340px' }}>
                  Reconnect your GitHub account to load repositories and push commits.
                </div>
                <button
                  type="button"
                  onClick={handleConnectGithub}
                  className="cs-btn-primary"
                  style={{ height: '38px', padding: '0 18px', fontSize: '13px', marginTop: '4px' }}
                >
                  Reconnect GitHub
                </button>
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
                  Import public or private repositories within your remaining storage ({formatBytes(remainingStorageBytes)} left) and push commits back.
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
                      className="cs-select"
                      style={{ width: '100%', height: '40px', fontSize: '13px', fontFamily: 'monospace' }}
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
                            {formatBytes(importPreview.totalBytes)} of {formatBytes(importPreview.maxBytes)} remaining ({importPreview.fileCount} files)
                          </span>
                          {importPreview.skippedCount > 0 && (
                            <span style={{ color: 'var(--muted)', fontSize: '12px' }}>
                              {importPreview.skippedCount} skipped
                            </span>
                          )}
                        </div>
                        {importPreview.limitReason && (
                          <div style={{ fontSize: '12px', color: 'var(--danger)' }}>{importPreview.limitReason}</div>
                        )}
                        <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--surface)', borderRadius: '999px', overflow: 'hidden' }}>
                          <div style={{
                            width: `${importPreview.maxBytes <= 0 ? (importPreview.totalBytes > 0 ? 100 : 0) : Math.min(100, (importPreview.totalBytes / importPreview.maxBytes) * 100)}%`,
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
            </div>

            <div style={{
              padding: '14px 24px 18px',
              borderTop: '1px solid var(--border)',
              backgroundColor: 'var(--surface)',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '8px',
              flexShrink: 0
            }}>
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
                    (createMode === 'zip' && (
                      zipFiles.length === 0 ||
                      zipTotalBytes > remainingStorageBytes
                    ))
                  }
                  className="cs-btn-primary"
                  style={{ height: '38px', padding: '0 18px', fontSize: '13px' }}
                >
                  {isCreating ? 'Creating...' : 'Create workspace'}
                </button>
              ) : (githubConnected && !githubExpired && !reposNeedsReconnect) ? (
                <button
                  onClick={handleImportGithub}
                  disabled={
                    isCreating ||
                    !effectiveGithubRepo ||
                    !effectiveGithubRepo.includes('/') ||
                    isPreviewLoading ||
                    Boolean(previewError) ||
                    Boolean(importPreview?.exceedsLimit) ||
                    Boolean(nameValidationError)
                  }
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
        description={`Are you sure you want to permanently delete "${deleteTarget?.name || ''}"? All files in this workspace will be removed.`}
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

      {showPlansModal && (
        <div
          onClick={() => setShowPlansModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 1400
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '620px', padding: '24px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '18px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>CoSync Plans & Quotas</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--muted)' }}>
                  Workspace slots and cloud storage allowances.
                </p>
              </div>
              <button onClick={() => setShowPlansModal(false)} className="cs-btn-ghost" style={{ width: '30px', height: '30px', padding: 0, fontSize: '18px' }}>×</button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '12px' }}>
              <div className="cs-card" style={{ padding: '18px', backgroundColor: 'var(--bg)', borderColor: !isPlus ? 'var(--accent)' : 'var(--border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '15px', fontWeight: 600 }}>Free plan</span>
                  {!isPlus && (
                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#C7D2FE', backgroundColor: 'var(--accent-soft)', padding: '2px 8px', borderRadius: '999px' }}>
                      Current plan
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: '6px', lineHeight: 1.5 }}>
                  <span>• {baseWorkspacesLimit} workspaces included</span>
                  <span>• Up to +{maxReferralBonus} extra slots via friend invites ({baseWorkspacesLimit + maxReferralBonus} total)</span>
                  <span>• {freeTotalStorageMb} MB total cloud storage</span>
                </div>
              </div>

              <div className="cs-card" style={{ padding: '18px', backgroundColor: 'var(--bg)', borderColor: isPlus ? 'var(--accent)' : 'var(--border)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '15px', fontWeight: 600 }}>Plus plan</span>
                  {isPlus && (
                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#C7D2FE', backgroundColor: 'var(--accent-soft)', padding: '2px 8px', borderRadius: '999px' }}>
                      Current plan
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: '6px', lineHeight: 1.5 }}>
                  <span>• Unlimited workspaces</span>
                  <span>• {plusTotalStorageMb} MB total cloud storage</span>
                  <span>• Full remaining storage usable per workspace</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={() => setShowPlansModal(false)} className="cs-btn-secondary" style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {legalModal && (
        <div
          onClick={() => setLegalModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 1400
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '460px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
              </h3>
              <button onClick={() => setLegalModal(null)} className="cs-btn-ghost" style={{ width: '28px', height: '28px', padding: 0 }}>×</button>
            </div>
            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--muted)', lineHeight: 1.6 }}>
              {legalModal === 'privacy'
                ? 'CoSync stores your profile identity (name, email, avatar) from Google Sign-In along with workspace files and optional GitHub OAuth credentials strictly to sync and serve your editing sessions. We do not sell user data or code.'
                : `Free plan accounts include ${baseWorkspacesLimit} workspaces (expandable via friend invites) and up to ${freeTotalStorageMb} MB total cloud storage (${plusTotalStorageMb} MB on Plus). You retain full ownership of all code you create, import, or push to GitHub.`}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={() => setLegalModal(null)} className="cs-btn-secondary" style={{ height: '34px', padding: '0 14px', fontSize: '13px' }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
