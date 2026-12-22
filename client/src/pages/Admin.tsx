import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Navbar } from '../components/Navbar';
import { Avatar } from '../components/Avatar';
import { ConfirmModal } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { formatBytes, formatDateShort, formatDateTime, formatRelativeTime } from '../utils/format';

type AdminSection = 'overview' | 'users' | 'workspaces' | 'settings' | 'audit-log';
type AnnouncementStyle = 'neutral' | 'green' | 'amber' | 'red';
type AnnouncementAudience = 'all' | 'free' | 'admins';

interface AdminStats {
  totalUsers: number;
  adminsCount: number;
  totalWorkspaces: number;
  totalStorageBytes: number;
  newUsersToday: number;
  newUsers7d: number;
  newUsers30d: number;
  newWorkspaces7d: number;
  activeUsers24h: number;
  githubConnectedUsers: number;
  suspendedUsers: number;
  liveRoomsCount: number;
  liveOnlineUsers: number;
  recentAuditCount: number;
}

interface ActivityDay {
  date: string;
  label: string;
  users: number;
  workspaces: number;
}

interface SystemHealth {
  databaseConnected: boolean;
  websocketReady: boolean;
  uptimeSeconds: number;
  generatedAt: string;
}

interface LiveRoomSummary {
  roomId: string;
  name: string;
  activeUsersCount: number;
  userNames: string[];
}

interface AnnouncementHistoryEntry {
  text: string;
  style: AnnouncementStyle;
  audience: AnnouncementAudience;
  expiresAt?: string | null;
  authorName: string;
  authorEmail: string;
  createdAt: string;
}

interface SystemSettingsState {
  announcementText: string;
  announcementType: AnnouncementStyle;
  announcementAudience: AnnouncementAudience;
  announcementExpiresAt: string | null;
  announcementHistory: AnnouncementHistoryEntry[];
  pauseNewSignups: boolean;
  pauseRoomCreation: boolean;
  maintenanceMode: boolean;
  baseWorkspaceLimit: number;
  maxInviteBonus: number;
  freeTotalStorageMb: number;
  plusTotalStorageMb: number;
}

interface AdminUserRow {
  id: string;
  name: string;
  maskedEmail: string;
  picture: string;
  role: 'user' | 'admin';
  plan: 'free' | 'plus';
  isSuperAdmin: boolean;
  isSuspended: boolean;
  suspensionReason: string;
  githubUsername: string;
  referralCode: string;
  referralBonusWorkspaces: number;
  extraWorkspaceSlots: number;
  maxWorkspaces: number;
  workspaceCount: number;
  storageBytes: number;
  createdAt: string;
  lastActiveAt: string;
}

interface AdminWorkspaceRow {
  roomId: string;
  shortId: string;
  name: string;
  ownerId: string;
  ownerName: string;
  maskedOwnerEmail: string;
  ownerPicture: string;
  fileCount: number;
  totalBytes: number;
  isTestLike: boolean;
  githubRepo: string;
  githubBranch: string;
  shareVisibility: 'signed-in' | 'invited';
  shareRole: 'editor' | 'viewer';
  liveUsersCount: number;
  updatedAt: string;
  createdAt: string;
}

interface AuditLogRow {
  id: string;
  actorName: string;
  actorEmail: string;
  action: string;
  targetType: 'user' | 'workspace' | 'system';
  targetId: string;
  targetLabel: string;
  details: string;
  createdAt: string;
}

const VALID_SECTIONS: AdminSection[] = ['overview', 'users', 'workspaces', 'settings', 'audit-log'];
const PAGE_SIZE = 25;

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

const DEFAULT_SETTINGS: SystemSettingsState = {
  announcementText: '',
  announcementType: 'neutral',
  announcementAudience: 'all',
  announcementExpiresAt: null,
  announcementHistory: [],
  pauseNewSignups: false,
  pauseRoomCreation: false,
  maintenanceMode: false,
  baseWorkspaceLimit: 2,
  maxInviteBonus: 3,
  freeTotalStorageMb: 10,
  plusTotalStorageMb: 50
};

const formatAccessDescription = (visibility: 'signed-in' | 'invited', role: 'editor' | 'viewer') => {
  if (visibility === 'signed-in') {
    return role === 'editor' ? 'Anyone with the link can edit' : 'Anyone with the link can view';
  }
  return role === 'editor' ? 'Invited only (can edit)' : 'Invited only (view-only)';
};

