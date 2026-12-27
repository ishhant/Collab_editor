import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import JSZip from 'jszip';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Navbar } from '../components/Navbar';
import { Avatar } from '../components/Avatar';
import { ConfirmModal } from '../components/ConfirmModal';
import { OnboardingTour } from '../components/OnboardingTour';
import type { TourStep } from '../components/OnboardingTour';
import { CustomSelect } from '../components/CustomSelect';
import { ThemeModeToggle } from '../components/ThemeModeToggle';
import { useToast } from '../components/Toast';
import { formatBytes, formatRelativeTime } from '../utils/format';
import {
  isLocalBridgeSupported,
  pickLocalDirectory,
  ensureDirectoryPermission,
  scanLocalDirectory,
  setPendingRoomBridge
} from '../utils/localBridge';
import type { LocalDirectoryHandle, LocalBridgeCacheEntry } from '../utils/localBridge';
import {
  BrandMark,
  PlusIcon,
  CopyIcon,
  CheckIcon,
  ArrowRightIcon,
  MoreHorizontalIcon,
  PinIcon,
  EditIcon,
  TrashIcon,
  DownloadIcon,
  UploadIcon,
  GitBranchIcon,
  GithubIcon,
  FileIcon,
  CodeIcon,
  TerminalIcon,
  LayersIcon,
  CloseIcon,
  AlertCircleIcon,
  FolderIcon,
  UsersIcon,
  CompassIcon,
  LinkIcon
} from '../components/Icons';

interface WorkspaceSummary {
  roomId: string;
  shareCode?: string;
  name: string;
  ownerName?: string;
  githubRepo?: string;
  githubBranch?: string;
  isPinned?: boolean;
  isArchived?: boolean;
  isSample?: boolean;
  collaboratorCount?: number;
  collaborators?: Array<{ name: string; picture?: string }>;
  lastOpenedByName?: string;
  lastOpenedAt?: string | null;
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
  skippedReasons?: {
    ignoredPaths: number;
    binaryFiles: number;
    oversizedFiles: number;
  };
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
    description: 'Empty workspace',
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
    description: 'HTML, CSS and JavaScript',
    files: [
      { name: 'index.html', type: 'file', content: '<div class="card">\n  <h1>Hello Web</h1>\n  <p id="msg">Ready to start</p>\n</div>\n' },
      { name: 'styles.css', type: 'file', content: '.card {\n  font-family: system-ui, sans-serif;\n  padding: 20px;\n}\n' },
      { name: 'main.js', type: 'file', content: 'console.log("App started!");\n' }
    ]
  },
  {
    id: 'python',
    label: 'Python',
    description: 'Python script workspace',
    files: [
      { name: 'main.py', type: 'file', content: 'def greet(name):\n    return f"Hello, {name}!"\n\nprint(greet("CoSync"))\n' },
      { name: 'README.md', type: 'file', content: '# Python Workspace\n\nWrite and collaborate on Python code.\n' }
    ]
  }
];

const IGNORED_ZIP_SEGMENTS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', '.venv']);
const BINARY_ZIP_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'pdf', 'zip', 'tar', 'gz', 'rar', '7z',
  'xlsx', 'xls', 'xlsm', 'doc', 'docx', 'ppt', 'pptx', 'avif', 'heic', 'heif', 'tif', 'tiff',
  'exe', 'dll', 'so', 'dylib', 'wasm', 'pyc', 'pyo', 'class', 'jar', 'sqlite', 'sqlite3', 'db', 'bin', 'dat',
  'woff', 'woff2', 'ttf', 'eot', 'otf', 'mp4', 'mp3', 'wav', 'avi', 'mov'
]);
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
    case 'javascriptreact': return { color: '#CA8A04', label: lang === 'javascriptreact' ? 'JSX' : 'JS' };
    case 'typescript':
    case 'typescriptreact': return { color: '#0284C7', label: lang === 'typescriptreact' ? 'TSX' : 'TS' };
    case 'python': return { color: '#2563EB', label: 'Python' };
    case 'html': return { color: '#EA580C', label: 'HTML' };
    case 'css': return { color: '#0D9488', label: 'CSS' };
    case 'json': return { color: '#16A34A', label: 'JSON' };
    case 'markdown': return { color: '#737373', label: 'Markdown' };
    default: return { color: '#737373', label: lang };
  }
};

const TemplateIcon = ({ id }: { id: string }) => {
  const color = 'var(--text-secondary)';
  if (id === 'react') return <CodeIcon size={16} color={color} />;
  if (id === 'web') return <LayersIcon size={16} color={color} />;
  if (id === 'python') return <TerminalIcon size={16} color={color} />;
  if (id === 'github') return <GitBranchIcon size={16} color={color} />;
  if (id === 'local') return <LinkIcon size={16} color={color} />;
  return <FileIcon size={16} color={color} />;
};

const DASHBOARD_TOUR_STEPS: TourStep[] = [
  {
    target: 'tour-quota',
    title: 'Your plan & storage',
    description: 'Track available cloud storage and compare plans.'
  },
  {
    target: 'tour-create',
    title: 'Create or import',
    description: 'Start from a template, upload a ZIP archive, or import from GitHub.'
  },
  {
    target: 'tour-join',
    title: 'Join workspace',
    description: 'Paste invite link or code to join a shared workspace in real time.'
  }
];

