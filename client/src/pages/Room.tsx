import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import JSZip from 'jszip';
import { Navbar } from '../components/Navbar';
import type { SwitcherWorkspaceItem } from '../components/Navbar';
import { Sidebar } from '../components/Sidebar';
import type { FileItem, EditorSettings, GitStatusData, LocalBridgeState } from '../components/Sidebar';
import { formatBytes } from '../utils/format';
import {
  isLocalBridgeSupported,
  pickLocalDirectory,
  ensureDirectoryPermission,
  scanLocalDirectory,
  writeLocalFile,
  ensureLocalFolder,
  deleteLocalPath,
  renameLocalPath,
  consumePendingRoomBridge
} from '../utils/localBridge';
import type { LocalDirectoryHandle, LocalBridgeCacheEntry } from '../utils/localBridge';
import { Editor } from '../components/Editor';
import { CodeRunnerPanel } from '../components/CodeRunnerPanel';
import { InterviewPanel } from '../components/InterviewPanel';
import type { InterviewActivityEntry } from '../components/InterviewPanel';
import { ConfirmModal } from '../components/ConfirmModal';
import { OnboardingTour } from '../components/OnboardingTour';
import type { TourStep } from '../components/OnboardingTour';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useVoiceChat } from '../hooks/useVoiceChat';
import {
  FileIcon,
  FolderIcon,
  SearchIcon,
  GitBranchIcon,
  SettingsIcon,
  MicIcon,
  DownloadIcon,
  KeyboardIcon,
  CompassIcon,
  WrapTextIcon,
  PanelLeftIcon,
  CloseIcon,
  EyeIcon,
  CodeIcon,
  ArrowLeftIcon,
  ClockIcon,
  PlayIcon,
  PauseIcon,
  LockIcon,
  ClipboardIcon,
  UserCheckIcon,
  TerminalIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  LinkIcon
} from '../components/Icons';

const BINARY_PREVIEW_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'avif', 'heic', 'heif', 'tif', 'tiff',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx',
  'zip', 'tar', 'gz', 'rar', '7z', 'exe', 'dll', 'so', 'dylib', 'wasm', 'pyc', 'pyo', 'class', 'jar',
  'sqlite', 'sqlite3', 'db', 'bin', 'dat', 'woff', 'woff2', 'ttf', 'eot', 'otf', 'mp4', 'mp3', 'wav', 'avi', 'mov'
]);

const isBinaryFile = (file: FileItem | null) => {
  if (!file || file.type === 'folder') return false;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (BINARY_PREVIEW_EXTS.has(ext)) return true;
  return (file.content || '').includes('\u0000');
};

const pickEntryFile = (files: FileItem[]) => {
  const candidates = files.filter((f) => f.type !== 'folder' && !isBinaryFile(f));
  if (candidates.length === 0) return files.find((f) => f.type !== 'folder');
  const preferredOrder = ['readme.md', 'src/app.tsx', 'src/app.jsx', 'src/main.tsx', 'src/main.jsx', 'index.html', 'main.py', 'app.py', 'index.js', 'index.ts'];
  for (const target of preferredOrder) {
    const found = candidates.find((f) => f.name.toLowerCase() === target);
    if (found) return found;
  }
  const nonConfig = candidates.find((f) => {
    const base = (f.name.split('/').pop() || f.name).toLowerCase();
    return !base.startsWith('.') && base !== 'package-lock.json' && base !== 'package.json' && !base.endsWith('.config.js') && !base.endsWith('.config.ts');
  });
  return nonConfig || candidates[0];
};

export interface ActiveUser {
  id: string;
  name: string;
  color: string;
  picture?: string;
  activeFile?: string;
  activeFileId?: string;
  activeLine?: number;
  voiceJoined?: boolean;
  isMuted?: boolean;
}

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3003';
const GITHUB_CLIENT_ID = import.meta.env.VITE_GITHUB_CLIENT_ID || '';

const getLanguageLabel = (file: FileItem | null) => {
  if (!file) return 'No File';
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'jsx' || file.language === 'javascriptreact') return 'JavaScript React';
  if (ext === 'tsx' || file.language === 'typescriptreact') return 'TypeScript React';
  if (ext === 'ts' || file.language === 'typescript') return 'TypeScript';
  if (ext === 'js' || file.language === 'javascript') return 'JavaScript';
  if (ext === 'py' || file.language === 'python') return 'Python';
  if (ext === 'css' || file.language === 'css') return 'CSS';
  if (ext === 'html' || ext === 'htm' || file.language === 'html') return 'HTML';
  if (ext === 'json' || file.language === 'json') return 'JSON';
  if (ext === 'md' || file.language === 'markdown') return 'Markdown';
  return 'Plain Text';
};