const formatDurationUptime = (seconds: number) => {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

const formatAuditActionLabel = (action: string) => {
  switch (action) {
    case 'reveal_email': return 'Email revealed';
    case 'admin_inspect_workspace': return 'Admin view opened';
    case 'suspend_user': return 'User suspended';
    case 'restore_user': return 'User restored';
    case 'change_role': return 'Role changed';
    case 'change_plan': return 'Plan changed';
    case 'update_slots': return 'Extra slots updated';
    case 'lock_workspace': return 'Workspace locked';
    case 'unlock_workspace': return 'Workspace unlocked';
    case 'delete_workspace': return 'Workspace deleted';
    case 'update_announcement': return 'Announcement updated';
    case 'update_settings': return 'Settings updated';
    default: return action;
  }
};

const getAnnouncementStyleTokens = (style: AnnouncementStyle) => {
  switch (style) {
    case 'green':
      return { bg: 'var(--success-soft)', color: 'var(--success)', label: 'Green' };
    case 'amber':
      return { bg: 'var(--warning-soft)', color: 'var(--warning)', label: 'Amber' };
    case 'red':
      return { bg: 'var(--danger-soft)', color: 'var(--danger)', label: 'Red' };
    case 'neutral':
    default:
      return { bg: 'var(--accent-soft)', color: '#C7D2FE', label: 'Neutral' };
  }
};

const NavIcon = ({ section }: { section: AdminSection }) => {
  const props = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (section === 'overview') return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>;
  if (section === 'users') return <svg {...props}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
  if (section === 'workspaces') return <svg {...props}><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" /></svg>;
  if (section === 'settings') return <svg {...props}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>;
  return <svg {...props}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="13" x2="16" y2="13" /><line x1="8" y1="17" x2="13" y2="17" /></svg>;
};

export const Admin = () => {
  const navigate = useNavigate();
  const { section } = useParams<{ section?: string }>();
  const { user, token, isAuthLoading, logout } = useAuth();
  const { showToast } = useToast();

  const activeSection: AdminSection = VALID_SECTIONS.includes(section as AdminSection)
    ? (section as AdminSection)
    : 'overview';

  const [isLoading, setIsLoading] = useState(true);
  const [stats, setStats] = useState<AdminStats>({
    totalUsers: 0,
    adminsCount: 0,
    totalWorkspaces: 0,
    totalStorageBytes: 0,
    newUsersToday: 0,
    newUsers7d: 0,
    newUsers30d: 0,
    newWorkspaces7d: 0,
    activeUsers24h: 0,
    githubConnectedUsers: 0,
    suspendedUsers: 0,
    liveRoomsCount: 0,
    liveOnlineUsers: 0,
    recentAuditCount: 0
  });
  const [activitySeries, setActivitySeries] = useState<ActivityDay[]>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealth>({
    databaseConnected: true,
    websocketReady: true,
    uptimeSeconds: 0,
    generatedAt: ''
  });
  const [liveRooms, setLiveRooms] = useState<LiveRoomSummary[]>([]);

  const [savedSettings, setSavedSettings] = useState<SystemSettingsState>(DEFAULT_SETTINGS);
  const [draftSettings, setDraftSettings] = useState<SystemSettingsState>(DEFAULT_SETTINGS);
  const [expiryDuration, setExpiryDuration] = useState<'never' | '2h' | '24h' | '7d'>('never');
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'suspended' | 'plus' | 'free' | 'admins' | 'github'>('all');
  const [userSort, setUserSort] = useState<'newest' | 'active' | 'workspaces' | 'storage' | 'name'>('newest');
  const [userPage, setUserPage] = useState(1);
  const [openUserMenuId, setOpenUserMenuId] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const [workspaces, setWorkspaces] = useState<AdminWorkspaceRow[]>([]);
  const [workspaceSearch, setWorkspaceSearch] = useState('');
  const [workspaceFilter, setWorkspaceFilter] = useState<'all' | 'live' | 'github' | 'public-edit' | 'test-only' | 'hide-test'>('all');
  const [workspaceSort, setWorkspaceSort] = useState<'updated' | 'storage' | 'files' | 'name'>('updated');
  const [workspacePage, setWorkspacePage] = useState(1);
  const [openWsMenuId, setOpenWsMenuId] = useState<string | null>(null);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);

  const [revealedEmails, setRevealedEmails] = useState<Record<string, string>>({});
  const [revealingKey, setRevealingKey] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditActionFilter, setAuditActionFilter] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);

  const [suspensionReasonInput, setSuspensionReasonInput] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<{
    type: 'user-suspend' | 'user-role' | 'user-plan' | 'workspace-delete' | 'workspace-moderate' | 'save-controls' | 'clear-announcement';
    title: string;
    description: string;
    impactSummary: string;
    variant: 'danger' | 'warning' | 'primary';
    confirmLabel: string;
    confirmTextToType?: string;
    user?: AdminUserRow;
    workspace?: AdminWorkspaceRow;
    nextRole?: 'user' | 'admin';
    nextPlan?: 'free' | 'plus';
  } | null>(null);

  const menuRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const labelMap: Record<AdminSection, string> = {
      overview: 'Overview',
      users: 'Users',
      workspaces: 'Workspaces',
      settings: 'Settings',
      'audit-log': 'Audit log'
    };
    document.title = `Admin · ${labelMap[activeSection]} · CoSync`;
  }, [activeSection]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRootRef.current && !menuRootRef.current.contains(e.target as Node)) {
        setOpenUserMenuId(null);
        setOpenWsMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenUserMenuId(null);
        setOpenWsMenuId(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const fetchAuditLogs = useCallback(async (page = auditPage, action = auditActionFilter, q = auditSearch) => {
    if (!token || !user?.isAdmin) return;
    setIsLoadingAudit(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        action,
        q
      });
      const res = await fetch(`${API_URL}/api/admin/audit-logs?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setAuditLogs(Array.isArray(data.logs) ? data.logs : []);
        setAuditTotal(typeof data.total === 'number' ? data.total : 0);
        setAuditTotalPages(typeof data.totalPages === 'number' ? data.totalPages : 1);
      }
    } catch {
    } finally {
      setIsLoadingAudit(false);
    }
  }, [token, user?.isAdmin, auditPage, auditActionFilter, auditSearch]);

  const fetchAllAdminData = useCallback(async () => {
    if (!token || !user?.isAdmin) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [overviewRes, usersRes, wsRes] = await Promise.all([
        fetch(`${API_URL}/api/admin/overview`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/api/admin/users`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/api/admin/workspaces`, { headers: { Authorization: `Bearer ${token}` } })
      ]);

      if (overviewRes.status === 401) {
        logout();
        return;
      }

      const [overviewData, usersData, wsData] = await Promise.all([
        overviewRes.json().catch(() => ({})),
        usersRes.json().catch(() => ({})),
        wsRes.json().catch(() => ({}))
      ]);

      if (!overviewRes.ok) throw new Error(overviewData.error || 'Failed to load admin overview');
      if (overviewData.stats) setStats(overviewData.stats);
      if (Array.isArray(overviewData.activitySeries14d)) setActivitySeries(overviewData.activitySeries14d);
      if (overviewData.systemHealth) setSystemHealth(overviewData.systemHealth);
      if (Array.isArray(overviewData.liveRooms)) setLiveRooms(overviewData.liveRooms);
      if (overviewData.systemSettings) {
        const merged = { ...DEFAULT_SETTINGS, ...overviewData.systemSettings };
        setSavedSettings(merged);
        setDraftSettings(merged);
      }
      if (usersRes.ok && Array.isArray(usersData.users)) setUsers(usersData.users);
      if (wsRes.ok && Array.isArray(wsData.workspaces)) setWorkspaces(wsData.workspaces);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load admin console', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [token, user?.isAdmin, logout, showToast]);

  useEffect(() => {
    if (!isAuthLoading) {
      fetchAllAdminData();
    }
  }, [isAuthLoading, fetchAllAdminData]);

  useEffect(() => {
    if (!isAuthLoading && user?.isAdmin && activeSection === 'audit-log') {
      fetchAuditLogs(auditPage, auditActionFilter, auditSearch);
    }
  }, [isAuthLoading, user?.isAdmin, activeSection, auditPage, auditActionFilter, auditSearch, fetchAuditLogs]);

  const computeExpiryTimestamp = () => {
    if (expiryDuration === 'never') return null;
    const msMap = { '2h': 2 * 3600000, '24h': 24 * 3600000, '7d': 7 * 86400000 };
    return new Date(Date.now() + msMap[expiryDuration]).toISOString();
  };

  const commitSettingsUpdate = async (payload: Partial<SystemSettingsState>, successMessage: string) => {
    if (!token || isSavingSettings) return;
    setIsSavingSettings(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save settings');
      if (data.systemSettings) {
        const merged = { ...DEFAULT_SETTINGS, ...data.systemSettings };
        setSavedSettings(merged);
        setDraftSettings(merged);
      }
      showToast(successMessage);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleUpdateUser = async (
    targetUser: AdminUserRow,
    updates: { extraWorkspaceSlots?: number; isSuspended?: boolean; suspensionReason?: string; role?: 'user' | 'admin'; plan?: 'free' | 'plus' },
    successMessage: string
  ) => {
    if (!token || busyUserId) return;
    setBusyUserId(targetUser.id);
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${targetUser.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update user');
      showToast(successMessage);
      await fetchAllAdminData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update user', 'error');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRevealEmail = async (targetType: 'user' | 'workspace', targetId: string) => {
    const cacheKey = `${targetType}:${targetId}`;
    if (revealedEmails[cacheKey]) {
      setRevealedEmails(prev => {
        const copy = { ...prev };
        delete copy[cacheKey];
        return copy;
      });
      return;
    }
    if (!token || revealingKey) return;
    setRevealingKey(cacheKey);
    try {
      const res = await fetch(`${API_URL}/api/admin/audit/reveal-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ targetType, targetId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reveal email');
      setRevealedEmails(prev => ({ ...prev, [cacheKey]: data.email }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to reveal email', 'error');
    } finally {
      setRevealingKey(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm || !token) return;
    const action = pendingConfirm;
    setPendingConfirm(null);

    if (action.type === 'user-suspend' && action.user) {
      const nextSuspended = !action.user.isSuspended;
      await handleUpdateUser(
        action.user,
        { isSuspended: nextSuspended, suspensionReason: nextSuspended ? suspensionReasonInput.trim() : '' },
        nextSuspended ? `Suspended ${action.user.name}` : `Restored ${action.user.name}`
      );
      setSuspensionReasonInput('');
    } else if (action.type === 'user-role' && action.user && action.nextRole) {
      await handleUpdateUser(
        action.user,
        { role: action.nextRole },
        action.nextRole === 'admin' ? `Promoted ${action.user.name} to Admin` : `Removed admin role from ${action.user.name}`
      );
    } else if (action.type === 'user-plan' && action.user && action.nextPlan) {
      await handleUpdateUser(
        action.user,
        { plan: action.nextPlan },
        action.nextPlan === 'plus' ? `Upgraded ${action.user.name} to Plus plan` : `Switched ${action.user.name} to Free plan`
      );
    } else if (action.type === 'workspace-moderate' && action.workspace) {
      const ws = action.workspace;
      const isLocked = ws.shareVisibility === 'invited' && ws.shareRole === 'viewer';
      setBusyRoomId(ws.roomId);
      try {
        const res = await fetch(`${API_URL}/api/admin/workspaces/${ws.roomId}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify(
            isLocked
              ? { shareVisibility: 'signed-in', shareRole: 'viewer' }
              : { shareVisibility: 'invited', shareRole: 'viewer' }
          )
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to update workspace');
        showToast(isLocked ? 'Reopened viewer link' : 'Locked to invited viewers');
        await fetchAllAdminData();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to update workspace', 'error');
      } finally {
        setBusyRoomId(null);
      }
    } else if (action.type === 'workspace-delete' && action.workspace) {
      const target = action.workspace;
      setBusyRoomId(target.roomId);
      try {
        const res = await fetch(`${API_URL}/api/admin/workspaces/${target.roomId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to delete workspace');
        showToast(`Deleted "${target.name}"`);
        await fetchAllAdminData();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to delete workspace', 'error');
      } finally {
        setBusyRoomId(null);
      }
    } else if (action.type === 'save-controls') {
      await commitSettingsUpdate(
        {
          pauseNewSignups: draftSettings.pauseNewSignups,
          pauseRoomCreation: draftSettings.pauseRoomCreation,
          maintenanceMode: draftSettings.maintenanceMode,
          baseWorkspaceLimit: draftSettings.baseWorkspaceLimit,
          maxInviteBonus: draftSettings.maxInviteBonus,
          freeTotalStorageMb: draftSettings.freeTotalStorageMb,
          plusTotalStorageMb: draftSettings.plusTotalStorageMb
        },
        'Platform settings updated'
      );
    } else if (action.type === 'clear-announcement') {
      await commitSettingsUpdate({ announcementText: '', announcementExpiresAt: null }, 'Announcement cleared');
    }
  };

  const filteredUsers = users
    .filter((u) => {
      if (userFilter === 'active' && u.isSuspended) return false;
      if (userFilter === 'suspended' && !u.isSuspended) return false;
      if (userFilter === 'plus' && u.plan !== 'plus') return false;
      if (userFilter === 'free' && u.plan === 'plus') return false;
      if (userFilter === 'admins' && u.role !== 'admin') return false;
      if (userFilter === 'github' && !u.githubUsername) return false;
      if (!userSearch.trim()) return true;
      const q = userSearch.toLowerCase();
      const revealed = revealedEmails[`user:${u.id}`] || '';
      return (
        u.name.toLowerCase().includes(q) ||
        u.maskedEmail.toLowerCase().includes(q) ||
        revealed.toLowerCase().includes(q) ||
        u.githubUsername.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (userSort === 'name') return a.name.localeCompare(b.name);
      if (userSort === 'workspaces') return b.workspaceCount - a.workspaceCount;
      if (userSort === 'storage') return b.storageBytes - a.storageBytes;
      if (userSort === 'active') return new Date(b.lastActiveAt || 0).getTime() - new Date(a.lastActiveAt || 0).getTime();
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });

  const userTotalPages = Math.max(1, Math.ceil(filteredUsers.length / PAGE_SIZE));
  const safeUserPage = Math.min(userPage, userTotalPages);
  const pagedUsers = filteredUsers.slice((safeUserPage - 1) * PAGE_SIZE, safeUserPage * PAGE_SIZE);

  const filteredWorkspaces = workspaces
    .filter((ws) => {
      if (workspaceFilter === 'live' && ws.liveUsersCount === 0) return false;
      if (workspaceFilter === 'github' && !ws.githubRepo) return false;
      if (workspaceFilter === 'public-edit' && (ws.shareVisibility !== 'signed-in' || ws.shareRole !== 'editor')) return false;
      if (workspaceFilter === 'test-only' && !ws.isTestLike) return false;
      if (workspaceFilter === 'hide-test' && ws.isTestLike) return false;
      if (!workspaceSearch.trim()) return true;
      const q = workspaceSearch.toLowerCase();
      const revealed = revealedEmails[`workspace:${ws.roomId}`] || '';
      return (
        ws.name.toLowerCase().includes(q) ||
        ws.shortId.toLowerCase().includes(q) ||
        ws.roomId.toLowerCase().includes(q) ||
        ws.ownerName.toLowerCase().includes(q) ||
        ws.maskedOwnerEmail.toLowerCase().includes(q) ||
        revealed.toLowerCase().includes(q) ||
        ws.githubRepo.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (workspaceSort === 'name') return a.name.localeCompare(b.name);
      if (workspaceSort === 'storage') return b.totalBytes - a.totalBytes;
      if (workspaceSort === 'files') return b.fileCount - a.fileCount;
      return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime();
    });

  const wsTotalPages = Math.max(1, Math.ceil(filteredWorkspaces.length / PAGE_SIZE));
  const safeWsPage = Math.min(workspacePage, wsTotalPages);
  const pagedWorkspaces = filteredWorkspaces.slice((safeWsPage - 1) * PAGE_SIZE, safeWsPage * PAGE_SIZE);

  const announcementDirty =
    draftSettings.announcementText.trim() !== savedSettings.announcementText.trim() ||
    draftSettings.announcementType !== savedSettings.announcementType ||
    draftSettings.announcementAudience !== savedSettings.announcementAudience ||
    expiryDuration !== 'never';

  const controlsDirty =
    draftSettings.pauseNewSignups !== savedSettings.pauseNewSignups ||
    draftSettings.pauseRoomCreation !== savedSettings.pauseRoomCreation ||
    draftSettings.maintenanceMode !== savedSettings.maintenanceMode ||
    draftSettings.baseWorkspaceLimit !== savedSettings.baseWorkspaceLimit ||
    draftSettings.maxInviteBonus !== savedSettings.maxInviteBonus ||
    draftSettings.freeTotalStorageMb !== savedSettings.freeTotalStorageMb ||
    draftSettings.plusTotalStorageMb !== savedSettings.plusTotalStorageMb;

  const previewAnnouncementStyle = getAnnouncementStyleTokens(draftSettings.announcementType);
  const maxChartCount = Math.max(1, ...activitySeries.map((d) => Math.max(d.users, d.workspaces)));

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
        pageLabel="Admin Console"
        onLogout={user ? logout : undefined}
      />

      {isAuthLoading ? (
        <div style={{ flex: 1, padding: '32px', maxWidth: '1160px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="cs-skeleton" style={{ height: '38px', width: '260px' }} />
          <div className="cs-skeleton" style={{ height: '110px', width: '100%' }} />
          <div className="cs-skeleton" style={{ height: '240px', width: '100%' }} />
        </div>
      ) : !user || !user.isAdmin ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div className="cs-modal" style={{ width: '100%', maxWidth: '420px', padding: '32px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '14px', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--danger)', backgroundColor: 'var(--danger-soft)', padding: '3px 10px', borderRadius: '999px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              403 Restricted
            </span>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>Admin access required</h1>
            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--muted)', lineHeight: 1.5 }}>
              Your account does not have administrator permissions for this console.
            </p>
            <button
              onClick={() => navigate('/')}
              className="cs-btn-primary"
              style={{ height: '38px', padding: '0 18px', fontSize: '13px', marginTop: '4px' }}
            >
              Back to Workspaces
            </button>
          </div>
        </div>
      ) : (
        <div className="cs-stack-mobile" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          <aside
            className="cs-sidebar-mobile"
            style={{
              width: '236px',
              minWidth: '236px',
              backgroundColor: 'var(--surface)',
              borderRight: '1px solid var(--border)',
              padding: '20px 12px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '16px',
              overflowY: 'auto'
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--muted)', padding: '0 10px 8px' }}>
                Administration
              </div>
              {([
                { id: 'overview' as const, label: 'Overview', badge: stats.liveOnlineUsers > 0 ? `${stats.liveOnlineUsers} live` : '' },
                { id: 'users' as const, label: 'Users', badge: String(users.length) },
                { id: 'workspaces' as const, label: 'Workspaces', badge: String(workspaces.length) },
                { id: 'settings' as const, label: 'Settings', badge: (announcementDirty || controlsDirty) ? '•' : '' },
                { id: 'audit-log' as const, label: 'Audit log', badge: stats.recentAuditCount > 0 ? String(stats.recentAuditCount) : '' }
              ]).map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id === 'overview' ? '/admin/overview' : `/admin/${item.id}`)}
                    className="cs-nav-item"
                    style={{
                      width: '100%',
                      padding: '9px 10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      fontSize: '13.5px',
                      fontWeight: active ? 600 : 500,
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                      color: active ? '#C7D2FE' : 'var(--muted)'
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '9px' }}>
                      <NavIcon section={item.id} />
                      <span>{item.label}</span>
                    </span>
                    {item.badge && (
                      <span style={{
                        fontSize: '11px',
                        padding: '1px 7px',
                        borderRadius: '999px',
                        backgroundColor: active ? 'rgba(99, 102, 241, 0.25)' : 'var(--bg)',
                        color: active ? '#E0E7FF' : 'var(--muted)',
                        border: '1px solid var(--border)'
                      }}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', borderRadius: '8px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--muted)' }}>System health</div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: 'var(--muted)' }}>MongoDB</span>
                <span style={{ color: systemHealth.databaseConnected ? 'var(--success)' : 'var(--danger)', fontWeight: 600 }}>
                  {systemHealth.databaseConnected ? 'Healthy' : 'Error'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: 'var(--muted)' }}>WebSockets</span>
                <span style={{ color: 'var(--success)', fontWeight: 600 }}>Ready</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: 'var(--muted)' }}>Uptime</span>
                <span style={{ color: 'var(--text)', fontFamily: 'monospace' }}>{formatDurationUptime(systemHealth.uptimeSeconds)}</span>
              </div>
            </div>
          </aside>

          <main ref={menuRootRef} style={{ flex: 1, overflowY: 'auto', padding: '28px 32px' }}>
            <div style={{ maxWidth: '1180px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '16px',
                paddingBottom: '18px',
                borderBottom: '1px solid var(--border)'
              }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 600, letterSpacing: '-0.45px' }}>
                    {activeSection === 'overview' && 'Overview'}
                    {activeSection === 'users' && 'Users'}
                    {activeSection === 'workspaces' && 'Workspaces'}
                    {activeSection === 'settings' && 'Settings'}
                    {activeSection === 'audit-log' && 'Audit log'}
                  </h1>
                  <div style={{ margin: '4px 0 0', fontSize: '13.5px', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <span>Platform health, moderation, quotas, and audit events.</span>
                    {systemHealth.generatedAt && (
                      <span>· Updated {formatDateTime(systemHealth.generatedAt)}</span>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button
                    onClick={() => navigate('/')}
                    className="cs-btn-secondary"
                    style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
                  >
                    ← Workspaces
                  </button>
                  <button
                    onClick={() => {
                      fetchAllAdminData();
                      if (activeSection === 'audit-log') fetchAuditLogs();
                    }}
                    disabled={isLoading}
                    className="cs-btn-primary"
                    style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
                  >
                    {isLoading ? 'Refreshing...' : 'Refresh'}
                  </button>
                </div>
              </div>

              {activeSection === 'overview' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                    {[
                      {
                        label: 'Total users',
                        value: String(stats.totalUsers),
                        sub: `+${stats.newUsersToday} today · +${stats.newUsers7d} in 7d`,
                        extra: `${stats.newUsers30d} in last 30d`
                      },
                      {
                        label: 'Admins',
                        value: String(stats.adminsCount),
                        sub: `${stats.githubConnectedUsers} GitHub linked`,
                        extra: `${stats.activeUsers24h} active in 24h`
                      },
                      {
                        label: 'Workspaces',
                        value: String(stats.totalWorkspaces),
                        sub: `${formatBytes(stats.totalStorageBytes)} cloud storage`,
                        extra: `+${stats.newWorkspaces7d} created in 7d`
                      },
                      {
                        label: 'People online now',
                        value: String(stats.liveOnlineUsers),
                        sub: `${stats.liveRoomsCount} active ${stats.liveRoomsCount === 1 ? 'workspace' : 'workspaces'}`,
                        live: stats.liveOnlineUsers > 0
                      },
                      {
                        label: 'Suspended users',
                        value: String(stats.suspendedUsers),
                        sub: stats.suspendedUsers > 0 ? 'Click to review' : 'No blocked accounts',
                        onClick: () => {
                          setUserFilter('suspended');
                          navigate('/admin/users');
                        }
                      }
                    ].map((card) => (
                      <div
                        key={card.label}
                        onClick={card.onClick}
                        className={`cs-card ${card.onClick ? 'cs-card-interactive' : ''}`}
                        style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '6px' }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--muted)' }}>
                            {card.label}
                          </span>
                          {card.live && (
                            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: 'var(--success)' }} />
                          )}
                        </div>
                        <div style={{ fontSize: '26px', fontWeight: 600, letterSpacing: '-0.5px', color: 'var(--text)' }}>
                          {card.value}
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--muted)' }}>{card.sub}</div>
                        {card.extra && (
                          <div style={{ fontSize: '11.5px', color: '#8F9BB0' }}>{card.extra}</div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
                    <div className="cs-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                        <div>
                          <h2 style={{ margin: 0, fontSize: '15.5px', fontWeight: 600 }}>14-Day Activity</h2>
                          <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--muted)' }}>
                            Daily signups (indigo) and workspaces created (emerald)
                          </p>
                        </div>
                        <div style={{ display: 'flex', gap: '12px', fontSize: '12px', color: 'var(--muted)' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'var(--accent)' }} />
                            Users
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            <span style={{ width: '8px', height: '8px', borderRadius: '2px', backgroundColor: 'var(--success)' }} />
                            Workspaces
                          </span>
                        </div>
                      </div>

                      <div style={{
                        height: '140px',
                        display: 'flex',
                        alignItems: 'flex-end',
                        gap: '6px',
                        padding: '12px 10px 4px',
                        backgroundColor: 'var(--bg)',
                        borderRadius: '8px',
                        border: '1px solid var(--border)'
                      }}>
                        {activitySeries.map((day) => {
                          const userH = day.users === 0 ? 3 : Math.max(8, Math.round((day.users / maxChartCount) * 96));
                          const wsH = day.workspaces === 0 ? 3 : Math.max(8, Math.round((day.workspaces / maxChartCount) * 96));
                          return (
                            <div
                              key={day.date}
                              title={`${day.label}: ${day.users} users, ${day.workspaces} workspaces`}
                              style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}
                            >
                              <div style={{ height: '100px', display: 'flex', alignItems: 'flex-end', gap: '2px' }}>
                                <div style={{
                                  width: '6px',
                                  height: `${userH}px`,
                                  borderRadius: '2px 2px 0 0',
                                  backgroundColor: day.users > 0 ? 'var(--accent)' : 'var(--border)'
                                }} />
                                <div style={{
                                  width: '6px',
                                  height: `${wsH}px`,
                                  borderRadius: '2px 2px 0 0',
                                  backgroundColor: day.workspaces > 0 ? 'var(--success)' : 'var(--border)'
                                }} />
                              </div>
                              <span style={{ fontSize: '9.5px', color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                                {day.label.split(' ')[1]}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="cs-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h2 style={{ margin: 0, fontSize: '15.5px', fontWeight: 600 }}>Active Workspaces Now ({liveRooms.length})</h2>
                        <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                          {stats.liveOnlineUsers} online
                        </span>
                      </div>
                      {liveRooms.length === 0 ? (
                        <div style={{ padding: '22px 14px', borderRadius: '8px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', fontSize: '13px', color: 'var(--muted)', textAlign: 'center' }}>
                          No collaborators connected to live WebSocket sessions right now.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '190px', overflowY: 'auto' }}>
                          {liveRooms.map((lr) => (
                            <div
                              key={lr.roomId}
                              style={{
                                padding: '10px 12px',
                                borderRadius: '8px',
                                backgroundColor: 'var(--bg)',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px'
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                                  <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: 'var(--success)' }} />
                                  <span style={{ fontSize: '13.5px', fontWeight: 600 }}>{lr.name}</span>
                                  <span style={{ fontSize: '11.5px', color: 'var(--success)' }}>
                                    {lr.activeUsersCount} online
                                  </span>
                                </div>
                                <div style={{ fontSize: '12px', color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {lr.userNames.join(', ')}
                                </div>
                              </div>
                              <button
                                onClick={() => navigate(`/workspace/${lr.roomId}?adminView=1`)}
                                className="cs-btn-secondary"
                                style={{ height: '30px', padding: '0 10px', fontSize: '12px', flexShrink: 0 }}
                              >
                                Open (admin view)
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}

              {activeSection === 'users' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '10px',
                    alignItems: 'center',
                    padding: '10px',
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: '10px'
                  }}>
                    <input
                      type="text"
                      placeholder="Search users by name, masked email, or GitHub..."
                      value={userSearch}
                      onChange={(e) => {
                        setUserSearch(e.target.value);
                        setUserPage(1);
                      }}
                      className="cs-input"
                      style={{ flex: 1, minWidth: '220px', height: '36px', padding: '0 12px', fontSize: '13px' }}
                    />
                    <select
                      aria-label="Filter users"
                      value={userFilter}
                      onChange={(e) => {
                        setUserFilter(e.target.value as typeof userFilter);
                        setUserPage(1);
                      }}
                      className="cs-select"
                      style={{ height: '36px', fontSize: '12.5px' }}
                    >
                      <option value="all">All statuses ({users.length})</option>
                      <option value="active">Active ({users.filter(u => !u.isSuspended).length})</option>
                      <option value="suspended">Suspended ({users.filter(u => u.isSuspended).length})</option>
                      <option value="plus">Plus plan ({users.filter(u => u.plan === 'plus').length})</option>
                      <option value="free">Free plan ({users.filter(u => u.plan !== 'plus').length})</option>
                      <option value="admins">Admins ({users.filter(u => u.role === 'admin').length})</option>
                      <option value="github">GitHub linked ({users.filter(u => Boolean(u.githubUsername)).length})</option>
                    </select>
                    <select
                      aria-label="Sort users"
                      value={userSort}
                      onChange={(e) => setUserSort(e.target.value as typeof userSort)}
                      className="cs-select"
                      style={{ height: '36px', fontSize: '12.5px' }}
                    >
                      <option value="newest">Joined newest</option>
                      <option value="active">Last active</option>
                      <option value="workspaces">Most workspaces</option>
                      <option value="storage">Most storage</option>
                      <option value="name">Name (A–Z)</option>
                    </select>
                  </div>

                  {filteredUsers.length === 0 ? (
                    <div className="cs-card" style={{ padding: '40px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                      <div style={{ fontSize: '14px', color: 'var(--muted)' }}>
                        No users match your current search or filter.
                      </div>
                      <button
                        onClick={() => {
                          setUserSearch('');
                          setUserFilter('all');
                          setUserPage(1);
                        }}
                        className="cs-btn-secondary"
                        style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
                      >
                        Clear filters
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="cs-table-wrap">
                        <table className="cs-table">
                          <thead>
                            <tr>
                              <th>User</th>
                              <th>Status</th>
                              <th>Plan</th>
                              <th>Role</th>
                              <th>Workspaces</th>
                              <th>Extra slots</th>
                              <th>Storage</th>
                              <th>Last active</th>
                              <th>Joined</th>
                              <th style={{ textAlign: 'right' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pagedUsers.map((u) => {
                              const busy = busyUserId === u.id;
                              const lockedTarget = u.isSuperAdmin || u.id === user.id;
                              const revealKey = `user:${u.id}`;
                              const unmasked = revealedEmails[revealKey];
                              const invitesRemaining = Math.max(0, savedSettings.maxInviteBonus - u.referralBonusWorkspaces);

                              return (
                                <tr key={u.id}>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '220px' }}>
                                      <Avatar name={u.name} picture={u.picture} size={32} />
                                      <div style={{ minWidth: 0 }}>
                                        <div style={{ fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                          <span>{u.name}</span>
                                          {u.githubUsername && (
                                            <span style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'monospace' }}>@{u.githubUsername}</span>
                                          )}
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                                          <span style={{ fontFamily: 'monospace' }}>{unmasked || u.maskedEmail}</span>
                                          <button
                                            type="button"
                                            onClick={() => handleRevealEmail('user', u.id)}
                                            title={unmasked ? 'Hide email' : 'Reveal full email (recorded in audit log)'}
                                            className="cs-btn-ghost"
                                            style={{ height: '20px', padding: '0 6px', fontSize: '11px', color: '#A5B4FC' }}
                                          >
                                            {revealingKey === revealKey ? '...' : unmasked ? 'Hide' : 'Reveal'}
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                                      {u.isSuspended ? (
                                        <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--danger)', backgroundColor: 'var(--danger-soft)', padding: '2px 8px', borderRadius: '999px' }}>
                                          Suspended
                                        </span>
                                      ) : (
                                        <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--success)', backgroundColor: 'var(--success-soft)', padding: '2px 8px', borderRadius: '999px' }}>
                                          Active
                                        </span>
                                      )}
                                      {u.isSuspended && u.suspensionReason && (
                                        <span title={u.suspensionReason} style={{ fontSize: '11px', color: 'var(--muted)', maxWidth: '140px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                          {u.suspensionReason}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td>
                                    <span style={{
                                      fontSize: '11.5px',
                                      fontWeight: 600,
                                      color: u.plan === 'plus' ? '#C7D2FE' : 'var(--muted)',
                                      backgroundColor: u.plan === 'plus' ? 'var(--accent-soft)' : 'var(--bg)',
                                      border: '1px solid var(--border)',
                                      padding: '2px 8px',
                                      borderRadius: '999px'
                                    }}>
                                      {u.plan === 'plus' ? 'Plus' : 'Free'}
                                    </span>
                                  </td>
                                  <td>
                                    <span style={{
                                      fontSize: '11.5px',
                                      fontWeight: 600,
                                      color: u.isSuperAdmin ? '#FDE68A' : u.role === 'admin' ? '#C7D2FE' : 'var(--muted)',
                                      backgroundColor: u.role === 'admin' ? 'var(--raised)' : 'transparent',
                                      border: u.role === 'admin' ? '1px solid var(--border)' : '1px solid transparent',
                                      padding: u.role === 'admin' ? '2px 8px' : '0',
                                      borderRadius: '999px'
                                    }}>
                                      {u.isSuperAdmin ? 'Owner' : u.role === 'admin' ? 'Admin' : 'Member'}
                                    </span>
                                  </td>
                                  <td>
                                    <div style={{ fontWeight: 500 }}>
                                      {u.workspaceCount} / {u.plan === 'plus' ? 'Unlimited' : u.maxWorkspaces}
                                    </div>
                                    {u.plan !== 'plus' && (
                                      <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                                        Invites remaining: {invitesRemaining}
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    {u.plan === 'plus' ? (
                                      <span style={{ color: 'var(--muted)', fontSize: '12px' }}>—</span>
                                    ) : (
                                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', backgroundColor: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '6px', padding: '2px 4px' }}>
                                        <button
                                          disabled={busy || u.extraWorkspaceSlots <= 0}
                                          onClick={() => handleUpdateUser(u, { extraWorkspaceSlots: Math.max(0, u.extraWorkspaceSlots - 1) }, `Updated extra slots for ${u.name}`)}
                                          className="cs-btn-ghost"
                                          style={{ width: '24px', height: '24px', padding: 0, fontSize: '14px' }}
                                        >
                                          -
                                        </button>
                                        <span style={{ fontSize: '12.5px', fontWeight: 600, minWidth: '22px', textAlign: 'center' }}>
                                          +{u.extraWorkspaceSlots}
                                        </span>
                                        <button
                                          disabled={busy}
                                          onClick={() => handleUpdateUser(u, { extraWorkspaceSlots: u.extraWorkspaceSlots + 1 }, `Granted +1 extra slot to ${u.name}`)}
                                          className="cs-btn-ghost"
                                          style={{ width: '24px', height: '24px', padding: 0, fontSize: '14px' }}
                                        >
                                          +
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                  <td>{formatBytes(u.storageBytes)}</td>
                                  <td style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{formatRelativeTime(u.lastActiveAt)}</td>
                                  <td style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{formatDateShort(u.createdAt)}</td>
                                  <td style={{ textAlign: 'right' }}>
                                    <div style={{ position: 'relative', display: 'inline-block' }}>
                                      <button
                                        disabled={busy || lockedTarget}
                                        title={lockedTarget ? 'Owner / self actions locked' : 'User actions'}
                                        onClick={() => setOpenUserMenuId(prev => (prev === u.id ? null : u.id))}
                                        className="cs-btn-secondary"
                                        style={{ width: '32px', height: '32px', padding: 0, fontSize: '16px' }}
                                      >
                                        ⋯
                                      </button>
                                      {openUserMenuId === u.id && (
                                        <div
                                          className="cs-popover"
                                          style={{
                                            position: 'absolute',
                                            top: '36px',
                                            right: 0,
                                            width: '196px',
                                            padding: '6px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '2px',
                                            zIndex: 100
                                          }}
                                        >
                                          <button
                                            onClick={() => {
                                              setOpenUserMenuId(null);
                                              const nextPlan = u.plan === 'plus' ? 'free' : 'plus';
                                              setPendingConfirm({
                                                type: 'user-plan',
                                                title: nextPlan === 'plus' ? `Upgrade ${u.name} to Plus plan?` : `Switch ${u.name} to Free plan?`,
                                                description: nextPlan === 'plus'
                                                  ? `Grants unlimited workspaces and ${savedSettings.plusTotalStorageMb} MB total cloud storage.`
                                                  : `Reverts account to Free plan quotas (${savedSettings.baseWorkspaceLimit} base workspaces, ${savedSettings.freeTotalStorageMb} MB total storage).`,
                                                impactSummary: nextPlan === 'plus'
                                                  ? 'Workspaces can use any remaining space within cloud storage limits.'
                                                  : 'Existing workspaces remain readable; new uploads count toward Free plan storage.',
                                                variant: nextPlan === 'plus' ? 'primary' : 'warning',
                                                confirmLabel: nextPlan === 'plus' ? 'Upgrade to Plus' : 'Switch to Free',
                                                user: u,
                                                nextPlan
                                              });
                                            }}
                                            className="cs-nav-item"
                                            style={{ width: '100%', padding: '8px 10px', fontSize: '12.5px', textAlign: 'left', color: u.plan === 'plus' ? 'var(--warning)' : '#A5B4FC' }}
                                          >
                                            {u.plan === 'plus' ? 'Switch to Free plan' : 'Upgrade to Plus plan'}
                                          </button>
                                          <button
                                            onClick={() => {
                                              setOpenUserMenuId(null);
                                              const nextRole = u.role === 'admin' ? 'user' : 'admin';
                                              setPendingConfirm({
                                                type: 'user-role',
                                                title: nextRole === 'admin' ? `Promote ${u.name} to Admin?` : `Remove Admin role from ${u.name}?`,
                                                description: nextRole === 'admin'
                                                  ? 'This user will gain full access to the Admin Console, user moderation, and site controls.'
                                                  : 'This user will lose access to /admin and moderation controls.',
                                                impactSummary: nextRole === 'admin'
                                                  ? 'Admins can inspect workspaces read-only, suspend users, and modify system settings.'
                                                  : 'Their current plan and workspace quotas remain unchanged.',
                                                variant: nextRole === 'admin' ? 'warning' : 'primary',
                                                confirmLabel: nextRole === 'admin' ? 'Promote to Admin' : 'Remove Admin role',
                                                user: u,
                                                nextRole
                                              });
                                            }}
                                            className="cs-nav-item"
                                            style={{ width: '100%', padding: '8px 10px', fontSize: '12.5px', textAlign: 'left' }}
                                          >
                                            {u.role === 'admin' ? 'Remove Admin role' : 'Make Admin'}
                                          </button>
                                          <button
                                            onClick={() => {
                                              setOpenUserMenuId(null);
                                              setSuspensionReasonInput('');
                                              setPendingConfirm({
                                                type: 'user-suspend',
                                                title: u.isSuspended ? `Restore ${u.name}?` : `Suspend ${u.name}?`,
                                                description: u.isSuspended
                                                  ? 'Restoring this account will allow them to sign in and collaborate again.'
                                                  : 'Suspending this account will immediately block API requests and disconnect active editing sockets.',
                                                impactSummary: u.isSuspended
                                                  ? 'Existing workspaces remain intact and accessible again.'
                                                  : `${u.name} will lose access immediately and see a suspension notice.`,
                                                variant: u.isSuspended ? 'primary' : 'danger',
                                                confirmLabel: u.isSuspended ? 'Restore account' : 'Suspend user',
                                                user: u
                                              });
                                            }}
                                            className={`cs-nav-item ${u.isSuspended ? '' : 'cs-btn-danger'}`}
                                            style={{
                                              width: '100%',
                                              padding: '8px 10px',
                                              fontSize: '12.5px',
                                              textAlign: 'left',
                                              color: u.isSuspended ? 'var(--success)' : 'var(--danger)'
                                            }}
                                          >
                                            {u.isSuspended ? 'Restore user' : 'Suspend user'}
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', color: 'var(--muted)' }}>
                        <span>
                          Showing {(safeUserPage - 1) * PAGE_SIZE + 1}–{Math.min(filteredUsers.length, safeUserPage * PAGE_SIZE)} of {filteredUsers.length} users
                        </span>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            disabled={safeUserPage <= 1}
                            onClick={() => setUserPage(p => Math.max(1, p - 1))}
                            className="cs-btn-secondary"
                            style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                          >
                            Previous
                          </button>
                          <button
                            disabled={safeUserPage >= userTotalPages}
                            onClick={() => setUserPage(p => Math.min(userTotalPages, p + 1))}
                            className="cs-btn-secondary"
                            style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {activeSection === 'workspaces' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '10px',
                    alignItems: 'center',
                    padding: '10px',
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: '10px'
                  }}>
                    <input
                      type="text"
                      placeholder="Search workspaces by name, ID, owner, or repo..."
                      value={workspaceSearch}
                      onChange={(e) => {
                        setWorkspaceSearch(e.target.value);
                        setWorkspacePage(1);
                      }}
                      className="cs-input"
                      style={{ flex: 1, minWidth: '220px', height: '36px', padding: '0 12px', fontSize: '13px' }}
                    />
                    <select
                      aria-label="Filter workspaces"
                      value={workspaceFilter}
                      onChange={(e) => {
                        setWorkspaceFilter(e.target.value as typeof workspaceFilter);
                        setWorkspacePage(1);
                      }}
                      className="cs-select"
                      style={{ height: '36px', fontSize: '12.5px' }}
                    >
                      <option value="all">All workspaces ({workspaces.length})</option>
                      <option value="live">Live now ({workspaces.filter(w => w.liveUsersCount > 0).length})</option>
                      <option value="github">GitHub linked ({workspaces.filter(w => Boolean(w.githubRepo)).length})</option>
                      <option value="public-edit">Link editable ({workspaces.filter(w => w.shareVisibility === 'signed-in' && w.shareRole === 'editor').length})</option>
                      <option value="test-only">Demo / Test ({workspaces.filter(w => w.isTestLike).length})</option>
                      <option value="hide-test">Hide Demo / Test</option>
                    </select>
                    <select
                      aria-label="Sort workspaces"
                      value={workspaceSort}
                      onChange={(e) => setWorkspaceSort(e.target.value as typeof workspaceSort)}
                      className="cs-select"
                      style={{ height: '36px', fontSize: '12.5px' }}
                    >
                      <option value="updated">Updated newest</option>
                      <option value="storage">Largest size</option>
                      <option value="files">Most files</option>
                      <option value="name">Name (A–Z)</option>
                    </select>
                  </div>

                  {filteredWorkspaces.length === 0 ? (
                    <div className="cs-card" style={{ padding: '40px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                      <div style={{ fontSize: '14px', color: 'var(--muted)' }}>
                        No workspaces match your current search or filter.
                      </div>
                      <button
                        onClick={() => {
                          setWorkspaceSearch('');
                          setWorkspaceFilter('all');
                          setWorkspacePage(1);
                        }}
                        className="cs-btn-secondary"
                        style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
                      >
                        Clear filters
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="cs-table-wrap">
                        <table className="cs-table">
                          <thead>
                            <tr>
                              <th>Workspace</th>
                              <th>Owner</th>
                              <th>Access</th>
                              <th>Files</th>
                              <th>Size</th>
                              <th>Updated</th>
                              <th style={{ textAlign: 'right' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pagedWorkspaces.map((ws) => {
                              const busy = busyRoomId === ws.roomId;
                              const isLocked = ws.shareVisibility === 'invited' && ws.shareRole === 'viewer';
                              const revealKey = `workspace:${ws.roomId}`;
                              const unmaskedOwner = revealedEmails[revealKey];

                              return (
                                <tr key={ws.roomId}>
                                  <td>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '210px' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                                        <span style={{ fontWeight: 600, color: 'var(--text)' }}>{ws.name}</span>
                                        <span style={{ fontSize: '11px', fontFamily: 'monospace', color: 'var(--muted)' }}>#{ws.shortId}</span>
                                        {ws.isTestLike && (
                                          <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--warning)', backgroundColor: 'var(--warning-soft)', padding: '1px 6px', borderRadius: '999px' }}>
                                            Demo/Test
                                          </span>
                                        )}
                                        {ws.liveUsersCount > 0 && (
                                          <span style={{ fontSize: '10.5px', fontWeight: 600, color: 'var(--success)', backgroundColor: 'var(--success-soft)', padding: '1px 6px', borderRadius: '999px' }}>
                                            Live · {ws.liveUsersCount}
                                          </span>
                                        )}
                                      </div>
                                      {ws.githubRepo && (
                                        <span style={{ fontSize: '11.5px', fontFamily: 'monospace', color: 'var(--muted)' }}>
                                          {ws.githubRepo} · {ws.githubBranch || 'main'}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '180px' }}>
                                      <Avatar name={ws.ownerName} picture={ws.ownerPicture} size={24} />
                                      <div>
                                        <div style={{ fontSize: '13px', fontWeight: 500 }}>{ws.ownerName}</div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--muted)' }}>
                                          <span style={{ fontFamily: 'monospace' }}>{unmaskedOwner || ws.maskedOwnerEmail}</span>
                                          {ws.maskedOwnerEmail !== '—' && (
                                            <button
                                              type="button"
                                              onClick={() => handleRevealEmail('workspace', ws.roomId)}
                                              title={unmaskedOwner ? 'Hide owner email' : 'Reveal owner email (recorded in audit log)'}
                                              className="cs-btn-ghost"
                                              style={{ height: '18px', padding: '0 5px', fontSize: '10.5px', color: '#A5B4FC' }}
                                            >
                                              {revealingKey === revealKey ? '...' : unmaskedOwner ? 'Hide' : 'Reveal'}
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td style={{ color: isLocked ? 'var(--muted)' : 'var(--text)', fontSize: '12.5px' }}>
                                    {formatAccessDescription(ws.shareVisibility, ws.shareRole)}
                                  </td>
                                  <td>{ws.fileCount}</td>
                                  <td style={{ whiteSpace: 'nowrap' }}>{formatBytes(ws.totalBytes)}</td>
                                  <td style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{formatRelativeTime(ws.updatedAt)}</td>
                                  <td style={{ textAlign: 'right' }}>
                                    <div style={{ position: 'relative', display: 'inline-block' }}>
                                      <button
                                        disabled={busy}
                                        title="Workspace actions"
                                        onClick={() => setOpenWsMenuId(prev => (prev === ws.roomId ? null : ws.roomId))}
                                        className="cs-btn-secondary"
                                        style={{ width: '32px', height: '32px', padding: 0, fontSize: '16px' }}
                                      >
                                        ⋯
                                      </button>
                                      {openWsMenuId === ws.roomId && (
                                        <div
                                          className="cs-popover"
                                          style={{
                                            position: 'absolute',
                                            top: '36px',
                                            right: 0,
                                            width: '196px',
                                            padding: '6px',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '2px',
                                            zIndex: 100
                                          }}
                                        >
                                          <button
                                            onClick={() => {
                                              setOpenWsMenuId(null);
                                              navigate(`/workspace/${ws.roomId}?adminView=1`);
                                            }}
                                            className="cs-nav-item"
                                            style={{ width: '100%', padding: '8px 10px', fontSize: '12.5px', textAlign: 'left' }}
                                          >
                                            Open (admin view)
                                          </button>
                                          <button
                                            onClick={() => {
                                              setOpenWsMenuId(null);
                                              setPendingConfirm({
                                                type: 'workspace-moderate',
                                                title: isLocked ? 'Reopen workspace link?' : 'Lock workspace access?',
                                                description: isLocked
                                                  ? `Allow any signed-in user with the link to view "${ws.name}".`
                                                  : `Restrict "${ws.name}" to invited accounts only in view-only mode.`,
                                                impactSummary: isLocked
                                                  ? 'Signed-in visitors with the link will regain read-only access.'
                                                  : 'Public link visitors will lose edit/view access until restored.',
                                                variant: isLocked ? 'primary' : 'warning',
                                                confirmLabel: isLocked ? 'Unlock viewer link' : 'Lock workspace',
                                                workspace: ws
                                              });
                                            }}
                                            className="cs-nav-item"
                                            style={{ width: '100%', padding: '8px 10px', fontSize: '12.5px', textAlign: 'left' }}
                                          >
                                            {isLocked ? 'Unlock viewer link' : 'Lock to invited viewers'}
                                          </button>
                                          <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />
                                          <button
                                            onClick={() => {
                                              setOpenWsMenuId(null);
                                              setPendingConfirm({
                                                type: 'workspace-delete',
                                                title: 'Permanently delete workspace?',
                                                description: `This removes "${ws.name}" owned by ${ws.ownerName} from MongoDB and closes any open collaborator sessions.`,
                                                impactSummary: `${ws.fileCount} files (${formatBytes(ws.totalBytes)}) will be lost permanently${ws.liveUsersCount > 0 ? ` and ${ws.liveUsersCount} active user(s) will be disconnected` : ''}.`,
                                                variant: 'danger',
                                                confirmLabel: 'Delete workspace',
                                                confirmTextToType: ws.name,
                                                workspace: ws
                                              });
                                            }}
                                            className="cs-nav-item cs-btn-danger"
                                            style={{ width: '100%', padding: '8px 10px', fontSize: '12.5px', textAlign: 'left', color: 'var(--danger)' }}
                                          >
                                            Delete workspace
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', color: 'var(--muted)' }}>
                        <span>
                          Showing {(safeWsPage - 1) * PAGE_SIZE + 1}–{Math.min(filteredWorkspaces.length, safeWsPage * PAGE_SIZE)} of {filteredWorkspaces.length} workspaces
                        </span>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            disabled={safeWsPage <= 1}
                            onClick={() => setWorkspacePage(p => Math.max(1, p - 1))}
                            className="cs-btn-secondary"
                            style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                          >
                            Previous
                          </button>
                          <button
                            disabled={safeWsPage >= wsTotalPages}
                            onClick={() => setWorkspacePage(p => Math.min(wsTotalPages, p + 1))}
                            className="cs-btn-secondary"
                            style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {activeSection === 'settings' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '18px' }}>
                  <div className="cs-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>Global Announcement</h2>
                        <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--muted)' }}>
                          Display a timed banner on the dashboard.
                        </p>
                      </div>
                      {savedSettings.announcementText && (
                        <button
                          onClick={() => setPendingConfirm({
                            type: 'clear-announcement',
                            title: 'Clear active announcement?',
                            description: 'This removes the announcement banner from every user dashboard immediately.',
                            impactSummary: `Current text: "${savedSettings.announcementText}"`,
                            variant: 'warning',
                            confirmLabel: 'Clear banner'
                          })}
                          className="cs-btn-ghost"
                          style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                        >
                          Clear active
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--muted)' }}>
                        <span>Message</span>
                        <span>{draftSettings.announcementText.length} / 280</span>
                      </div>
                      <input
                        type="text"
                        maxLength={280}
                        placeholder="e.g. Scheduled maintenance tonight at 11:00 PM IST"
                        value={draftSettings.announcementText}
                        onChange={(e) => setDraftSettings(prev => ({ ...prev, announcementText: e.target.value }))}
                        className="cs-input"
                        style={{ width: '100%', height: '38px', padding: '0 12px', fontSize: '13px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <label style={{ fontSize: '11.5px', color: 'var(--muted)' }}>Color</label>
                        <select
                          aria-label="Banner color"
                          value={draftSettings.announcementType}
                          onChange={(e) => setDraftSettings(prev => ({ ...prev, announcementType: e.target.value as AnnouncementStyle }))}
                          className="cs-select"
                          style={{ height: '34px', fontSize: '12.5px' }}
                        >
                          <option value="neutral">Neutral</option>
                          <option value="green">Green</option>
                          <option value="amber">Amber</option>
                          <option value="red">Red</option>
                        </select>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <label style={{ fontSize: '11.5px', color: 'var(--muted)' }}>Audience</label>
                        <select
                          aria-label="Banner audience"
                          value={draftSettings.announcementAudience}
                          onChange={(e) => setDraftSettings(prev => ({ ...prev, announcementAudience: e.target.value as AnnouncementAudience }))}
                          className="cs-select"
                          style={{ height: '34px', fontSize: '12.5px' }}
                        >
                          <option value="all">All users</option>
                          <option value="free">Free plan only</option>
                          <option value="admins">Admins only</option>
                        </select>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <label style={{ fontSize: '11.5px', color: 'var(--muted)' }}>Duration</label>
                        <select
                          aria-label="Banner duration"
                          value={expiryDuration}
                          onChange={(e) => setExpiryDuration(e.target.value as typeof expiryDuration)}
                          className="cs-select"
                          style={{ height: '34px', fontSize: '12.5px' }}
                        >
                          <option value="never">Until cleared</option>
                          <option value="2h">2 hours</option>
                          <option value="24h">24 hours</option>
                          <option value="7d">7 days</option>
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>Live preview</span>
                      <div style={{
                        padding: '9px 14px',
                        borderRadius: '6px',
                        border: '1px solid var(--border)',
                        backgroundColor: previewAnnouncementStyle.bg,
                        color: previewAnnouncementStyle.color,
                        fontSize: '12.5px',
                        fontWeight: 500,
                        textAlign: 'center'
                      }}>
                        {draftSettings.announcementText.trim() || 'Banner preview will appear here once you enter a message.'}
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '12px', color: announcementDirty ? 'var(--warning)' : 'var(--muted)' }}>
                        {announcementDirty ? 'Unsaved banner changes' : 'No unsaved changes'}
                      </span>
                      <button
                        onClick={() => commitSettingsUpdate({
                          announcementText: draftSettings.announcementText,
                          announcementType: draftSettings.announcementType,
                          announcementAudience: draftSettings.announcementAudience,
                          announcementExpiresAt: computeExpiryTimestamp()
                        }, 'Announcement published')}
                        disabled={isSavingSettings || !announcementDirty || !draftSettings.announcementText.trim()}
                        className="cs-btn-primary"
                        style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
                      >
                        {isSavingSettings ? 'Saving...' : 'Publish announcement'}
                      </button>
                    </div>
                  </div>

                  <div className="cs-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>Access & Safety Controls</h2>
                        <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--muted)' }}>
                          Control signups, workspace creation, and plan quotas.
                        </p>
                      </div>
                      {controlsDirty && (
                        <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--warning)', backgroundColor: 'var(--warning-soft)', padding: '2px 8px', borderRadius: '999px' }}>
                          Unsaved changes
                        </span>
                      )}
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontSize: '13.5px', fontWeight: 500 }}>Pause new signups</div>
                        <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Block new accounts while keeping existing users active.</div>
                      </div>
                      <input
                        type="checkbox"
                        className="cs-switch"
                        checked={draftSettings.pauseNewSignups}
                        onChange={(e) => setDraftSettings(prev => ({ ...prev, pauseNewSignups: e.target.checked }))}
                      />
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontSize: '13.5px', fontWeight: 500 }}>Pause workspace creation</div>
                        <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Temporarily prevent non-admin users from creating workspaces.</div>
                      </div>
                      <input
                        type="checkbox"
                        className="cs-switch"
                        checked={draftSettings.pauseRoomCreation}
                        onChange={(e) => setDraftSettings(prev => ({ ...prev, pauseRoomCreation: e.target.checked }))}
                      />
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer' }}>
                      <div>
                        <div style={{ fontSize: '13.5px', fontWeight: 500, color: 'var(--warning)' }}>Maintenance mode</div>
                        <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Lock dashboard and editor access for all non-admin users.</div>
                      </div>
                      <input
                        type="checkbox"
                        className="cs-switch"
                        checked={draftSettings.maintenanceMode}
                        onChange={(e) => setDraftSettings(prev => ({ ...prev, maintenanceMode: e.target.checked }))}
                      />
                    </label>

                    <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px', display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px' }}>
                      {[
                        { key: 'baseWorkspaceLimit', label: 'Free base workspaces', min: 1, max: 20 },
                        { key: 'maxInviteBonus', label: 'Max friend invites', min: 0, max: 10 },
                        { key: 'freeTotalStorageMb', label: 'Free total storage (MB)', min: 1, max: 500 },
                        { key: 'plusTotalStorageMb', label: 'Plus total storage (MB)', min: 5, max: 5000 }
                      ].map((field) => (
                        <div key={field.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <label style={{ fontSize: '11.5px', color: 'var(--muted)' }}>{field.label}</label>
                          <input
                            type="number"
                            min={field.min}
                            max={field.max}
                            value={draftSettings[field.key as keyof SystemSettingsState] as number}
                            onChange={(e) => setDraftSettings(prev => ({ ...prev, [field.key]: Number(e.target.value) }))}
                            className="cs-input"
                            style={{ height: '34px', padding: '0 10px', fontSize: '13px' }}
                          />
                        </div>
                      ))}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '4px' }}>
                      {controlsDirty && (
                        <button
                          onClick={() => setDraftSettings(savedSettings)}
                          className="cs-btn-ghost"
                          style={{ height: '36px', padding: '0 12px', fontSize: '13px' }}
                        >
                          Discard
                        </button>
                      )}
                      <button
                        disabled={isSavingSettings || !controlsDirty}
                        onClick={() => {
                          const notes: string[] = [];
                          if (draftSettings.maintenanceMode !== savedSettings.maintenanceMode) {
                            notes.push(draftSettings.maintenanceMode ? 'Maintenance mode will lock all non-admin users out.' : 'Maintenance lock will be lifted.');
                          }
                          if (draftSettings.pauseNewSignups !== savedSettings.pauseNewSignups) {
                            notes.push(draftSettings.pauseNewSignups ? 'New Google signups will be blocked.' : 'New signups will resume.');
                          }
                          if (draftSettings.pauseRoomCreation !== savedSettings.pauseRoomCreation) {
                            notes.push(draftSettings.pauseRoomCreation ? 'New workspace creation will be paused for non-admin users.' : 'Workspace creation will resume.');
                          }
                          setPendingConfirm({
                            type: 'save-controls',
                            title: 'Apply platform setting changes?',
                            description: 'Confirm saving your updated platform safety controls and workspace quotas.',
                            impactSummary: notes.join(' ') || 'Updated plan limits and quota rules will take effect immediately.',
                            variant: draftSettings.maintenanceMode ? 'warning' : 'primary',
                            confirmLabel: 'Save changes'
                          });
                        }}
                        className="cs-btn-primary"
                        style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}
                      >
                        {isSavingSettings ? 'Saving...' : 'Save changes'}
                      </button>
                    </div>
                  </div>

                  {savedSettings.announcementHistory.length > 0 && (
                    <div className="cs-card" style={{ padding: '20px', gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <h2 style={{ margin: 0, fontSize: '15.5px', fontWeight: 600 }}>Announcement History</h2>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {savedSettings.announcementHistory.map((item, idx) => {
                          const st = getAnnouncementStyleTokens(item.style);
                          return (
                            <div
                              key={`${item.createdAt}-${idx}`}
                              style={{
                                padding: '10px 12px',
                                borderRadius: '6px',
                                backgroundColor: 'var(--bg)',
                                border: '1px solid var(--border)',
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                fontSize: '12.5px'
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                <span style={{ padding: '1px 7px', borderRadius: '999px', fontSize: '11px', fontWeight: 600, backgroundColor: st.bg, color: st.color }}>
                                  {st.label}
                                </span>
                                <span style={{ color: 'var(--text)' }}>{item.text}</span>
                              </div>
                              <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                                {item.authorName} · {formatDateTime(item.createdAt)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeSection === 'audit-log' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '10px',
                    alignItems: 'center',
                    padding: '10px',
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: '10px'
                  }}>
                    <input
                      type="text"
                      placeholder="Search audit events by actor, target, or details..."
                      value={auditSearch}
                      onChange={(e) => {
                        setAuditSearch(e.target.value);
                        setAuditPage(1);
                      }}
                      className="cs-input"
                      style={{ flex: 1, minWidth: '220px', height: '36px', padding: '0 12px', fontSize: '13px' }}
                    />
                    <select
                      aria-label="Filter audit actions"
                      value={auditActionFilter}
                      onChange={(e) => {
                        setAuditActionFilter(e.target.value);
                        setAuditPage(1);
                      }}
                      className="cs-select"
                      style={{ height: '36px', fontSize: '12.5px' }}
                    >
                      <option value="all">All events</option>
                      <option value="reveal_email">Email reveals</option>
                      <option value="admin_inspect_workspace">Admin view sessions</option>
                      <option value="suspend_user">User suspensions</option>
                      <option value="restore_user">User restores</option>
                      <option value="change_plan">Plan changes</option>
                      <option value="change_role">Role changes</option>
                      <option value="update_slots">Extra slots changes</option>
                      <option value="delete_workspace">Workspace deletions</option>
                      <option value="update_settings">Settings updates</option>
                      <option value="update_announcement">Announcements</option>
                    </select>
                  </div>

                  {isLoadingAudit ? (
                    <div className="cs-skeleton" style={{ height: '220px', width: '100%' }} />
                  ) : auditLogs.length === 0 ? (
                    <div className="cs-card" style={{ padding: '40px 24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
                      <div style={{ fontSize: '14px', color: 'var(--muted)' }}>
                        No audit events recorded matching your filter.
                      </div>
                      {(auditSearch || auditActionFilter !== 'all') && (
                        <button
                          onClick={() => {
                            setAuditSearch('');
                            setAuditActionFilter('all');
                            setAuditPage(1);
                          }}
                          className="cs-btn-secondary"
                          style={{ height: '34px', padding: '0 14px', fontSize: '12.5px' }}
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="cs-table-wrap">
                        <table className="cs-table">
                          <thead>
                            <tr>
                              <th>Time</th>
                              <th>Actor</th>
                              <th>Action</th>
                              <th>Target</th>
                              <th>Details</th>
                            </tr>
                          </thead>
                          <tbody>
                            {auditLogs.map((log) => (
                              <tr key={log.id}>
                                <td style={{ color: 'var(--muted)', whiteSpace: 'nowrap' }}>{formatDateTime(log.createdAt)}</td>
                                <td>
                                  <div style={{ fontWeight: 500 }}>{log.actorName}</div>
                                  <div style={{ fontSize: '11.5px', color: 'var(--muted)', fontFamily: 'monospace' }}>{log.actorEmail}</div>
                                </td>
                                <td>
                                  <span style={{
                                    fontSize: '11.5px',
                                    fontWeight: 600,
                                    color: log.action === 'delete_workspace' || log.action === 'suspend_user' ? 'var(--danger)' : '#C7D2FE',
                                    backgroundColor: log.action === 'delete_workspace' || log.action === 'suspend_user' ? 'var(--danger-soft)' : 'var(--accent-soft)',
                                    padding: '2px 8px',
                                    borderRadius: '999px',
                                    whiteSpace: 'nowrap'
                                  }}>
                                    {formatAuditActionLabel(log.action)}
                                  </span>
                                </td>
                                <td style={{ fontWeight: 500 }}>{log.targetLabel || log.targetId}</td>
                                <td style={{ color: 'var(--muted)' }}>{log.details || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', color: 'var(--muted)' }}>
                        <span>
                          Showing {(auditPage - 1) * PAGE_SIZE + 1}–{Math.min(auditTotal, auditPage * PAGE_SIZE)} of {auditTotal} events
                        </span>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            disabled={auditPage <= 1}
                            onClick={() => setAuditPage(p => Math.max(1, p - 1))}
                            className="cs-btn-secondary"
                            style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                          >
                            Previous
                          </button>
                          <button
                            disabled={auditPage >= auditTotalPages}
                            onClick={() => setAuditPage(p => Math.min(auditTotalPages, p + 1))}
                            className="cs-btn-secondary"
                            style={{ height: '30px', padding: '0 12px', fontSize: '12px' }}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </main>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        impactSummary={pendingConfirm?.impactSummary}
        variant={pendingConfirm?.variant || 'danger'}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        confirmTextToType={pendingConfirm?.confirmTextToType}
        reasonLabel={pendingConfirm?.type === 'user-suspend' && !pendingConfirm.user?.isSuspended ? 'Suspension reason (shown to user & logged)' : undefined}
        reasonPlaceholder="e.g. Spam workspaces / policy violation"
        reasonValue={suspensionReasonInput}
        onReasonChange={pendingConfirm?.type === 'user-suspend' && !pendingConfirm.user?.isSuspended ? setSuspensionReasonInput : undefined}
        onConfirm={executeConfirmedAction}
        onCancel={() => {
          setPendingConfirm(null);
          setSuspensionReasonInput('');
        }}
      />
    </div>
  );
};