export const Home = () => {
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, markTourCompleted, logout } = useAuth();
  const { resolvedTheme } = useTheme();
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPlansModal(false);
        setShowJoinModal(false);
        setShowCreateModal(false);
        setLegalModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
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
  const [activeNav, setActiveNav] = useState<'workspaces' | 'shared' | 'settings'>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'settings' ? 'settings' : 'workspaces';
  });
  const [sourceFilter, setSourceFilter] = useState<'all' | 'github' | 'local' | 'archived'>('all');
  const [showJoinModal, setShowJoinModal] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createMode, setCreateMode] = useState<'empty' | 'github' | 'zip' | 'local'>('empty');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('blank');
  const [workspaceName, setWorkspaceName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [modalError, setModalError] = useState('');

  const [zipFiles, setZipFiles] = useState<Array<{ name: string; type: 'file' | 'folder'; content: string }>>([]);
  const [zipTotalBytes, setZipTotalBytes] = useState(0);
  const [zipSkippedCount, setZipSkippedCount] = useState(0);
  const [zipFileName, setZipFileName] = useState('');
  const [isZipDragOver, setIsZipDragOver] = useState(false);

  const [localFolderHandle, setLocalFolderHandle] = useState<LocalDirectoryHandle | null>(null);
  const [localFolderName, setLocalFolderName] = useState('');
  const [localFiles, setLocalFiles] = useState<Array<{ name: string; type: 'file' | 'folder'; content: string }>>([]);
  const [localBridgeCache, setLocalBridgeCache] = useState<Map<string, LocalBridgeCacheEntry>>(() => new Map());
  const [localTotalBytes, setLocalTotalBytes] = useState(0);
  const [localSkippedCount, setLocalSkippedCount] = useState(0);
  const [localTwoWay, setLocalTwoWay] = useState(true);
  const [isScanningLocal, setIsScanningLocal] = useState(false);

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
  const storagePercent = activeStorageLimitBytes > 0 ? Math.floor((totalStorageBytes / activeStorageLimitBytes) * 100) : 0;
  const showDashboardSkeleton = isAuthLoading || (Boolean(user && token) && !roomsLoadedOnce);

  useEffect(() => {
    document.title = user ? 'Workspaces · CoSync' : 'Sign in · CoSync';
  }, [user]);

  useEffect(() => {
    setNameTouched(false);
    setSubmitAttempted(false);
  }, [createMode, showCreateModal]);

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
        const data = await res.json();
        if (res.ok) {
          setGithubConnected(Boolean(data.connected));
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
  }, [user, token, logout, showToast]);

  const fetchRepos = useCallback(async () => {
    if (!token) return;
    setIsLoadingRepos(true);
    setReposError('');
    setReposNeedsReconnect(false);
    try {
      const res = await fetch(`${API_URL}/api/github/repos`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401 || data.needsReconnect) {
          setReposNeedsReconnect(true);
          setGithubExpired(true);
        }
        setReposError(data.error || 'Failed to load repositories');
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
        if (Array.isArray(data.branches)) {
          const validBranches = data.branches.filter((b: unknown): b is string => typeof b === 'string' && b.trim().length > 0);
          if (validBranches.length > 0) {
            setBranches(validBranches);
            if (!validBranches.includes(selectedBranch)) {
              setSelectedBranch(validBranches[0]);
            }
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

  const startGithubOAuth = (intent: 'login' | 'connect') => {
    if (!GITHUB_CLIENT_ID) {
      showToast('VITE_GITHUB_CLIENT_ID is not configured', 'error');
      return;
    }
    sessionStorage.setItem('github_auth_intent', intent);
    sessionStorage.setItem('github_return_to', '/');
    const redirectUri = `${window.location.origin}/github/callback`;
    const scope = intent === 'login' ? 'repo user:email' : 'repo';
    const url = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scope)}`;
    window.location.href = url;
  };

  const handleConnectGithub = () => startGithubOAuth('connect');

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

  const showRequiredNameError = createMode !== 'github' && !workspaceName.trim() && (nameTouched || submitAttempted);

  const openCreateModal = (mode: 'empty' | 'github' | 'zip' | 'local' = 'empty', templateId = 'blank') => {
    if (isLimitReached || creationBlocked) return;
    setModalError('');
    setWorkspaceName('');
    setNameTouched(false);
    setSubmitAttempted(false);
    setCreateMode(mode);
    setSelectedTemplateId(templateId);
    setZipFiles([]);
    setZipTotalBytes(0);
    setZipSkippedCount(0);
    setZipFileName('');
    setIsZipDragOver(false);
    setLocalFolderHandle(null);
    setLocalFolderName('');
    setLocalFiles([]);
    setLocalBridgeCache(new Map());
    setLocalTotalBytes(0);
    setLocalSkippedCount(0);
    setLocalTwoWay(true);
    setIsScanningLocal(false);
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
      navigate(`/workspace/${data.room.roomId}`, { state: { roomName: data.room.name, shareCode: data.room.shareCode } });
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

  const handleLocalFolderSelect = async () => {
    if (!isLocalBridgeSupported()) {
      setModalError('Local Folder Bridge requires a Chromium browser (Chrome, Edge, or Brave).');
      return;
    }
    setModalError('');
    try {
      const handle = await pickLocalDirectory(localTwoWay ? 'readwrite' : 'read');
      const allowed = await ensureDirectoryPermission(handle, localTwoWay ? 'readwrite' : 'read');
      if (!allowed) {
        setModalError('Permission is required to access the selected folder.');
        return;
      }
      setIsScanningLocal(true);
      const { entries, nextCache, skippedCount, totalBytes } = await scanLocalDirectory(handle, new Map());
      setLocalFolderHandle(handle);
      setLocalFolderName(handle.name);
      setLocalBridgeCache(nextCache);
      setLocalFiles(entries.map((e) => ({ name: e.name, type: e.type, content: e.content })));
      setLocalTotalBytes(totalBytes);
      setLocalSkippedCount(skippedCount);
      if (!workspaceName.trim()) {
        const clean = handle.name.replace(/[^a-zA-Z0-9-_ ]/g, '-').slice(0, 40);
        setWorkspaceName(clean || 'local-workspace');
      }
      if (totalBytes > remainingStorageBytes) {
        setModalError(`Selected folder (${formatBytes(totalBytes)}) exceeds your remaining ${isPlus ? 'Plus' : 'Free'} plan storage (${formatBytes(remainingStorageBytes)} left of ${totalStorageMb} MB).`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setModalError(err instanceof Error ? err.message : 'Failed to open local folder.');
    } finally {
      setIsScanningLocal(false);
    }
  };

  const handleToggleModalTwoWay = async () => {
    const next = !localTwoWay;
    if (next && localFolderHandle) {
      const granted = await ensureDirectoryPermission(localFolderHandle, 'readwrite');
      if (!granted) {
        setModalError('Write permission was denied. Keeping one-way read-only watch.');
        return;
      }
    }
    setModalError('');
    setLocalTwoWay(next);
  };

  const handleCreateWorkspace = async () => {
    setSubmitAttempted(true);
    const err = validateWorkspaceName(workspaceName, true);
    if (err) {
      setModalError(err);
      return;
    }
    if (!token || isCreating || isLimitReached) return;
    if (createMode === 'local' && !localFolderHandle) {
      setModalError('Select a local folder from your PC first.');
      return;
    }

    setIsCreating(true);
    setModalError('');

    const payloadFiles = createMode === 'zip'
      ? zipFiles
      : createMode === 'local'
        ? localFiles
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
          files: payloadFiles,
          source: createMode === 'zip' ? 'zip' : createMode === 'local' ? 'local-bridge' : 'template'
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create workspace');
      }

      if (createMode === 'local' && localFolderHandle) {
        setPendingRoomBridge(data.room.roomId, {
          handle: localFolderHandle,
          twoWay: localTwoWay,
          cache: localBridgeCache,
          syncedCount: localFiles.filter((f) => f.type !== 'folder').length,
          skippedCount: localSkippedCount
        });
      }

      setWorkspaces(prev => [data.room, ...prev]);
      setTotalStorageBytes(prev => prev + (data.room.totalBytes || 0));
      setShowCreateModal(false);
      showToast(createMode === 'local' ? `Workspace linked to "${localFolderName}"` : 'Workspace created');
      navigate(`/workspace/${data.room.roomId}`, { state: { roomName: data.room.name, shareCode: data.room.shareCode } });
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
    setImportProgress(12);
    setModalError('');

    const progressTimer = setInterval(() => {
      setImportProgress((prev) => (prev >= 88 ? prev : prev + Math.max(2, Math.round((90 - prev) * 0.18))));
    }, 380);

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

      setImportProgress(100);
      setWorkspaces(prev => [data.room, ...prev]);
      setTotalStorageBytes(prev => prev + (data.room.totalBytes || 0));
      setShowCreateModal(false);
      showToast(`Imported ${data.room.fileCount} files`);
      navigate(`/workspace/${data.room.roomId}`, { state: { roomName: data.room.name, shareCode: data.room.shareCode } });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to import repository');
    } finally {
      clearInterval(progressTimer);
      setImportProgress(0);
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

  const handleToggleArchive = async (ws: WorkspaceSummary) => {
    if (!token) return;
    setOpenRowMenuId(null);
    try {
      const res = await fetch(`${API_URL}/api/rooms/${ws.roomId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ isArchived: !ws.isArchived })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update workspace');
      }
      setWorkspaces(prev => prev.map(w => (w.roomId === ws.roomId ? data.room : w)));
      showToast(data.room.isArchived ? 'Workspace archived' : 'Restored from archive');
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

  const handleCopyLink = (ws: WorkspaceSummary) => {
    const code = ws.shareCode || ws.roomId;
    const shareUrl = `${window.location.origin}/join/${code}`;
    navigator.clipboard.writeText(shareUrl);
    setCopiedId(ws.roomId);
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

  const extractJoinCode = (rawVal: string) => {
    const raw = rawVal.trim();
    if (!raw) return '';
    const match = raw.match(/\/(?:join|workspace|room)\/([^/?#\s]+)/);
    return (match ? match[1] : raw).trim();
  };

  const joinFormatInvalid = joinInput.trim().length > 0 && (
    /\s/.test(joinInput.trim()) && !joinInput.trim().startsWith('http')
      ? 'Enter a single invite link or workspace code without spaces.'
      : extractJoinCode(joinInput).length < 4
        ? 'Invite code looks too short.'
        : ''
  );

  const handleJoinRoom = async () => {
    const targetCode = extractJoinCode(joinInput);
    if (!targetCode || isJoining || joinFormatInvalid) return;

    if (!token) {
      navigate(`/join/${targetCode}`);
      return;
    }

    setIsJoining(true);
    setJoinError('');
    try {
      const res = await fetch(`${API_URL}/api/join/${encodeURIComponent(targetCode)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setJoinError(data.error || 'Workspace not found or invite link revoked.');
        return;
      }
      setShowJoinModal(false);
      setJoinInput('');
      navigate(`/workspace/${data.roomId}`);
    } catch {
      setJoinError('Unable to verify invite. Try again.');
    } finally {
      setIsJoining(false);
    }
  };

  const activeCount = workspaces.filter((ws) => !ws.isArchived).length;
  const githubCount = workspaces.filter((ws) => !ws.isArchived && Boolean(ws.githubRepo)).length;
  const localCount = workspaces.filter((ws) => !ws.isArchived && !ws.githubRepo).length;
  const archivedCount = workspaces.filter((ws) => Boolean(ws.isArchived)).length;
  const importedRepoSet = new Set(
    workspaces.map((ws) => (ws.githubRepo || '').trim().toLowerCase()).filter(Boolean)
  );

  const filteredWorkspaces = workspaces
    .filter((ws) => {
      if (sourceFilter === 'archived') return Boolean(ws.isArchived);
      if (ws.isArchived) return false;
      if (sourceFilter === 'github') return Boolean(ws.githubRepo);
      if (sourceFilter === 'local') return !ws.githubRepo;
      return true;
    })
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

  const filteredSharedWorkspaces = sharedWorkspaces.filter((ws) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      ws.name.toLowerCase().includes(q) ||
      ws.ownerName.toLowerCase().includes(q) ||
      (ws.githubRepo || '').toLowerCase().includes(q)
    );
  });

  const filteredRepos = repos.filter((r) =>
    r.fullName.toLowerCase().includes(repoSearch.trim().toLowerCase())
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'new' && roomsLoadedOnce && user && !isLimitReached && !creationBlocked) {
      window.history.replaceState({}, '', '/');
      openCreateModal('empty', 'blank');
    } else if (params.get('tab') === 'plans' && roomsLoadedOnce && user) {
      window.history.replaceState({}, '', '/');
      setShowPlansModal(true);
    }
  }, [roomsLoadedOnce, user, isLimitReached, creationBlocked]);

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
          containerMaxWidth="1120px"
          planLabel={isPlus ? 'Plus' : 'Free'}
          storageSummary={roomsLoadedOnce ? `${formatBytes(totalStorageBytes)} / ${totalStorageMb} MB` : ''}
          storageWarningPercent={roomsLoadedOnce && storagePercent > 70 ? storagePercent : null}
          onLogoClick={() => setActiveNav('workspaces')}
          onOpenPlans={user ? () => setShowPlansModal(true) : undefined}
          onOpenSettings={user ? () => setActiveNav('settings') : undefined}
          onLogout={user ? logout : undefined}
          centerSearch={user ? {
            value: searchQuery,
            onChange: (val) => {
              setSearchQuery(val);
              if (activeNav === 'settings') setActiveNav('workspaces');
            },
            placeholder: 'Search workspaces...'
          } : undefined}
        />
      )}

      {isAuthLoading ? (
        <div style={{ flex: 1, overflow: 'hidden' }}>
          <div style={{ maxWidth: '1120px', padding: '24px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="cs-skeleton" style={{ height: '38px', width: '100%' }} />
            <div className="cs-skeleton" style={{ height: '64px', width: '100%' }} />
            <div className="cs-skeleton" style={{ height: '64px', width: '100%' }} />
          </div>
        </div>
      ) : !user ? (
        <div style={{
          flex: 1,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--bg)'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 24px',
            flexShrink: 0
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <BrandMark size={28} />
              <span style={{ fontSize: '16px', fontWeight: 600, letterSpacing: '-0.25px', color: 'var(--text)' }}>
                CoSync
              </span>
            </div>
            <ThemeModeToggle compact fullWidth={false} />
          </div>

          <div style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px 48px 48px'
          }}>
          <div className="cs-auth-split">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <h1 style={{ margin: 0, fontSize: '42px', fontWeight: 600, lineHeight: 1.12, letterSpacing: '-1px', color: 'var(--text)' }}>
                  Code together,
                  <br />
                  without setup friction.
                </h1>
                <p style={{ margin: 0, fontSize: '16px', color: 'var(--text-secondary)', lineHeight: 1.6, maxWidth: '540px' }}>
                  Open cloud workspaces in seconds with live cursor sync, built-in voice chat, and two-way GitHub repository integration.
                </p>
              </div>

              <div className="cs-auth-preview" style={{
                backgroundColor: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                overflow: 'hidden',
                boxShadow: 'var(--shadow-popover)'
              }}>
                <div style={{
                  height: '38px',
                  padding: '0 14px',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: 'var(--surface-muted)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: 'var(--border-strong)' }} />
                      <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: 'var(--border-strong)' }} />
                      <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: 'var(--border-strong)' }} />
                    </div>
                    <span style={{ fontSize: '12.5px', fontFamily: 'monospace', color: 'var(--text)', fontWeight: 500 }}>
                      src/collab.ts
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="cs-pill">
                      Preview
                    </span>
                    <span className="cs-pill" style={{ color: 'var(--text-muted)' }}>
                      Sample · 2 teammates
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', backgroundColor: 'var(--surface)' }}>
                  <div style={{
                    width: '148px',
                    borderRight: '1px solid var(--border)',
                    backgroundColor: 'var(--bg)',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    fontSize: '12px',
                    fontFamily: 'monospace'
                  }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', fontFamily: 'inherit', marginBottom: '4px' }}>
                      Files
                    </span>
                    <div style={{ padding: '4px 8px', borderRadius: '5px', backgroundColor: 'var(--surface-hover)', color: 'var(--text)', fontWeight: 500 }}>
                      collab.ts
                    </div>
                    <div style={{ padding: '4px 8px', color: 'var(--text-muted)' }}>
                      voice.ts
                    </div>
                    <div style={{ padding: '4px 8px', color: 'var(--text-muted)' }}>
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
                    color: resolvedTheme === 'dark' ? '#E6EDF3' : '#1F2328',
                    overflowX: 'auto'
                  }}>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: 'var(--text-muted)', userSelect: 'none', width: '14px', textAlign: 'right' }}>1</span>
                      <span><span style={{ color: resolvedTheme === 'dark' ? '#FF7B72' : '#CF222E' }}>export function</span> <span style={{ color: resolvedTheme === 'dark' ? '#79C0FF' : '#953800' }}>syncWorkspace</span>(roomId: <span style={{ color: resolvedTheme === 'dark' ? '#79C0FF' : '#0550AE' }}>string</span>) {'{'}</span>
                    </div>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: 'var(--text-muted)', userSelect: 'none', width: '14px', textAlign: 'right' }}>2</span>
                      <span>  <span style={{ color: resolvedTheme === 'dark' ? '#FF7B72' : '#CF222E' }}>const</span> session = <span style={{ color: resolvedTheme === 'dark' ? '#79C0FF' : '#953800' }}>connectSocket</span>(roomId);</span>
                    </div>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: 'var(--text-muted)', userSelect: 'none', width: '14px', textAlign: 'right' }}>3</span>
                      <span>  <span style={{ color: resolvedTheme === 'dark' ? '#FF7B72' : '#CF222E' }}>const</span> voice = <span style={{ color: resolvedTheme === 'dark' ? '#79C0FF' : '#953800' }}>joinAudioChannel</span>(roomId);</span>
                    </div>
                    <div style={{ backgroundColor: 'var(--accent-soft)', borderRadius: '4px', padding: '0 6px', margin: '0 -6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ display: 'flex', gap: '16px' }}>
                        <span style={{ color: 'var(--accent)', userSelect: 'none', width: '14px', textAlign: 'right' }}>4</span>
                        <span>  session.<span style={{ color: resolvedTheme === 'dark' ? '#79C0FF' : '#953800' }}>broadcastEdits</span>(<span style={{ color: resolvedTheme === 'dark' ? '#A5D6FF' : '#0A3069' }}>'live'</span>);</span>
                      </span>
                      <span style={{ fontSize: '12px', color: '#FFFFFF', backgroundColor: 'var(--accent)', padding: '1px 7px', borderRadius: '4px', fontWeight: 500 }}>
                        Ishant · editing
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: 'var(--text-muted)', userSelect: 'none', width: '14px', textAlign: 'right' }}>5</span>
                      <span>  <span style={{ color: resolvedTheme === 'dark' ? '#FF7B72' : '#CF222E' }}>return</span> {'{'} session, voice {'}'};</span>
                    </div>
                    <div style={{ display: 'flex', gap: '16px' }}>
                      <span style={{ color: 'var(--text-muted)', userSelect: 'none', width: '14px', textAlign: 'right' }}>6</span>
                      <span>{'}'}</span>
                    </div>
                  </pre>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--accent)' }} />
                  Live cursor presence
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--success-dot)' }} />
                  Push-to-talk voice chat
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--text)' }} />
                  GitHub branch sync
                </span>
              </div>
            </div>

            <div
              className="cs-modal"
              style={{
                width: '100%',
                padding: '36px 32px',
                display: 'flex',
                flexDirection: 'column',
                gap: '22px'
              }}
            >
              {Boolean(localStorage.getItem('pendingReferralCode')) && (
                <div className="cs-pill" style={{ alignSelf: 'flex-start' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--accent)' }} />
                  You have been invited — sign in to continue
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <h2 style={{ margin: 0, fontSize: '24px', fontWeight: 600, letterSpacing: '-0.45px', color: 'var(--text)' }}>
                  Welcome back
                </h2>
                <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  Sign in with Google or GitHub to create and join collaborative workspaces.
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {hasGoogleClientId ? (
                  <div
                    className="cs-focus-wrap"
                    style={{
                      width: '100%',
                      borderRadius: '6px',
                      border: '1px solid var(--border)',
                      overflow: 'hidden',
                      backgroundColor: resolvedTheme === 'dark' ? '#131314' : '#FFFFFF',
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
                      theme={resolvedTheme === 'dark' ? 'filled_black' : 'outline'}
                      size="large"
                      shape="rectangular"
                      text="continue_with"
                      logo_alignment="center"
                      width="374"
                    />
                  </div>
                ) : (
                  <div style={{ fontSize: '12.5px', color: 'var(--warning-text)' }}>
                    Missing VITE_GOOGLE_CLIENT_ID
                  </div>
                )}

                {GITHUB_CLIENT_ID && (
                  <button
                    type="button"
                    onClick={() => startGithubOAuth('login')}
                    className="cs-btn-secondary"
                    style={{ width: '100%', height: '40px', fontSize: '13.5px', gap: '8px' }}
                  >
                    <GithubIcon size={15} />
                    <span>Continue with GitHub</span>
                  </button>
                )}
              </div>

              {authError && (
                <div style={{ color: 'var(--danger-text)', fontSize: '13px' }}>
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
                color: 'var(--text-muted)'
              }}>
                <div style={{ lineHeight: 1.5 }}>
                  Free plan includes {baseWorkspacesLimit} workspaces & {freeTotalStorageMb} MB storage. Plus (Early Access) adds unlimited workspaces & {plusTotalStorageMb} MB.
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
        </div>
      ) : !isAdmin && (systemStatus.maintenanceMode || Boolean(maintenanceError)) ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div className="cs-modal" style={{ width: '100%', maxWidth: '440px', padding: '32px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center' }}>
            <span className="cs-pill">
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--warning-dot)' }} />
              Maintenance
            </span>
            <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>Scheduled maintenance</h2>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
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
              const clsMap = {
                neutral: 'cs-callout-neutral',
                green: 'cs-callout-success',
                amber: 'cs-callout-warning',
                red: 'cs-callout-danger'
              };
              const cls = clsMap[systemStatus.announcementType] || clsMap.neutral;
              return (
                <div
                  className={cls}
                  style={{
                    padding: '8px 20px',
                    fontSize: '13px',
                    fontWeight: 500,
                    textAlign: 'center',
                    borderLeft: 'none',
                    borderRight: 'none',
                    borderTop: 'none'
                  }}
                >
                  {systemStatus.announcementText}
                </div>
              );
            })()}

          <main
            ref={menuContainerRef}
            style={{
              flex: 1,
              overflowY: 'auto'
            }}
          >
            <div
              style={{
                maxWidth: '1120px',
                padding: '24px 24px 40px',
                margin: '0 auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px'
              }}
            >
              <div style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                borderBottom: '1px solid var(--border)',
                paddingBottom: '8px'
              }}>
                <nav style={{ display: 'flex', alignItems: 'center', gap: '22px' }}>
                  {[
                    { id: 'workspaces' as const, label: 'Workspaces', icon: <FolderIcon size={15} /> },
                    { id: 'shared' as const, label: 'Shared with me', icon: <UsersIcon size={15} /> }
                  ].map((item) => {
                    const isActive = activeNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveNav(item.id)}
                        style={{
                          height: '45px',
                          padding: '0 2px 9px',
                          background: 'transparent',
                          border: 'none',
                          borderBottom: `2px solid ${isActive ? 'var(--accent)' : 'transparent'}`,
                          marginBottom: '-9px',
                          color: isActive ? 'var(--text)' : 'var(--text-secondary)',
                          fontSize: '13.5px',
                          fontWeight: isActive ? 500 : 400,
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '7px',
                          transition: 'color 0.12s ease'
                        }}
                      >
                        <span style={{ display: 'inline-flex', color: isActive ? 'var(--text)' : 'var(--text-secondary)' }}>
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>

                {activeNav === 'settings' ? (
                  <button
                    type="button"
                    onClick={() => setActiveNav('workspaces')}
                    className="cs-btn-secondary"
                    style={{ height: '36px', padding: '0 13px', fontSize: '13px' }}
                  >
                    Back to workspaces
                  </button>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {activeNav === 'workspaces' && !showDashboardSkeleton && workspaces.length > 0 && (
                      <>
                        <CustomSelect
                          ariaLabel="Filter workspaces"
                          value={sourceFilter}
                          onChange={(val) => setSourceFilter(val as 'all' | 'github' | 'local' | 'archived')}
                          menuAlign="right"
                          style={{ height: '36px', fontSize: '13px', width: '140px' }}
                          options={[
                            { value: 'all', label: `All (${activeCount})` },
                            { value: 'github', label: `GitHub (${githubCount})` },
                            { value: 'local', label: `Local (${localCount})` },
                            ...(archivedCount > 0 || sourceFilter === 'archived'
                              ? [{ value: 'archived', label: `Archived (${archivedCount})` }]
                              : [])
                          ]}
                        />
                        <CustomSelect
                          ariaLabel="Sort workspaces"
                          value={sortBy}
                          onChange={(val) => setSortBy(val as 'updated' | 'name')}
                          menuAlign="right"
                          style={{ height: '36px', fontSize: '13px', width: '132px' }}
                          options={[
                            { value: 'updated', label: 'Recent' },
                            { value: 'name', label: 'Name (A–Z)' }
                          ]}
                        />
                      </>
                    )}
                    <button
                      data-tour="tour-join"
                      type="button"
                      onClick={() => {
                        setJoinError('');
                        setShowJoinModal(true);
                      }}
                      className="cs-btn-secondary"
                      style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
                    >
                      Join
                    </button>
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
                      style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
                    >
                      <PlusIcon size={15} />
                      <span>New workspace</span>
                    </button>
                  </div>
                )}
              </div>

              <div key={activeNav} className="cs-view-enter" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

              {activeNav === 'settings' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div className="cs-card" style={{ padding: '16px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>Appearance</div>
                      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        Switch between dark, light, or system appearance.
                      </div>
                    </div>
                    <ThemeModeToggle compact fullWidth={false} />
                  </div>

                  <div className="cs-card" style={{ padding: '16px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>GitHub integration</div>
                      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {!githubStatusLoaded
                          ? 'Checking GitHub connection...'
                          : githubExpired
                            ? `Connection expired for @${githubUsername || 'GitHub'}. Reconnect to import or push changes.`
                            : githubConnected
                              ? `Connected as @${githubUsername}. Ready for imports and commits.`
                              : 'Link your GitHub account to import repositories and push commits.'}
                      </div>
                    </div>
                    {!githubStatusLoaded ? (
                      <div className="cs-skeleton" style={{ width: '110px', height: '34px' }} />
                    ) : githubExpired ? (
                      <button onClick={handleConnectGithub} className="cs-btn-primary" style={{ height: '34px', padding: '0 14px', fontSize: '13px' }}>
                        Reconnect GitHub
                      </button>
                    ) : githubConnected ? (
                      <button
                        onClick={handleDisconnectGithub}
                        className="cs-btn-secondary"
                        style={{
                          height: '34px',
                          padding: '0 14px',
                          fontSize: '13px',
                          borderColor: 'var(--danger-border)',
                          color: 'var(--danger-text)'
                        }}
                      >
                        Disconnect
                      </button>
                    ) : (
                      <button onClick={handleConnectGithub} className="cs-btn-secondary" style={{ height: '34px', padding: '0 14px', fontSize: '13px' }}>
                        <GithubIcon size={15} />
                        <span>Connect GitHub</span>
                      </button>
                    )}
                  </div>

                  <div className="cs-card" style={{ padding: '16px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>Plan & storage</div>
                      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        {isPlus ? 'Plus plan (Early Access)' : 'Free plan'} · {formatBytes(totalStorageBytes)} of {totalStorageMb} MB used
                      </div>
                    </div>
                    <button onClick={() => setShowPlansModal(true)} className="cs-btn-secondary" style={{ height: '34px', padding: '0 14px', fontSize: '13px' }}>
                      Compare plans
                    </button>
                  </div>

                  <div className="cs-card" style={{ padding: '16px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>Refer teammates</span>
                        {!isPlus && referralBonus < maxReferralBonus && (
                          <span className="cs-pill">+{maxReferralBonus - referralBonus} slots left</span>
                        )}
                      </div>
                      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        Invite your teammates to CoSync.{!isPlus ? ' Each friend unlocks +1 workspace slot on the Free plan.' : ''}
                      </div>
                    </div>
                    <button
                      onClick={handleCopyReferral}
                      disabled={!referralCode}
                      className="cs-btn-secondary"
                      style={{ height: '34px', padding: '0 14px', fontSize: '13px' }}
                    >
                      {referralCopied ? <CheckIcon size={14} color="var(--success-dot)" /> : <CopyIcon size={14} />}
                      <span>{referralCopied ? 'Invite link copied' : 'Copy invite link'}</span>
                    </button>
                  </div>

                  <div className="cs-card" style={{ padding: '16px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>Product tour</div>
                      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                        Take a quick walkthrough of workspaces, invites, and real-time sync.
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setActiveNav('workspaces');
                        setShowTour(true);
                      }}
                      className="cs-btn-secondary"
                      style={{ height: '34px', padding: '0 14px', fontSize: '13px' }}
                    >
                      <CompassIcon size={15} />
                      <span>Start tour</span>
                    </button>
                  </div>
                </div>
              ) : activeNav === 'shared' ? (
                showDashboardSkeleton ? (
                  <div className="cs-card" style={{ display: 'flex', flexDirection: 'column' }}>
                    {[0, 1].map((n) => (
                      <div key={n} style={{ height: '64px', padding: '0 16px', display: 'flex', alignItems: 'center', gap: '16px', borderBottom: n === 0 ? '1px solid var(--border)' : 'none' }}>
                        <div className="cs-skeleton" style={{ height: '16px', width: '180px' }} />
                        <div className="cs-skeleton" style={{ height: '14px', width: '80px', marginLeft: 'auto' }} />
                      </div>
                    ))}
                  </div>
                ) : filteredSharedWorkspaces.length === 0 ? (
                  <div className="cs-card" style={{ padding: '44px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
                    <div style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text)' }}>
                      {searchQuery.trim() ? `No shared workspaces match "${searchQuery}".` : 'No shared workspaces yet.'}
                    </div>
                    <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                      {searchQuery.trim() ? 'Try a different search query.' : 'Ask a teammate for an invite link, or use Join in the header.'}
                    </div>
                    {searchQuery.trim() && (
                      <button onClick={() => setSearchQuery('')} className="cs-btn-secondary" style={{ height: '32px', padding: '0 12px', fontSize: '12.5px', marginTop: '4px' }}>
                        Clear search
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="cs-card" style={{ display: 'flex', flexDirection: 'column', overflow: 'visible' }}>
                    <div
                      className="cs-ws-grid"
                      style={{
                        height: '38px',
                        padding: '0 16px',
                        borderBottom: '1px solid var(--border)',
                        fontSize: '11.5px',
                        fontWeight: 600,
                        letterSpacing: '0.04em',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      <span>NAME</span>
                      <span className="cs-ws-col-hide-mobile">LANGUAGE</span>
                      <span className="cs-ws-col-hide-mobile">ACCESS</span>
                      <span>UPDATED</span>
                      <span />
                    </div>
                    {filteredSharedWorkspaces.map((ws, idx) => {
                      const isLast = idx === filteredSharedWorkspaces.length - 1;
                      const langStats = ws.languageStats && ws.languageStats.length > 0
                        ? ws.languageStats.map((s) => ({ ...getLanguageDot(s.language), percent: s.percent }))
                        : (ws.languages || []).map((l) => ({ ...getLanguageDot(l), percent: null as number | null }));
                      const primaryLang = langStats.length > 0 ? langStats[0] : null;
                      return (
                        <div
                          key={ws.roomId}
                          onClick={() => navigate(`/workspace/${ws.roomId}`, { state: { roomName: ws.name, shareCode: ws.shareCode } })}
                          className="cs-ws-grid cs-list-row"
                          style={{
                            height: '64px',
                            padding: '0 16px',
                            cursor: 'pointer',
                            borderBottom: isLast ? 'none' : '1px solid var(--border)',
                            borderRadius: isLast ? '0 0 8px 8px' : 0
                          }}
                        >
                          <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <Avatar name={ws.ownerName} picture={ws.ownerPicture} size={26} />
                            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span className="cs-ws-name-link" style={{ fontSize: '14px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {ws.name}
                              </span>
                              <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {ws.ownerName}
                                {ws.fileCount > 0 ? ` · ${ws.fileCount} ${ws.fileCount === 1 ? 'file' : 'files'}` : ''}
                              </span>
                            </div>
                          </div>

                          <div className="cs-ws-col-hide-mobile" style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                            {primaryLang ? (
                              <>
                                <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: primaryLang.color, flexShrink: 0 }} />
                                <span style={{ color: 'var(--text)' }}>{primaryLang.label}</span>
                              </>
                            ) : (
                              <span style={{ color: 'var(--text-disabled)' }}>—</span>
                            )}
                          </div>

                          <div className="cs-ws-col-hide-mobile" style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                            {ws.sharedRole === 'editor' ? 'Can edit' : 'View-only'}
                          </div>

                          <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                            {formatRelativeTime(ws.updatedAt)}
                          </div>

                          <div />
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                <>
                  {showDashboardSkeleton ? (
                    <div className="cs-card" style={{ display: 'flex', flexDirection: 'column' }}>
                      {[0, 1, 2].map((n) => (
                        <div
                          key={n}
                          style={{
                            height: '64px',
                            padding: '0 16px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '16px',
                            borderBottom: n < 2 ? '1px solid var(--border)' : 'none'
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div className="cs-skeleton" style={{ height: '14px', width: '160px' }} />
                            <div className="cs-skeleton" style={{ height: '12px', width: '96px' }} />
                          </div>
                          <div className="cs-skeleton cs-ws-col-hide-mobile" style={{ height: '14px', width: '70px' }} />
                          <div className="cs-skeleton cs-ws-col-hide-mobile" style={{ height: '14px', width: '80px' }} />
                          <div className="cs-skeleton" style={{ height: '14px', width: '48px' }} />
                        </div>
                      ))}
                    </div>
                  ) : workspaces.length === 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                      <div
                        className="cs-card"
                        style={{
                          padding: '22px 24px',
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '16px'
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '560px' }}>
                          <span className="cs-pill" style={{ alignSelf: 'flex-start' }}>
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--accent)' }} />
                            Quick start
                          </span>
                          <div style={{ fontSize: '17px', fontWeight: 600, color: 'var(--text)' }}>
                            Interactive playground
                          </div>
                          <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                            Open a ready-to-edit web workspace with real-time sync and built-in voice chat.
                          </div>
                        </div>
                        <button
                          onClick={handleLaunchSample}
                          disabled={isLaunchingSample}
                          className="cs-btn-primary"
                          style={{ height: '38px', padding: '0 16px', fontSize: '13.5px', flexShrink: 0 }}
                        >
                          <span>{isLaunchingSample ? 'Launching...' : 'Open playground'}</span>
                          <ArrowRightIcon size={15} />
                        </button>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                          Start from a template
                        </span>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                          {[
                            { id: 'blank', mode: 'empty' as const, title: 'Blank workspace', desc: 'Empty workspace' },
                            { id: 'react', mode: 'empty' as const, title: 'React + Vite', desc: 'React app with Vite' },
                            { id: 'web', mode: 'empty' as const, title: 'HTML, CSS & JS', desc: 'HTML, CSS and JavaScript' },
                            { id: 'github', mode: 'github' as const, title: 'Import from GitHub', desc: 'Clone a repository' },
                            { id: 'local', mode: 'local' as const, title: 'Connect local folder', desc: 'Sync edits with your PC' }
                          ].map((card) => (
                            <button
                              key={card.id}
                              onClick={() => openCreateModal(card.mode, card.id === 'github' || card.id === 'local' ? 'blank' : card.id)}
                              className="cs-card cs-card-interactive"
                              style={{
                                padding: '14px 16px',
                                textAlign: 'left',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <TemplateIcon id={card.id} />
                                <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text)' }}>{card.title}</span>
                              </div>
                              <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>{card.desc}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : filteredWorkspaces.length === 0 ? (
                    <div className="cs-card" style={{ padding: '40px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                      <div style={{ color: 'var(--text)', fontSize: '14px', fontWeight: 500 }}>
                        {searchQuery.trim()
                          ? `No workspaces match "${searchQuery}".`
                          : sourceFilter === 'github'
                            ? 'No GitHub-linked workspaces.'
                            : sourceFilter === 'local'
                              ? 'No local workspaces.'
                              : sourceFilter === 'archived'
                                ? 'No archived workspaces.'
                                : 'No workspaces found.'}
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        {searchQuery.trim() && (
                          <button
                            onClick={() => setSearchQuery('')}
                            className="cs-btn-secondary"
                            style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
                          >
                            Clear search
                          </button>
                        )}
                        {sourceFilter !== 'all' && (
                          <button
                            onClick={() => setSourceFilter('all')}
                            className="cs-btn-secondary"
                            style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
                          >
                            Show all
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="cs-card" style={{ display: 'flex', flexDirection: 'column', overflow: 'visible' }}>
                      <div
                        className="cs-ws-grid"
                        style={{
                          height: '38px',
                          padding: '0 16px',
                          borderBottom: '1px solid var(--border)',
                          fontSize: '11.5px',
                          fontWeight: 600,
                          letterSpacing: '0.04em',
                          color: 'var(--text-secondary)'
                        }}
                      >
                        <span>NAME</span>
                        <span className="cs-ws-col-hide-mobile">LANGUAGE</span>
                        <span className="cs-ws-col-hide-mobile">SOURCE</span>
                        <span>UPDATED</span>
                        <span />
                      </div>

                      {filteredWorkspaces.map((ws, idx) => {
                        const isEditing = editingRoomId === ws.roomId;
                        const isLast = idx === filteredWorkspaces.length - 1;
                        const isSampleWorkspace = Boolean(ws.isSample);
                        const collaborators = ws.collaborators || [];
                        const langStats = ws.languageStats && ws.languageStats.length > 0
                          ? ws.languageStats.map((s) => ({ ...getLanguageDot(s.language), percent: s.percent }))
                          : (ws.languages || []).map((l) => ({ ...getLanguageDot(l), percent: null as number | null }));
                        const primaryLang = langStats.length > 0 ? langStats[0] : null;
                        const langTooltip = langStats.length > 0
                          ? langStats.map((l) => `${l.label}${l.percent !== null ? ` ${l.percent}%` : ''}`).join(' · ')
                          : undefined;
                        const sizeLabel = (ws.totalBytes || 0) > 0 ? formatBytes(ws.totalBytes || 0) : '';
                        const filesLabel = ws.fileCount > 0 ? `${ws.fileCount} ${ws.fileCount === 1 ? 'file' : 'files'}` : '';
                        const subMeta = [filesLabel, sizeLabel].filter(Boolean).join(' · ');

                        return (
                          <div
                            key={ws.roomId}
                            onClick={() => {
                              if (!isEditing) navigate(`/workspace/${ws.roomId}`, { state: { roomName: ws.name, shareCode: ws.shareCode } });
                            }}
                            className={isEditing ? 'cs-ws-grid' : 'cs-ws-grid cs-list-row'}
                            style={{
                              height: '64px',
                              padding: '0 16px',
                              position: 'relative',
                              cursor: isEditing ? 'default' : 'pointer',
                              borderBottom: isLast ? 'none' : '1px solid var(--border)',
                              borderRadius: isLast ? '0 0 8px 8px' : 0
                            }}
                          >
                            {isEditing ? (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '8px', maxWidth: '520px' }}
                              >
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
                                    height: '34px',
                                    padding: '0 10px',
                                    fontSize: '13.5px',
                                    borderColor: renameError ? 'var(--danger-dot)' : undefined
                                  }}
                                />
                                <button
                                  onClick={() => handleRenameWorkspace(ws.roomId)}
                                  disabled={Boolean(validateWorkspaceName(editingName, true))}
                                  className="cs-btn-primary"
                                  style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
                                >
                                  Save
                                </button>
                                <button
                                  onClick={() => {
                                    setEditingRoomId(null);
                                    setRenameError('');
                                  }}
                                  className="cs-btn-secondary"
                                  style={{ height: '34px', padding: '0 12px', fontSize: '12.5px' }}
                                >
                                  Cancel
                                </button>
                                {renameError && (
                                  <span style={{ fontSize: '12px', color: 'var(--danger-text)', whiteSpace: 'nowrap' }}>{renameError}</span>
                                )}
                              </div>
                            ) : (
                              <>
                                <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                    <span className="cs-ws-name-link" style={{ fontSize: '14px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {ws.name}
                                    </span>
                                    {ws.isPinned && (
                                      <span title="Pinned" style={{ display: 'inline-flex', flexShrink: 0 }}>
                                        <PinIcon size={12} color="var(--text-secondary)" />
                                      </span>
                                    )}
                                    {isSampleWorkspace && (
                                      <span className="cs-pill" style={{ flexShrink: 0, padding: '1px 7px', fontSize: '11px' }}>
                                        Sample
                                      </span>
                                    )}
                                    {collaborators.length > 0 && (
                                      <div
                                        title={collaborators.map((c) => c.name).join(', ')}
                                        style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
                                      >
                                        {collaborators.slice(0, 3).map((collab, cIdx) => (
                                          <div
                                            key={`${collab.name}-${cIdx}`}
                                            style={{
                                              marginLeft: cIdx === 0 ? 0 : '-5px',
                                              borderRadius: '50%',
                                              border: '1.5px solid var(--surface)',
                                              display: 'inline-flex'
                                            }}
                                          >
                                            <Avatar name={collab.name} picture={collab.picture} size={18} />
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                  {subMeta && (
                                    <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {subMeta}
                                    </div>
                                  )}
                                </div>

                                <div
                                  className="cs-ws-col-hide-mobile"
                                  title={langTooltip}
                                  style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '13px', color: 'var(--text-secondary)' }}
                                >
                                  {primaryLang ? (
                                    <>
                                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: primaryLang.color, flexShrink: 0 }} />
                                      <span style={{ color: 'var(--text)' }}>{primaryLang.label}</span>
                                    </>
                                  ) : (
                                    <span style={{ color: 'var(--text-disabled)' }}>—</span>
                                  )}
                                </div>

                                <div
                                  className="cs-ws-col-hide-mobile"
                                  title={ws.githubRepo ? `${ws.githubRepo} (${ws.githubBranch || 'main'})` : 'Not linked to GitHub'}
                                  style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--text-secondary)', minWidth: 0 }}
                                >
                                  {ws.githubRepo ? (
                                    <>
                                      <GithubIcon size={13} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text)', fontFamily: 'monospace' }}>
                                        {ws.githubBranch || 'main'}
                                      </span>
                                    </>
                                  ) : (
                                    <span style={{ color: 'var(--text-muted)' }}>Not linked</span>
                                  )}
                                </div>

                                <div
                                  title={ws.lastOpenedByName ? `Last opened by ${ws.lastOpenedByName}` : undefined}
                                  style={{ fontSize: '12.5px', color: 'var(--text-secondary)', fontWeight: 500, whiteSpace: 'nowrap' }}
                                >
                                  {formatRelativeTime(ws.updatedAt)}
                                </div>

                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="cs-row-actions"
                                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}
                                >
                                  <button
                                    onClick={() => handleCopyLink(ws)}
                                    title={copiedId === ws.roomId ? 'Copied!' : 'Copy invite link'}
                                    aria-label="Copy invite link"
                                    className="cs-btn-ghost cs-row-hover-reveal"
                                    style={{ width: '28px', height: '28px', padding: 0 }}
                                  >
                                    {copiedId === ws.roomId ? (
                                      <CheckIcon size={14} color="var(--success-dot)" />
                                    ) : (
                                      <CopyIcon size={14} />
                                    )}
                                  </button>

                                  <div style={{ position: 'relative' }}>
                                    <button
                                      onClick={() => setOpenRowMenuId(prev => (prev === ws.roomId ? null : ws.roomId))}
                                      title="Workspace actions"
                                      aria-label="Workspace actions"
                                      className="cs-btn-ghost"
                                      style={{ width: '28px', height: '28px', padding: 0 }}
                                    >
                                      <MoreHorizontalIcon size={16} />
                                    </button>

                                    {openRowMenuId === ws.roomId && (
                                      <div
                                        className="cs-popover"
                                        style={{
                                          position: 'absolute',
                                          top: '34px',
                                          right: 0,
                                          width: '176px',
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
                                            navigate(`/workspace/${ws.roomId}`, { state: { roomName: ws.name, shareCode: ws.shareCode } });
                                          }}
                                          className="cs-nav-item"
                                          style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <FolderIcon size={14} color="var(--text-secondary)" />
                                          <span>Open editor</span>
                                        </button>
                                        <button
                                          onClick={() => {
                                            handleCopyLink(ws);
                                            setOpenRowMenuId(null);
                                          }}
                                          className="cs-nav-item"
                                          style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <CopyIcon size={14} color="var(--text-secondary)" />
                                          <span>Copy invite link</span>
                                        </button>
                                        <button
                                          onClick={() => handleTogglePin(ws)}
                                          className="cs-nav-item"
                                          style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <PinIcon size={14} color="var(--text-secondary)" />
                                          <span>{ws.isPinned ? 'Unpin' : 'Pin to top'}</span>
                                        </button>
                                        <button
                                          onClick={() => startRename(ws)}
                                          className="cs-nav-item"
                                          style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <EditIcon size={14} color="var(--text-secondary)" />
                                          <span>Rename</span>
                                        </button>
                                        <button
                                          onClick={() => handleDuplicateWorkspace(ws)}
                                          className="cs-nav-item"
                                          style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <CopyIcon size={14} color="var(--text-secondary)" />
                                          <span>Duplicate</span>
                                        </button>
                                        <button
                                          onClick={() => handleExportWorkspaceZip(ws)}
                                          className="cs-nav-item"
                                          style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <DownloadIcon size={14} color="var(--text-secondary)" />
                                          <span>Export ZIP</span>
                                        </button>
                                        <button
                                          onClick={() => handleToggleArchive(ws)}
                                          className="cs-nav-item"
                                          style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <LayersIcon size={14} color="var(--text-secondary)" />
                                          <span>{ws.isArchived ? 'Unarchive' : 'Archive'}</span>
                                        </button>
                                        <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />
                                        <button
                                          onClick={() => {
                                            setOpenRowMenuId(null);
                                            setDeleteTarget(ws);
                                          }}
                                          className="cs-nav-item cs-btn-danger"
                                          style={{ width: '100%', padding: '7px 8px', fontSize: '13px', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '8px' }}
                                        >
                                          <TrashIcon size={14} color="currentColor" />
                                          <span>Delete</span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
              </div>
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
            backgroundColor: 'var(--backdrop)',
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
              height: '496px',
              maxHeight: 'calc(100vh - 32px)',
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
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
                <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 600, color: 'var(--text)' }}>
                  New workspace
                </h2>
                <button
                  onClick={() => setShowCreateModal(false)}
                  title="Close modal"
                  className="cs-btn-ghost"
                  style={{ width: '30px', height: '30px', padding: 0 }}
                >
                  <CloseIcon size={16} />
                </button>
              </div>

              <div style={{
                display: 'inline-flex',
                flexWrap: 'wrap',
                alignSelf: 'flex-start',
                backgroundColor: 'var(--surface-muted)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                padding: '3px',
                gap: '3px'
              }}>
                {([
                  { id: 'empty', label: 'Template' },
                  { id: 'github', label: 'GitHub' },
                  { id: 'zip', label: 'Upload ZIP' },
                  { id: 'local', label: 'Local folder' }
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setCreateMode(tab.id);
                      setModalError('');
                      if (tab.id === 'github' && githubConnected && (repos.length === 0 || reposError)) {
                        fetchRepos();
                      }
                    }}
                    style={{
                      height: '28px',
                      padding: '0 12px',
                      fontSize: '12.5px',
                      fontWeight: 500,
                      borderRadius: '4px',
                      border: `1px solid ${createMode === tab.id ? 'var(--border-strong)' : 'transparent'}`,
                      cursor: 'pointer',
                      backgroundColor: createMode === tab.id ? 'var(--surface-hover)' : 'transparent',
                      color: createMode === tab.id ? 'var(--text)' : 'var(--text-secondary)'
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
                            border: `1px solid ${active ? 'var(--border-strong)' : 'var(--border)'}`,
                            backgroundColor: active ? 'var(--surface-hover)' : 'var(--surface)',
                            color: 'var(--text)',
                            textAlign: 'left',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px'
                          }}
                        >
                          <div style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '6px',
                            backgroundColor: 'var(--surface-muted)',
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
                            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{tpl.description}</span>
                          </div>
                          {active && (
                            <span style={{
                              position: 'absolute',
                              top: '8px',
                              right: '8px',
                              width: '16px',
                              height: '16px',
                              borderRadius: '50%',
                              backgroundColor: 'var(--border-strong)',
                              color: 'var(--text)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}>
                              <CheckIcon size={11} color="var(--text)" />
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
                    key="name-empty"
                    id="new-workspace-name"
                    autoFocus
                    type="text"
                    placeholder="e.g. react-interview-prep"
                    value={workspaceName ?? ''}
                    onBlur={() => setNameTouched(true)}
                    onChange={(e) => {
                      setWorkspaceName(e.target.value);
                      setModalError('');
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && handleCreateWorkspace()}
                    className="cs-input"
                    style={{
                      width: '100%',
                      height: '38px',
                      padding: '0 12px',
                      fontSize: '14px',
                      borderColor: (nameValidationError || showRequiredNameError) ? 'var(--danger-dot)' : undefined
                    }}
                  />
                  {(nameValidationError || showRequiredNameError) ? (
                    <span style={{ fontSize: '12px', color: 'var(--danger-text)' }}>
                      {nameValidationError || 'Workspace name is required'}
                    </span>
                  ) : (
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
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
                      borderColor: isZipDragOver ? 'var(--primary)' : undefined,
                      backgroundColor: isZipDragOver ? 'var(--surface-muted)' : undefined
                    }}
                  >
                    <UploadIcon size={18} color="var(--text-secondary)" />
                    <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                      {zipFileName ? zipFileName : 'Drop a .zip archive here, or click to browse'}
                    </span>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      {zipFileName
                        ? `${zipFiles.filter((f) => f.type === 'file').length} files · ${formatBytes(zipTotalBytes)}${zipSkippedCount > 0 ? ` (${zipSkippedCount} binaries/ignored skipped)` : ''} · Click or drop to replace`
                        : `ZIP archive · up to ${formatBytes(remainingStorageBytes)} remaining (${totalStorageMb} MB ${isPlus ? 'Plus · Early Access' : 'Free'} plan).`}
                    </span>
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="zip-workspace-name" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                    Workspace name
                  </label>
                  <input
                    key="name-zip"
                    id="zip-workspace-name"
                    type="text"
                    placeholder="e.g. my-uploaded-project"
                    value={workspaceName ?? ''}
                    onBlur={() => setNameTouched(true)}
                    onChange={(e) => {
                      setWorkspaceName(e.target.value);
                      setModalError('');
                    }}
                    className="cs-input"
                    style={{
                      width: '100%',
                      height: '38px',
                      padding: '0 12px',
                      fontSize: '14px',
                      borderColor: (nameValidationError || showRequiredNameError) ? 'var(--danger-dot)' : undefined
                    }}
                  />
                  {(nameValidationError || showRequiredNameError) && (
                    <span style={{ fontSize: '12px', color: 'var(--danger-text)' }}>
                      {nameValidationError || 'Workspace name is required'}
                    </span>
                  )}
                </div>
              </div>
            ) : createMode === 'local' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {!isLocalBridgeSupported() ? (
                  <div className="cs-callout-warning" style={{ padding: '12px 14px', borderRadius: '6px', fontSize: '12.5px', lineHeight: 1.5 }}>
                    Local Folder Bridge requires a Chromium browser such as Chrome, Edge, or Brave.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>PC folder</span>
                    <button
                      type="button"
                      onClick={handleLocalFolderSelect}
                      disabled={isScanningLocal}
                      className="cs-dropzone"
                    >
                      <LinkIcon size={18} color="var(--text-secondary)" />
                      <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                        {isScanningLocal
                          ? 'Scanning folder...'
                          : localFolderName
                            ? localFolderName
                            : 'Select a project folder from your PC'}
                      </span>
                      <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                        {localFolderName
                          ? `${localFiles.filter((f) => f.type === 'file').length} files · ${formatBytes(localTotalBytes)}${localSkippedCount > 0 ? ` (${localSkippedCount} ignored/binary skipped)` : ''} · Click to switch folder`
                          : `Live watch skips node_modules, .git, and binaries · up to ${formatBytes(remainingStorageBytes)} remaining.`}
                      </span>
                    </button>
                  </div>
                )}

                <label style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12.5px',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  userSelect: 'none'
                }}>
                  <input
                    type="checkbox"
                    checked={localTwoWay}
                    onChange={handleToggleModalTwoWay}
                    className="cs-checkbox"
                  />
                  <span>Two-way sync (save edits, new files & deletes back to your PC)</span>
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor="local-workspace-name" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                    Workspace name
                  </label>
                  <input
                    key="name-local"
                    id="local-workspace-name"
                    type="text"
                    placeholder="e.g. my-local-project"
                    value={workspaceName ?? ''}
                    onBlur={() => setNameTouched(true)}
                    onChange={(e) => {
                      setWorkspaceName(e.target.value);
                      setModalError('');
                    }}
                    className="cs-input"
                    style={{
                      width: '100%',
                      height: '38px',
                      padding: '0 12px',
                      fontSize: '14px',
                      borderColor: (nameValidationError || showRequiredNameError) ? 'var(--danger-dot)' : undefined
                    }}
                  />
                  {(nameValidationError || showRequiredNameError) && (
                    <span style={{ fontSize: '12px', color: 'var(--danger-text)' }}>
                      {nameValidationError || 'Workspace name is required'}
                    </span>
                  )}
                </div>
              </div>
            ) : (githubExpired || reposNeedsReconnect) ? (
              <div
                className="cs-callout-warning"
                style={{
                  padding: '12px 14px',
                  borderRadius: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                  <AlertCircleIcon size={16} color="var(--warning-text)" />
                  <div style={{ fontSize: '12.5px', lineHeight: 1.45 }}>
                    <span style={{ fontWeight: 600 }}>GitHub connection expired{githubUsername ? ` (@${githubUsername})` : ''}.</span>{' '}
                    Reconnect to load your repositories.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleConnectGithub}
                  className="cs-btn-primary"
                  style={{ height: '32px', padding: '0 12px', fontSize: '12.5px', flexShrink: 0 }}
                >
                  Reconnect GitHub
                </button>
              </div>
            ) : !githubConnected ? (
              <div style={{
                padding: '20px',
                backgroundColor: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: '10px'
              }}>
                <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text)' }}>
                  Connect GitHub to import repositories
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                  Import public or private repositories within your remaining storage ({formatBytes(remainingStorageBytes)} left) and push commits back.
                </div>
                <button
                  onClick={handleConnectGithub}
                  className="cs-btn-primary"
                  style={{ height: '36px', padding: '0 16px', fontSize: '13px', marginTop: '2px' }}
                >
                  <GitBranchIcon size={15} />
                  <span>Connect GitHub</span>
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <label htmlFor="github-url-input" style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>
                      GitHub URL or pick from your repositories
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {githubUsername && (
                        <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                          @{githubUsername}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={fetchRepos}
                        disabled={isLoadingRepos}
                        className="cs-btn-ghost"
                        style={{ height: '24px', padding: '0 8px', fontSize: '12px' }}
                      >
                        {isLoadingRepos ? 'Refreshing...' : 'Refresh'}
                      </button>
                      <button
                        type="button"
                        onClick={handleConnectGithub}
                        className="cs-btn-ghost"
                        style={{ height: '24px', padding: '0 8px', fontSize: '12px', color: 'var(--accent)' }}
                      >
                        Reconnect
                      </button>
                    </div>
                  </div>
                  <input
                    key="github-url"
                    id="github-url-input"
                    type="text"
                    placeholder="Paste URL (https://github.com/user/repo) or leave blank to pick below"
                    value={githubUrlInput ?? ''}
                    onChange={(e) => setGithubUrlInput(e.target.value)}
                    className="cs-input"
                    style={{ width: '100%', height: '36px', padding: '0 12px', fontSize: '13px' }}
                  />
                  {!githubUrlInput.trim() && (
                    <>
                      <input
                        key="repo-search"
                        type="text"
                        placeholder="Filter your repositories..."
                        value={repoSearch ?? ''}
                        onChange={(e) => setRepoSearch(e.target.value)}
                        className="cs-input"
                        style={{ width: '100%', height: '34px', padding: '0 12px', fontSize: '12.5px' }}
                      />
                      <div style={{
                        maxHeight: '132px',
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
                          <div style={{ padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '12.5px' }}>
                            <span className="cs-spinner" />
                            <span>Loading repositories...</span>
                          </div>
                        ) : reposError ? (
                          <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '10px' }}>
                            <div style={{ fontSize: '12.5px', color: 'var(--danger-text)', lineHeight: 1.4 }}>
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
                            <div style={{ color: 'var(--text-muted)', fontSize: '12.5px' }}>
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
                            const alreadyImported = importedRepoSet.has(repo.fullName.toLowerCase());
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
                                  gap: '8px',
                                  width: '100%',
                                  padding: '7px 10px',
                                  borderRadius: '5px',
                                  border: `1px solid ${isSelected ? 'var(--border-strong)' : 'transparent'}`,
                                  backgroundColor: isSelected ? 'var(--surface-hover)' : 'transparent',
                                  color: isSelected ? 'var(--text)' : 'var(--text-secondary)',
                                  fontWeight: isSelected ? 500 : 400,
                                  fontSize: '13px',
                                  cursor: 'pointer',
                                  textAlign: 'left'
                                }}
                              >
                                <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                  <GitBranchIcon size={14} color={isSelected ? 'var(--text)' : 'var(--text-secondary)'} />
                                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: 'monospace' }}>
                                    {repo.fullName}
                                  </span>
                                </span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                  {alreadyImported && (
                                    <span className="cs-pill">Already imported</span>
                                  )}
                                  <span className="cs-pill">
                                    {repo.private ? 'Private' : 'Public'}
                                  </span>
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
                  <div style={{ width: '165px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="branch-select" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                      Branch
                    </label>
                    <CustomSelect
                      id="branch-select"
                      ariaLabel="Select branch"
                      value={selectedBranch}
                      onChange={setSelectedBranch}
                      style={{ height: '38px', fontSize: '13px', fontFamily: 'monospace', width: '100%' }}
                      options={(branches.includes(selectedBranch) ? branches : [selectedBranch, ...branches]).map((b) => ({
                        value: b,
                        label: b
                      }))}
                    />
                  </div>
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor="import-custom-name" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                      Workspace name (optional)
                    </label>
                    <input
                      key="name-github"
                      id="import-custom-name"
                      type="text"
                      placeholder="Defaults to repo name"
                      value={workspaceName ?? ''}
                      onChange={(e) => {
                        setWorkspaceName(e.target.value);
                        setModalError('');
                      }}
                      className="cs-input"
                      style={{
                        width: '100%',
                        height: '38px',
                        padding: '0 12px',
                        fontSize: '13px',
                        borderColor: nameValidationError ? 'var(--danger-dot)' : undefined
                      }}
                    />
                    {nameValidationError && (
                      <span style={{ fontSize: '12px', color: 'var(--danger-text)' }}>{nameValidationError}</span>
                    )}
                  </div>
                </div>

                {effectiveGithubRepo && (
                  <div style={{
                    padding: '12px',
                    backgroundColor: 'var(--bg)',
                    border: `1px solid ${importPreview?.exceedsLimit ? 'var(--danger-dot)' : 'var(--border)'}`,
                    borderRadius: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    fontSize: '12.5px'
                  }}>
                    {isCreating ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px' }}>
                          <span style={{ color: 'var(--text)', fontWeight: 500 }}>
                            {importProgress < 35
                              ? 'Fetching repository tree...'
                              : importProgress < 80
                                ? `Downloading ${importPreview?.fileCount || ''} files...`
                                : 'Creating workspace...'}
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontFamily: 'monospace' }}>{importProgress}%</span>
                        </div>
                        <div style={{ width: '100%', height: '5px', backgroundColor: 'var(--border)', borderRadius: '999px', overflow: 'hidden' }}>
                          <div style={{
                            width: `${importProgress}%`,
                            height: '100%',
                            backgroundColor: 'var(--accent)',
                            transition: 'width 0.3s ease'
                          }} />
                        </div>
                      </div>
                    ) : isPreviewLoading ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)' }}>
                        <span className="cs-spinner" />
                        <span>Calculating import size...</span>
                      </div>
                    ) : previewError ? (
                      <span style={{ color: 'var(--danger-text)' }}>{previewError}</span>
                    ) : importPreview ? (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ color: importPreview.exceedsLimit ? 'var(--danger-text)' : 'var(--text)', fontWeight: 500 }}>
                            {formatBytes(importPreview.totalBytes)} of {formatBytes(importPreview.maxBytes)} remaining ({importPreview.fileCount} files)
                          </span>
                          {importPreview.skippedCount > 0 && (() => {
                            const r = importPreview.skippedReasons;
                            const parts: string[] = [];
                            if (r?.ignoredPaths) parts.push(`${r.ignoredPaths} ignored`);
                            if (r?.binaryFiles) parts.push(`${r.binaryFiles} binaries`);
                            if (r?.oversizedFiles) parts.push(`${r.oversizedFiles} oversized`);
                            return (
                              <span
                                title="Dependencies, lockfiles, binary/media assets, and files exceeding quota are automatically excluded"
                                style={{ color: 'var(--text-muted)', fontSize: '12px' }}
                              >
                                {importPreview.skippedCount} skipped{parts.length > 0 ? ` (${parts.join(', ')})` : ''}
                              </span>
                            );
                          })()}
                        </div>
                        {importPreview.limitReason && (
                          <div style={{ fontSize: '12px', color: 'var(--danger-text)' }}>{importPreview.limitReason}</div>
                        )}
                        <div style={{ width: '100%', height: '5px', backgroundColor: 'var(--border)', borderRadius: '999px', overflow: 'hidden' }}>
                          <div style={{
                            width: `${importPreview.maxBytes <= 0 ? (importPreview.totalBytes > 0 ? 100 : 0) : Math.min(100, (importPreview.totalBytes / importPreview.maxBytes) * 100)}%`,
                            height: '100%',
                            backgroundColor: importPreview.exceedsLimit ? 'var(--danger-dot)' : 'var(--primary)',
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
              <div style={{ fontSize: '12.5px', color: 'var(--danger-text)' }}>{modalError}</div>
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
                style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
              >
                Cancel
              </button>
              {createMode !== 'github' ? (
                <button
                  onClick={handleCreateWorkspace}
                  disabled={
                    isCreating ||
                    isScanningLocal ||
                    Boolean(validateWorkspaceName(workspaceName, true)) ||
                    (createMode === 'zip' && (
                      zipFiles.length === 0 ||
                      zipTotalBytes > remainingStorageBytes
                    )) ||
                    (createMode === 'local' && (
                      !localFolderHandle ||
                      localTotalBytes > remainingStorageBytes
                    ))
                  }
                  className="cs-btn-primary"
                  style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
                >
                  {isCreating
                    ? 'Creating...'
                    : createMode === 'local'
                      ? 'Create & connect folder'
                      : 'Create workspace'}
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
                  style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
                >
                  {isCreating
                    ? `Importing ${importProgress}%...`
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

      {showJoinModal && (
        <div
          onClick={() => setShowJoinModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'var(--backdrop)',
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
            style={{ width: '100%', maxWidth: '420px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 600 }}>Join workspace</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Paste an invite link or code shared by a teammate.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowJoinModal(false)}
                className="cs-btn-ghost"
                style={{ width: '30px', height: '30px', padding: 0 }}
              >
                <CloseIcon size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label htmlFor="join-room-input" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                Invite link or code
              </label>
              <input
                id="join-room-input"
                autoFocus
                type="text"
                placeholder="Paste invite link or code"
                value={joinInput}
                onChange={(e) => {
                  setJoinInput(e.target.value);
                  if (joinError) setJoinError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleJoinRoom();
                  if (e.key === 'Escape') setShowJoinModal(false);
                }}
                className="cs-input"
                style={{
                  width: '100%',
                  height: '38px',
                  padding: '0 12px',
                  fontSize: '13.5px',
                  borderColor: (joinError || joinFormatInvalid) ? 'var(--danger-dot)' : undefined
                }}
              />
              {(joinError || joinFormatInvalid) && (
                <div style={{ fontSize: '12px', color: 'var(--danger-text)', lineHeight: 1.4 }}>
                  {joinError || joinFormatInvalid}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setShowJoinModal(false)}
                className="cs-btn-secondary"
                style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleJoinRoom}
                disabled={!joinInput.trim() || Boolean(joinFormatInvalid) || isJoining}
                className="cs-btn-primary"
                style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
              >
                {isJoining ? 'Joining...' : 'Join workspace'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPlansModal && (
        <div
          onClick={() => setShowPlansModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'var(--backdrop)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 1400
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="plans-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '620px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '18px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 id="plans-modal-title" style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>CoSync Plans & Quotas</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Live collaboration, voice chat, and GitHub sync stay identical on every plan.
                </p>
              </div>
              <button onClick={() => setShowPlansModal(false)} className="cs-btn-ghost" style={{ width: '30px', height: '30px', padding: 0 }}>
                <CloseIcon size={16} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '12px' }}>
              <div
                className="cs-card"
                style={{
                  padding: '18px',
                  backgroundColor: !isPlus ? 'var(--surface-hover)' : 'var(--bg)',
                  borderColor: !isPlus ? 'var(--border-strong)' : 'var(--border)',
                  opacity: !isPlus ? 1 : 0.72,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '15px', fontWeight: 600 }}>Free</span>
                  {!isPlus && (
                    <span className="cs-pill">
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--success-dot)' }} />
                      Active plan
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '6px', lineHeight: 1.5 }}>
                  <span>• {baseWorkspacesLimit} workspaces included</span>
                  <span>• Up to +{maxReferralBonus} slots via referrals ({baseWorkspacesLimit + maxReferralBonus} total)</span>
                  <span>• {freeTotalStorageMb} MB cloud storage</span>
                </div>
              </div>

              <div
                className="cs-card"
                style={{
                  padding: '18px',
                  backgroundColor: isPlus ? 'var(--surface-hover)' : 'var(--bg)',
                  borderColor: isPlus ? 'var(--border-strong)' : 'var(--border)',
                  opacity: isPlus ? 1 : 0.72,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '15px', fontWeight: 600 }}>Plus · Early Access</span>
                  {isPlus && (
                    <span className="cs-pill">
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--success-dot)' }} />
                      Active plan
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '6px', lineHeight: 1.5 }}>
                  <span>• Free during Early Access (admin-assigned)</span>
                  <span>• Unlimited workspaces</span>
                  <span>• {plusTotalStorageMb} MB cloud storage</span>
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
            backgroundColor: 'var(--backdrop)',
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
              <button onClick={() => setLegalModal(null)} className="cs-btn-ghost" style={{ width: '28px', height: '28px', padding: 0 }}>
                <CloseIcon size={16} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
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