const renderMarkdownLines = (text: string) => {
  const lines = text.split('\n');
  return lines.map((line, idx) => {
    if (line.startsWith('### ')) {
      return <h3 key={idx} style={{ margin: '14px 0 6px', fontSize: '15px', fontWeight: 600, color: 'var(--text)' }}>{line.slice(4)}</h3>;
    }
    if (line.startsWith('## ')) {
      return <h2 key={idx} style={{ margin: '18px 0 8px', fontSize: '18px', fontWeight: 600, color: 'var(--text)', borderBottom: '1px solid var(--border)', paddingBottom: '4px' }}>{line.slice(3)}</h2>;
    }
    if (line.startsWith('# ')) {
      return <h1 key={idx} style={{ margin: '0 0 12px', fontSize: '24px', fontWeight: 700, color: 'var(--text)', borderBottom: '1px solid var(--border)', paddingBottom: '6px' }}>{line.slice(2)}</h1>;
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      return <li key={idx} style={{ marginLeft: '20px', color: 'var(--text)', lineHeight: 1.6 }}>{line.slice(2)}</li>;
    }
    if (line.startsWith('```')) {
      return <div key={idx} style={{ height: '1px', backgroundColor: 'var(--border)', margin: '8px 0' }} />;
    }
    if (!line.trim()) {
      return <div key={idx} style={{ height: '10px' }} />;
    }
    return <p key={idx} style={{ margin: '4px 0', color: 'var(--text-secondary)', lineHeight: 1.65, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{line}</p>;
  });
};

const ROOM_TOUR_STEPS: TourStep[] = [
  {
    target: 'tour-explorer',
    title: 'Files, Search & GitHub',
    description: 'Browse and manage workspace files, press Ctrl+P to jump to any file, or switch to Source Control to inspect diffs and push commits.'
  },
  {
    target: 'tour-voice',
    title: 'Live Voice & Follow Speaker',
    description: 'Join muted anytime. Hold Space (or Alt+Space inside the editor) for Push-to-Talk, and enable Follow to jump to whichever teammate is speaking.'
  },
  {
    target: 'tour-share',
    title: 'Share Link & Access Roles',
    description: 'Grant Editor or Viewer permissions, restrict access to invited emails, or regenerate your invite link with one click.'
  },
  {
    target: 'tour-status',
    title: 'Live Sync & Status',
    description: 'Edits sync automatically across collaborators. Check connection status, active teammates, and cursor position here.'
  }
];

const getSwitcherLangColor = (lang?: string) => {
  switch (lang) {
    case 'javascript':
    case 'javascriptreact': return '#CA8A04';
    case 'typescript':
    case 'typescriptreact': return '#0284C7';
    case 'python': return '#2563EB';
    case 'html': return '#EA580C';
    case 'css': return '#0D9488';
    case 'json': return '#16A34A';
    default: return '#71717A';
  }
};

export const Room = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const locationState = (location.state as { roomName?: string; shareCode?: string } | null) || null;
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, logout } = useAuth();
  const { resolvedTheme } = useTheme();
  const { showToast } = useToast();

  const [files, setFiles] = useState<FileItem[]>([]);
  const [roomTitle, setRoomTitle] = useState<string>(locationState?.roomName || 'Workspace');
  const [shareCode, setShareCode] = useState<string>(locationState?.shareCode || '');
  const [switcherWorkspaces, setSwitcherWorkspaces] = useState<SwitcherWorkspaceItem[]>([]);
  const [planLabel, setPlanLabel] = useState<string>('');
  const [storageSummary, setStorageSummary] = useState<string>('');
  const [storageWarningPercent, setStorageWarningPercent] = useState<number | null>(null);
  const [ownerName, setOwnerName] = useState<string>('');
  const [githubRepo, setGithubRepo] = useState<string>('');
  const [githubBranch, setGithubBranch] = useState<string>('');
  const [isOwner, setIsOwner] = useState<boolean>(true);
  const [isAdminView, setIsAdminView] = useState<boolean>(false);
  const [userRole, setUserRole] = useState<'editor' | 'viewer'>('editor');
  const [permissionsLoaded, setPermissionsLoaded] = useState<boolean>(false);
  const [isUpdatingSharing, setIsUpdatingSharing] = useState<boolean>(false);
  const [shareVisibility, setShareVisibility] = useState<'signed-in' | 'invited' | null>(null);
  const [shareRole, setShareRole] = useState<'editor' | 'viewer' | null>(null);
  const [invitedEmails, setInvitedEmails] = useState<string[]>([]);

  const [roomMode, setRoomMode] = useState<'workspace' | 'interview'>('workspace');
  const [lobbyStatus, setLobbyStatus] = useState<'admitted' | 'waiting'>('admitted');
  const [interviewState, setInterviewState] = useState<{
    status: 'waiting' | 'live' | 'paused' | 'ended';
    durationMinutes: number;
    remainingSeconds: number;
    lastResumedAt?: string | null;
    requireLobby: boolean;
    allowGuestJoin: boolean;
    promptMarkdown: string;
    candidateName?: string;
  } | null>(null);
  const [displayRemainingSec, setDisplayRemainingSec] = useState<number>(0);
  const [waitingCandidates, setWaitingCandidates] = useState<Array<{ id: string; userId: string; name: string; email: string; joinedAt: string }>>([]);
  const [liveActivity, setLiveActivity] = useState<InterviewActivityEntry[]>([]);
  const [showRunnerPanel, setShowRunnerPanel] = useState<boolean>(false);
  const [showInterviewPanel, setShowInterviewPanel] = useState<boolean>(false);
  const [isUpdatingInterview, setIsUpdatingInterview] = useState<boolean>(false);

  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>('');
  const [sidebarPanelOpen, setSidebarPanelOpen] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string>('');
  const [roomError, setRoomError] = useState<string>('');

  const [showPushModal, setShowPushModal] = useState<boolean>(false);
  const [commitMessage, setCommitMessage] = useState<string>('');
  const [isPushing, setIsPushing] = useState<boolean>(false);
  const [pushError, setPushError] = useState<string>('');
  const [pushSuccessUrl, setPushSuccessUrl] = useState<string>('');
  const [gitStatus, setGitStatus] = useState<GitStatusData | null>(null);
  const [gitAuthExpired, setGitAuthExpired] = useState<boolean>(false);
  const [githubConnected, setGithubConnected] = useState<boolean>(false);
  const [githubUsername, setGithubUsername] = useState<string>('');
  const [githubBranches, setGithubBranches] = useState<string[]>([]);
  const [isLoadingGitStatus, setIsLoadingGitStatus] = useState<boolean>(false);
  const [isPullingGithub, setIsPullingGithub] = useState<boolean>(false);

  const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null);
  const [showQuickOpen, setShowQuickOpen] = useState<boolean>(false);
  const [quickOpenQuery, setQuickOpenQuery] = useState<string>('');
  const [quickOpenIndex, setQuickOpenIndex] = useState<number>(0);
  const [showCommandPalette, setShowCommandPalette] = useState<boolean>(false);
  const [commandQuery, setCommandQuery] = useState<string>('');
  const [commandIndex, setCommandIndex] = useState<number>(0);
  const [requestedSidebarTab, setRequestedSidebarTab] = useState<{ tab: 'explorer' | 'search' | 'git' | 'settings'; nonce: number } | null>(null);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [showRoomTour, setShowRoomTour] = useState<boolean>(false);
  const [markdownPreview, setMarkdownPreview] = useState<boolean>(false);
  const [showTabsMenu, setShowTabsMenu] = useState<boolean>(false);
  const [tabContextMenu, setTabContextMenu] = useState<{ x: number; y: number; fileId: string } | null>(null);
  const [pendingBridgeModal, setPendingBridgeModal] = useState<{ folderName: string } | null>(null);
  const [localBridge, setLocalBridge] = useState<LocalBridgeState>(() => ({
    supported: isLocalBridgeSupported(),
    connected: false,
    folderName: '',
    watching: false,
    twoWay: false,
    syncing: false,
    syncedCount: 0,
    skippedCount: 0,
    lastSyncedAt: '',
    lastChangeLabel: '',
    error: ''
  }));

  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const [presenceLoaded, setPresenceLoaded] = useState<boolean>(false);
  const [selfId, setSelfId] = useState<string>('');
  const [followSpeaker, setFollowSpeaker] = useState<boolean>(false);
  const [jumpRequest, setJumpRequest] = useState<{ line: number; nonce: number } | null>(null);
  const [typingByFile, setTypingByFile] = useState<Record<string, string[]>>({});
  const [connectionState, setConnectionState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [editorSettings, setEditorSettings] = useState<EditorSettings>(() => {
    try {
      const saved = localStorage.getItem('cosync_editor_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          fontSize: 14,
          tabSize: 2,
          wordWrap: false,
          lineNumbers: true,
          ...parsed,
          theme: parsed.themeVersion === 3 ? (parsed.theme || 'auto') : 'auto',
          themeVersion: 3
        };
      }
    } catch {
    }
    return { fontSize: 14, tabSize: 2, wordWrap: false, lineNumbers: true, theme: 'auto', themeVersion: 3 };
  });

  const socketRef = useRef<WebSocket | null>(null);
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastTypingEmitRef = useRef<number>(0);
  const tabMenuRef = useRef<HTMLDivElement | null>(null);
  const filesRef = useRef<FileItem[]>(files);
  filesRef.current = files;
  const openTabIdsRef = useRef<string[]>(openTabIds);
  openTabIdsRef.current = openTabIds;
  const bridgeHandleRef = useRef<LocalDirectoryHandle | null>(null);
  const bridgeCacheRef = useRef<Map<string, LocalBridgeCacheEntry>>(new Map());
  const bridgeSyncInFlightRef = useRef<boolean>(false);
  const bridgeTwoWayRef = useRef<boolean>(false);
  bridgeTwoWayRef.current = localBridge.twoWay;
  const suppressedLocalWriteRef = useRef<Map<string, number>>(new Map());
  const localWriteDebounceRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingBridgeHandleRef = useRef<LocalDirectoryHandle | null>(null);
  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  const voice = useVoiceChat(
    socketRef,
    selfId,
    activeUsers,
    useCallback((msg: string) => showToast(msg, 'error'), [showToast]),
    { apiUrl: API_URL, token }
  );
  const voiceSignalHandlerRef = useRef(voice.handleSignal);
  voiceSignalHandlerRef.current = voice.handleSignal;
  const leaveVoiceRef = useRef(voice.leaveVoice);
  leaveVoiceRef.current = voice.leaveVoice;

  useEffect(() => {
    return () => {
      leaveVoiceRef.current();
    };
  }, [roomId]);

  useEffect(() => {
    document.title = user ? `${roomTitle} · CoSync` : 'Sign in · CoSync';
  }, [roomTitle, user]);

  useEffect(() => {
    if (!isAuthLoading && user && token && !isLoading && !roomError) {
      if (!localStorage.getItem('cosync_room_tour_done')) {
        const timer = setTimeout(() => setShowRoomTour(true), 500);
        return () => clearTimeout(timer);
      }
    }
  }, [isAuthLoading, user, token, isLoading, roomError]);

  const handleCloseRoomTour = () => {
    localStorage.setItem('cosync_room_tour_done', 'true');
    setShowRoomTour(false);
  };

  useEffect(() => {
    const closeTabMenu = (e: MouseEvent) => {
      if (tabMenuRef.current && !tabMenuRef.current.contains(e.target as Node)) {
        setTabContextMenu(null);
      }
    };
    document.addEventListener('mousedown', closeTabMenu);
    return () => document.removeEventListener('mousedown', closeTabMenu);
  }, []);

  const handleChangeEditorSettings = (next: EditorSettings) => {
    const payload: EditorSettings = { ...next, themeVersion: 3 };
    setEditorSettings(payload);
    localStorage.setItem('cosync_editor_settings', JSON.stringify(payload));
  };

  const handleConnectGithub = () => {
    if (!GITHUB_CLIENT_ID) {
      showToast('VITE_GITHUB_CLIENT_ID is not configured', 'error');
      return;
    }
    sessionStorage.setItem('github_return_to', `${window.location.pathname}${window.location.search}`);
    const redirectUri = `${window.location.origin}/github/callback`;
    const url = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=repo`;
    window.location.href = url;
  };

  const fetchGitStatus = useCallback(async () => {
    if (!token || !roomId || !githubRepo) return;
    setIsLoadingGitStatus(true);
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/git-status`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.status === 401 || data.needsReconnect) {
        setGitAuthExpired(true);
        setGitStatus(null);
      } else if (res.ok) {
        setGitAuthExpired(false);
        setGitStatus(data);
      }
    } catch {
    } finally {
      setIsLoadingGitStatus(false);
    }
  }, [token, roomId, githubRepo]);

  const fetchGitStatusRef = useRef(fetchGitStatus);
  fetchGitStatusRef.current = fetchGitStatus;

  useEffect(() => {
    if (githubRepo && token && !isLoading && !roomError) {
      fetchGitStatus();
      fetch(`${API_URL}/api/github/branches?repo=${encodeURIComponent(githubRepo)}`, {
        headers: { Authorization: `Bearer ${token}` }
      })
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data.branches)) {
            setGithubBranches(data.branches);
          }
        })
        .catch(() => {
        });
    }
  }, [githubRepo, token, isLoading, roomError, fetchGitStatus]);

  const hasUser = Boolean(user);
  const adminInspectFlag = searchParams.get('adminView') === '1';

  useEffect(() => {
    if (locationState?.roomName) {
      setRoomTitle(locationState.roomName);
    }
    if (locationState?.shareCode) {
      setShareCode(locationState.shareCode);
    }
  }, [roomId, locationState?.roomName, locationState?.shareCode]);

  useEffect(() => {
    if (isAuthLoading) return;
    if (!hasUser || !token) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setPermissionsLoaded(false);
    setShareVisibility(null);
    setShareRole(null);
    setPresenceLoaded(false);

    const fetchRoomData = async () => {
      try {
        const querySuffix = adminInspectFlag ? '?adminView=1' : '';
        const [response, ghStatusRes, roomsRes] = await Promise.all([
          fetch(`${API_URL}/api/room/${roomId}${querySuffix}`, {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }),
          user?.isGuest
            ? Promise.resolve(null)
            : fetch(`${API_URL}/api/github/status`, {
                headers: { Authorization: `Bearer ${token}` }
              }).catch(() => null),
          user?.isGuest
            ? Promise.resolve(null)
            : fetch(`${API_URL}/api/rooms`, {
                headers: { Authorization: `Bearer ${token}` }
              }).catch(() => null)
        ]);
        if (ghStatusRes && ghStatusRes.ok) {
          const ghData = await ghStatusRes.json().catch(() => null);
          if (ghData) {
            setGithubConnected(Boolean(ghData.connected && !ghData.needsReconnect));
            setGitAuthExpired(Boolean(ghData.needsReconnect));
            setGithubUsername(ghData.githubUsername || '');
          }
        }
        if (roomsRes && roomsRes.ok) {
          const roomsData = await roomsRes.json().catch(() => null);
          if (roomsData && Array.isArray(roomsData.rooms)) {
            const list: SwitcherWorkspaceItem[] = roomsData.rooms
              .filter((r: { isArchived?: boolean }) => !r.isArchived)
              .map((r: { roomId: string; name: string; shareCode?: string; languageStats?: Array<{ language: string }>; languages?: string[]; updatedAt?: string }) => {
                const topLang = r.languageStats?.[0]?.language || r.languages?.[0];
                return {
                  roomId: r.roomId,
                  name: r.name,
                  shareCode: r.shareCode,
                  languageColor: getSwitcherLangColor(topLang),
                  updatedAt: r.updatedAt
                };
              });
            setSwitcherWorkspaces(list);
            const isPlus = Boolean(roomsData.isAdmin || roomsData.isPlus || roomsData.plan === 'plus');
            setPlanLabel(isPlus ? 'Plus' : 'Free');
            const usedBytes = Number(roomsData.totalStorageBytes || 0);
            const limitMb = isPlus ? Number(roomsData.plusTotalStorageMb || 50) : Number(roomsData.freeTotalStorageMb || 10);
            const limitBytes = Math.max(1024 * 1024, Number(roomsData.totalStorageLimitBytes || limitMb * 1024 * 1024));
            setStorageSummary(`${formatBytes(usedBytes)} / ${Math.round(limitBytes / (1024 * 1024))} MB`);
            const pct = Math.floor((usedBytes / limitBytes) * 100);
            setStorageWarningPercent(pct > 70 ? pct : null);
          }
        }
        if (response.status === 401) {
          logout();
          return;
        }
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load workspace');
        }
        setRoomError('');
        setRoomTitle(data.name || 'Workspace');
        setShareCode(data.shareCode || data.roomId || '');
        setOwnerName(data.ownerName || '');
        setGithubRepo(data.githubRepo || '');
        setGithubBranch(data.githubBranch || '');
        setIsOwner(Boolean(data.isOwner));
        setIsAdminView(Boolean(data.isAdminView));
        setUserRole(data.userRole === 'viewer' ? 'viewer' : 'editor');
        setShareVisibility(data.shareVisibility === 'signed-in' ? 'signed-in' : 'invited');
        setShareRole(data.shareRole === 'editor' ? 'editor' : 'viewer');
        setInvitedEmails(Array.isArray(data.invitedEmails) ? data.invitedEmails : []);
        setPermissionsLoaded(true);

        const nextMode = data.mode === 'interview' ? 'interview' : 'workspace';
        setRoomMode(nextMode);
        if (nextMode === 'interview' && data.interview) {
          setInterviewState(data.interview);
          setDisplayRemainingSec(Number(data.interview.remainingSeconds || 0));
          const nextLobby = data.lobbyStatus === 'waiting' ? 'waiting' : 'admitted';
          setLobbyStatus(nextLobby);
          if (nextLobby === 'admitted') {
            setShowInterviewPanel(true);
            setShowRunnerPanel(true);
          }
        } else {
          setInterviewState(null);
          setLobbyStatus('admitted');
        }

        const loadedFiles: FileItem[] = data.files || [];
        setFiles(loadedFiles);

        if (data.userRole !== 'viewer' && roomId) {
          const pendingBridge = consumePendingRoomBridge(roomId);
          if (pendingBridge) {
            bridgeHandleRef.current = pendingBridge.handle;
            bridgeCacheRef.current = pendingBridge.cache;
            suppressedLocalWriteRef.current.clear();
            setLocalBridge({
              supported: isLocalBridgeSupported(),
              connected: true,
              folderName: pendingBridge.handle.name,
              watching: true,
              twoWay: pendingBridge.twoWay,
              syncing: false,
              syncedCount: pendingBridge.syncedCount,
              skippedCount: pendingBridge.skippedCount,
              lastSyncedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              lastChangeLabel: pendingBridge.twoWay ? 'Two-way sync active' : 'Live watch active',
              error: ''
            });
          }
        }

        const validFileIds = new Set(loadedFiles.filter((f) => f.type !== 'folder').map((f) => f.id));
        let restoredTabs: string[] = [];
        let restoredActive = '';

        try {
          const savedTabsRaw = localStorage.getItem(`cosync_tabs_${roomId}`);
          const savedActive = localStorage.getItem(`cosync_active_${roomId}`) || '';
          if (savedTabsRaw) {
            const parsed: string[] = JSON.parse(savedTabsRaw);
            restoredTabs = parsed.filter((id) => validFileIds.has(id)).slice(0, 5);
          }
          if (savedActive && validFileIds.has(savedActive)) {
            restoredActive = savedActive;
          }
        } catch {
        }

        if (restoredTabs.length === 0) {
          const firstFile = pickEntryFile(loadedFiles);
          if (firstFile) {
            restoredTabs = [firstFile.id];
            restoredActive = firstFile.id;
          }
        } else if (!restoredActive || !restoredTabs.includes(restoredActive)) {
          restoredActive = restoredTabs[0];
        }

        setOpenTabIds(restoredTabs);
        setActiveFileId(restoredActive);
      } catch (error) {
        console.error('Failed to fetch room data:', error);
        setRoomError(error instanceof Error ? error.message : 'Failed to load workspace');
      } finally {
        setIsLoading(false);
      }
    };

    fetchRoomData();

    let isUnmounted = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connectWebSocket = () => {
      if (isUnmounted) return;
      setConnectionState(socketRef.current ? 'reconnecting' : 'connecting');

      const ws = new WebSocket(WS_URL);
      socketRef.current = ws;

      ws.onopen = () => {
        if (isUnmounted) {
          ws.close();
          return;
        }
        setConnectionState('connected');
        ws.send(JSON.stringify({
          type: 'join',
          roomId,
          token,
          userName: user?.name || 'User',
          userPicture: user?.picture || ''
        }));
      };

      ws.onerror = (error) => {
        console.error('WebSocket Error:', error);
      };

      ws.onclose = () => {
        if (isUnmounted) return;
        setConnectionState('reconnecting');
        reconnectTimer = setTimeout(connectWebSocket, 2500);
      };

      ws.onmessage = (event) => {
        const data = JSON.parse(event.data);

        if (data.type === 'welcome') {
          setSelfId(data.selfId || '');
        } else if (data.type === 'room_error') {
          setRoomError(data.error || 'Workspace not found');
        } else if (data.type === 'voice_signal') {
          voiceSignalHandlerRef.current(data.fromId, data.signal);
        } else if (data.type === 'code_change') {
          setFiles(prev => prev.map(file => {
            if (file.id === data.fileId) {
              return { ...file, content: data.content };
            }
            return file;
          }));
          if (bridgeTwoWayRef.current && bridgeHandleRef.current) {
            const targetFile = filesRef.current.find((f) => f.id === data.fileId && f.type !== 'folder');
            if (targetFile) {
              const relPath = targetFile.name;
              suppressedLocalWriteRef.current.set(relPath, Date.now());
              writeLocalFile(bridgeHandleRef.current, relPath, data.content)
                .then((stat) => {
                  bridgeCacheRef.current.set(`file:${relPath}`, {
                    type: 'file',
                    lastModified: stat.lastModified,
                    size: stat.size,
                    content: data.content
                  });
                })
                .catch(() => {});
            }
          }
        } else if (data.type === 'room_users') {
          setActiveUsers(Array.isArray(data.users) ? data.users : []);
          setPresenceLoaded(true);
        } else if (data.type === 'files_sync') {
          const synced: FileItem[] = data.files || [];
          setFiles(synced);
          const validIds = new Set(synced.filter((f) => f.type !== 'folder').map((f) => f.id));
          setOpenTabIds(prev => prev.filter((id) => validIds.has(id)));
          fetchGitStatusRef.current?.();
        } else if (data.type === 'file_saved') {
          fetchGitStatusRef.current?.();
          } else if (data.type === 'interview_lobby_status') {
            setLobbyStatus(data.status === 'waiting' ? 'waiting' : 'admitted');
          } else if (data.type === 'interview_lobby_update') {
            setWaitingCandidates(Array.isArray(data.waitingCandidates) ? data.waitingCandidates : []);
          } else if (data.type === 'interview_admitted') {
            setLobbyStatus('admitted');
            setShowInterviewPanel(true);
            setShowRunnerPanel(true);
            fetchRoomData();
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({
                type: 'join',
                roomId,
                token,
                userName: user?.name || 'User',
                userPicture: user?.picture || ''
              }));
            }
          } else if (data.type === 'interview_state' && data.interview) {
            setInterviewState(data.interview);
            setDisplayRemainingSec(Number(data.interview.remainingSeconds || 0));
            if (data.interview.status === 'ended' && !isOwner) {
              setUserRole('viewer');
            } else if (data.interview.status !== 'ended' && !isOwner && shareRole === 'editor') {
              setUserRole('editor');
            }
          } else if (data.type === 'interview_prompt_updated') {
            setInterviewState((prev) => (prev ? { ...prev, promptMarkdown: data.promptMarkdown || '' } : prev));
          } else if (data.type === 'interview_activity_logged' && data.entry) {
            setLiveActivity((prev) => [...prev.slice(-149), data.entry]);
          } else if (data.type === 'user_typing') {
          const targetFileId: string = data.fileId;
          const typerName: string = data.userName || 'Someone';
          if (!targetFileId) return;

          setTypingByFile(prev => {
            const current = prev[targetFileId] || [];
            if (current.includes(typerName)) return prev;
            return { ...prev, [targetFileId]: [...current, typerName] };
          });

          const timerKey = `${targetFileId}:${typerName}`;
          if (typingTimersRef.current[timerKey]) {
            clearTimeout(typingTimersRef.current[timerKey]);
          }
          typingTimersRef.current[timerKey] = setTimeout(() => {
            setTypingByFile(prev => {
              const current = prev[targetFileId] || [];
              const next = current.filter((n) => n !== typerName);
              if (next.length === 0) {
                const updated = { ...prev };
                delete updated[targetFileId];
                return updated;
              }
              return { ...prev, [targetFileId]: next };
            });
            delete typingTimersRef.current[timerKey];
          }, 1500);
        }
      };
    };

    connectWebSocket();

    return () => {
      isUnmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      Object.values(typingTimersRef.current).forEach(clearTimeout);
      typingTimersRef.current = {};
      const ws = socketRef.current;
      if (ws) {
        ws.onerror = null;
        ws.onclose = null;
        ws.onmessage = null;
        if (ws.readyState === WebSocket.OPEN) {
          ws.close();
        } else if (ws.readyState === WebSocket.CONNECTING) {
          ws.onopen = () => ws.close();
        }
      }
      socketRef.current = null;
    };
  }, [roomId, hasUser, token, isAuthLoading]);

  const openableFiles = files.filter((f) => f.type !== 'folder');
  const openableFilesMap = new Map(openableFiles.map((f) => [f.id, f]));
  const openTabs = openTabIds
    .map((id) => openableFilesMap.get(id))
    .filter((f): f is FileItem => Boolean(f));

  const activeFile = openTabs.find((f) => f.id === activeFileId) || null;

  useEffect(() => {
    if (!roomId || isLoading) return;
    localStorage.setItem(`cosync_tabs_${roomId}`, JSON.stringify(openTabIds));
    localStorage.setItem(`cosync_active_${roomId}`, activeFileId);
  }, [roomId, openTabIds, activeFileId, isLoading]);

  useEffect(() => {
    if (activeFileId && !openableFilesMap.has(activeFileId)) {
      setActiveFileId(openTabs[0]?.id || '');
    }
  }, [files, activeFileId]);

  useEffect(() => {
    if (activeFile?.language !== 'markdown') {
      setMarkdownPreview(false);
    }
  }, [activeFile?.id, activeFile?.language]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        socketRef.current.send(JSON.stringify({
          type: 'active_file',
          roomId,
          fileId: activeFile?.id || '',
          fileName: activeFile ? (activeFile.name.split('/').pop() || activeFile.name) : '',
          line: cursorPos.line
        }));
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [activeFile?.id, cursorPos.line, roomId, connectionState]);

  useEffect(() => {
    if (roomMode !== 'interview' || !interviewState) return;
    setDisplayRemainingSec(Number(interviewState.remainingSeconds || 0));
    if (interviewState.status !== 'live' || interviewState.durationMinutes <= 0) return;
    const timer = setInterval(() => {
      setDisplayRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [roomMode, interviewState]);

  useEffect(() => {
    if (roomMode !== 'interview' || isOwner || lobbyStatus !== 'admitted' || interviewState?.status !== 'live') return;
    let hiddenAt = 0;
    const onVisibilityChange = () => {
      const ws = socketRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      if (document.hidden) {
        hiddenAt = Date.now();
        ws.send(JSON.stringify({
          type: 'interview_activity',
          eventType: 'tab_blur',
          detail: 'Candidate switched browser tab or minimized window'
        }));
      } else if (hiddenAt > 0) {
        const secs = Math.max(1, Math.round((Date.now() - hiddenAt) / 1000));
        hiddenAt = 0;
        ws.send(JSON.stringify({
          type: 'interview_activity',
          eventType: 'tab_return',
          detail: `Returned to interview tab (away ${secs}s)`
        }));
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [roomMode, isOwner, lobbyStatus, interviewState?.status]);

  const handleInterviewAction = async (action: 'start' | 'pause' | 'resume' | 'extend' | 'end' | 'reopen', minutes = 10) => {
    if (!token || !roomId || !isOwner || isUpdatingInterview) return;
    setIsUpdatingInterview(true);
    try {
      const res = await fetch(`${API_URL}/api/interviews/${roomId}/state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ action, minutes })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update interview state');
      if (data.interview) {
        setInterviewState(data.interview);
        setDisplayRemainingSec(Number(data.interview.remainingSeconds || 0));
      }
      if (action === 'end') showToast('Interview ended — candidate code locked to read-only');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update interview', 'error');
    } finally {
      setIsUpdatingInterview(false);
    }
  };

  const handleAdmitCandidate = async (targetUserId?: string) => {
    if (!token || !roomId || !isOwner || isUpdatingInterview) return;
    setIsUpdatingInterview(true);
    try {
      const res = await fetch(`${API_URL}/api/interviews/${roomId}/admit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(targetUserId ? { userId: targetUserId } : { admitAll: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to admit candidate');
      if (data.interview) {
        setInterviewState(data.interview);
        setDisplayRemainingSec(Number(data.interview.remainingSeconds || 0));
      }
      if (targetUserId) {
        setWaitingCandidates((prev) => prev.filter((c) => c.userId !== targetUserId));
      } else {
        setWaitingCandidates([]);
      }
      showToast('Candidate admitted to interview');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to admit candidate', 'error');
    } finally {
      setIsUpdatingInterview(false);
    }
  };

  const handleCodeChange = useCallback((newContent: string) => {
    if (!activeFile || userRole !== 'editor') return;

    const prevLength = activeFile.content?.length || 0;
    const insertedLen = newContent.length - prevLength;
    if (
      roomMode === 'interview' &&
      !isOwner &&
      interviewState?.status === 'live' &&
      insertedLen > 120 &&
      socketRef.current?.readyState === WebSocket.OPEN
    ) {
      socketRef.current.send(JSON.stringify({
        type: 'interview_activity',
        eventType: 'large_paste',
        detail: `Inserted ${insertedLen} characters at once in ${activeFile.name}`
      }));
    }

    setFiles(prev => prev.map(file => {
      if (file.id === activeFile.id) {
        return { ...file, content: newContent };
      }
      return file;
    }));

    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'code_change',
        roomId,
        fileId: activeFile.id,
        content: newContent
      }));

      const now = Date.now();
      if (now - lastTypingEmitRef.current > 400) {
        lastTypingEmitRef.current = now;
        socketRef.current.send(JSON.stringify({
          type: 'typing',
          roomId,
          fileId: activeFile.id,
          userName: user?.name || 'Someone'
        }));
      }
    }

    if (bridgeTwoWayRef.current && bridgeHandleRef.current) {
      const targetHandle = bridgeHandleRef.current;
      const targetPath = activeFile.name;
      if (localWriteDebounceRef.current[targetPath]) {
        clearTimeout(localWriteDebounceRef.current[targetPath]);
      }
      localWriteDebounceRef.current[targetPath] = setTimeout(() => {
        suppressedLocalWriteRef.current.set(targetPath, Date.now());
        writeLocalFile(targetHandle, targetPath, newContent)
          .then((stat) => {
            bridgeCacheRef.current.set(`file:${targetPath}`, {
              type: 'file',
              lastModified: stat.lastModified,
              size: stat.size,
              content: newContent
            });
          })
          .catch(() => {});
        delete localWriteDebounceRef.current[targetPath];
      }, 350);
    }
  }, [activeFile, userRole, roomId, user?.name]);

  const runBridgeSync = useCallback(async (options?: { initialMode?: 'replace' | 'merge'; silent?: boolean }) => {
    const handle = bridgeHandleRef.current;
    if (!handle || !token || !roomId || userRole !== 'editor' || bridgeSyncInFlightRef.current) return;

    bridgeSyncInFlightRef.current = true;
    if (!options?.silent) {
      setLocalBridge(prev => ({ ...prev, syncing: true, error: '' }));
    }

    try {
      const prevCache = bridgeCacheRef.current;
      const { entries, nextCache, skippedCount } = await scanLocalDirectory(handle, prevCache);
      const isInitial = Boolean(options?.initialMode);
      const now = Date.now();

      const upserts: Array<{ name: string; type: 'file' | 'folder'; content?: string }> = [];
      const deletes: string[] = [];

      if (isInitial) {
        for (const entry of entries) {
          upserts.push({
            name: entry.name,
            type: entry.type,
            content: entry.type === 'file' ? entry.content : ''
          });
        }
      } else {
        for (const entry of entries) {
          const cacheKey = `${entry.type}:${entry.name}`;
          const prev = prevCache.get(cacheKey);
          const suppressedAt = suppressedLocalWriteRef.current.get(entry.name);
          if (suppressedAt && now - suppressedAt < 2500) {
            continue;
          }
          if (!prev) {
            upserts.push({
              name: entry.name,
              type: entry.type,
              content: entry.type === 'file' ? entry.content : ''
            });
          } else if (entry.type === 'file' && prev.content !== entry.content) {
            upserts.push({
              name: entry.name,
              type: 'file',
              content: entry.content
            });
          }
        }

        for (const [key, prev] of prevCache.entries()) {
          if (!nextCache.has(key)) {
            const path = key.slice(prev.type.length + 1);
            deletes.push(path);
          }
        }
      }

      const fileCount = entries.filter((e) => e.type === 'file').length;
      if (!isInitial && upserts.length === 0 && deletes.length === 0) {
        bridgeCacheRef.current = nextCache;
        setLocalBridge(prev => ({
          ...prev,
          syncing: false,
          syncedCount: fileCount,
          skippedCount,
          error: ''
        }));
        return;
      }

      const res = await fetch(`${API_URL}/api/room/${roomId}/files/bridge-sync`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          replaceAll: options?.initialMode === 'replace',
          upserts,
          deletes
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sync local folder');
      }

      bridgeCacheRef.current = nextCache;
      const syncedFiles: FileItem[] = data.files || [];
      setFiles(syncedFiles);

      if (openTabIdsRef.current.length === 0) {
        const entryFile = pickEntryFile(syncedFiles);
        if (entryFile) {
          setOpenTabIds([entryFile.id]);
          setActiveFileId(entryFile.id);
        }
      }

      let changeLabel = '';
      if (isInitial) {
        changeLabel = `Synced ${fileCount} ${fileCount === 1 ? 'file' : 'files'}`;
      } else if (upserts.length === 1 && deletes.length === 0) {
        changeLabel = `Updated ${upserts[0].name}`;
      } else if (deletes.length === 1 && upserts.length === 0) {
        changeLabel = `Removed ${deletes[0]}`;
      } else {
        const totalOps = upserts.length + deletes.length;
        changeLabel = `Synced ${totalOps} changes`;
      }

      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setLocalBridge(prev => ({
        ...prev,
        syncing: false,
        syncedCount: fileCount,
        skippedCount,
        lastSyncedAt: timeStr,
        lastChangeLabel: changeLabel,
        error: ''
      }));
      fetchGitStatusRef.current?.();
      if (isInitial) {
        showToast(`Linked local folder "${handle.name}" (${fileCount} files)`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Local folder sync failed';
      const permRevoked = err instanceof DOMException && err.name === 'NotAllowedError';
      setLocalBridge(prev => ({
        ...prev,
        syncing: false,
        watching: permRevoked ? false : prev.watching,
        error: permRevoked ? 'Folder permission expired. Click Sync or reconnect.' : msg
      }));
      if (!options?.silent) {
        showToast(msg, 'error');
      }
    } finally {
      bridgeSyncInFlightRef.current = false;
    }
  }, [roomId, token, userRole, showToast]);

  const activateLocalBridge = useCallback(async (handle: LocalDirectoryHandle, mode: 'replace' | 'merge') => {
    bridgeHandleRef.current = handle;
    bridgeCacheRef.current = new Map();
    suppressedLocalWriteRef.current.clear();
    setLocalBridge(prev => ({
      ...prev,
      connected: true,
      folderName: handle.name,
      watching: true,
      twoWay: false,
      syncing: true,
      syncedCount: 0,
      skippedCount: 0,
      lastSyncedAt: '',
      lastChangeLabel: '',
      error: ''
    }));
    setRequestedSidebarTab({ tab: 'explorer', nonce: Date.now() });
    await runBridgeSync({ initialMode: mode });
  }, [runBridgeSync]);

  const handleConnectLocalBridge = useCallback(async () => {
    if (userRole !== 'editor') return;
    if (!isLocalBridgeSupported()) {
      showToast('Local Folder Bridge requires Chrome, Edge, or Brave.', 'error');
      return;
    }
    try {
      const handle = await pickLocalDirectory();
      const allowed = await ensureDirectoryPermission(handle, 'read');
      if (!allowed) {
        showToast('Read permission is required to sync this folder', 'error');
        return;
      }
      if (filesRef.current.length > 0) {
        pendingBridgeHandleRef.current = handle;
        setPendingBridgeModal({ folderName: handle.name });
        return;
      }
      await activateLocalBridge(handle, 'replace');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      showToast(err instanceof Error ? err.message : 'Could not open local folder', 'error');
    }
  }, [userRole, activateLocalBridge, showToast]);

  const handleConfirmBridgeConnect = async (mode: 'replace' | 'merge') => {
    const handle = pendingBridgeHandleRef.current;
    pendingBridgeHandleRef.current = null;
    setPendingBridgeModal(null);
    if (!handle) return;
    await activateLocalBridge(handle, mode);
  };

  const handleToggleBridgeWatching = useCallback(() => {
    setLocalBridge(prev => {
      const nextWatching = !prev.watching;
      if (nextWatching) {
        setTimeout(() => runBridgeSync({ silent: true }), 0);
      }
      return { ...prev, watching: nextWatching, error: nextWatching ? '' : prev.error };
    });
  }, [runBridgeSync]);

  const handleToggleBridgeTwoWay = useCallback(async () => {
    const handle = bridgeHandleRef.current;
    if (!handle) return;
    if (localBridge.twoWay) {
      setLocalBridge(prev => ({ ...prev, twoWay: false }));
      showToast('Switched to read-only local watch');
      return;
    }
    try {
      const allowed = await ensureDirectoryPermission(handle, 'readwrite');
      if (!allowed) {
        showToast('Write permission denied — staying in read-only watch mode', 'error');
        return;
      }
      setLocalBridge(prev => ({ ...prev, twoWay: true }));
      showToast('Two-way sync enabled — collaborator edits save to disk');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not enable two-way sync', 'error');
    }
  }, [localBridge.twoWay, showToast]);

  const handleDisconnectLocalBridge = useCallback(() => {
    bridgeHandleRef.current = null;
    bridgeCacheRef.current = new Map();
    suppressedLocalWriteRef.current.clear();
    Object.values(localWriteDebounceRef.current).forEach(clearTimeout);
    localWriteDebounceRef.current = {};
    setLocalBridge({
      supported: isLocalBridgeSupported(),
      connected: false,
      folderName: '',
      watching: false,
      twoWay: false,
      syncing: false,
      syncedCount: 0,
      skippedCount: 0,
      lastSyncedAt: '',
      lastChangeLabel: '',
      error: ''
    });
    showToast('Local folder disconnected');
  }, [showToast]);

  useEffect(() => {
    if (!localBridge.connected || !localBridge.watching || !token || !roomId || userRole !== 'editor') return;
    const timer = setInterval(() => {
      runBridgeSync({ silent: true });
    }, 1500);
    return () => clearInterval(timer);
  }, [localBridge.connected, localBridge.watching, token, roomId, userRole, runBridgeSync]);

  useEffect(() => {
    return () => {
      bridgeHandleRef.current = null;
      bridgeCacheRef.current = new Map();
      Object.values(localWriteDebounceRef.current).forEach(clearTimeout);
      localWriteDebounceRef.current = {};
    };
  }, [roomId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setQuickOpenQuery('');
        setQuickOpenIndex(0);
        setShowQuickOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || (e.shiftKey && e.key.toLowerCase() === 'p'))) {
        e.preventDefault();
        e.stopPropagation();
        setCommandQuery('');
        setCommandIndex(0);
        setShowCommandPalette(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        e.stopPropagation();
        setSidebarPanelOpen(prev => !prev);
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        const target = e.target as HTMLElement | null;
        const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.closest('.cm-editor');
        if (!isInput) {
          e.preventDefault();
          setShowShortcutsModal(prev => !prev);
        }
      } else if (e.key === 'Escape') {
        setShowQuickOpen(false);
        setShowCommandPalette(false);
        setShowShortcutsModal(false);
        setTabContextMenu(null);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const handleSelectFile = useCallback((id: string) => {
    setOpenTabIds(prev => (prev.includes(id) ? prev : [...prev, id]));
    setActiveFileId(id);
  }, []);

  const handleJumpToUser = useCallback((targetUser: ActiveUser) => {
    if (!targetUser.activeFileId) return;
    handleSelectFile(targetUser.activeFileId);
    setJumpRequest({ line: targetUser.activeLine || 1, nonce: Date.now() });
  }, [handleSelectFile]);

  const activeSpeaker = activeUsers.find((u) => u.id !== selfId && voice.speakingUserIds[u.id]) || null;

  useEffect(() => {
    if (!followSpeaker || !activeSpeaker?.activeFileId) return;
    handleSelectFile(activeSpeaker.activeFileId);
    setJumpRequest({ line: activeSpeaker.activeLine || 1, nonce: Date.now() });
  }, [followSpeaker, activeSpeaker?.id, activeSpeaker?.activeFileId, activeSpeaker?.activeLine, handleSelectFile]);

  const handleCloseTab = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const idx = openTabIds.indexOf(id);
    const nextTabs = openTabIds.filter((tabId) => tabId !== id);
    setOpenTabIds(nextTabs);

    if (activeFileId === id) {
      const fallbackId = nextTabs[idx] || nextTabs[idx - 1] || '';
      setActiveFileId(fallbackId);
    }
  };

  const handleCreateItem = async (name: string, type: 'file' | 'folder', content = '') => {
    if (!token || userRole !== 'editor') return;
    const res = await fetch(`${API_URL}/api/room/${roomId}/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ name, type, content })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to create item');
    }
    setFiles(data.files || []);
    if (bridgeTwoWayRef.current && bridgeHandleRef.current && data.item?.name) {
      const targetHandle = bridgeHandleRef.current;
      const relPath = data.item.name;
      suppressedLocalWriteRef.current.set(relPath, Date.now());
      if (type === 'folder') {
        ensureLocalFolder(targetHandle, relPath)
          .then(() => {
            bridgeCacheRef.current.set(`folder:${relPath}`, {
              type: 'folder',
              lastModified: 0,
              size: 0,
              content: ''
            });
          })
          .catch(() => {});
      } else {
        writeLocalFile(targetHandle, relPath, content)
          .then((stat) => {
            bridgeCacheRef.current.set(`file:${relPath}`, {
              type: 'file',
              lastModified: stat.lastModified,
              size: stat.size,
              content
            });
          })
          .catch(() => {});
      }
    }
    if (type === 'file' && data.item?.id) {
      setOpenTabIds(prev => (prev.includes(data.item.id) ? prev : [...prev, data.item.id]));
      setActiveFileId(data.item.id);
    }
    fetchGitStatus();
    showToast(`${type === 'folder' ? 'Folder' : 'File'} created`);
  };

  const handleDuplicateItem = async (file: FileItem) => {
    const parts = file.name.split('/');
    const baseName = parts[parts.length - 1];
    const dir = parts.length > 1 ? `${parts.slice(0, -1).join('/')}/` : '';
    const dotIdx = baseName.lastIndexOf('.');
    const copyBase = dotIdx > 0
      ? `${baseName.slice(0, dotIdx)}-copy${baseName.slice(dotIdx)}`
      : `${baseName}-copy`;

    try {
      await handleCreateItem(`${dir}${copyBase}`, 'file', file.content || '');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to duplicate file', 'error');
    }
  };

  const handleBulkReplace = async (updates: Array<{ id: string; content: string }>) => {
    if (!token || userRole !== 'editor') return;
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/files/bulk-replace`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ updates })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to replace');
      setFiles(data.files || []);
      if (bridgeTwoWayRef.current && bridgeHandleRef.current) {
        const targetHandle = bridgeHandleRef.current;
        const updatedIds = new Set(updates.map((u) => u.id));
        const replacedFiles: FileItem[] = (data.files || []).filter((f: FileItem) => updatedIds.has(f.id) && f.type !== 'folder');
        for (const rf of replacedFiles) {
          suppressedLocalWriteRef.current.set(rf.name, Date.now());
          writeLocalFile(targetHandle, rf.name, rf.content || '')
            .then((stat) => {
              bridgeCacheRef.current.set(`file:${rf.name}`, {
                type: 'file',
                lastModified: stat.lastModified,
                size: stat.size,
                content: rf.content || ''
              });
            })
            .catch(() => {});
        }
      }
      fetchGitStatus();
      showToast(`Updated ${updates.length} ${updates.length === 1 ? 'file' : 'files'}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Replace failed', 'error');
    }
  };

  const confirmDeleteItem = async () => {
    if (!token || !deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);

    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/files/${target.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete item');
      }
      const updatedFiles: FileItem[] = data.files || [];
      setFiles(updatedFiles);
      if (bridgeTwoWayRef.current && bridgeHandleRef.current) {
        const targetHandle = bridgeHandleRef.current;
        suppressedLocalWriteRef.current.set(target.name, Date.now());
        if (target.type === 'folder') {
          const prefix = `${target.name}/`;
          for (const key of Array.from(bridgeCacheRef.current.keys())) {
            const p = key.replace(/^(file|folder):/, '');
            if (p === target.name || p.startsWith(prefix)) {
              bridgeCacheRef.current.delete(key);
            }
          }
        } else {
          bridgeCacheRef.current.delete(`file:${target.name}`);
        }
        deleteLocalPath(targetHandle, target.name).catch(() => {});
      }
      const validIds = new Set(updatedFiles.filter((f) => f.type !== 'folder').map((f) => f.id));
      const remainingTabs = openTabIds.filter((id) => validIds.has(id));
      setOpenTabIds(remainingTabs);
      if (activeFileId && !validIds.has(activeFileId)) {
        setActiveFileId(remainingTabs[0] || '');
      }
      fetchGitStatus();
      showToast(`${target.type === 'folder' ? 'Folder' : 'File'} deleted`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete item', 'error');
    }
  };

  const handleRenameItem = async (fileId: string, newName: string) => {
    if (!token || userRole !== 'editor') return;
    const prevTarget = filesRef.current.find((f) => f.id === fileId);
    const snapshotFiles = filesRef.current.slice();
    const res = await fetch(`${API_URL}/api/room/${roomId}/files/${fileId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ name: newName })
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to rename item');
    }
    setFiles(data.files || []);
    if (bridgeTwoWayRef.current && bridgeHandleRef.current && prevTarget) {
      const targetHandle = bridgeHandleRef.current;
      const oldPath = prevTarget.name;
      const cleanNew = newName.trim().replace(/^\/+|\/+$/g, '');
      const itemType: 'file' | 'folder' = prevTarget.type === 'folder' ? 'folder' : 'file';
      suppressedLocalWriteRef.current.set(oldPath, Date.now());
      suppressedLocalWriteRef.current.set(cleanNew, Date.now());
      if (itemType === 'folder') {
        const oldPrefix = `${oldPath}/`;
        for (const key of Array.from(bridgeCacheRef.current.keys())) {
          const p = key.replace(/^(file|folder):/, '');
          if (p === oldPath || p.startsWith(oldPrefix)) {
            bridgeCacheRef.current.delete(key);
          }
        }
        bridgeCacheRef.current.set(`folder:${cleanNew}`, { type: 'folder', lastModified: 0, size: 0, content: '' });
      } else {
        bridgeCacheRef.current.delete(`file:${oldPath}`);
        bridgeCacheRef.current.set(`file:${cleanNew}`, {
          type: 'file',
          lastModified: Date.now(),
          size: new Blob([prevTarget.content || '']).size,
          content: prevTarget.content || ''
        });
      }
      renameLocalPath(targetHandle, oldPath, cleanNew, itemType, snapshotFiles).catch(() => {});
    }
    fetchGitStatus();
    showToast('Renamed');
  };

  const handleUpdateSharing = async (updates: {
    shareVisibility?: 'signed-in' | 'invited';
    shareRole?: 'editor' | 'viewer';
    invitedEmails?: string[];
  }) => {
    if (!token || !isOwner || !permissionsLoaded || isUpdatingSharing) return;
    setIsUpdatingSharing(true);
    try {
      const res = await fetch(`${API_URL}/api/rooms/${roomId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update sharing');
      const nextVisibility = data.shareVisibility === 'signed-in' ? 'signed-in' : 'invited';
      const nextRole = data.shareRole === 'editor' ? 'editor' : 'viewer';
      setShareVisibility(nextVisibility);
      setShareRole(nextRole);
      setInvitedEmails(Array.isArray(data.invitedEmails) ? data.invitedEmails : []);
      if (updates.shareRole !== undefined) {
        showToast(`Link access updated: ${nextRole === 'viewer' ? 'Viewer' : 'Editor'}`);
      } else if (updates.shareVisibility !== undefined) {
        showToast(`Link access updated: ${nextVisibility === 'invited' ? 'Invited only' : 'Anyone with link'}`);
      } else if (updates.invitedEmails !== undefined) {
        showToast('Invited list updated');
      } else {
        showToast('Sharing settings updated');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update sharing', 'error');
    } finally {
      setIsUpdatingSharing(false);
    }
  };

  const handleRegenerateLink = async () => {
    if (!token || !isOwner) return;
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/regenerate-link`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reset invite link');
      if (data.shareCode) {
        setShareCode(data.shareCode);
      }
      showToast('Invite link reset — previous links revoked');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to reset invite link', 'error');
    }
  };

  const handleDownloadZip = async () => {
    const zip = new JSZip();
    for (const item of files) {
      if (item.type === 'folder') {
        zip.folder(item.name);
      } else {
        zip.file(item.name, item.content || '');
      }
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = roomTitle.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace';
    link.href = url;
    link.download = `${safeName}.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${safeName}.zip`);
  };

  const openPushDialog = () => {
    if (!gitStatus || gitStatus.changedCount === 0) {
      showToast('No changes to push', 'info');
      return;
    }
    setShowPushModal(true);
    setPushError('');
    setPushSuccessUrl('');
    setCommitMessage('');
    fetchGitStatus();
  };

  const handlePullGithub = async (targetBranch?: string) => {
    const branchToPull = targetBranch || githubBranch || 'main';
    if (!token || isPullingGithub || userRole !== 'editor') return;
    setIsPullingGithub(true);
    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/pull-github`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ branch: branchToPull })
      });
      const data = await res.json();
      if (res.status === 401 || data.needsReconnect) {
        setGitAuthExpired(true);
      }
      if (!res.ok) throw new Error(data.error || 'Failed to pull from GitHub');
      setFiles(data.files || []);
      if (data.branch) setGithubBranch(data.branch);
      await fetchGitStatus();
      showToast(targetBranch ? `Switched to ${data.branch || branchToPull}` : 'Pulled latest changes from GitHub');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Pull failed', 'error');
    } finally {
      setIsPullingGithub(false);
    }
  };

  const handlePushGithub = async () => {
    const trimmedMessage = commitMessage.trim();
    if (!token || isPushing) return;
    if (!gitStatus || gitStatus.changedCount === 0) {
      setPushError('No changes to push');
      return;
    }
    if (!trimmedMessage) {
      setPushError('Commit message is required');
      return;
    }
    setIsPushing(true);
    setPushError('');
    setPushSuccessUrl('');

    try {
      const res = await fetch(`${API_URL}/api/room/${roomId}/push-github`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ commitMessage: trimmedMessage })
      });
      const data = await res.json();
      if (res.status === 401 || data.needsReconnect) {
        setGitAuthExpired(true);
      }
      if (!res.ok) {
        throw new Error(data.error || 'Failed to push to GitHub');
      }
      setPushSuccessUrl(data.commitUrl || '');
      setCommitMessage('');
      fetchGitStatus();
      showToast('Pushed commit to GitHub');
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Failed to push to GitHub');
    } finally {
      setIsPushing(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  if (!isAuthLoading && (!user || !token)) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
        <Navbar />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div
            className="cs-modal"
            style={{
              width: '100%',
              maxWidth: '380px',
              padding: '32px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '16px',
              textAlign: 'center'
            }}
          >
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Sign in required</h2>
            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)' }}>
              Sign in to open and collaborate in this workspace.
            </p>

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
                  width="316"
                />
              </div>
            ) : (
              <div style={{ fontSize: '12.5px', color: 'var(--warning-text)' }}>
                Missing VITE_GOOGLE_CLIENT_ID
              </div>
            )}

            {authError && (
              <div style={{ color: 'var(--danger-text)', fontSize: '12.5px' }}>
                {authError}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (roomError) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
        <Navbar user={user} onLogout={handleLogout} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '14px', padding: '20px', textAlign: 'center' }}>
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>Workspace not found</h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '14px', maxWidth: '400px' }}>{roomError}</p>
          <button
            onClick={() => navigate('/')}
            className="cs-btn-primary"
            style={{ height: '38px', padding: '0 18px', fontSize: '13px', marginTop: '4px' }}
          >
            Back to Workspaces
          </button>
        </div>
      </div>
    );
  }

  if (isAuthLoading || isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', overflow: 'hidden' }}>
        <Navbar
          user={user}
          roomTitle={roomTitle}
          shareCode={shareCode}
          selfId={selfId}
          activeUsers={activeUsers}
          showRoomControls={true}
          permissionsLoaded={false}
          onlineLabel="Connecting..."
          currentRoomId={roomId || ''}
          switcherWorkspaces={switcherWorkspaces}
          planLabel={planLabel}
          storageSummary={storageSummary}
          storageWarningPercent={storageWarningPercent}
          onOpenPlans={() => navigate('/?tab=plans')}
          onLogout={handleLogout}
        />
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          <div style={{ width: '48px', backgroundColor: 'var(--chrome)', borderRight: '1px solid var(--border)', padding: '12px 6px', display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
            <div className="cs-skeleton" style={{ width: '32px', height: '32px' }} />
            <div className="cs-skeleton" style={{ width: '32px', height: '32px' }} />
            <div className="cs-skeleton" style={{ width: '32px', height: '32px' }} />
          </div>
          <div className="cs-hide-mobile" style={{ width: '260px', backgroundColor: 'var(--surface-muted)', borderRight: '1px solid var(--border)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div className="cs-skeleton" style={{ width: '120px', height: '14px' }} />
            <div className="cs-skeleton" style={{ width: '100%', height: '24px' }} />
            <div className="cs-skeleton" style={{ width: '85%', height: '24px' }} />
            <div className="cs-skeleton" style={{ width: '92%', height: '24px' }} />
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', backgroundColor: 'var(--surface)' }}>
            <div style={{ height: '38px', backgroundColor: 'var(--surface-muted)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', padding: '0 12px', gap: '8px' }}>
              <div className="cs-skeleton" style={{ width: '110px', height: '22px' }} />
              <div className="cs-skeleton" style={{ width: '100px', height: '22px' }} />
            </div>
            <div style={{ flex: 1, padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="cs-skeleton" style={{ width: '48%', height: '16px' }} />
              <div className="cs-skeleton" style={{ width: '65%', height: '16px' }} />
              <div className="cs-skeleton" style={{ width: '35%', height: '16px' }} />
              <div className="cs-skeleton" style={{ width: '58%', height: '16px' }} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const activeFileTypers = activeFile ? (typingByFile[activeFile.id] || []) : [];

  const getConnectionStatusText = () => {
    if (connectionState === 'reconnecting') return 'Reconnecting...';
    if (connectionState === 'connecting') return 'Connecting...';
    if (isAdminView) return 'Admin view · Read-only';
    if (userRole === 'viewer') return 'Connected · View-only';
    return 'Synced';
  };

  const getStatusDotColor = () => {
    if (connectionState !== 'connected') return 'var(--warning-dot)';
    return 'var(--success-dot)';
  };

  const hasGitChanges = Boolean(gitStatus && gitStatus.changedCount > 0);
  const onlineLabel = presenceLoaded ? `${activeUsers.length} online` : 'Connecting...';

  const quickOpenFiles = openableFiles.filter((f) =>
    f.name.toLowerCase().includes(quickOpenQuery.trim().toLowerCase())
  );

  const commands = [
    { id: 'quick-open', label: 'Go to File...', shortcut: 'Ctrl+P', icon: 'file', run: () => { setQuickOpenQuery(''); setQuickOpenIndex(0); setShowQuickOpen(true); } },
    { id: 'explorer', label: 'Open Explorer', shortcut: 'Ctrl+B', icon: 'folder', run: () => setRequestedSidebarTab({ tab: 'explorer', nonce: Date.now() }) },
    { id: 'search', label: 'Search Across Files', shortcut: '', icon: 'search', run: () => setRequestedSidebarTab({ tab: 'search', nonce: Date.now() }) },
    { id: 'git', label: 'Open Source Control', shortcut: '', icon: 'git', run: () => setRequestedSidebarTab({ tab: 'git', nonce: Date.now() }) },
    { id: 'settings', label: 'Open Settings', shortcut: '', icon: 'settings', run: () => setRequestedSidebarTab({ tab: 'settings', nonce: Date.now() }) },
    { id: 'toggle-sidebar', label: 'Toggle Sidebar Panel', shortcut: 'Ctrl+B', icon: 'sidebar', run: () => setSidebarPanelOpen(prev => !prev) },
    { id: 'toggle-wrap', label: `Word Wrap: ${editorSettings.wordWrap ? 'Off' : 'On'}`, shortcut: '', icon: 'wrap', run: () => handleChangeEditorSettings({ ...editorSettings, wordWrap: !editorSettings.wordWrap }) },
    { id: 'voice', label: voice.voiceJoined ? (voice.isMuted ? 'Unmute Microphone' : 'Mute Microphone') : 'Join Voice Chat', shortcut: '', icon: 'mic', run: () => (voice.voiceJoined ? voice.toggleMute() : voice.joinVoice()) },
    ...(userRole === 'editor' ? [
      { id: 'local-bridge-connect', label: localBridge.connected ? 'Change Local Folder...' : 'Connect Local Folder...', shortcut: '', icon: 'link', run: handleConnectLocalBridge },
      ...(localBridge.connected ? [
        { id: 'local-bridge-sync', label: 'Sync Local Folder Now', shortcut: '', icon: 'link', run: () => runBridgeSync() },
        { id: 'local-bridge-watch', label: localBridge.watching ? 'Pause Local Folder Watch' : 'Resume Local Folder Watch', shortcut: '', icon: 'link', run: handleToggleBridgeWatching },
        { id: 'local-bridge-disconnect', label: 'Disconnect Local Folder', shortcut: '', icon: 'link', run: handleDisconnectLocalBridge }
      ] : [])
    ] : []),
    ...(activeFile?.language === 'markdown' ? [{ id: 'md-preview', label: markdownPreview ? 'Show Markdown Source' : 'Preview Markdown', shortcut: '', icon: 'file', run: () => setMarkdownPreview(prev => !prev) }] : []),
    ...(githubRepo && userRole === 'editor' && hasGitChanges ? [{ id: 'push', label: 'Push to GitHub...', shortcut: '', icon: 'git', run: openPushDialog }] : []),
    { id: 'export', label: 'Export Workspace as ZIP', shortcut: '', icon: 'zip', run: handleDownloadZip },
    { id: 'shortcuts', label: 'Keyboard Shortcuts', shortcut: '?', icon: 'key', run: () => setShowShortcutsModal(true) },
    { id: 'tour', label: 'Workspace Tour', shortcut: '', icon: 'compass', run: () => setShowRoomTour(true) }
  ].filter((cmd) => cmd.label.toLowerCase().includes(commandQuery.trim().toLowerCase()));

  const renderPaletteIcon = (kind: string) => {
    const color = 'var(--text-muted)';
    if (kind === 'search') return <SearchIcon size={15} color={color} />;
    if (kind === 'git') return <GitBranchIcon size={15} color={color} />;
    if (kind === 'folder') return <FolderIcon size={15} color={color} />;
    if (kind === 'mic') return <MicIcon size={15} color={color} />;
    if (kind === 'settings') return <SettingsIcon size={15} color={color} />;
    if (kind === 'zip') return <DownloadIcon size={15} color={color} />;
    if (kind === 'key') return <KeyboardIcon size={15} color={color} />;
    if (kind === 'compass') return <CompassIcon size={15} color={color} />;
    if (kind === 'wrap') return <WrapTextIcon size={15} color={color} />;
    if (kind === 'sidebar') return <PanelLeftIcon size={15} color={color} />;
    if (kind === 'link') return <LinkIcon size={15} color={color} />;
    return <FileIcon size={15} color={color} />;
  };

  const formatTimer = (secs: number) => {
    const safe = Math.max(0, Math.floor(secs));
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const rem = safe % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
  };

  if (roomMode === 'interview' && lobbyStatus === 'waiting' && !isOwner) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
        <Navbar user={user} roomTitle={roomTitle} onLogout={handleLogout} />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div className="cs-modal" style={{ width: '100%', maxWidth: '440px', padding: '32px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '16px', alignItems: 'center' }}>
            <span className="cs-pill">
              <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--accent)' }} />
              Interview Waiting Room
            </span>
            <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>{roomTitle}</h2>
            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              Waiting for {ownerName || 'the interviewer'} to admit you. Once admitted, the coding prompt and editor will appear automatically.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
              <span className="cs-spinner" />
              <span>{connectionState === 'connected' ? 'Connected to waiting room' : 'Connecting...'}</span>
            </div>
            <button
              type="button"
              onClick={() => (voice.voiceJoined ? voice.toggleMute() : voice.joinVoice())}
              className="cs-btn-secondary"
              style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
            >
              <MicIcon size={14} muted={voice.isMuted} />
              <span>{voice.voiceJoined ? (voice.isMuted ? 'Mic ready (Muted)' : 'Mic ready (Live)') : 'Test Mic & Join Audio'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--surface)', color: 'var(--text)', overflow: 'hidden' }}>
      <Navbar
        roomTitle={roomTitle}
        shareCode={shareCode}
        selfId={selfId}
        activeUsers={activeUsers}
        currentRoomId={roomId || ''}
        switcherWorkspaces={switcherWorkspaces}
        planLabel={planLabel}
        storageSummary={storageSummary}
        storageWarningPercent={storageWarningPercent}
        onOpenPlans={() => navigate('/?tab=plans')}
        speakingUserIds={voice.speakingUserIds}
        showRoomControls={true}
        isOwner={isOwner}
        isAdminView={isAdminView}
        userRole={userRole}
        permissionsLoaded={permissionsLoaded}
        isUpdatingSharing={isUpdatingSharing}
        shareVisibility={shareVisibility}
        shareRole={shareRole}
        invitedEmails={invitedEmails}
        onlineLabel={onlineLabel}
        onUpdateSharing={handleUpdateSharing}
        onRegenerateLink={handleRegenerateLink}
        voiceJoined={voice.voiceJoined}
        isMuted={voice.isMuted}
        pttActive={voice.pttActive}
        connectionQuality={voice.connectionQuality}
        followSpeaker={followSpeaker}
        onJoinVoice={voice.joinVoice}
        onLeaveVoice={voice.leaveVoice}
        onToggleMute={voice.toggleMute}
        onToggleFollowSpeaker={() => setFollowSpeaker(prev => !prev)}
        onJumpToUser={handleJumpToUser}
        user={user}
        githubConnected={githubConnected}
        githubExpired={gitAuthExpired}
        githubUsername={githubUsername}
        onConnectGithub={handleConnectGithub}
        onDownloadZip={handleDownloadZip}
        onOpenShortcuts={() => setShowShortcutsModal(true)}
        onOpenCommandPalette={() => {
          setCommandQuery('');
          setCommandIndex(0);
          setShowCommandPalette(true);
        }}
        onOpenTour={() => setShowRoomTour(true)}
        onLogout={handleLogout}
      />

      {roomMode === 'interview' && interviewState && (
        <div style={{
          minHeight: '42px',
          padding: '6px 14px',
          backgroundColor: 'var(--chrome)',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          fontSize: '12.5px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span className="cs-pill">
              <span style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                backgroundColor: interviewState.status === 'live'
                  ? 'var(--success-dot)'
                  : interviewState.status === 'paused'
                    ? 'var(--warning-dot)'
                    : 'var(--text-secondary)'
              }} />
              Interview · {interviewState.status === 'waiting' ? 'Waiting' : interviewState.status === 'live' ? 'Live' : interviewState.status === 'paused' ? 'Paused' : 'Ended'}
            </span>

            {interviewState.durationMinutes > 0 && (
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontWeight: 600,
                color: displayRemainingSec <= 300 && interviewState.status === 'live' ? '#f59e0b' : 'var(--text)'
              }}>
                <ClockIcon size={13} />
                {formatTimer(displayRemainingSec)}
              </span>
            )}

            {interviewState.status === 'ended' && !isOwner && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: 'var(--text-secondary)' }}>
                <LockIcon size={13} />
                Session ended · Editor locked (read-only)
              </span>
            )}

            {isOwner && waitingCandidates.length > 0 && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '3px 10px', borderRadius: '999px', border: '1px solid var(--border-strong)', backgroundColor: 'var(--surface)' }}>
                <span style={{ fontWeight: 500, color: 'var(--text)' }}>
                  Waiting: {waitingCandidates.map((c) => c.name).join(', ')}
                </span>
                <button
                  type="button"
                  disabled={isUpdatingInterview}
                  onClick={() => handleAdmitCandidate()}
                  className="cs-btn-primary"
                  style={{ height: '24px', padding: '0 10px', fontSize: '11.5px' }}
                >
                  <UserCheckIcon size={12} />
                  <span>Admit & Start</span>
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {isOwner && (
              <>
                {interviewState.status === 'waiting' && (
                  <button
                    type="button"
                    disabled={isUpdatingInterview}
                    onClick={() => handleInterviewAction('start')}
                    className="cs-btn-primary"
                    style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                  >
                    <PlayIcon size={12} />
                    <span>Start</span>
                  </button>
                )}
                {interviewState.status === 'live' && (
                  <button
                    type="button"
                    disabled={isUpdatingInterview}
                    onClick={() => handleInterviewAction('pause')}
                    className="cs-btn-secondary"
                    style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                  >
                    <PauseIcon size={12} />
                    <span>Pause</span>
                  </button>
                )}
                {interviewState.status === 'paused' && (
                  <button
                    type="button"
                    disabled={isUpdatingInterview}
                    onClick={() => handleInterviewAction('resume')}
                    className="cs-btn-primary"
                    style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                  >
                    <PlayIcon size={12} />
                    <span>Resume</span>
                  </button>
                )}
                {interviewState.durationMinutes > 0 && interviewState.status !== 'ended' && (
                  <button
                    type="button"
                    disabled={isUpdatingInterview}
                    onClick={() => handleInterviewAction('extend', 10)}
                    className="cs-btn-secondary"
                    style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                  >
                    +10m
                  </button>
                )}
                {interviewState.status !== 'ended' ? (
                  <button
                    type="button"
                    disabled={isUpdatingInterview}
                    onClick={() => handleInterviewAction('end')}
                    className="cs-btn-secondary"
                    style={{ height: '28px', padding: '0 10px', fontSize: '12px', color: 'var(--danger-text)', borderColor: 'var(--danger-border)' }}
                  >
                    <LockIcon size={12} />
                    <span>End Interview</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isUpdatingInterview}
                      onClick={() => handleInterviewAction('reopen')}
                      className="cs-btn-secondary"
                      style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                    >
                      Reopen
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/interviews/${roomId}/review`)}
                      className="cs-btn-primary"
                      style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                    >
                      Review & Scorecard
                    </button>
                  </>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => setShowRunnerPanel((prev) => !prev)}
              className={showRunnerPanel ? 'cs-btn-primary' : 'cs-btn-secondary'}
              style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
            >
              <TerminalIcon size={12} />
              <span>Run Code</span>
            </button>
            <button
              type="button"
              onClick={() => setShowInterviewPanel((prev) => !prev)}
              className={showInterviewPanel ? 'cs-btn-primary' : 'cs-btn-secondary'}
              style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
            >
              <ClipboardIcon size={12} />
              <span>{isOwner ? 'Prompt & Notes' : 'Problem'}</span>
            </button>
          </div>
        </div>
      )}

      {isAdminView && (
        <div
          className="cs-callout-neutral"
          style={{
            padding: '8px 18px',
            borderLeft: 'none',
            borderRight: 'none',
            borderTop: 'none',
            fontSize: '12.5px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px'
          }}
        >
          <span>
            Viewing as administrator (read-only) — Owned by {ownerName || 'another user'}. This inspection is recorded in the admin audit log.
          </span>
          <button
            onClick={() => navigate('/admin/workspaces')}
            className="cs-btn-secondary"
            style={{ height: '26px', padding: '0 10px', fontSize: '12px' }}
          >
            <ArrowLeftIcon size={13} />
            <span>Back to Admin Console</span>
          </button>
        </div>
      )}

      <div className="cs-view-enter" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <Sidebar
          files={files}
          activeFileId={activeFile?.id || ''}
          typingByFile={typingByFile}
          userRole={userRole}
          panelOpen={sidebarPanelOpen}
          onTogglePanel={(next) => setSidebarPanelOpen(prev => (next !== undefined ? next : !prev))}
          githubRepo={githubRepo}
          githubBranch={githubBranch}
          githubBranches={githubBranches}
          gitAuthExpired={gitAuthExpired}
          onReconnectGithub={handleConnectGithub}
          requestedTab={requestedSidebarTab}
          gitStatus={gitStatus}
          isLoadingGitStatus={isLoadingGitStatus}
          onRefreshGitStatus={fetchGitStatus}
          onPullGithub={() => handlePullGithub()}
          onSwitchBranch={(branch) => handlePullGithub(branch)}
          isPullingGithub={isPullingGithub}
          editorSettings={editorSettings}
          onChangeEditorSettings={handleChangeEditorSettings}
          onOpenPushModal={githubRepo ? openPushDialog : undefined}
          onOpenShortcuts={() => setShowShortcutsModal(true)}
          onSelectFile={handleSelectFile}
          onCreateItem={handleCreateItem}
          onRenameItem={handleRenameItem}
          onDuplicateItem={handleDuplicateItem}
          onBulkReplace={handleBulkReplace}
          onRequestDeleteItem={setDeleteTarget}
          localBridge={localBridge}
          onConnectLocalBridge={handleConnectLocalBridge}
          onSyncLocalBridgeNow={() => runBridgeSync()}
          onToggleLocalBridgeWatching={handleToggleBridgeWatching}
          onToggleLocalBridgeTwoWay={handleToggleBridgeTwoWay}
          onDisconnectLocalBridge={handleDisconnectLocalBridge}
        />

        <main style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', backgroundColor: 'var(--bg)' }}>
          <div style={{
            height: '38px',
            minHeight: '38px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--surface)',
            borderBottom: '1px solid var(--border)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', height: '100%', overflowX: 'auto', flex: 1 }}>
              {openTabs.map((file) => {
                const isActive = activeFile?.id === file.id;
                const baseName = file.name.split('/').pop() || file.name;
                const tabTypers = typingByFile[file.id] || [];

                return (
                  <div
                    key={file.id}
                    onClick={() => setActiveFileId(file.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setTabContextMenu({ x: e.clientX, y: e.clientY, fileId: file.id });
                    }}
                    title={tabTypers.length > 0 ? `${file.name} (${tabTypers.join(', ')} typing...)` : file.name}
                    className={`cs-tab ${isActive ? 'cs-tab-active' : ''}`}
                    style={{
                      height: '100%',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '0 8px 0 14px',
                      borderRight: '1px solid var(--border)',
                      borderTop: isActive ? '2px solid var(--accent)' : '2px solid transparent',
                      backgroundColor: isActive ? 'var(--bg)' : 'transparent',
                      color: isActive ? 'var(--text)' : 'var(--text-secondary)',
                      fontSize: '12.5px',
                      fontWeight: isActive ? 500 : 400,
                      fontFamily: 'inherit',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      userSelect: 'none'
                    }}
                  >
                    {tabTypers.length > 0 && (
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--success-dot)', flexShrink: 0 }} />
                    )}
                    <span>{baseName}</span>
                    <button
                      onClick={(e) => handleCloseTab(file.id, e)}
                      title="Close tab"
                      aria-label={`Close ${baseName}`}
                      className="cs-tab-close"
                      style={{
                        width: '20px',
                        height: '20px',
                        border: 'none',
                        borderRadius: '4px',
                        backgroundColor: 'transparent',
                        color: 'inherit',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      <CloseIcon size={13} />
                    </button>
                  </div>
                );
              })}
            </div>

            {((activeFile && activeFile.language === 'markdown') || openTabs.length > 3) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 10px', flexShrink: 0, position: 'relative' }}>
                {activeFile && activeFile.language === 'markdown' && (
                  <button
                    onClick={() => setMarkdownPreview(prev => !prev)}
                    className="cs-btn-secondary"
                    style={{ height: '26px', padding: '0 10px', fontSize: '12px' }}
                  >
                    {markdownPreview ? <CodeIcon size={13} /> : <EyeIcon size={13} />}
                    <span>{markdownPreview ? 'Code' : 'Preview'}</span>
                  </button>
                )}
                {openTabs.length > 3 && (
                  <div style={{ position: 'relative' }}>
                    <button
                      type="button"
                      onClick={() => setShowTabsMenu(prev => !prev)}
                      title="Open tabs list"
                      className="cs-btn-secondary"
                      style={{ height: '26px', padding: '0 8px', fontSize: '12px', gap: '4px' }}
                    >
                      <span>{openTabs.length} tabs</span>
                      <ChevronDownIcon size={12} />
                    </button>
                    {showTabsMenu && (
                      <div
                        className="cs-popover"
                        style={{
                          position: 'absolute',
                          top: '32px',
                          right: 0,
                          width: '230px',
                          maxHeight: '260px',
                          overflowY: 'auto',
                          padding: '5px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '2px',
                          zIndex: 250
                        }}
                      >
                        {openTabs.map((t) => {
                          const selected = activeFile?.id === t.id;
                          return (
                            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <button
                                onClick={() => {
                                  setActiveFileId(t.id);
                                  setShowTabsMenu(false);
                                }}
                                className="cs-nav-item"
                                style={{
                                  flex: 1,
                                  minWidth: 0,
                                  padding: '6px 8px',
                                  fontSize: '12px',
                                  fontFamily: 'monospace',
                                  textAlign: 'left',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                                  color: selected ? 'var(--accent)' : 'var(--text)'
                                }}
                              >
                                {t.name}
                              </button>
                              <button
                                onClick={(e) => handleCloseTab(t.id, e)}
                                title="Close tab"
                                className="cs-btn-ghost"
                                style={{ width: '22px', height: '22px', padding: 0, flexShrink: 0 }}
                              >
                                <CloseIcon size={12} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {activeFile && (
            <div style={{
              height: '30px',
              minHeight: '30px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '0 14px',
              backgroundColor: 'var(--bg)',
              borderBottom: '1px solid var(--border)',
              fontSize: '12px',
              color: 'var(--text-muted)',
              overflow: 'hidden'
            }}>
              {activeFile.name.split('/').filter(Boolean).map((segment, index, arr) => {
                const isLast = index === arr.length - 1;
                return (
                  <span key={`${segment}-${index}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                    {index > 0 && <span style={{ color: 'var(--text-disabled)' }}>/</span>}
                    <span style={{
                      color: isLast ? 'var(--text)' : 'var(--text-secondary)',
                      fontWeight: isLast ? 500 : 400,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}>
                      {segment}
                    </span>
                  </span>
                );
              })}
            </div>
          )}

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {activeFile ? (
              isBinaryFile(activeFile) ? (
                <div style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  padding: '28px',
                  textAlign: 'center',
                  color: 'var(--text-secondary)'
                }}>
                  <span className="cs-pill">Binary file</span>
                  <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text)', fontFamily: 'monospace' }}>
                    {activeFile.name}
                  </div>
                  <div style={{ fontSize: '13px', maxWidth: '380px', lineHeight: 1.55 }}>
                    Text preview and inline editing are disabled for binary or media files ({new Blob([activeFile.content || '']).size} bytes).
                  </div>
                </div>
              ) : markdownPreview && activeFile.language === 'markdown' ? (
                <div style={{ flex: 1, overflowY: 'auto', padding: '28px 36px', maxWidth: '820px', width: '100%' }}>
                  {renderMarkdownLines(activeFile.content || '')}
                </div>
              ) : (
                <Editor
                  language={activeFile.language}
                  code={activeFile.content}
                  fontSize={editorSettings.fontSize}
                  tabSize={editorSettings.tabSize}
                  wordWrap={editorSettings.wordWrap}
                  lineNumbers={editorSettings.lineNumbers}
                  theme={editorSettings.theme || 'auto'}
                  readOnly={userRole === 'viewer'}
                  highlightLine={
                    activeSpeaker && activeSpeaker.activeFileId === activeFile.id
                      ? (activeSpeaker.activeLine || 1)
                      : null
                  }
                  jumpRequest={jumpRequest}
                  onCodeChange={handleCodeChange}
                  onCursorChange={setCursorPos}
                />
              )
            ) : (
              <div style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                color: 'var(--text-secondary)',
                textAlign: 'center',
                padding: '24px'
              }}>
                <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text)' }}>
                  {files.some((f) => f.type !== 'folder') ? 'No file open' : 'Workspace is empty'}
                </div>
                <div style={{ fontSize: '13px', maxWidth: '360px' }}>
                  {files.some((f) => f.type !== 'folder')
                    ? 'Select a file from the Explorer or press Ctrl+P to jump to a file.'
                    : 'Create a file in the Explorer, or link a local PC folder to stream your live edits.'}
                </div>
                {userRole === 'editor' && !files.some((f) => f.type !== 'folder') && !localBridge.connected && (
                  <button
                    type="button"
                    onClick={handleConnectLocalBridge}
                    className="cs-btn-secondary"
                    style={{ height: '36px', padding: '0 14px', fontSize: '13px', marginTop: '6px' }}
                  >
                    <LinkIcon size={14} />
                    <span>Connect local folder</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {showRunnerPanel && roomId && token && (
            <CodeRunnerPanel
              roomId={roomId}
              token={token}
              files={files}
              activeFile={activeFile}
              onClose={() => setShowRunnerPanel(false)}
            />
          )}
        </main>

        {roomMode === 'interview' && showInterviewPanel && interviewState && roomId && token && (
          <InterviewPanel
            roomId={roomId}
            token={token}
            isOwner={isOwner}
            promptMarkdown={interviewState.promptMarkdown}
            onPromptUpdated={(next) => setInterviewState((prev) => (prev ? { ...prev, promptMarkdown: next } : prev))}
            liveActivity={liveActivity}
            onClose={() => setShowInterviewPanel(false)}
          />
        )}
      </div>

      <footer data-tour="tour-status" style={{
        height: '28px',
        minHeight: '28px',
        backgroundColor: 'var(--chrome)',
        borderTop: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 14px',
        fontSize: '12px',
        color: 'var(--text-secondary)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: getStatusDotColor() }} />
            {getConnectionStatusText()}
          </span>
          {localBridge.connected && (
            <button
              type="button"
              onClick={() => setRequestedSidebarTab({ tab: 'explorer', nonce: Date.now() })}
              title="Local Folder Bridge"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: 'transparent',
                border: 'none',
                padding: 0,
                color: 'var(--text-secondary)',
                fontSize: '12px',
                fontFamily: 'inherit',
                cursor: 'pointer'
              }}
            >
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: localBridge.watching ? 'var(--success-dot)' : 'var(--warning-dot)' }} />
              <span>Bridge: {localBridge.folderName}</span>
            </button>
          )}
          {githubRepo && (
            <span className="cs-hide-mobile" style={{ fontFamily: 'monospace' }}>
              {githubBranch || 'main'}
            </span>
          )}
          {activeFileTypers.length > 0 && (
            <span style={{ color: 'var(--success-text)', fontWeight: 500 }}>
              {activeFileTypers.join(', ')} typing...
            </span>
          )}
          {activeSpeaker && (
            <button
              onClick={() => handleJumpToUser(activeSpeaker)}
              title="Click to jump to speaker's cursor"
              className="cs-callout-success"
              style={{
                borderRadius: '4px',
                padding: '1px 7px',
                fontSize: '12px',
                fontWeight: 500,
                cursor: 'pointer'
              }}
            >
              {activeSpeaker.name} speaking{activeSpeaker.activeFile ? ` · ${activeSpeaker.activeFile}:${activeSpeaker.activeLine || 1}` : ''}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace', fontSize: '12px' }}>
          {activeFile && (
            <span>Ln {cursorPos.line}, Col {cursorPos.col}</span>
          )}
          <span>{getLanguageLabel(activeFile)}</span>
          <span className="cs-hide-mobile">Spaces: {editorSettings.tabSize}</span>
          <span className="cs-hide-mobile">UTF-8</span>
        </div>
      </footer>

      {tabContextMenu && (
        <div
          ref={tabMenuRef}
          className="cs-popover"
          style={{
            position: 'fixed',
            top: `${tabContextMenu.y}px`,
            left: `${tabContextMenu.x}px`,
            width: '170px',
            padding: '6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            zIndex: 1400
          }}
        >
          <button
            onClick={() => {
              const id = tabContextMenu.fileId;
              setTabContextMenu(null);
              handleCloseTab(id);
            }}
            className="cs-nav-item"
            style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
          >
            Close
          </button>
          <button
            onClick={() => {
              const id = tabContextMenu.fileId;
              setTabContextMenu(null);
              setOpenTabIds([id]);
              setActiveFileId(id);
            }}
            className="cs-nav-item"
            style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
          >
            Close Others
          </button>
          <button
            onClick={() => {
              setTabContextMenu(null);
              setOpenTabIds([]);
              setActiveFileId('');
            }}
            className="cs-nav-item"
            style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
          >
            Close All
          </button>
          <button
            onClick={() => {
              const file = openableFilesMap.get(tabContextMenu.fileId);
              setTabContextMenu(null);
              if (file) {
                navigator.clipboard.writeText(file.name);
                showToast('Path copied');
              }
            }}
            className="cs-nav-item"
            style={{ width: '100%', padding: '7px 10px', fontSize: '12.5px', textAlign: 'left' }}
          >
            Copy Path
          </button>
        </div>
      )}

      {showQuickOpen && (
        <div
          onClick={() => setShowQuickOpen(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'var(--backdrop)', display: 'flex', justifyContent: 'center', paddingTop: '80px', zIndex: 1300 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '480px', height: 'fit-content', maxHeight: '400px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}
          >
            <input
              autoFocus
              type="text"
              placeholder="Search files by name (Ctrl+P)..."
              value={quickOpenQuery}
              onChange={(e) => {
                setQuickOpenQuery(e.target.value);
                setQuickOpenIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && quickOpenFiles.length > 0) {
                  e.preventDefault();
                  setQuickOpenIndex((prev) => (prev + 1) % quickOpenFiles.length);
                } else if (e.key === 'ArrowUp' && quickOpenFiles.length > 0) {
                  e.preventDefault();
                  setQuickOpenIndex((prev) => (prev - 1 + quickOpenFiles.length) % quickOpenFiles.length);
                } else if (e.key === 'Enter' && quickOpenFiles.length > 0) {
                  const chosen = quickOpenFiles[Math.min(quickOpenIndex, quickOpenFiles.length - 1)];
                  handleSelectFile(chosen.id);
                  setShowQuickOpen(false);
                }
              }}
              className="cs-input"
              style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13.5px' }}
            />
            <div style={{ overflowY: 'auto', maxHeight: '280px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {quickOpenFiles.length === 0 ? (
                <div style={{ padding: '14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12.5px' }}>
                  No matching files
                </div>
              ) : (
                quickOpenFiles.map((f, idx) => {
                  const selected = idx === Math.min(quickOpenIndex, quickOpenFiles.length - 1);
                  return (
                    <button
                      key={f.id}
                      onClick={() => {
                        handleSelectFile(f.id);
                        setShowQuickOpen(false);
                      }}
                      className="cs-nav-item"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        textAlign: 'left',
                        fontSize: '13px',
                        fontFamily: 'monospace',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        backgroundColor: selected ? 'var(--surface-hover)' : 'transparent',
                        color: selected ? 'var(--text)' : 'var(--text-secondary)',
                        fontWeight: selected ? 500 : 400
                      }}
                    >
                      <FileIcon size={14} color="var(--text-muted)" />
                      <span>{f.name}</span>
                    </button>
                  );
                })
              )}
            </div>
            <div style={{
              padding: '6px 4px 2px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              color: 'var(--text-muted)'
            }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cs-kbd">↑↓</span> navigate · <span className="cs-kbd">Enter</span> open
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cs-kbd">Esc</span> close
              </span>
            </div>
          </div>
        </div>
      )}

      {showCommandPalette && (
        <div
          onClick={() => setShowCommandPalette(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'var(--backdrop)', display: 'flex', justifyContent: 'center', paddingTop: '80px', zIndex: 1300 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '500px', height: 'fit-content', maxHeight: '420px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}
          >
            <input
              autoFocus
              type="text"
              placeholder="Type a command (Ctrl+K)..."
              value={commandQuery}
              onChange={(e) => {
                setCommandQuery(e.target.value);
                setCommandIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && commands.length > 0) {
                  e.preventDefault();
                  setCommandIndex((prev) => (prev + 1) % commands.length);
                } else if (e.key === 'ArrowUp' && commands.length > 0) {
                  e.preventDefault();
                  setCommandIndex((prev) => (prev - 1 + commands.length) % commands.length);
                } else if (e.key === 'Enter' && commands.length > 0) {
                  const chosen = commands[Math.min(commandIndex, commands.length - 1)];
                  setShowCommandPalette(false);
                  chosen.run();
                }
              }}
              className="cs-input"
              style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13.5px' }}
            />
            <div style={{ overflowY: 'auto', maxHeight: '285px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {commands.length === 0 ? (
                <div style={{ padding: '14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12.5px' }}>
                  No matching commands
                </div>
              ) : (
                commands.map((cmd, idx) => {
                  const selected = idx === Math.min(commandIndex, commands.length - 1);
                  return (
                    <button
                      key={cmd.id}
                      onClick={() => {
                        setShowCommandPalette(false);
                        cmd.run();
                      }}
                      className="cs-nav-item"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '13px',
                        backgroundColor: selected ? 'var(--surface-hover)' : 'transparent',
                        color: selected ? 'var(--text)' : 'var(--text-secondary)',
                        fontWeight: selected ? 500 : 400
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
                        {renderPaletteIcon(cmd.icon)}
                        <span>{cmd.label}</span>
                      </span>
                      {cmd.shortcut && (
                        <span className="cs-kbd">{cmd.shortcut}</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
            <div style={{
              padding: '6px 4px 2px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              color: 'var(--text-muted)'
            }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cs-kbd">↑↓</span> navigate · <span className="cs-kbd">Enter</span> run
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span className="cs-kbd">Esc</span> close
              </span>
            </div>
          </div>
        </div>
      )}

      {showShortcutsModal && (
        <div
          onClick={() => setShowShortcutsModal(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'var(--backdrop)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 1300 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{ width: '100%', maxWidth: '400px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>Keyboard Shortcuts</h3>
              <button onClick={() => setShowShortcutsModal(false)} className="cs-btn-ghost" style={{ width: '28px', height: '28px', padding: 0 }}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
              {[
                ['Quick File Finder', 'Ctrl + P'],
                ['Command Palette', 'Ctrl + K'],
                ['Toggle Sidebar', 'Ctrl + B'],
                ['Find in File', 'Ctrl + F'],
                ['Push to Talk (outside editor)', 'Hold Space'],
                ['Push to Talk (anywhere)', 'Hold Alt + Space'],
                ['Show Shortcuts', '?']
              ].map(([label, keys]) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
                  <span className="cs-kbd">{keys}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showPushModal && (
        <div
          onClick={() => setShowPushModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'var(--backdrop)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: '20px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="cs-modal"
            style={{
              width: '100%',
              maxWidth: '520px',
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px'
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text)' }}>
                Push to GitHub
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                {githubRepo} ({githubBranch || 'main'})
              </p>
            </div>

            {gitStatus?.remoteBehind && (
              <div className="cs-callout-warning" style={{ padding: '10px 12px', borderRadius: '6px', fontSize: '12.5px' }}>
                Remote branch is ahead. Pushing may overwrite changes on modified files.
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                Changed files {gitStatus ? `(${gitStatus.changedCount})` : ''}
              </span>
              {isLoadingGitStatus ? (
                <div className="cs-skeleton" style={{ height: '64px', width: '100%' }} />
              ) : !gitStatus || gitStatus.changedFiles.length === 0 ? (
                <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', padding: '10px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '6px' }}>
                  No changes
                </div>
              ) : (
                <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '6px', padding: '10px' }}>
                  {gitStatus.changedFiles.map((cf) => (
                    <div key={cf.path} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', fontFamily: 'monospace' }}>
                        <span style={{ color: 'var(--text)' }}>{cf.path}</span>
                        <span style={{ display: 'flex', gap: '8px' }}>
                          <span style={{ color: 'var(--success-text)' }}>+{cf.additions}</span>
                          <span style={{ color: 'var(--danger-text)' }}>-{cf.deletions}</span>
                        </span>
                      </div>
                      {cf.diffPreview.length > 0 && (
                        <pre style={{ margin: 0, padding: '6px 8px', backgroundColor: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '4px', fontSize: '12px', overflowX: 'auto', color: 'var(--text-secondary)' }}>
                          {cf.diffPreview.map((line, i) => (
                            <div key={i} style={{ color: line.startsWith('+') ? 'var(--success-text)' : line.startsWith('-') ? 'var(--danger-text)' : 'var(--text-secondary)' }}>
                              {line}
                            </div>
                          ))}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label htmlFor="push-commit-msg" style={{ fontSize: '12.5px', fontWeight: 500, color: 'var(--text)' }}>
                Commit message
              </label>
              <input
                id="push-commit-msg"
                autoFocus
                type="text"
                placeholder="Required commit message (e.g. Fix auth check)"
                value={commitMessage}
                disabled={isPushing || !hasGitChanges}
                onChange={(e) => {
                  setCommitMessage(e.target.value);
                  if (pushError === 'Commit message is required') setPushError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && hasGitChanges && commitMessage.trim()) handlePushGithub();
                  if (e.key === 'Escape') setShowPushModal(false);
                }}
                className="cs-input"
                style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13.5px' }}
              />
              {hasGitChanges && !commitMessage.trim() && (
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Commit message is required before pushing.
                </span>
              )}
            </div>

            {pushError && (
              <div style={{ fontSize: '12.5px', color: 'var(--danger-text)' }}>{pushError}</div>
            )}

            {pushSuccessUrl && (
              <div
                className="cs-callout-success"
                style={{
                  padding: '10px 12px',
                  borderRadius: '6px',
                  fontSize: '12.5px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center'
                }}
              >
                <span>Pushed successfully</span>
                <a
                  href={pushSuccessUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--accent)', textDecoration: 'underline', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <span>View commit</span>
                  <ArrowRightIcon size={13} color="var(--accent)" />
                </a>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                onClick={() => setShowPushModal(false)}
                className="cs-btn-secondary"
                style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
              >
                Close
              </button>
              <button
                onClick={handlePushGithub}
                disabled={isPushing || isLoadingGitStatus || !hasGitChanges || !commitMessage.trim()}
                title={!hasGitChanges ? 'No changes to push' : !commitMessage.trim() ? 'Commit message is required' : 'Push commit to GitHub'}
                className="cs-btn-primary"
                style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
              >
                {isPushing ? 'Pushing...' : 'Push commit'}
              </button>
            </div>
          </div>
        </div>
      )}

      <OnboardingTour
        open={showRoomTour}
        steps={ROOM_TOUR_STEPS}
        onFinish={handleCloseRoomTour}
        onSkip={handleCloseRoomTour}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.type === 'folder' ? 'folder' : 'file'}`}
        description={`Are you sure you want to delete "${deleteTarget?.name || ''}"?${deleteTarget?.type === 'folder' ? ' All files inside this folder will also be removed.' : ''}`}
        confirmLabel="Delete"
        onConfirm={confirmDeleteItem}
        onCancel={() => setDeleteTarget(null)}
      />

      {pendingBridgeModal && (
        <div
          onClick={() => {
            pendingBridgeHandleRef.current = null;
            setPendingBridgeModal(null);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'var(--backdrop)',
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
              maxWidth: '460px',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px'
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text)' }}>
                Connect local folder "{pendingBridgeModal.folderName}"
              </h3>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                This workspace already contains files. Choose whether to mirror your local folder or merge its files into the current workspace.
              </p>
            </div>
            <div className="cs-callout-neutral" style={{ padding: '10px 12px', borderRadius: '6px', fontSize: '12px' }}>
              Ignored folders like node_modules, .git, dist, build, and binary assets are skipped automatically.
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  pendingBridgeHandleRef.current = null;
                  setPendingBridgeModal(null);
                }}
                className="cs-btn-secondary"
                style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleConfirmBridgeConnect('merge')}
                className="cs-btn-secondary"
                style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
              >
                Merge files
              </button>
              <button
                type="button"
                onClick={() => handleConfirmBridgeConnect('replace')}
                className="cs-btn-primary"
                style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
              >
                Replace workspace
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
